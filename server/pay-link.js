// LINK DE PAGAMENTO DE UM ACESSO: wapptv.tv/pagar/CODIGO abre o checkout preso àquele acesso.
// Serve para qualquer acesso, mesmo sem nome, e-mail ou WhatsApp: a pessoa escolhe o plano,
// digita os dados e paga. O link é sempre o mesmo por acesso e não entra no portal (não mostra a senha).
import { randomInt } from 'node:crypto';
import { db, one, run } from './db.js';
import { cachedLine } from './lines.js';
import { nowIso, fail } from './util.js';

db.exec(`CREATE TABLE IF NOT EXISTS pay_links (token TEXT PRIMARY KEY, line_id INTEGER NOT NULL UNIQUE, created_at TEXT NOT NULL, opened_at TEXT);`);
const ABC = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789'; // sem letras parecidas
const OK = /^[A-Za-z0-9]{12}$/;

export function payLink(lineId) {
  const id = Number(lineId); const old = one('SELECT * FROM pay_links WHERE line_id=?', id);
  if (old) return old;
  run('INSERT INTO pay_links(token, line_id, created_at) VALUES(?,?,?)', Array.from({ length: 12 }, () => ABC[randomInt(ABC.length)]).join(''), id, nowIso());
  return one('SELECT * FROM pay_links WHERE line_id=?', id);
}
/** Abriu o link curto: segue para o checkout. */
export function payOpen(token, count) {
  if (!OK.test(token)) return '/checkout/';
  if (count) run('UPDATE pay_links SET opened_at=? WHERE token=?', nowIso(), token);
  return `/checkout/?acesso=${token}`;
}
/** Conta que este checkout paga: a do link ou, sem link, a de quem está logado. Link inválido nunca vira conta nova. */
export function payLine(ctx) {
  const t = String(ctx.query?.acesso || ctx.body?.acesso || '');
  if (!t) return ctx.session ? cachedLine(ctx.session.subject) || null : null;
  const r = OK.test(t) ? one('SELECT line_id FROM pay_links WHERE token=?', t) : null; const l = r && cachedLine(r.line_id);
  if (!l || l.trash) fail(404, 'Este link de pagamento não vale mais. Fale com o suporte para receber um novo.');
  return l;
}
