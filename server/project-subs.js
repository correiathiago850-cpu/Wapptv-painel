// "Minhas assinaturas": o que VOCÊ paga para o projeto funcionar (site, e-mail, domínio...) e os
// avisos da Visão geral. Só o painel ADM vê. Valores e datas são os que você anota.
import { all, db, getSetting, one, run, setSetting } from './db.js';
import { open } from './crypto-box.js';
import { emailConfig } from './email.js';
import { fail, log, nowIso, str } from './util.js';

const DAY = 86_400_000;
export const CYCLES = { mensal: 1, trimestral: 3, semestral: 6, anual: 12, bienal: 24, unico: 0, uso: 0, gratis: 0 };
db.exec(`CREATE TABLE IF NOT EXISTS project_subs (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, site TEXT NOT NULL DEFAULT '', amount_cents INTEGER, currency TEXT NOT NULL DEFAULT 'BRL',
  cycle TEXT NOT NULL DEFAULT 'mensal', due TEXT, notes TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL)`);
// Primeira vez: os serviços que o projeto usa. Valor e data ficam para você preencher.
if (!getSetting('project_subs_seed', null)) {
  for (const [name, site, cycle, notes, cents, cur] of [
    ['Render', 'https://dashboard.render.com/billing', 'mensal', 'Hospeda o site, o painel e o portal do cliente.'],
    ['Resend', 'https://resend.com/settings/billing', 'mensal', 'Envia os e-mails automáticos.'],
    ['Domínio wapptv.tv', '', 'anual', 'Endereço do site. Se vencer, site, painel e e-mails param.'],
    ['GitHub', 'https://github.com/settings/billing', 'mensal', 'Guarda o código e gera as versões do aplicativo.'],
    ['Google Play Console', 'https://play.google.com/console', 'unico', 'Taxa única para publicar na Play Store.', 2500, 'USD'],
    ['Fornecedor dos acessos', '', 'uso', 'Créditos usados para criar e renovar clientes.'],
  ]) run('INSERT INTO project_subs(name, site, amount_cents, currency, cycle, due, notes, updated_at) VALUES(?,?,?,?,?,NULL,?,?)', name, site, cents ?? null, cur || 'BRL', cycle, notes, nowIso());
  setSetting('project_subs_seed', { at: nowIso() });
}

// Domínio: data do registro público (Cloudflare), conferida em 01/01/2027. Só preenche o que você ainda não preencheu.
if (!getSetting('project_subs_domain', null)) {
  run("UPDATE project_subs SET due='2027-12-12' WHERE name='Domínio wapptv.tv' AND due IS NULL");
  run("UPDATE project_subs SET site='https://dash.cloudflare.com' WHERE name='Domínio wapptv.tv' AND site=''");
  setSetting('project_subs_domain', { at: nowIso() });
}

// ---------- datas (dia de Brasília) ----------
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
const daysTo = (due) => Math.round((Date.parse(`${due}T12:00:00Z`) - Date.parse(`${today()}T12:00:00Z`)) / DAY);
/** Soma meses sem pular o fim do mês (31/01 + 1 mês = 28/02). */
export function addMonths(due, n) {
  const [y, m, d] = due.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}
