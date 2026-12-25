// Pix Automático (recorrente) via Asaas + coordenação com a assinatura de cartão (MP).
// Regras do negócio:
// - O cliente pode ATIVAR o Pix Automático no portal (vira a forma recorrente dele).
//   Ao ativar, se ele tinha cartão salvo no MP, o cartão é desligado (ele escolheu Pix).
// - Quando um cliente COM cartão paga um ciclo por Pix avulso (portal/e-mail), o cartão
//   no MP é PAUSADO para aquele ciclo e RETOMADO antes do próximo vencimento, para o MP
//   não cobrar duas vezes. (Os gateways não se falam: nosso sistema é o cérebro.)
import { one, run, all } from './db.js';
import { ensureCustomer, createPixAutoAuthorization, cancelAuthorization } from './asaas.js';
import { cancelSubscription, pauseSubscription, resumeSubscription } from './mercadopago.js';
import { api } from './supplier.js';
import { cachedLines } from './lines.js';
import { sendActionEmail } from './email.js';
import { log, nowIso, DAY } from './util.js';

function durationBody(days) {
  const d = Math.max(1, Number(days) || 0);
  if (d === 15) return { days: 15 };
  return { months: Math.max(1, Math.round(d / 30)) };
}
const lineById = (id) => cachedLines().find((x) => x.id === Number(id)) || null;
async function extendLine(lineId, days) { await api('PATCH', `/lines/v2/extend/${lineId}`, { body: durationBody(days) }); }

export const pixAutoByLine = (lineId) =>
  one("SELECT * FROM subscriptions WHERE line_id=? AND gateway='asaas' AND method='pix_auto' AND status!='cancelled' ORDER BY id DESC LIMIT 1", lineId);
const cardSubByLine = (lineId) =>
  one("SELECT * FROM subscriptions WHERE line_id=? AND gateway='mercadopago' AND method='card' AND status!='cancelled' ORDER BY id DESC LIMIT 1", lineId);
const subByExternalPayment = (pid) => one('SELECT * FROM subscriptions WHERE last_payment_ref=?', String(pid));

// ---------- ATIVAÇÃO do Pix Automático ----------
// Pede CPF (exigência do Pix Automático). Devolve o 1º QR (pagamento + mandato).
export async function activatePixAuto({ line, cpf, name, email, phone }) {
  const plan = one('SELECT * FROM sale_plans WHERE id=(SELECT plan_id FROM profiles WHERE line_id=?)', line.id);
  if (!plan || !plan.price_cents) { const e = new Error('Não encontrei o plano atual deste cliente para gerar o Pix Automático.'); e.status = 400; throw e; }
  const customer = await ensureCustomer({ ext: `line:${line.id}`, name, email, cpf, phone });
  const auth = await createPixAutoAuthorization({
    lineId: line.id, planName: plan.name, amountCents: plan.price_cents, frequencyDays: plan.days,
    customer, nextDueDate: line.expDate || Date.now(),
  });
  // Ao escolher Pix Automático, desliga o cartão no MP (evita cobrança dupla).
  const card = cardSubByLine(line.id);
  if (card) { try { await cancelSubscription(card.preapproval_id); } catch (e) { log('Falha ao desligar cartão ao ativar Pix auto:', e.message); }
    run("UPDATE subscriptions SET status='cancelled', updated_at=? WHERE id=?", nowIso(), card.id); }

  run(`INSERT INTO subscriptions(line_id, plan_id, preapproval_id, status, method, gateway, amount_cents, frequency_days,
        payer_email, periods_granted, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(preapproval_id) DO UPDATE SET status=excluded.status, updated_at=excluded.updated_at`,
    line.id, plan.id, String(auth.authorizationId), String(auth.status).toLowerCase() === 'active' ? 'authorized' : 'pending',
    'pix_auto', 'asaas', plan.price_cents, plan.days, email || null, 0, nowIso(), nowIso());
  log('Pix Automático ativado (aguardando 1º pagamento)', 'linha=', line.id, 'auth=', auth.authorizationId);
  return { copiaCola: auth.copiaCola, qrBase64: auth.qrBase64, amountCents: plan.price_cents, planName: plan.name };
}

// Desliga o Pix Automático (cliente cancela no portal).
export async function cancelPixAuto(lineId) {
  const sub = pixAutoByLine(lineId);
  if (!sub) return { ok: true, nothing: true };
  try { await cancelAuthorization(sub.preapproval_id); } catch (e) { log('Falha ao cancelar Pix auto no Asaas:', e.message); }
  run("UPDATE subscriptions SET status='cancelled', updated_at=? WHERE id=?", nowIso(), sub.id);
  return { ok: true };
}

