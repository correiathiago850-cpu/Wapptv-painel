// RESULTADO DOS E-MAILS: qual e-mail automático trouxe cada pagamento.
//   link   = pagou pelo botão do e-mail          (certeza)
//   cupom  = usou o cupom que veio no e-mail     (certeza)
//   depois = pagou por outro caminho até 7 dias depois de receber (provável)
import { one, all, getSetting } from './db.js';
import { emailKey, phoneKey } from './coupons.js';
import { cachedLine } from './lines.js';
import { trialConfig, autoConfig } from './email.js';

const DAY = 86_400_000; const WINDOW = 7;
export const GROUPS = { carrinho: 'Pagamento de quem tinha parado', teste: 'Pagamento após o teste', renovacao: 'Pagamento de renovação', vencimento: 'Pagamento depois de vencer' };
export const STAGES = {
  cart_1h: ['carrinho', 'Faltou pagar (1 hora)'],
  trial_before1h: ['teste', 'Teste acabando'], trial_expired: ['teste', 'Teste acabou'], trial_after24h: ['teste', 'Convite 24 horas depois'], trial_after7d: ['teste', '50% aos 7 dias'], trial_repeat: ['teste', 'Tentou fazer outro teste'],
  before7: ['renovacao', 'Vence em 7 dias'], before3: ['renovacao', 'Vence em 3 dias'], before1: ['renovacao', 'Vence amanhã'], card_notice: ['renovacao', 'Aviso de cobrança no cartão'], card_fallback: ['renovacao', 'Cartão recusado'], upsell7: ['renovacao', 'Oferta de 3 meses ou 1 ano'],
  renew_1h: ['vencimento', 'Faltou renovar (1 hora)'], expired0: ['vencimento', 'Venceu hoje'], after3: ['vencimento', 'Sentimos sua falta (3 dias)'], after7: ['vencimento', 'Volte com 50% (7 dias)'], after7b: ['vencimento', '3 meses + 1 grátis (7 dias)'], after15: ['vencimento', 'Mensal com desconto (15 dias)'], after30: ['vencimento', '1 mês + 15 dias (30 dias)'],
};
/** Marca do e-mail no link do checkout: "trial_after24h.123" (123 = teste). */
export const cleanSrc = (v) => { const m = /^(trial_[a-z0-9]+|cart_1h)\.(\d{1,12})$/.exec(String(v || '')); return m && STAGES[m[1]] ? m[0] : null; };

