// PROMOÇÃO COM PREÇO ESCOLHIDO PELO DONO: link pessoal que já abre o pagamento com aquele valor.
//   Quem tem acesso (vencido, ativo ou teste): página /renovar, presa ao acesso dele.
//   Quem não tem (parou no checkout, teste apagado, pessoa fora da lista): /checkout, presa ao e-mail.
import { randomBytes } from 'node:crypto';
import { db, one, all, run, appSettings } from './db.js';
import { cachedLine, cachedLines } from './lines.js';
import { couponByCode, grantCoupon, emailKey, phoneKey, alreadyCustomer } from './coupons.js';
import { createOffer, contact, endOfDayIn, autoRenewOk } from './offers.js';
import { newCart } from './funnel.js';
import { trialRef } from './checkout.js';
import { sendPromoEmail, periodName } from './email.js';
import { fail, nowIso, daysLeft, DAY, str } from './util.js';

db.exec(`CREATE TABLE IF NOT EXISTS promo_links (token TEXT PRIMARY KEY, at TEXT NOT NULL, line_id INTEGER, who TEXT NOT NULL, name TEXT, email TEXT, email_key TEXT, phone TEXT,
  plan_id INTEGER NOT NULL, plan_name TEXT, cents INTEGER NOT NULL, coupon TEXT NOT NULL, phrase TEXT, offer_token TEXT, cart_id INTEGER, target TEXT NOT NULL, expires_at TEXT NOT NULL,
  opened_at TEXT, wa_at TEXT, mail_at TEXT);`);
// Tabela criada pela 1ª versão do botão: ganha as colunas novas sem perder os links já enviados.
for (const c of ["who TEXT NOT NULL DEFAULT ''", 'email TEXT', 'phone TEXT', 'plan_id INTEGER', 'phrase TEXT', 'cart_id INTEGER', 'wa_at TEXT', 'mail_at TEXT']) try { db.exec(`ALTER TABLE promo_links ADD COLUMN ${c}`); } catch { /* já existe */ }
db.exec('CREATE INDEX IF NOT EXISTS promo_links_by_who ON promo_links(who, at)');
const MAIL = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

/** Nome e contato de um acesso (ficha ou o que a pessoa digitou no checkout). */
export function contactAll(line) {
  const p = contact(line.id); const c = one('SELECT name, email, phone FROM checkout_profiles WHERE username=?', String(line.username || '')) || {};
  return { ...p, name: p.name || c.name || '', email: p.email || c.email || '', phone: p.phone || c.phone || line.whatsapp || '' };
}
const kindOf = (l) => (l.isTrial ? 'teste' : l.expDate && Date.parse(l.expDate) < Date.now() ? 'vencido' : 'ativo');
const ofLine = (l) => { const c = contactAll(l); return { who: `l${l.id}`, line: l, name: c.name, email: c.email, phone: c.phone, kind: kindOf(l), ref: l.isTrial ? trialRef({ username: l.username, email: c.email, phone: c.phone }) || '' : '' }; };

/** who: "l12" (acesso), "v..." (funil), "f12" (teste já apagado) ou "m" (pessoa digitada na hora). */
function resolve(b) {
  const who = String(b.who || '');
  if (/^l\d+$/.test(who)) { const l = cachedLine(Number(who.slice(1))); return l && !l.trash ? ofLine(l) : fail(404, 'Este acesso não está mais na lista.'); }
  if (who[0] === 'v') { const p = one('SELECT * FROM funnel_people WHERE visitor=?', who.slice(1)) || fail(404, 'Pessoa não encontrada.'); return { who, line: null, name: p.name || '', email: p.email || '', phone: p.phone || '', kind: 'parou', ref: p.ref_code || '' }; }
  if (/^f\d+$/.test(who)) {
    const t = one('SELECT f.*, COALESCE(o.payer_name, f.name) AS payer_name FROM free_trials f LEFT JOIN checkout_orders o ON o.ref=f.order_ref WHERE f.id=?', Number(who.slice(1))) || fail(404, 'Teste não encontrado.');
    return { who, line: null, name: t.payer_name || '', email: t.email || '', phone: t.whatsapp || '', kind: 'teste', ref: t.ref_code || '' };
  }
  if (who === 'm') {
    const email = str(b.email, 160, 'E-mail') || ''; const phone = str(b.phone, 40, 'WhatsApp') || ''; const name = str(b.name, 120, 'Nome') || '';
    if (email && !MAIL.test(email)) fail(400, 'Confira o e-mail.');
    if (phone && !phoneKey(phone)) fail(400, 'Confira o WhatsApp. Digite com o DDD.');
    if (!email && !phone) fail(400, 'Digite o WhatsApp ou o e-mail da pessoa.');
    // Já tem acesso com este contato? O pagamento renova o acesso dela, em vez de criar outro.
    const hit = cachedLines().filter((l) => { if (l.trash) return false; const c = contactAll(l); return (email && emailKey(c.email) === emailKey(email)) || (phone && phoneKey(c.phone) === phoneKey(phone)); });
    if (hit.length === 1) { const p = ofLine(hit[0]); return { ...p, name: name || p.name, email: email || p.email, phone: phone || p.phone, found: hit[0].username }; }
    return { who: `m:${emailKey(email) || phoneKey(phone)}`, line: null, name, email, phone, kind: 'novo', ref: '' };
  }
  return fail(400, 'Escolha quem vai receber.');
}

