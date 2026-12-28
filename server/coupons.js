// Regras dos cupons (validação ÚNICA, usada na tela e na hora de criar o pedido).
//   scope:      ''        -> vale para todos os planos
//               'days:30' -> só planos de 1 mês (28 a 31 dias)
//               'plan:ID' -> só aquele plano
//   valid_days: 0 = usa a validade geral; N = cada cliente tem N dias, contados do dia
//               em que RECEBEU o cupom por e-mail (tabela coupon_grants). Só ele usa.
//   renew_only: 1 = só renova o acesso de quem recebeu o e-mail (tabela offers)
//   once:       1 = uma vez na vida por pessoa. Os cupons de 50% dividem este limite.
//   bonus_days: dias extras somados ao plano
//   first_only: 1 = só na primeira compra; no cartão não vira assinatura com desconto.
import { createHash, randomBytes } from 'node:crypto';
import { one, run, all } from './db.js';
import { nowIso } from './util.js';
import { cachedLines } from './lines.js';

export function emailKey(email) {
  let [user = '', domain = ''] = String(email || '').trim().toLowerCase().split('@');
  if (!user || !domain) return '';
  if (domain === 'googlemail.com') domain = 'gmail.com';
  user = user.split('+')[0];
  if (domain === 'gmail.com') user = user.replace(/\./g, '');
  return `${user}@${domain}`;
}
export const couponByCode = (code) => one('SELECT * FROM coupons WHERE UPPER(code)=?', String(code || '').trim().toUpperCase());
export const isRestricted = (c) => Boolean(c && (c.scope || c.valid_days > 0 || c.first_only || c.renew_only || c.once));
// WhatsApp normalizado: DDD + últimos 8 dígitos (ignora +55, 0 e o 9º dígito).
export function phoneKey(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2);
  d = d.replace(/^0+/, '');
  return d.length < 10 ? '' : `${d.slice(0, 2)}${d.slice(-8)}`;
}
export function cpfKey(cpf) {
  const d = String(cpf || '').replace(/\D/g, '');
  return d.length === 11 ? createHash('sha256').update(`wapptv-cpf:${d}`).digest('hex') : '';
}

// ---------- Identificação do aparelho (cookie do navegador, 2 anos) ----------
const DEV = 'wdev';
export const deviceId = (req) => /(?:^|;\s*)wdev=([a-f0-9]{32})/.exec(String(req?.headers?.cookie || ''))?.[1] || '';
/** Lê o aparelho; na primeira visita cria a marca. */
export function ensureDevice(ctx) {
  const cur = ctx.wdev || deviceId(ctx.req);
  if (cur) return cur;
  const id = ctx.wdev = randomBytes(16).toString('hex');
  ctx.setCookie(`${DEV}=${id}; Path=/api/portal; HttpOnly; SameSite=Lax; Max-Age=63072000${ctx.secure ? '; Secure' : ''}`);
  return id;
}

/** Esta pessoa já usou um cupom de "uma vez na vida"? Compara e-mail, WhatsApp, CPF, aparelho e acesso. */
export function usedOnce({ email, phone, cpf, device, lineId } = {}) {
  const tests = [['email_key', emailKey(email)], ['phone_key', phoneKey(phone)], ['cpf_key', cpfKey(cpf)], ['device_id', device || ''], ['line_id', Number(lineId) || '']].filter(([, v]) => v);
  return tests.some(([col, v]) => one(`SELECT 1 AS x FROM coupon_uses WHERE once=1 AND ${col}=?`, v));
}
/** Esta pessoa já pagou com ESTE cupom? (sem comparar aparelho: familiares dividem o celular) */
export function usedCode(code, { email, phone, cpf, lineId } = {}) {
  const tests = [['email_key', emailKey(email)], ['phone_key', phoneKey(phone)], ['cpf_key', cpfKey(cpf)], ['line_id', Number(lineId) || '']].filter(([, v]) => v);
  // Compra nova: a conta nasce depois do uso do cupom, então confere também pelos pedidos dela.
  if (lineId && one("SELECT 1 AS x FROM checkout_orders WHERE line_id=? AND coupon_code=? AND status IN ('fulfilled','resolved')", Number(lineId), String(code).toUpperCase())) return true;
  return tests.some(([col, v]) => one(`SELECT 1 AS x FROM coupon_uses WHERE code=? AND ${col}=?`, String(code).toUpperCase(), v));
}
/** Pagamento confirmado: conta o uso, marca a pessoa e fecha a oferta. Repetir não conta de novo. */
export function markCouponUsed(order) {
  if (order.offer_token && order.coupon_code) run('UPDATE offers SET used_at=?, order_ref=? WHERE token=? AND used_at IS NULL', nowIso(), order.ref, order.offer_token);
  // Renovou: as ofertas de RETORNO em aberto deste acesso caem. Se usou um cupom, caem todas.
  if (order.line_id) run(`UPDATE offers SET used_at=? WHERE line_id=? AND used_at IS NULL AND codes!='[]' ${order.coupon_code ? '' : "AND stage LIKE 'after%'"}`, nowIso(), order.line_id);
  if (!order.coupon_code) return;
  const c = couponByCode(order.coupon_code);
  const p = order.line_id ? one('SELECT email, phone, cpf FROM profiles WHERE line_id=?', order.line_id) || {} : {};
  const r = run('INSERT OR IGNORE INTO coupon_uses(order_ref, code, once, email_key, phone_key, cpf_key, device_id, line_id, used_at) VALUES(?,?,?,?,?,?,?,?,?)',
    order.ref, order.coupon_code, c?.once ? 1 : 0, emailKey(order.payer_email || p.email), phoneKey(order.payer_whatsapp || p.phone), order.cpf_key || cpfKey(p.cpf), order.device_id || '', order.line_id || null, nowIso());
  if (r.changes && c) run('UPDATE coupons SET used_count=used_count+1 WHERE id=?', c.id);
}

