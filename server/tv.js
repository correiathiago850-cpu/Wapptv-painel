// APP DE TV (Fire TV, Google TV, TV Box): teste automático e pagamento pelo QR code.
//   tv_devices = cada TV que abriu o app (aparelho, teste feito, conta em uso).
//   tv_links   = cada QR code mostrado: o celular abre /t/CODIGO e a TV fica perguntando
//                se já foi pago. Só a TV sabe o "segredo", então só ela recebe o acesso.
import { payLink } from './pay-link.js';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import { db, one, all, run, appSettings, audit } from './db.js';
import { seal, open } from './crypto-box.js';
import { cachedLine, cachedLineByUsername, fetchLineWithPassword, syncLines } from './lines.js';
import { trialKey } from './client-ip.js';
import { deviceId, ensureDevice } from './coupons.js';
import { createOrder, fulfillFreeTrial, orderPublic, existingTrialCredentials } from './checkout.js';
import { log, nowIso, fail } from './util.js';

db.exec(`CREATE TABLE IF NOT EXISTS tv_devices (id TEXT PRIMARY KEY, visitor TEXT NOT NULL, platform TEXT NOT NULL, model TEXT NOT NULL DEFAULT '', version TEXT NOT NULL DEFAULT '',
  first_at TEXT NOT NULL, last_at TEXT NOT NULL, username TEXT);
CREATE TABLE IF NOT EXISTS tv_links (code TEXT PRIMARY KEY, secret TEXT NOT NULL, device TEXT NOT NULL, line_id INTEGER, was_trial INTEGER NOT NULL DEFAULT 0, exp_at TEXT,
  created_at TEXT NOT NULL, opened_at TEXT, web_device TEXT, paid_at TEXT, result TEXT);
CREATE INDEX IF NOT EXISTS tv_links_dev ON tv_links(device, created_at);`);
for (const c of ['tv_code TEXT', 'tv_visitor TEXT', 'tv_platform TEXT']) try { db.exec(`ALTER TABLE checkout_orders ADD COLUMN ${c}`); } catch { /* já existe */ }
db.exec('CREATE INDEX IF NOT EXISTS checkout_orders_tv ON checkout_orders(tv_code)');

export const PLATFORMS = { firetv: 'Fire TV', googletv: 'Google TV', androidtv: 'Android TV', tvbox: 'TV Box / projetor', lg: 'LG', samsung: 'Samsung', roku: 'Roku' };
const platformName = (p) => PLATFORMS[p] || 'Outra TV';
const HOUR = 3600_000;
const OPEN_MS = 2 * HOUR; // o QR code abre a compra por 2 h (o app troca o código sozinho)
const TAG_MS = 24 * HOUR; // quem abriu tem 24 h para pagar (Pix, banco...)

// ---------- ajustes (painel → Configurações → App de TV) ----------
export const TV_DEFAULTS = { trial: 'off', sales: false, support_qr: false, qr_url: '', server_url: '', max_per_ip: 3, daily_max: 50, help_login: true, whatsapp: '', support_email: '' };
export const tvSettings = () => ({ ...TV_DEFAULTS, ...(appSettings().tv || {}) });
export function saveTv(cur, b) {
  const next = { ...TV_DEFAULTS, ...(cur || {}) };
  if (b.trial !== undefined) next.trial = ['off', 'ask', 'auto'].includes(b.trial) ? b.trial : 'off';
  for (const k of ['sales', 'support_qr', 'help_login']) if (typeof b[k] === 'boolean') next[k] = b[k];
  for (const [k, label] of [['qr_url', 'Link do QR code'], ['server_url', 'Servidor das TVs']]) {
    if (b[k] === undefined) continue;
    const v = String(b[k] || '').trim().slice(0, 500);
    if (v) { try { if (!/^https?:$/.test(new URL(v).protocol)) throw 0; } catch { fail(400, `${label} inválido. Use http:// ou https://`); } }
    next[k] = v;
  }
  if (b.whatsapp !== undefined) {
    let n = String(b.whatsapp || '').replace(/\D/g, ''); if (n.length === 10 || n.length === 11) n = `55${n}`;
    if (n && (n.length < 12 || n.length > 15)) fail(400, 'WhatsApp inválido. Escreva com o DDD.'); next.whatsapp = n;
  }
  if (b.support_email !== undefined) {
    const e = String(b.support_email || '').trim().slice(0, 120);
    if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) fail(400, 'E-mail de suporte inválido.'); next.support_email = e;
  }
  for (const [k, max] of [['max_per_ip', 50], ['daily_max', 5000]]) if (b[k] !== undefined) {
    const n = Number(b[k]); if (!Number.isInteger(n) || n < 1 || n > max) fail(400, `Limite inválido: use de 1 a ${max}.`); next[k] = n;
  }
  return next;
}
// ---------- limite de pedidos por internet ----------
const hits = new Map();
function limit(key, max, ms = HOUR) {
  const now = Date.now(); const h = hits.get(key);
  if (!h || now - h.at > ms) { hits.set(key, { at: now, n: 1 }); if (hits.size > 5000) for (const [k, v] of hits) if (now - v.at > HOUR) hits.delete(k); return; }
  if (++h.n > max) fail(429, 'Muitas tentativas. Aguarde alguns minutos e tente de novo.');
}

