// Rotas /api/admin/*. Cada operação de cliente chama o endpoint real da API
// listado no prompt. Nada aqui simula resposta da API.
import { appOrders } from './app-sales.js';
import { saveTv, tvSettings, tvReport, platformName } from './tv.js';
import { createHash } from 'node:crypto';
import * as CAT from './catalog.js';
import { getActivations, activationItem, requestActivation, refreshPending, loginOnly } from './apps.js';
import { api, apiConfig, apiConfigured, listFrom, resetAuth } from './supplier.js';
import {
  syncLines, cachedLines, cachedLine, cachedLineByUsername, patchCachedLine, removeCachedLine, absorbLine, normalizeLine, lastSyncAt, fetchLineWithPassword,
} from './lines.js';
import { db, one, all, run, audit, appSettings, setSetting, getSetting, APP_BUTTONS } from './db.js';
import { demoAccount, saveDemoAccount } from './demo.js';
import {
  verifyPassword, hashPassword, createSession, destroySession, destroySessionsOf, sessionCookie, loginAllowed, loginFailed, loginOk,
} from './auth.js';
import { fail, period, money, wa, str, situation, daysLeft, page, DAY, nowIso, log } from './util.js';
import { financeStats, dayStartIso, dayEndIso } from './finance.js';
import { seal, open } from './crypto-box.js';
import { testConnection as mpTestConnection } from './mercadopago.js';
import { testConnection as asaasTestConnection } from './asaas.js';
import { fulfillOrder, orderByRef } from './checkout.js';
import { approvedPayment, problemCount } from './reconcile.js';
import { runJob, jobByKey } from './extend.js';
import { conversionReport, attributor } from './conversions.js';
import { orderText, customerText, waSentMap, markWaSent, waMessages, saveWaMessage } from './order-wa.js';
import { listSubs, saveSub, paidSub, removeSub, emailUsage, projectNotices } from './project-subs.js';
import { mailPanelTrial, trialEmailChanged, cleanEmail } from './panel-trials.js';
import { repeatReport, markCalled } from './trial-repeats.js';
import { getCover, setCover, resetCover, saveImage } from './site-cover.js';
import { emailsOfLine, emailHistory } from './email-history.js';
import { syncDeliveries, trackStatus, saveReadKey } from './email-tracking.js';
import { resolveClientIp, trialKey } from './client-ip.js';
import { payLink } from './pay-link.js';
import { portalCount } from './portal-access.js';
import { contactAll } from './promos.js';
import { promoInfo, createPromo, promoPeople, promoHistory, mailPromo, waSent, GROUPS as PROMO_GROUPS } from './promos.js';
import { overview as waOverview, waUnread, saveConfig as waSave, checkConnection as waCheck, createTemplates as waTemplates, registerNumber as waRegister, sendSample as waSample, chat as waChat, reply as waReply } from './whatsapp.js';
import { makeBackup, backupStatus } from './backup.js';
import { funnelReport, clicksOf, resetFunnel } from './funnel.js';
import { periodOf } from './period.js';
import { repeatWaText, repeatWaConfig, autoConfig, emailLinks, emailMap, sampleEmail, sendSample, inviteConfig, cartConfig, renewConfig, emailConfig, periodName, catchupList, sendCatchup, sendTestEmail, welcomeConfig, trialWelcomeConfig, TRIAL_WELCOME_DEFAULT_MSG, TRIAL_WELCOME_DEFAULT_SUBJECT, WELCOME_DEFAULT_MSG, WELCOME_DEFAULT_SUBJECT, trialConfig, sendTrialTestEmail, TRIAL_STAGES, TRIAL_DEFAULT_MSG, TRIAL_DEFAULT_SUBJECT } from './email.js';
import { refConfig, balance as refBalance, verifyCommission, verifyClientCommissions, verifyOwnerCommissions, adminSetCommission, adminAdjustByCode, markPayoutPaid, rejectPayout } from './referrals.js';

// ---------- Visões ----------
const profileOf = (id) => one('SELECT name, email, phone, internal_notes FROM profiles WHERE line_id = ?', id) || {};
const lastPaid = (id) => one("SELECT MAX(paid_at) AS t FROM payments WHERE line_id = ? AND status = 'valid'", id)?.t ?? null;
const addonObjs = (l) => (l.addons || []).map((id) => ({ id, name: CAT.ADDONS.find((a) => a.id === id)?.name ?? null }));

export function adminView(l) {
  let p = profileOf(l.id);
  // Reserva: dados digitados no checkout, guardados pelo usuário.
  if (!p.name && !p.email && !p.phone) p = { ...p, ...(one('SELECT name, email, phone FROM checkout_profiles WHERE username = ?', String(l.username || '')) || {}) };
  return {
    ...l, addons: addonObjs(l), planName: CAT.planName(l.planId), packageIptvName: CAT.iptvName(l.packageIptv), packageP2pName: CAT.p2pName(l.packageP2p),
    situation: situation(l), daysLeft: daysLeft(l),
    profile: { name: p.name || '', email: p.email || '', phone: p.phone || '', country: l.country, internalNotes: p.internal_notes || '' },
    lastPaidAt: lastPaid(l.id),
  };
}

const VIEWS = {
  all: (l) => !l.isTrial && !l.trash,
  active: (l) => l.status === 1 && !l.isTrial && (daysLeft(l) ?? 1) > 0 && !l.trash,
  blocked: (l) => l.status === 0 && !l.trash && !l.isTrial,
  trial: (l) => l.isTrial && !l.trash,
  expired: (l) => !l.isTrial && !l.trash && l.expDate && Date.parse(l.expDate) <= Date.now(),
  expiring7: (l) => !l.isTrial && !l.trash && l.expDate && Date.parse(l.expDate) > Date.now() && Date.parse(l.expDate) - Date.now() <= 7 * DAY,
  expiring48: (l) => l.status === 1 && !l.isTrial && !l.trash && l.expDate && Date.parse(l.expDate) > Date.now() && Date.parse(l.expDate) - Date.now() <= 2 * DAY,
  trash: (l) => l.trash,
};

async function lineOr404(id) {
  await syncLines();
  return cachedLine(id) || fail(404, 'Cliente não encontrado. Use "Atualizar" para reler a lista da API.');
}

// ---------- Proteção contra operação duplicada (duplo clique, reenvio) ----------
// A mesma operação com os mesmos dados, em até 2 minutos, devolve o resultado
// anterior em vez de chamar a API de novo (evita gastar créditos duas vezes).
async function once(scope, payload, fn) {
  const key = createHash('sha256').update(`${scope}|${JSON.stringify(payload)}`).digest('hex');
  run("DELETE FROM idempotency WHERE created_at < ?", new Date(Date.now() - 120_000).toISOString());
  const prev = one('SELECT state, response FROM idempotency WHERE key = ?', key);
  if (prev?.state === 'pending') fail(409, 'Esta operação já está sendo processada. Aguarde.');
  if (prev?.state === 'done') return JSON.parse(prev.response);
  run('INSERT INTO idempotency(key, scope, state, created_at) VALUES(?,?,?,?)', key, scope, 'pending', nowIso());
  try {
    const out = await fn();
    run("UPDATE idempotency SET state = 'done', response = ? WHERE key = ?", JSON.stringify(out), key);
    return out;
  } catch (e) {
    run('DELETE FROM idempotency WHERE key = ?', key);
    throw e;
  }
}

// Registra no histórico e repassa erro da API.
async function call(ctx, { action, line = null, method, path, body, query, detail, headers }) {
  const endpoint = `${method} ${path.replace(/\/\d+(?=\/|$)/g, '/{id}')}`;
  try {
    const r = await api(method, path, { body, query, headers });
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action, line, endpoint, status: r.status, ok: true, detail, ip: ctx.ip });
    return r;
  } catch (e) {
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action, line, endpoint, status: e.extra?.apiStatus ?? e.status, ok: false, detail: e.message, ip: ctx.ip });
    throw e;
  }
}

function addPayment(ctx, l, p, per) {
  if (!p) return null;
  const amount = money(p.amount);
  const method = ['pix', 'dinheiro', 'cartao', 'transferencia', 'boleto', 'outro'].includes(p.method) ? p.method : 'outro';
  const r = run(`INSERT INTO payments(line_id, username, amount_cents, method, paid_at, period_days, period_months, reference, notes, status, created_by, created_at)
     VALUES(?,?,?,?,?,?,?,?,?, 'valid', ?, ?)`,
  l.id, l.username, amount, method, p.paid_at && Number.isFinite(Date.parse(p.paid_at)) ? new Date(p.paid_at).toISOString() : nowIso(),
  per?.days ?? null, per?.months ?? null, str(p.reference, 120, 'Referência') || null, str(p.notes, 500, 'Observação') || null, ctx.adminName, nowIso());
  audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'payment.create', line: l, ok: true, detail: `R$ ${(amount / 100).toFixed(2)} via ${method}`, ip: ctx.ip });
  return one('SELECT * FROM payments WHERE id = ?', Number(r.lastInsertRowid));
}

// Credenciais devolvidas pela API ao criar linha/teste (nomes conferidos no teste).
function credentialsFrom(data) {
  const raw = data?.line || data?.data || data;
  const l = raw && typeof raw === 'object' ? normalizeLine(raw) : {};
  return l.username ? { username: l.username, password: l.password ?? '(veja no painel do fornecedor)' } : null;
}

// ---------- Validações com o catálogo da documentação ----------
function checkPlanPackages(b, { requirePlan = true } = {}) {
  if (requirePlan || b.planId !== undefined) if (!CAT.isValidPlan(Number(b.planId))) fail(400, 'Plano inexistente no catálogo da documentação.');
  if (b.package_iptv !== undefined && !CAT.isValidIPTV(Number(b.package_iptv))) fail(400, 'Pacote IPTV inexistente no catálogo.');
  if (b.package_p2p !== undefined && b.package_p2p !== '' && !CAT.isValidP2P(String(b.package_p2p))) fail(400, 'Pacote P2P inexistente ou indisponível no catálogo.');
  if (b.addons !== undefined) {
    if (!Array.isArray(b.addons) || b.addons.some((a) => !Number.isInteger(a) || !CAT.isValidAddon(a))) fail(400, 'Adicionais inválidos: envie uma lista de IDs numéricos do catálogo.');
  }
}
const intIn = (v, min, max, label) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) fail(400, `${label}: valor inválido.`);
  return n;
};

// ---------- Planos de venda ----------
function planView(r) {
  if (!r) return null;
  let features = [];
  try { features = JSON.parse(r.features || '[]'); } catch { features = []; }
  return {
    id: r.id, name: r.name, priceCents: r.price_cents, oldPriceCents: r.old_price_cents || 0, days: r.days, screens: r.screens,
    isTest: !!r.is_test, badge: r.badge || null, features,
    supplierPlanId: r.supplier_plan_id ?? null, packageKey: r.package_key || null,
    active: !!r.active, sort: r.sort,
    welcomeMsg: r.welcome_msg || '', welcomeSubject: r.welcome_subject || '',
    image: r.image || '',
  };
}
// Imagem do plano (banner no checkout). Aceita data:image até ~500KB ou uma URL http(s). Pública (não é segredo).
function okPlanImg(s) {
  const v = String(s || '').trim();
  if (!v) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/.test(v) && v.length < 500000) return v;
  if (/^https:\/\/\S{1,300}$/.test(v)) return v;
  return '';
}
function planInput(b) {
  const name = str(b.name, 60, 'Nome') || fail(400, 'Informe o nome do plano.');
  const features = Array.isArray(b.features)
    ? b.features.map((f) => str(f, 80, 'Benefício')).filter(Boolean).slice(0, 12)
    : [];
  const packageKey = b.packageKey ? (CAT.combinedByKey(b.packageKey) ? String(b.packageKey) : null) : null;
  const supplierPlanId = (b.supplierPlanId === null || b.supplierPlanId === undefined || b.supplierPlanId === '')
    ? null : intIn(b.supplierPlanId, 1, 100000, 'Plano do fornecedor');
  return {
    name,
    price_cents: intIn(b.priceCents ?? 0, 0, 100000000, 'Preço'),
    old_price_cents: intIn(b.oldPriceCents ?? 0, 0, 100000000, 'Preço antigo'),
    days: intIn(b.days ?? 30, 1, 3650, 'Duração'),
    screens: intIn(b.screens ?? 1, 1, 20, 'Telas'),
    is_test: b.isTest ? 1 : 0,
    badge: str(b.badge, 30, 'Selo') || null,
    features: JSON.stringify(features),
    supplier_plan_id: supplierPlanId,
    package_key: packageKey,
    active: b.active === false ? 0 : 1,
    sort: intIn(b.sort ?? 0, 0, 9999, 'Ordem'),
    welcome_msg: str(b.welcomeMsg, 2000, 'Mensagem de compra') || '',
    welcome_subject: str(b.welcomeSubject, 160, 'Assunto da compra') || '',
    image: okPlanImg(b.image),
  };
}

// ---------- Cupons de desconto ----------
function couponView(r) {
  return { id: r.id, code: r.code, type: r.type, value: r.value, active: !!r.active, maxUses: r.max_uses, usedCount: r.used_count, expiresAt: r.expires_at || null,
    bonusDays: r.bonus_days || 0, renewOnly: !!r.renew_only, once: !!r.once,
    scope: r.scope || '', validDays: r.valid_days || 0, firstOnly: !!r.first_only };
}
function couponInput(b) {
  const code = (str(b.code, 40, 'Código') || '').toUpperCase().replace(/\s+/g, '');
  if (!code) fail(400, 'Informe o código do cupom.');
  const type = ['amount', 'months', 'bonus', 'price'].includes(b.type) ? b.type : 'percent';
  const value = type === 'bonus' ? 0 : type === 'percent' ? intIn(b.value, 1, 100, 'Percentual') : type === 'months' ? intIn(b.value, 1, 11, 'Meses pagos') : intIn(b.value, 1, 100000000, 'Valor');
  const bonus = Number(b.bonusDays) || 0;
  if (![0, 15, 30, 60, 90].includes(bonus)) fail(400, 'Dias de bônus: use 0, 15, 30, 60 ou 90.');
  if (type === 'bonus' && !bonus) fail(400, 'Escolha quantos dias de bônus o cupom dá.');
  if (bonus && !b.renewOnly) fail(400, 'Cupom com dias de bônus só funciona na renovação. Marque "Só para renovar pelo e-mail".');
  return {
    code, type, value,
    active: b.active === false ? 0 : 1,
    max_uses: intIn(b.maxUses ?? 0, 0, 1000000, 'Limite de usos'),
    expires_at: b.expiresAt ? String(b.expiresAt).slice(0, 10) : null,
    scope: /^(days:(30|90|180|365)|plan:\d+)$/.test(String(b.scope || '')) ? b.scope : '',
    valid_days: intIn(b.validDays ?? 0, 0, 365, 'Dias por cliente'),
    first_only: b.firstOnly ? 1 : 0,
    bonus_days: bonus, renew_only: b.renewOnly ? 1 : 0, once: b.once ? 1 : 0,
  };
}

// ---------- Mensagens automáticas (régua de cobrança/renovação) ----------
// AUTO_STAGES, mensagens padrão e autoConfig() agora vivem em email.js (compartilhado
// com o motor de envio). autoConfig é importado no topo deste arquivo.

