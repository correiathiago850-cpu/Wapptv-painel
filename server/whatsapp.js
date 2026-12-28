// WHATSAPP AUTOMÁTICO pela API oficial da Meta (Cloud API).
//   - Só escreve para quem marcou que aceita receber avisos no WhatsApp (teste ou checkout).
//   - Limite de mensagens por dia, contado aqui (começa em 4). Nunca envia de madrugada.
//   - A mesma mensagem nunca sai duas vezes para o mesmo pedido, mesmo que o servidor reinicie.
//   - Respostas das pessoas chegam no painel; quem responde PARAR não recebe mais.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { db, one, all, run, getSetting, setSetting } from './db.js';
import { seal, open } from './crypto-box.js';
import { phoneKey } from './coupons.js';
import { fail, log, nowIso, DAY } from './util.js';

db.exec(`CREATE TABLE IF NOT EXISTS wa_msgs (id INTEGER PRIMARY KEY, key TEXT UNIQUE, dir TEXT NOT NULL DEFAULT 'out', kind TEXT NOT NULL, phone TEXT NOT NULL, phone_key TEXT, name TEXT, body TEXT, params TEXT,
  status TEXT NOT NULL, due_at TEXT, expires_at TEXT, at TEXT NOT NULL, sent_at TEXT, wamid TEXT UNIQUE, error TEXT, seen INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS wa_msgs_status ON wa_msgs(status, due_at);
CREATE INDEX IF NOT EXISTS wa_msgs_phone ON wa_msgs(phone_key, id);
CREATE TABLE IF NOT EXISTS wa_consent (phone_key TEXT PRIMARY KEY, phone TEXT NOT NULL, ok_at TEXT, stop_at TEXT);`);

const BASE = process.env.WA_API_URL || 'https://graph.facebook.com/v25.0';
const HOUR = 3600_000; const TZ = 'America/Fortaleza';
const STOP = /^\s*(parar|pare|para|sair|stop|cancelar|descadastrar)\s*[.!]*\s*$/i;

/** Modelos: a Meta aprova o texto antes. Mudar o texto exige um nome novo. */
export const TEMPLATES = {
  teste: { name: 'wapptv_teste_ajuda', label: 'Ajuda durante o teste', when: '1 hora depois de liberar o teste', delay: HOUR, ttl: 3 * HOUR, sample: ['Maria'],
    text: 'Oi, {{1}}! Seu teste grátis da Wapp TV está liberado. Conseguiu assistir? Se precisar de ajuda para instalar, responda esta mensagem dizendo qual aparelho você usa: celular, TV ou TV Box.' },
  compra: { name: 'wapptv_compra_confirmada', label: 'Compra confirmada', when: 'Logo depois do pagamento', delay: 0, ttl: 12 * HOUR, sample: ['Maria', 'maria123'],
    text: 'Oi, {{1}}! Seu pagamento foi confirmado e sua assinatura da Wapp TV está ativa. Seu usuário é {{2}} e a senha foi enviada para o seu e-mail. Se precisar de ajuda para instalar, responda esta mensagem.' },
};
const FOOTER = 'Responda PARAR para não receber mais.';
const fillText = (t, params) => t.replace(/\{\{(\d)\}\}/g, (_, n) => params[n - 1] || '');

function cfg() {
  const s = getSetting('whatsapp', {}) || {}; const un = (v) => { try { return v ? open(v) || '' : ''; } catch { return ''; } };
  return { enabled: Boolean(s.enabled), teste: s.teste !== false, compra: s.compra !== false, perDay: Math.min(100, Math.max(1, Number(s.perDay) || 4)), phoneId: s.phoneId || '', wabaId: s.wabaId || '',
    token: un(s.token_enc), appSecret: un(s.secret_enc), verify: s.verify || '', approved: s.approved || {}, number: s.number || '', problem: s.problem || '' };
}
const patch = (x) => setSetting('whatsapp', { ...(getSetting('whatsapp', {}) || {}), ...x });
const ready = (c) => Boolean(c.token && c.phoneId);
/** O site só mostra a caixinha "aceito receber" quando o envio está ligado. */
export const waOptin = () => { const c = cfg(); return c.enabled && ready(c); };