const paidOf = (r) => (r.offer_token ? one("SELECT amount_cents c FROM checkout_orders WHERE offer_token=? AND status IN ('fulfilled','manual','resolved')", r.offer_token)
  : one("SELECT o.amount_cents c FROM coupon_uses u JOIN checkout_orders o ON o.ref=u.order_ref WHERE u.code=? AND u.used_at>=? AND u.email_key=(SELECT email_key FROM cart_mails WHERE id=?)", r.coupon, r.at, r.cart_id || 0));
const view = (r) => ({ at: r.mail_at || r.wa_at || r.at, name: r.name || r.email || r.phone || 'Cliente', cents: r.cents, plan: r.plan_name, wa: Boolean(r.wa_at), mail: Boolean(r.mail_at), opened: Boolean(r.opened_at), paid: Boolean(paidOf(r)), expired: Date.parse(r.expires_at) < Date.now() });
const lastSent = (who) => { const r = one('SELECT * FROM promo_links WHERE who=? AND (wa_at IS NOT NULL OR mail_at IS NOT NULL) ORDER BY at DESC LIMIT 1', who); return r ? view(r) : null; };
export const promoHistory = () => all('SELECT * FROM promo_links WHERE wa_at IS NOT NULL OR mail_at IS NOT NULL ORDER BY at DESC LIMIT 100').map(view);
export function promoInfo(b) {
  const p = resolve(b);
  return { who: p.who, name: p.name, phone: p.phone, email: p.email, kind: p.kind, last: lastSent(p.who), refCommission: p.ref ? Number(appSettings().referral_commission_cents) || 0 : 0 };
}

export const GROUPS = { vencidos: 'Vencidos que não renovaram', testes: 'Fizeram o teste e não assinaram', parou: 'Pararam no pagamento', vence7: 'Vencem nos próximos 7 dias', ativos: 'Clientes em dia' };
/** Pessoas de um grupo, uma vez cada (pelo e-mail ou WhatsApp). */
export function promoPeople(group) {
  const L = cachedLines().filter((l) => !l.trash); const out = [];
  const lines = { vencidos: (l) => !l.isTrial && daysLeft(l) < 0, testes: (l) => l.isTrial, vence7: (l) => !l.isTrial && daysLeft(l) >= 0 && daysLeft(l) <= 7, ativos: (l) => !l.isTrial && daysLeft(l) >= 0 }[group];
  if (lines) out.push(...L.filter(lines).sort((a, b) => String(b.expDate || '').localeCompare(String(a.expDate || ''))).map((l) => ({ ...ofLine(l), date: l.expDate })));
  if (group === 'testes') { const users = new Set(L.map((l) => l.username)); out.push(...all("SELECT id, username, created_at FROM free_trials WHERE email IS NOT NULL AND email!='' ORDER BY id DESC").filter((t) => !users.has(t.username)).map((t) => ({ ...resolve({ who: `f${t.id}` }), date: t.created_at }))); }
  if (group === 'parou') out.push(...all('SELECT visitor, data_at FROM funnel_people WHERE data_at IS NOT NULL ORDER BY data_at DESC').map((v) => ({ ...resolve({ who: `v${v.visitor}` }), date: v.data_at })));
  const seen = new Set(); const items = [];
  // Tem uma conta vencida e outra em dia: não recebe "volte a assistir".
  if (group === 'vencidos') for (const l of L) if (!l.isTrial && daysLeft(l) >= 0) { const c = contactAll(l); if (emailKey(c.email)) seen.add(emailKey(c.email)); if (phoneKey(c.phone)) seen.add(phoneKey(c.phone)); }
  for (const p of out) {
    const e = emailKey(p.email); const t = phoneKey(p.phone);
    if ((e && seen.has(e)) || (t && seen.has(t)) || (!e && !t)) continue;
    if (['testes', 'parou'].includes(group) && alreadyCustomer({ email: p.email, phone: p.phone })) continue; // já assinou
    if (e) seen.add(e); if (t) seen.add(t);
    const last = lastSent(p.who);
    items.push({ who: p.who, name: p.name || p.line?.username || '', email: p.email, phone: p.phone, date: p.date || null, last, recent: Boolean(last && Date.parse(last.at) > Date.now() - 7 * DAY), auto: Boolean(p.line && !p.line.isTrial && autoRenewOk(p.line.id)), ref: Boolean(p.ref) });
  }
  return items.slice(0, 500);
}

