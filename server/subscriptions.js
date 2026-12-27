// Assinatura no cartão (renovação automática) via Mercado Pago.
// Regra do negócio: pagou no cartão no checkout => vira assinatura; o cartão fica
// salvo NO MERCADO PAGO (nunca aqui) e o MP cobra sozinho a cada período.
// O acesso é liberado NA HORA (quando a assinatura é autorizada); as cobranças
// seguintes renovam a linha pelo webhook e, se ele falhar, pela conferência periódica.
import { one, run, all, audit } from './db.js';
import { createSubscription, getSubscription, cancelSubscription, getAuthorizedPayment, searchAuthorizedPayments, setSubscriptionAmount } from './mercadopago.js';
import { fulfillOrder, orderByRef } from './checkout.js';
import { addJob, runJob, guardSince } from './extend.js';
import { cachedLine } from './lines.js';
import { sendActionEmail, sendCardFallbackPix } from './email.js';
import { log, nowIso, DAY } from './util.js';

export const subByLine = (lineId) => one("SELECT * FROM subscriptions WHERE line_id=? AND status NOT IN ('cancelled','cancel_pending') ORDER BY id DESC LIMIT 1", lineId);
export const subByPreapproval = (pid) => one('SELECT * FROM subscriptions WHERE preapproval_id=?', String(pid));

// Cartão mascarado a partir da resposta do MP (quando vem).
function maskedCard(raw) {
  const last4 = raw?.card?.last_four_digits || raw?.summarized?.last_four_digits || '';
  return last4 ? `•••• ${last4}` : '';
}

