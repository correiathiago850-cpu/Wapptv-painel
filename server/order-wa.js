// Mensagem pronta do WhatsApp para o pedido do checkout: pagamento aprovado ou teste liberado.
// O sistema só monta o texto; quem envia é você, tocando em enviar no WhatsApp.
import { all, db, one, run } from './db.js';
import { emailLinks } from './email.js';
import { nowIso } from './util.js';

db.exec('CREATE TABLE IF NOT EXISTS order_wa (ref TEXT PRIMARY KEY, sent_at TEXT NOT NULL)');
const TZ = { timeZone: 'America/Sao_Paulo' };
const day = (d) => new Date(d).toLocaleDateString('pt-BR', TZ);
const when = (d) => `${day(d)} às ${new Date(d).toLocaleTimeString('pt-BR', { ...TZ, hour: '2-digit', minute: '2-digit' })}`;
const money = (c) => `R$ ${(c / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+,)/g, '.')}`;
const good = (v) => (v && !/^\(/.test(String(v)) ? String(v) : ''); // "(ver no painel)" não vai para o cliente
const hello = (name) => { const first = String(name || '').trim().split(/\s+/)[0]; return `Oi${first ? `, ${first}` : ''}! 👋 Aqui é da Wapp TV.`; };
const login = (user, pass) => [user && `👤 Usuário: *${user}*`, user && pass && `🔑 Senha: *${pass}*`];
const write = (...lines) => lines.flat().filter((x) => x || x === '').join('\n');
const HELP = 'Se precisar de ajuda para instalar, é só me responder aqui. 📺';

export function trialText({ name, username, password, startedAt, endsAt }) {
  const links = emailLinks(); const end = Date.parse(endsAt || '');
  if (end <= Date.now()) return write(hello(name), '', `Seu teste grátis acabou em ${when(end)}. Gostou? 😊`, '', `Para continuar assistindo, é só escolher um plano:\n${links.checkout}`, '', 'Qualquer dúvida, me responda aqui.');
  return write(hello(name), '', '🎉 *Seu teste grátis está liberado!*', '', startedAt && `📅 Liberado em: ${when(startedAt)}`, end > 0 && `⏰ Vale até: ${when(end)}`, login(username, password), '', `Para instalar e entrar:\n${links.portal}`, '', HELP);
}
export function paidText({ name, username, password, paidAt, amountCents, planName, renew, expDate, ready }) {
  const exp = Date.parse(expDate || '');
  return write(hello(name), '', `✅ *Pagamento aprovado!*${renew ? ' Sua renovação está confirmada.' : ''}`, '', `📅 Data: ${when(paidAt)}`, `💰 Valor: ${money(amountCents)}`, planName && `📦 Plano: ${planName}`,
    ready && exp > Date.now() && `🗓️ Válido até: ${day(exp)}`, ready && login(username, renew ? '' : password), '',
    !ready ? 'Estou terminando de liberar o seu acesso e já te aviso por aqui.' : renew ? 'Obrigado por continuar com a gente! Não precisa mudar nada no aplicativo.' : `Para instalar e entrar:\n${emailLinks().portal}\n\n${HELP}`);
}

/** Texto do pedido, ou null quando não há o que avisar (não pagou, simulado, teste que já virou cliente). */
export function orderText(o, { line: l, result = {}, name, password }) {
  if (o.mode === 'test' && o.amount_cents > 0) return null;
  const username = l?.username || good(result.username); const pass = good(password) || (!l || l.username === result.username ? good(result.password) : '');
  if (!(o.amount_cents > 0)) {
    if (o.status !== 'test_fulfilled' || (l && !l.isTrial)) return null;
    const ft = one('SELECT created_at, ends_at FROM free_trials WHERE order_ref=? ORDER BY id DESC LIMIT 1', o.ref);
    const start = ft?.created_at || o.created_at;
    return trialText({ name, username, password: pass, startedAt: start, endsAt: l?.expDate || ft?.ends_at || new Date(Date.parse(start) + 4 * 3600_000).toISOString() });
  }
  const ready = ['fulfilled', 'resolved'].includes(o.status);
  if (!ready && !(['manual', 'error', 'processing'].includes(o.status) && (o.paid_at || o.mp_status === 'approved'))) return null;
  return paidText({ name, username, password: pass, paidAt: o.paid_at || o.updated_at, amountCents: o.amount_cents, planName: o.plan_name, renew: o.type === 'renew', expDate: l?.expDate, ready });
}

/** Ficha: teste → mensagem do teste; cliente → o último pagamento (do checkout ou registrado à mão). */
export function customerText(l, { name, password, planName }) {
  // Telefone e nome do pedido, para quando a ficha não tem.
  const who = one("SELECT payer_name, payer_whatsapp FROM checkout_orders WHERE payer_whatsapp IS NOT NULL AND payer_whatsapp!='' AND (line_id=? OR ref=(SELECT order_ref FROM free_trials WHERE username=? COLLATE NOCASE ORDER BY id DESC LIMIT 1)) ORDER BY id DESC LIMIT 1", l.id, l.username);
  const r = messageFor(l, { name: name || who?.payer_name, password, planName });
  return r && { ...r, phone: who?.payer_whatsapp || null };
}
function messageFor(l, { name, password, planName }) {
  if (l.isTrial) return { text: trialText({ name, username: l.username, password, startedAt: l.createdAt, endsAt: l.expDate }), ref: one('SELECT order_ref r FROM free_trials WHERE username=? COLLATE NOCASE ORDER BY id DESC LIMIT 1', l.username)?.r || null };
  const o = one("SELECT * FROM checkout_orders WHERE line_id=? AND amount_cents>0 AND mode!='test' AND status IN ('fulfilled','resolved') ORDER BY COALESCE(paid_at, updated_at) DESC LIMIT 1", l.id);
  const p = one("SELECT * FROM payments WHERE line_id=? AND status='valid' ORDER BY paid_at DESC LIMIT 1", l.id);
  const at = o && (o.paid_at || o.updated_at);
  // Pagamento registrado à mão depois do último pedido do checkout.
  if (p && (!o || Date.parse(p.paid_at) > Date.parse(at) + 86_400_000)) return { text: paidText({ name, username: l.username, paidAt: p.paid_at, amountCents: p.amount_cents, planName, renew: true, expDate: l.expDate, ready: true }), ref: null };
  return o ? { text: orderText(o, { line: l, name, password }), ref: o.ref } : null;
}

export const waSentMap = () => new Map(all('SELECT ref, sent_at FROM order_wa').map((r) => [r.ref, r.sent_at]));
export const markWaSent = (ref) => run('INSERT INTO order_wa(ref, sent_at) VALUES(?,?) ON CONFLICT(ref) DO UPDATE SET sent_at=excluded.sent_at', ref, nowIso());