/** Preço e dias extras do cupom neste plano. */
export function applyCoupon(c, plan) {
  const price = plan.price_cents; const months = Math.max(1, Math.round(plan.days / 30.4));
  let cents = price;
  if (c.type === 'percent') cents = price - Math.round((price * c.value) / 100);
  else if (c.type === 'amount') cents = price - c.value;
  else if (c.type === 'price') cents = Math.min(price, c.value); // preço final fechado
  // "months": paga só N meses do plano (ex.: 10 dos 12). Arredonda para baixo, em dezenas de centavos.
  else if (c.type === 'months' && c.value < months) cents = Math.floor((price * c.value) / months / 10) * 10;
  return { cents: Math.max(0, cents), bonusDays: c.bonus_days || 0, months };
}
const monthsTxt = (n) => (n === 1 ? '1 mês' : `${n} meses`);
/** Vantagem em palavras: "50% de desconto", "15 dias de bônus", "1 mês grátis", "2 meses grátis". */
export function benefitText(c, plan) {
  if (c.type === 'percent' && c.value) return `${c.value}% de desconto`;
  if (c.type === 'amount' && c.value) return `R$ ${(c.value / 100).toFixed(2).replace('.', ',')} de desconto`;
  if (c.type === 'price') return 'Promoção';
  if (c.type === 'months') return `${monthsTxt(Math.max(1, Math.round((plan?.days || 365) / 30.4) - c.value))} grátis`;
  if (c.bonus_days) return c.bonus_days % 30 === 0 ? `${monthsTxt(c.bonus_days / 30)} grátis` : `${c.bonus_days} dias de bônus`;
  return 'uma condição especial';
}
export const planFor = (c) => all('SELECT * FROM sale_plans WHERE active=1 AND is_test=0 AND price_cents>0 ORDER BY sort, id').find((p) => inScope(c.scope, p)) || null;

const ymdBr = (t) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'America/Fortaleza' });
/** Libera o cupom para um e-mail e devolve até quando vale (fim do dia, horário do Brasil). */
export function grantCoupon(c, email) {
  const expiresAt = new Date(`${ymdBr(Date.now() + c.valid_days * 86_400_000)}T23:59:59-03:00`).toISOString();
  run(`INSERT INTO coupon_grants(code, email_key, granted_at, expires_at) VALUES(?,?,?,?)
       ON CONFLICT(code, email_key) DO UPDATE SET granted_at=excluded.granted_at, expires_at=excluded.expires_at`,
  c.code.toUpperCase(), emailKey(email), nowIso(), expiresAt);
  return expiresAt;
}
export const grantOf = (code, email) => one('SELECT * FROM coupon_grants WHERE code=? AND email_key=?', String(code).toUpperCase(), emailKey(email));

/** Pedidos PAGOS (sem contar teste) feitos com este e-mail. */
export function paidOrders(email) {
  const key = emailKey(email);
  if (!key) return [];
  const domain = key.split('@')[1];
  return all(`SELECT payer_email, coupon_code, created_at FROM checkout_orders
    WHERE status IN ('fulfilled','manual','resolved') AND amount_cents > 0 AND LOWER(payer_email) LIKE ?`, `%@${domain === 'gmail.com' ? 'g%mail.com' : domain}`)
    .filter((o) => emailKey(o.payer_email) === key);
}

export function inScope(scope, plan) {
  if (!scope) return true;
  if (!plan) return false;
  const d = /^days:(30|90|180|365)$/.exec(scope);
  if (d) return !plan.is_test && Math.abs(plan.days - Number(d[1])) <= (d[1] === '30' ? 2 : 6);
  return scope === `plan:${plan.id}`;
}
function scopeText(scope) {
  const d = { 'days:30': 'no plano mensal', 'days:90': 'no plano de 3 meses', 'days:180': 'no plano de 6 meses', 'days:365': 'no plano anual' }[scope];
  if (d) return d;
  const p = one('SELECT name FROM sale_plans WHERE id=?', Number(String(scope).slice(5)));
  return p ? `no plano ${p.name}` : 'em outro plano';
}

