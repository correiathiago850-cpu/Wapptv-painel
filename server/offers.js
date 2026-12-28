// Link pessoal de renovação: /renovar/?o=TOKEN
// Fica preso ao ACESSO do cliente (line_id): o pagamento só renova aquele acesso, então
// não adianta repassar o link nem abrir em outro celular para ganhar outra conta.
import { randomBytes } from 'node:crypto';
import { one, run, all } from './db.js';
import { nowIso } from './util.js';
import { cachedLine } from './lines.js';
import { couponByCode, applyCoupon, benefitText, planFor, checkCoupon } from './coupons.js';

const ymdBr = (t) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'America/Fortaleza' });
export const endOfDayIn = (days) => new Date(`${ymdBr(Date.now() + days * 86_400_000)}T23:59:59-03:00`).toISOString();

const usable = (code) => { const c = couponByCode(code); return c && c.active ? c : null; };
/** Cria o link. Com cupons, o prazo é o do cupom (3 dias), contado do envio. */
export function createOffer(lineId, stage, codes = []) {
  const list = codes.map(usable).filter(Boolean);
  const token = randomBytes(18).toString('base64url');
  const expires = list.length ? endOfDayIn(Math.min(...list.map((c) => c.valid_days || 3))) : null;
  run('INSERT INTO offers(token, line_id, stage, codes, expires_at, created_at) VALUES(?,?,?,?,?,?)',
    token, Number(lineId), stage, JSON.stringify(list.map((c) => c.code)), expires, nowIso());
  return offerBy(token);
}
export const offerBy = (token) => one('SELECT * FROM offers WHERE token=?', String(token || ''));
export const dropOffer = (token) => run('DELETE FROM offers WHERE token=? AND used_at IS NULL', token);

const months = (d) => { const m = Math.round(d / 30.4); return m === 1 ? '1 mês' : m === 12 ? '1 ano' : `${m} meses`; };
/** Opção de promoção pronta para mostrar no e-mail e na página. */
export function promoOption(code) {
  const c = usable(code); const plan = c && planFor(c);
  if (!plan) return null;
  const a = applyCoupon(c, plan); const benefit = benefitText(c, plan);
  if (c.type === 'price') return { coupon: c.code, planId: plan.id, planName: plan.name, days: plan.days, bonusDays: 0, cents: a.cents, oldCents: plan.price_cents, title: months(plan.days), benefit };
  const extra = a.bonusDays ? ` + ${benefit}` : '';
  return {
    coupon: c.code, planId: plan.id, planName: plan.name, days: plan.days, bonusDays: a.bonusDays,
    cents: a.cents, oldCents: a.cents < plan.price_cents ? plan.price_cents : 0,
    title: c.type === 'months' ? `Pegue o plano anual pagando só ${c.value} meses` : `${months(plan.days)}${extra}`, benefit,
  };
}
export function planOptions(offer) {
  const plans = all('SELECT * FROM sale_plans WHERE active=1 AND is_test=0 AND price_cents>0 ORDER BY sort, id');
  const line = cachedLine(offer.line_id);
  const promos = (offer.used_at || !offer.expires_at || Date.parse(offer.expires_at) < Date.now() ? [] : JSON.parse(offer.codes))
    .filter((code) => { const p = usable(code); const pl = p && planFor(p); return pl && line && checkCoupon(code, { plan: pl, lineId: line.id, offer, ...contact(line.id) }).ok; })
    .map(promoOption).filter(Boolean);
  const normal = plans.filter((p) => !promos.some((o) => o.planId === p.id))
    .map((p) => ({ coupon: '', planId: p.id, planName: p.name, days: p.days, bonusDays: 0, cents: p.price_cents, oldCents: p.old_price_cents > p.price_cents ? p.old_price_cents : 0, title: months(p.days), benefit: '' }));
  return { promos, normal };
}
export const contact = (lineId) => { const p = one('SELECT name, email, phone, cpf, plan_id FROM profiles WHERE line_id=?', Number(lineId)) || {}; return p; };

/** Plano que o cliente usa hoje: o salvo na ficha ou o do último pagamento (pela duração). */
export function currentPlan(lineId, planId) {
  if (planId && one('SELECT 1 AS x FROM sale_plans WHERE id=? AND active=1 AND is_test=0 AND price_cents>0', planId)) return planId;
  const p = one("SELECT period_days, period_months FROM payments WHERE line_id=? AND status='valid' ORDER BY id DESC LIMIT 1", Number(lineId));
  const days = p?.period_days || (p?.period_months || 0) * 30;
  return (days && one('SELECT id FROM sale_plans WHERE active=1 AND is_test=0 AND price_cents>0 AND ABS(days-?)<=6 ORDER BY sort, id LIMIT 1', days)?.id) || null;
}

const cardSub = (lineId) => one("SELECT * FROM subscriptions WHERE line_id=? AND method='card' AND status!='cancelled' ORDER BY id DESC LIMIT 1", Number(lineId));
/** Como este cliente costuma pagar: 'card' ou 'pix'. */
export function payMethod(lineId) {
  if (cardSub(lineId)) return 'card';
  const p = one("SELECT method FROM payments WHERE line_id=? AND status='valid' ORDER BY id DESC LIMIT 1", Number(lineId));
  return p?.method === 'cartao' ? 'card' : 'pix';
}
/** Tem cobrança automática funcionando? Então não precisa de lembrete para pagar. */
// Ativa, ou pausada só porque um plano maior já está pago (volta sozinha perto do vencimento).
const LIVE = "(status='authorized' OR (status='paused' AND paused_reason='long_plan'))";
/** Cartão salvo que renova sozinho: o cliente confirma, troca o cartão ou muda a forma de pagar. */
export const savedCardSub = (lineId) => one(`SELECT * FROM subscriptions WHERE line_id=? AND method='card' AND gateway='mercadopago' AND ${LIVE} AND fail_count=0 ORDER BY id DESC LIMIT 1`, Number(lineId));
/** Já tem renovação automática no cartão (mesmo com recusa ou pausada): pagar no cartão mantém o cartão salvo. */
export const keepsCard = (lineId) => Boolean(lineId && one("SELECT 1 AS x FROM subscriptions WHERE line_id=? AND method='card' AND gateway='mercadopago' AND status IN ('authorized','paused')", Number(lineId)));
/** Cartão salvo que o banco recusou e ainda não foi resolvido. */
export function refusedCard(lineId) {
  const s = one("SELECT card_masked, status, fail_count FROM subscriptions WHERE line_id=? AND method='card' AND gateway='mercadopago' AND status NOT IN ('cancelled','cancel_pending') ORDER BY id DESC LIMIT 1", Number(lineId));
  return s?.fail_count > 0 ? { masked: s.card_masked || '' } : null;
}
export function savedCard(lineId) {
  const s = savedCardSub(lineId);
  if (!s) return null;
  const plan = one('SELECT days, name FROM sale_plans WHERE id=?', s.next_plan_id || s.plan_id);
  const paused = s.status === 'paused' && s.reactivate_at ? new Date(Date.parse(s.reactivate_at) + 12 * 86_400_000).toISOString() : null;
  return { masked: s.card_masked || '', next: paused || s.next_charge_at || cachedLine(lineId)?.expDate || null, paused: Boolean(paused), cents: s.next_cents || s.full_cents || s.amount_cents,
    planId: s.next_plan_id || s.plan_id, plan: plan ? months(plan.days) : '' };
}
export const autoRenewOk = (lineId) => Boolean(one(`SELECT 1 AS x FROM subscriptions WHERE line_id=? AND ${LIVE} AND fail_count=0`, Number(lineId)));
