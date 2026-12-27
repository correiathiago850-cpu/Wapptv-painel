// Ativação em aplicativos (Max Player, IBO, etc.) pelo fornecedor. O pedido é processado
// em segundo plano lá: "pedido aceito" NÃO é "ativado". O resultado vem da consulta.
import { run, one, all, audit } from './db.js';
import { api, listFrom } from './supplier.js';
import { cachedLine } from './lines.js';
import { log, nowIso } from './util.js';

// Entram com usuário e senha, sem MAC. Mesmo assim o login só funciona DEPOIS da ativação.
export const loginOnly = (app) => /max\s*[-_]?\s*play/i.test(String(app || ''));

// A documentação diverge entre as duas rotas: tenta a primeira e lembra qual funcionou.
let activationsPath = null;
export async function getActivations(id) {
  const paths = activationsPath ? [activationsPath.replace('{id}', String(id))] : [`/lines/app-activations/${id}`, `/app-activations/${id}`];
  let lastErr;
  for (const p of paths) {
    try { const r = await api('GET', p); activationsPath = p.replace(String(id), '{id}'); return r; }
    catch (e) { lastErr = e; if (e.status !== 404 && e.extra?.apiStatus !== 404) throw e; }
  }
  throw lastErr;
}
export const activationItem = (a) => ({
  id: a.id ?? a.activation_id ?? null, app_name: a.app_name ?? a.nameApp ?? a.app ?? '—', mac: a.mac ?? a.device ?? '—',
  status: String(a.status ?? 'pending').toLowerCase(), error_message: a.error_message ?? a.error ?? null, created_at: a.created_at ?? null,
});
const OK = ['success', 'done', 'completed', 'active', 'activated']; const BAD = ['failed', 'error', 'rejected', 'cancelled', 'canceled'];
export const outcome = (st) => (OK.includes(st) ? 'success' : BAD.includes(st) ? 'failed' : 'pending');

/** Envia o pedido. Devolve o registro local (id, status 'pending'). */
export async function requestActivation(line, { nameApp, mac, namePlaylist, deviceKey }, send = (body) => api('POST', '/lines/active/app/xstream', { body })) {
  const body = { id_user: line.id, nameApp, ...(mac ? { mac } : {}), namePlaylist: namePlaylist || 'Wapp TV', ...(deviceKey ? { deviceKey } : {}) };
  let r;
  try { r = await send(body); } catch (e) {
    // Sem resposta: o pedido pode ter chegado. Acompanha em vez de dizer que falhou.
    if (e.network && /tempo/.test(e.message)) r = { data: null };
    else {
    // Aplicativo sem MAC, mas a API exige o campo: repete com o próprio usuário no lugar.
    if (mac || ![400, 422].includes(e.status) || !/\bmac\b/i.test(e.message)) throw e;
    body.mac = line.username;
    r = await send(body);
    }
  }
  const d = r.data?.data && !Array.isArray(r.data.data) ? r.data.data : r.data;
  const aid = r.data?.activation_id ?? r.data?.id ?? d?.activation_id ?? d?.id ?? null;
  const st = outcome(String(d?.status ?? '').toLowerCase());
  const q = run('INSERT INTO app_activations(line_id, activation_id, app_name, mac, playlist_name, status, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?)',
    line.id, aid === null ? null : String(aid), nameApp, body.mac || '', body.namePlaylist, st, nowIso(), nowIso());
  const row = one('SELECT * FROM app_activations WHERE id=?', Number(q.lastInsertRowid));
  if (st === 'pending') follow(row.id);
  return row;
}

/** Consulta o fornecedor e atualiza o registro. Nunca volta um resultado final para pendente. */
export async function checkActivation(rowId) {
  const row = one('SELECT * FROM app_activations WHERE id=?', rowId);
  if (!row || outcome(row.status) !== 'pending') return row;
  const list = listFrom((await getActivations(row.line_id)).data).map(activationItem);
  // Sem o número da ativação: a mais nova do mesmo aplicativo, criada a partir do pedido.
  const since = Date.parse(row.created_at) - 5 * 60_000;
  const a = row.activation_id ? list.find((x) => String(x.id) === row.activation_id)
    : list.filter((x) => String(x.app_name).toLowerCase() === row.app_name.toLowerCase() && !(Date.parse(x.created_at || '') < since)).sort((x, y) => (Date.parse(y.created_at || '') || 0) - (Date.parse(x.created_at || '') || 0))[0];
  const st = a ? outcome(a.status) : 'pending';
  if (st === 'pending') return row;
  run('UPDATE app_activations SET status=?, error_message=?, updated_at=? WHERE id=?', st, a.error_message ? String(a.error_message).slice(0, 300) : null, nowIso(), row.id);
  const l = cachedLine(row.line_id);
  audit({ actorType: 'system', actorName: 'ativação', action: `customer.app_${st}`, line: l || { id: row.line_id }, ok: st === 'success', detail: `${row.app_name}${a.error_message ? `: ${String(a.error_message).slice(0, 200)}` : ''}` });
  return one('SELECT * FROM app_activations WHERE id=?', row.id);
}
function follow(rowId, n = 1) {
  if (n > 12) return;
  setTimeout(async () => {
    try { const r = await checkActivation(rowId); if (!r || outcome(r.status) !== 'pending') return; } catch (e) { log('Consulta de ativação falhou:', e.message); }
    follow(rowId, n + 1);
  }, Math.min(60_000, 5_000 * 2 ** (n - 1))).unref();
}
/** Pendentes de até 3 dias (o acompanhamento se perde quando o servidor reinicia). */
export async function refreshPending(lineId = null) {
  const since = new Date(Date.now() - 3 * 86_400_000).toISOString();
  const rows = lineId ? all("SELECT id FROM app_activations WHERE line_id=? AND status IN ('pending','processing') AND created_at>? ORDER BY id DESC LIMIT 5", lineId, since)
    : all("SELECT id FROM app_activations WHERE status IN ('pending','processing') AND created_at>? ORDER BY id DESC LIMIT 15", since);
  await Promise.all(rows.map((r) => checkActivation(r.id).catch(() => null)));
}
