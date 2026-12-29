// AVALIAÇÕES de quem já pagou: uma por acesso, por link pessoal (portal ou e-mail).
// O dono aprova o que aparece no checkout; a nota média conta todas as avaliações.
import { randomBytes } from 'node:crypto';
import { db, one, all, run, getSetting, setSetting } from './db.js';
import { cachedLine } from './lines.js';
import { contact } from './offers.js';
import { fail, nowIso } from './util.js';

db.exec(`CREATE TABLE IF NOT EXISTS review_links (line_id INTEGER PRIMARY KEY, token TEXT NOT NULL UNIQUE, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reviews (id INTEGER PRIMARY KEY, line_id INTEGER NOT NULL UNIQUE, username TEXT, name TEXT, phone TEXT, stars INTEGER NOT NULL, text TEXT, show_name INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending', featured INTEGER NOT NULL DEFAULT 0, seen INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL, decided_at TEXT);`);

// Foto e e-mail só existem se a própria pessoa colocar ou autorizar. hide_* = o dono preferiu não mostrar aquele item.
for (const c of ['photo TEXT', 'email TEXT', 'show_email INTEGER NOT NULL DEFAULT 0', 'hide_photo INTEGER NOT NULL DEFAULT 0', 'hide_email INTEGER NOT NULL DEFAULT 0', 'hide_date INTEGER NOT NULL DEFAULT 0']) try { db.exec(`ALTER TABLE reviews ADD COLUMN ${c}`); } catch { /* já existe */ }

export const MIN = 5; const MAX_TEXT = 140; const SHOWN = 3;
const firstName = (n) => { const f = String(n || '').trim().split(/\s+/)[0].slice(0, 20); return f ? f[0].toUpperCase() + f.slice(1).toLowerCase() : ''; };
/** Só quem pagou de verdade: pedido pago no site ou pagamento lançado por você. Teste não avalia. */
export const isBuyer = (lineId) => { const l = cachedLine(Number(lineId)); if (l?.isTrial) return false;
  return Boolean(one("SELECT 1 AS x FROM checkout_orders WHERE line_id=? AND amount_cents>0 AND mode!='test' AND status IN ('fulfilled','manual','resolved')", lineId) || one("SELECT 1 AS x FROM payments WHERE line_id=? AND status='valid' AND amount_cents>0", lineId)); };
export const hasReview = (lineId) => Boolean(one('SELECT 1 AS x FROM reviews WHERE line_id=?', lineId));
export function reviewToken(lineId) {
  run('INSERT OR IGNORE INTO review_links(line_id, token, at) VALUES(?,?,?)', lineId, randomBytes(18).toString('hex'), nowIso());
  return one('SELECT token FROM review_links WHERE line_id=?', lineId).token;
}
/** maria.silva@gmail.com -> mar•••@gmail.com (o endereço inteiro nunca vai para o site: vira alvo de spam e golpe). */
const maskMail = (e) => { const m = /^([^@\s]+)@([^@\s]+)$/.exec(String(e || '')); return m ? `${m[1].slice(0, m[1].length > 4 ? 3 : 1)}•••@${m[2]}` : ''; };
/** Data e hora do primeiro pagamento, direto do registro da venda. Não existe campo para mudar. */
const boughtAt = (id) => one(`SELECT MIN(a) a FROM (SELECT COALESCE(paid_at, updated_at) a FROM checkout_orders WHERE line_id=? AND amount_cents>0 AND mode!='test' AND status IN ('fulfilled','manual','resolved')
  UNION ALL SELECT paid_at FROM payments WHERE line_id=? AND status='valid' AND amount_cents>0)`, id, id).a;
const mailOf = (id) => contact(id).email || one("SELECT payer_email e FROM checkout_orders WHERE line_id=? AND payer_email IS NOT NULL ORDER BY id DESC LIMIT 1", id)?.e || '';
function lineOf(token) {
  const r = /^[a-f0-9]{36}$/.test(String(token || '')) ? one('SELECT line_id FROM review_links WHERE token=?', token) : null;
  if (!r || !isBuyer(r.line_id)) fail(404, 'Este link de avaliação não vale mais.');
  return r.line_id;
}
export function reviewForm(token) {
  const id = lineOf(token); const r = one('SELECT * FROM reviews WHERE line_id=?', id);
  return { name: firstName(contact(id).name || one("SELECT payer_name n FROM checkout_orders WHERE line_id=? AND payer_name IS NOT NULL ORDER BY id DESC LIMIT 1", id)?.n), email: maskMail(mailOf(id)), max: MAX_TEXT, mine: r ? { photo: r.photo || '', showEmail: Boolean(r.show_email), stars: r.stars, text: r.text || '', showName: Boolean(r.show_name) } : null };
}
export function saveReview(b) {
  const id = lineOf(b.t); const stars = Number(b.stars); const text = String(b.text || '').replace(/\s+/g, ' ').trim();
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) fail(400, 'Escolha de 1 a 5 estrelas.');
  if (text.length > MAX_TEXT) fail(400, `O comentário pode ter até ${MAX_TEXT} letras.`);
  const photo = b.photo ? String(b.photo) : null;
  if (photo && !(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/=]+$/.test(photo) && photo.length < 60_000)) fail(400, 'Não foi possível usar esta foto. Escolha outra.');
  const o = one("SELECT payer_name, payer_whatsapp FROM checkout_orders WHERE line_id=? AND amount_cents>0 ORDER BY id DESC LIMIT 1", id) || {}; const c = contact(id);
  // Mudou a avaliação: volta para você aprovar de novo.
  run(`INSERT INTO reviews(line_id, username, name, phone, stars, text, show_name, at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(line_id) DO UPDATE SET stars=excluded.stars, text=excluded.text, show_name=excluded.show_name,
    name=excluded.name, phone=excluded.phone, status='pending', featured=0, seen=0, at=excluded.at, decided_at=NULL`, id, cachedLine(id)?.username || null, c.name || o.payer_name || null, c.phone || o.payer_whatsapp || null, stars, text || null, b.showName === true ? 1 : 0, nowIso());
  run('UPDATE reviews SET photo=?, email=?, show_email=?, hide_photo=0, hide_email=0, hide_date=0 WHERE line_id=?', photo, mailOf(id) || null, b.showEmail === true ? 1 : 0, id);
  return { ok: true };
}