/** Anota a TV e o que ela fez no funil (origem: "App Fire TV", "App Google TV"...). */
function device(b, steps = []) {
  const raw = String(b.device || '');
  if (!/^[A-Za-z0-9_-]{12,80}$/.test(raw)) fail(400, 'Aparelho não identificado.');
  const id = `tv${createHash('sha256').update(raw).digest('hex').slice(0, 30)}`;
  const platform = PLATFORMS[b.platform] ? b.platform : 'outra';
  const model = String(b.model || '').replace(/[^\p{L}\p{N} ._()-]/gu, '').trim().slice(0, 40);
  const at = nowIso();
  run(`INSERT INTO tv_devices(id, visitor, platform, model, version, first_at, last_at) VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET platform=excluded.platform, model=excluded.model, version=excluded.version, last_at=excluded.last_at`,
  id, id, platform, model, String(b.version || '').slice(0, 12), at, at);
  if (steps.length) {
    run(`INSERT INTO funnel_people(visitor, first_at, last_at, source, device, device_id) VALUES(?,?,?,?,?,?) ON CONFLICT(visitor) DO UPDATE SET last_at=excluded.last_at, source=excluded.source, device=excluded.device`,
      id, at, at, `App ${platformName(platform)}`, model ? `${platformName(platform)} · ${model}` : platformName(platform), id);
    for (const s of steps) mark(id, s, at);
  }
  return one('SELECT * FROM tv_devices WHERE id=?', id);
}
const mark = (v, s, at) => run('INSERT INTO funnel_steps(visitor, step, first_at, last_at) VALUES(?,?,?,?) ON CONFLICT(visitor, step) DO UPDATE SET last_at=excluded.last_at', v, s, at, at);

/** A TV pergunta se já usou o teste, para não oferecer de novo (não cria nada). */
export function tvUsed(ctx) {
  limit(`used:${ctx.ip}`, 60);
  const raw = String(ctx.body?.device || '');
  if (!/^[A-Za-z0-9_-]{12,80}$/.test(raw)) return { ok: true, used: false };
  const id = `tv${createHash('sha256').update(raw).digest('hex').slice(0, 30)}`;
  return { ok: true, used: Boolean(existingTrialCredentials(id) || one("SELECT 1 AS x FROM checkout_orders WHERE tv_visitor=? AND amount_cents=0 AND status IN ('fulfilled','test_fulfilled')", id)) };
}

/** O servidor da lista recusou a conta: venceu ou é só falha? O painel sabe a data. Só com a senha certa. */
export async function tvAccount(ctx, verify) {
  limit(`acc:${ctx.ip}`, 90);
  const b = ctx.body || {}; if (!b.username) return { ok: false };
  const r = await verify(String(b.username).slice(0, 60), String(b.password || '').slice(0, 100));
  if (!r.valid || !r.line || r.line.trash) return { ok: false };
  const exp = Date.parse(r.line.expDate || '');
  return { ok: true, trial: Boolean(r.line.isTrial), exp: exp > 0 ? Math.floor(exp / 1000) : 0 };
}
/** Quando venceu o teste que esta TV já fez (segundos). A TV vai direto para o pagamento, sem esperar o servidor. */
const trialExp = (username, d) => {
  const e = Date.parse(cachedLineByUsername(username)?.expDate || ''); if (e > 0) return Math.floor(e / 1000);
  const t = Date.parse(one("SELECT created_at FROM free_trials WHERE device_id=? AND username=? ORDER BY id DESC LIMIT 1", d, username)?.created_at || '');
  return t > 0 ? Math.floor(t / 1000) + 4 * 3600 : 0;
};

