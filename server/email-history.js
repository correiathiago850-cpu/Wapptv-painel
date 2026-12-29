// E-mails automáticos já enviados: por cliente (ficha) e lista geral com busca.
// Só entram os que o Resend ACEITOU; "enviado" não garante que caiu na caixa de entrada.
import { all, one } from './db.js';
import { emailKey, phoneKey } from './coupons.js';
import { cachedLines } from './lines.js';
import { STAGES } from './conversions.js';

const OTHER = { trial_welcome: 'Teste liberado (usuário e senha)', welcome: 'Compra confirmada (usuário e senha)', renewed: 'Renovação confirmada', referral_invite: 'Indique e ganhe dinheiro', promo: 'Promoção enviada por você', review10: 'Pedir avaliação' };
const GROUP = { carrinho: 'Compra', teste: 'Teste', renovacao: 'Renovação', vencimento: 'Vencido' };
const labelOf = (s) => STAGES[s]?.[1] || OTHER[s] || s;
const groupOf = (s) => (STAGES[s] ? GROUP[STAGES[s][0]] : s === 'review10' ? 'Avaliação' : s === 'promo' ? 'Promoção' : s === 'referral_invite' ? 'Indicação' : 'Acesso');
// Situação no Resend. bad = precisa de atenção.
const STATUS = {
  delivered: ['Entregue', 'ok'], opened: ['Aberto', 'ok'], clicked: ['Clicou no e-mail', 'ok'],
  sent: ['A caminho', ''], queued: ['A caminho', ''], scheduled: ['A caminho', ''], delivery_delayed: ['Atrasado', 'wait'],
  bounced: ['Devolvido', 'bad'], failed: ['Falhou', 'bad'], suppressed: ['Bloqueado', 'bad'], canceled: ['Cancelado', 'bad'], complained: ['Marcou como spam', 'bad'],
};
const statusOf = (id) => { const e = id ? one('SELECT event FROM email_deliveries WHERE id=?', id)?.event : null; const s = STATUS[e]; return s ? { key: e, label: s[0], tone: s[1] } : { key: '', label: 'Enviado', tone: '' }; };
const view = (r) => ({ stage: r.stage, label: labelOf(r.stage), group: groupOf(r.stage), sentAt: r.sent_at, status: statusOf(r.resend_id) });

export function emailsOfLine(line) {
  const c = one('SELECT name, email FROM checkout_profiles WHERE username=?', String(line.username || ''));
  const email = one('SELECT email FROM profiles WHERE line_id=?', line.id)?.email || c?.email || '';
  const key = emailKey(email);
  const rows = all('SELECT * FROM email_log WHERE line_id=?', line.id);
  // Quem testou antes de assinar: os e-mails do teste ficam ligados ao teste, não à conta.
  for (const t of all('SELECT id, email, email_key, username FROM free_trials')) {
    if (t.username === line.username || (key && (t.email_key || emailKey(t.email)) === key)) rows.push(...all('SELECT * FROM email_log WHERE line_id=0 AND ref=?', `ft${t.id}`));
  }
  if (key) rows.push(...all("SELECT * FROM email_log WHERE line_id=0 AND stage='referral_invite' AND ref=?", key));
  if (key) rows.push(...all("SELECT l.* FROM cart_mails c JOIN email_log l ON l.line_id=0 AND l.stage='cart_1h' AND l.ref='cart'||c.id WHERE c.email_key=?", key));
  const optout = Boolean(key && one('SELECT 1 AS x FROM email_optout WHERE email_key=?', key));
  return { email, optout, items: rows.sort((a, b) => b.sent_at.localeCompare(a.sent_at)).map(view) };
}