export function createPromo(b, origin) {
  const p = resolve(b); const l = p.line; const days = [1, 2, 3, 5, 7].includes(Number(b.days)) ? Number(b.days) : 3;
  const plan = one('SELECT * FROM sale_plans WHERE id=? AND active=1 AND is_test=0 AND price_cents>0', Number(b.planId)) || fail(400, 'Escolha o plano.');
  const cents = Math.round(Number(b.cents) || 0);
  if (cents < 100) fail(400, 'Digite um preço a partir de R$ 1,00.');
  if (cents >= plan.price_cents) fail(400, `O preço da promoção precisa ser menor que o normal (R$ ${(plan.price_cents / 100).toFixed(2).replace('.', ',')}).`);
  // Um cupom de preço final para cada combinação; só abre pelo link pessoal.
  const code = `PROMO${cents}P${plan.id}D${days}${l ? 'R' : ''}`; let c = couponByCode(code);
  if (!c) run('INSERT INTO coupons(code, type, value, active, max_uses, used_count, expires_at, scope, valid_days, first_only, bonus_days, renew_only, once, created_at) VALUES(?,?,?,1,0,0,NULL,?,?,0,0,?,0,?)', code, 'price', cents, `plan:${plan.id}`, days, l ? 1 : 0, nowIso());
  else if (!c.active) run('UPDATE coupons SET active=1 WHERE id=?', c.id);
  c = couponByCode(code);
  const until = endOfDayIn(days); let target; let offerToken = null; let cartId = null;
  if (l) { offerToken = createOffer(l.id, 'promo', [code]).token; target = `/renovar/?o=${offerToken}&m=pix`; } else {
    if (p.email) grantCoupon(c, p.email);
    const cart = newCart({ email: p.email, key: emailKey(p.email) || '', name: p.name, phone: p.phone, plan_id: plan.id, plan_name: plan.name, ref_code: p.ref, coupon: code }, 'promo', until);
    cartId = cart.id; target = `/checkout/?volta=${cart.token}&plan=${plan.id}&cupom=${code}${p.ref ? `&ref=${encodeURIComponent(p.ref)}` : ''}`;
  }
  const token = randomBytes(8).toString('base64url');
  run('INSERT INTO promo_links(token, at, line_id, who, name, email, email_key, phone, plan_id, plan_name, cents, coupon, phrase, offer_token, cart_id, target, expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    token, nowIso(), l?.id || null, p.who, p.name || null, p.email || null, emailKey(p.email) || null, p.phone || null, plan.id, plan.name, cents, code, str(b.phrase, 300, 'Frase') || null, offerToken, cartId, target, until);
  return { token, url: `${origin}/p/${token}`, until, name: p.name, phone: p.phone, email: p.email, period: periodName(plan.days), oldCents: plan.price_cents, found: p.found || '' };
}
export async function mailPromo(token, origin) {
  const r = one('SELECT * FROM promo_links WHERE token=?', String(token || '')) || fail(404, 'Link não encontrado.');
  if (!r.email) fail(400, 'Esta pessoa não tem e-mail.');
  if (r.mail_at) return { ok: true, already: true };
  const plan = one('SELECT * FROM sale_plans WHERE id=?', r.plan_id) || fail(400, 'Plano indisponível.');
  const s = await sendPromoEmail({ name: r.name, email: r.email, phrase: r.phrase, plan, cents: r.cents, until: r.expires_at, url: `${origin}/p/${r.token}`, lineId: r.line_id, token: r.token });
  if (!s.ok) return { ok: false, reason: s.reason || 'O e-mail não foi enviado.' };
  run('UPDATE promo_links SET mail_at=? WHERE token=?', nowIso(), r.token);
  return { ok: true };
}
export const waSent = (token) => run('UPDATE promo_links SET wa_at=COALESCE(wa_at, ?) WHERE token=?', nowIso(), String(token || ''));
/** Abre o link curto. Vencido ou inexistente: vai para os planos com o preço normal. */
export function promoTarget(token, count) {
  const r = /^[A-Za-z0-9_-]{8,20}$/.test(String(token)) ? one('SELECT * FROM promo_links WHERE token=?', token) : null;
  if (!r || Date.parse(r.at) < Date.now() - 60 * DAY) return '/checkout/';
  if (count && !r.opened_at) run('UPDATE promo_links SET opened_at=? WHERE token=?', nowIso(), token);
  return r.target;
}
