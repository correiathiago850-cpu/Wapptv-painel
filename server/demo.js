// Conta ADM de TESTE do aplicativo Wapp TV.
// Um mini-servidor no mesmo formato do Xtream (player_api.php, /movie, /series, /live)
// com 5 filmes, 5 séries e 5 canais fictícios. Tudo abre no player de verdade e
// mostra o vídeo "Conteúdo fora do ar". Não passa pelo servidor dos clientes.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { randomInt } from 'node:crypto';
import { resolve } from 'node:path';
import { ROOT } from './env.js';
import { getSetting, setSetting } from './db.js';
import { seal, open } from './crypto-box.js';
import { safeEqual, loginAllowed, loginFailed } from './auth.js';
import { fail } from './util.js';

const MEDIA = resolve(ROOT, 'server/demo-media');
const PLOT = 'Conteúdo fictício para testar o aplicativo. Ao abrir, o player mostra a tela "Conteúdo fora do ar".';
const SEG_SECONDS = 6;
const SEG_COUNT = 10;
const N = [1, 2, 3, 4, 5]; // no máximo 5 de cada
// Números altos para nunca coincidir com conteúdos do servidor dos clientes.
const MOVIE = 990100, SERIES = 990200, LIVE = 990300, EPISODE = 990400;
const CAT = { vod: '99001', series: '99002', live: '99003' };

// ---------- Usuário e senha (a senha fica criptografada no banco) ----------
const randomPassword = () => Array.from({ length: 10 }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[randomInt(31)]).join('');

export function demoAccount() {
  const s = getSetting('demo_account', null);
  const password = s?.password ? open(s.password) : null;
  if (s?.username && password) return { enabled: s.enabled !== false, username: s.username, password };
  const fresh = { enabled: true, username: 'admwapptv', password: randomPassword() };
  setSetting('demo_account', { ...fresh, password: seal(fresh.password) });
  return fresh;
}

export function saveDemoAccount(b) {
  const next = { ...demoAccount() };
  if (b.enabled !== undefined) next.enabled = Boolean(b.enabled);
  // Usuário e senha vão dentro do endereço do vídeo: só letras, números, ponto, traço e _.
  if (b.username !== undefined) {
    next.username = String(b.username).trim();
    if (!/^[A-Za-z0-9._-]{4,40}$/.test(next.username)) fail(400, 'Usuário: de 4 a 40 letras ou números, sem espaços nem acentos.');
  }
  if (b.password !== undefined) {
    next.password = String(b.password).trim();
    if (!/^[A-Za-z0-9._-]{6,40}$/.test(next.password)) fail(400, 'Senha: de 6 a 40 letras ou números, sem espaços nem acentos.');
  }
  setSetting('demo_account', { ...next, password: seal(next.password) });
  return next;
}

// ---------- Catálogo ----------
function catalog(action, q, base) {
  const added = (n) => String(1_767_225_600 + n * 86_400);
  const img = (name) => `${base}/img/${name}.jpg`;
  const movies = N.map((n) => ({ num: n, name: `Filme de teste ${n}`, stream_type: 'movie', stream_id: MOVIE + n, stream_icon: img(`filme-${n}`), added: added(n), category_id: CAT.vod, container_extension: 'mp4' }));
  const series = N.map((n) => ({ num: n, name: `Série de teste ${n}`, series_id: SERIES + n, cover: img(`serie-${n}`), plot: PLOT, genre: 'Teste', last_modified: added(n), category_id: CAT.series }));
  const live = N.map((n) => ({ num: n, name: `Canal de teste ${n}`, stream_type: 'live', stream_id: LIVE + n, stream_icon: img(`canal-${n}`), added: added(n), category_id: CAT.live }));
  const inCat = (list) => (q.category_id ? list.filter((x) => x.category_id === q.category_id) : list);
  switch (action) {
    case 'get_vod_categories': return [{ category_id: CAT.vod, category_name: 'Filmes de teste', parent_id: 0 }];
    case 'get_series_categories': return [{ category_id: CAT.series, category_name: 'Séries de teste', parent_id: 0 }];
    case 'get_live_categories': return [{ category_id: CAT.live, category_name: 'Canais de teste', parent_id: 0 }];
    case 'get_vod_streams': return inCat(movies);
    case 'get_series': return inCat(series);
    case 'get_live_streams': return inCat(live);
    case 'get_vod_info': {
      const m = movies.find((x) => String(x.stream_id) === q.vod_id);
      return m ? { info: { movie_image: m.stream_icon, plot: PLOT, genre: 'Teste', duration: '00:01:00' }, movie_data: m } : { info: [] };
    }
    case 'get_series_info': {
      const s = series.find((x) => String(x.series_id) === q.series_id);
      if (!s) return { info: [], episodes: {} };
      return { info: s, episodes: { 1: [1, 2, 3].map((e) => ({
        id: String(EPISODE + s.num * 10 + e), episode_num: e, title: `Episódio ${e}`, container_extension: 'mp4', season: 1,
        info: { plot: PLOT, duration: '00:01:00' },
      })) } };
    }
    default: return [];
  }
}

