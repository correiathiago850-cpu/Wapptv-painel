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

// Testa se a chave funciona e DESCOBRE se o token é de TESTE ou de PRODUÇÃO.
// A diferença (live_mode) sai ao criar uma preferência descartável (não cobra nada).
export async function testConnection(token) {
  const pm = await mpFetch('/v1/payment_methods', { token });
  let liveMode = null; let account = null;
  try { const me = await mpFetch('/users/me', { token }); account = me.nickname || me.email || String(me.id || ''); } catch { /* opcional */ }
  try {
    const pref = await mpFetch('/checkout/preferences', { method: 'POST', token, body: { items: [{ title: 'teste de conexao', quantity: 1, unit_price: 1, currency_id: 'BRL' }] } });
    if (typeof pref.live_mode === 'boolean') liveMode = pref.live_mode;
  } catch { /* se não der, segue sem o modo */ }
  return { ok: Array.isArray(pm) && pm.length > 0, methods: Array.isArray(pm) ? pm.length : 0, liveMode, account };
}

// Cria uma preferência de Checkout Pro (a tela hospedada do Mercado Pago, com
// PIX, cartão e boleto). Devolve o link (init_point) para redirecionar o cliente.
// `order` traz: ref, planName, amountCents, payer {name,email}. baseUrl = origem do site.
export async function createPreference(order, baseUrl, { restrictTo } = {}) {
  const unit = Math.max(0.5, Math.round(order.amountCents) / 100); // MP usa reais (float)
  const back = (p) => `${baseUrl}/checkout/retorno.html?ref=${encodeURIComponent(order.ref)}&st=${p}`;
  const body = {
    items: [{ id: String(order.planId || 'plano'), title: String(order.planName || 'Assinatura Wapp TV').slice(0, 250), quantity: 1, currency_id: 'BRL', unit_price: unit }],
    external_reference: order.ref,
    payer: { name: (order.payerName || '').slice(0, 100) || undefined, email: order.payerEmail || undefined },
    back_urls: { success: back('ok'), pending: back('pendente'), failure: back('erro') },
    auto_return: 'approved',
    notification_url: `${baseUrl}/api/portal/mp/webhook`,
    statement_descriptor: 'WAPPTV',
    metadata: { ref: order.ref, type: order.type || 'new' },
  };
  // Deixa SÓ o boleto disponível (exclui os outros tipos) quando restrictTo === 'ticket'.
  if (restrictTo === 'ticket') {
    body.payment_methods = { excluded_payment_types: [{ id: 'credit_card' }, { id: 'debit_card' }, { id: 'prepaid_card' }, { id: 'bank_transfer' }, { id: 'account_money' }] };
  }
  const r = await mpFetch('/checkout/preferences', { method: 'POST', body, idempotencyKey: restrictTo ? `${order.ref}:${restrictTo}` : order.ref });
  return { id: r.id, initPoint: r.init_point || r.sandbox_init_point, sandboxInitPoint: r.sandbox_init_point };
}

// Consulta um pagamento pelo ID (fonte da verdade — não confiamos no corpo do webhook).
export async function getPayment(id) {
  return mpFetch(`/v1/payments/${encodeURIComponent(id)}`);
}

// ---------- ASSINATURA / RENOVAÇÃO AUTOMÁTICA (cartão) ----------
// A API de "preapproval" do Mercado Pago cobra o cartão automaticamente a cada período.
// Converte os dias do plano na frequência que o MP entende (meses quando bate certinho).
function recurrence(days) {
  const d = Math.max(1, Number(days) || 30);
  if (d % 365 === 0) return { frequency: (d / 365) * 12, frequency_type: 'months' };
  if (d % 30 === 0) return { frequency: d / 30, frequency_type: 'months' };
  return { frequency: d, frequency_type: 'days' };
}

// Cria a assinatura no MP.
// - Com `cardToken` (do Card Brick): status 'authorized' — o MP valida/salva o cartão
//   na hora e passa a cobrar sozinho. Use `startDate` para a 1ª parcela recorrente.
// - Sem cardToken: status 'pending' + back_url => devolve init_point (tela do MP).
// Os dados do cartão NUNCA passam pelo nosso servidor (só o token de uso único).
export async function createSubscription({ reason, amountCents, frequencyDays, payerEmail, externalRef, backUrl, cardToken, startDate }) {
  const amount = Math.max(0.5, Math.round(amountCents) / 100);
  const auto = { ...recurrence(frequencyDays), transaction_amount: amount, currency_id: 'BRL' };
  if (startDate) auto.start_date = startDate;
  const body = {
    reason: String(reason || 'Assinatura Wapp TV').slice(0, 60),
    external_reference: String(externalRef || ''),
    payer_email: payerEmail || undefined,
    auto_recurring: auto,
    ...(cardToken ? { card_token_id: cardToken, status: 'authorized' } : { back_url: backUrl, status: 'pending' }),
  };
  const r = await mpFetch('/preapproval', { method: 'POST', body, idempotencyKey: `sub:${externalRef}:${cardToken || ''}` });
  return { id: r.id, status: r.status, initPoint: r.init_point, nextPaymentDate: r.next_payment_date, raw: r };
}

// Consulta uma assinatura (fonte da verdade para status e próximo pagamento).
export async function getSubscription(id) {
  return mpFetch(`/preapproval/${encodeURIComponent(id)}`);
}

// Cancela a assinatura (o cliente "remove o cartão" / desliga a renovação automática).
export async function cancelSubscription(id) {
  return mpFetch(`/preapproval/${encodeURIComponent(id)}`, { method: 'PUT', body: { status: 'cancelled' } });
}

