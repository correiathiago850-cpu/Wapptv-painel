// PROMOÇÃO PELO WHATSAPP: o dono escolhe o plano e o preço, e o cliente recebe um link pessoal
// que já abre o pagamento com aquele valor.
//   Quem já tem acesso (vencido, ativo ou teste): página /renovar, presa ao acesso dele.
//   Quem só passou pelo checkout: /checkout com os dados preenchidos, preso ao e-mail dele.
import { randomBytes } from 'node:crypto';
import { db, one, run } from './db.js';
import { cachedLine } from './lines.js';
import { couponByCode, grantCoupon, emailKey } from './coupons.js';
import { createOffer, contact, endOfDayIn } from './offers.js';
import { newCart } from './funnel.js';
import { fail, nowIso, DAY } from './util.js';

db.exec(`CREATE TABLE IF NOT EXISTS promo_links (token TEXT PRIMARY KEY, at TEXT NOT NULL, line_id INTEGER, email_key TEXT, name TEXT, plan_name TEXT, cents INTEGER NOT NULL,
  coupon TEXT NOT NULL, offer_token TEXT, target TEXT NOT NULL, expires_at TEXT NOT NULL, opened_at TEXT);
CREATE INDEX IF NOT EXISTS promo_links_who ON promo_links(line_id, email_key);`);

/** Nome e contato de um acesso (ficha ou o que a pessoa digitou no checkout). */
export function contactAll(line) {
  const p = contact(line.id); const c = one('SELECT name, email, phone FROM checkout_profiles WHERE username=?', String(line.username || '')) || {};
  return { ...p, name: p.name || c.name || '', email: p.email || c.email || '', phone: p.phone || c.phone || line.whatsapp || '' };
}
const status = (r) => {
  if (!r) return null;
  const paid = r.offer_token ? one("SELECT 1 AS x FROM checkout_orders WHERE offer_token=? AND status IN ('fulfilled','manual','resolved')", r.offer_token)
    : one("SELECT 1 AS x FROM coupon_uses WHERE code=? AND email_key=? AND used_at>=?", r.coupon, r.email_key, r.at);
  return { at: r.at, cents: r.cents, plan: r.plan_name, opened: Boolean(r.opened_at), paid: Boolean(paid), expired: Date.parse(r.expires_at) < Date.now() };
};
export function promoInfo({ lineId, visitor }) {
  const l = lineId ? cachedLine(Number(lineId)) : null; const v = !l && visitor ? one('SELECT * FROM funnel_people WHERE visitor=?', String(visitor)) : null;
  if (!l && !v) fail(404, 'Pessoa não encontrada.');
  const c = l ? contactAll(l) : v;
  const last = l ? one('SELECT * FROM promo_links WHERE line_id=? ORDER BY at DESC LIMIT 1', l.id) : one('SELECT * FROM promo_links WHERE line_id IS NULL AND email_key=? ORDER BY at DESC LIMIT 1', v.email_key || '-');
  return { name: c.name || '', phone: c.phone || '', email: c.email || '', kind: !l ? 'parou' : l.isTrial ? 'teste' : l.expDate && Date.parse(l.expDate) < Date.now() ? 'vencido' : 'ativo', last: status(last), line: l, person: v };
}

export function createPromo(b, origin) {
  const info = promoInfo(b); const l = info.line; const days = [1, 2, 3, 7].includes(Number(b.days)) ? Number(b.days) : 3;
  const plan = one('SELECT * FROM sale_plans WHERE id=? AND active=1 AND is_test=0 AND price_cents>0', Number(b.planId)) || fail(400, 'Escolha o plano.');
  const cents = Math.round(Number(b.cents) || 0);
  if (cents < 100) fail(400, 'Digite um preço a partir de R$ 1,00.');
  if (cents >= plan.price_cents) fail(400, `O preço da promoção precisa ser menor que o normal (R$ ${(plan.price_cents / 100).toFixed(2).replace('.', ',')}).`);
  if (l?.trash) fail(400, 'Este acesso está na lixeira. Restaure antes de enviar a promoção.');
  if (!l && !info.email) fail(400, 'Esta pessoa não deixou o e-mail, então não dá para criar o link pessoal.');
  // Um cupom de preço final para cada combinação; só abre pelo link pessoal.
  const code = `ZAP${cents}P${plan.id}D${days}${l ? 'R' : ''}`; let c = couponByCode(code);
  if (!c) run('INSERT INTO coupons(code, type, value, active, max_uses, used_count, expires_at, scope, valid_days, first_only, bonus_days, renew_only, once, created_at) VALUES(?,?,?,1,0,0,NULL,?,?,0,0,?,0,?)', code, 'price', cents, `plan:${plan.id}`, days, l ? 1 : 0, nowIso());
  else if (!c.active) run('UPDATE coupons SET active=1 WHERE id=?', c.id);
  c = couponByCode(code);
  let target; let offerToken = null; let until;
  if (l) {
    const o = createOffer(l.id, 'zap', [code]); offerToken = o.token; until = o.expires_at;
    target = `/renovar/?o=${o.token}&m=pix`;
  } else {
    until = grantCoupon(c, info.email); const p = info.person;
    const cart = newCart({ email: info.email, key: emailKey(info.email), name: info.name, phone: info.phone, plan_id: plan.id, plan_name: plan.name, ref_code: p.ref_code, coupon: code }, 'zap');
    target = `/checkout/?volta=${cart.token}&plan=${plan.id}&cupom=${code}${p.ref_code ? `&ref=${encodeURIComponent(p.ref_code)}` : ''}`;
  }
  const token = randomBytes(8).toString('base64url');
  run('INSERT INTO promo_links(token, at, line_id, email_key, name, plan_name, cents, coupon, offer_token, target, expires_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    token, nowIso(), l?.id || null, l ? null : emailKey(info.email), info.name || null, plan.name, cents, code, offerToken, target, until || endOfDayIn(days));
  return { url: `${origin}/p/${token}`, until };
}
/** Abre o link curto. Vencido ou inexistente: vai para os planos com o preço normal. */
export function promoTarget(token, count) {
  const r = /^[A-Za-z0-9_-]{8,20}$/.test(String(token)) ? one('SELECT * FROM promo_links WHERE token=?', token) : null;
  if (!r || Date.parse(r.at) < Date.now() - 60 * DAY) return '/checkout/';
  if (count && !r.opened_at) run('UPDATE promo_links SET opened_at=? WHERE token=?', nowIso(), token);
  return r.target;
}