/** Prepara a busca e devolve quem recebeu cada registro. */
export function recipientOf() {
  const lines = cachedLines(); const byId = new Map(lines.map((l) => [l.id, l])); const byUser = new Map(lines.map((l) => [l.username, l]));
  const prof = new Map(all('SELECT line_id, name, email, phone FROM profiles').map((p) => [p.line_id, p]));
  const chk = new Map(all('SELECT username, name, email, phone FROM checkout_profiles').map((p) => [p.username, p]));
  const trials = all('SELECT f.id, f.email, f.whatsapp, f.username, f.email_key, o.payer_name AS name FROM free_trials f LEFT JOIN checkout_orders o ON o.ref=f.order_ref ORDER BY f.id');
  const byTrial = new Map(trials.map((t) => [`ft${t.id}`, t])); const people = new Map();
  for (const t of trials) people.set(t.email_key || emailKey(t.email), { name: t.name, email: t.email, phone: t.whatsapp, line: byUser.get(t.username) });
  for (const [id, p] of prof) if (byId.has(id) && emailKey(p.email)) people.set(emailKey(p.email), { ...p, line: byId.get(id) });
  return (r) => {
    if (r.line_id) { const l = byId.get(r.line_id); const p = prof.get(r.line_id) || {}; const c = chk.get(l?.username) || {}; return { name: p.name || c.name, email: p.email || c.email, phone: p.phone || c.phone || l?.whatsapp, line: l }; }
    const t = byTrial.get(r.ref);
    if (t) return { name: t.name, email: t.email, phone: t.whatsapp, line: byUser.get(t.username) || people.get(t.email_key || emailKey(t.email))?.line, username: t.username };
    if (r.stage === 'promo') { const c = one('SELECT * FROM promo_links WHERE token=?', r.ref.slice(6)); return c ? { name: c.name, email: c.email, phone: c.phone, line: people.get(c.email_key)?.line } : {}; }
    if (r.stage === 'cart_1h') { const c = one('SELECT * FROM cart_mails WHERE id=?', Number(r.ref.slice(4)) || 0); return c ? { name: c.name, email: c.email, phone: c.phone, line: people.get(c.email_key)?.line } : {}; }
    return r.stage === 'referral_invite' ? people.get(r.ref) || { email: r.ref } : {};
  };
}

export function emailHistory({ q = '', stage = '', status = '', page = 1, per = 50 } = {}) {
  const who = recipientOf();
  const s = String(q).trim().toLowerCase(); const num = /[a-z@]/.test(s) ? '' : s.replace(/\D/g, '');
  const pk = phoneKey(num);
  let rows = all(`SELECT * FROM email_log ${stage ? 'WHERE stage=?' : ''} ORDER BY sent_at DESC, id DESC`, ...(stage ? [stage] : [])).map((r) => ({ r, w: who(r) }));
  if (s) rows = rows.filter(({ w }) => [w.name, w.email, w.line?.username, w.username].some((x) => String(x || '').toLowerCase().includes(s)) || (num.length >= 4 && (String(w.phone || '').replace(/\D/g, '').includes(num) || (pk && phoneKey(w.phone) === pk))));
  const events = new Map(all('SELECT id, event FROM email_deliveries').map((d) => [d.id, d.event]));
  const kind = (r) => { const e = events.get(r.resend_id); return !STATUS[e] ? 'unknown' : STATUS[e][1] === 'ok' ? 'ok' : e === 'complained' ? 'spam' : STATUS[e][1] === 'bad' ? 'bad' : 'wait'; };
  const counts = { ok: 0, bad: 0, spam: 0, wait: 0, unknown: 0 };
  for (const { r } of rows) counts[kind(r)]++;
  if (status) rows = rows.filter(({ r }) => kind(r) === status);
  const pg = Math.max(1, Number(page) || 1);
  return {
    counts, total: rows.length, page: pg, pages: Math.max(1, Math.ceil(rows.length / per)),
    stages: Object.keys({ ...OTHER, ...STAGES }).map((k) => ({ key: k, label: labelOf(k) })),
    items: rows.slice((pg - 1) * per, pg * per).map(({ r, w }) => ({ ...view(r), name: w.name || w.line?.username || w.username || w.email || `Conta ${r.line_id} (não está mais na lista)`, email: w.email || '', username: w.line?.username || w.username || '', customerId: w.line?.id || null })),
  };
}
