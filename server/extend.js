// Renovação no fornecedor SEM perder pagamento e SEM renovar em dobro.
// - extendVerified: renova e, se o fornecedor não respondeu direito, confere o vencimento
//   real antes de concluir que falhou.
// - extend_jobs: cada cobrança paga (cartão automático, Pix Automático, dias bônus) vira uma
//   tarefa única (key). Falhou? Tenta de novo sozinho; não deu? Aparece no painel.
import { one, all, run, audit, getSetting, setSetting } from './db.js';
import { api } from './supplier.js';
import { cachedLine, patchCachedLine, syncLines } from './lines.js';
import { nowIso, log } from './util.js';

const DAY = 86_400_000;
// O fornecedor só aceita `days: 15` ou meses inteiros.
export function durationBody(days) {
  const d = Math.max(1, Number(days) || 0);
  return d === 15 ? { days: 15 } : { months: Math.max(1, Math.round(d / 30)) };
}
/** Falha em que NÃO dá para saber se o fornecedor executou (sem resposta ou erro interno). */
export const isUnsure = (e) => Boolean(e?.network || (e?.extra?.apiStatus || 0) >= 500);

const DELAYS = [5, 15, 30, 60, 120, 240, 360, 720, 720, 1440]; // minutos (~2 dias e meio)
export const nextTry = (attempts) => (attempts > DELAYS.length ? null : new Date(Date.now() + DELAYS[Math.max(0, attempts - 1)] * 60_000).toISOString());

/** Pagamentos ANTERIORES a esta conferência não são liberados sozinhos: podem ter sido resolvidos à mão. */
export function guardSince() {
  let s = getSetting('pay_guard_since', null);
  if (!s) { s = nowIso(); setSetting('pay_guard_since', s); }
  return s;
}

export async function extendVerified(lineId, days, { expBefore = null, retry = false, force = false } = {}) {
  const before = Date.parse(expBefore || '');
  const moved = () => Number.isFinite(before) && Date.parse(cachedLine(lineId)?.expDate || '') - before > days * DAY * 0.6;
  if (retry) {
    if (!Number.isFinite(before) && !force) throw new Error('não deu para conferir o vencimento anterior; confira a ficha do cliente');
    await syncLines({ force: true });
    if (moved()) return cachedLine(lineId).expDate; // já entrou (ou foi renovado à mão)
  }
  try { await api('PATCH', `/lines/v2/extend/${lineId}`, { body: durationBody(days) }); } catch (e) {
    if (!isUnsure(e)) throw e;
    await new Promise((ok) => setTimeout(ok, 1500));
    try { await syncLines({ force: true }); } catch { throw e; }
    if (!moved()) throw e;
    return cachedLine(lineId).expDate;
  }
  // A lista só atualiza em 2º plano: já guarda o vencimento novo.
  const cur = Date.parse(cachedLine(lineId)?.expDate || '') || 0;
  const newExp = new Date(Math.max(Date.now(), cur) + days * DAY).toISOString();
  patchCachedLine(lineId, { expDate: newExp });
  syncLines({ force: true }).catch(() => {});
  return newExp;
}

export const jobByKey = (key) => one('SELECT * FROM extend_jobs WHERE key=?', String(key));
/** Registra a tarefa. Devolve false se este pagamento já foi registrado (aviso repetido do banco). */
export function addJob({ key, lineId = 0, days = 0, source, status = 'queued', note = '', amountCents = 0, email = '', planId = null, paymentRef = '', subId = null, expBefore = null }) {
  return run(`INSERT OR IGNORE INTO extend_jobs(key, line_id, days, source, status, note, amount_cents, email, plan_id, payment_ref, sub_id, exp_before, created_at, updated_at)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, String(key), Number(lineId) || 0, days, source, status, note, amountCents, email || '', planId, String(paymentRef || ''), subId, expBefore, nowIso(), nowIso()).changes > 0;
}

/** Executa a tarefa. onDone(job, newExp) roda uma única vez, quando a renovação entra. */
export async function runJob(key, { force = false } = {}) {
  const prev = jobByKey(key);
  if (!prev) return null;
  const stale = new Date(Date.now() - 10 * 60_000).toISOString();
  const claim = run(`UPDATE extend_jobs SET status='processing', updated_at=? WHERE key=? AND (status='queued'
    OR (status='error' AND (?=1 OR (next_at IS NOT NULL AND next_at<=?))) OR (status='review' AND ?=1) OR (status='processing' AND updated_at<?))`,
  nowIso(), prev.key, force ? 1 : 0, nowIso(), force ? 1 : 0, stale);
  if (!claim.changes) return jobByKey(key);
  let lineId = prev.line_id;
  if (!lineId && prev.sub_id) lineId = one('SELECT line_id FROM subscriptions WHERE id=?', prev.sub_id)?.line_id || 0;
  try {
    if (!lineId) throw new Error('não encontrei a conta deste cliente no sistema');
    const expBefore = prev.exp_before || cachedLine(lineId)?.expDate || null;
    run('UPDATE extend_jobs SET line_id=?, exp_before=? WHERE key=?', lineId, expBefore, prev.key);
    const newExp = await extendVerified(lineId, prev.days, { expBefore, retry: prev.attempts > 0 || prev.status === 'processing', force });
    run("UPDATE extend_jobs SET status='done', note='', next_at=NULL, updated_at=? WHERE key=?", nowIso(), prev.key);
    const { onJobDone } = await import('./subscriptions.js');
    try { onJobDone({ ...prev, line_id: lineId }, newExp); } catch (e) { log('Pós-renovação:', prev.key, e.message); }
  } catch (e) {
    const n = prev.attempts + 1; const at = nextTry(n);
    run("UPDATE extend_jobs SET status='error', attempts=?, next_at=?, note=?, updated_at=? WHERE key=?", n, at, String(e.message).slice(0, 300), nowIso(), prev.key);
    log('Renovação paga NÃO entrou', prev.key, 'tentativa=', n, e.message);
    if (n === 1 || !at) audit({ actorType: 'system', actorName: 'Sistema', action: prev.source === 'bonus' ? 'renew.bonus_failed' : 'renew.paid_failed', line: { id: lineId }, ok: false, detail: `${prev.days} dias (${prev.key}): ${e.message}`.slice(0, 200) });
  }
  return jobByKey(key);
}
export const dueJobs = () => all("SELECT key FROM extend_jobs WHERE status='queued' OR (status='error' AND next_at IS NOT NULL AND next_at<=?) OR (status='processing' AND updated_at<?) LIMIT 20", nowIso(), new Date(Date.now() - 10 * 60_000).toISOString());
