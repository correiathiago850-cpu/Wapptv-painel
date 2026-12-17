// Sessões (cookie HttpOnly), senhas de administrador e limite de tentativas de login.
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { one, run, all } from './db.js';
import { config } from './env.js';
import { log } from './util.js';

export function hashPassword(pw) {
  const salt = randomBytes(16);
  const hash = scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}
export function verifyPassword(pw, stored) {
  const [alg, s, h] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const want = Buffer.from(h, 'base64');
  const got = scryptSync(String(pw), Buffer.from(s, 'base64'), want.length, { N: 16384, r: 8, p: 1 });
  return timingSafeEqual(want, got);
}
export function safeEqual(a, b) {
  const x = createHash('sha256').update(String(a)).digest();
  const y = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(x, y);
}

/** Cria o primeiro administrador a partir do .env, se ainda não houver nenhum. */
export function ensureAdmin() {
  if (one('SELECT id FROM admins LIMIT 1')) return;
  if (!config.adminPassword || config.adminPassword.length < 10) {
    log('ATENÇÃO: defina ADMIN_PASSWORD (mínimo 10 caracteres) no .env para criar o primeiro administrador.');
    return;
  }
  run('INSERT INTO admins(username, pass_hash, created_at) VALUES(?,?,?)', config.adminUsername, hashPassword(config.adminPassword), new Date().toISOString());
  log(`Administrador "${config.adminUsername}" criado. Troque a senha pelo painel e apague ADMIN_PASSWORD do .env.`);
}

// ---------- Sessões ----------
const COOKIE = { admin: 'sid_admin', customer: 'sid_cliente', affiliate: 'sid_parceiro' };

export function createSession(kind, subject, ip) {
  const id = randomBytes(32).toString('base64url');
  const now = Date.now();
  run('INSERT INTO sessions(id, kind, subject, csrf, created_at, expires_at, ip) VALUES(?,?,?,?,?,?,?)',
    id, kind, String(subject), randomBytes(16).toString('hex'), new Date(now).toISOString(), new Date(now + config.sessionHours * 3_600_000).toISOString(), ip);
  return id;
}
export function readSession(req, kind) {
  const id = parseCookies(req.headers.cookie)[COOKIE[kind]];
  if (!id) return null;
  const s = one('SELECT * FROM sessions WHERE id = ? AND kind = ?', id, kind);
  if (!s) return null;
  if (Date.parse(s.expires_at) < Date.now()) { run('DELETE FROM sessions WHERE id = ?', id); return null; }
  return s;
}
export function destroySession(req, kind) {
  const id = parseCookies(req.headers.cookie)[COOKIE[kind]];
  if (id) run('DELETE FROM sessions WHERE id = ?', id);
}
export const destroySessionsOf = (kind, subject) => run('DELETE FROM sessions WHERE kind = ? AND subject = ?', kind, String(subject));
export function sessionCookie(kind, id, secure) {
  const maxAge = id ? config.sessionHours * 3600 : 0;
  const path = kind === 'admin' ? '/api/admin' : kind === 'affiliate' ? '/api/affiliate' : '/api/portal';
  // SameSite=Lax: envia o cookie em requisições do próprio site (inclui o fetch
  // do portal) e evita casos em que o Strict não era devolvido após o login.
  // A proteção contra CSRF continua pelo cabeçalho x-requested-with exigido nas escritas.
  return `${COOKIE[kind]}=${id || ''}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}
function parseCookies(h = '') {
  const out = {};
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
setInterval(() => run('DELETE FROM sessions WHERE expires_at < ?', new Date().toISOString()), 3_600_000).unref();

// ---------- Limite de tentativas de login (por IP e por usuário) ----------
const attempts = new Map();
export function loginAllowed(key) {
  const a = attempts.get(key);
  if (!a) return true;
  if (Date.now() - a.first > 15 * 60_000) { attempts.delete(key); return true; }
  return a.count < 8;
}
export function loginFailed(key) {
  const a = attempts.get(key);
  if (!a || Date.now() - a.first > 15 * 60_000) attempts.set(key, { count: 1, first: Date.now() });
  else a.count++;
}
export const loginOk = (key) => attempts.delete(key);
export const listAdmins = () => all('SELECT id, username, created_at FROM admins');