const paidAt = (o) => o.paid_at || o.updated_at;
/** Prepara a busca uma vez e devolve a função que descobre a origem de um pedido. */
export function attributor() {
  const profs = all('SELECT line_id, email, phone FROM profiles').map((p) => ({ line: p.line_id, e: emailKey(p.email), p: phoneKey(p.phone) }));
  const trials = all("SELECT id, email_key, phone_key, device_id, email, username FROM free_trials").map((t) => ({ ...t, e: t.email_key || emailKey(t.email) }));
  const couponOf = {};
  for (const s of trialConfig().stages) if (s.coupon) couponOf[s.key] = [String(s.coupon).toUpperCase()];
  for (const s of autoConfig().stages) if (s.coupons?.length) couponOf[s.key] = s.coupons;
  { const k = (getSetting('automsg', {}) || {}).cart?.coupon ?? 'MENSAL1990'; if (k) couponOf.cart_1h = [k]; }
  return (o) => {
    if (o.status !== 'fulfilled' || !(o.amount_cents > 0) || o.mode === 'test') return null;
    const paid = paidAt(o);
    const out = (stage, how, sentAt) => ({ stage, group: STAGES[stage][0], label: STAGES[stage][1], how, sentAt: sentAt || null, paidAt: paid });
    if (o.offer_token) { const f = one('SELECT stage, created_at FROM offers WHERE token=?', o.offer_token); if (f && STAGES[f.stage]) return out(f.stage, 'link', f.created_at); }
    const src = cleanSrc(o.email_src);
    if (src) { const [st, id] = src.split('.'); return out(st, 'link', one('SELECT sent_at FROM email_log WHERE line_id=0 AND stage=? AND ref=?', st, `${st === 'cart_1h' ? 'cart' : 'ft'}${id}`)?.sent_at); }
    // E-mails que ESTA pessoa recebeu antes de pagar.
    const e = emailKey(o.payer_email); const p = phoneKey(o.payer_whatsapp); const sent = [];
    const lines = new Set(o.type === 'renew' && o.line_id ? [o.line_id] : profs.filter((x) => (e && x.e === e) || (p && x.p === p)).map((x) => x.line));
    for (const id of lines) sent.push(...all('SELECT stage, sent_at FROM email_log WHERE line_id=? AND sent_at<=? AND sent_at>=?', id, paid, new Date(Date.parse(paid) - 30 * DAY).toISOString()));
    if (o.type !== 'renew') for (const t of trials) if ((e && t.e === e) || (p && t.phone_key === p) || (o.device_id && t.device_id === o.device_id)) sent.push(...all('SELECT stage, sent_at FROM email_log WHERE line_id=0 AND ref=? AND sent_at<=? AND sent_at>=?', `ft${t.id}`, paid, new Date(Date.parse(paid) - 30 * DAY).toISOString()));
    if (o.type !== 'renew') sent.push(...all("SELECT l.stage, l.sent_at FROM cart_mails c JOIN email_log l ON l.line_id=0 AND l.stage='cart_1h' AND l.ref='cart'||c.id WHERE c.email_key=? AND l.sent_at<=?", e || '-', paid));
    const list = sent.filter((x) => STAGES[x.stage]).sort((a, b) => b.sent_at.localeCompare(a.sent_at));
    const byCoupon = o.coupon_code && list.find((x) => (couponOf[x.stage] || []).includes(o.coupon_code));
    if (byCoupon) return out(byCoupon.stage, 'cupom', byCoupon.sent_at);
    const last = list.find((x) => Date.parse(paid) - Date.parse(x.sent_at) <= WINDOW * DAY);
    return last ? out(last.stage, o.renew_cycle ? 'link' : 'depois', last.sent_at) : null;
  };
}

export function conversionReport(days) {
  const since = days > 0 ? new Date(Date.now() - days * DAY).toISOString() : '';
  const orders = all("SELECT * FROM checkout_orders WHERE status='fulfilled' AND amount_cents>0 AND mode!='test' AND COALESCE(paid_at, updated_at)>=? ORDER BY COALESCE(paid_at, updated_at) DESC", since);
  const find = attributor(); const items = [];
  for (const o of orders) {
    const c = find(o); if (!c) continue;
    const l = o.line_id ? cachedLine(o.line_id) : null;
    items.push({ ...c, ref: o.ref, name: o.payer_name || l?.username || o.payer_email || 'Cliente', username: l?.username || null, customerId: l?.id || null, planName: o.plan_name, amountCents: o.amount_cents, method: o.gateway, coupon: o.coupon_code || null });
  }
  const sum = (list) => ({ count: list.length, cents: list.reduce((s, x) => s + x.amountCents, 0), sure: list.filter((x) => x.how !== 'depois').length });
  const sentOf = (k) => one('SELECT COUNT(*) n FROM email_log WHERE stage=? AND sent_at>=?', k, since).n;
  return {
    days, windowDays: WINDOW, total: sum(items), allPaid: { count: orders.length, cents: orders.reduce((s, o) => s + o.amount_cents, 0) },
    groups: Object.entries(GROUPS).map(([key, title]) => ({
      key, title, ...sum(items.filter((x) => x.group === key)),
      stages: Object.entries(STAGES).filter(([, v]) => v[0] === key).map(([k, v]) => ({ key: k, label: v[1], sent: sentOf(k), ...sum(items.filter((x) => x.stage === k)) })),
    })),
    items: items.slice(0, 2000),
  };
}