// PAUSA a assinatura do cartão (quando o cliente paga o ciclo por Pix, para o MP não
// cobrar de novo no cartão). Retomar depois com resumeSubscription.
export async function pauseSubscription(id) {
  return mpFetch(`/preapproval/${encodeURIComponent(id)}`, { method: 'PUT', body: { status: 'paused' } });
}

// RETOMA a assinatura do cartão antes do próximo vencimento (volta a cobrar no cartão).
// Obs.: ao retomar, o MP recalcula a data da próxima cobrança.
export async function resumeSubscription(id) {
  return mpFetch(`/preapproval/${encodeURIComponent(id)}`, { method: 'PUT', body: { status: 'authorized' } });
}

/** Troca o cartão das PRÓXIMAS cobranças (não cobra nada agora). */
export async function setSubscriptionCard(id, cardToken) {
  return mpFetch(`/preapproval/${encodeURIComponent(id)}`, { method: 'PUT', body: { card_token_id: String(cardToken) } });
}

/** Muda o valor das PRÓXIMAS cobranças (a já gerada não muda; assinatura pausada o MP recusa). */
export async function setSubscriptionAmount(id, cents) {
  return mpFetch(`/preapproval/${encodeURIComponent(id)}`, { method: 'PUT', body: { auto_recurring: { transaction_amount: Math.round(cents) / 100, currency_id: 'BRL' } } });
}

// Consulta uma cobrança recorrente (authorized_payment) — diz se a tentativa foi
// aprovada/recusada e a qual assinatura (preapproval_id) pertence.
export async function getAuthorizedPayment(id) {
  return mpFetch(`/authorized_payments/${encodeURIComponent(id)}`);
}

/** Cobranças de uma assinatura, da mais nova para a mais antiga. */
export async function searchAuthorizedPayments(preapprovalId) {
  const r = await mpFetch(`/authorized_payments/search?preapproval_id=${encodeURIComponent(preapprovalId)}&limit=15`);
  return (r?.results || []).sort((a, b) => String(b.debit_date || b.date_created || '').localeCompare(String(a.debit_date || a.date_created || '')));
}
/** Pagamento APROVADO de um pedido, procurado pelo código do pedido (sem precisar do id). */
export async function findPaymentByRef(ref) {
  const r = await mpFetch(`/v1/payments/search?external_reference=${encodeURIComponent(ref)}&sort=date_created&criteria=desc&limit=10`);
  return (r?.results || []).find((p) => p.status === 'approved' && p.external_reference === ref) || null;
}

// Cartão transparente: cria o pagamento a partir do token gerado no navegador pelo
// Card Brick (os dados do cartão NUNCA passam pelo nosso servidor — só o token).
// `amountCents` é o valor AUTORITATIVO do pedido (não confiamos no valor do navegador).
export async function createCardPayment({ amountCents, description, ref, baseUrl }, card) {
  const body = {
    transaction_amount: Math.max(0.5, Math.round(amountCents) / 100),
    token: card.token,
    description: String(description || 'Assinatura Wapp TV').slice(0, 250),
    installments: Math.max(1, Number(card.installments) || 1),
    payment_method_id: card.payment_method_id,
    external_reference: ref,
    ...(baseUrl ? { notification_url: `${baseUrl}/api/portal/mp/webhook` } : {}),
    ...(card.issuer_id ? { issuer_id: card.issuer_id } : {}),
    payer: {
      email: card.payer?.email || 'cliente@wapptv.app',
      ...(card.payer?.identification?.number ? { identification: { type: card.payer.identification.type || 'CPF', number: String(card.payer.identification.number).replace(/\D/g, '') } } : {}),
    },
  };
  // A chave inclui o token do cartão: nova tentativa (cartão desbloqueado ou outro) é cobrança nova.
  const r = await mpFetch('/v1/payments', { method: 'POST', body, idempotencyKey: `${ref}:${card.token}` });
  return { id: r.id, status: r.status, statusDetail: r.status_detail, raw: r };
}

// PIX transparente: cria o pagamento e devolve o QR Code (imagem) e o copia-e-cola
// para mostrar NA PRÓPRIA tela do checkout (sem redirecionar para o Mercado Pago).
export async function createPixPayment(order, payer, baseUrl) {
  const name = String(payer.name || 'Cliente').trim();
  const body = {
    transaction_amount: Math.max(0.5, Math.round(order.amountCents) / 100),
    description: String(order.planName || 'Assinatura Wapp TV').slice(0, 250),
    payment_method_id: 'pix',
    external_reference: order.ref,
    notification_url: `${baseUrl}/api/portal/mp/webhook`,
    ...(order.dateOfExpiration ? { date_of_expiration: order.dateOfExpiration } : {}),
    payer: {
      email: payer.email || 'cliente@wapptv.app',
      first_name: name.split(' ')[0] || 'Cliente',
      last_name: name.split(' ').slice(1).join(' ') || 'Wapp TV',
      ...(payer.cpf ? { identification: { type: 'CPF', number: String(payer.cpf).replace(/\D/g, '') } } : {}),
    },
  };
  const r = await mpFetch('/v1/payments', { method: 'POST', body, idempotencyKey: order.ref });
  const tx = r.point_of_interaction?.transaction_data || {};
  return { paymentId: r.id, status: r.status, qrBase64: tx.qr_code_base64 || '', qrCode: tx.qr_code || '', ticketUrl: tx.ticket_url || '' };
}