// ---------- teste automático ----------
const running = new Set();
export async function tvStart(ctx) {
  const b = ctx.body || {}; const s = tvSettings();
  limit(`start:${ctx.ip}`, 20);
  if (s.trial === 'off') { device(b, ['entrou']); return { ok: false, reason: 'off' }; }
  const d = device(b, ['entrou', 'teste_abriu']);
  // Reinstalou o app: volta para o mesmo teste (não ganha outro).
  const prev = existingTrialCredentials(d.id);
  if (prev?.username && prev.password) return { ok: true, existing: true, username: prev.username, password: prev.password, exp: trialExp(prev.username, d.id) };
  if (prev) return { ok: false, reason: 'device', message: 'O teste grátis já foi usado nesta TV.' };
  // O teste desta TV foi feito pelo site (celular leu o QR code): também conta.
  const web = one("SELECT * FROM checkout_orders WHERE tv_visitor=? AND amount_cents=0 AND status IN ('fulfilled','test_fulfilled') ORDER BY id DESC LIMIT 1", d.visitor);
  if (web) {
    const c = orderPublic(web).credentials;
    return c?.username && c.password && !c.username.startsWith('(') ? { ok: true, existing: true, username: c.username, password: c.password, exp: trialExp(c.username, d.id) } : { ok: false, reason: 'device', message: 'O teste grátis já foi usado nesta TV.' };
  }
  const ip = trialKey(ctx.ip); const day = new Date(Date.now() - 24 * HOUR).toISOString();
  const month = new Date(Date.now() - 30 * 24 * HOUR).toISOString();
  const count = (w, ...a) => one(`SELECT COUNT(*) c FROM free_trials WHERE device_id LIKE 'tv%' AND ${w}`, ...a).c;
  if (ip && count('ip=? AND created_at>?', ip, month) >= s.max_per_ip) {
    audit({ actorType: 'customer', actorName: platformName(d.platform), action: 'tv_trial.blocked', ok: false, detail: `limite por internet (${ip})`, ip: ctx.ip });
    return { ok: false, reason: 'ip', message: 'O teste grátis já foi usado nesta internet.' };
  }
  if (count('created_at>?', day) >= s.daily_max) {
    audit({ actorType: 'system', actorName: 'App de TV', action: 'tv_trial.daily_max', ok: false, detail: `limite de ${s.daily_max} testes por dia`, ip: ctx.ip });
    return { ok: false, reason: 'busy', message: 'O teste grátis não está disponível agora. Tente mais tarde.' };
  }
  const plan = one('SELECT * FROM sale_plans WHERE is_test=1 AND active=1 AND COALESCE(price_cents,0)=0 ORDER BY sort, id LIMIT 1');
  if (!plan) return { ok: false, reason: 'plan', message: 'O teste grátis não está disponível agora.' };
  if (running.has(d.id)) return { ok: false, reason: 'busy', message: 'Seu teste está sendo criado. Aguarde alguns segundos.' };
  running.add(d.id);
  // A vaga é reservada antes de chamar o fornecedor: dois toques não criam dois testes.
  const resv = Number(run('INSERT INTO free_trials(ip, email, whatsapp, username, order_ref, created_at, device_id) VALUES(?,?,?,?,?,?,?)', String(ip || ''), '', '', '', '', nowIso(), d.id).lastInsertRowid);
  try {
    const order = createOrder({ type: 'new', plan, payer: { deviceId: d.id, tv: { code: null, visitor: d.visitor, platform: d.platform } } });
    const done = await fulfillFreeTrial(order, ip, resv);
    const c = orderPublic(done).credentials;
    if (!['fulfilled', 'test_fulfilled'].includes(done.status) || !c?.password || c.username.startsWith('(')) throw new Error(`teste não liberado (${done.status})`);
    run('UPDATE tv_devices SET username=? WHERE id=?', c.username, d.id);
    return { ok: true, username: c.username, password: c.password };
  } catch (e) {
    run("DELETE FROM free_trials WHERE id=? AND username=''", resv); // devolve a vaga
    log('Teste da TV falhou:', e.message);
    return { ok: false, reason: 'error', message: 'Não foi possível liberar o teste agora. Tente de novo.' };
  } finally { running.delete(d.id); }
}

