// CLASSIFICAÇÃO POR IDADE: olha uma amostra de filmes e séries do servidor (m3u8) e conta quais
// informações vêm preenchidas. Só lê; não guarda nada e nunca devolve o usuário, a senha ou o link.
import { fail } from './util.js';
import { appSettings } from './db.js';
import { fetchLineWithPassword } from './lines.js';

const AGE = ['mpaa_rating', 'mpaa', 'age', 'age_rating', 'content_rating', 'certification', 'classification', 'classificacao', 'parental_rating'];
const KID = /infanti[ls]|\bkids\b|crian[cç]a|desenho|cartoon|gloob|\bbaby\b|nick ?jr|nickelodeon|disney ?(jr|junior|channel)|anima[cç][aãoõ]/i;
const EMPTY = /^(|0|null|undefined|n\/?a|nr|none|not rated|unrated|-)$/i;
const val = (o, k) => { const v = String(o?.[k] ?? '').trim(); return EMPTY.test(v) ? '' : v.slice(0, 40); };
const ageOf = (o) => { for (const k of AGE) { const v = val(o, k); if (v) return v; } return ''; };
const MAX = 12 * 1024 * 1024;

export async function ratingCheck(username, typed) {
  const user = String(username || '').trim();
  if (!user) fail(400, 'Digite o usuário de um cliente ativo.');
  let pw = String(typed || '');
  if (!pw) pw = String((await fetchLineWithPassword(user).catch(() => null))?.password || '');
  if (!pw) fail(400, 'Não achei a senha deste usuário. Digite a senha também.');
  const s = appSettings(); let origin;
  try { origin = new URL(String(s.tv?.server_url || s.server_url || '').trim()).origin; } catch { fail(400, 'O endereço do servidor não está configurado no painel.'); }
  const api = async (q) => {
    const u = new URL('/player_api.php', origin);
    for (const [k, v] of Object.entries({ username: user, password: pw, ...q })) u.searchParams.set(k, v);
    const r = await fetch(u, { signal: AbortSignal.timeout(20_000), headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36' } });
    const parts = []; let n = 0;
    for await (const c of r.body) { n += c.length; if (n > MAX) throw new Error('resposta muito grande'); parts.push(c); }
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  };
  let me;
  try { me = await api({}); } catch { fail(502, 'O servidor da lista não respondeu ao painel. Pode ser bloqueio ao Render.'); }
  if (![1, '1', true].includes(me?.user_info?.auth)) fail(400, 'O servidor recusou este usuário e senha. Use um cliente ativo.');

  const cats = {}; const report = {};
  for (const [kind, act] of [['live', 'get_live_categories'], ['vod', 'get_vod_categories'], ['series', 'get_series_categories']]) {
    const l = await api({ action: act }).catch(() => []);
    cats[kind] = (Array.isArray(l) ? l : []).map((c) => ({ id: String(c.category_id), name: String(c.category_name || '').slice(0, 80) }));
  }
  for (const [kind, list, info, id] of [['vod', 'get_vod_streams', 'get_vod_info', 'stream_id'], ['series', 'get_series', 'get_series_info', 'series_id']]) {
    // metade de pastas infantis, metade das outras
    const kid = cats[kind].filter((c) => KID.test(c.name)); const other = cats[kind].filter((c) => !KID.test(c.name) && !/adult|\+ ?18|18 ?\+|xxx/i.test(c.name));
    const pick = [...kid.slice(0, 3), ...other.slice(0, 6 - Math.min(3, kid.length))];
    const seen = []; const titles = [];
    for (const c of pick) {
      const l = await api({ action: list, category_id: c.id }).catch(() => []);
      if (!Array.isArray(l)) continue;
      const own = l.filter((x) => x && typeof x === 'object').slice(0, 400); seen.push(...own);
      titles.push(...own.slice(0, 4).map((x) => ({ id: x[id], name: String(x.name || '').slice(0, 70), cat: c.name })));
    }
    const tests = [];
    for (let i = 0; i < titles.length; i += 4) { // de 4 em 4 para não pesar no servidor
      tests.push(...await Promise.all(titles.slice(i, i + 4).map(async (t) => {
        const d = await api({ action: info, [info === 'get_vod_info' ? 'vod_id' : 'series_id']: t.id }).catch(() => null);
        const x = d?.info && !Array.isArray(d.info) ? d.info : null;
        return { name: t.name, cat: t.cat, ok: Boolean(x), age: ageOf(x) || ageOf(d?.movie_data), genre: val(x, 'genre'), tmdb: Boolean(val(x, 'tmdb_id') || val(x, 'tmdb')) };
      })));
    }
    const n = (f) => seen.filter(f).length; const m = (f) => tests.filter(f).length;
    report[kind] = {
      list: { total: seen.length, age: n((x) => ageOf(x)), genre: n((x) => val(x, 'genre')), tmdb: n((x) => val(x, 'tmdb_id') || val(x, 'tmdb')), adult: n((x) => ['1', 'true'].includes(String(x.is_adult ?? ''))) },
      info: { total: m((t) => t.ok), asked: tests.length, age: m((t) => t.age), genre: m((t) => t.genre), tmdb: m((t) => t.tmdb) },
      titles: tests.map(({ name, cat, age, genre }) => ({ name, cat, age, genre })),
    };
  }
  const names = (k) => cats[k].map((c) => ({ name: c.name, kid: KID.test(c.name) }));
  return { ...report, cats: { live: names('live'), vod: names('vod'), series: names('series') } };
}
