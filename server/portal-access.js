// QUEM ENTRA NO PORTAL DO CLIENTE.
//   Entra: conta ativada pelo checkout (teste do site ou da TV, compra ou renovação paga) e quem está nas exceções.
//   Não entra: conta criada por fora do checkout e as "somente app". O aplicativo e a TV não mudam para ninguém.
import { one, all, appSettings } from './db.js';

// Pedido pago ou teste liberado ("error"/"processing" = pagou e a liberação ainda está sendo resolvida).
const DONE = "('fulfilled','test_fulfilled','manual','resolved','error','processing')";
const names = (l) => (l || []).map((u) => String(u).trim().toLowerCase()).filter(Boolean);

export const viaCheckout = (l) => Boolean(one(`SELECT 1 AS x FROM checkout_orders WHERE line_id=? AND status IN ${DONE}`, l.id)
  || one("SELECT 1 AS x FROM payments WHERE line_id=? AND created_by='checkout'", l.id)
  || one('SELECT 1 AS x FROM checkout_profiles WHERE username=?', l.username)
  || one('SELECT 1 AS x FROM free_trials WHERE username=? COLLATE NOCASE', l.username));

export const NEW_ACCESS = 'Solicite um novo acesso para acessar o portal.';
/** null = pode entrar; senão { message, detail }. */
export function portalDenied(l) {
  const s = appSettings(); const u = String(l.username || '').toLowerCase();
  if (names(s.portal_blocked_usernames).includes(u)) return { message: 'Esta conta é somente para o aplicativo e não tem acesso ao portal do cliente.', detail: 'conta somente-app (bloqueada no portal)' };
  if (names(s.portal_allowed_usernames).includes(u) || viaCheckout(l)) return null;
  if (s.portal_checkout_only) return { message: NEW_ACCESS, detail: 'conta não ativada pelo checkout' };
  // Bloqueio por data (a partir de 00:00 de Brasília). Conta sem data de criação passa.
  const day = String(s.portal_block_created_before || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(day) && l.createdAt && Date.parse(l.createdAt) < Date.parse(`${day}T00:00:00-03:00`)) return { message: NEW_ACCESS, detail: `conta criada antes de ${day} (bloqueada no portal)` };
  return null;
}
/** Quantas contas entram e quantas não entram hoje (tela de configuração). */
export function portalCount(lines) {
  const s = appSettings(); const ids = new Set(); const users = new Set(names(s.portal_allowed_usernames)); const off = new Set(names(s.portal_blocked_usernames));
  for (const r of all(`SELECT DISTINCT line_id i FROM checkout_orders WHERE line_id IS NOT NULL AND status IN ${DONE} UNION SELECT DISTINCT line_id FROM payments WHERE created_by='checkout'`)) ids.add(Number(r.i));
  for (const r of all("SELECT username u FROM checkout_profiles UNION SELECT username FROM free_trials WHERE username!=''")) users.add(String(r.u).toLowerCase());
  const live = lines.filter((l) => !l.trash); const ok = live.filter((l) => { const u = String(l.username).toLowerCase(); return !off.has(u) && (ids.has(l.id) || users.has(u)); }).length;
  return { ok, no: live.length - ok };
}