export function saveConfig(b) {
  const next = {}; const id = (v, l) => { const d = String(v || '').trim(); if (d && !/^\d{5,25}$/.test(d)) fail(400, `${l}: digite só os números.`); return d; };
  if ('phoneId' in b) next.phoneId = id(b.phoneId, 'ID do número');
  if ('wabaId' in b) next.wabaId = id(b.wabaId, 'ID da conta do WhatsApp');
  if (String(b.token || '').trim()) { next.token_enc = seal(String(b.token).trim()); next.problem = ''; }
  if (String(b.appSecret || '').trim()) next.secret_enc = seal(String(b.appSecret).trim());
  if ('perDay' in b) { const n = Number(b.perDay); if (!Number.isInteger(n) || n < 1 || n > 100) fail(400, 'O limite por dia vai de 1 a 100.'); next.perDay = n; }
  for (const k of ['teste', 'compra']) if (k in b) next[k] = b[k] === true;
  if ('enabled' in b) { if (b.enabled === true && !ready({ ...cfg(), ...next, token: next.token_enc ? 'x' : cfg().token })) fail(400, 'Preencha a chave e o ID do número antes de ligar.'); next.enabled = b.enabled === true; if (next.enabled && !cfg().enabled) next.enabledAt = nowIso(); }
  patch(next);
}

