// Integração com o Asaas — usado para o Pix (avulso) e, principalmente, o Pix
// Automático (recorrente), que o Mercado Pago não oferece pela API pública.
// A API key fica criptografada nas configurações (getSetting('asaas')); aqui ela é
// aberta só na memória desta chamada. Nunca volta para o navegador nem para o GitHub.
import { getSetting } from './db.js';
import { open } from './crypto-box.js';

const BASE_PROD = 'https://api.asaas.com/v3';
const BASE_SANDBOX = 'https://api-sandbox.asaas.com/v3';

// Lê a configuração do Asaas (chave aberta só aqui dentro).
export function asaasConfig() {
  const a = getSetting('asaas', {}) || {};
  const mode = a.mode === 'prod' ? 'prod' : 'sandbox';
  const key = a.api_key_enc ? open(a.api_key_enc) : null;
  return { mode, baseUrl: mode === 'prod' ? BASE_PROD : BASE_SANDBOX, key, configured: Boolean(key) };
}

// Chamada à API do Asaas. `key`/`baseUrl` opcionais para testar uma chave específica.
export async function asaasFetch(path, { method = 'GET', body, key, baseUrl } = {}) {
  const cfg = asaasConfig();
  const tk = key || cfg.key;
  const base = baseUrl || cfg.baseUrl;
  if (!tk) { const e = new Error('Asaas não configurado (falta a API key).'); e.status = 400; throw e; }
  const headers = { access_token: tk, Accept: 'application/json', 'User-Agent': 'WappTV' };
  if (body) headers['Content-Type'] = 'application/json';
  let r;
  try {
    r = await fetch(`${base}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(20_000) });
  } catch (e) {
    const err = new Error(e.name === 'TimeoutError' ? 'O Asaas não respondeu a tempo.' : `Falha de conexão com o Asaas: ${e.message}`);
    err.status = 503; throw err;
  }
  const text = await r.text(); let j = null; try { j = JSON.parse(text); } catch {}
  if (!r.ok) {
    const msg = j?.errors?.[0]?.description || j?.message || `O Asaas respondeu com erro (${r.status}).`;
    const err = new Error(msg); err.status = r.status; err.body = j; throw err;
  }
  return j;
}

// Testa se a chave funciona (e devolve o nome da conta). Endpoint estável e sem efeito.
export async function testConnection(key, baseUrl) {
  const me = await asaasFetch('/myAccount', { key, baseUrl });
  const account = me?.name || me?.email || me?.companyName || '';
  return { ok: true, account };
}

// Garante um cliente no Asaas (procura por externalReference; cria se não houver).
// `ext` identifica o cliente (ex.: 'line:12' para o Pix Automático, 'order:ABC' no checkout).
// O Pix do Asaas exige CPF/CNPJ do pagador — por isso ele é pedido.
export async function ensureCustomer({ ext, name, email, cpf, phone }) {
  try {
    const found = await asaasFetch(`/customers?externalReference=${encodeURIComponent(ext)}&limit=1`);
    if (found?.data?.[0]?.id) return found.data[0].id;
  } catch { /* segue para criar */ }
  const body = {
    name: String(name || 'Cliente Wapp TV').slice(0, 100),
    cpfCnpj: String(cpf || '').replace(/\D/g, ''),
    email: email || undefined,
    mobilePhone: phone ? String(phone).replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '') : undefined,
    externalReference: ext,
    notificationDisabled: true, // quem avisa o cliente somos nós (e-mail da Wapp TV)
  };
  const c = await asaasFetch('/customers', { method: 'POST', body });
  return c.id;
}

// Converte os dias do plano no ciclo que o Asaas entende.
export function cycleOf(days) {
  const d = Math.max(1, Number(days) || 30);
  if (d % 365 === 0) return 'YEARLY';
  if (d % 30 === 0 && d / 30 === 1) return 'MONTHLY';
  return null; // 3 e 6 meses: cobrar todo mês o valor cheio seria cobrança errada
}

const reais = (cents) => Math.max(0.5, Math.round(Number(cents) || 0) / 100);
const ymd = (d) => new Date(d).toISOString().slice(0, 10);

// ---------- PIX AUTOMÁTICO (recorrente, com mandato) ----------
// Cria a autorização de Pix Automático. O 1º QR já faz o pagamento inicial E coleta o
// mandato (autorização do banco do cliente para as próximas cobranças automáticas).
// Devolve { authorizationId, status, copiaCola, qrBase64, firstPaymentId }.
export async function createPixAutoAuthorization({ lineId, planName, amountCents, frequencyDays, customer, nextDueDate }) {
  const body = {
    customer,
    value: reais(amountCents),
    description: String(planName || 'Assinatura Wapp TV').slice(0, 100),
    externalReference: `line:${lineId}`,
    cycle: cycleOf(frequencyDays),
    paymentCreationMode: 'SUBSCRIPTION',
    immediateQrCode: true, // já devolve o QR da 1ª cobrança + mandato
    nextDueDate: ymd(nextDueDate || Date.now()),
  };
  const r = await asaasFetch('/pix/automatic/authorizations', { method: 'POST', body });
  const qr = r.qrCode || r.immediateQrCode || r.pixQrCode || {};
  return {
    authorizationId: r.id,
    status: r.status || 'PENDING',
    copiaCola: qr.payload || qr.copiaCola || '',
    qrBase64: qr.encodedImage || qr.qrBase64 || '',
    firstPaymentId: r.firstPaymentId || r.paymentId || (r.payment && r.payment.id) || null,
  };
}

// Consulta a autorização (status do mandato / próxima cobrança).
export async function getAuthorization(id) {
  return asaasFetch(`/pix/automatic/authorizations/${encodeURIComponent(id)}`);
}

// Cancela a autorização de Pix Automático (o cliente desliga o Pix automático).
export async function cancelAuthorization(id) {
  return asaasFetch(`/pix/automatic/authorizations/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

// ---------- PIX AVULSO (quando "Pix" está apontado para o Asaas) ----------
// Cria uma cobrança Pix única e devolve o QR + copia-e-cola. `ext` = referência do
// pedido (ex.: 'order:ABC') para o webhook achar e liberar. `dueDate` = vencimento.
export async function createPix({ ext, planName, amountCents, customer, dueDate }) {
  const pay = await asaasFetch('/payments', {
    method: 'POST',
    body: {
      customer,
      billingType: 'PIX',
      value: reais(amountCents),
      dueDate: ymd(dueDate || Date.now()),
      description: String(planName || 'Renovação Wapp TV').slice(0, 100),
      externalReference: String(ext || ''),
    },
  });
  const qr = await asaasFetch(`/payments/${encodeURIComponent(pay.id)}/pixQrCode`);
  return { paymentId: pay.id, status: pay.status, copiaCola: qr.payload || '', qrBase64: qr.encodedImage || '' };
}

// Consulta uma cobrança (fonte da verdade — não confiamos no corpo do webhook).
export async function getPayment(id) {
  return asaasFetch(`/payments/${encodeURIComponent(id)}`);
}
