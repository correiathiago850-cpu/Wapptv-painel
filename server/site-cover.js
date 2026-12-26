// CAPA DO SITE (carrossel do topo), editada no painel. Sem edição, vale a que veio no index.html.
// As fotos ficam no banco e são servidas em /site-img/<id>; o texto entra na página ao ser servida.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { one, all, run, db, getSetting, setSetting } from './db.js';
import { nowIso, fail, str } from './util.js';

db.exec('CREATE TABLE IF NOT EXISTS site_images (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data BLOB NOT NULL, created_at TEXT NOT NULL)');
const HOME = new URL('../public/index.html', import.meta.url);
const OPEN = '<script type="application/json" id="siteSaved">';
const AGES = ['L', '10', '12', '14', '16', '18']; const POS = ['left', 'center', 'right'];
const isImage = (b) => (b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' ? 'image/webp'
  : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg' : b.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' ? 'image/png' : null);

function split(html) {
  const a = html.indexOf(OPEN); const start = a + OPEN.length; const end = html.indexOf('</script>', start);
  return a < 0 || end < 0 ? null : { before: html.slice(0, start), json: html.slice(start, end), after: html.slice(end) };
}
export function saveImage(dataUrl) {
  const m = /^data:image\/[a-z+]+;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  const buf = m ? Buffer.from(m[1], 'base64') : null; const mime = buf && isImage(buf);
  if (!mime) fail(400, 'Imagem inválida. Use uma foto JPG, PNG ou WebP.');
  if (buf.length > 1_500_000) fail(400, 'Imagem pesada demais. Use uma menor.');
  const id = createHash('sha256').update(buf).digest('hex').slice(0, 32);
  run('INSERT OR IGNORE INTO site_images(id, mime, data, created_at) VALUES(?,?,?,?)', id, mime, buf, nowIso());
  run('UPDATE site_images SET created_at=? WHERE id=?', nowIso(), id); // usada agora: não é lixo
  return { id, url: `/site-img/${id}` };
}
export const imageOf = (id) => one('SELECT mime, data FROM site_images WHERE id=?', String(id));

function originals() {
  const p = split(readFileSync(HOME, 'utf8')); if (!p) return [];
  const img = (v) => { try { return v ? saveImage(v).id : ''; } catch { return ''; } };
  return (JSON.parse(p.json).slides || []).map((s) => ({ kind: s.kind || '', title: String(s.title || '').trim(), desc: String(s.desc || '').trim(), meta: s.meta || '', age: AGES.includes(s.age) ? s.age : 'L', pos: 'center', on: true, image: img(s.image), titleImage: img(s.titleImage) }));
}
export function getCover() {
  const c = getSetting('site_cover', null);
  return { custom: Boolean(c), at: c?.at || null, slides: c?.slides || originals() };
}
export function setCover(input) {
  if (!Array.isArray(input) || !input.length) fail(400, 'Deixe pelo menos um destaque na capa.');
  if (input.length > 12) fail(400, 'Use no máximo 12 destaques.');
  const slides = input.map((s, i) => {
    const n = `Destaque ${i + 1}`;
    const pic = (v, need) => { const id = String(v || ''); if (!id && !need) return ''; if (!/^[a-f0-9]{32}$/.test(id) || !one('SELECT 1 AS x FROM site_images WHERE id=?', id)) fail(400, `${n}: escolha a foto de fundo.`); return id; };
    return {
      kind: str(s.kind, 30, `${n}, etiqueta`) || '', title: str(s.title, 60, `${n}, título`) || fail(400, `${n}: escreva o título.`), desc: str(s.desc, 240, `${n}, descrição`) || '', meta: str(s.meta, 80, `${n}, detalhes`) || '',
      age: AGES.includes(String(s.age)) ? String(s.age) : 'L', pos: POS.includes(s.pos) ? s.pos : 'center', on: s.on !== false, image: pic(s.image, true), titleImage: pic(s.titleImage, false),
    };
  });
  if (!slides.some((s) => s.on)) fail(400, 'Deixe pelo menos um destaque visível.');
  setSetting('site_cover', { slides, at: nowIso() });
  // Apaga fotos trocadas (com um dia de folga para quem está com o editor aberto).
  const used = new Set(slides.flatMap((s) => [s.image, s.titleImage])); const old = new Date(Date.now() - 864e5).toISOString();
  for (const r of all('SELECT id FROM site_images WHERE created_at<?', old)) if (!used.has(r.id)) run('DELETE FROM site_images WHERE id=?', r.id);
  return getCover();
}
export function resetCover() { setSetting('site_cover', null); return getCover(); }

/** Versão da capa (entra no ETag) e a página já com ela. Qualquer problema: página original. */
export const coverVersion = () => getSetting('site_cover', null)?.at || '';
export function homeWithCover(html) {
  const c = getSetting('site_cover', null); const p = c && split(html);
  if (!p) return html;
  const d = JSON.parse(p.json);
  d.slides = c.slides.filter((s) => s.on).map((s) => ({ kind: s.kind, title: s.title, desc: s.desc, meta: s.meta, age: s.age, pos: s.pos, image: `/site-img/${s.image}`, titleImage: s.titleImage ? `/site-img/${s.titleImage}` : '' }));
  return p.before + JSON.stringify(d).replace(/</g, '\\u003c') + p.after;
}
