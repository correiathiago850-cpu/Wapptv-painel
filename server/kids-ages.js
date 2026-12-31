// IDADE DOS FILMES para o perfil infantil do app de TV. Fonte: Wikidata (dados livres, CC0), pelo número do TMDB,
// que o servidor da lista já manda em cada filme. Vale primeiro a classificação do Brasil; sem ela, a dos outros países.
//   ok = conferido até 12 anos   no = 13 anos ou mais (sai mesmo da pasta infantil)
// E o que é feito para criança (kids-list.js): kid = filmes, films/shows = nomes, bad/badf = anime e desenho de adulto.
import { existsSync, readFileSync, writeFileSync, renameSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { config } from './env.js';
import { log } from './util.js';
import { fetchKidsList, YES, NEVER, ask } from './kids-list.js';

const LIMIT = 13; // entra até 12 anos
const KID = -1; // "indicado para crianças"
const R = {
  P3216: { Q26678731: KID, Q26678732: 10, Q26678733: 12, Q26678734: 14, Q26678735: 16, Q26678736: 18 }, // Brasil
  P1657: { Q18665330: KID, Q18665334: 8, Q29841078: 8, Q50321114: 8, Q18665339: 13, Q29841070: 13, Q18665344: 17, Q206904: 17, Q18665349: 18, Q47274658: 18 }, // EUA
  P2629: { Q23301853: KID, Q117744832: KID, Q23301854: 8, Q47542319: 8, Q23301855: 12, Q23301856: 12, Q87129104: 14, Q4550895: 15, Q4557532: 18, Q7274429: 18, Q47542338: 18, Q47542339: 18, Q104657801: 18 }, // Reino Unido
  P1981: { Q20644794: 0, Q20644795: 6, Q20644796: 12, Q20644797: 16, Q20644798: 18 }, // Alemanha
  P2758: { Q23817729: 0, Q23817739: 12, Q23817740: 12, Q23817741: 16, Q23817742: 18, Q23837002: 18, Q23925995: 18, Q23926014: 18 }, // França
  P3156: { Q26708075: 0, Q26708076: 8, Q26708077: 15, Q98555619: 15, Q26708078: 15, Q26708079: 18, Q26708080: 18, Q26708081: 18 }, // Austrália
  P3306: { Q27253957: KID, Q27253939: 0, Q27253940: 7, Q27253945: 12, Q27253947: 16, Q27253952: 18, Q27253956: 18 }, // Espanha
  P5970: { Q56887384: 0, Q56887459: 6, Q56887490: 11, Q80654859: 12, Q56887761: 15, Q80655145: 16, Q80656032: 16 }, // Dinamarca
  P2756: { Q23790275: 0, Q23790279: 12, Q23790282: 15, Q23790322: 18 }, // Japão
};

/** Junta as classificações de todos os países. rows = { P3216: [[tmdb, Q], ...], ... } */
export function decide(rows) {
  const by = new Map();
  for (const [p, list] of Object.entries(rows)) {
    for (const [id, q] of list) {
      const age = R[p]?.[q]; if (age === undefined) continue;
      const f = by.get(id) || { br: null, us: null, all: [], kid: false }; by.set(id, f);
      if (p === 'P3216') f.br = Math.max(f.br ?? KID, age);
      if (p === 'P1657') f.us = Math.max(f.us ?? KID, age);
      f.all.push(age); if (age === KID) f.kid = true;
    }
  }
  const ok = []; const no = []; const low = []; const soft = [];
  for (const [id, f] of by) {
    // Sem idade do Brasil vale a dos Estados Unidos; sem as duas, a do meio entre os países (a mais alta exagerava).
    const l = f.all.sort((a, b) => a - b); const age = f.br ?? f.us ?? l[Math.floor((l.length - 1) / 2)];
    if (age >= LIMIT) { no.push(id); if (f.br === null && f.us === 13) soft.push(id); }
    else if (f.br !== null || f.kid) ok.push(id); // do Brasil até 12 anos, ou indicado para criança lá fora
    if (age <= 10) low.push(id);
  }
  return { ok, no, low, soft }; // soft: "13 anos" só dos Estados Unidos (PG-13), que aqui costuma ser 10 ou 12
}
// Lista de números guardada pela diferença entre um e outro: um quarto do tamanho.
const pack = (l) => { let last = 0; return l.sort((a, b) => a - b).map((n) => { const d = n - last; last = n; return d; }).join(','); };

const seed = join(dirname(fileURLToPath(import.meta.url)), 'kids-ages-seed.json');
const file = join(dirname(config.dbFile), 'kids-ages.json');
let mem = null;
/** { body, gz } do arquivo mais novo. */
export function kidsAges() {
  if (!mem) { let body = readFileSync(existsSync(file) ? file : seed);
    if (body.subarray(0, 6).toString() !== '{"v":3') body = readFileSync(seed); // guardada antes da lista infantil
    mem = { body, gz: gzipSync(body) }; }
  return mem;
}

export async function build() {
  const rows = {};
  for (const p of Object.keys(R)) {
    rows[p] = (await ask(`SELECT ?t ?x WHERE { ?f wdt:${p} ?x; wdt:P4947 ?t }`)).split(/\r?\n/).slice(1).map((l) => /^(\d+),.*\/(Q\d+)$/.exec(l)).filter(Boolean).map((m) => [Number(m[1]), m[2]]);
  }
  const { ok, no, low, soft } = decide(rows);
  if (ok.length < 1200 || no.length < 10000) throw new Error(`lista incompleta (${ok.length}/${no.length})`); // nunca troca a boa por uma pela metade
  const pg = new Set(soft); const k = await fetchKidsList(no.filter((t) => !pg.has(t)), ok, low);
  const mine = new Set(k.kid); const no2 = pack(no.filter((t) => !(pg.has(t) && mine.has(t)))); // PG-13 feito para criança ou família: fica
  const g = Object.fromEntries(Object.entries(k.genres).map(([n, x]) => [n, [pack(x.f), pack(x.s)]]));
  return JSON.stringify({ v: 3, at: new Date().toISOString().slice(0, 10), limit: LIMIT, ok: pack(ok), no: no2, kid: pack(k.kid), films: pack(k.films), shows: pack(k.shows), bad: pack(k.bad), badf: pack(k.badf), yes: YES, never: NEVER, g });
}
/** Uma vez por semana busca os filmes novos. Se falhar, continua com a lista que já tem. */
export async function refreshKidsAges() {
  try {
    if (existsSync(file) && kidsAges().body.subarray(0, 6).toString() === '{"v":3' && Date.now() - statSync(file).mtimeMs < 7 * 864e5) return false;
    const body = await build(); writeFileSync(`${file}.tmp`, body); renameSync(`${file}.tmp`, file); mem = null; return true;
  } catch (e) { log('Idade dos filmes:', e.message); return false; }
}
