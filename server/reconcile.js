// CONFERÊNCIA DOS PAGAMENTOS: se o aviso do banco não chegar (ou o servidor estiver fora do
// ar na hora), pergunta ao banco e libera. Também repete o que falhou no fornecedor.
import { one, all, run } from './db.js';
import { fulfillOrder, orderByRef, FINAL } from './checkout.js';
import { fetchOrderPayment } from './pix.js';
import { findPaymentByRef, getSubscription, mpConfig } from './mercadopago.js';
import { dueJobs, runJob, guardSince } from './extend.js';
import { checkSubscriptions, retryPendingCancels, restoreFullPrices, holdLongPlans, sendPendingAmounts, refreshPauses } from './subscriptions.js';
import { seal } from './crypto-box.js';
import { nowIso, log } from './util.js';

const isSub = (id) => !/^\d+$/.test(String(id)); // assinatura do MP não é só número
/** Pagamento aprovado deste pedido, ou null. */
export async function approvedPayment(order) {
  if ((order.gateway || 'mercadopago') === 'asaas') {
    const p = order.mp_payment_id ? await fetchOrderPayment(order, order.mp_payment_id) : null;
    return p?.status === 'approved' ? p : null;
  }
  if (!mpConfig().configured) return null;
  if (order.mp_payment_id && isSub(order.mp_payment_id)) {
    const s = await getSubscription(order.mp_payment_id);
    return s?.status === 'authorized' ? { id: s.id, status: 'approved', transaction_amount: order.amount_cents / 100, payment_type_id: 'credit_card' } : null;
  }
  if (order.mp_payment_id) {
    const p = await fetchOrderPayment(order, order.mp_payment_id);
    if (p?.status === 'approved' && p.external_reference === order.ref) return p;
  }
  return findPaymentByRef(order.ref);
}

let running = false;
export async function runReconcile() {
  if (running) return;
  running = true;
  try {
    const since = guardSince(); const ago = (h) => new Date(Date.now() - h * 3600_000).toISOString();
    // 1) Pedidos sem confirmação. Recentes: sempre; até 3 dias: a cada hora; até 40 dias: a cada 6 h.
    const rows = all(`SELECT * FROM checkout_orders WHERE status IN ('pending','processing') AND amount_cents>0 AND updated_at<? AND created_at>?
      AND (mp_payment_id IS NOT NULL OR mp_preference_id IS NOT NULL OR created_at>?)
      AND (checked_at IS NULL OR (created_at>? AND checked_at<?) OR (created_at>? AND checked_at<?) OR checked_at<?)
      ORDER BY checked_at IS NOT NULL, checked_at LIMIT 40`,
    new Date(Date.now() - 120_000).toISOString(), ago(40 * 24), ago(24), ago(3), ago(0.05), ago(72), ago(1), ago(6));
    for (const o of rows) {
      run('UPDATE checkout_orders SET checked_at=? WHERE id=?', nowIso(), o.id);
      try {
        const p = await approvedPayment(o);
        if (!p) continue;
        const now = orderByRef(o.ref);
        if (FINAL.includes(now.status) || now.status === 'error') continue;
        if (o.created_at < since) {
          run("UPDATE checkout_orders SET status='error', mp_payment_id=?, mp_status='approved', result=?, updated_at=? WHERE id=?", String(p.id),
            seal(JSON.stringify({ note: 'O banco mostra este pedido como PAGO, mas ele não tinha sido liberado. Confira se você já atendeu este cliente. Se não, toque em Reprocessar.' })), nowIso(), o.id);
          continue;
        }
        log('Conferência: pagamento sem aviso do banco, liberando', o.ref);
        await fulfillOrder(now, p);
      } catch (e) { log('Conferência do pedido falhou:', o.ref, e.message); }
    }
    // 2) Pagos que falharam no fornecedor: tenta de novo no horário marcado.
    for (const o of all("SELECT * FROM checkout_orders WHERE status='error' AND retry_at IS NOT NULL AND retry_at<=? LIMIT 20", nowIso())) {
      try { const p = await approvedPayment(o); if (p) await fulfillOrder(orderByRef(o.ref), p); else run('UPDATE checkout_orders SET retry_at=NULL WHERE id=?', o.id); } catch (e) { log('Nova tentativa falhou:', o.ref, e.message); }
    }
    await checkSubscriptions();
    for (const j of dueJobs()) await runJob(j.key);
    await retryPendingCancels();
    await restoreFullPrices();
    await holdLongPlans();
    await refreshPauses();
    await sendPendingAmounts();
  } catch (e) { log('runReconcile erro:', e.message); }
  finally { running = false; }
}

/** Quantos casos pagos precisam de atenção (aviso na Visão geral). */
export function problemCount() {
  const since = new Date(Date.now() - 60 * 864e5).toISOString();
  return one("SELECT COUNT(*) n FROM checkout_orders WHERE status IN ('error','manual','mismatch') AND created_at>?", since).n
    + one("SELECT COUNT(*) n FROM extend_jobs WHERE status IN ('error','review')").n;
}