// Aplica o bônus de indicação ao cliente QUE INDICOU (estende a linha dele).
// Idempotente: não aplica duas vezes. É este o ponto que o Mercado Pago vai
// chamar automaticamente quando o indicado pagar (hoje também dá pra chamar
// manualmente pela aba Indicações).
export async function applyReferralBonus(referralId, actorType = 'system', actorName = 'indicação') {
  const ref = one('SELECT * FROM referrals WHERE id = ?', Number(referralId));
  if (!ref) fail(404, 'Indicação não encontrada.');
  if (ref.bonus_applied) return { already: true };
  const days = intIn(appSettings().referral_bonus_days ?? 15, 0, 3650, 'Dias de bônus');
  if (!days) { run('UPDATE referrals SET bonus_applied = 1 WHERE id = ?', ref.id); return { skipped: true }; }
  let line = cachedLine(ref.referrer_line_id);
  if (!line) { await syncLines({ force: true }); line = cachedLine(ref.referrer_line_id); }
  if (!line || line.trash) fail(404, 'O cliente que indicou não foi encontrado na lista da API.');
  const r = await api('PATCH', `/lines/v2/extend/${line.id}`, { body: { days } });
  const nl = absorbLine(r.data) || (await syncLines({ force: true }), cachedLine(line.id)) || line;
  run('UPDATE referrals SET bonus_applied = 1, reward_days = ? WHERE id = ?', days, ref.id);
  audit({ actorType, actorName, action: 'referral.bonus', line: nl, ok: true, detail: `+${days} dia(s) por indicação (#${ref.id})`, ip: '' });
  return { ok: true, days, newExpDate: nl.expDate };
}