// Assinatura AUTORIZADA no MP: registra PRIMEIRO (nunca fica cobrança sem registro aqui) e
// libera o acesso. Chamado pela tela do cartão e pelo aviso do MP; repetir não duplica.
async function adoptSubscription({ order, plan, pre, payerEmail }) {
  run(`INSERT OR IGNORE INTO subscriptions(line_id, plan_id, preapproval_id, status, method, amount_cents, frequency_days,
        payer_email, card_masked, periods_granted, full_cents, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  order.type === 'new' ? 0 : order.line_id || 0, order.plan_id, String(pre.id), 'authorized', 'card', order.amount_cents, plan?.days || order.days || 30,
  payerEmail || order.payer_email || null, maskedCard(pre.raw || pre), 1, order.next_cents > order.amount_cents ? order.next_cents : null, nowIso(), nowIso());
  // Trocou o plano ou o cartão: a assinatura nova já está de pé, então a antiga é desligada
  // (nunca ficam duas cobrando). Falhou? Fica em cancel_pending e o sistema repete.
  if (order.type === 'renew' && order.line_id) {
    for (const old of all("SELECT * FROM subscriptions WHERE line_id=? AND method='card' AND gateway='mercadopago' AND status IN ('authorized','paused','pending') AND preapproval_id!=?", order.line_id, String(pre.id))) await stopCardSubscription(old);
  }
  await fulfillOrder(orderByRef(order.ref), { id: pre.id, status: 'approved', transaction_amount: order.amount_cents / 100, payment_type_id: 'credit_card' });
  const lineId = orderByRef(order.ref)?.line_id || 0;
  if (lineId) run('UPDATE subscriptions SET line_id=?, next_charge_at=?, updated_at=? WHERE preapproval_id=? AND line_id=0', lineId, cachedLine(lineId)?.expDate || null, nowIso(), String(pre.id));
  return lineId;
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
  if (sub.status !== 'authorized') return { status: sub.status, approved: false, preapprovalId: sub.id };
  const lineId = await adoptSubscription({ order, plan, pre: sub, payerEmail });
  log('Assinatura de cartão ativada', order.ref, 'preapproval=', sub.id, 'linha=', lineId);
  return { status: 'authorized', approved: true, preapprovalId: sub.id };
}

/** Desliga no MP e só dá como desligada quando ele confirma. Falhou? Fica pendente e tenta de novo. */
export async function stopCardSubscription(sub) {
  let ok = false;
  try { await cancelSubscription(sub.preapproval_id); ok = true; } catch (e) {
    try { ok = (await getSubscription(sub.preapproval_id))?.status === 'cancelled'; } catch { /* tenta depois */ }
    if (!ok) log('Falha ao cancelar assinatura no MP (vai tentar de novo):', e.message);
  }
  run('UPDATE subscriptions SET status=?, updated_at=? WHERE id=?', ok ? 'cancelled' : 'cancel_pending', nowIso(), sub.id);
  return ok;
}
export async function retryPendingCancels() {
  for (const s of all("SELECT * FROM subscriptions WHERE status='cancel_pending' AND gateway='mercadopago' LIMIT 20")) await stopCardSubscription(s);
}
// Cancela a assinatura do cliente (ele "remove o cartão" no portal).
export async function cancelCardSubscription(lineId) {
  const sub = subByLine(lineId);
  if (!sub) return { ok: true, nothing: true };
  await stopCardSubscription(sub);
  return { ok: true };
}

// Renovação de cartão/Pix Automático que entrou de verdade: registra e avisa o cliente.
export function onJobDone(job, newExp) {
  if (job.source === 'bonus') return;
  const line = cachedLine(job.line_id);
  const plan = job.plan_id ? one('SELECT name, days FROM sale_plans WHERE id=?', job.plan_id) : null;
  run(`INSERT INTO payments(line_id, username, amount_cents, method, paid_at, period_days, reference, notes, status, created_by, created_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`, job.line_id, line?.username || '', job.amount_cents || 0, job.source === 'pixauto' ? 'pix' : 'cartao', job.created_at, job.days,
  `${job.source === 'pixauto' ? 'Asaas' : 'MP'} ${job.payment_ref}`, 'Renovação automática', 'valid', 'checkout', nowIso());
  if (job.sub_id) run('UPDATE subscriptions SET periods_granted=periods_granted+1, next_charge_at=?, updated_at=? WHERE id=?', newExp, nowIso(), job.sub_id);
  if (line) sendActionEmail('renewed', line, { email: job.email, planDays: job.days, planName: plan?.name, expDate: newExp }).catch(() => {});
  log('Renovação automática OK', job.key, 'linha=', job.line_id);
}

// Uma cobrança recorrente do MP. O pagamento está em `payment.status`; o `status` da
// cobrança é outra coisa (scheduled | processed | recycling | cancelled).
export async function processCharge(ap) {
  const sub = ap?.preapproval_id ? subByPreapproval(ap.preapproval_id) : null;
  if (!sub || !ap.id) return;
  const pay = String(ap.payment?.status || '');
  const at = Date.parse(ap.debit_date || ap.date_created || '') || Date.now();
  // A cobrança do período já liberado no checkout cai logo depois da assinatura.
  const first = at < Date.parse(sub.created_at) + sub.frequency_days * DAY * 0.5;

  if (pay === 'approved' || pay === 'accredited' || (!pay && ['approved', 'accredited'].includes(ap.status))) {
    const old = at < Date.parse(guardSince());
    const added = addJob({
      key: `mp:${ap.id}`, lineId: sub.line_id, days: sub.frequency_days, source: 'card', subId: sub.id, planId: sub.plan_id,
      amountCents: Math.round((Number(ap.transaction_amount) || 0) * 100) || sub.amount_cents, email: sub.payer_email, paymentRef: ap.payment?.id || ap.id,
      status: first ? 'counted' : old ? 'review' : 'queued',
      note: !first && old ? 'Cobrança no cartão aprovada antes desta atualização. Confira na ficha se este mês foi renovado.' : '',
    });
    if (!added) return; // aviso repetido
    run('UPDATE subscriptions SET charges_seen=charges_seen+1, last_charge_at=?, fail_count=0, fallback_sent_at=NULL, updated_at=? WHERE id=?', nowIso(), nowIso(), sub.id);
    if (!first && !old) await runJob(`mp:${ap.id}`);
    return;
  }

  if (pay === 'rejected' || pay === 'cancelled' || (!pay && ap.status === 'rejected')) {
    if (!addJob({ key: `mp:${ap.id}:x:${ap.payment?.id || ap.retry_attempt || 0}`, lineId: sub.line_id, source: 'refused', status: 'refused', subId: sub.id })) return;
    const over = ['processed', 'cancelled'].includes(ap.status); // o MP desistiu de tentar
    const fails = Math.max((sub.fail_count || 0) + 1, over ? 3 : 0);
    run('UPDATE subscriptions SET fail_count=?, updated_at=? WHERE id=?', fails, nowIso(), sub.id);
    log('Cobrança de assinatura recusada', 'linha=', sub.line_id, 'tentativa=', fails);
    if (first && over) {
      addJob({ key: `mp:${ap.id}:unpaid`, lineId: sub.line_id, source: 'unpaid', status: 'review', subId: sub.id, note: 'O cartão foi aceito na assinatura, mas a 1ª cobrança foi recusada: o cliente está com acesso sem ter pago.' });
      audit({ actorType: 'system', actorName: 'Sistema', action: 'sub.first_refused', line: { id: sub.line_id }, ok: false, detail: `Assinatura ${sub.preapproval_id}` });
    }
    // Depois de 3 tentativas (ou quando o MP desiste), manda o Pix, uma vez por ciclo.
    if (fails >= 3 && !sub.fallback_sent_at) {
      const line = cachedLine(sub.line_id);
      if (line) {
        run('UPDATE subscriptions SET fallback_sent_at=? WHERE id=?', nowIso(), sub.id);
        sendCardFallbackPix(line, { email: sub.payer_email }).catch((e) => log('fallback Pix falhou:', e.message));
      }
    }
  }
}

// Processa um webhook de assinatura. topic: 'subscription_preapproval' (status da
// assinatura) ou 'subscription_authorized_payment' (uma cobrança recorrente).
export async function handleSubscriptionWebhook(topic, id) {
  if (topic === 'subscription_preapproval') {
    const pre = await getSubscription(id);
    const sub = subByPreapproval(id);
    if (sub) { if (pre?.status && sub.status !== 'cancel_pending') run('UPDATE subscriptions SET status=?, updated_at=? WHERE id=?', String(pre.status), nowIso(), sub.id); return; }
    // Assinatura autorizada que não ficou registrada (a tela caiu no meio): adota aqui.
    const order = pre?.external_reference ? orderByRef(pre.external_reference) : null;
    if (!order || pre.status !== 'authorized') return;
    if (['pending', 'error'].includes(order.status)) await adoptSubscription({ order, plan: one('SELECT * FROM sale_plans WHERE id=?', order.plan_id), pre });
    else if (order.mp_payment_id && order.mp_payment_id !== String(pre.id)) {
      if (addJob({ key: `mp:dup:${pre.id}`, lineId: order.line_id, source: 'dup', status: 'review', note: `O cliente tem duas assinaturas no cartão para o mesmo pedido. Cancele uma no Mercado Pago (${pre.id}).` })) log('Assinatura duplicada', order.ref, pre.id);
    }
    return;
  }
  if (topic === 'subscription_authorized_payment') await processCharge(await getAuthorizedPayment(id));
}

/** Assinou com desconto (cupom ou indicação): depois da 1ª cobrança, a assinatura volta ao preço normal. */
export async function restoreFullPrices() {
  for (const s of all("SELECT * FROM subscriptions WHERE full_cents IS NOT NULL AND status='authorized' AND gateway='mercadopago' LIMIT 25")) {
    const first = one("SELECT 1 AS x FROM extend_jobs WHERE sub_id=? AND status='counted'", s.id);
    if (!first && Date.parse(s.created_at) > Date.now() - s.frequency_days * DAY * 0.5) continue; // a 1ª ainda não caiu
    try {
      await setSubscriptionAmount(s.preapproval_id, s.full_cents);
      const now = Math.round((Number((await getSubscription(s.preapproval_id))?.auto_recurring?.transaction_amount) || 0) * 100);
      if (now !== s.full_cents) throw new Error(`o MP ainda mostra ${now} centavos`);
      run('UPDATE subscriptions SET amount_cents=full_cents, full_cents=NULL, updated_at=? WHERE id=?', nowIso(), s.id);
      log('Assinatura voltou ao preço normal', s.preapproval_id, s.full_cents);
    } catch (e) { log('Preço da assinatura não atualizado (vai repetir):', s.preapproval_id, e.message); }
  }
}

/** Confere as cobranças direto no MP (o aviso automático pode não chegar). */
export async function checkSubscriptions() {
  const due = all(`SELECT * FROM subscriptions WHERE method='card' AND gateway='mercadopago' AND status!='cancelled' AND (checked_at IS NULL OR checked_at<?) ORDER BY checked_at LIMIT 25`, new Date(Date.now() - 6 * 3600_000).toISOString());
  for (const s of due) {
    run('UPDATE subscriptions SET checked_at=? WHERE id=?', nowIso(), s.id);
    try { for (const ap of (await searchAuthorizedPayments(s.preapproval_id)).reverse()) await processCharge({ preapproval_id: s.preapproval_id, ...ap }); } catch (e) { log('Conferência da assinatura falhou:', s.preapproval_id, e.message); }
  }
}
