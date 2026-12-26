// Situação de cada e-mail (entregue, devolvido, spam…), lida da lista do Resend.
// A chave de envio pode ser "só envio", que não lê a lista: aí o dono cadastra uma chave
// de leitura (Full access), guardada criptografada e usada SÓ aqui.
import { one, all, run, getSetting, setSetting } from './db.js';
import { open, seal } from './crypto-box.js';
import { emailKey } from './coupons.js';
import { recipientOf } from './email-history.js';
import { log, nowIso, fail } from './util.js';

const API = 'https://api.resend.com/emails'; const DAY = 86_400_000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function readKey() {
  const s = getSetting('automsg', {}) || {};
  return open(s.resend_read_key_enc || '') || open(s.resend_key_enc || '') || '';
}
async function listPage(key, after = '', limit = 100) {
  for (let i = 0; ; i++) {
    let r;
    try { r = await fetch(`${API}?limit=${limit}${after ? `&after=${encodeURIComponent(after)}` : ''}`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(20_000) }); } catch { throw Object.assign(new Error('O Resend não respondeu. Tente de novo.'), { code: 'network' }); }
    if (r.status === 429 && i < 4) { await sleep(1500 * (i + 1)); continue; } // o envio tem prioridade
    const d = await r.json().catch(() => ({}));
    if (r.ok) return d;
    const restricted = d.name === 'restricted_api_key' || /restricted/i.test(d.message || '');
    throw Object.assign(new Error(restricted ? 'Esta chave só envia e-mails, não consegue ler a situação deles. Crie uma com "Full access".' : r.status === 401 || r.status === 403 ? 'O Resend não aceitou esta chave.' : `O Resend respondeu com erro (${r.status}).`), { code: restricted ? 'restricted' : r.status === 401 || r.status === 403 ? 'invalid' : 'http' });
  }
}
const iso = (v) => { const t = Date.parse(String(v || '').replace(' ', 'T').replace(/\+00$/, 'Z').replace(/(\.\d{3})\d+/, '$1')); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

/** Liga os registros antigos (sem o código do Resend) pelo destinatário e horário. */
function linkOld() {
  const rows = all('SELECT * FROM email_log WHERE resend_id IS NULL ORDER BY sent_at');
  if (!rows.length) return;
  const who = recipientOf(); const used = new Set(all('SELECT resend_id FROM email_log WHERE resend_id IS NOT NULL').map((x) => x.resend_id));
  const by = new Map();
  for (const d of all('SELECT id, to_key, created_at FROM email_deliveries')) { if (!used.has(d.id)) by.set(d.to_key, [...(by.get(d.to_key) || []), d]); }
  for (const r of rows) {
    const t = Date.parse(r.sent_at);
    const near = (by.get(emailKey(who(r).email)) || []).filter((d) => !used.has(d.id) && Math.abs(Date.parse(d.created_at) - t) < 120_000).sort((a, b) => Math.abs(Date.parse(a.created_at) - t) - Math.abs(Date.parse(b.created_at) - t))[0];
    if (near) { used.add(near.id); run('UPDATE email_log SET resend_id=? WHERE id=?', near.id, r.id); }
  }
}

let running = null;
/** Na primeira vez lê tudo; depois só o recente (até alcançar o que já tem e não muda mais). */
export function syncDeliveries() {
  running ??= (async () => {
    const st = getSetting('mail_track', {}) || {};
    try {
      const key = readKey();
      if (!key) throw Object.assign(new Error('Falta a chave do Resend.'), { code: 'nokey' });
      const settled = new Date(Date.now() - 3 * DAY).toISOString(); let after = ''; let full = Boolean(st.full);
      for (let p = 0; p < 200; p++) {
        const d = await listPage(key, after); const list = d.data || [];
        let news = 0;
        for (const m of list) {
          const to = Array.isArray(m.to) ? m.to[0] : m.to; const at = iso(m.created_at);
          if (!m.id || !at) continue;
          if (at > settled || !one('SELECT 1 AS x FROM email_deliveries WHERE id=?', m.id)) news++;
          run('INSERT INTO email_deliveries(id, to_key, subject, created_at, event, updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET event=excluded.event, updated_at=excluded.updated_at',
            m.id, emailKey(to) || String(to || ''), String(m.subject || '').slice(0, 200), at, String(m.last_event || 'sent'), nowIso());
        }
        if (!d.has_more || !list.length) { full = true; break; }
        if (full && !news) break;
        after = list[list.length - 1].id;
        await sleep(700);
      }
      linkOld();
      setSetting('mail_track', { full, at: nowIso(), error: '', code: '' });
    } catch (e) {
      log('Situação dos e-mails não atualizada:', e.message);
      setSetting('mail_track', { ...st, error: e.message, code: e.code || 'http' });
    }
    return trackStatus();
  })().finally(() => { running = null; });
  return running;
}
export function trackStatus() {
  const s = getSetting('mail_track', {}) || {};
  return { at: s.at || null, error: s.error || '', needKey: ['restricted', 'invalid', 'nokey'].includes(s.code), running: Boolean(running) };
}
export async function saveReadKey(raw) {
  const key = String(raw || '').trim();
  if (!/^re_\w{8,}/.test(key)) fail(400, 'A chave do Resend começa com "re_". Copie de novo e cole aqui.');
  try { await listPage(key, '', 1); } catch (e) { fail(400, e.message); }
  setSetting('automsg', { ...(getSetting('automsg', {}) || {}), resend_read_key_enc: seal(key) });
  return syncDeliveries();
}
