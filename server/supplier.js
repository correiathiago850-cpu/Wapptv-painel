// Cliente da API do fornecedor. ÚNICO ponto do sistema que fala com a API.
//
// Autenticação (ver ANALISE.md, item 1): a documentação mostra três formas e
// diverge entre a seção geral e os endpoints. Por isso o modo é configurável e
// NUNCA são enviados dois métodos ao mesmo tempo:
//   api_key_header  -> x-api-key: <API_KEY>
//   api_key_bearer  -> Authorization: Bearer <API_KEY>
//   jwt             -> POST /auth/static-token {username,password} e
//                      Authorization: Bearer <token>, renovado ao expirar ou em 401.
// Também é possível forçar o modo por endpoint com AUTH_OVERRIDES (JSON) no .env,
// ex.: {"POST /migrations/v2":"jwt"}.
//
// Regras: timeout, limite de 500 req/min por conta, 429 respeita Retry-After,
// 5xx com backoff exponencial SÓ para leituras (GET). Escritas não são repetidas
// automaticamente, para não gerar cobrança dupla de créditos.
import { config } from './env.js';
import { getSetting } from './db.js';
import { HttpError, log, redact } from './util.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Configuração efetiva (painel > .env) ----------
export function apiConfig() {
  const o = getSetting('api', {}) || {};
  return {
    baseUrl: (o.base_url || config.apiBaseUrl).replace(/\/+$/, ''),
    apiKey: o.api_key || config.apiKey,
    username: o.username || config.apiUsername,
    password: o.password || config.apiPassword,
    authMode: o.auth_mode || config.apiAuthMode,
    overrides: (() => { try { return JSON.parse(process.env.AUTH_OVERRIDES || '{}'); } catch { return {}; } })(),
  };
}
export function apiConfigured() {
  const c = apiConfig();
  if (!c.baseUrl) return false;
  return c.authMode === 'jwt' ? Boolean(c.username && c.password) : Boolean(c.apiKey);
}

// ---------- Limite de requisições (janela deslizante de 60 s) ----------
const stamps = [];
async function rateGate() {
  for (;;) {
    const now = Date.now();
    while (stamps.length && now - stamps[0] > 60_000) stamps.shift();
    if (stamps.length < config.apiRateLimitPerMinute) { stamps.push(now); return; }
    await sleep(60_000 - (now - stamps[0]) + 25);
  }
}

// ---------- JWT via /auth/static-token ----------
let jwt = null; // { token, exp }
let jwtPromise = null;
function jwtExp(token) {
  try {
    const p = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return p.exp ? p.exp * 1000 : null;
  } catch { return null; }
}
async function getJwt(force = false) {
  if (!force && jwt && (!jwt.exp || jwt.exp - Date.now() > 60_000)) return jwt.token;
  jwtPromise ??= (async () => {
    const c = apiConfig();
    if (!c.username || !c.password) throw new HttpError(503, 'API_USERNAME e API_PASSWORD não configurados no servidor.');
    const r = await rawRequest('POST', '/auth/static-token', { body: { username: c.username, password: c.password }, authHeaders: {} });
    // Resposta documentada: { status: 200, token: "..." }
    const token = r.data?.token;
    if (!token || typeof token !== 'string') throw new HttpError(502, 'A API não devolveu o campo "token" em /auth/static-token.');
    jwt = { token, exp: jwtExp(token) };
    return token;
  })().finally(() => { jwtPromise = null; });
  return jwtPromise;
}
export const resetAuth = () => { jwt = null; };

async function authHeadersFor(method, path, forceRefresh = false) {
  const c = apiConfig();
  const key = `${method} ${path.replace(/\/\d+(?=\/|$|\?)/g, '/{id}').split('?')[0]}`;
  const mode = c.overrides[key] || c.authMode;
  if (mode === 'jwt') return { Authorization: `Bearer ${await getJwt(forceRefresh)}` };
  if (!c.apiKey) throw new HttpError(503, 'API_KEY não configurada no servidor.');
  if (mode === 'api_key_bearer') return { Authorization: `Bearer ${c.apiKey}` };
  return { 'x-api-key': c.apiKey };
}

// ---------- Requisição ----------
function friendly(status, data) {
  const msg = data && (data.message || data.error || data.msg || (Array.isArray(data.errors) ? data.errors.map((e) => e.message || e).join('; ') : null));
  const base = {
    400: 'A API recusou os dados enviados.',
    401: 'A API não aceitou a credencial (API Key ou token).',
    403: 'Sua conta no fornecedor não tem permissão para esta operação.',
    404: 'Registro não encontrado na API.',
    409: 'Conflito: a operação já foi feita ou o registro mudou.',
    422: 'A API recusou os dados enviados.',
    429: 'Limite de requisições da API atingido. Tente de novo em instantes.',
  }[status] || (status >= 500 ? 'A API do fornecedor está com falha no momento. Tente de novo mais tarde.' : `A API respondeu com erro ${status}.`);
  return msg ? `${base} Detalhe: ${redact(String(msg)).slice(0, 300)}` : base;
}

async function rawRequest(method, path, { body, query, authHeaders, headers = {} } = {}) {
  const c = apiConfig();
  const url = new URL(c.baseUrl + path);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
  await rateGate();
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...authHeaders, ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(config.apiTimeoutMs),
    });
  } catch (e) {
    const timeout = e.name === 'TimeoutError' || e.name === 'AbortError';
    throw Object.assign(new HttpError(504, timeout ? 'A API do fornecedor não respondeu a tempo.' : 'Não foi possível conectar à API do fornecedor.'), { network: true });
  }
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text.slice(0, 500) }; }
  return { status: res.status, ok: res.ok, data, headers: res.headers };
}

/**
 * Chama a API. Lança HttpError com mensagem em português quando não der certo.
 * @returns {Promise<{status:number, data:any}>}
 */
export async function api(method, path, opts = {}) {
  const isRead = method === 'GET';
  let attempt = 0;
  let refreshed = false;
  for (;;) {
    attempt++;
    let r;
    try {
      r = await rawRequest(method, path, { ...opts, authHeaders: await authHeadersFor(method, path, false) });
    } catch (e) {
      if (e.network && isRead && attempt < 4) { await sleep(500 * 2 ** (attempt - 1)); continue; }
      log('API', method, path, 'falha de rede', e.message);
      throw e;
    }
    log('API', method, path, r.status);
    if (r.ok) return r;

    if (r.status === 401 && apiConfig().authMode === 'jwt' && !refreshed) { refreshed = true; resetAuth(); continue; }
    if (r.status === 429 && attempt < 3) {
      const ra = Number(r.headers.get('retry-after'));
      await sleep(Math.min(60, Number.isFinite(ra) && ra > 0 ? ra : 2 ** attempt) * 1000);
      continue; // 429 = a API não processou; repetir é seguro
    }
    if (r.status >= 500 && isRead && attempt < 4) { await sleep(500 * 2 ** (attempt - 1)); continue; }
    throw new HttpError(r.status >= 500 ? 502 : r.status === 401 ? 502 : r.status, friendly(r.status, r.data), { apiStatus: r.status, apiData: redact(r.data) });
  }
}

// Extrai uma lista de uma resposta cujo formato exato não está garantido.
export function listFrom(data) {
  if (Array.isArray(data)) return data;
  for (const k of ['data', 'lines', 'items', 'results', 'rows', 'users', 'apps', 'activations', 'history', 'batches']) {
    if (Array.isArray(data?.[k])) return data[k];
    if (Array.isArray(data?.data?.[k])) return data.data[k];
  }
  return [];
}
