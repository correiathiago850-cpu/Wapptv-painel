// Lê o arquivo .env (sem dependências) e expõe a configuração.
// Credenciais ficam só aqui no servidor: nunca vão para o navegador nem para o APK.
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function loadDotEnv(file) {
  if (!existsSync(file)) return;
  for (const raw of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i < 1) continue;
    const key = line.slice(0, i).trim();
    let val = line.slice(i + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) val = val.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = val;
  }
}
loadDotEnv(resolve(ROOT, '.env'));

const env = (k, d = '') => (process.env[k] ?? d).trim();
const placeholder = (v) => !v || /^(INSERIR|SEU_|SUA_|COLOQUE)/i.test(v);

export const config = {
  port: Number(env('PORT', '3000')),
  host: env('HOST', '0.0.0.0'),
  publicUrl: env('PUBLIC_URL', ''),           // ex.: https://assinatura.seudominio.com
  trustProxy: env('TRUST_PROXY', '0') === '1', // 1 quando estiver atrás de Nginx/Caddy
  dbFile: resolve(ROOT, env('DB_FILE', 'data/app.db')),
  sessionHours: Number(env('SESSION_HOURS', '12')),

  // API do fornecedor
  apiBaseUrl: env('API_BASE_URL', 'https://mcapi.knewcms.com:2087').replace(/\/+$/, ''),
  apiKey: placeholder(env('API_KEY')) ? '' : env('API_KEY'),
  apiUsername: placeholder(env('API_USERNAME')) ? '' : env('API_USERNAME'),
  apiPassword: placeholder(env('API_PASSWORD')) ? '' : env('API_PASSWORD'),
  apiTimeoutMs: Number(env('API_TIMEOUT_SECONDS', '30')) * 1000,
  // Como autenticar: api_key_bearer | api_key_header | jwt  (ver ANALISE.md, item 1)
  apiAuthMode: env('API_AUTH_MODE', 'api_key_header'),
  apiRateLimitPerMinute: Math.min(500, Number(env('API_RATE_LIMIT_PER_MINUTE', '450'))),
  linesSyncMinutes: Number(env('LINES_SYNC_MINUTES', '5')),

  // Primeiro administrador (criado só se não existir nenhum)
  adminUsername: env('ADMIN_USERNAME', 'admin'),
  adminPassword: env('ADMIN_PASSWORD', ''),
};
