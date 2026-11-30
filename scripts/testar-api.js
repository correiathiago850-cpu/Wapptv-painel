#!/usr/bin/env node
// Teste real da integração, passo a passo. Rode no SEU computador ou servidor,
// com o .env preenchido:   npm run testar-api
//
// Por padrão faz SÓ LEITURAS (não gasta créditos e não altera nada):
//   1. /auth/static-token (se houver usuário e senha)
//   2. GET /lines com cada forma de autenticação, para descobrir qual a API aceita
//   3. Mostra os NOMES dos campos de uma linha (sem valores sensíveis)
//   4. GET /app-activations/apps
//   5. GET /migrations/v2/batches/latest e /migrations/v2/history
// Nada é impresso com senha, token ou API Key.
import '../server/env.js';
import { config } from '../server/env.js';

const base = config.apiBaseUrl;
const out = (ok, title, detail = '') => console.log(`${ok === null ? '•' : ok ? '✔' : '✘'} ${title}${detail ? `\n    ${detail}` : ''}`);
const hide = (s) => String(s).replace(/wz_[A-Za-z0-9]+/g, 'wz_***').replace(/"(password|senha|token)"\s*:\s*"[^"]*"/gi, '"$1":"***"');

async function req(method, path, headers = {}, body) {
  const t0 = Date.now();
  try {
    const r = await fetch(base + path, {
      method, headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(config.apiTimeoutMs),
    });
    const text = await r.text();
    let json = null; try { json = JSON.parse(text); } catch { /* não é JSON */ }
    return { status: r.status, json, text, ms: Date.now() - t0 };
  } catch (e) { return { status: 0, error: e.message, ms: Date.now() - t0 }; }
}
const shape = (v, depth = 0) => {
  if (Array.isArray(v)) return v.length ? [shape(v[0], depth + 1)] : [];
  if (v && typeof v === 'object' && depth < 3) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, /pass|senha|token|key/i.test(k) ? '***' : shape(x, depth + 1)]));
  return v === null ? null : typeof v;
};
const firstList = (d) => (Array.isArray(d) ? d : ['data', 'lines', 'items', 'results', 'rows'].map((k) => d?.[k]).find(Array.isArray) || []);

console.log(`\nTeste da API em ${base}\n`);
const auths = [];

if (config.apiUsername && config.apiPassword) {
  const r = await req('POST', '/auth/static-token', {}, { username: config.apiUsername, password: config.apiPassword });
  const token = r.json?.token;
  out(r.status === 200 && Boolean(token), `POST /auth/static-token → HTTP ${r.status || 'sem resposta'}`,
    token ? `Campo "token" recebido. Formato da resposta: ${hide(JSON.stringify(shape(r.json)))}` : hide(r.error || r.text).slice(0, 300));
  if (token) auths.push(['jwt', { Authorization: `Bearer ${token}` }]);
} else out(null, 'API_USERNAME/API_PASSWORD vazios: pulando /auth/static-token');

if (config.apiKey) {
  auths.push(['api_key_header', { 'x-api-key': config.apiKey }]);
  auths.push(['api_key_bearer', { Authorization: `Bearer ${config.apiKey}` }]);
} else out(null, 'API_KEY vazia: pulando os testes com API Key');

if (!auths.length) { console.log('\nPreencha o .env (API_KEY e/ou API_USERNAME e API_PASSWORD) e rode de novo.\n'); process.exit(1); }

let good = null;
for (const [mode, headers] of auths) {
  const r = await req('GET', '/lines', headers);
  const ok = r.status >= 200 && r.status < 300;
  out(ok, `GET /lines com ${mode} → HTTP ${r.status || 'sem resposta'} (${r.ms} ms)`, ok ? '' : hide(r.error || r.text).slice(0, 200));
  if (ok && !good) good = { mode, headers, r };
}
if (!good) { console.log('\nNenhuma forma de autenticação foi aceita em GET /lines. Confira a chave/usuário ou fale com o fornecedor.\n'); process.exit(1); }

console.log(`\n→ Use no .env:  API_AUTH_MODE=${good.mode}\n`);
const list = firstList(good.r.json);
out(true, `Resposta de GET /lines: ${list.length} linha(s) na primeira página`);
console.log(`    Formato geral: ${hide(JSON.stringify(shape(good.r.json)))}`);
if (list[0]) console.log(`    Campos de uma linha: ${hide(JSON.stringify(shape(list[0])))}`);

for (const p of ['/app-activations/apps', '/migrations/v2/batches/latest', '/migrations/v2/history']) {
  const r = await req('GET', p, good.headers);
  out(r.status >= 200 && r.status < 300, `GET ${p} → HTTP ${r.status || 'sem resposta'}`, r.status >= 200 && r.status < 300 ? `Formato: ${hide(JSON.stringify(shape(r.json))).slice(0, 400)}` : hide(r.error || r.text).slice(0, 200));
}

console.log('\nCopie este resultado e envie para quem está ajustando o sistema (não contém senhas nem chaves).\n');