/** Confere tudo. Devolve { ok, coupon, discount } ou { ok:false, message }. */
export function checkCoupon(code, { plan, email, priceCents, phone, cpf, device, lineId, offer } = {}) {
  const no = (message, coupon) => ({ ok: false, message, coupon });
  if (!String(code || '').trim()) return no('Informe o cupom.');
  const c = couponByCode(code);
  if (!c || !c.active) return no('Cupom inválido.', c);
  if (c.expires_at && Date.parse(`${c.expires_at}T23:59:59-03:00`) < Date.now()) return no('Cupom expirado.', c);
  if (c.max_uses > 0 && c.used_count >= c.max_uses) return no('Cupom esgotado.', c);
  if (!inScope(c.scope, plan)) return no(`Este cupom só vale ${scopeText(c.scope)}.`, c);
  if (c.renew_only) {
    // Vale só para renovar o acesso de quem recebeu: a oferta é procurada pela linha.
    const has = (o) => o && Number(o.line_id) === Number(lineId) && !o.used_at && Date.parse(o.expires_at || 0) > Date.now() && JSON.parse(o.codes).includes(c.code);
    const found = lineId && (has(offer) || all('SELECT * FROM offers WHERE line_id=? AND used_at IS NULL', Number(lineId)).some(has));
    if (!found) return no('Este cupom é pessoal e só vale para renovar pelo botão do e-mail que você recebeu, dentro do prazo.', c);
  }
  if (c.once && usedOnce({ email, phone, cpf, device, lineId })) return no('Você já usou um cupom de 50%. Ele vale uma única vez por pessoa.', c);
  // Desconto vale para UM pagamento. (Oferta pessoal do e-mail já é de uso único pelo próprio link.)
  if (!c.renew_only && usedCode(c.code, { email, phone, cpf, lineId })) return { ...no('Você já usou este cupom. O desconto vale para um pagamento só.', c), used: true };
  if (!c.renew_only && (c.valid_days > 0 || c.first_only) && !emailKey(email)) return no('Preencha primeiro o e-mail em que você recebeu o cupom.', c);
  if (c.valid_days > 0 && !c.renew_only) {
    const g = grantOf(c.code, email);
    if (!g) return no('Este cupom é pessoal. Use o mesmo e-mail em que você o recebeu.', c);
    if (Date.parse(g.expires_at) < Date.now()) return no('Seu cupom venceu.', c);
  }
  if (c.first_only && paidOrders(email).length) return no('Este cupom vale só para a primeira compra.', c);
  const base = plan || { price_cents: Math.max(0, Number(priceCents) || 0), days: 30 };
  const a = applyCoupon(c, base);
  return { ok: true, coupon: c, discount: base.price_cents - a.cents, bonusDays: a.bonusDays };
}
/** Já assinou alguma vez? Compara acesso, e-mail, WhatsApp e CPF (não o aparelho: quem indica pode ajudar no próprio celular). */
export function alreadyCustomer({ lineId, email, phone, cpf } = {}) {
  const lines = cachedLines(); const byId = new Map(lines.map((l) => [l.id, l]));
  if (lineId && byId.get(Number(lineId)) && !byId.get(Number(lineId)).isTrial) return true;
  const e = emailKey(email); const p = phoneKey(phone); const c = cpfKey(cpf);
  if (!e && !p && !c) return false;
  const same = (em, ph) => Boolean((e && emailKey(em) === e) || (p && phoneKey(ph) === p));
  if (all(`SELECT payer_email, payer_whatsapp, cpf_key FROM checkout_orders WHERE amount_cents>0 AND mode!='test' AND days>=28
    AND (status IN ('fulfilled','manual','resolved') OR (status IN ('error','processing') AND paid_at IS NOT NULL))`).some((o) => same(o.payer_email, o.payer_whatsapp) || (c && o.cpf_key === c))) return true;
  const paid = lines.filter((l) => !l.isTrial);
  if (p && paid.some((l) => phoneKey(l.whatsapp) === p)) return true;
  const ids = new Set(paid.map((l) => l.id));
  return all('SELECT line_id, email, phone FROM profiles').some((x) => ids.has(x.line_id) && same(x.email, x.phone));
}
export const isFirstOnly = (code) => Boolean(code && couponByCode(code)?.first_only);

/** Dispositivo pelo navegador: 'ios', 'android' ou '' (computador / não deu para saber). */
export function deviceOf(req) {
  const ua = String(req?.headers?.['user-agent'] || '');
  return /iPhone|iPad|iPod/i.test(ua) ? 'ios' : /Android/i.test(ua) ? 'android' : '';
}
