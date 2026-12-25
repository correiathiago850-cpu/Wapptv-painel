// Regras dos cupons (validação ÚNICA, usada na tela e na hora de criar o pedido).
//   scope:      ''        -> vale para todos os planos
//               'days:30' -> só planos de 1 mês (28 a 31 dias)
//               'plan:ID' -> só aquele plano
//   valid_days: 0 = usa a validade geral; N = cada cliente tem N dias, contados do dia
//               em que RECEBEU o cupom por e-mail (tabela coupon_grants). Só ele usa.
//   first_only: 1 = só na primeira compra; no cartão não vira assinatura com desconto.
import { one, run, all } from './db.js';
import { nowIso } from './util.js';

export function emailKey(email) {
  let [user = '', domain = ''] = String(email || '').trim().toLowerCase().split('@');
  if (!user || !domain) return '';
  if (domain === 'googlemail.com') domain = 'gmail.com';
  user = user.split('+')[0];
  if (domain === 'gmail.com') user = user.replace(/\./g, '');
  return `${user}@${domain}`;
}
export const couponByCode = (code) => one('SELECT * FROM coupons WHERE UPPER(code)=?', String(code || '').trim().toUpperCase());
export const isRestricted = (c) => Boolean(c && (c.scope || c.valid_days > 0 || c.first_only));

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
    WHERE status IN ('fulfilled','manual') AND amount_cents > 0 AND LOWER(payer_email) LIKE ?`, `%@${domain === 'gmail.com' ? 'g%mail.com' : domain}`)
    .filter((o) => emailKey(o.payer_email) === key);
}

function inScope(scope, plan) {
  if (!scope) return true;
  if (!plan) return false;
  if (scope === 'days:30') return !plan.is_test && plan.days >= 28 && plan.days <= 31;
  return scope === `plan:${plan.id}`;
}
function scopeText(scope) {
  if (scope === 'days:30') return 'no plano mensal';
  const p = one('SELECT name FROM sale_plans WHERE id=?', Number(String(scope).slice(5)));
  return p ? `no plano ${p.name}` : 'em outro plano';
}

/** Confere tudo. Devolve { ok, coupon, discount } ou { ok:false, message }. */
export function checkCoupon(code, { plan, email, priceCents } = {}) {
  const no = (message, coupon) => ({ ok: false, message, coupon });
  if (!String(code || '').trim()) return no('Informe o cupom.');
  const c = couponByCode(code);
  if (!c || !c.active) return no('Cupom inválido.', c);
  if (c.expires_at && Date.parse(`${c.expires_at}T23:59:59-03:00`) < Date.now()) return no('Cupom expirado.', c);
  if (c.max_uses > 0 && c.used_count >= c.max_uses) return no('Cupom esgotado.', c);
  if (!inScope(c.scope, plan)) return no(`Este cupom só vale ${scopeText(c.scope)}.`, c);
  if ((c.valid_days > 0 || c.first_only) && !emailKey(email)) return no('Preencha primeiro o e-mail em que você recebeu o cupom.', c);
  if (c.valid_days > 0) {
    const g = grantOf(c.code, email);
    if (!g) return no('Este cupom é pessoal. Use o mesmo e-mail em que você o recebeu.', c);
    if (Date.parse(g.expires_at) < Date.now()) return no('Seu cupom venceu.', c);
  }
  if (c.first_only && paidOrders(email).length) return no('Este cupom vale só para a primeira compra.', c);
  const price = plan ? plan.price_cents : Math.max(0, Number(priceCents) || 0);
  const discount = c.type === 'percent' ? Math.round((price * c.value) / 100) : Math.min(c.value, price);
  return { ok: true, coupon: c, discount };
}
export const isFirstOnly = (code) => Boolean(code && couponByCode(code)?.first_only);

/** Dispositivo pelo navegador: 'ios', 'android' ou '' (computador / não deu para saber). */
export function deviceOf(req) {
  const ua = String(req?.headers?.['user-agent'] || '');
  return /iPhone|iPad|iPod/i.test(ua) ? 'ios' : /Android/i.test(ua) ? 'android' : '';
}