// =============================================================================
export const adminRoutes = {
  // ---------- Autenticação do painel ----------
  'POST /auth/login': async (ctx) => {
    const { username, password } = ctx.body;
    const key = `admin:${ctx.ip}`;
    if (!loginAllowed(key)) fail(429, 'Muitas tentativas. Aguarde 15 minutos.');
    const a = one('SELECT * FROM admins WHERE username = ?', String(username || ''));
    if (!a || !verifyPassword(password || '', a.pass_hash)) {
      loginFailed(key);
      audit({ actorType: 'admin', actorName: String(username || '').slice(0, 60), action: 'auth.login', ok: false, ip: ctx.ip });
      fail(401, 'Usuário ou senha incorretos.');
    }
    loginOk(key);
    ctx.setCookie(sessionCookie('admin', createSession('admin', a.id, ctx.ip), ctx.secure));
    audit({ actorType: 'admin', actorId: a.id, actorName: a.username, action: 'auth.login', ok: true, ip: ctx.ip });
    return { user: { id: a.id, username: a.username } };
  },
  // Primeiro acesso: diz se ainda não há administrador, e cria o primeiro.
  'GET /auth/setup-status': () => ({ needsSetup: !one('SELECT id FROM admins LIMIT 1') }),
  'POST /auth/setup': (ctx) => {
    if (one('SELECT id FROM admins LIMIT 1')) fail(409, 'Já existe um administrador. Use a tela de entrar.');
    const username = str(ctx.body.username, 60, 'Usuário') || 'admin';
    const password = String(ctx.body.password || '');
    if (password.length < 10) fail(400, 'A senha precisa de pelo menos 10 caracteres.');
    const r = run('INSERT INTO admins(username, pass_hash, created_at) VALUES(?,?,?)', username, hashPassword(password), nowIso());
    const id = Number(r.lastInsertRowid);
    ctx.setCookie(sessionCookie('admin', createSession('admin', id, ctx.ip), ctx.secure));
    audit({ actorType: 'admin', actorId: id, actorName: username, action: 'auth.setup', ok: true, ip: ctx.ip });
    return { user: { id, username } };
  },
  'POST /auth/logout': (ctx) => { destroySession(ctx.req, 'admin'); ctx.setCookie(sessionCookie('admin', null, ctx.secure)); return { ok: true }; },
  'GET /auth/me': (ctx) => ({ user: { id: ctx.admin.id, username: ctx.admin.username }, apiConfigured: apiConfigured() }),
  'POST /auth/password': (ctx) => {
    const a = one('SELECT * FROM admins WHERE id = ?', ctx.admin.id);
    if (!verifyPassword(ctx.body.current || '', a.pass_hash)) fail(400, 'Senha atual incorreta.');
    if (String(ctx.body.next || '').length < 10) fail(400, 'A nova senha precisa de pelo menos 10 caracteres.');
    run('UPDATE admins SET pass_hash = ? WHERE id = ?', hashPassword(ctx.body.next), a.id);
    destroySessionsOf('admin', a.id);
    ctx.setCookie(sessionCookie('admin', createSession('admin', a.id, ctx.ip), ctx.secure));
    audit({ actorType: 'admin', actorId: a.id, actorName: a.username, action: 'auth.password', ok: true, ip: ctx.ip });
    return { ok: true };
  },

  // ---------- WhatsApp automático ----------
  'GET /whatsapp': () => waOverview(new URL(emailLinks().portal).origin),
  'GET /whatsapp/unread': () => ({ total: waUnread() }),
  'PUT /whatsapp': (ctx) => {
    waSave(ctx.body || {});
    audit({ actorType: 'admin', actorId: ctx.admin.id, actorName: ctx.adminName, action: 'whatsapp.config', ok: true, ip: ctx.ip });
    return { ok: true };
  },
  'POST /whatsapp/check': () => waCheck(),
  'POST /whatsapp/templates': () => waTemplates(),
  'POST /whatsapp/register': (ctx) => waRegister(ctx.body?.pin),
  'POST /whatsapp/test': (ctx) => waSample(ctx.body?.phone, String(ctx.body?.kind || '')),
  'GET /whatsapp/chat/:key': (ctx) => waChat(ctx.params.key),
  'POST /whatsapp/chat/:key': (ctx) => waReply(ctx.params.key, ctx.body?.text),

  // ---------- Cópia de segurança ----------
  'GET /backup': () => backupStatus(),
  'POST /backup': (ctx) => {
    const key = `backup:${ctx.admin.id}`; const pw = String(ctx.body?.password || '');
    if (!loginAllowed(key)) fail(429, 'Muitas tentativas. Aguarde 15 minutos.');
    if (!verifyPassword(pw, one('SELECT pass_hash FROM admins WHERE id=?', ctx.admin.id).pass_hash)) { loginFailed(key); fail(400, 'Senha do painel incorreta.'); }
    loginOk(key);
    const b = makeBackup(pw);
    audit({ actorType: 'admin', actorId: ctx.admin.id, actorName: ctx.adminName, action: 'backup.download', ok: true, ip: ctx.ip });
    return b;
  },

  // ---------- Visão geral ----------
  // ---------- Financeiro ----------
  'GET /finance': async (ctx) => {
    try { await syncLines(); } catch { /* usa cache */ }
    const q = ctx.query || {};
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    const firstOfMonth = `${today.slice(0, 8)}01`;
    const ok = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
    const fromDate = ok(q.from) ? q.from : firstOfMonth;
    const toDate = ok(q.to) ? q.to : today;
    return { fromDate, toDate, ...financeStats(dayStartIso(fromDate), dayEndIso(toDate)) };
  },

  'GET /dashboard': async (ctx) => {
    let syncError = null;
    try { await syncLines(); } catch (e) { syncError = e.message; }
    const lines = cachedLines();
    const c = (v) => lines.filter(VIEWS[v]).length;
    const d = new Date();
    const ms = new Date(d.getFullYear(), d.getMonth(), 1).toISOString();
    const pm = new Date(d.getFullYear(), d.getMonth() - 1, 1).toISOString();
    const sum = (a, b) => one("SELECT COALESCE(SUM(amount_cents),0) AS s, COUNT(*) AS n FROM payments WHERE status = 'valid' AND paid_at >= ? AND paid_at < ?", a, b);
    const tm = sum(ms, '9999'); const lm = sum(pm, ms);
    return {
      generatedAt: nowIso(), lastSyncAt: lastSyncAt(), syncError,
      counts: { total: c('all'), active: c('active'), blocked: c('blocked'), trials: c('trial'), expired: c('expired'), expiring7: c('expiring7'), expiring48: c('expiring48') },
      revenue: { thisMonthCents: tm.s, thisMonthCount: tm.n, lastMonthCents: lm.s, lastMonthCount: lm.n },
      paidProblems: problemCount(), notices: projectNotices(),
      openTickets: one("SELECT COUNT(*) AS n FROM tickets WHERE status = 'open'").n,
      upcoming: lines.filter(VIEWS.expiring7).sort((a, b) => a.expDate.localeCompare(b.expDate)).slice(0, 8).map(adminView),
      recentActivity: all('SELECT * FROM audit ORDER BY id DESC LIMIT 8'),
    };
  },
  // Minhas assinaturas: o que o dono paga para o projeto funcionar.
  'GET /project-subs': async () => { const usage = await emailUsage({ force: true }); return { ...listSubs(), usage, notices: projectNotices() }; },
  'POST /project-subs': (ctx) => { saveSub(null, ctx.body || {}); return { ok: true }; },
  'PUT /project-subs/:id': (ctx) => { saveSub(ctx.params.id, ctx.body || {}); return { ok: true }; },
  'POST /project-subs/:id/paid': (ctx) => ({ ok: true, due: paidSub(ctx.params.id) }),
  'DELETE /project-subs/:id': (ctx) => { removeSub(ctx.params.id); return { ok: true }; },
  'GET /catalog': () => CAT.catalogSnapshot(),
  'POST /sync': async () => { await syncLines({ force: true }); return { ok: true, lastSyncAt: lastSyncAt(), total: cachedLines().length }; },

  // ---------- Planos de venda (checkout/portal) ----------
  // Contador de visitas do site: online agora + o período escolhido (por dia, ou por hora quando é um dia só).
  'GET /visits': (ctx) => {
    run('DELETE FROM visits WHERE ts < ?', new Date(Date.now() - 90 * 864e5).toISOString()); // limpa > 90 dias
    const p = periodOf(ctx.query);
    const AGG = 'COUNT(DISTINCT visitor) uv, COALESCE(SUM(beat=0),0) pv'; const IN = 'ts >= ? AND ts < ?'; // beat = a aba só continuou aberta
    const nameOf = (x) => (x === '/' ? 'Site de vendas' : x === '/baixar/instalar' ? 'Baixou o aplicativo' : x.startsWith('/baixar') ? 'Página do aplicativo' : x.startsWith('/checkout') ? 'Checkout' : /^\/(app|area-cliente|entrar)/.test(x) ? 'Portal do cliente' : x.startsWith('/renovar') ? 'Página de renovação' : x);
    const got = new Map(all(`SELECT strftime('${p.one ? '%H' : '%Y-%m-%d'}', ts, '-3 hours') k, ${AGG} FROM visits WHERE ${IN} GROUP BY k`, p.since, p.until).map((r) => [r.k, r]));
    const keys = p.one ? Array.from({ length: 24 }, (_, n) => String(n).padStart(2, '0')) : p.days;
    const pages = new Map();
    for (const r of all(`SELECT path, visitor, SUM(beat=0) pv FROM visits WHERE ${IN} GROUP BY path, visitor`, p.since, p.until)) { const n = nameOf(r.path); const c = pages.get(n) || pages.set(n, { name: n, pv: 0, who: new Set() }).get(n); c.pv += r.pv; c.who.add(r.visitor); }
    const t = one(`SELECT ${AGG} FROM visits WHERE ${IN}`, p.since, p.until);
    return {
      from: p.from, to: p.to, one: p.one, today: p.today, firstDay: one("SELECT strftime('%Y-%m-%d', MIN(ts), '-3 hours') d FROM visits").d,
      online: one('SELECT COUNT(DISTINCT visitor) c FROM visits WHERE ts >= ?', new Date(Date.now() - 5 * 60000).toISOString()).c,
      uniques: t.uv, views: t.pv,
      series: keys.map((k) => ({ k, uv: got.get(k)?.uv || 0, pv: got.get(k)?.pv || 0 })),
      byPath: [...pages.values()].map((c) => ({ name: c.name, pv: c.pv, uv: c.who.size })).sort((a, b) => b.uv - a.uv || b.pv - a.pv).slice(0, 10),
    };
  },
  // Funil de vendas: até onde cada pessoa foi.
  'GET /funnel': (ctx) => funnelReport(ctx.query.days ? Number(ctx.query.days) || 30 : periodOf(ctx.query), String(ctx.query.step || '')),
  'GET /funnel/clicks': (ctx) => ({ items: clicksOf(ctx.query.v) }),
  // Promoção com preço escolhido: uma pessoa, um grupo ou alguém fora da lista.
  'GET /promo': (ctx) => ({ ...(ctx.query.who ? promoInfo(ctx.query) : {}), groups: PROMO_GROUPS, history: ctx.query.who ? undefined : promoHistory(), mailOn: emailConfig().enabled,
    plans: all('SELECT id, name, days, price_cents FROM sale_plans WHERE active=1 AND is_test=0 AND price_cents>0 ORDER BY sort, id').map((p) => ({ id: p.id, name: p.name, period: periodName(p.days), cents: p.price_cents })) }),
  'GET /promo/people': (ctx) => ({ items: promoPeople(String(ctx.query.group || '')) }),
  // Cria os links (até 50 por vez). Enviar é outro passo: e-mail abaixo, WhatsApp no aparelho do dono.
  'POST /promo': (ctx) => {
    const b = ctx.body || {}; const origin = new URL(emailLinks().portal).origin; const list = Array.isArray(b.people) ? b.people.slice(0, 50) : null;
    const items = list ? list.map((who) => { try { return { who, ...createPromo({ ...b, who }, origin) }; } catch (e) { if (list.length === 1 || /preço|plano/i.test(e.message)) throw e; return { who, error: e.message }; } }) : [createPromo(b, origin)];
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'promo.link', ok: true, detail: `R$ ${(Number(b.cents) / 100).toFixed(2)} · ${items.length} pessoa(s)`, ip: ctx.ip });
    return { items };
  },
  'POST /promo/email': (ctx) => mailPromo(ctx.body?.token, new URL(emailLinks().portal).origin),
  'POST /promo/whatsapp': (ctx) => { waSent(ctx.body?.token); return { ok: true }; },
  // Zera o contador de visitas do site (ex.: limpar visitas de teste).
  'POST /visits/reset': (ctx) => {
    const n = run('DELETE FROM visits').changes; resetFunnel();
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'visits.reset', ok: true, ip: ctx.ip });
    return { ok: true, removed: n };
  },
  // Testes grátis: quantos IPs já usaram, limite configurável, e botão para liberar todos.
  'GET /trial-repeats': async (ctx) => { await syncLines().catch(() => {}); const d = repeatReport(ctx.query.q);
    for (const g of d.items) { const x = g.sure && g.first ? g.first : g.attempts[0]; g.waPhone = x.phone || ''; g.waText = repeatWaText(x.name, g.sure); g.emailAt = g.first?.ft ? one("SELECT sent_at FROM email_log WHERE line_id=0 AND stage='trial_repeat' AND ref=?", `ft${g.first.ft}`)?.sent_at || null : null; }
    return { ...d, wa: repeatWaConfig(), emailOn: trialConfig().enabled && trialConfig().stages.find((x) => x.key === 'trial_repeat').enabled };
  },
  'POST /trial-repeats/called': (ctx) => { markCalled(ctx.body?.key || fail(400, 'Pessoa não encontrada.')); return { ok: true }; },
  'PUT /trial-repeats/message': (ctx) => { const m = str(ctx.body?.message, 1000, 'Mensagem') || ''; setSetting('automsg', { ...(getSetting('automsg', {}) || {}), repeat_wa: m }); return repeatWaConfig(); },
  'GET /free-trials': (ctx) => {
    const s = appSettings();
    // Diagnóstico: o IP que o sistema enxerga para QUEM está no painel agora.
    // Se aparecer um IP de servidor (igual para todo mundo), o limite não funciona.
    const det = resolveClientIp(ctx.req);
    return {
      yourIp: det.ip, yourKey: trialKey(det.ip), ipSource: det.source,
      count: (one("SELECT COUNT(*) c FROM free_trials WHERE username != ''") || {}).c || 0,
      maxPerIp: Math.max(1, Number(s.free_trial_max_per_ip) || 1),
      windowDays: Math.max(0, Number(s.free_trial_window_days ?? 30)),
    };
  },
  'PUT /free-trials/config': (ctx) => {
    const b = ctx.body || {};
    const maxPerIp = intIn(b.maxPerIp ?? 1, 1, 50, 'Máximo por IP');
    const windowDays = intIn(b.windowDays ?? 30, 0, 365, 'Período (dias)');
    setSetting('app', { ...appSettings(), free_trial_max_per_ip: maxPerIp, free_trial_window_days: windowDays });
    return { maxPerIp, windowDays };
  },
  'POST /free-trials/reset': (ctx) => {
    const n = run('DELETE FROM free_trials').changes;
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'free_trials.reset', ok: true, ip: ctx.ip });
    return { ok: true, removed: n };
  },
  // Diagnóstico do checkout: últimos pedidos com status e motivo. Permite ver o que
  // aconteceu após cada pagamento SEM precisar comprar de novo.
  'GET /checkout-orders': async (ctx) => {
    await syncLines().catch(() => {});
    const resultOf = (o) => { try { return JSON.parse(open(o.result) || '{}') || {}; } catch { return {}; } };
    const lines = cachedLines();
    const byId = new Map(lines.map((l) => [l.id, l])); const byUser = new Map(lines.map((l) => [l.username, l]));
    // Os que precisam de atenção vêm primeiro, mesmo que sejam antigos.
    const bad = "status IN ('error','manual','mismatch')";
    // De onde veio (TV, app do celular ou site) e o tipo. Os com problema aparecem sempre, à parte.
    const ORIGIN = "CASE WHEN COALESCE(tv_platform, '')!='' THEN 'tv' WHEN from_app=1 THEN 'app' ELSE 'site' END";
    const KIND = { pagos: "amount_cents>0 AND status IN ('fulfilled','resolved')", testes: "amount_cents=0 AND status IN ('test_fulfilled','fulfilled','resolved')", espera: "status IN ('pending','processing')" };
    const kind = KIND[ctx.query.tipo] || '1=1'; const origin = ['tv', 'app', 'site'].includes(ctx.query.origem) ? ctx.query.origem : '';
    const limit = Math.min(400, Math.max(40, Number(ctx.query.limite) || 40));
    const counts = { todos: 0, site: 0, tv: 0, app: 0 };
    for (const r of all(`SELECT ${ORIGIN} o, COUNT(*) n FROM checkout_orders WHERE NOT (${bad}) AND ${kind} GROUP BY 1`)) { counts[r.o] = r.n; counts.todos += r.n; }
    const good = all(`SELECT * FROM checkout_orders WHERE NOT (${bad}) AND ${kind} ${origin ? `AND ${ORIGIN}='${origin}'` : ''} ORDER BY id DESC LIMIT ${limit + 1}`);
    const more = good.length > limit;
    const rows = [...all(`SELECT * FROM checkout_orders WHERE ${bad} ORDER BY id DESC LIMIT 40`), ...good.slice(0, limit)];
    const from = attributor(); const waSent = waSentMap();
    const jobs = all("SELECT * FROM extend_jobs WHERE status IN ('error','review') ORDER BY created_at DESC LIMIT 40").map((j) => {
      const l = byId.get(j.line_id);
      return { key: j.key, source: j.source, status: j.status, days: j.days, note: j.note, nextAt: j.next_at, amountCents: j.amount_cents, createdAt: j.created_at, customerId: l?.id || null, name: l ? adminView(l).profile.name || l.username : j.email || 'Cliente' };
    });
    // Quem veio do app do celular (lista inteira, não só os 40 últimos).
    const app = appOrders(); const monthAgo = new Date(Date.now() - 30 * 86400_000).toISOString();
    const sold = app.filter((o) => o.amount_cents > 0); const last = sold.filter((o) => o.created_at >= monthAgo);
    const appSales = { total: sold.length, trials: app.length - sold.length, news: last.filter((o) => o.type !== 'renew').length, renews: last.filter((o) => o.type === 'renew').length,
      cents: last.reduce((a, o) => a + o.amount_cents, 0),
      items: app.slice(0, 100).map((o) => { const u = o.result ? resultOf(o).username : null; const l = byUser.get(u) || byId.get(o.line_id) || null; const p = l ? adminView(l).profile : {};
        return { customerId: l?.id ?? null, username: l?.username || u || null, name: o.payer_name || p.name || null, phone: o.payer_whatsapp || p.phone || null, planName: o.plan_name, amountCents: o.amount_cents, type: o.type, at: o.paid_at || o.created_at }; }) };
    return { jobs, appSales, counts, more, items: rows.map((o) => {
      const res = o.result ? resultOf(o) : {};
      // Ficha do cliente: pelo usuário criado ou, na renovação, pela conta do pedido.
      const l = byUser.get(res.username) || byId.get(o.line_id) || null;
      const p = l ? adminView(l).profile : {};
      return {
      customerId: l?.id ?? null, isTrial: l ? !!l.isTrial : null, username: l?.username || res.username || null,
      email: o.payer_email || p.email || null, phone: o.payer_whatsapp || p.phone || l?.whatsapp || null,
      waText: orderText(o, { line: l, result: res, name: o.payer_name || p.name }), waSentAt: waSent.get(o.ref) || null,
      fromEmail: from(o), retryAt: o.status === 'error' ? o.retry_at : null,
      ref: o.ref, type: o.type, planName: o.plan_name, amountCents: o.amount_cents,
      status: o.status, mpStatus: o.mp_status, hasPayment: !!o.mp_payment_id, mode: o.mode,
      tv: o.tv_platform ? platformName(o.tv_platform) : null, fromApp: !!o.from_app, attention: ['error', 'manual', 'mismatch'].includes(o.status),
      payer: o.payer_name || p.name || null, note: res.note || null, createdAt: o.created_at, updatedAt: o.updated_at,
    }; }) };
  },
  // Reprocessa um pedido pago que ficou preso (consulta o MP e tenta liberar de novo).
  'POST /checkout-orders/:ref/reprocess': async (ctx) => {
    const order = orderByRef(ctx.params.ref) || fail(404, 'Pedido não encontrado.');
    let payment;
    try { payment = await approvedPayment(order); }
    catch (e) { return { ok: false, message: `Erro ao consultar o pagamento no banco: ${e.message}`, status: order.status }; }
    if (!payment) return { ok: false, message: 'O banco não mostra este pedido como pago.', status: order.status };
    const after = await fulfillOrder(order, payment, { force: true });
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'order.reprocess', ok: after.status !== 'error', detail: order.ref, ip: ctx.ip });
    let note = null; try { if (after.result) { const r = JSON.parse(open(after.result) || '{}'); note = r.note || (r.username ? `Conta: ${r.username}` : null); } } catch { /* ignora */ }
    return { ok: ['fulfilled', 'test_fulfilled'].includes(after.status), status: after.status, note, message: `Status agora: ${after.status}` };
  },
  // Textos prontos do WhatsApp (pagamento aprovado, renovação e teste).
  'GET /order-wa/messages': () => waMessages(),
  'PUT /order-wa/messages': (ctx) => {
    const text = str(ctx.body?.text, 2000, 'Mensagem') || '';
    if (!saveWaMessage(String(ctx.body?.kind || ''), text)) fail(400, 'Mensagem desconhecida.');
    return waMessages();
  },
  // Abriu o WhatsApp com a mensagem pronta deste pedido.
  'POST /checkout-orders/:ref/wa-sent': (ctx) => {
    const o = orderByRef(ctx.params.ref) || fail(404, 'Pedido não encontrado.');
    markWaSent(o.ref);
    return { ok: true };
  },
  // Resolvido à mão: para as tentativas automáticas e tira o aviso.
  'POST /checkout-orders/:ref/resolved': (ctx) => {
    const o = orderByRef(ctx.params.ref) || fail(404, 'Pedido não encontrado.');
    if (!['error', 'manual', 'mismatch'].includes(o.status)) fail(400, 'Este pedido não está com problema.');
    run("UPDATE checkout_orders SET status='resolved', retry_at=NULL, updated_at=? WHERE id=?", nowIso(), o.id);
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'order.resolved', ok: true, detail: o.ref, ip: ctx.ip });
    return { ok: true };
  },
  'POST /extend-jobs/:key/retry': async (ctx) => {
    const j = jobByKey(ctx.params.key) || fail(404, 'Não encontrado.');
    if (!['error', 'review'].includes(j.status) || !(j.days > 0)) fail(400, 'Não há renovação para aplicar aqui.');
    const r = await runJob(j.key, { force: true });
    return { ok: r.status === 'done', message: r.status === 'done' ? 'Renovado.' : r.note || 'Não foi possível agora.' };
  },
  'POST /extend-jobs/:key/resolved': (ctx) => {
    const j = jobByKey(ctx.params.key) || fail(404, 'Não encontrado.');
    run("UPDATE extend_jobs SET status='resolved', next_at=NULL, updated_at=? WHERE key=? AND status IN ('error','review')", nowIso(), j.key);
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'order.resolved', ok: true, detail: j.key, ip: ctx.ip });
    return { ok: true };
  },
  'GET /emails-sent': async (ctx) => { await syncLines().catch(() => {}); return { ...emailHistory(ctx.query), track: trackStatus() }; },
  // Capa do site (carrossel do topo).
  'GET /site-cover': () => getCover(),
  'POST /site-images': (ctx) => saveImage(ctx.body?.data),
  'PUT /site-cover': (ctx) => { const r = setCover(ctx.body); audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'site.cover', ok: true, detail: Object.keys(ctx.body).join(', '), ip: ctx.ip }); return r; },
  'POST /site-cover/reset': (ctx) => { const r = resetCover(String(ctx.body?.part || '')); audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'site.cover', ok: true, detail: 'voltou para a original', ip: ctx.ip }); return r; },
  'POST /emails-sent/sync': () => syncDeliveries(),
  'PUT /emails-sent/key': async (ctx) => { const r = await saveReadKey(ctx.body?.key); audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'email_key.read', ok: true, ip: ctx.ip }); return r; },
  'GET /email-conversions': async (ctx) => { await syncLines().catch(() => {}); return conversionReport(Math.max(0, Math.min(3650, Number(ctx.query.days ?? 30) || 0))); },
  'GET /plans': () => ({
    items: all('SELECT * FROM sale_plans ORDER BY sort, id').map(planView),
    packages: CAT.COMBINED_PACKAGES.map((c) => ({ key: c.key, name: c.name, group: c.group })),
    supplierPlans: CAT.PLANS.map((p) => ({ id: p.id, name: p.name })),
  }),
  'POST /plans': (ctx) => {
    const p = planInput(ctx.body);
    const r = run(`INSERT INTO sale_plans(name, price_cents, old_price_cents, days, screens, is_test, badge, features, supplier_plan_id, package_key, active, welcome_msg, welcome_subject, image, sort, created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    p.name, p.price_cents, p.old_price_cents, p.days, p.screens, p.is_test, p.badge, p.features, p.supplier_plan_id, p.package_key, p.active, p.welcome_msg, p.welcome_subject, p.image, p.sort, nowIso());
    return { plan: planView(one('SELECT * FROM sale_plans WHERE id = ?', r.lastInsertRowid)) };
  },
  'PUT /plans/:id': (ctx) => {
    const id = Number(ctx.params.id);
    if (!one('SELECT id FROM sale_plans WHERE id = ?', id)) fail(404, 'Plano não encontrado.');
    const p = planInput(ctx.body);
    run(`UPDATE sale_plans SET name=?, price_cents=?, old_price_cents=?, days=?, screens=?, is_test=?, badge=?, features=?, supplier_plan_id=?, package_key=?, active=?, welcome_msg=?, welcome_subject=?, image=?, sort=? WHERE id=?`,
      p.name, p.price_cents, p.old_price_cents, p.days, p.screens, p.is_test, p.badge, p.features, p.supplier_plan_id, p.package_key, p.active, p.welcome_msg, p.welcome_subject, p.image, p.sort, id);
    return { plan: planView(one('SELECT * FROM sale_plans WHERE id = ?', id)) };
  },
  'DELETE /plans/:id': (ctx) => {
    const id = Number(ctx.params.id);
    run('DELETE FROM sale_plans WHERE id = ?', id);
    return { ok: true };
  },

  // ---------- Promoções / mensagens (lista um grupo com WhatsApp e e-mail) ----------
  'GET /broadcast': (ctx) => {
    const view = ctx.query.view && VIEWS[ctx.query.view] ? ctx.query.view : 'expired';
    // Filtro opcional por data de vencimento (from/to no formato AAAA-MM-DD).
    const from = ctx.query.from ? Date.parse(`${ctx.query.from}T00:00:00`) : null;
    const to = ctx.query.to ? Date.parse(`${ctx.query.to}T23:59:59`) : null;
    let lines = cachedLines().filter(VIEWS[view]);
    if (from || to) {
      lines = lines.filter((l) => {
        const t = l.expDate ? Date.parse(l.expDate) : NaN;
        if (Number.isNaN(t)) return false;
        if (from && t < from) return false;
        if (to && t > to) return false;
        return true;
      });
    }
    const items = lines.map((l) => {
      const p = profileOf(l.id);
      return { id: l.id, name: p.name || l.username, username: l.username, whatsapp: l.whatsapp || '', email: p.email || '', daysLeft: daysLeft(l), expDate: l.expDate || null, createdAt: l.createdAt || null, planName: l.planName || '' };
    });
    return { view, total: items.length, withWhatsapp: items.filter((x) => x.whatsapp).length, withEmail: items.filter((x) => x.email).length, items };
  },

  // ---------- Cupons de desconto ----------
  'GET /coupons': () => ({ items: all('SELECT * FROM coupons ORDER BY id DESC').map(couponView) }),
  'POST /coupons': (ctx) => {
    const c = couponInput(ctx.body);
    if (one('SELECT id FROM coupons WHERE UPPER(code) = ?', c.code)) fail(400, 'Já existe um cupom com esse código.');
    const r = run('INSERT INTO coupons(code, type, value, active, max_uses, used_count, expires_at, scope, valid_days, first_only, bonus_days, renew_only, once, created_at) VALUES(?,?,?,?,?,0,?,?,?,?,?,?,?,?)',
      c.code, c.type, c.value, c.active, c.max_uses, c.expires_at, c.scope, c.valid_days, c.first_only, c.bonus_days, c.renew_only, c.once, nowIso());
    return { coupon: couponView(one('SELECT * FROM coupons WHERE id = ?', r.lastInsertRowid)) };
  },
  'PUT /coupons/:id': (ctx) => {
    const id = Number(ctx.params.id);
    if (!one('SELECT id FROM coupons WHERE id = ?', id)) fail(404, 'Cupom não encontrado.');
    const c = couponInput(ctx.body);
    const clash = one('SELECT id FROM coupons WHERE UPPER(code) = ? AND id <> ?', c.code, id);
    if (clash) fail(400, 'Já existe um cupom com esse código.');
    run('UPDATE coupons SET code=?, type=?, value=?, active=?, max_uses=?, expires_at=?, scope=?, valid_days=?, first_only=?, bonus_days=?, renew_only=?, once=? WHERE id=?',
      c.code, c.type, c.value, c.active, c.max_uses, c.expires_at, c.scope, c.valid_days, c.first_only, c.bonus_days, c.renew_only, c.once, id);
    return { coupon: couponView(one('SELECT * FROM coupons WHERE id = ?', id)) };
  },
  'DELETE /coupons/:id': (ctx) => { run('DELETE FROM coupons WHERE id = ?', Number(ctx.params.id)); return { ok: true }; },

  // ---------- Indicações (indique e ganhe) ----------
  'GET /referrals': () => {
    const rows = all('SELECT * FROM referrals ORDER BY id DESC');
    const items = rows.map((r) => {
      const l = cachedLine(r.referrer_line_id);
      return {
        id: r.id, code: r.code, referrerName: l ? (profileOf(l.id).name || l.username) : `#${r.referrer_line_id}`,
        referrerId: r.referrer_line_id, referredLabel: r.referred_label || '', status: r.status,
        rewardDays: r.reward_days || 0, bonusApplied: Boolean(r.bonus_applied), createdAt: r.created_at, confirmedAt: r.confirmed_at,
      };
    });
    // Ranking simples: quem mais indicou (confirmadas)
    const byRef = {};
    for (const r of rows) if (r.status === 'confirmed') byRef[r.referrer_line_id] = (byRef[r.referrer_line_id] || 0) + 1;
    return { items, totalConfirmed: rows.filter((r) => r.status === 'confirmed').length };
  },
  // Registra uma indicação. Aceita o código do indicador OU o usuário dele.
  'POST /referrals': (ctx) => {
    const b = ctx.body || {};
    let code = str(b.code, 20, 'Código')?.toUpperCase();
    let refLine = null;
    if (code) { const rc = one('SELECT line_id FROM referral_codes WHERE code = ?', code); if (rc) refLine = rc.line_id; }
    if (!refLine && b.referrerUsername) {
      const l = cachedLineByUsername(String(b.referrerUsername).trim());
      if (l) { refLine = l.id; const rc = one('SELECT code FROM referral_codes WHERE line_id = ?', l.id); code = rc ? rc.code : ('WAPP' + Math.random().toString(36).slice(2, 7).toUpperCase()); if (!rc) run('INSERT INTO referral_codes(line_id, code, created_at) VALUES(?,?,?)', l.id, code, nowIso()); }
    }
    if (!refLine) fail(400, 'Indicador não encontrado. Informe o código de indicação ou o usuário do cliente que indicou.');
    const label = str(b.referred_label, 80, 'Indicado') || '';
    const days = intIn(b.reward_days ?? 0, 0, 3650, 'Dias de bônus');
    const r = run('INSERT INTO referrals(referrer_line_id, code, referred_label, status, reward_days, created_at, confirmed_at) VALUES(?,?,?,?,?,?,?)',
      refLine, code, label, 'confirmed', days, nowIso(), nowIso());
    return { referral: one('SELECT * FROM referrals WHERE id = ?', r.lastInsertRowid) };
  },
  // Aplica (ou reaplica) o bônus de dias ao cliente que indicou. Idempotente.
  'POST /referrals/:id/bonus': async (ctx) => {
    const r = await applyReferralBonus(ctx.params.id, 'admin', ctx.adminName || 'admin');
    if (r.already) fail(400, 'O bônus desta indicação já foi aplicado.');
    const ref = one('SELECT * FROM referrals WHERE id = ?', Number(ctx.params.id));
    return { ok: true, result: r, referral: ref };
  },
  'DELETE /referrals/:id': (ctx) => { run('DELETE FROM referrals WHERE id = ?', Number(ctx.params.id)); return { ok: true }; },

  // ---------- Logo + TVs dos apps de ativação (indexadas pelo código do app) ----------
  'GET /app-logos': () => ({ logos: appSettings().app_logos || {}, tvs: appSettings().app_tvs || {}, tutorials: appSettings().app_tutorials || {} }),
  'PUT /app-logos': (ctx) => {
    const okLogo = (s) => { const v = String(s || ''); return /^data:image\/(png|jpeg|jpg|webp|gif);base64,/.test(v) && v.length < 600000 ? v : ''; };
    const inLogos = ctx.body?.logos && typeof ctx.body.logos === 'object' ? ctx.body.logos : {};
    const inTvs = ctx.body?.tvs && typeof ctx.body.tvs === 'object' ? ctx.body.tvs : {};
    const inTut = ctx.body?.tutorials && typeof ctx.body.tutorials === 'object' ? ctx.body.tutorials : {};
    const logos = {}; const tvs = {}; const tutorials = {};
    for (const [code, val] of Object.entries(inLogos).slice(0, 100)) {
      const c = str(code, 60, 'Código'); const v = okLogo(val);
      if (c && v) logos[c] = v;
    }
    for (const [code, val] of Object.entries(inTvs).slice(0, 100)) {
      const c = str(code, 60, 'Código'); const v = str(val, 200, 'TVs');
      if (c && v) tvs[c] = v;
    }
    for (const [code, val] of Object.entries(inTut).slice(0, 100)) {
      const c = str(code, 60, 'Código'); const v = str(val, 3000, 'Tutorial');
      if (c && v) tutorials[c] = v;
    }
    setSetting('app', { ...appSettings(), app_logos: logos, app_tvs: tvs, app_tutorials: tutorials });
    return { logos, tvs, tutorials };
  },

  // ---------- Apps recomendados do portal ----------
  'GET /portal-apps': () => ({ items: appSettings().portal_apps || [] }),
  'PUT /portal-apps': (ctx) => {
    const list = Array.isArray(ctx.body?.items) ? ctx.body.items : [];
    const okLogo = (s) => { const v = String(s || ''); return /^data:image\/(png|jpeg|jpg|webp|gif);base64,/.test(v) && v.length < 200000 ? v : ''; };
    const items = list.slice(0, 40).map((x) => ({
      name: str(x.name, 80, 'Nome') || '',
      description: str(x.description, 2000, 'Explicação') || '',
      tvs: str(x.tvs, 200, 'TVs') || '',
      logo: okLogo(x.logo),
    })).filter((x) => x.name);
    const next = { ...appSettings(), portal_apps: items };
    setSetting('app', next);
    return { items };
  },

  // ---------- Mensagens automáticas ----------
  'GET /automessages': () => autoConfig(),
  'PUT /automessages': (ctx) => {
    const b = ctx.body || {};
    const cur = autoConfig();
    const rawPrev = getSetting('automsg', {}) || {};
    const stages = {};
    for (const s of cur.stages) {
      const inc = (b.stages && b.stages[s.key]) || {};
      stages[s.key] = {
        enabled: inc.enabled !== undefined ? Boolean(inc.enabled) : s.enabled,
        channels: Array.isArray(inc.channels) ? inc.channels.filter((c) => c === 'email' || c === 'whatsapp') : s.channels,
        subject: typeof inc.subject === 'string' ? str(inc.subject, 160, 'Assunto') : s.subject,
        message: typeof inc.message === 'string' ? str(inc.message, 1000, 'Mensagem') : s.message,
        ...(s.couponSlots ? { coupons: Array.isArray(inc.coupons) ? inc.coupons.map((c) => (str(c, 40, 'Cupom') || '').toUpperCase()).filter(Boolean).slice(0, 2) : s.coupons } : {}),
      };
    }
    const next = {
      ...rawPrev, // preserva o que não é desta tela (mensagens do teste, reconquista…)
      email_enabled: b.emailEnabled !== undefined ? Boolean(b.emailEnabled) : !!rawPrev.email_enabled,
      senderWhatsapp: b.senderWhatsapp === undefined ? (rawPrev.senderWhatsapp ?? '') : str(b.senderWhatsapp, 30, 'Número') || '',
      senderEmail: b.senderEmail === undefined ? (rawPrev.senderEmail ?? '') : str(b.senderEmail, 120, 'E-mail') || '',
      senderName: b.senderName === undefined ? (rawPrev.senderName ?? '') : str(b.senderName, 60, 'Nome do remetente') || 'Wapp TV',
      sender_purchase: b.senderPurchase === undefined ? (rawPrev.sender_purchase ?? '') : str(b.senderPurchase, 120, 'Remetente de compra') || 'contato@wapptv.tv',
      sender_renewal: b.senderRenewal === undefined ? (rawPrev.sender_renewal ?? '') : str(b.senderRenewal, 120, 'Remetente de renovação') || 'assinaturas@wapptv.tv',
      support_email: b.supportEmail === undefined ? (rawPrev.support_email ?? '') : str(b.supportEmail, 120, 'E-mail de suporte') || 'support@wapptv.tv',
      play_store_url: b.playStoreUrl === undefined ? (rawPrev.play_store_url ?? '') : str(b.playStoreUrl, 300, 'Link da Play Store') || '',
      throttlePerMinute: intIn(b.throttlePerMinute ?? cur.throttlePerMinute, 1, 300, 'Limite por minuto'),
      throttleSeconds: intIn(b.throttleSeconds ?? cur.throttleSeconds, 1, 120, 'Intervalo'),
      // Mensagem de COMPRA fica noutra aba; preservamos o que já estava salvo.
      welcome_enabled: rawPrev.welcome_enabled,
      welcome_subject: rawPrev.welcome_subject,
      welcome_msg: rawPrev.welcome_msg,
      stages,
    };
    // Chave do Resend: guardada CRIPTOGRAFADA; só muda se vier uma nova; nunca é devolvida.
    if (typeof b.resendKey === 'string' && b.resendKey.trim()) next.resend_key_enc = seal(b.resendKey.trim());
    else if (!b.clearResendKey && rawPrev.resend_key_enc) next.resend_key_enc = rawPrev.resend_key_enc;
    else delete next.resend_key_enc;
    setSetting('automsg', next);
    return autoConfig();
  },
  // Links usados SÓ nos e-mails (independentes dos links do app).
  'GET /email-links': () => emailLinks(),
  // Tela "Visão geral": mapa de todos os e-mails, prévia e envio de exemplo.
  'GET /emails': () => emailMap(),
  'GET /emails/sample': (ctx) => { const m = sampleEmail(String(ctx.query.key || '')); if (!m) fail(404, 'E-mail não encontrado.'); return { subject: m.subject, from: m.from, html: m.html }; },
  'POST /emails/test': async (ctx) => {
    const to = str(ctx.body?.to, 160, 'E-mail') || fail(400, 'Informe um e-mail para o teste.');
    const r = await sendSample(String(ctx.body?.key || ''), to);
    if (!r.ok) fail(400, r.reason || 'Não foi possível enviar (confira a chave do Resend, o remetente e se o domínio está verificado).');
    return { ok: true };
  },
  'PUT /email-links': (ctx) => {
    const b = ctx.body || {};
    const links = {};
    for (const [k, label] of [['checkout', 'Link de assinar'], ['renew', 'Link de renovar'], ['portal', 'Link do portal']]) {
      const v = String(b[k] || '').trim().slice(0, 500);
      if (v) { try { if (!/^https?:$/.test(new URL(v).protocol)) throw 0; } catch { fail(400, `${label} inválido. Use http:// ou https://`); } }
      links[k] = v;
    }
    const wa = String(b.whatsapp || '').replace(/\D/g, '');
    if (wa && (!/^\d{10,15}$/.test(wa) || /^0+$/.test(wa))) fail(400, 'WhatsApp inválido. Use o número com DDI, ex.: +5585999999999.');
    links.whatsapp = wa ? `+${wa}` : '';
    setSetting('automsg', { ...(getSetting('automsg', {}) || {}), links });
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'email_links.update', ok: true, ip: ctx.ip });
    return emailLinks();
  },
  'POST /automessages/test': async (ctx) => {
    const to = str(ctx.body?.to, 160, 'E-mail') || fail(400, 'Informe um e-mail para o teste.');
    const r = await sendTestEmail(to);
    if (!r.ok) fail(400, r.reason || 'Não foi possível enviar (confira a chave do Resend, o remetente e se o domínio está verificado).');
    return { ok: true, id: r.id };
  },

  // ---------- Mensagem de COMPRA (boas-vindas) — separada da régua de renovação ----------
  'GET /compra-message': () => {
    const wc = welcomeConfig();
    return { ...wc, defaultMessage: WELCOME_DEFAULT_MSG, defaultSubject: WELCOME_DEFAULT_SUBJECT };
  },
  'PUT /compra-message': (ctx) => {
    const b = ctx.body || {};
    const prev = getSetting('automsg', {}) || {};
    const next = { ...prev };
    next.welcome_enabled = b.enabled !== undefined ? Boolean(b.enabled) : (prev.welcome_enabled !== false);
    next.welcome_subject = str(b.subject, 160, 'Assunto') || '';
    next.welcome_wa = true; // a partir daqui vale o texto como foi salvo
    next.welcome_msg = str(b.message, 2000, 'Mensagem') || '';
    setSetting('automsg', next);
    const wc = welcomeConfig();
    return { ...wc, defaultMessage: WELCOME_DEFAULT_MSG, defaultSubject: WELCOME_DEFAULT_SUBJECT };
  },
  // ---------- Mensagem do TESTE grátis (enviada na hora em que o teste é criado) ----------
  'GET /trial-welcome': () => ({ ...trialWelcomeConfig(), defaultMessage: TRIAL_WELCOME_DEFAULT_MSG, defaultSubject: TRIAL_WELCOME_DEFAULT_SUBJECT }),
  'PUT /trial-welcome': (ctx) => {
    const b = ctx.body || {};
    const prev = getSetting('automsg', {}) || {};
    setSetting('automsg', { ...prev,
      trial_welcome_enabled: b.enabled !== undefined ? Boolean(b.enabled) : (prev.trial_welcome_enabled !== false),
      trial_welcome_subject: str(b.subject, 160, 'Assunto') || '',
      trial_welcome_wa: true, // a partir daqui vale o texto como foi salvo
      trial_welcome_msg: str(b.message, 2000, 'Mensagem') || '' });
    return { ...trialWelcomeConfig(), defaultMessage: TRIAL_WELCOME_DEFAULT_MSG, defaultSubject: TRIAL_WELCOME_DEFAULT_SUBJECT };
  },
  'POST /trial-welcome/test': async (ctx) => {
    const to = str(ctx.body?.to, 160, 'E-mail') || fail(400, 'Informe um e-mail para o teste.');
    const r = await sendTestEmail(to, typeof ctx.body?.message === 'string' ? ctx.body.message : undefined, { trial: true });
    if (!r.ok) fail(400, r.reason || 'Não foi possível enviar (confira a chave do Resend, o remetente e se o domínio está verificado).');
    return { ok: true, id: r.id };
  },
  'POST /compra-message/test': async (ctx) => {
    const to = str(ctx.body?.to, 160, 'E-mail') || fail(400, 'Informe um e-mail para o teste.');
    const r = await sendTestEmail(to, typeof ctx.body?.message === 'string' ? ctx.body.message : undefined);
    if (!r.ok) fail(400, r.reason || 'Não foi possível enviar (confira a chave do Resend, o remetente e se o domínio está verificado).');
    return { ok: true, id: r.id };
  },

  // ---------- Mensagens para quem fez SÓ O TESTE grátis (reconquista) ----------
  'GET /trial-messages': () => {
    const cfg = trialConfig();
    return { ...cfg, catchup: catchupList().items.length, defaults: TRIAL_STAGES.map((s) => ({ key: s.key, label: s.label, subject: TRIAL_DEFAULT_SUBJECT[s.key], message: TRIAL_DEFAULT_MSG[s.key] })) };
  },
  'PUT /trial-messages': (ctx) => {
    const b = ctx.body || {};
    const prev = getSetting('automsg', {}) || {};
    const stages = {};
    const inStages = (b.stages && typeof b.stages === 'object') ? b.stages : {};
    for (const st of TRIAL_STAGES) {
      const v = inStages[st.key] || {};
      stages[st.key] = { enabled: v.enabled !== false, subject: str(v.subject, 160, 'Assunto') || '', message: str(v.message, 2000, 'Mensagem') || '', coupon: (str(v.coupon, 40, 'Cupom') || '').toUpperCase() };
    }
    setSetting('automsg', { ...prev, trial_enabled: b.enabled === true, trial_stages: stages });
    const cfg = trialConfig();
    return { ...cfg, catchup: catchupList().items.length, defaults: TRIAL_STAGES.map((s) => ({ key: s.key, label: s.label, subject: TRIAL_DEFAULT_SUBJECT[s.key], message: TRIAL_DEFAULT_MSG[s.key] })) };
  },
  'GET /cart-message': () => cartConfig(),
  'PUT /cart-message': (ctx) => {
    const b = ctx.body || {}; const prev = getSetting('automsg', {}) || {};
    setSetting('automsg', { ...prev, cart: { enabled: b.enabled !== false, coupon: (str(Array.isArray(b.coupons) ? b.coupons[0] : '', 40, 'Cupom') || '').toUpperCase(), subject: str(b.subject, 160, 'Assunto') || '', message: str(b.message, 2000, 'Mensagem') || '' } });
    return cartConfig();
  },
  'GET /renew-message': () => renewConfig(),
  'PUT /renew-message': (ctx) => {
    const b = ctx.body || {}; const prev = getSetting('automsg', {}) || {};
    setSetting('automsg', { ...prev, renew1h: { enabled: b.enabled !== false, subject: str(b.subject, 160, 'Assunto') || '', message: str(b.message, 2000, 'Mensagem') || '' } });
    return renewConfig();
  },
  'GET /invite-message': () => inviteConfig(),
  'PUT /invite-message': (ctx) => {
    const b = ctx.body || {}; const prev = getSetting('automsg', {}) || {};
    setSetting('automsg', { ...prev, referral_invite: { enabled: b.enabled !== false, subject: str(b.subject, 160, 'Assunto') || '', message: str(b.message, 2000, 'Mensagem') || '' } });
    return inviteConfig();
  },
  // Cupom do 7º dia para quem fez o teste há mais tempo (só quando o dono clicar).
  'POST /trial-messages/catchup': async (ctx) => {
    const r = await sendCatchup();
    if (!r.ok) fail(400, r.reason);
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'trial_coupon.catchup', ok: true, detail: `${r.sent} enviados`, ip: ctx.ip });
    return r;
  },
  'POST /trial-messages/test': async (ctx) => {
    const to = str(ctx.body?.to, 160, 'E-mail') || fail(400, 'Informe um e-mail para o teste.');
    const r = await sendTrialTestEmail(to, str(ctx.body?.stage, 40) || 'trial_expired');
    if (!r.ok) fail(400, r.reason || 'Não foi possível enviar (confira a chave do Resend, o remetente e se o domínio está verificado).');
    return { ok: true, id: r.id };
  },

  // ---------- Clientes (GET /lines) ----------
  'GET /customers': async (ctx) => {
    const q = ctx.query;
    await syncLines({ force: q.refresh === '1' });
    let list = cachedLines().filter(VIEWS[q.view] || VIEWS.all);
    if (q.q) {
      const s = String(q.q).toLowerCase();
      const profs = new Map(all('SELECT line_id, name, email, phone FROM profiles').map((p) => [p.line_id, p]));
      const byUser = new Map(all('SELECT username, name, email, phone FROM checkout_profiles').map((p) => [p.username, p]));
      const num = /[a-z@]/.test(s) ? '' : s.replace(/\D/g, ''); // telefone digitado de qualquer jeito
      list = list.filter((l) => {
        const p = profs.get(l.id); const c = byUser.get(l.username);
        return [l.username, l.whatsapp, l.notes, p?.name, p?.email, c?.name, c?.email, String(l.id)].some((f) => String(f || '').toLowerCase().includes(s))
          || (num.length >= 4 && [l.whatsapp, p?.phone, c?.phone].some((f) => String(f || '').replace(/\D/g, '').includes(num)));
      });
    }
    if (q.plan) list = list.filter((l) => l.planId === Number(q.plan));
    const [f, dir] = String(q.orderBy || 'exp_date.ASC').split('.');
    const key = f === 'createdAt' ? 'createdAt' : 'expDate';
    list.sort((a, b) => (dir === 'DESC' ? -1 : 1) * String(a[key] || '').localeCompare(String(b[key] || '')));
    const r = page(list, q.page || 1, Number(q.perPage) || 25);
    return { ...r, items: r.items.map((l) => ({ ...adminView(l), matchedBy: null })), view: q.view || 'all', lastSyncAt: lastSyncAt() };
  },
  'GET /customers/:id': async (ctx) => {
    const l = await lineOr404(ctx.params.id); const view = adminView(l);
    return {
      customer: view,
      waMessage: customerText(l, { name: view.profile.name, password: view.password, planName: view.planName }),
      payments: all('SELECT * FROM payments WHERE line_id = ? ORDER BY paid_at DESC', l.id),
      emails: emailsOfLine(l),
      history: all('SELECT * FROM audit WHERE line_id = ? ORDER BY id DESC LIMIT 30', l.id),
      tickets: all('SELECT * FROM tickets WHERE line_id = ? ORDER BY updated_at DESC', l.id),
    };
  },

  // POST /lines/v2 — cria cliente (usa créditos)
  'POST /customers': async (ctx) => {
    const b = ctx.body;
    checkPlanPackages(b);
    const per = period(b);
    const body = {
      isTrial: Number(b.isTrial) ? 1 : 0, planId: Number(b.planId), package_iptv: Number(b.package_iptv), package_p2p: String(b.package_p2p),
      access_iptv: intIn(b.access_iptv ?? 1, 0, 20, 'Telas IPTV'), access_nexus: intIn(b.access_nexus ?? 0, 0, 20, 'Telas Nexus'),
      country: str(b.country, 60, 'País') || 'Brasil', ...per,
      ...(b.whatsapp ? { whatsapp: wa(b.whatsapp) } : {}),
    };
    return once('lines.create', body, async () => {
      const r = await call(ctx, { action: 'customer.create', method: 'POST', path: '/lines/v2', body, detail: `plano ${body.planId}` });
      const credentials = credentialsFrom(r.data);
      let l = absorbLine(r.data);
      if (!l) { await syncLines({ force: true }); l = credentials ? cachedLines().find((x) => x.username === credentials.username) : null; }
      if (l) {
        run('INSERT INTO profiles(line_id, name, email, phone, internal_notes, updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(line_id) DO UPDATE SET name=excluded.name, email=excluded.email, phone=excluded.phone, internal_notes=excluded.internal_notes, updated_at=excluded.updated_at',
          l.id, str(b.name, 120, 'Nome') || null, str(b.email, 160, 'E-mail') || null, str(b.phone, 40, 'Telefone') || null, str(b.internal_notes, 1000, 'Observações') || null, nowIso());
      }
      const payment = l ? addPayment(ctx, l, b.payment, per) : null;
      return { customer: l ? adminView(l) : { id: null }, credentials, payment, apiResponse: l ? undefined : 'Cliente criado, mas a resposta não trouxe o ID. Atualize a lista.' };
    });
  },

  // PATCH /lines/{id} — edição (WhatsApp, país, observação) + perfil local
  'PATCH /customers/:id': async (ctx) => {
    const l = await lineOr404(ctx.params.id);
    const b = ctx.body;
    const changes = {};
    if (b.whatsapp !== undefined && b.whatsapp !== '') changes.whatsapp = wa(b.whatsapp);
    if (b.country) changes.country = str(b.country, 60, 'País');
    if (b.notes !== undefined) changes.notes = str(b.notes, 500, 'Observação');
    if (b.sale_value !== undefined && b.sale_value !== '') changes.sale_value = money(b.sale_value) / 100;
    if (Object.keys(changes).length) {
      // A rota marca whatsapp e country como obrigatórios: envia os dois sempre,
      // usando o valor atual quando não mudou. (password também consta como
      // obrigatório na doc; ver ANALISE.md — enviado só quando o admin troca.)
      const apiBody = {
        whatsapp: changes.whatsapp ?? l.whatsapp ?? '',
        country: changes.country ?? l.country ?? 'Brasil',
        ...(changes.notes !== undefined ? { notes: changes.notes } : {}),
        ...(changes.sale_value !== undefined ? { sale_value: changes.sale_value } : {}),
      };
      await call(ctx, { action: 'customer.edit', line: l, method: 'PATCH', path: `/lines/${l.id}`, body: apiBody });
      patchCachedLine(l.id, changes);
    }
    const local = {};
    for (const [k, max] of [['name', 120], ['email', 160], ['phone', 40], ['internal_notes', 1000]]) if (b[k] !== undefined) local[k] = str(b[k], max, k);
    if (Object.keys(local).length) {
      const p = { ...profileOf(l.id), ...local };
      run('INSERT INTO profiles(line_id, name, email, phone, internal_notes, updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(line_id) DO UPDATE SET name=excluded.name, email=excluded.email, phone=excluded.phone, internal_notes=excluded.internal_notes, updated_at=excluded.updated_at',
        l.id, p.name || null, p.email || null, p.phone || null, p.internal_notes || null, nowIso());
      if (local.email !== undefined && l.isTrial) trialEmailChanged(l.username, p.email);
      audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'customer.profile', line: l, ok: true, ip: ctx.ip });
    }
    return { customer: adminView(cachedLine(l.id)) };
  },

  // DELETE /lines/{id}
  'DELETE /customers/:id': async (ctx) => {
    const l = await lineOr404(ctx.params.id);
    if (ctx.body.confirmUsername !== l.username) fail(400, 'Para excluir, digite exatamente o usuário do cliente.');
    await call(ctx, { action: 'customer.delete', line: l, method: 'DELETE', path: `/lines/${l.id}` });
    removeCachedLine(l.id);
    return { ok: true };
  },

  // PATCH /lines/{id} {status:0|1} — documentado
  // Ações em massa: aplica a mesma ação a vários clientes de uma vez.
  'POST /customers/bulk': async (ctx) => {
    const b = ctx.body || {};
    const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(Number).filter(Boolean))] : [];
    const action = String(b.action || '');
    if (!ids.length) fail(400, 'Nenhum cliente selecionado.');
    if (ids.length > 100) fail(400, 'Selecione no máximo 100 clientes por vez.');
    if (!['extend', 'bonus48h', 'block', 'unblock'].includes(action)) fail(400, 'Ação inválida.');
    const per = action === 'extend' ? period(b) : null;
    const results = [];
    for (const id of ids) {
      try {
        const l = cachedLine(id);
        if (!l) { results.push({ id, ok: false, error: 'não encontrado' }); continue; }
        if (action === 'block') { await call(ctx, { action: 'customer.block', line: l, method: 'PATCH', path: `/lines/${l.id}`, body: { status: 0 } }); patchCachedLine(l.id, { status: 0 }); }
        else if (action === 'unblock') { await call(ctx, { action: 'customer.unblock', line: l, method: 'PATCH', path: `/lines/${l.id}`, body: { status: 1 } }); patchCachedLine(l.id, { status: 1 }); }
        else if (action === 'bonus48h') { const r = await call(ctx, { action: 'customer.bonus48h', line: l, method: 'PATCH', path: `/lines/48-add/${l.id}` }); absorbLine(r.data); }
        else if (action === 'extend') { const r = await call(ctx, { action: 'customer.extend', line: l, method: 'PATCH', path: `/lines/v2/extend/${l.id}`, body: per, detail: per.days ? `${per.days} dia(s)` : `${per.months} mês(es)` }); absorbLine(r.data); }
        results.push({ id, ok: true });
      } catch (e) { results.push({ id, ok: false, error: e.message }); }
    }
    if (['extend', 'bonus48h'].includes(action)) await syncLines({ force: true }).catch(() => {});
    const ok = results.filter((r) => r.ok).length;
    return { total: ids.length, ok, failed: ids.length - ok, results };
  },

  'POST /customers/:id/block': async (ctx) => {
    const l = await lineOr404(ctx.params.id);
    await call(ctx, { action: 'customer.block', line: l, method: 'PATCH', path: `/lines/${l.id}`, body: { status: 0 } });
    return { customer: adminView(patchCachedLine(l.id, { status: 0 })) };
  },
  'POST /customers/:id/unblock': async (ctx) => {
    const l = await lineOr404(ctx.params.id);
    await call(ctx, { action: 'customer.unblock', line: l, method: 'PATCH', path: `/lines/${l.id}`, body: { status: 1 } });
    return { customer: adminView(patchCachedLine(l.id, { status: 1 })) };
  },

  // PATCH /lines/v2/extend/{id} — renovação (usa créditos)
  'POST /customers/:id/extend': async (ctx) => {
    const l = await lineOr404(ctx.params.id);
    const per = period(ctx.body);
    return once(`lines.extend.${l.id}`, per, async () => {
      const r = await call(ctx, { action: 'customer.extend', line: l, method: 'PATCH', path: `/lines/v2/extend/${l.id}`, body: per, detail: per.days ? `${per.days} dia(s)` : `${per.months} mês(es)` });
      const nl = absorbLine(r.data) || (await syncLines({ force: true }), cachedLine(l.id)) || l;
      return { customer: adminView(nl), newExpDate: nl.expDate, payment: addPayment(ctx, nl, ctx.body.payment, per) };
    });
  },

  // PATCH /lines/48-add/{id}
  'POST /customers/:id/bonus48h': async (ctx) => {
    const l = await lineOr404(ctx.params.id);
    return once(`lines.48add.${l.id}`, {}, async () => {
      const r = await call(ctx, { action: 'customer.bonus48h', line: l, method: 'PATCH', path: `/lines/48-add/${l.id}` });
      const nl = absorbLine(r.data) || (await syncLines({ force: true }), cachedLine(l.id)) || l;
      return { customer: adminView(nl), newExpDate: nl.expDate };
    });
  },

  // PATCH /lines/v2/active/{id} — converte teste em cliente (usa créditos)
  'POST /customers/:id/activate': async (ctx) => {
    const l = await lineOr404(ctx.params.id);
    if (!l.isTrial) fail(400, 'Este cliente não é um teste.');
    const b = ctx.body;
    checkPlanPackages(b);
    const per = period(b);
    const body = {
      planId: Number(b.planId), package_iptv: Number(b.package_iptv), package_p2p: String(b.package_p2p),
      access_iptv: intIn(b.access_iptv ?? 1, 0, 20, 'Telas IPTV'), access_nexus: intIn(b.access_nexus ?? 0, 0, 20, 'Telas Nexus'),
      country: str(b.country, 60, 'País') || 'Brasil', ...per, ...(b.whatsapp ? { whatsapp: wa(b.whatsapp) } : {}),
    };
    return once(`lines.active.${l.id}`, body, async () => {
      const r = await call(ctx, { action: 'customer.activate', line: l, method: 'PATCH', path: `/lines/v2/active/${l.id}`, body });
      const nl = absorbLine(r.data) || (await syncLines({ force: true }), cachedLine(l.id)) || l;
      return { customer: adminView(nl), payment: addPayment(ctx, nl, b.payment, per) };
    });
  },

  // PATCH /lines/manage-plan/{id} — rota que veio da documentação original (ver ANALISE.md)
  'POST /customers/:id/plan': async (ctx) => {
    const l = await lineOr404(ctx.params.id);
    const b = ctx.body;
    checkPlanPackages(b, { requirePlan: false });
    const body = {};
    if (b.planId !== undefined) body.planId = Number(b.planId);
    if (b.package_iptv !== undefined) body.package_iptv = Number(b.package_iptv);
    if (b.package_p2p !== undefined) body.package_p2p = String(b.package_p2p);
    if (b.access !== undefined) body.access = intIn(b.access, 0, 20, 'Telas');
    if (b.access_nexus !== undefined) body.access_nexus = intIn(b.access_nexus, 0, 20, 'Telas Nexus');
    if (b.serviceId !== undefined && b.serviceId !== '') body.serviceId = b.serviceId;
    if (b.krator_package !== undefined && b.krator_package !== '') body.krator_package = String(b.krator_package);
    if (b.addons !== undefined) body.addons = b.addons; // array simples de números
    if (!Object.keys(body).length) fail(400, 'Nada para alterar.');
    const r = await call(ctx, { action: 'customer.plan', line: l, method: 'PATCH', path: `/lines/manage-plan/${l.id}`, body, detail: JSON.stringify(body) });
    const nl = absorbLine(r.data) || (await syncLines({ force: true }), cachedLine(l.id)) || l;
    return { customer: adminView(nl) };
  },

  // PATCH /lines/recreate/{id} — nova senha
  'POST /customers/:id/recreate': async (ctx) => {
    const l = await lineOr404(ctx.params.id);
    const pw = String(ctx.body.password || '');
    if (!/^[A-Za-z0-9@#$%&*_.!-]{6,60}$/.test(pw)) fail(400, 'Senha: de 6 a 60 caracteres (letras, números e @ # $ % & * _ - . !).');
    await call(ctx, { action: 'customer.recreate', line: l, method: 'PATCH', path: `/lines/recreate/${l.id}`, body: { password: pw } });
    destroySessionsOf('customer', l.id); // ao trocar a senha, derruba a sessão do portal
    return { customer: adminView(l) };
  },

  // Link de pagamento deste acesso (sempre o mesmo).
  'POST /customers/:id/pay-link': async (ctx) => {
    const l = await lineOr404(ctx.params.id);
    if (l.trash) fail(400, 'Este acesso está excluído.');
    const p = contactAll(l); const r = payLink(l.id);
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'customer.pay_link', line: l, ok: true, ip: ctx.ip });
    return { url: `${new URL(emailLinks().portal).origin}/pagar/${r.token}`, openedAt: r.opened_at, username: l.username, name: p.name, phone: p.phone, blocked: l.status !== 1 };
  },

  // Desconecta o cliente do portal (encerra as sessões ativas dele), sem mudar a senha.
  'POST /customers/:id/logout-portal': async (ctx) => {
    const l = await lineOr404(ctx.params.id);
    const n = destroySessionsOf('customer', l.id);
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'customer.portal_logout', line: l, ok: true, ip: ctx.ip });
    return { ok: true, closed: n && n.changes != null ? n.changes : undefined };
  },

  // ---------- Ativação em aplicativos (assíncrona) ----------
  'GET /apps': async (ctx) => {
    const r = await call(ctx, { action: 'apps.list', method: 'GET', path: '/app-activations/apps' });
    return { items: listFrom(r.data).length ? listFrom(r.data) : Array.isArray(r.data) ? r.data : [], raw: listFrom(r.data).length ? undefined : r.data };
  },
  'GET /customers/:id/apps': async (ctx) => {
    const l = await lineOr404(ctx.params.id);
    const r = await getActivations(l.id);
    const items = listFrom(r.data).map(activationItem);
    for (const a of items) run('UPDATE app_activations SET status = ?, error_message = ?, updated_at = ? WHERE activation_id = ?', a.status, a.error_message, nowIso(), String(a.id));
    return { items };
  },
  'POST /customers/:id/apps': async (ctx) => {
    const l = await lineOr404(ctx.params.id);
    const b = ctx.body;
    const nameApp = str(b.nameApp, 60, 'Aplicativo') || fail(400, 'Informe o código do aplicativo.');
    const body = {
      nameApp,
      mac: str(b.mac, 64, 'MAC') || (loginOnly(nameApp) ? '' : fail(400, 'Informe o MAC ou código do dispositivo.')),
      namePlaylist: str(b.namePlaylist, 30, 'Nome da playlist') || 'Wapp TV',
      ...(b.deviceKey ? { deviceKey: str(b.deviceKey, 64, 'Chave do dispositivo') } : {}),
    };
    return once(`apps.${l.id}`, body, async () => {
      const row = await requestActivation(l, body, (x) => call(ctx, { action: 'customer.app_activate', line: l, method: 'POST', path: '/lines/active/app/xstream', body: x, detail: nameApp }));
      // Receber a resposta NÃO confirma a ativação: o status final vem da consulta.
      return { activation: { status: row.status, activation_id: row.activation_id, message: 'Ativação enviada. O resultado aparece em "Consultar ativações".' } };
    });
  },
  // Últimas ativações pedidas pelos clientes e pelo painel, com o resultado de cada uma.
  'GET /app-activations': async () => {
    await refreshPending();
    // Resumo por aplicativo: mostra quais ativam e quais falham, com o último motivo.
    const summary = all(`SELECT app_name app, SUM(status IN ('success','done','completed','active','activated')) ok, SUM(status IN ('failed','error','rejected','cancelled','canceled')) bad, COUNT(*) total,
      (SELECT error_message FROM app_activations e WHERE e.app_name=a.app_name AND e.error_message IS NOT NULL ORDER BY e.id DESC LIMIT 1) reason FROM app_activations a GROUP BY app_name`)
      .map((r) => ({ ...r, pending: r.total - r.ok - r.bad }));
    return { summary, items: all('SELECT * FROM app_activations ORDER BY id DESC LIMIT 60').map((a) => ({ id: a.id, lineId: a.line_id, username: cachedLine(a.line_id)?.username || `#${a.line_id}`, app: a.app_name, mac: a.mac, status: a.status, error: a.error_message, at: a.created_at })) };
  },

  // ---------- Testes ----------
  'POST /trials': async (ctx) => {
    const b = ctx.body;
    const path = b.kind === 'nexus' ? '/lines/nexus/test' : b.kind === 'krator' ? '/lines/krator/test' : '/lines/test';
    if (b.package_iptv !== undefined && !CAT.isValidIPTV(Number(b.package_iptv))) fail(400, 'Pacote IPTV inexistente no catálogo.');
    if (b.package_p2p && !CAT.isValidP2P(String(b.package_p2p))) fail(400, 'Pacote P2P inexistente ou indisponível.');
    const body = {
      testDuration: intIn(b.testDuration ?? 4, 1, 4, 'Duração em horas') /* o fornecedor conta em HORAS, até 4 */,
      ...(b.package_iptv !== undefined ? { package_iptv: Number(b.package_iptv) } : {}),
      ...(b.package_p2p ? { package_p2p: String(b.package_p2p) } : {}),
      ...(b.krator_package ? { krator_package: String(b.krator_package) } : {}),
      ...(b.notes ? { notes: str(b.notes, 500, 'Observação') } : {}),
    };
    // Teste Krator (POST /lines/krator/test) exige package_p2p, package_iptv,
    // krator_package, testDuration e serviceId.
    if (b.kind === 'krator') {
      if (!body.package_p2p || body.package_iptv === undefined) fail(400, 'Teste Krator: informe os pacotes IPTV e P2P.');
      body.krator_package = String(b.krator_package || '1');
      body.serviceId = str(b.serviceId, 64, 'serviceId') || fail(400, 'Teste Krator: informe o serviceId (fornecido pelo fornecedor).');
    }
    const email = cleanEmail(b.email); // confere antes de criar o teste
    return once(`trial.${b.kind}`, { ...body, name: b.name, phone: b.phone, email }, async () => {
      const r = await call(ctx, { action: `trial.create.${b.kind === 'nexus' ? 'nexus' : 'common'}`, method: 'POST', path, body, detail: `${body.testDuration} hora(s)` });
      const credentials = credentialsFrom(r.data);
      let l = absorbLine(r.data);
      if (!l) { await syncLines({ force: true }); l = credentials ? cachedLines().find((x) => x.username === credentials.username) : null; }
      if (l && (b.name || b.phone)) {
        run('INSERT INTO profiles(line_id, name, phone, updated_at) VALUES(?,?,?,?) ON CONFLICT(line_id) DO UPDATE SET name=excluded.name, phone=excluded.phone, updated_at=excluded.updated_at',
          l.id, str(b.name, 120, 'Nome') || null, str(b.phone, 40, 'Telefone') || null, nowIso());
      }
      let mail = null;
      if (email) {
        // O teste já existe: se o e-mail falhar, a tela avisa e oferece o botão de enviar.
        try {
          if (!l) throw new Error('O teste foi criado, mas ainda não apareceu na lista. Abra a ficha dele em instantes e use "Enviar e-mail do teste".');
          const pw = r.data && credentials && !/^\(/.test(credentials.password) ? credentials.password : '';
          mail = await mailPanelTrial(l, { email, name: str(b.name, 120, 'Nome') || '', phone: str(b.phone, 40, 'Telefone') || '', password: pw, hours: body.testDuration });
        } catch (e) { mail = { ok: false, email, reason: e.message }; }
        audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'trial.email', line: l, ok: mail.ok, detail: mail.ok ? email : `${email}: ${mail.reason}`, ip: ctx.ip });
      }
      return { customer: l ? adminView(l) : null, credentials, mail };
    });
  },
  // Botão "Enviar e-mail do teste" na ficha: salva o e-mail, envia o acesso e liga os automáticos.
  'POST /customers/:id/trial-email': async (ctx) => {
    const l = await lineOr404(ctx.params.id);
    if (!l.isTrial) fail(400, 'Esta conta não é mais um teste.');
    const email = cleanEmail(ctx.body?.email) || fail(400, 'Informe o e-mail do cliente.');
    const p = adminView(l).profile;
    const mail = await mailPanelTrial(l, { email, name: p.name, phone: l.whatsapp || p.phone });
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'trial.email', line: l, ok: mail.ok, detail: mail.ok ? email : `${email}: ${mail.reason}`, ip: ctx.ip });
    return mail;
  },

  // ---------- Pagamentos (banco próprio) ----------
  'GET /payments': (ctx) => {
    const q = ctx.query;
    const where = []; const args = [];
    if (q.lineId) { where.push('line_id = ?'); args.push(Number(q.lineId)); }
    if (q.from) { where.push('paid_at >= ?'); args.push(q.from); }
    if (q.to) { where.push('paid_at <= ?'); args.push(`${q.to}T23:59:59.999Z`); }
    if (q.status) { where.push('status = ?'); args.push(q.status); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    const list = all(`SELECT * FROM payments ${w} ORDER BY paid_at DESC`, ...args);
    return { ...page(list, q.page || 1, Number(q.perPage) || 50), sumCents: list.filter((p) => p.status === 'valid').reduce((s, p) => s + p.amount_cents, 0) };
  },
  'POST /payments': async (ctx) => {
    const l = await lineOr404(ctx.body.lineId);
    const per = ctx.body.period_days || ctx.body.period_months ? { days: Number(ctx.body.period_days) || undefined, months: Number(ctx.body.period_months) || undefined } : null;
    return { payment: addPayment(ctx, l, ctx.body, per) };
  },
  'POST /payments/:id/void': (ctx) => {
    const p = one('SELECT * FROM payments WHERE id = ?', Number(ctx.params.id)) || fail(404, 'Pagamento não encontrado.');
    if (p.status === 'void') fail(400, 'Pagamento já estornado.');
    const reason = str(ctx.body.reason, 300, 'Motivo') || fail(400, 'Informe o motivo.');
    run("UPDATE payments SET status = 'void', void_reason = ?, voided_at = ? WHERE id = ?", reason, nowIso(), p.id);
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'payment.void', line: { id: p.line_id, username: p.username }, ok: true, detail: reason, ip: ctx.ip });
    return { payment: one('SELECT * FROM payments WHERE id = ?', p.id) };
  },

  // ---------- Histórico ----------
  'GET /audit': (ctx) => {
    const q = ctx.query;
    const where = []; const args = [];
    if (q.actorType) { where.push('actor_type = ?'); args.push(q.actorType); }
    if (q.ok) { where.push('ok = ?'); args.push(Number(q.ok)); }
    if (q.action) { where.push('action = ?'); args.push(q.action); }
    if (q.lineId) { where.push('line_id = ?'); args.push(Number(q.lineId)); }
    const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
    return page(all(`SELECT * FROM audit ${w} ORDER BY id DESC LIMIT 5000`, ...args), q.page || 1, Number(q.perPage) || 50);
  },

  // ---------- Chamados ----------
  'GET /tickets': (ctx) => {
    const list = ctx.query.status ? all('SELECT * FROM tickets WHERE status = ? ORDER BY updated_at DESC', ctx.query.status) : all('SELECT * FROM tickets ORDER BY updated_at DESC');
    return page(list, ctx.query.page || 1, 50);
  },
  'GET /tickets/:id': (ctx) => {
    const t = one('SELECT * FROM tickets WHERE id = ?', Number(ctx.params.id)) || fail(404, 'Chamado não encontrado.');
    return { ticket: t, messages: all('SELECT * FROM messages WHERE ticket_id = ? ORDER BY id', t.id), profile: { name: profileOf(t.line_id).name || null } };
  },
  'POST /tickets/:id/reply': (ctx) => {
    const t = one('SELECT * FROM tickets WHERE id = ?', Number(ctx.params.id)) || fail(404, 'Chamado não encontrado.');
    const body = str(ctx.body.body, 4000, 'Mensagem') || fail(400, 'Escreva a resposta.');
    run('INSERT INTO messages(ticket_id, author_type, author_name, body, created_at) VALUES(?,?,?,?,?)', t.id, 'admin', ctx.adminName, body, nowIso());
    run("UPDATE tickets SET status = 'answered', updated_at = ? WHERE id = ?", nowIso(), t.id);
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'ticket.reply', line: { id: t.line_id, username: t.username }, ok: true, detail: `#${t.id}`, ip: ctx.ip });
    return { ticket: one('SELECT * FROM tickets WHERE id = ?', t.id), messages: all('SELECT * FROM messages WHERE ticket_id = ? ORDER BY id', t.id) };
  },
  'POST /tickets/:id/status': (ctx) => {
    if (!['open', 'answered', 'closed'].includes(ctx.body.status)) fail(400, 'Status inválido.');
    run('UPDATE tickets SET status = ?, updated_at = ? WHERE id = ?', ctx.body.status, nowIso(), Number(ctx.params.id));
    return { ticket: one('SELECT * FROM tickets WHERE id = ?', Number(ctx.params.id)) };
  },

  // ---------- Configurações ----------
  'GET /tv-report': () => ({ settings: tvSettings(), items: tvReport() }),
  'GET /settings': () => {
    const c = apiConfig();
    const mask = (k) => (k ? `${k.slice(0, 3)}••••${k.slice(-4)}` : '');
    // Mercado Pago: o Access Token é um SEGREDO — nunca volta para o navegador.
    // Só informamos se já está configurado, o modo (teste/produção) e a Public Key
    // (que é pública por natureza, usada na telinha do cartão).
    const mp = getSetting('mp', {}) || {};
    const asaas = getSetting('asaas', {}) || {};
    return {
      settings: appSettings(),
      portalCount: portalCount(cachedLines()),
      api: { base_url: c.baseUrl, auth_mode: c.authMode, api_key_masked: mask(c.apiKey), has_api_key: Boolean(c.apiKey), username: c.username, has_password: Boolean(c.password), configured: apiConfigured() },
      mp: { mode: mp.mode || 'test', public_key: mp.public_key || '', has_access_token: Boolean(mp.access_token_enc) },
      asaas: { mode: asaas.mode || 'sandbox', has_api_key: Boolean(asaas.api_key_enc) },
    };
  },

  // Diagnóstico: testa, a partir DO SERVIDOR (Render), se o servidor de streaming
  // aceita o login (player_api.php). Mostra exatamente o que o servidor devolve,
  // para distinguir "senha errada" de "servidor bloqueou o acesso da nuvem".
  'POST /diagnose-server': async (ctx) => {
    const raw = String(ctx.body.server_url || appSettings().server_url || '').trim();
    const username = String(ctx.body.username || '').trim();
    const password = String(ctx.body.password || '');
    if (!raw) fail(400, 'Preencha o endereço do servidor para testar.');
    if (!username || !password) fail(400, 'Informe um usuário e senha de um cliente para o teste.');
    let origin;
    try { origin = new URL(raw).origin; } catch { fail(400, 'Endereço do servidor inválido.'); }
    const check = new URL('/player_api.php', origin);
    check.searchParams.set('username', username);
    check.searchParams.set('password', password);
    const out = { origin };
    try {
      const r = await fetch(check, { signal: AbortSignal.timeout(12_000), headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0 (Linux; Android 10) AppleWebKit/537.36' } });
      out.status = r.status;
      const text = await r.text();
      out.length = text.length;
      let j = null; try { j = JSON.parse(text); } catch {}
      out.isJson = Boolean(j);
      out.auth = j?.user_info?.auth ?? null;
      out.snippet = text.slice(0, 300);
      out.ok = out.auth === 1 || out.auth === '1';
    } catch (e) {
      out.error = e.name === 'TimeoutError' ? 'O servidor não respondeu a tempo (possível bloqueio ao Render).' : e.message;
      out.network = true;
    }
    // Também testa o caminho pela API do fornecedor (não depende do servidor de streaming).
    try {
      const l = await fetchLineWithPassword(username);
      out.api = { found: Boolean(l), hasPassword: Boolean(l && l.password != null && String(l.password) !== ''), matches: Boolean(l && l.password != null && String(l.password) === password) };
    } catch (e) {
      out.api = { error: e.message };
    }
    return out;
  },
  // Conta ADM de teste do aplicativo (catálogo fictício, vídeo "Conteúdo fora do ar").
  'GET /demo-account': () => demoAccount(),
  'PUT /demo-account': (ctx) => {
    const acc = saveDemoAccount(ctx.body || {});
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'demo_account.update', ok: true, ip: ctx.ip });
    return acc;
  },
  'PUT /settings': (ctx) => {
    const b = ctx.body;
    const cur = appSettings();
    const next = { ...cur };
    if (b.company_name !== undefined) next.company_name = str(b.company_name, 80, 'Nome da empresa') || cur.company_name;
    if (b.support_whatsapp !== undefined) next.support_whatsapp = b.support_whatsapp ? wa(b.support_whatsapp) : '';
    if (b.support_hours !== undefined) next.support_hours = str(b.support_hours, 120, 'Horário');
    if (b.whatsapp_message !== undefined) next.whatsapp_message = str(b.whatsapp_message, 300, 'Mensagem');
    if (b.allow_client_password_change !== undefined) next.allow_client_password_change = Boolean(b.allow_client_password_change);
    if (b.allow_client_package_change !== undefined) next.allow_client_package_change = Boolean(b.allow_client_package_change);
    if (b.portal_checkout_only !== undefined) next.portal_checkout_only = Boolean(b.portal_checkout_only);
    // Contas "somente app" (não entram no portal do cliente). Aceita lista ou texto
    // separado por vírgula/linha; guarda nomes de usuário únicos, em minúsculas.
    if (b.portal_blocked_usernames !== undefined) {
      const raw = Array.isArray(b.portal_blocked_usernames) ? b.portal_blocked_usernames : String(b.portal_blocked_usernames || '').split(/[\n,;]+/);
      next.portal_blocked_usernames = [...new Set(raw.map((u) => String(u).trim().toLowerCase()).filter(Boolean))].slice(0, 200);
    }
    // Bloqueio por data: contas criadas ANTES desta data (AAAA-MM-DD) não entram no portal.
    if (b.portal_block_created_before !== undefined) {
      const d = String(b.portal_block_created_before || '').trim();
      if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) fail(400, 'Data de bloqueio do portal inválida (use AAAA-MM-DD).');
      next.portal_block_created_before = d;
    }
    // Exceções ao bloqueio por data: estes usuários continuam entrando no portal.
    if (b.portal_allowed_usernames !== undefined) {
      const raw = Array.isArray(b.portal_allowed_usernames) ? b.portal_allowed_usernames : String(b.portal_allowed_usernames || '').split(/[\n,;]+/);
      next.portal_allowed_usernames = [...new Set(raw.map((u) => String(u).trim().toLowerCase()).filter(Boolean))].slice(0, 1000);
    }
    if (b.referral_discount_percent !== undefined) next.referral_discount_percent = intIn(b.referral_discount_percent, 0, 100, 'Desconto da indicação');
    if (b.referral_bonus_days !== undefined) next.referral_bonus_days = intIn(b.referral_bonus_days, 0, 3650, 'Dias de bônus da indicação');
    // Programa "Indique e Ganhe" (comissão em dinheiro)
    if (b.referral_program_enabled !== undefined) next.referral_program_enabled = Boolean(b.referral_program_enabled);
    if (b.referral_commission_cents !== undefined) next.referral_commission_cents = intIn(b.referral_commission_cents, 0, 100000, 'Comissão 1 mês');
    if (b.referral_commission_3m_cents !== undefined) next.referral_commission_3m_cents = intIn(b.referral_commission_3m_cents, 0, 100000, 'Comissão 3 meses');
    if (b.referral_commission_6m_cents !== undefined) next.referral_commission_6m_cents = intIn(b.referral_commission_6m_cents, 0, 100000, 'Comissão 6 meses');
    if (b.referral_commission_12m_cents !== undefined) next.referral_commission_12m_cents = intIn(b.referral_commission_12m_cents, 0, 100000, 'Comissão 1 ano');
    if (b.referral_min_payout_cents !== undefined) next.referral_min_payout_cents = intIn(b.referral_min_payout_cents, 0, 1000000, 'Saque mínimo');
    for (const key of ['server_url', 'server_url_backup']) {
      if (b[key] !== undefined) {
        const v = String(b[key] || '').trim();
        if (v) { try { const u = new URL(v); if (!/^https?:$/.test(u.protocol)) throw 0; } catch { fail(400, 'Endereço de servidor inválido. Use http:// ou https://'); } }
        next[key] = v;
      }
    }
    // Checkout: gateway ativo e reserva (apenas seleção; integração entra depois).
    const GW = ['none', 'mercadopago', 'asaas', 'outro'];
    if (b.payment_gateway !== undefined) next.payment_gateway = GW.includes(b.payment_gateway) ? b.payment_gateway : 'none';
    if (b.payment_gateway_backup !== undefined) next.payment_gateway_backup = GW.includes(b.payment_gateway_backup) ? b.payment_gateway_backup : 'none';
    // Seleção por tipo de pagamento (cartão / Pix).
    if (b.payment_gateway_card !== undefined) next.payment_gateway_card = GW.includes(b.payment_gateway_card) ? b.payment_gateway_card : 'mercadopago';
    if (b.payment_gateway_pix !== undefined) next.payment_gateway_pix = GW.includes(b.payment_gateway_pix) ? b.payment_gateway_pix : 'mercadopago';
    // Mensagem de boas-vindas
    if (b.welcome_enabled !== undefined) next.welcome_enabled = Boolean(b.welcome_enabled);
    if (b.welcome_message !== undefined) next.welcome_message = str(b.welcome_message, 1000, 'Mensagem de boas-vindas') || '';
    if (Array.isArray(b.welcome_channels)) next.welcome_channels = b.welcome_channels.filter((c) => c === 'email' || c === 'whatsapp');
    if (Array.isArray(b.faq)) next.faq = b.faq.slice(0, 30).map((x) => ({ q: str(x.q, 200, 'Pergunta'), a: str(x.a, 2000, 'Resposta') })).filter((x) => x.q && x.a);
    // Campos lidos pelo app do cliente (rota pública /app-config.json)
    if (b.app_name !== undefined) next.app_name = str(b.app_name, 60, 'Nome do app') || cur.app_name;
    if (b.app_notice !== undefined) next.app_notice = str(b.app_notice, 160, 'Aviso do app');
    // Liga/desliga dos botões do app: muda só os que vierem no pedido.
    if (b.app_buttons && typeof b.app_buttons === 'object') {
      next.app_buttons = { ...cur.app_buttons };
      for (const k of APP_BUTTONS) if (typeof b.app_buttons[k] === 'boolean') next.app_buttons[k] = b.app_buttons[k];
    }
    if (b.tv && typeof b.tv === 'object') next.tv = saveTv(cur.tv, b.tv);
    if (b.zuxo_code !== undefined) next.zuxo_code = str(b.zuxo_code, 40, 'Código do Zuxo Player') || '';
    if (typeof b.apk_download === 'boolean') next.apk_download = b.apk_download;
    if (b.app_renew_button_text !== undefined) next.app_renew_button_text = str(b.app_renew_button_text, 30, 'Texto do botão Renovar') || '';
    for (const [k, label] of [['renew_url', 'Link de assinar'], ['renovar_url', 'Link de renovar'], ['site_url', 'Link do site'], ['app_site_url', 'Link do site do app'], ['playstore_url', 'Link da Google Play'], ['appstore_url', 'Link da App Store']]) {
      if (b[k] !== undefined) {
        const v = String(b[k] || '').trim();
        if (v) { try { const u = new URL(v); if (!/^https?:$/.test(u.protocol)) throw 0; } catch { fail(400, `${label} inválido. Use http:// ou https://`); } }
        next[k] = v;
      }
    }
    // Materiais de divulgação (banners, vídeos, textos) para o portal do colaborador.
    if (Array.isArray(b.marketing_assets)) {
      const okUrl = (v) => { try { const u = new URL(String(v)); return /^https?:$/.test(u.protocol); } catch { return false; } };
      next.marketing_assets = b.marketing_assets.slice(0, 40).map((x) => {
        const type = ['image', 'video', 'text'].includes(x.type) ? x.type : 'text';
        const title = str(x.title, 120, 'Título') || '';
        const url = String(x.url || '').trim().slice(0, 1000);
        return { type, title, url };
      }).filter((x) => x.url && (x.type === 'text' || okUrl(x.url)));
    }
    setSetting('app', next);
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'settings.update', ok: true, ip: ctx.ip });
    return { settings: next };
  },
  // Mercado Pago: grava as chaves NO SERVIDOR. O Access Token é criptografado
  // (seal) e nunca volta para o navegador nem vai para o GitHub. A Public Key
  // pode ser lida (é pública por natureza). Também liga o gateway "mercadopago".
  'PUT /settings/mp': (ctx) => {
    const b = ctx.body || {};
    const cur = getSetting('mp', {}) || {};
    const next = { ...cur };
    if (b.mode !== undefined) next.mode = b.mode === 'prod' ? 'prod' : 'test';
    if (b.public_key !== undefined) {
      const v = String(b.public_key || '').trim();
      if (v && !/^(TEST-|APP_USR-)[\w-]{10,200}$/.test(v)) fail(400, 'Public Key em formato inválido (começa com TEST- ou APP_USR-).');
      next.public_key = v;
    }
    if (b.access_token) {
      const t = String(b.access_token).trim();
      if (!/^(TEST-|APP_USR-)[\w-]{20,500}$/.test(t)) fail(400, 'Access Token em formato inválido (começa com TEST- ou APP_USR-).');
      next.access_token_enc = seal(t); // criptografado; nunca é devolvido
    }
    if (b.clear) { delete next.access_token_enc; next.public_key = ''; }
    setSetting('mp', next);
    // Liga o gateway ativo como Mercado Pago quando há chave (sem mexer no reserva).
    if (next.access_token_enc && !b.clear) {
      const app = { ...appSettings() };
      if (app.payment_gateway !== 'mercadopago') { app.payment_gateway = 'mercadopago'; setSetting('app', app); }
    }
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'settings.mp_update', ok: true, detail: next.mode || 'test', ip: ctx.ip });
    return adminRoutes['GET /settings'](ctx);
  },
  // Asaas: guarda a API key CRIPTOGRAFADA no servidor (nunca volta para a tela nem
  // vai para o GitHub). Usada para Pix Automático / cobranças pelo Asaas.
  'PUT /settings/asaas': (ctx) => {
    const b = ctx.body || {};
    const cur = getSetting('asaas', {}) || {};
    const next = { ...cur };
    if (b.mode !== undefined) next.mode = b.mode === 'prod' ? 'prod' : 'sandbox';
    if (b.api_key) {
      const k = String(b.api_key).trim();
      if (k.length < 20) fail(400, 'API key do Asaas parece curta demais. Confira e cole de novo.');
      next.api_key_enc = seal(k); // criptografada; nunca é devolvida
    }
    if (b.clear) { delete next.api_key_enc; }
    setSetting('asaas', next);
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'settings.asaas_update', ok: true, detail: next.mode || 'sandbox', ip: ctx.ip });
    return { asaas: { mode: next.mode || 'sandbox', has_api_key: Boolean(next.api_key_enc) } };
  },
  // Testa, a partir do servidor, se a chave do Mercado Pago salva funciona.
  'POST /settings/mp/test': async (ctx) => {
    const savedMode = (getSetting('mp', {}) || {}).mode || 'test';
    try {
      const r = await mpTestConnection();
      // tokenMode: o que o Mercado Pago diz (live_mode true = produção). mismatch:
      // o token não bate com o modo escolhido no painel (causa comum de erro).
      const tokenMode = r.liveMode === true ? 'prod' : r.liveMode === false ? 'test' : null;
      const mismatch = tokenMode && tokenMode !== savedMode;
      return { ok: true, methods: r.methods, account: r.account, tokenMode, savedMode, mismatch };
    } catch (e) { return { ok: false, error: e.message, status: e.status || 0 }; }
  },
  // Testa, a partir do servidor, se a API key do Asaas salva funciona.
  'POST /settings/asaas/test': async (ctx) => {
    try { const r = await asaasTestConnection(); return { ok: true, account: r.account || '' }; }
    catch (e) { return { ok: false, error: e.message, status: e.status || 0 }; }
  },
  // Conexão com a API: grava no servidor; a chave nunca volta para o navegador.
  'PUT /settings/api': (ctx) => {
    const b = ctx.body;
    const cur = getSetting('api', {}) || {};
    const next = { ...cur };
    if (b.base_url !== undefined) {
      const v = String(b.base_url || '').trim().replace(/\/+$/, '');
      if (v) { try { const u = new URL(v); if (u.protocol !== 'https:') throw 0; } catch { fail(400, 'URL base inválida. Use o endereço https:// da API.'); } }
      next.base_url = v || undefined;
    }
    if (b.auth_mode !== undefined) {
      if (!['api_key_header', 'api_key_bearer', 'jwt'].includes(b.auth_mode)) fail(400, 'Modo de autenticação inválido.');
      next.auth_mode = b.auth_mode;
    }
    if (b.api_key) { if (!/^[\w.-]{10,200}$/.test(b.api_key)) fail(400, 'API Key em formato inválido.'); next.api_key = b.api_key; }
    if (b.clear_api_key) delete next.api_key;
    if (b.username !== undefined) next.username = str(b.username, 120, 'Usuário') || undefined;
    if (b.password) next.password = String(b.password).slice(0, 200);
    setSetting('api', next);
    resetAuth();
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'settings.api_update', ok: true, ip: ctx.ip });
    return adminRoutes['GET /settings'](ctx);
  },
  'POST /settings/api/test': async (ctx) => {
    if (!apiConfigured()) fail(400, 'Preencha a URL base e a API Key (ou usuário e senha, no modo JWT) antes de testar.');
    const t0 = Date.now();
    try {
      const r = await api('GET', '/lines');
      audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'settings.api_test', endpoint: 'GET /lines', status: r.status, ok: true, ip: ctx.ip });
      return { ok: true, ms: Date.now() - t0, lines: listFrom(r.data).length, message: 'Conectado. A API respondeu à consulta de clientes.' };
    } catch (e) {
      audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'settings.api_test', endpoint: 'GET /lines', status: e.extra?.apiStatus ?? e.status, ok: false, detail: e.message, ip: ctx.ip });
      return { ok: false, ms: Date.now() - t0, message: e.message };
    }
  },

  // ---------- Revendedores (POST/PATCH/DELETE /users) ----------
  // Não há rota de listagem no prompt: a lista mostra os revendedores criados por este painel.
  'GET /resellers': () => ({ items: all('SELECT id, username, data, created_at FROM resellers WHERE deleted_at IS NULL ORDER BY id DESC').map((r) => ({ ...JSON.parse(r.data), id: r.id, username: r.username, created_at: r.created_at })) }),
  'POST /resellers': async (ctx) => {
    const b = ctx.body;
    // POST /users exige username, password, is_master, credits (string) e country.
    const body = {
      username: str(b.username, 60, 'Usuário') || fail(400, 'Informe o usuário.'),
      password: (/^.{6,60}$/.test(b.password || '') ? String(b.password) : fail(400, 'Senha: de 6 a 60 caracteres.')),
      is_master: Number(b.is_master) ? 1 : 0,
      credits: String(intIn(b.credits ?? 0, 0, 1000000, 'Créditos')),
      country: str(b.country, 60, 'País') || 'Brasil',
      ...(b.whatsapp ? { whatsapp: wa(b.whatsapp) } : {}),
      ...(b.email ? { email: str(b.email, 160, 'E-mail') } : {}),
      ...(b.notes ? { notes: str(b.notes, 500, 'Observação') } : {}),
    };
    return once('users.create', { username: body.username }, async () => {
      const r = await call(ctx, { action: 'reseller.create', method: 'POST', path: '/users', body, detail: body.username });
      const id = Number(r.data?.id ?? r.data?.data?.id ?? r.data?.user?.id);
      if (!Number.isFinite(id)) return { reseller: null, message: 'Revendedor criado, mas a resposta não trouxe o ID. Confira no painel do fornecedor.' };
      run('INSERT INTO resellers(id, username, data, created_at) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET username = excluded.username, data = excluded.data, deleted_at = NULL',
        id, body.username, JSON.stringify({ credits: body.credits ?? null }), nowIso());
      return { reseller: { id, username: body.username } };
    });
  },
  // PATCH /users/{id} exige username, password, country e whatsapp.
  'PATCH /resellers/:id': async (ctx) => {
    const id = Number(ctx.params.id);
    const b = ctx.body;
    const body = {
      username: str(b.username, 60, 'Usuário') || fail(400, 'Informe o usuário.'),
      password: (/^.{6,60}$/.test(b.password || '') ? String(b.password) : fail(400, 'Senha: de 6 a 60 caracteres.')),
      country: str(b.country, 60, 'País') || 'Brasil',
      whatsapp: b.whatsapp ? wa(b.whatsapp) : '',
      ...(b.email ? { email: str(b.email, 160, 'E-mail') } : {}),
      ...(b.notes ? { notes: str(b.notes, 500, 'Observação') } : {}),
    };
    await call(ctx, { action: 'reseller.edit', method: 'PATCH', path: `/users/${id}`, body, detail: `#${id}` });
    if (body.username) run('UPDATE resellers SET username = ? WHERE id = ?', body.username, id);
    return { ok: true };
  },
  'POST /resellers/:id/credits': async (ctx) => {
    const id = Number(ctx.params.id);
    const credits = intIn(ctx.body.credits, 1, 1000000, 'Créditos');
    const notes = ctx.body.notes ? str(ctx.body.notes, 300, 'Observação') : undefined;
    return once(`users.credits.${id}`, { credits, nonce: ctx.body.nonce }, async () => {
      const r = await call(ctx, { action: 'reseller.credits', method: 'PATCH', path: `/users/credits/${id}`, body: { credits, ...(notes ? { notes } : {}) }, detail: `${credits} crédito(s) para #${id}` });
      return { ok: true, result: r.data };
    });
  },
  'DELETE /resellers/:id': async (ctx) => {
    const id = Number(ctx.params.id);
    const r = one('SELECT username FROM resellers WHERE id = ?', id);
    if (r && ctx.body.confirmUsername !== r.username) fail(400, 'Para excluir, digite exatamente o usuário do revendedor.');
    await call(ctx, { action: 'reseller.delete', method: 'DELETE', path: `/users/${id}`, detail: `#${id}` });
    run('UPDATE resellers SET deleted_at = ? WHERE id = ?', nowIso(), id);
    return { ok: true };
  },

  // ---------- Migração em lote (até 50 itens) ----------
  'POST /migrations/validate': async (ctx) => {
    const items = migrationItems(ctx.body.items);
    const r = await call(ctx, { action: 'migration.validate', method: 'POST', path: '/migrations/v2/validate', body: { items }, detail: `${items.length} item(ns)` });
    return { ok: true, result: r.data };
  },
  'POST /migrations': async (ctx) => {
    const items = migrationItems(ctx.body.items);
    for (const it of items) {
      if (it.package_id === undefined || !Number.isInteger(Number(it.package_id))) fail(400, 'Cada item precisa de package_id (ID do pacote IPTV, número inteiro).');
      if (!it.link && !(it.username && it.password)) fail(400, 'Cada item precisa de "link" OU de "username" e "password".');
    }
    // Chave de idempotência (8–100 caracteres) no CORPO, como a documentação exige.
    // Estável para o MESMO lote: reenviar a mesma chave devolve o lote, sem cobrar de novo.
    const idemKey = ctx.body.idempotency_key || createHash('sha256').update(JSON.stringify(items)).digest('hex');
    const r = await call(ctx, { action: 'migration.submit', method: 'POST', path: '/migrations/v2', body: { idempotency_key: idemKey, items }, detail: `${items.length} item(ns)` });
    const batchId = String(r.data?.id ?? r.data?.batch_id ?? r.data?.data?.id ?? `local-${Date.now()}`);
    run('INSERT INTO migration_batches(id, idempotency_key, items, state, response, created_at, updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET response = excluded.response, updated_at = excluded.updated_at',
      batchId, idemKey, items.length, String(r.data?.status ?? 'queued'), JSON.stringify(r.data), nowIso(), nowIso());
    return { batchId, idempotencyKey: idemKey, result: r.data };
  },
  'GET /migrations/batches/latest': async (ctx) => ({ result: (await call(ctx, { action: 'migration.latest', method: 'GET', path: '/migrations/v2/batches/latest' })).data }),
  'GET /migrations/batches/:id': async (ctx) => {
    const id = String(ctx.params.id);
    const r = await call(ctx, { action: 'migration.status', method: 'GET', path: `/migrations/v2/batches/${encodeURIComponent(id)}` });
    run('UPDATE migration_batches SET state = ?, response = ?, updated_at = ? WHERE id = ?', String(r.data?.status ?? ''), JSON.stringify(r.data), nowIso(), id);
    return { result: r.data };
  },
  'GET /migrations/history': async (ctx) => ({
    result: (await call(ctx, { action: 'migration.history', method: 'GET', path: '/migrations/v2/history' })).data,
    local: all('SELECT id, items, state, created_at, updated_at FROM migration_batches ORDER BY created_at DESC LIMIT 50'),
  }),

  // ===== Gestão de Indicações (programa "Indique e Ganhe") =====
  'GET /indicacoes': () => {
    const aggFor = (where, arg) => one(`SELECT COUNT(*) total,
        SUM(CASE WHEN status='pending' THEN 1 ELSE 0 END) pending,
        SUM(CASE WHEN status IN('valid','redeemed') THEN 1 ELSE 0 END) approved,
        SUM(CASE WHEN status='invalid' THEN 1 ELSE 0 END) invalid
      FROM referral_commissions WHERE ${where}`, arg) || {};
    // Clientes (linhas do streaming) com código.
    const clients = all('SELECT line_id, code FROM referral_codes ORDER BY line_id').map((rc) => {
      const l = cachedLine(rc.line_id);
      const agg = aggFor('referrer_line_id=? AND affiliate_id IS NULL', rc.line_id);
      const bal = refBalance(rc.line_id);
      return {
        kind: 'line', id: rc.line_id, lineId: rc.line_id, code: rc.code,
        name: l ? (profileOf(l.id).name || l.username) : `#${rc.line_id}`, username: l ? l.username : '',
        total: agg.total || 0, pending: agg.pending || 0, approved: agg.approved || 0, invalid: agg.invalid || 0,
        availableCents: bal.availableCents, paidCents: bal.paidCents, reservedCents: bal.reservedCents,
      };
    });
    // Colaboradores/parceiros (só indicam).
    const affs = all('SELECT id, name, username, code, line_id FROM affiliates ORDER BY id').map((a) => {
      const agg = aggFor('affiliate_id=?', a.id);
      const bal = refBalance({ aff: a.id });
      return {
        kind: 'aff', id: a.id, code: a.code, name: `${a.name || a.username} (parceiro)`, username: a.username, hasAccess: !!a.line_id,
        total: agg.total || 0, pending: agg.pending || 0, approved: agg.approved || 0, invalid: agg.invalid || 0,
        availableCents: bal.availableCents, paidCents: bal.paidCents, reservedCents: bal.reservedCents,
      };
    });
    const list = [...clients, ...affs].filter((c) => c.total > 0 || c.availableCents > 0 || c.paidCents > 0 || c.kind === 'aff');
    const payouts = all("SELECT * FROM referral_payouts WHERE status IN('review','processing') ORDER BY id DESC").map(payoutView);
    const marketing = Array.isArray(appSettings().marketing_assets) ? appSettings().marketing_assets : [];
    return { clients: list, payouts, config: refConfig(), marketing };
  },
  'GET /indicacoes/:lineId': (ctx) => {
    const lineId = Number(ctx.params.lineId);
    const l = cachedLine(lineId);
    const commissions = all('SELECT * FROM referral_commissions WHERE referrer_line_id=? AND affiliate_id IS NULL ORDER BY id DESC', lineId).map(commissionView);
    const payouts = all('SELECT * FROM referral_payouts WHERE line_id=? AND affiliate_id IS NULL ORDER BY id DESC', lineId).map(payoutView);
    const pk = one('SELECT key_type, key_masked FROM pix_keys WHERE line_id=?', lineId);
    return {
      kind: 'line', lineId, code: (one('SELECT code FROM referral_codes WHERE line_id=?', lineId) || {}).code || '',
      name: l ? (profileOf(l.id).name || l.username) : `#${lineId}`, username: l ? l.username : '',
      balance: refBalance(lineId), commissions, payouts, pixKey: pk ? { type: pk.key_type, masked: pk.key_masked } : null,
    };
  },
  'GET /indicacoes/aff/:id': (ctx) => {
    const id = Number(ctx.params.id);
    const a = one('SELECT * FROM affiliates WHERE id=?', id);
    if (!a) fail(404, 'Parceiro não encontrado.');
    const commissions = all('SELECT * FROM referral_commissions WHERE affiliate_id=? ORDER BY id DESC', id).map(commissionView);
    const payouts = all('SELECT * FROM referral_payouts WHERE affiliate_id=? ORDER BY id DESC', id).map(payoutView);
    return {
      kind: 'aff', affiliateId: id, code: a.code, name: `${a.name || a.username} (parceiro)`, username: a.username,
      email: a.email || '', whatsapp: a.whatsapp || '', hasAccess: !!a.line_id,
      balance: refBalance({ aff: id }), commissions, payouts, pixKey: a.pix_masked ? { type: a.pix_type, masked: a.pix_masked } : null,
    };
  },
  'POST /indicacoes/verify-aff/:id': async (ctx) => {
    const id = Number(ctx.params.id);
    const results = await verifyOwnerCommissions({ aff: id });
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'referral.verify', ok: true, detail: `parceiro #${id}: ${results.length} verificada(s)`, ip: ctx.ip });
    return { ok: true, results, balance: refBalance({ aff: id }) };
  },
  // Verificar UMA comissão (consulta Mercado Pago + fornecedor).
  'POST /indicacoes/commission/:id/verify': async (ctx) => ({ ok: true, ...(await verifyCommission(Number(ctx.params.id))) }),
  // Verificar TODAS as indicações pendentes/válidas de um cliente.
  'POST /indicacoes/verify-client/:lineId': async (ctx) => {
    const lineId = Number(ctx.params.lineId);
    const results = await verifyClientCommissions(lineId);
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'referral.verify', ok: true, detail: `cliente #${lineId}: ${results.length} verificada(s)`, ip: ctx.ip });
    return { ok: true, results, balance: refBalance(lineId) };
  },
  // Ajuste manual (aprovar/recusar à mão).
  'POST /indicacoes/commission/:id/status': (ctx) => {
    const r = adminSetCommission(Number(ctx.params.id), String(ctx.body.status || ''), 'Ajuste manual do administrador');
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'referral.commission.manual', ok: true, detail: `#${ctx.params.id} -> ${r.status}`, ip: ctx.ip });
    return { ok: true, ...r };
  },
  // Ajuste manual de saldo por código (testes/correções). Valor em reais (aceita negativo).
  'POST /indicacoes/credit': (ctx) => {
    const code = String(ctx.body.code || '').trim();
    const reais = Number(String(ctx.body.reais ?? ctx.body.amount ?? '').toString().replace(',', '.'));
    const cents = Math.round((reais || 0) * 100);
    const r = adminAdjustByCode(code, cents, String(ctx.body.note || 'Ajuste manual (painel)'));
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'referral.balance.adjust', ok: true, detail: `${code} ${cents >= 0 ? '+' : ''}${cents}c`, ip: ctx.ip });
    return { ok: true, ...r };
  },
  // Saques: marcar como pago (exige confirmação no frontend) / recusar.
  'POST /payouts/:id/pay': (ctx) => {
    const r = markPayoutPaid(Number(ctx.params.id), ctx.adminName, ctx.body.proof);
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'referral.payout.paid', ok: true, detail: `saque #${ctx.params.id}`, ip: ctx.ip });
    return { ok: true, ...r };
  },
  'POST /payouts/:id/reject': (ctx) => {
    const r = rejectPayout(Number(ctx.params.id), ctx.adminName, ctx.body.reason);
    audit({ actorType: 'admin', actorId: ctx.session.subject, actorName: ctx.adminName, action: 'referral.payout.reject', ok: true, detail: `saque #${ctx.params.id}`, ip: ctx.ip });
    return { ok: true, ...r };
  },
};