const publicOn = () => getSetting('reviews', {})?.show !== false;
const numbers = () => { const r = one("SELECT COUNT(*) n, AVG(stars) a FROM reviews WHERE status!='spam'"); return { count: r.n, average: r.n ? Math.round(r.a * 10) / 10 : 0 }; };
const chosen = () => all(`SELECT * FROM reviews WHERE status='approved' AND text IS NOT NULL ORDER BY featured DESC, at DESC LIMIT ${SHOWN}`);
const shown = (r) => ({ name: (r.show_name && firstName(r.name)) || 'Cliente Wapp TV', photo: r.hide_photo ? '' : r.photo || '', email: r.show_email && !r.hide_email ? maskMail(r.email) : '', boughtAt: r.hide_date ? '' : boughtAt(r.line_id) || '' });
/** O que o checkout mostra. Nada, até ter avaliações suficientes. */
export function publicReviews() {
  const n = numbers(); const items = chosen();
  if (!publicOn() || n.count < MIN || !items.length) return { show: false };
  return { show: true, ...n, items: items.map((r) => ({ stars: r.stars, text: r.text, ...shown(r) })) };
}
export const reviewsWaiting = () => one("SELECT COUNT(*) n FROM reviews WHERE status='pending'").n;
export function adminReviews() {
  const live = new Set(chosen().map((r) => r.id));
  return { ...numbers(), min: MIN, show: publicOn(), live: publicReviews().show, waiting: reviewsWaiting(),
    items: all("SELECT * FROM reviews ORDER BY status='pending' DESC, at DESC LIMIT 300").map((r) => ({ id: r.id, lineId: r.line_id, username: r.username, name: r.name || '', phone: r.phone || '', publicly: shown(r), has: { photo: Boolean(r.photo), email: Boolean(r.show_email && r.email), date: Boolean(boughtAt(r.line_id)) }, hide: { photo: Boolean(r.hide_photo), email: Boolean(r.hide_email), date: Boolean(r.hide_date) }, stars: r.stars, text: r.text || '', status: r.status, featured: Boolean(r.featured), inCheckout: live.has(r.id), at: r.at })) };
}
export function decideReview(id, action) {
  const r = one('SELECT * FROM reviews WHERE id=?', Number(id)) || fail(404, 'Avaliação não encontrada.');
  if (action === 'feature') {
    if (r.status !== 'approved') fail(400, 'Aprove o comentário primeiro.');
    if (!r.text) fail(400, 'Esta avaliação não tem comentário.');
    if (one('SELECT COUNT(*) n FROM reviews WHERE featured=1 AND id!=?', r.id).n >= SHOWN) fail(400, 'Já há 3 escolhidos. Tire um antes.');
    run('UPDATE reviews SET featured=1 WHERE id=?', r.id); return { ok: true };
  }
  if (action === 'unfeature') { run('UPDATE reviews SET featured=0 WHERE id=?', r.id); return { ok: true }; }
  const tg = /^(show|hide)-(photo|email|date)$/.exec(action);
  if (tg) { run(`UPDATE reviews SET hide_${tg[2]}=? WHERE id=?`, tg[1] === 'hide' ? 1 : 0, r.id); return { ok: true }; }
  const st = { approve: 'approved', hide: 'hidden', spam: 'spam' }[action] || fail(400, 'Ação inválida.');
  run('UPDATE reviews SET status=?, decided_at=?, featured=CASE WHEN ?=\'approved\' THEN featured ELSE 0 END WHERE id=?', st, nowIso(), st, r.id);
  return { ok: true };
}
export const setReviewsShow = (on) => { setSetting('reviews', { ...(getSetting('reviews', {}) || {}), show: on === true }); return { ok: true }; };