const WHY = {
  190: 'A chave da Meta venceu ou está errada. Gere outra e cole aqui.', 10: 'A chave não tem permissão para enviar mensagens.', 200: 'A chave não tem permissão para enviar mensagens.',
  131030: 'Este número não está na lista de teste da Meta. Cadastre-o em Configuração da API.', 131026: 'A mensagem não pôde ser entregue: o número pode não ter WhatsApp.', 131047: 'Passaram 24 horas da última mensagem da pessoa. Agora só um modelo aprovado pode ser enviado.',
  131042: 'Falta a forma de pagamento na conta da Meta.', 131049: 'A Meta segurou esta mensagem para não incomodar a pessoa.', 132001: 'O modelo ainda não existe ou não foi aprovado pela Meta.', 132015: 'A Meta pausou este modelo.', 368: 'A Meta bloqueou a conta temporariamente.', 131031: 'A Meta bloqueou esta conta.',
};
class WaError extends Error { constructor(code, msg, unsure = false) { super(WHY[code] || msg); this.code = Number(code) || 0; this.unsure = unsure; } }
async function call(method, path, body, c = cfg()) {
  let r; let d;
  try {
    r = await fetch(`${BASE}/${path}`, { method, headers: { Authorization: `Bearer ${c.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20_000) });
    d = await r.json().catch(() => ({}));
  } catch { throw new WaError(0, 'A Meta não respondeu.', true); }
  if (!r.ok || d.error) throw new WaError(d.error?.code, d.error?.error_data?.details || d.error?.message || `Erro ${r.status} da Meta.`, r.status >= 500);
  return d;
}

/** Confere a chave, lê o número e a situação dos modelos. */
export async function checkConnection() {
  const c = cfg(); if (!ready(c)) fail(400, 'Preencha a chave e o ID do número primeiro.');
  try {
    const n = await call('GET', `${c.phoneId}?fields=display_phone_number,verified_name`);
    const out = { number: n.display_phone_number || '', problem: '' };
    if (c.wabaId) {
      const t = await call('GET', `${c.wabaId}/message_templates?fields=name,status,language,category&limit=200`);
      out.approved = Object.fromEntries(Object.entries(TEMPLATES).map(([k, x]) => { const m = (t.data || []).find((y) => y.name === x.name && y.language === 'pt_BR'); return [k, m ? { status: m.status, category: m.category } : null]; }));
      await call('POST', `${c.wabaId}/subscribed_apps`).catch((e) => log('WhatsApp, avisos de entrega:', e.message));
    }
    patch(out); return { ok: true };
  } catch (e) { patch({ problem: e.message }); fail(400, e.message); }
}
/** Número próprio: depois de confirmado na Meta, precisa ser ativado na API com um PIN escolhido pelo dono (não fica salvo aqui). */
export async function registerNumber(pin) {
  const c = cfg(); if (!ready(c)) fail(400, 'Preencha a chave e o ID do número primeiro.');
  if (!/^\d{6}$/.test(String(pin || ''))) fail(400, 'O PIN precisa ter 6 números.');
  try { await call('POST', `${c.phoneId}/register`, { messaging_product: 'whatsapp', pin: String(pin) }); } catch (e) { fail(400, e.message); }
  return checkConnection();
}
export async function createTemplates() {
  const c = cfg(); if (!c.wabaId || !c.token) fail(400, 'Preencha o ID da conta do WhatsApp e a chave primeiro.');
  await checkConnection(); const done = cfg().approved || {}; const errs = [];
  for (const [k, t] of Object.entries(TEMPLATES)) {
    if (done[k]) continue;
    try { await call('POST', `${c.wabaId}/message_templates`, { name: t.name, language: 'pt_BR', category: 'UTILITY', parameter_format: 'POSITIONAL', components: [{ type: 'BODY', text: t.text, example: { body_text: [t.sample] } }, { type: 'FOOTER', text: FOOTER }] }); } catch (e) { errs.push(`${t.label}: ${e.message}`); }
  }
  await checkConnection();
  if (errs.length) fail(400, errs.join(' '));
  return { ok: true };
}

const toNumber = (p) => { let d = String(p || '').replace(/\D/g, '').replace(/^0+/, ''); if (d.length === 10 || d.length === 11) d = `55${d}`; return d.length >= 11 && d.length <= 15 ? d : ''; };
const localDay = (iso) => new Date(iso).toLocaleDateString('en-CA', { timeZone: TZ });
/** Mensagens que o sistema começou hoje (respostas suas a quem escreveu não contam). */
const usedToday = () => { const d = localDay(Date.now()); return all("SELECT sent_at FROM wa_msgs WHERE dir='out' AND kind!='resposta' AND sent_at>?", new Date(Date.now() - 2 * DAY).toISOString()).filter((m) => localDay(m.sent_at) === d).length; };

async function deliver(m, payload, c) {
  // Marca ANTES de enviar: se o servidor cair no meio, a mensagem não sai de novo.
  if (!run("UPDATE wa_msgs SET status='sending', sent_at=? WHERE id=? AND status='queued'", nowIso(), m.id).changes) return { ok: false };
  try {
    const d = await call('POST', `${c.phoneId}/messages`, { messaging_product: 'whatsapp', recipient_type: 'individual', to: m.phone, ...payload }, c);
    run("UPDATE wa_msgs SET status=CASE WHEN status='sending' THEN 'sent' ELSE status END, wamid=? WHERE id=?", d.messages?.[0]?.id || null, m.id);
    return { ok: true };
  } catch (e) {
    const key = [190, 10, 200, 131042, 368, 131031].includes(e.code); // problema da conta, não da pessoa: para tudo e avisa
    if (key) patch({ problem: e.message });
    // Recusada pela Meta não gasta o limite do dia. Sem resposta: pode ter saído, então conta e não repete.
    run('UPDATE wa_msgs SET status=?, sent_at=?, error=? WHERE id=?', key && m.kind !== 'exemplo' && m.kind !== 'resposta' ? 'queued' : 'failed', e.unsure ? nowIso() : null, e.message.slice(0, 300), m.id);
    return { ok: false, stop: key, reason: e.message };
  }
}
const tplPayload = (t, params) => ({ type: 'template', template: { name: t.name, language: { code: 'pt_BR' }, components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }] } });
const add = (x) => run('INSERT OR IGNORE INTO wa_msgs(key, dir, kind, phone, phone_key, name, body, params, status, due_at, expires_at, at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
  x.key || null, 'out', x.kind, x.phone, phoneKey(x.phone), x.name || null, x.body, JSON.stringify(x.params || []), 'queued', x.due || nowIso(), x.expires || null, nowIso());

/** Envio de teste para um número seu. Usa o modelo pronto da Meta enquanto os nossos não são aprovados. */
export async function sendSample(phone, kind) {
  const c = cfg(); if (!ready(c)) fail(400, 'Preencha a chave e o ID do número primeiro.');
  const to = toNumber(phone); if (!to) fail(400, 'Confira o número. Digite com o DDD.');
  if (usedToday() >= c.perDay) fail(400, `O limite de hoje (${c.perDay}) já foi usado.`);
  const t = TEMPLATES[kind]; const own = t && c.approved?.[kind]?.status === 'APPROVED';
  if (t && !own) fail(400, 'A Meta ainda não aprovou este modelo. Use o "Modelo de teste da Meta".');
  const id = Number(add({ kind: 'exemplo', phone: to, name: 'Seu teste', body: own ? fillText(t.text, t.sample) : 'Modelo de teste da Meta (hello_world)' }).lastInsertRowid);
  const r = await deliver(one('SELECT * FROM wa_msgs WHERE id=?', id), own ? tplPayload(t, t.sample) : { type: 'template', template: { name: 'hello_world', language: { code: 'en_US' } } }, c);
  if (!r.ok) fail(400, r.reason || 'Não foi possível enviar.');
  patch({ problem: '' }); return { ok: true };
}

// ---------- Autorização ----------
export function noteConsent(b) {
  try {
    const k = phoneKey(b?.whatsapp); if (!k || b.waOk !== true) return;
    run('INSERT INTO wa_consent(phone_key, phone, ok_at) VALUES(?,?,?) ON CONFLICT(phone_key) DO UPDATE SET phone=excluded.phone, ok_at=excluded.ok_at, stop_at=NULL', k, toNumber(b.whatsapp), nowIso());
  } catch (e) { log('WhatsApp, autorização:', e.message); }
}
const allowed = (k) => Boolean(one('SELECT 1 AS x FROM wa_consent WHERE phone_key=? AND ok_at IS NOT NULL AND stop_at IS NULL', k));

// ---------- Fila ----------
function collect(c) {
  const since = [new Date(Date.now() - 12 * HOUR).toISOString(), (getSetting('whatsapp', {}) || {}).enabledAt || nowIso()].sort().pop(); // nada de antes de ligar
  for (const o of all("SELECT * FROM checkout_orders WHERE type='new' AND mode!='test' AND status IN ('fulfilled','test_fulfilled') AND created_at>=?", since)) {
    const kind = o.amount_cents > 0 ? 'compra' : 'teste'; const t = TEMPLATES[kind]; const k = phoneKey(o.payer_whatsapp);
    if (!c[kind] || !k || !allowed(k)) continue;
    let user = ''; try { user = JSON.parse(open(o.result) || '{}').username || ''; } catch { /* sem dados */ }
    if (kind === 'compra' && !user) continue;
    const start = Date.parse(kind === 'compra' ? o.paid_at || o.updated_at : o.updated_at); const name = String(o.payer_name || '').trim().split(/\s+/)[0].slice(0, 30) || 'cliente';
    const params = kind === 'compra' ? [name, user] : [name];
    add({ key: `${kind}:${o.ref}`, kind, phone: toNumber(o.payer_whatsapp), name: o.payer_name, body: fillText(t.text, params), params, due: new Date(start + t.delay).toISOString(), expires: new Date(start + t.ttl).toISOString() });
  }
}
let running = false; let lastCheck = 0;
export async function runWhatsapp() {
  const c = cfg(); if (running || !c.enabled || !ready(c)) return;
  running = true;
  try {
    // Enquanto a Meta analisa os modelos, confere sozinho a cada 30 minutos.
    if (c.wabaId && Date.now() - lastCheck > 30 * 60_000 && Object.keys(TEMPLATES).some((k) => c[k] && c.approved?.[k]?.status !== 'APPROVED')) { lastCheck = Date.now(); await checkConnection().catch(() => {}); }
    collect(c); const now = nowIso();
    run("UPDATE wa_msgs SET status='failed', error='O servidor reiniciou durante o envio. Não foi repetida.' WHERE status='sending' AND sent_at<?", new Date(Date.now() - 5 * 60_000).toISOString());
    run("UPDATE wa_msgs SET status='skipped', error=COALESCE(error, 'Passou da hora: limite do dia ou horário de descanso.') WHERE status='queued' AND expires_at<?", now);
    run("DELETE FROM wa_msgs WHERE at<?", new Date(Date.now() - 180 * DAY).toISOString());
    const h = Number(new Date().toLocaleString('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' })); if ((h < 8 || h >= 22) && !process.env.WA_API_URL) return;
    for (const m of all("SELECT * FROM wa_msgs WHERE status='queued' AND kind IN ('teste','compra') AND due_at<=? ORDER BY due_at", now)) {
      if (usedToday() >= c.perDay) break;
      if (!allowed(m.phone_key)) { run("UPDATE wa_msgs SET status='skipped', error='A pessoa pediu para não receber.' WHERE id=?", m.id); continue; }
      // Testou e já comprou: não pergunta mais do teste.
      if (m.kind === 'teste' && one("SELECT 1 AS x FROM wa_msgs WHERE phone_key=? AND kind='compra'", m.phone_key)) { run("UPDATE wa_msgs SET status='skipped', error='Já assinou.' WHERE id=?", m.id); continue; }
      if (cfg().approved?.[m.kind]?.status !== 'APPROVED') { run("UPDATE wa_msgs SET error='Aguardando a Meta aprovar o modelo.' WHERE id=?", m.id); continue; }
      const r = await deliver(m, tplPayload(TEMPLATES[m.kind], JSON.parse(m.params)), c);
      if (r.stop) break;
    }
  } catch (e) { log('WhatsApp automático:', e.message); } finally { running = false; }
}

// ---------- Avisos da Meta: entregue, lida, falhou e respostas das pessoas ----------
const same = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
export function verifyWebhook(q) { const c = cfg(); return c.verify && q['hub.mode'] === 'subscribe' && same(q['hub.verify_token'] || '', c.verify) ? String(q['hub.challenge'] || '') : null; }
export function receive(raw, signature) {
  const c = cfg(); if (!c.appSecret || !same(signature || '', `sha256=${createHmac('sha256', c.appSecret).update(raw).digest('hex')}`)) return false;
  const rank = { sending: 0, sent: 1, delivered: 2, read: 3, failed: 4 }; const b = JSON.parse(raw.toString('utf8'));
  for (const v of (b.entry || []).flatMap((e) => e.changes || []).filter((x) => x.field === 'messages').map((x) => x.value || {})) {
    if (String(v.metadata?.phone_number_id || '') !== c.phoneId) continue;
    for (const s of v.statuses || []) {
      const m = one('SELECT id, status FROM wa_msgs WHERE wamid=?', String(s.id)); if (!m || !(s.status in rank) || rank[s.status] <= (rank[m.status] ?? 0)) continue; // podem chegar fora de ordem
      const e = s.errors?.[0]; run('UPDATE wa_msgs SET status=?, error=? WHERE id=?', s.status, e ? WHY[e.code] || e.error_data?.details || e.title || 'Não entregue.' : null, m.id);
    }
    for (const x of v.messages || []) {
      const from = String(x.from || '').replace(/\D/g, ''); if (!from || !x.id) continue;
      const TYPE = { image: 'Foto', audio: 'Áudio', video: 'Vídeo', document: 'Documento', sticker: 'Figurinha', location: 'Localização', contacts: 'Contato', reaction: 'Reação' };
      const body = x.text?.body || x.button?.text || x.interactive?.button_reply?.title || `[${TYPE[x.type] || 'Mensagem'}]`; const k = phoneKey(from);
      const known = one("SELECT name FROM wa_msgs WHERE phone_key=? AND name IS NOT NULL AND name!='Seu teste' ORDER BY id DESC LIMIT 1", k)?.name;
      const ins = run('INSERT OR IGNORE INTO wa_msgs(dir, kind, phone, phone_key, name, body, status, at, wamid) VALUES(?,?,?,?,?,?,?,?,?)', 'in', 'recebida', from, k, known || String(v.contacts?.[0]?.profile?.name || '').slice(0, 80) || null, String(body).slice(0, 4000), 'received', new Date(Number(x.timestamp) * 1000 || Date.now()).toISOString(), String(x.id));
      if (ins.changes && STOP.test(body)) run('INSERT INTO wa_consent(phone_key, phone, stop_at) VALUES(?,?,?) ON CONFLICT(phone_key) DO UPDATE SET stop_at=excluded.stop_at', k, from, nowIso());
    }
  }
  return true;
}

// ---------- Painel ----------
const lastIn = (k) => one("SELECT phone, at FROM wa_msgs WHERE phone_key=? AND dir='in' ORDER BY at DESC LIMIT 1", k);
const openWindow = (k) => { const l = lastIn(k); return Boolean(l && Date.now() - Date.parse(l.at) < 24 * HOUR - 60_000); };
export const waUnread = () => one("SELECT COUNT(DISTINCT phone_key) n FROM wa_msgs WHERE dir='in' AND seen=0").n;
export function overview(origin) {
  if (!cfg().verify) patch({ verify: randomBytes(16).toString('hex') });
  const c = cfg();
  return { enabled: c.enabled, teste: c.teste, compra: c.compra, perDay: c.perDay, usedToday: usedToday(), phoneId: c.phoneId, wabaId: c.wabaId, hasToken: Boolean(c.token), hasSecret: Boolean(c.appSecret), number: c.number, problem: c.problem,
    webhookUrl: `${origin}/api/portal/whatsapp/webhook`, verify: c.verify, consents: one('SELECT COUNT(*) n FROM wa_consent WHERE ok_at IS NOT NULL AND stop_at IS NULL').n,
    templates: Object.entries(TEMPLATES).map(([key, t]) => ({ key, label: t.label, when: t.when, text: fillText(t.text, t.sample), status: c.approved?.[key]?.status || '', category: c.approved?.[key]?.category || '' })),
    recent: all("SELECT id, kind, name, phone, body, status, error, at, sent_at AS sentAt, due_at AS dueAt FROM wa_msgs WHERE dir='out' ORDER BY id DESC LIMIT 30"),
    chats: all("SELECT phone_key AS key, MAX(id) AS last, SUM(dir='in' AND seen=0) AS unread FROM wa_msgs GROUP BY phone_key HAVING SUM(dir='in')>0 ORDER BY last DESC LIMIT 50").map((x) => { const m = one('SELECT name, phone, body, dir, at FROM wa_msgs WHERE id=?', x.last); return { ...m, key: x.key, unread: x.unread }; }) };
}
export function chat(key) {
  run("UPDATE wa_msgs SET seen=1 WHERE phone_key=? AND dir='in'", String(key));
  const items = all('SELECT dir, body, status, error, COALESCE(sent_at, at) AS at FROM wa_msgs WHERE phone_key=? ORDER BY id DESC LIMIT 100', String(key)).reverse();
  return { items, canReply: openWindow(String(key)), stopped: Boolean(one('SELECT stop_at s FROM wa_consent WHERE phone_key=?', String(key))?.s) };
}
export async function reply(key, text) {
  const c = cfg(); const k = String(key); const body = String(text || '').trim(); if (!body || body.length > 4000) fail(400, 'Escreva a mensagem.');
  if (!ready(c)) fail(400, 'O WhatsApp não está configurado.');
  if (!openWindow(k)) fail(400, WHY[131047]);
  const id = Number(add({ kind: 'resposta', phone: lastIn(k).phone, body }).lastInsertRowid);
  const r = await deliver(one('SELECT * FROM wa_msgs WHERE id=?', id), { type: 'text', text: { body, preview_url: true } }, c);
  if (!r.ok) fail(400, r.reason || 'Não foi possível enviar.');
  return { ok: true };
}
