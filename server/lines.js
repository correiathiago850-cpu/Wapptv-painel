// Linhas (clientes) vindas da API: leitura com GET /lines, cache local e normalização.
//
// O formato exato da resposta de GET /lines não está no prompt; por isso a
// normalização aceita os nomes de campo mais prováveis (snake_case e camelCase)
// e guarda o objeto original em "raw". Confira com o script scripts/testar-api.js
// e ajuste FIELD_MAP se a API usar outros nomes (ANALISE.md, item 7).
import { api, listFrom } from './supplier.js';
import { all, one, run, db } from './db.js';
import { config } from './env.js';
import { log } from './util.js';

const FIELD_MAP = {
  id: ['id', 'id_line', 'line_id', '_id'],
  username: ['username', 'user', 'login'],
  password: ['password', 'pass'],
  status: ['status', 'enabled', 'active'],
  expDate: ['exp_date', 'expDate', 'expires_at', 'expiration', 'due_date'],
  isTrial: ['is_trial', 'isTrial', 'trial'],
  trash: ['trash', 'deleted', 'is_deleted'],
  whatsapp: ['whatsapp', 'phone_whatsapp'],
  notes: ['notes', 'note', 'obs'],
  country: ['country'],
  planId: ['planId', 'plan_id', 'plan'],
  addons: ['addons'],
  maxConnections: ['max_connections', 'maxConnections', 'access_iptv', 'connections'],
  packageIptv: ['package_iptv', 'packageIptv'],
  packageP2p: ['package_p2p', 'packageP2p'],
  createdAt: ['created_at', 'createdAt', 'created'],
  updatedAt: ['updated_at', 'updatedAt'],
  owner: ['owner'],
};
const pick = (o, keys) => { for (const k of keys) if (o?.[k] !== undefined && o[k] !== null) return o[k]; return undefined; };

function toIso(v) {
  if (v === undefined || v === null || v === '') return null;
  if (typeof v === 'number') return new Date(v < 1e12 ? v * 1000 : v).toISOString(); // segundos ou ms
  const s = String(v);
  if (/^\d+$/.test(s)) return toIso(Number(s));
  // "2026-01-31 23:59:59" sem fuso -> interpretado em America/Sao_Paulo (UTC-3)
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(s)) return new Date(`${s.replace(' ', 'T')}-03:00`).toISOString();
  const t = Date.parse(s);
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}
const bool01 = (v) => (v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0);

export function normalizeLine(raw) {
  const id = Number(pick(raw, FIELD_MAP.id));
  const status = pick(raw, FIELD_MAP.status);
  const addons = pick(raw, FIELD_MAP.addons);
  return {
    id,
    username: pick(raw, FIELD_MAP.username) !== undefined ? String(pick(raw, FIELD_MAP.username)) : null,
    password: pick(raw, FIELD_MAP.password) ?? null,
    status: status === undefined ? 1 : bool01(status) || (typeof status === 'string' && /ativ|active|enable/i.test(status) ? 1 : 0),
    expDate: toIso(pick(raw, FIELD_MAP.expDate)),
    isTrial: bool01(pick(raw, FIELD_MAP.isTrial)),
    trash: bool01(pick(raw, FIELD_MAP.trash)),
    whatsapp: pick(raw, FIELD_MAP.whatsapp) ?? null,
    notes: pick(raw, FIELD_MAP.notes) ?? '',
    country: pick(raw, FIELD_MAP.country) ?? null,
    planId: pick(raw, FIELD_MAP.planId) !== undefined ? Number(pick(raw, FIELD_MAP.planId)) : null,
    addons: Array.isArray(addons) ? addons.map((a) => (typeof a === 'object' ? Number(a.id) : Number(a))).filter(Number.isFinite) : [],
    maxConnections: pick(raw, FIELD_MAP.maxConnections) !== undefined ? Number(pick(raw, FIELD_MAP.maxConnections)) : null,
    packageIptv: pick(raw, FIELD_MAP.packageIptv) !== undefined ? Number(pick(raw, FIELD_MAP.packageIptv)) : null,
    packageP2p: pick(raw, FIELD_MAP.packageP2p) ?? null,
    createdAt: toIso(pick(raw, FIELD_MAP.createdAt)),
    updatedAt: toIso(pick(raw, FIELD_MAP.updatedAt)),
    owner: pick(raw, FIELD_MAP.owner) ?? null,
  };
}

