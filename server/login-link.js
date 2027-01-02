// Links dos e-mails de teste e compra que abrem JÁ LOGADOS: /entrar/?v=tv&t=TOKEN
// O token é criptografado, tem prazo e fica preso ao acesso e à senha daquele momento:
// trocou a senha, o link antigo para de entrar sozinho (o portal pede usuário e senha).
import { createHash, randomBytes } from 'node:crypto';
import { db, one, run } from './db.js';
import { seal, open } from './crypto-box.js';

const DAY = 86_400_000;
const mark = (pw) => (pw ? createHash('sha256').update(String(pw)).digest('base64url').slice(0, 16) : '');

/** v: 'tv' (aba dos aplicativos), 'portal' (início) ou 'ativar' (pagamento com o mesmo acesso). */
export function loginUrl(site, v, { lineId, username, password, days = 30 }) {
  const t = Buffer.from(seal(JSON.stringify({ k: 'login', l: Number(lineId), u: String(username), p: mark(password), x: Date.now() + days * DAY }))).toString('base64url');
  return `${site}/entrar/?v=${v}&t=${t}`;
}

// Versão CURTA, para o WhatsApp: /entrar/?t=CÓDIGO. O mesmo acesso reaproveita o código enquanto ele vale.
db.exec('CREATE TABLE IF NOT EXISTS login_codes (code TEXT PRIMARY KEY, line_id INTEGER NOT NULL, username TEXT NOT NULL, mark TEXT NOT NULL, expires_at INTEGER NOT NULL)');
export function shortLoginUrl(site, { lineId, username, password }) {
  const now = Date.now(); const m = mark(password); const days = m ? 30 : 7; // sem a senha para conferir, vale menos tempo
  let code = one('SELECT code FROM login_codes WHERE line_id=? AND username=? AND mark=? AND expires_at>? ORDER BY expires_at DESC LIMIT 1', Number(lineId), String(username), m, now + (days * DAY) / 2)?.code;
  if (!code) {
    run('DELETE FROM login_codes WHERE expires_at<?', now);
    code = randomBytes(15).toString('base64url');
    run('INSERT INTO login_codes(code, line_id, username, mark, expires_at) VALUES(?,?,?,?,?)', code, Number(lineId), String(username), m, now + days * DAY);
  }
  return `${site}/entrar/?t=${code}`;
}
export function readLoginToken(t) {
  if (/^[\w-]{20}$/.test(String(t || ''))) {
    const c = one('SELECT * FROM login_codes WHERE code=? AND expires_at>?', String(t), Date.now());
    return c ? { k: 'login', l: c.line_id, u: c.username, p: c.mark, x: c.expires_at } : null;
  }
  try {
    const d = JSON.parse(open(Buffer.from(String(t || ''), 'base64url').toString('utf8')) || 'null');
    return d && d.k === 'login' && d.u && Date.now() < d.x ? d : null;
  } catch { return null; }
}
export const samePassword = (d, password) => !d.p || (password != null && d.p === mark(password));
