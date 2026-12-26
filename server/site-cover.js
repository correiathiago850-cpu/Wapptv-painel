// SITE EDITÁVEL NO PAINEL: capa (carrossel), streamings, canais, categorias, logo e contato.
// Parte sem edição continua a que veio no index.html.
// As fotos ficam no banco e são servidas em /site-img/<id>; o texto entra na página ao ser servida.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { one, all, run, db, getSetting, setSetting } from './db.js';
import { nowIso, fail, str, phoneOrFail } from './util.js';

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
function store(buf, mime) {
  const id = createHash('sha256').update(buf).digest('hex').slice(0, 32);
  run('INSERT OR IGNORE INTO site_images(id, mime, data, created_at) VALUES(?,?,?,?)', id, mime, buf, nowIso());
  run('UPDATE site_images SET created_at=? WHERE id=?', nowIso(), id); // usada agora: não é lixo
  return { id, url: `/site-img/${id}` };
}
export function saveImage(dataUrl) {
  const m = /^data:image\/[a-z+]+;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  const buf = m ? Buffer.from(m[1], 'base64') : null; const mime = buf && isImage(buf);
  if (!mime) fail(400, 'Imagem inválida. Use uma foto JPG, PNG ou WebP.');
  if (buf.length > 1_500_000) fail(400, 'Imagem pesada demais. Use uma menor.');
  return store(buf, mime);
}
export const imageOf = (id) => one('SELECT mime, data FROM site_images WHERE id=?', String(id));

const ART = ['night', 'city', 'planet', 'field', 'hills', 'peaks', 'waves'];
const PARTS = ['slides', 'vitA', 'vitB', 'cats', 'prints', 'geral'];
const PRINTS = ['tv', 'catalogo', 'categorias', 'inicio'];
const GERAL = ['brand', 'logo', 'whatsapp', 'clientAreaUrl', 'waFabMsg', 'waSupportMsg', 'footerCompany'];
let origCache = null;
// O que veio no arquivo do site, com as fotos embutidas guardadas no banco (SVG só daqui, nunca de envio).
function originals() {
  const saved = JSON.parse(split(readFileSync(HOME, 'utf8'))?.json || '{}');
  const img = (v) => { const m = /^data:(image\/[a-z+]+);base64,(.+)$/.exec(String(v || '')); if (!m) return ''; const b = Buffer.from(m[2], 'base64'); const mime = isImage(b) || (m[1] === 'image/svg+xml' ? m[1] : null); return mime ? store(b, mime).id : ''; };
  if (origCache && one('SELECT COUNT(*) n FROM site_images').n) { const keep = origCache.ids; if (keep.every((id) => one('SELECT 1 AS x FROM site_images WHERE id=?', id))) return origCache.data; }
  const list = (x) => ({ title: x?.title || '', items: (x?.items || []).map((i) => ({ name: String(i.name || '').trim(), image: img(i.image) })) });
  const data = {
    slides: (saved.slides || []).map((s) => ({ kind: s.kind || '', title: String(s.title || '').trim(), desc: String(s.desc || '').trim(), meta: s.meta || '', age: AGES.includes(s.age) ? s.age : 'L', pos: 'center', on: true, image: img(s.image), titleImage: img(s.titleImage) })),
    vitA: list(saved.vitA), vitB: list(saved.vitB),
    cats: (saved.cats || []).map((c) => ({ name: String(c.name || '').trim(), art: ART.includes(c.art) ? c.art : 'city', image: img(c.image) })),
    prints: Object.fromEntries(PRINTS.map((k) => [k, img(saved.screenshots?.[k])])),
    geral: Object.fromEntries(GERAL.map((k) => [k, k === 'logo' ? img(saved.logo) : saved[k] || ''])),
  };
  origCache = { data, ids: imagesIn(data) };
  return data;
}
const imagesIn = (d) => [...new Set([...(d.slides || []).flatMap((s) => [s.image, s.titleImage]), ...[d.vitA, d.vitB].flatMap((v) => (v?.items || []).map((i) => i.image)), ...(d.cats || []).map((c) => c.image), ...Object.values(d.prints || {}), d.geral?.logo])].filter(Boolean);
export function getCover() {
  const c = getSetting('site_cover', null) || {}; const o = originals();
  return { at: c.at || null, changed: PARTS.filter((k) => c[k]), ...Object.fromEntries(PARTS.map((k) => [k, c[k] || o[k]])) };
}

