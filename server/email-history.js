// E-mails automáticos já enviados: por cliente (ficha) e lista geral com busca.
// Só entram os que o Resend ACEITOU; "enviado" não garante que caiu na caixa de entrada.
import { all, one } from './db.js';
import { emailKey, phoneKey } from './coupons.js';
import { cachedLines } from './lines.js';
import { STAGES } from './conversions.js';

const OTHER = { trial_welcome: 'Teste liberado (usuário e senha)', welcome: 'Compra confirmada (usuário e senha)', renewed: 'Renovação confirmada', referral_invite: 'Indique e ganhe dinheiro' };
const GROUP = { teste: 'Teste', renovacao: 'Renovação', vencimento: 'Vencido' };
const labelOf = (s) => STAGES[s]?.[1] || OTHER[s] || s;
const groupOf = (s) => (STAGES[s] ? GROUP[STAGES[s][0]] : s === 'referral_invite' ? 'Indicação' : 'Acesso');
const view = (r) => ({ stage: r.stage, label: labelOf(r.stage), group: groupOf(r.stage), sentAt: r.sent_at });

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
  const optout = Boolean(key && one('SELECT 1 AS x FROM email_optout WHERE email_key=?', key));
  return { email, optout, items: rows.sort((a, b) => b.sent_at.localeCompare(a.sent_at)).map(view) };
}

export function emailHistory({ q = '', stage = '', page = 1, per = 50 } = {}) {
  const lines = cachedLines(); const byId = new Map(lines.map((l) => [l.id, l])); const byUser = new Map(lines.map((l) => [l.username, l]));
  const prof = new Map(all('SELECT line_id, name, email, phone FROM profiles').map((p) => [p.line_id, p]));
  const chk = new Map(all('SELECT username, name, email, phone FROM checkout_profiles').map((p) => [p.username, p]));
  const trials = all('SELECT f.id, f.email, f.whatsapp, f.username, f.email_key, o.payer_name AS name FROM free_trials f LEFT JOIN checkout_orders o ON o.ref=f.order_ref ORDER BY f.id');
  const byTrial = new Map(trials.map((t) => [`ft${t.id}`, t])); const people = new Map();
  for (const t of trials) people.set(t.email_key || emailKey(t.email), { name: t.name, email: t.email, phone: t.whatsapp, line: byUser.get(t.username) });
  for (const [id, p] of prof) if (byId.has(id) && emailKey(p.email)) people.set(emailKey(p.email), { ...p, line: byId.get(id) });
  const who = (r) => {
    if (r.line_id) { const l = byId.get(r.line_id); const p = prof.get(r.line_id) || {}; const c = chk.get(l?.username) || {}; return { name: p.name || c.name, email: p.email || c.email, phone: p.phone || c.phone || l?.whatsapp, line: l }; }
    const t = byTrial.get(r.ref);
    if (t) return { name: t.name, email: t.email, phone: t.whatsapp, line: byUser.get(t.username) || people.get(t.email_key || emailKey(t.email))?.line, username: t.username };
    return r.stage === 'referral_invite' ? people.get(r.ref) || { email: r.ref } : {};
  };
  const s = String(q).trim().toLowerCase(); const num = /[a-z@]/.test(s) ? '' : s.replace(/\D/g, '');
  const pk = phoneKey(num);
  let rows = all(`SELECT * FROM email_log ${stage ? 'WHERE stage=?' : ''} ORDER BY sent_at DESC, id DESC`, ...(stage ? [stage] : [])).map((r) => ({ r, w: who(r) }));
  if (s) rows = rows.filter(({ w }) => [w.name, w.email, w.line?.username, w.username].some((x) => String(x || '').toLowerCase().includes(s)) || (num.length >= 4 && (String(w.phone || '').replace(/\D/g, '').includes(num) || (pk && phoneKey(w.phone) === pk))));
  const pg = Math.max(1, Number(page) || 1);
  return {
    total: rows.length, page: pg, pages: Math.max(1, Math.ceil(rows.length / per)),
    stages: Object.keys({ ...OTHER, ...STAGES }).map((k) => ({ key: k, label: labelOf(k) })),
    items: rows.slice((pg - 1) * per, pg * per).map(({ r, w }) => ({ ...view(r), name: w.name || w.line?.username || w.username || w.email || `Conta ${r.line_id} (não está mais na lista)`, email: w.email || '', username: w.line?.username || w.username || '', customerId: w.line?.id || null })),
  };
}