// ---------- QR code ----------
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sem letras parecidas (I, L, O, 0, 1)
const hash = (x) => createHash('sha256').update(String(x)).digest('hex');

/** A TV pede um QR code. Com usuário e senha: a compra fica na mesma conta. Sem: conta nova. */
export async function tvLink(ctx, verify) {
  const b = ctx.body || {}; const s = tvSettings();
  if (!s.sales) return { ok: false, reason: 'off' };
  limit(`link:${ctx.ip}`, 60);
  const d = device(b, ['entrou']);
  let line = null;
  if (b.username) {
    const r = await verify(String(b.username).slice(0, 60), String(b.password || '').slice(0, 100));
    if (r.valid && r.line && !r.line.trash) line = r.line; // teste apagado no fornecedor: vira conta nova
  }
  run('DELETE FROM tv_links WHERE created_at<? AND paid_at IS NULL', new Date(Date.now() - 7 * 24 * HOUR).toISOString());
  let code; do { code = Array.from({ length: 8 }, () => ABC[randomInt(ABC.length)]).join(''); } while (one('SELECT 1 AS x FROM tv_links WHERE code=?', code));
  const secret = randomBytes(18).toString('hex');
  run('INSERT INTO tv_links(code, secret, device, line_id, was_trial, exp_at, created_at) VALUES(?,?,?,?,?,?,?)', code, hash(secret), d.id, line?.id || null, line?.isTrial ? 1 : 0, line?.expDate || null, nowIso());
  if (line) run('UPDATE tv_devices SET username=? WHERE id=?', line.username, d.id);
  const origin = `${ctx.secure ? 'https' : 'http'}://${ctx.req.headers.host}`;
  const own = `${origin}/t/${code}`;
  const url = s.qr_url ? s.qr_url.replace(/\{codigo\}/gi, code).replace(/\{usuario\}/gi, encodeURIComponent(line?.username || '')).replace(/\{link\}/gi, own) : own;
  return { ok: true, code, secret, url, minutes: OPEN_MS / 60_000 };
}

/** O celular leu o QR code: entra na conta certa e segue para o checkout. Devolve o destino. */
export async function tvOpen(ctx, code, openPortal, logout) {
  const l = /^[A-Z0-9]{8}$/.test(code) ? one('SELECT * FROM tv_links WHERE code=?', code) : null;
  if (!l || Date.now() - Date.parse(l.created_at) > (l.opened_at ? TAG_MS : OPEN_MS)) return '/checkout/';
  const at = nowIso();
  // Quem já abriu este código continua podendo voltar; outro celular só dentro do prazo do QR.
  const mine = deviceId(ctx.req);
  if (Date.now() - Date.parse(l.created_at) > OPEN_MS && mine !== l.web_device) return '/checkout/';
  const web = mine || ensureDevice(ctx);
  run('UPDATE tv_links SET opened_at=COALESCE(opened_at, ?), web_device=? WHERE code=?', at, web, code);
  ctx.setCookie(`wtvqr=${code}; Path=/api/portal; HttpOnly; SameSite=Lax; Max-Age=86400${ctx.secure ? '; Secure' : ''}`);
  const d = one('SELECT * FROM tv_devices WHERE id=?', l.device);
  if (d) try { mark(d.visitor, 'checkout', at); } catch { /* funil nunca atrapalha */ }
  const src = '&utm_source=QR+da+TV';
  logout(); // o celular pode estar logado em outra conta: quem vale é a conta da TV
  if (l.line_id) {
    try {
      const c = cachedLine(l.line_id); const full = c ? await fetchLineWithPassword(c.username) : null;
      if (full && !full.trash && Number(full.id) === Number(l.line_id)) { openPortal(ctx, full, full.username, full.password || ''); return `/checkout/?ativar=1${src}`; }
    } catch (e) { log('QR da TV: não entrou na conta:', e.message); }
    // Conta sem acesso ao portal (ou fornecedor sem resposta): paga do mesmo jeito, na mesma conta.
    const c = cachedLine(l.line_id);
    if (c && !c.trash) return `/checkout/?acesso=${payLink(c.id).token}${src}`;
  }
  return `/checkout/?tv=1${src}`;
}

