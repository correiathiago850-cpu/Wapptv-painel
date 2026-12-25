// Assinatura no cartão (renovação automática) via Mercado Pago.
// Regra do negócio: pagou no cartão no checkout => vira assinatura; o cartão fica
// salvo NO MERCADO PAGO (nunca aqui) e o MP cobra sozinho a cada período.
// O acesso é liberado NA HORA (quando a assinatura é autorizada); as cobranças
// seguintes renovam a linha automaticamente pelo webhook.
import { one, run } from './db.js';
import { createSubscription, getSubscription, cancelSubscription, getAuthorizedPayment } from './mercadopago.js';
import { fulfillOrder, orderByRef } from './checkout.js';
import { api } from './supplier.js';
import { cachedLines } from './lines.js';
import { sendActionEmail, sendCardFallbackPix } from './email.js';
import { log, nowIso } from './util.js';

function durationBody(days) {
  const d = Math.max(1, Number(days) || 0);
  if (d === 15) return { days: 15 };
  return { months: Math.max(1, Math.round(d / 30)) };
}

export const subByLine = (lineId) => one("SELECT * FROM subscriptions WHERE line_id=? AND status!='cancelled' ORDER BY id DESC LIMIT 1", lineId);
export const subByPreapproval = (pid) => one('SELECT * FROM subscriptions WHERE preapproval_id=?', String(pid));

// Cartão mascarado a partir da resposta do MP (quando vem).
function maskedCard(raw) {
  const last4 = raw?.card?.last_four_digits || raw?.summarized?.last_four_digits || '';
  return last4 ? `•••• ${last4}` : '';
}

// Cria/ativa a assinatura no cartão para um pedido do checkout (token do Card Brick).
// Devolve { status, approved } — approved=true quando o acesso pode ser liberado.
export async function activateCardSubscription({ order, plan, cardToken, payerEmail }) {
  const sub = await createSubscription({
    reason: `Wapp TV — ${plan.name}`.slice(0, 60),
    amountCents: order.amount_cents,
    frequencyDays: plan.days,
    payerEmail: payerEmail || order.payer_email,
    externalRef: order.ref,
    cardToken,
  });
  const authorized = sub.status === 'authorized';
  if (!authorized) return { status: sub.status, approved: false, preapprovalId: sub.id };

  // Autorizada: libera o acesso AGORA (período 1) reusando a liberação do checkout.
  await fulfillOrder(orderByRef(order.ref), { id: sub.id, status: 'approved', transaction_amount: order.amount_cents / 100 });
  const fulfilled = orderByRef(order.ref);
  const lineId = fulfilled.line_id || null;
  run(`INSERT INTO subscriptions(line_id, plan_id, preapproval_id, status, method, amount_cents, frequency_days,
        payer_email, card_masked, periods_granted, next_charge_at, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(preapproval_id) DO UPDATE SET line_id=excluded.line_id, status=excluded.status, updated_at=excluded.updated_at`,
    lineId, plan.id, String(sub.id), 'authorized', 'card', order.amount_cents, plan.days,
    payerEmail || order.payer_email || null, maskedCard(sub.raw), 1, nextChargeFromLine(lineId), nowIso(), nowIso());
  log('Assinatura de cartão ativada', order.ref, 'preapproval=', sub.id, 'linha=', lineId);
  return { status: 'authorized', approved: true, preapprovalId: sub.id };
}

function nextChargeFromLine(lineId) {
  const l = cachedLines().find((x) => x.id === Number(lineId));
  return l?.expDate ? String(l.expDate) : null;
}

// Cancela a assinatura do cliente (ele "remove o cartão" no portal).
export async function cancelCardSubscription(lineId) {
  const sub = subByLine(lineId);
  if (!sub) return { ok: true, nothing: true };
  try { await cancelSubscription(sub.preapproval_id); } catch (e) { log('Falha ao cancelar assinatura no MP:', e.message); }
  run("UPDATE subscriptions SET status='cancelled', updated_at=? WHERE id=?", nowIso(), sub.id);
  return { ok: true };
}

// Estende a linha no fornecedor (renovação por cobrança do cartão).
async function extendLine(lineId, days) {
  await api('PATCH', `/lines/v2/extend/${lineId}`, { body: durationBody(days) });
}

// Processa um webhook de assinatura. topic: 'subscription_preapproval' (status da
// assinatura) ou 'subscription_authorized_payment' (uma cobrança recorrente).
export async function handleSubscriptionWebhook(topic, id) {
  if (topic === 'subscription_preapproval') {
    const pre = await getSubscription(id);
    const sub = subByPreapproval(id);
    if (sub && pre?.status) run('UPDATE subscriptions SET status=?, updated_at=? WHERE id=?', String(pre.status), nowIso(), sub.id);
    return;
  }
  if (topic !== 'subscription_authorized_payment') return;

  const ap = await getAuthorizedPayment(id);
  const pid = ap?.preapproval_id;
  const sub = pid ? subByPreapproval(pid) : null;
  if (!sub) return;
  const status = ap?.status || ap?.payment?.status;

  if (status === 'approved' || status === 'accredited') {
    const seen = (sub.charges_seen || 0) + 1;
    // A 1ª cobrança corresponde ao período já liberado no checkout: não estende.
    if (seen <= (sub.periods_granted || 0)) {
      run('UPDATE subscriptions SET charges_seen=?, last_charge_at=?, fail_count=0, updated_at=? WHERE id=?', seen, nowIso(), nowIso(), sub.id);
      return;
    }
    // Cobrança de uma NOVA renovação: estende a linha e confirma por e-mail.
    try { await extendLine(sub.line_id, sub.frequency_days); } catch (e) { log('Extensão por assinatura falhou:', e.message); }
    run('UPDATE subscriptions SET charges_seen=?, periods_granted=?, last_charge_at=?, fail_count=0, fallback_sent_at=NULL, updated_at=? WHERE id=?',
      seen, seen, nowIso(), nowIso(), sub.id);
    const line = cachedLines().find((x) => x.id === Number(sub.line_id));
    const plan = one('SELECT name, days FROM sale_plans WHERE id=?', sub.plan_id);
    if (line) sendActionEmail('renewed', line, { email: sub.payer_email, planDays: plan?.days, planName: plan?.name, expDate: new Date(Math.max(Date.now(), Date.parse(line.expDate) || 0) + sub.frequency_days * 86_400_000).toISOString() }).catch(() => {});
    log('Renovação automática (cartão) OK', 'linha=', sub.line_id, 'preapproval=', pid);
    return;
  }

  if (status === 'rejected' || status === 'cancelled') {
    const fails = (sub.fail_count || 0) + 1;
    run('UPDATE subscriptions SET fail_count=?, updated_at=? WHERE id=?', fails, nowIso(), sub.id);
    log('Cobrança de assinatura recusada', 'linha=', sub.line_id, 'tentativa=', fails);
    // Depois de 3 tentativas falhas, manda o Pix (uma vez por ciclo). O Mercado Pago
    // segue tentando o cartão em paralelo, no calendário dele.
    if (fails >= 3 && !sub.fallback_sent_at) {
      const line = cachedLines().find((x) => x.id === Number(sub.line_id));
      if (line) {
        run('UPDATE subscriptions SET fallback_sent_at=? WHERE id=?', nowIso(), sub.id);
        sendCardFallbackPix(line, { email: sub.payer_email }).catch((e) => log('fallback Pix falhou:', e.message));
      }
    }
  }
}
