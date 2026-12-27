// Links dos e-mails de teste e compra que abrem JÁ LOGADOS: /entrar/?v=tv&t=TOKEN
// O token é criptografado, tem prazo e fica preso ao acesso e à senha daquele momento:
// trocou a senha, o link antigo para de entrar sozinho (o portal pede usuário e senha).
import { createHash } from 'node:crypto';
import { seal, open } from './crypto-box.js';

const DAY = 86_400_000;
const mark = (pw) => (pw ? createHash('sha256').update(String(pw)).digest('base64url').slice(0, 16) : '');

/** v: 'tv' (aba dos aplicativos), 'portal' (início) ou 'ativar' (pagamento com o mesmo acesso). */
export function loginUrl(site, v, { lineId, username, password, days = 30 }) {
  const t = Buffer.from(seal(JSON.stringify({ k: 'login', l: Number(lineId), u: String(username), p: mark(password), x: Date.now() + days * DAY }))).toString('base64url');
  return `${site}/entrar/?v=${v}&t=${t}`;
}
export function readLoginToken(t) {
  try {
    const d = JSON.parse(open(Buffer.from(String(t || ''), 'base64url').toString('utf8')) || 'null');
    return d && d.k === 'login' && d.u && Date.now() < d.x ? d : null;
  } catch { return null; }
}
export const samePassword = (d, password) => !d.p || (password != null && d.p === mark(password));