/** Marca do pedido: veio do QR code de qual TV. */
export function tvTag(ctx) {
  const code = /(?:^|;\s*)wtvqr=([A-Z0-9]{8})/.exec(String(ctx.req?.headers?.cookie || ''))?.[1];
  const l = code ? one('SELECT * FROM tv_links WHERE code=? AND paid_at IS NULL AND created_at>?', code, new Date(Date.now() - TAG_MS).toISOString()) : null;
  const d = l ? one('SELECT * FROM tv_devices WHERE id=?', l.device) : null;
  return d ? { code, visitor: d.visitor, platform: d.platform } : null;
}

/** Aviso no topo do checkout: 'same' = a conta que está na TV será liberada; 'new' = a TV entra com a conta que sair daqui. */
export function tvNotice(ctx, lineId) {
  const t = tvTag(ctx); if (!t) return null;
  return lineId && Number(one('SELECT line_id FROM tv_links WHERE code=?', t.code)?.line_id) === Number(lineId) ? 'same' : 'new';
}

/** O celular chegou pelo QR code de uma TV que já fez o teste? Então não ganha outro pelo site. */
export function tvTrialUsed(ctx) {
  const t = tvTag(ctx);
  return Boolean(t && (one("SELECT 1 AS x FROM free_trials WHERE device_id=? AND username!=''", t.visitor)
    || one("SELECT 1 AS x FROM checkout_orders WHERE tv_visitor=? AND amount_cents=0 AND status IN ('fulfilled','test_fulfilled')", t.visitor)));
}

/** A TV pergunta: já pagou? Só responde com o acesso para quem tem o segredo. */
export async function tvStatus(ctx) {
  const l = one('SELECT * FROM tv_links WHERE code=?', String(ctx.query.code || ''));
  if (!l || hash(ctx.query.s || '') !== l.secret) fail(404, 'Código não encontrado.');
  if (l.result) return { state: 'paid', ...JSON.parse(open(l.result) || '{}') };
  const o = one("SELECT * FROM checkout_orders WHERE tv_code=? AND status IN ('fulfilled','test_fulfilled','resolved') ORDER BY id DESC LIMIT 1", l.code);
  let user = ''; let pass = ''; let done = false;
  if (o) {
    if (o.status === 'test_fulfilled' && o.amount_cents > 0) return { state: 'simulated' }; // banco em modo de teste: nada foi liberado
    done = true;
    const c = orderPublic(o).credentials;
    if (c?.username && !c.username.startsWith('(')) { user = c.username; pass = c.password && !c.password.startsWith('(') ? c.password : ''; }
    else if (o.line_id) user = cachedLine(o.line_id)?.username || '';
  } else if (l.line_id) { // pagou por outro caminho (e-mail, portal): a conta voltou do mesmo jeito
    syncLines().catch(() => {});
    const c = cachedLine(l.line_id);
    done = Boolean(c && !c.trash && Date.parse(c.expDate) > Date.now() && ((l.was_trial && !c.isTrial) || Date.parse(c.expDate) > Date.parse(l.exp_at || 0) + HOUR));
    if (done) user = c.username;
  }
  // Pagou e o fornecedor ainda não liberou: a TV avisa que está quase.
  if (!done && one('SELECT 1 AS x FROM checkout_orders WHERE tv_code=? AND paid_at IS NOT NULL', l.code)) return { state: 'paying' };
  if (!done) return { state: l.opened_at ? 'opened' : 'wait' };
  if (user && !pass) pass = (await fetchLineWithPassword(user).catch(() => null))?.password || '';
  const out = { username: user, password: pass };
  run('UPDATE tv_links SET paid_at=?, result=? WHERE code=?', nowIso(), seal(JSON.stringify(out)), l.code);
  if (user) run('UPDATE tv_devices SET username=? WHERE id=?', user, l.device);
  log('TV: acesso entregue', l.code, 'user=', user);
  return { state: 'paid', ...out };
}

/** Resumo por tipo de TV (painel). */
export const tvReport = () => all(`SELECT d.platform, COUNT(*) tvs, SUM(EXISTS(SELECT 1 FROM free_trials f WHERE f.device_id=d.id AND f.username!='')) trials,
  SUM(EXISTS(SELECT 1 FROM checkout_orders o WHERE o.tv_visitor=d.visitor AND o.amount_cents>0 AND o.status IN ('fulfilled','resolved'))) paid FROM tv_devices d GROUP BY d.platform ORDER BY tvs DESC`)
  .map((r) => ({ name: platformName(r.platform), tvs: r.tvs, trials: r.trials || 0, paid: r.paid || 0 }));
export { platformName };