// Cópia em memória da lista já lida do banco (evita reler e converter milhares de
// linhas a cada tela). É descartada sempre que o cache muda.
let memo = null;
const invalidate = () => { memo = null; };

// Executa várias gravações numa única transação (uma gravação no disco em vez de uma por linha).
function inTx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* já desfeito */ } throw e; }
}

// Grava no cache. A senha da linha NÃO é guardada no banco.
function store(rawList) {
  invalidate();
  return inTx(() => storeRows(rawList));
}
function storeRows(rawList) {
  const now = new Date().toISOString();
  const ins = db.prepare('INSERT INTO lines_cache(id, username, data, synced_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET username = excluded.username, data = excluded.data, synced_at = excluded.synced_at');
  const out = [];
  for (const raw of rawList) {
    const l = normalizeLine(raw);
    if (!Number.isFinite(l.id)) continue;
    const { password, ...safe } = l;
    ins.run(l.id, l.username, JSON.stringify(safe), now);
    out.push(l);
  }
  return out;
}

let syncing = null;
let lastSync = 0;
export const lastSyncAt = () => (lastSync ? new Date(lastSync).toISOString() : null);

/** Lê todas as linhas da API. Segue paginação só se a resposta indicar que existe. */
// GET /lines paginado. Campos de paginação da documentação: items, total,
// actualPage, pagesQuantity. Pede páginas grandes para reduzir chamadas.
const PER_PAGE = 1000;
function pagesOf(data) {
  return Number(data?.pagesQuantity ?? data?.totalPages ?? data?.pages ?? data?.last_page ?? data?.meta?.pagesQuantity ?? 1) || 1;
}
async function fetchAllRaw() {
  const items = [];
  const fetchSet = async (extra) => {
    const first = await api('GET', '/lines', { query: { page: 1, quantityPerPage: PER_PAGE, ...extra } });
    items.push(...listFrom(first.data));
    const pages = pagesOf(first.data);
    for (let p = 2; p <= Math.min(pages, 500); p++) {
      const r = await api('GET', '/lines', { query: { page: p, quantityPerPage: PER_PAGE, ...extra } });
      const more = listFrom(r.data);
      if (!more.length) break;
      items.push(...more);
    }
  };
  await fetchSet({}); // linhas normais (essencial)
  // Linhas de TESTE: o GET /lines padrão pode não trazê-las. Busca à parte, tolerando falha
  // (o `store` deduplica por id, então não há problema se já tiverem vindo acima).
  try { await fetchSet({ is_trial: 1 }); } catch (e) { log('Busca de contas de teste falhou (segue sem elas):', e.message); }
  return items;
}

function storeAll(items) {
  invalidate();
  const kept = inTx(() => {
    const k = storeRows(items);
    const ids = new Set(k.map((l) => l.id));
    // Linhas que sumiram da API saem do cache (foram excluídas no fornecedor).
    const del = db.prepare('DELETE FROM lines_cache WHERE id = ?');
    for (const r of all('SELECT id FROM lines_cache')) if (!ids.has(r.id)) del.run(r.id);
    return k;
  });
  invalidate();
  lastSync = Date.now();
  log('Linhas sincronizadas:', kept.length);
  return kept;
}

function startSync() {
  syncing ??= fetchAllRaw().then(storeAll).finally(() => { syncing = null; });
  return syncing;
}
const hasCache = () => Boolean(one('SELECT 1 AS x FROM lines_cache LIMIT 1'));

// Leitura de clientes SEM travar a tela: se já existe cópia local, responde com ela
// na hora e atualiza em segundo plano. Só espera a API quando o cache está vazio
// (primeira vez) ou quando a atualização é forçada (botão "Atualizar", após uma ação).
export function syncLines({ force = false } = {}) {
  if (force) return startSync();
  if (Date.now() - lastSync < config.linesSyncMinutes * 60_000) return Promise.resolve();
  if (syncing) return hasCache() ? Promise.resolve() : syncing;
  if (hasCache()) { startSync().catch((e) => log('Atualização de clientes em 2º plano falhou:', e.message)); return Promise.resolve(); }
  return startSync();
}