// Canal "ao vivo": uma lista que anda com o relógio e repete os trechos sem parar.
export function livePlaylist(now = Date.now()) {
  const seq = Math.floor(now / 1000 / SEG_SECONDS);
  const lines = ['#EXTM3U', '#EXT-X-VERSION:3', `#EXT-X-TARGETDURATION:${SEG_SECONDS}`, `#EXT-X-MEDIA-SEQUENCE:${seq}`,
    // descontinuidades que já saíram da lista (uma no começo de cada repetição)
    `#EXT-X-DISCONTINUITY-SEQUENCE:${Math.floor((seq - 1) / SEG_COUNT)}`];
  for (let i = seq; i < seq + 6; i++) {
    if (i % SEG_COUNT === 0) lines.push('#EXT-X-DISCONTINUITY');
    lines.push(`#EXTINF:${SEG_SECONDS}.000,`, `seg${i % SEG_COUNT}.ts`);
  }
  return `${lines.join('\n')}\n`;
}

// ---------- Respostas ----------
const HEAD = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };

// Entrega o arquivo aceitando "Range" (sem isso o player não avança nem volta).
async function sendFile(req, res, name, type, cache = 'private, max-age=3600') {
  const file = resolve(MEDIA, name);
  const { size } = await stat(file);
  const headers = { ...HEAD, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': cache };
  let start = 0, end = size - 1, status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); }
    else start = Math.max(0, size - Number(m[2]));
    if (start > end) { res.writeHead(416, { ...HEAD, 'Content-Range': `bytes */${size}` }); return res.end(); }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = end - start + 1;
  res.writeHead(status, headers);
  if (req.method === 'HEAD') return res.end();
  const rs = createReadStream(file, { start, end });
  rs.on('error', () => res.destroy());
  res.on('close', () => rs.destroy());
  rs.pipe(res);
}
const text = (req, res, status, type, body) => {
  res.writeHead(status, { ...HEAD, 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(req.method === 'HEAD' ? undefined : body);
};

/** Atende /demo/*. `origin` = endereço público do painel; `ip` = visitante. */
export async function serveDemo(req, res, url, { origin, ip }) {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, HEAD); return res.end(); }
  const path = url.pathname.slice('/demo'.length);
  const json = (data) => text(req, res, 200, 'application/json; charset=utf-8', JSON.stringify(data));
  const notFound = () => text(req, res, 404, 'text/plain; charset=utf-8', 'Não encontrado.');
  const img = /^\/img\/((?:filme|serie|canal)-[1-5]\.jpg)$/.exec(path);
  if (img) return sendFile(req, res, img[1], 'image/jpeg', 'public, max-age=86400');

  const acc = demoAccount();
  const valid = (u, p) => {
    if (!acc.enabled || !loginAllowed(`demo:${ip}`)) return false;
    const ok = safeEqual(u, acc.username) & safeEqual(p, acc.password);
    if (!ok) loginFailed(`demo:${ip}`);
    return Boolean(ok);
  };

  if (path === '/player_api.php') {
    const q = Object.fromEntries(url.searchParams);
    const ok = valid(q.username || '', q.password || '');
    if (!ok) return json(q.action ? [] : { user_info: { auth: 0, status: 'Disabled' } });
    if (q.action) return json(catalog(q.action, q, `${origin}/demo`));
    return json({ user_info: { username: acc.username, auth: 1, status: 'Active', exp_date: null, is_trial: '0', max_connections: '5' } });
  }
  const m = /^\/(movie|series|live)\/([^/]+)\/([^/]+)\/([A-Za-z0-9]+)\.(mp4|m3u8|ts)$/.exec(path);
  if (!m || !valid(m[2], m[3])) return notFound();
  const [, kind, , , id, ext] = m;
  const n = Number(id);
  if (kind === 'live') {
    if (ext === 'm3u8' && n > LIVE && n <= LIVE + 5) return text(req, res, 200, 'application/vnd.apple.mpegurl', livePlaylist());
    if (ext === 'ts' && /^seg\d$/.test(id)) return sendFile(req, res, `${id}.ts`, 'video/mp2t');
    return notFound();
  }
  const exists = kind === 'movie' ? n > MOVIE && n <= MOVIE + 5
    : N.some((s) => [1, 2, 3].some((e) => n === EPISODE + s * 10 + e));
  return exists && ext === 'mp4' ? sendFile(req, res, 'fora-do-ar.mp4', 'video/mp4') : notFound();
}
