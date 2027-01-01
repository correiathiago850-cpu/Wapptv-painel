// Quem tentou fazer o teste grátis DE NOVO (bloqueado) e qual foi o primeiro teste dessa pessoa.
import { all, one, run, db, getSetting, setSetting } from './db.js';
import { emailKey, phoneKey, alreadyCustomer } from './coupons.js';
import { cachedLines } from './lines.js';
import { open } from './crypto-box.js';
import { nowIso } from './util.js';

db.exec(`CREATE TABLE IF NOT EXISTS trial_repeats (id INTEGER PRIMARY KEY, at TEXT NOT NULL, name TEXT, email TEXT, whatsapp TEXT,
  reason TEXT NOT NULL, ip TEXT, email_key TEXT, phone_key TEXT, device_id TEXT)`);
db.exec('CREATE TABLE IF NOT EXISTS trial_calls (key TEXT PRIMARY KEY, at TEXT NOT NULL)'); // quem o dono já chamou no WhatsApp
const add = (x) => run('INSERT INTO trial_repeats(at, name, email, whatsapp, reason, ip, email_key, phone_key, device_id) VALUES(?,?,?,?,?,?,?,?,?)',
  x.at, x.name || '', x.email || '', x.whatsapp || '', x.reason, x.ip || '', emailKey(x.email) || null, phoneKey(x.whatsapp) || null, x.deviceId || null);
// Uma vez só: aproveita os bloqueios antigos do histórico (que guardava só e-mail, motivo e internet).
if (!getSetting('trial_repeats_seeded', null)) {
  for (const a of all("SELECT at, actor_name, detail FROM audit WHERE action='free_trial.blocked' ORDER BY id")) {
    const m = /repetido por (\w+)(?: \((.*)\))?/.exec(a.detail || '');
    if (m) add({ at: a.at, email: a.actor_name, reason: m[1], ip: m[2] });
  }
  setSetting('trial_repeats_seeded', nowIso());
}

/** Anota a tentativa. Cliques seguidos com os mesmos dados contam uma vez. */
export function noteRepeat(x) {
  const since = new Date(Date.now() - 5 * 60_000).toISOString();
  if (one('SELECT 1 AS x FROM trial_repeats WHERE at>? AND reason=? AND ip=? AND COALESCE(email_key,\'\')=? AND COALESCE(phone_key,\'\')=?', since, x.reason, x.ip || '', emailKey(x.email) || '', phoneKey(x.whatsapp) || '')) return;
  add({ ...x, at: nowIso() });
}

function trials() {
  const list = all("SELECT f.*, COALESCE(o.payer_name, f.name) AS name FROM free_trials f LEFT JOIN checkout_orders o ON o.ref=f.order_ref WHERE f.username!=''")
    .map((t) => ({ ft: t.id, ends: t.ends_at || null, name: t.name || '', email: t.email || '', phone: t.whatsapp || '', username: t.username, at: t.created_at, ip: t.ip, device: t.device_id, e: t.email_key || emailKey(t.email), p: t.phone_key || phoneKey(t.whatsapp) }));
  // "Zerar testes" apaga a lista acima; o pedido do teste continua guardado.
  const have = new Set(list.map((t) => t.username));
  for (const o of all("SELECT * FROM checkout_orders WHERE status='test_fulfilled' AND amount_cents=0")) {
    let username = ''; try { username = JSON.parse(open(o.result) || '{}').username || ''; } catch { /* sem dados */ }
    if (!username || have.has(username)) continue;
    list.push({ name: o.payer_name || '', email: o.payer_email || '', phone: o.payer_whatsapp || '', username, at: o.created_at, ip: '', device: o.device_id, e: emailKey(o.payer_email), p: phoneKey(o.payer_whatsapp) });
  }
  return list.sort((a, b) => a.at.localeCompare(b.at)); // o mais antigo primeiro
}

export function repeatReport(q = '') {
  const list = trials(); const byUser = new Map(cachedLines().map((l) => [l.username, l])); const groups = new Map();
  for (const r of all('SELECT * FROM trial_repeats ORDER BY at DESC, id DESC LIMIT 2000')) {
    const old = list.filter((t) => t.at <= r.at);
    const same = (t) => (r.device_id && t.device === r.device_id ? 'device' : r.email_key && t.e === r.email_key ? 'email' : r.phone_key && t.p === r.phone_key ? 'phone' : '');
    // Certeza (aparelho, e-mail, WhatsApp) vale mais que a internet, que a família toda divide.
    const first = old.find(same) || old.find((t) => r.ip && t.ip === r.ip) || null;
    const by = first ? same(first) || 'ip' : r.reason;
    const key = first ? `${first.username}|${by === 'ip' ? r.email_key || 'ip' : ''}` : `x${r.email_key || r.ip || r.id}`;
    if (!groups.has(key)) {
      const l = first && byUser.get(first.username);
      groups.set(key, { key, calledAt: one('SELECT at FROM trial_calls WHERE key=?', key)?.at || null, sure: by !== 'ip', by: new Set(), attempts: [], first: first && { ft: first.ft || null, ends: first.ends || null, name: first.name, email: first.email, phone: first.phone, username: first.username, at: first.at, customerId: l?.id || null, paid: alreadyCustomer({ email: first.email, phone: first.phone, lineId: l?.id }) } });
    }
    const g = groups.get(key); g.by.add(by);
    g.attempts.push({ at: r.at, name: r.name, email: r.email, phone: r.whatsapp, newData: Boolean(first && ((r.email_key && first.e && r.email_key !== first.e) || (r.phone_key && first.p && r.phone_key !== first.p))) });
  }
  const s = String(q).trim().toLowerCase(); const num = /[a-z@]/.test(s) ? '' : s.replace(/\D/g, '');
  const hit = (x) => x && ([x.name, x.email, x.username].some((v) => String(v || '').toLowerCase().includes(s)) || (num.length >= 4 && String(x.phone || '').replace(/\D/g, '').includes(num)));
  const items = [...groups.values()].filter((g) => !s || hit(g.first) || g.attempts.some(hit)).map((g) => ({ ...g, by: [...g.by], total: g.attempts.length, attempts: g.attempts.slice(0, 20) }));
  return { people: items.length, attempts: items.reduce((n, g) => n + g.total, 0), items: items.slice(0, 200) };
}

export const markCalled = (key) => run('INSERT INTO trial_calls(key, at) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET at=excluded.at', String(key).slice(0, 200), nowIso());

/** Quem deve receber o e-mail automático: tentou de novo há 1 h ou mais (até 3 dias), é a
 *  mesma pessoa com certeza, o primeiro teste já acabou e ainda não assinou. */
export function repeatsToEmail() {
  const now = Date.now(); const H = 3600_000;
  return repeatReport().items.filter((g) => {
    const last = Date.parse(g.attempts[0].at);
    return g.sure && g.first?.ft && !g.first.paid && now - last >= H && now - last <= 72 * H && now >= (Date.parse(g.first.ends || '') || Date.parse(g.first.at) + 4 * H);
  }).map((g) => one('SELECT * FROM free_trials WHERE id=?', g.first.ft)).filter((t) => t?.email);
}