const pic = (v, need) => { const id = String(v || ''); if (!id && !need) return ''; if (!/^[a-f0-9]{32}$/.test(id) || !one('SELECT 1 AS x FROM site_images WHERE id=?', id)) fail(400, need || 'Uma das imagens não foi encontrada. Envie de novo.'); return id; };
const CHECK = {
  slides(input) {
    if (!Array.isArray(input) || !input.length) fail(400, 'Deixe pelo menos um destaque na capa.');
    if (input.length > 12) fail(400, 'Use no máximo 12 destaques.');
    const slides = input.map((s, i) => {
      const n = `Destaque ${i + 1}`;
      return {
        kind: str(s.kind, 30, `${n}, etiqueta`) || '', title: str(s.title, 60, `${n}, título`) || fail(400, `${n}: escreva o título.`), desc: str(s.desc, 240, `${n}, descrição`) || '', meta: str(s.meta, 80, `${n}, detalhes`) || '',
        age: AGES.includes(String(s.age)) ? String(s.age) : 'L', pos: POS.includes(s.pos) ? s.pos : 'center', on: s.on !== false, image: pic(s.image, `${n}: escolha a foto de fundo.`), titleImage: pic(s.titleImage),
      };
    });
    if (!slides.some((s) => s.on)) fail(400, 'Deixe pelo menos um destaque visível.');
    return slides;
  },
  vit(input, label) {
    const items = Array.isArray(input?.items) ? input.items : [];
    if (!items.length) fail(400, `${label}: deixe pelo menos um item.`);
    if (items.length > 40) fail(400, `${label}: no máximo 40 itens.`);
    return { title: str(input.title, 40, `${label}, título`) || label, items: items.map((x, i) => ({ name: str(x.name, 40, `${label} ${i + 1}, nome`) || fail(400, `${label}, item ${i + 1}: escreva o nome.`), image: pic(x.image) })) };
  },
  vitA: (v) => CHECK.vit(v, 'Streamings'), vitB: (v) => CHECK.vit(v, 'Canais'),
  cats(input) {
    if (!Array.isArray(input) || !input.length) fail(400, 'Deixe pelo menos uma categoria.');
    if (input.length > 12) fail(400, 'Use no máximo 12 categorias.');
    return input.map((c, i) => ({ name: str(c.name, 40, `Categoria ${i + 1}, nome`) || fail(400, `Categoria ${i + 1}: escreva o nome.`), art: ART.includes(c.art) ? c.art : 'city', image: pic(c.image) }));
  },
  prints: (p) => Object.fromEntries(PRINTS.map((k) => [k, pic(p?.[k])])),
  geral(g = {}) {
    const url = str(g.clientAreaUrl, 300, 'Link da área do cliente') || '/area-cliente/';
    if (!/^(\/(?!\/)|https:\/\/)\S*$/.test(url)) fail(400, 'Link da área do cliente: use um endereço que comece com https:// ou com /.');
    return {
      brand: str(g.brand, 30, 'Nome da marca') || fail(400, 'Escreva o nome da marca.'), logo: pic(g.logo), whatsapp: phoneOrFail(g.whatsapp).replace(/\D/g, ''), clientAreaUrl: url,
      waFabMsg: str(g.waFabMsg, 300, 'Mensagem do botão flutuante') || '', waSupportMsg: str(g.waSupportMsg, 300, 'Mensagem do botão de suporte') || '', footerCompany: str(g.footerCompany, 160, 'Empresa e CNPJ') || '',
    };
  },
};
/** Publica só as partes enviadas; as outras ficam como estão. */
export function setCover(body = {}) {
  const next = { ...(getSetting('site_cover', null) || {}) }; let n = 0;
  for (const k of PARTS) if (body[k] !== undefined) { next[k] = CHECK[k](body[k]); n++; }
  if (!n) fail(400, 'Nada para publicar.');
  next.at = nowIso(); setSetting('site_cover', next);
  // Apaga fotos trocadas (com um dia de folga para quem está com o editor aberto).
  const used = new Set([...imagesIn(next), ...imagesIn(originals())]); const old = new Date(Date.now() - 864e5).toISOString();
  for (const r of all('SELECT id FROM site_images WHERE created_at<?', old)) if (!used.has(r.id)) run('DELETE FROM site_images WHERE id=?', r.id);
  return getCover();
}
export function resetCover(part) {
  if (!PARTS.includes(part)) fail(400, 'Parte do site não encontrada.');
  const c = { ...(getSetting('site_cover', null) || {}) }; delete c[part];
  setSetting('site_cover', PARTS.some((k) => c[k]) ? { ...c, at: nowIso() } : null);
  return getCover();
}

/** Versão da capa (entra no ETag) e a página já com ela. Qualquer problema: página original. */
export const coverVersion = () => getSetting('site_cover', null)?.at || '';
export function homeWithCover(html) {
  const c = getSetting('site_cover', null); const p = c && split(html);
  if (!p) return html;
  const d = JSON.parse(p.json);
  const u = (id) => (id ? `/site-img/${id}` : '');
  if (c.slides) d.slides = c.slides.filter((s) => s.on).map((s) => ({ kind: s.kind, title: s.title, desc: s.desc, meta: s.meta, age: s.age, pos: s.pos, image: `/site-img/${s.image}`, titleImage: s.titleImage ? `/site-img/${s.titleImage}` : '' }));
  for (const k of ['vitA', 'vitB']) if (c[k]) d[k] = { title: c[k].title, items: c[k].items.map((i) => ({ name: i.name, image: u(i.image) })) };
  if (c.cats) d.cats = c.cats.map((x) => ({ ...x, image: u(x.image) }));
  if (c.prints) d.screenshots = Object.fromEntries(Object.entries(c.prints).map(([k, v]) => [k, u(v)]));
  if (c.geral) Object.assign(d, c.geral, { logo: u(c.geral.logo) });
  return p.before + JSON.stringify(d).replace(/</g, '\\u003c') + p.after;
}