// ---------- COORDENAÇÃO: cliente com cartão pagou por Pix ----------
// Chamado quando uma renovação por Pix é confirmada (portal/e-mail). Se o cliente tem
// assinatura de cartão ATIVA no MP, pausa para este ciclo e agenda a retomada.
export function pauseCardForPixCycle(lineId, newExp, planId) {
  try {
    const card = cardSubByLine(lineId);
    if (!card || card.status !== 'authorized') return;
    const line = lineById(lineId);
    // Mudou de plano (ex.: mensal no cartão -> 3 meses): a assinatura antiga é desligada.
    if (planId && card.plan_id && Number(planId) !== Number(card.plan_id)) {
      cancelSubscription(card.preapproval_id)
        .then(() => { run("UPDATE subscriptions SET status='cancelled', updated_at=? WHERE id=?", nowIso(), card.id); log('Assinatura antiga desligada (mudou de plano)', 'linha=', lineId); })
        .catch((e) => log('Falha ao desligar a assinatura antiga:', e.message));
      return;
    }
    // Usa o vencimento NOVO: a lista de clientes ainda pode estar com o antigo, e aí o
    // cartão voltaria a cobrar no mesmo dia.
    const exp = Date.parse(newExp || line?.expDate || '') || 0;
    const reactivateAt = exp ? new Date(exp - 2 * DAY).toISOString() : null; // retoma ~2 dias antes do próximo vencimento
    pauseSubscription(card.preapproval_id)
      .then(() => { run("UPDATE subscriptions SET status='paused', paused_reason='pix_paid', reactivate_at=?, fail_count=0, fallback_sent_at=NULL, updated_at=? WHERE id=?", reactivateAt, nowIso(), card.id);
        log('Cartão pausado (ciclo pago no Pix)', 'linha=', lineId, 'retomar=', reactivateAt); })
      .catch((e) => log('Falha ao pausar cartão após Pix:', e.message));
  } catch (e) { log('pauseCardForPixCycle erro:', e.message); }
}

// Scheduler: retoma os cartões pausados cuja data de retomada já chegou (antes do
// próximo vencimento), para o MP voltar a cobrar no cartão no ciclo seguinte.
export async function runSubReactivations() {
  const due = all("SELECT * FROM subscriptions WHERE status='paused' AND paused_reason='pix_paid' AND reactivate_at IS NOT NULL AND reactivate_at<=?", nowIso());
  for (const sub of due) {
    try {
      await resumeSubscription(sub.preapproval_id);
      run("UPDATE subscriptions SET status='authorized', paused_reason=NULL, reactivate_at=NULL, updated_at=? WHERE id=?", nowIso(), sub.id);
      log('Cartão retomado antes do próximo vencimento', 'linha=', sub.line_id);
    } catch (e) { log('Falha ao retomar cartão:', e.message); }
  }
}

// ---------- PIX AUTOMÁTICO: aplica um pagamento recebido ----------
// Recebe o pagamento JÁ buscado na API do Asaas (externalReference = 'line:ID') e
// renova a linha. O roteamento do webhook (pedido x Pix Automático) fica em routes-portal.
export async function applyPixAutoPayment(pay) {
  const pid = pay?.id;
  const m = /^line:(\d+)$/.exec(String(pay?.externalReference || ''));
  if (!pid || !m) return { ok: true };
  const lineId = Number(m[1]);
  const sub = pixAutoByLine(lineId);

  // Evita processar o mesmo pagamento duas vezes.
  if (subByExternalPayment(pid)) return { ok: true };

  // Renova a linha e confirma por e-mail.
  const plan = sub ? one('SELECT name, days, price_cents FROM sale_plans WHERE id=?', sub.plan_id)
    : one('SELECT name, days, price_cents FROM sale_plans WHERE id=(SELECT plan_id FROM profiles WHERE line_id=?)', lineId);
  const days = plan?.days || (sub?.frequency_days) || 30;
  try { await extendLine(lineId, days); } catch (e) { log('Extensão por Pix auto falhou:', e.message); }
  if (sub) {
    const seen = (sub.charges_seen || 0) + 1;
    run("UPDATE subscriptions SET status='authorized', charges_seen=?, periods_granted=?, last_charge_at=?, last_payment_ref=?, fail_count=0, updated_at=? WHERE id=?",
      seen, seen, nowIso(), String(pid), nowIso(), sub.id);
  }
  const line = lineById(lineId);
  if (line) sendActionEmail('renewed', line, { email: sub?.payer_email, planDays: days, planName: plan?.name, expDate: new Date(Math.max(Date.now(), Date.parse(line.expDate) || 0) + days * DAY).toISOString() }).catch(() => {});
  log('Renovação por Pix Automático OK', 'linha=', lineId, 'pagamento=', pid);
  return { ok: true };
}