// Visões da gestão de indicações (não expõem dados sensíveis desnecessários).
function commissionView(c) {
  return {
    id: c.id, code: c.code, orderRef: c.order_ref,
    buyer: c.buyer_label || c.buyer_username || 'Indicação', buyerUsername: c.buyer_username || '',
    amountCents: c.amount_cents, orderAmountCents: c.order_amount_cents,
    status: c.status, note: c.verify_note || '', createdAt: c.created_at, validatedAt: c.validated_at,
  };
}
function payoutView(p) {
  let clientName; let clientUsername = ''; let isAff = false;
  if (p.affiliate_id) {
    const a = one('SELECT name, username FROM affiliates WHERE id=?', p.affiliate_id) || {};
    clientName = (a.name || a.username || `parceiro #${p.affiliate_id}`) + ' (parceiro)'; clientUsername = a.username || ''; isAff = true;
  } else {
    const l = cachedLine(p.line_id);
    clientName = l ? (profileOf(l.id).name || l.username) : `#${p.line_id}`; clientUsername = l ? l.username : '';
  }
  return {
    id: p.id, lineId: p.line_id, affiliateId: p.affiliate_id || null, isAffiliate: isAff,
    clientName, clientUsername, kind: p.kind, amountCents: p.amount_cents, days: p.days, status: p.status,
    pixMasked: p.pix_key_masked || '', adminName: p.admin_name || '', proof: p.proof || '', note: p.note || '',
    createdAt: p.created_at, updatedAt: p.updated_at,
  };
}

function migrationItems(items) {
  if (!Array.isArray(items) || !items.length) fail(400, 'Envie a lista de itens do lote.');
  if (items.length > 50) fail(400, 'Limite de 50 itens por lote (documentação).');
  if (items.some((x) => !x || typeof x !== 'object' || Array.isArray(x))) fail(400, 'Cada item do lote precisa ser um objeto.');
  return items;
}

