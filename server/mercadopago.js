// Integração com o Mercado Pago. O Access Token fica criptografado nas
// configurações (getSetting('mp')); aqui ele é aberto só na memória desta chamada
// para falar com a API do MP. Nunca é devolvido ao navegador.
import { getSetting } from './db.js';
import { open } from './crypto-box.js';

const BASE = 'https://api.mercadopago.com';

// Lê a configuração do Mercado Pago (token aberto só aqui dentro).
export function mpConfig() {
  const mp = getSetting('mp', {}) || {};
  const token = mp.access_token_enc ? open(mp.access_token_enc) : null;
  return { mode: mp.mode || 'test', publicKey: mp.public_key || '', token, configured: Boolean(token) };
}

// Chamada à API do Mercado Pago. `token` opcional para testar uma chave específica.
export async function mpFetch(path, { method = 'GET', body, token, idempotencyKey } = {}) {
  const tk = token || mpConfig().token;
  if (!tk) { const e = new Error('Mercado Pago não configurado (falta o Access Token).'); e.status = 400; throw e; }
  const headers = { Authorization: `Bearer ${tk}`, Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  if (idempotencyKey) headers['X-Idempotency-Key'] = String(idempotencyKey);
  let r;
  try {
    r = await fetch(`${BASE}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15_000) });
  } catch (e) {
    const err = new Error(e.name === 'TimeoutError' ? 'O Mercado Pago não respondeu a tempo.' : `Falha de conexão com o Mercado Pago: ${e.message}`);
    err.status = 503; throw err;
  }
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch {}
  if (!r.ok) {
    const err = new Error(j?.message || `O Mercado Pago respondeu com erro (${r.status}).`);
    err.status = r.status; err.body = j; throw err;
  }
  return j;
}

// Testa se a chave funciona: faz uma chamada leve e só de leitura.
export async function testConnection(token) {
  const pm = await mpFetch('/v1/payment_methods', { token });
  return { ok: Array.isArray(pm) && pm.length > 0, methods: Array.isArray(pm) ? pm.length : 0 };
}