const view = (r) => {
  const months = CYCLES[r.cycle] || 0; const left = r.due && months ? daysTo(r.due) : null;
  const soon = months >= 12 ? 30 : 7;
  return { id: r.id, name: r.name, site: r.site, amountCents: r.amount_cents, currency: r.currency, cycle: r.cycle, due: months ? r.due : null, notes: r.notes, daysLeft: left,
    state: left === null ? (months ? 'nodate' : 'ok') : left < 0 ? 'late' : left <= soon ? 'soon' : 'ok' };
};
export function listSubs() {
  const items = all('SELECT * FROM project_subs').map(view);
  const rank = { late: 0, soon: 1, ok: 2, nodate: 3 };
  items.sort((a, b) => rank[a.state] - rank[b.state] || (a.daysLeft ?? 1e6) - (b.daysLeft ?? 1e6) || a.name.localeCompare(b.name));
  const monthly = (cur) => Math.round(items.filter((i) => i.currency === cur && CYCLES[i.cycle] && i.amountCents).reduce((s, i) => s + i.amountCents / CYCLES[i.cycle], 0));
  return { items, monthlyBrl: monthly('BRL'), monthlyUsd: monthly('USD'), missing: items.filter((i) => CYCLES[i.cycle] && (i.amountCents === null || !i.due)).length };
}
export function saveSub(id, b) {
  const name = str(b.name, 80, 'Nome') || fail(400, 'Escreva o nome do serviço.');
  let site = str(b.site, 300, 'Site') || '';
  if (site) { if (!/^[a-z]+:\/\//i.test(site)) site = `https://${site}`; try { if (!/^https?:$/.test(new URL(site).protocol)) throw 0; } catch { fail(400, 'Site inválido.'); } }
  if (!Object.hasOwn(CYCLES, b.cycle)) fail(400, 'Escolha de quanto em quanto tempo você paga.');
  const raw = String(b.amount ?? '').trim(); let cents = null;
  if (raw) { const n = Number(raw.replace(/[^\d.,]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')); if (!Number.isFinite(n) || n < 0 || n > 1e6) fail(400, 'Valor inválido.'); cents = Math.round(n * 100); }
  const due = String(b.due || '').trim() || null;
  if (due && (!/^\d{4}-\d{2}-\d{2}$/.test(due) || Number.isNaN(Date.parse(due)))) fail(400, 'Data inválida.');
  const v = [name, site, cents, b.currency === 'USD' ? 'USD' : 'BRL', b.cycle, due, str(b.notes, 300, 'Observação') || '', nowIso()];
  if (id) { if (!run('UPDATE project_subs SET name=?, site=?, amount_cents=?, currency=?, cycle=?, due=?, notes=?, updated_at=? WHERE id=?', ...v, Number(id)).changes) fail(404, 'Não encontrado.'); }
  else run('INSERT INTO project_subs(name, site, amount_cents, currency, cycle, due, notes, updated_at) VALUES(?,?,?,?,?,?,?,?)', ...v);
}
/** "Já paguei": leva o vencimento para o próximo período (pula os que já passaram). */
export function paidSub(id) {
  const r = one('SELECT * FROM project_subs WHERE id=?', Number(id)) || fail(404, 'Não encontrado.');
  const n = CYCLES[r.cycle]; if (!n || !r.due) fail(400, 'Coloque a data de vencimento primeiro.');
  let k = 1; while (daysTo(addMonths(r.due, n * k)) < 0) k++;
  const due = addMonths(r.due, n * k); run('UPDATE project_subs SET due=?, updated_at=? WHERE id=?', due, nowIso(), r.id);
  return due;
}
export const removeSub = (id) => run('DELETE FROM project_subs WHERE id=?', Number(id));

// ---------- e-mails: quanto já foi usado do limite da Resend ----------
let usage = null; let asking = null;
export function emailUsage({ force = false } = {}) {
  if (!force && usage && Date.now() - usage.at < 15 * 60_000) return Promise.resolve(usage);
  return asking ??= read().then((u) => (usage = u)).finally(() => { asking = null; });
}
async function read() {
  const s = getSetting('automsg', {}) || {}; const at = Date.now();
  // A chave de leitura primeiro: a de envio pode ser limitada a só enviar.
  for (const enc of [s.resend_read_key_enc, s.resend_key_enc]) {
    const key = enc && open(enc); if (!key) continue;
    try {
      const r = await fetch('https://api.resend.com/usage', { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) continue;
      const e = (await r.json())?.emails; if (!e?.monthly) continue;
      const q = (x) => (x ? { used: Number(x.used) || 0, limit: x.limit == null ? null : Number(x.limit), resetsAt: x.resets_at || null } : null);
      return { at, known: true, daily: q(e.daily), monthly: q(e.monthly) };
    } catch (e) { log('Resend (consumo):', e.message); }
  }
  // Sem permissão para consultar: conta só os automáticos enviados por aqui.
  const n = (since) => one('SELECT COUNT(*) n FROM email_log WHERE sent_at>=?', since).n; const d = new Date();
  return { at, known: false, sentToday: n(`${d.toISOString().slice(0, 10)}T00:00:00.000Z`), sentMonth: n(`${d.toISOString().slice(0, 7)}-01T00:00:00.000Z`) };
}
/** Último envio recusado pela Resend (limite, chave, pagamento). Some no primeiro envio que der certo. */
const health = () => getSetting('email_health', null);

/** Avisos da Visão geral. Nunca atrapalha a tela: usa o último consumo conhecido. */
export function projectNotices() {
  const out = []; const h = health(); const on = emailConfig().enabled;
  if (on) emailUsage().catch(() => {});
  // O limite já renovou e ainda não houve envio novo: não fica avisando à toa.
  if (h?.kind === 'quota' && usage?.known && usage.at > Date.parse(h.at) && ![usage.daily, usage.monthly].some((q) => q?.limit && q.used >= q.limit)) { setSetting('email_health', { kind: '', at: nowIso() }); h.kind = ''; }
  if (on && h?.kind) out.push({ level: 'bad', href: '#/assinaturas', text: h.kind === 'quota' ? 'Os e-mails automáticos pararam: o limite da Resend acabou. Aumente o plano ou espere o limite renovar.'
    : 'Os e-mails automáticos pararam: a Resend recusou a chave. Confira a conta e a chave em Configuração de envio.' });
  else if (on && usage?.known) for (const [k, label] of [['daily', 'de hoje'], ['monthly', 'do mês']]) {
    const q = usage[k]; if (!q?.limit || q.used < q.limit * 0.8) continue;
    out.push({ level: q.used >= q.limit ? 'bad' : 'warn', href: '#/assinaturas', text: q.used >= q.limit ? `O limite de e-mails ${label} acabou (${q.used} de ${q.limit}).` : `O limite de e-mails ${label} está acabando: ${q.used} de ${q.limit} usados.` });
  }
  for (const i of listSubs().items) {
    if (i.state === 'late') out.push({ level: 'bad', href: '#/assinaturas', text: `${i.name}: venceu há ${-i.daysLeft} ${i.daysLeft === -1 ? 'dia' : 'dias'}. Se já pagou, marque "Já paguei".` });
    if (i.state === 'soon') out.push({ level: 'warn', href: '#/assinaturas', text: `${i.name}: vence ${i.daysLeft === 0 ? 'hoje' : i.daysLeft === 1 ? 'amanhã' : `em ${i.daysLeft} dias`}.` });
  }
  return out;
}