/** Mantém o cache sempre recente, atualizando sozinho em segundo plano. */
export function startAutoSync() {
  const every = Math.max(1, config.linesSyncMinutes) * 60_000;
  setInterval(() => { startSync().catch((e) => log('Atualização automática de clientes falhou:', e.message)); }, every).unref();
}

export function cachedLines() {
  memo ??= all('SELECT data FROM lines_cache').map((r) => JSON.parse(r.data));
  return memo.slice();
}
export function cachedLine(id) {
  const r = one('SELECT data FROM lines_cache WHERE id = ?', Number(id));
  return r ? JSON.parse(r.data) : null;
}
export function cachedLineByUsername(username) {
  const r = one('SELECT data FROM lines_cache WHERE username = ?', String(username));
  return r ? JSON.parse(r.data) : null;
}
/** Atualiza uma linha no cache após uma operação (ex.: bloqueio) sem reler tudo. */
export function patchCachedLine(id, changes) {
  const l = cachedLine(id);
  if (!l) return null;
  const next = { ...l, ...changes };
  invalidate();
  run('UPDATE lines_cache SET data = ?, username = ? WHERE id = ?', JSON.stringify(next), next.username, Number(id));
  return next;
}
export const removeCachedLine = (id) => { invalidate(); return run('DELETE FROM lines_cache WHERE id = ?', Number(id)); };
/** Se a resposta de uma escrita trouxer a linha, aproveita para atualizar o cache. */
export function absorbLine(data) {
  const raw = data?.line || data?.data || data;
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && (raw.id !== undefined || raw.id_line !== undefined)) return store([raw])[0];
  return null;
}
/**
 * Busca a linha (com senha, se a API devolver) direto da API. Usado só no login
 * do cliente; a senha fica apenas na memória desta chamada e nunca é salva.
 */
export async function fetchLineWithPassword(username) {
  // Busca RÁPIDA: pergunta à API só por esse usuário (generalSearch), em vez de
  // baixar todas as linhas. É o que deixa o login do cliente rápido.
  try {
    const r = await api('GET', '/lines', { query: { page: 1, quantityPerPage: 50, generalSearch: username } });
    const list = listFrom(r.data);
    if (list.length) {
      const found = list.map(normalizeLine).find((l) => Number.isFinite(l.id) && String(l.username) === String(username));
      if (found) {
        // Atualiza só essa linha no cache (sem apagar as outras nem marcar sync completo).
        const { password, ...safe } = found;
        invalidate();
        db.prepare('INSERT INTO lines_cache(id, username, data, synced_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET username = excluded.username, data = excluded.data, synced_at = excluded.synced_at')
          .run(found.id, found.username, JSON.stringify(safe), new Date().toISOString());
        return found;
      }
    }
  } catch (e) { log('Busca rápida de linha falhou, caindo para sincronização completa:', e.message); }
  // Também procura entre as contas de TESTE (o GET /lines padrão pode não trazê-las).
  try {
    const r = await api('GET', '/lines', { query: { page: 1, quantityPerPage: 50, generalSearch: username, is_trial: 1 } });
    const found = listFrom(r.data).map(normalizeLine).find((l) => Number.isFinite(l.id) && String(l.username) === String(username));
    if (found) {
      const { password, ...safe } = found;
      invalidate();
      db.prepare('INSERT INTO lines_cache(id, username, data, synced_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET username = excluded.username, data = excluded.data, synced_at = excluded.synced_at')
        .run(found.id, found.username, JSON.stringify(safe), new Date().toISOString());
      return found;
    }
  } catch (e) { log('Busca de teste no login falhou:', e.message); }
  // Reserva: varre tudo (primeiro login, cache vazio ou API sem generalSearch).
  const items = await fetchAllRaw();
  const lines = storeAll(items);
  return lines.find((l) => String(l.username) === String(username)) || null;
}
