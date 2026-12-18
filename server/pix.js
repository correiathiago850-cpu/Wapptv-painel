// Roteador de Pix: decide, NA HORA, qual "motor" (gateway) gera o Pix — Mercado Pago
// ou Asaas — conforme o seletor do painel (payment_gateway_pix). Vale para TODO lugar
// que gera Pix: checkout, portal, e-mail de renovação e a página /renovar. Troque o
// seletor e o próximo Pix (e o próximo e-mail) já sai pelo banco escolhido.
import { getSetting } from './db.js';
import { mpConfig, createPixPayment, getPayment as mpGetPayment } from './mercadopago.js';
import { asaasConfig, ensureCustomer, createPix as asaasCreatePix, getPayment as asaasGetPayment } from './asaas.js';

// Qual gateway está selecionado para o Pix AGORA (com validação de configuração).
export function pixGateway() {
  const g = getSetting('payment_gateway_pix', 'mercadopago');
  if (g === 'asaas' && asaasConfig().configured) return 'asaas';
  return 'mercadopago'; // padrão e reserva: se o Asaas não estiver pronto, usa o MP
}

// O gateway escolhido está pronto para gerar Pix? (para avisar o cliente com clareza)
export function pixReady() {
  return pixGateway() === 'asaas' ? asaasConfig().configured : mpConfig().configured;
}

const isoEndOfDay = (ymd) => (/^\d{4}-\d{2}-\d{2}/.test(String(ymd)) ? `${String(ymd).slice(0, 10)}T23:59:59.000-03:00` : undefined);

// Gera um Pix para um pedido do checkout (novo ou renovação), seguindo o seletor.
// `order`: linha de checkout_orders. `payer`: {name,email,cpf,whatsapp}. `dueYmd`: 'YYYY-MM-DD'
// (vencimento) — opcional. Devolve um formato ÚNICO, igual para os dois bancos:
//   { gateway, paymentId, status, copiaCola, qrBase64, ticketUrl }
export async function createPixForOrder(order, payer = {}, baseUrl = '', { dueYmd } = {}) {
  const gw = pixGateway();
  const planName = order.plan_name || payer.planName || 'Assinatura Wapp TV';
  if (gw === 'asaas') {
    const cpf = String(payer.cpf || '').replace(/\D/g, '');
    if (cpf.length !== 11) { const e = new Error('Para pagar com Pix é preciso informar um CPF válido.'); e.status = 400; e.needCpf = true; throw e; }
    const customer = await ensureCustomer({ ext: `order:${order.ref}`, name: payer.name, email: payer.email, cpf, phone: payer.whatsapp });
    const r = await asaasCreatePix({ ext: `order:${order.ref}`, planName, amountCents: order.amount_cents, customer, dueDate: dueYmd || Date.now() });
    return { gateway: 'asaas', paymentId: r.paymentId, status: r.status, copiaCola: r.copiaCola, qrBase64: r.qrBase64, ticketUrl: '' };
  }
  const r = await createPixPayment(
    { ref: order.ref, planName, amountCents: order.amount_cents, ...(dueYmd ? { dateOfExpiration: isoEndOfDay(dueYmd) } : {}) },
    { name: payer.name, email: payer.email, cpf: payer.cpf }, baseUrl,
  );
  return { gateway: 'mercadopago', paymentId: r.paymentId, status: r.status, copiaCola: r.qrCode, qrBase64: r.qrBase64, ticketUrl: r.ticketUrl };
}

// Mapeia o status do Asaas para o formato que o fulfillOrder entende (igual ao do MP).
function normalizeAsaas(pay) {
  const ok = /^(RECEIVED|CONFIRMED|RECEIVED_IN_CASH)$/.test(String(pay?.status || ''));
  return { id: pay?.id, status: ok ? 'approved' : String(pay?.status || 'pending').toLowerCase(), transaction_amount: Number(pay?.value) || 0, external_reference: pay?.externalReference, payment_type_id: 'pix' };
}

// Busca o pagamento do pedido no gateway certo e devolve no formato do MP (fonte da
// verdade para confirmar). Usa order.gateway (gravado quando o Pix foi criado).
export async function fetchOrderPayment(order, pid) {
  if ((order.gateway || 'mercadopago') === 'asaas') {
    const pay = await asaasGetPayment(pid);
    return normalizeAsaas(pay);
  }
  return mpGetPayment(pid);
}
