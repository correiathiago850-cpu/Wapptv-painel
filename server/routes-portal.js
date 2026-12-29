// Rotas /api/portal/* (área do cliente). O cliente entra com o mesmo usuário e
// senha dos aplicativos. Como a senha é conferida (ANALISE.md, item 8):
//   1) Se o "Link do servidor" estiver configurado, o backend pergunta ao próprio
//      servidor (player_api.php, padrão Xtream) se usuário e senha são válidos.
//   2) Senão, compara com a senha que GET /lines devolver para essa linha.
// A senha nunca é gravada em texto: o link pronto do cliente fica criptografado na sessão.
import { apkOn, apkInfo } from './apk.js';
import * as CAT from './catalog.js';
import { api, listFrom } from './supplier.js';
import { requestActivation, checkActivation, refreshPending, outcome, loginOnly } from './apps.js';
import { syncLines, cachedLineByUsername, cachedLine, fetchLineWithPassword } from './lines.js';
import { one, all, run, audit, appSettings, siteWhatsapp } from './db.js';
import { createSession, destroySession, destroySessionsOf, sessionCookie, loginAllowed, loginFailed, loginOk, safeEqual } from './auth.js';
import { seal, open } from './crypto-box.js';
import { readLoginToken, samePassword } from './login-link.js';
import { fail, situation, daysLeft, str, wa, nowIso, log, phoneOrFail } from './util.js';
import { checkCoupon, isFirstOnly, deviceOf, ensureDevice, usedOnce, cpfKey, couponByCode, alreadyCustomer, usedCode } from './coupons.js';
import { createOffer, currentPlan, offerBy, planOptions, contact, payMethod, savedCard, savedCardSub, keepsCard, refusedCard } from './offers.js';
import { emailLinks, setOptout } from './email.js';
import { mpConfig, createPreference, createPixPayment, createCardPayment, setSubscriptionCard, getSubscription, getPayment, findPaymentByRef } from './mercadopago.js';
import { noteRepeat } from './trial-repeats.js';
import { FINAL, createOrder, fulfillOrder, orderByRef, orderPublic, fulfillFreeTrial, existingTrialCredentials, reserveFreeTrial, releaseFreeTrial, trialRef } from './checkout.js';
import { trialKey } from './client-ip.js';
import { tvStart, tvLink, tvStatus, tvTag, tvTrialUsed } from './tv.js';
import { refOwner, refConfig, balance, clientHistory, clientPayouts, getPixKeyMasked, setPixKey, requestPixPayout, requestDaysPayout, daySwapOptions } from './referrals.js';
import { activateCardSubscription, cancelCardSubscription, subByLine, handleSubscriptionWebhook, canKeepCard, switchPlanSameCard } from './subscriptions.js';
import { activatePixAuto, cancelPixAuto, pixAutoByLine, applyPixAutoPayment } from './subscriptions-pix.js';
import { asaasConfig, getPayment as asaasGetPayment } from './asaas.js';
import { contactAll } from './promos.js';
import { noteConsent, waOptin } from './whatsapp.js';
import { track, trackClick, linkVisitor, cartOf, claimCart } from './funnel.js';
import { createPixForOrder, fetchOrderPayment, pixGateway, pixReady } from './pix.js';

// Confirmação do pagamento em SEGUNDO PLANO: a tela do checkout consulta o pedido
// a cada 2-3s e precisa de resposta INSTANTÂNEA. As chamadas ao Mercado Pago e ao
// fornecedor são lentas (podem levar segundos), então rodamos fora da resposta.
// O Set evita disparar várias confirmações ao mesmo tempo para o mesmo pedido.
// Aviso do banco que não deu para processar: responde erro, e o banco avisa de novo.
// (Antes respondia "ok" e o pagamento ficava parado para sempre.) Id inexistente: ignora.
function webhookFailed(bank, e) {
  log(`Webhook ${bank} falhou:`, e.message);
  if ([400, 404].includes(e.status)) return { ok: true };
  return fail(503, 'Tente de novo.');
}
const confirming = new Set();
function confirmOrderBg(ref, pid) {
  if (!pid || confirming.has(ref)) return;
  confirming.add(ref);
  (async () => {
    const t0 = Date.now();
    try {
      let order = orderByRef(ref);
      if (!order || FINAL.includes(order.status) || (order.status === 'error' && !(order.retry_at && order.retry_at <= nowIso()))) return;
      const payment = await fetchOrderPayment(order, pid); // busca no gateway certo (MP ou Asaas)
      const t1 = Date.now();
      const refOk = payment.external_reference === order.ref || payment.external_reference === `order:${order.ref}`; // sem o código deste pedido não vale
      if (refOk && payment.status === 'approved') {
        await fulfillOrder(order, payment);
        log('Confirmação 2º plano', ref, 'getPayment=', (t1 - t0) + 'ms', 'fulfill=', (Date.now() - t1) + 'ms');
      } else if (payment && payment.status && payment.status !== order.mp_status) {
        run('UPDATE checkout_orders SET mp_status = ?, updated_at = ? WHERE id = ?', payment.status, nowIso(), order.id);
        log('Checkout: pagamento ainda não aprovado', ref, 'status=', payment.status, 'ref_mp=', payment.external_reference);
      }
    } catch (e) {
      log('Confirmação em 2º plano falhou:', ref, e.message);
    } finally {
      confirming.delete(ref);
    }
  })();
}

const pubSettings = () => {
  const s = appSettings();
  // Links do SITE (não os do aplicativo): mudar os botões do app não quebra o portal.
  return { waOptin: waOptin(), companyName: s.company_name, supportWhatsapp: siteWhatsapp(), supportHours: s.support_hours, whatsappMessage: s.whatsapp_message, allowPasswordChange: s.allow_client_password_change, allowPackageChange: s.allow_client_package_change, faq: s.faq, createUrl: emailLinks().checkout, renewUrl: emailLinks().checkout, playstoreUrl: s.playstore_url || '', appstoreUrl: s.appstore_url || '', apkDownload: apkOn(), boletoEnabled: mpConfig().configured, pixGateway: pixGateway() };
};
const profileOf = (id) => one('SELECT name, email, phone FROM profiles WHERE line_id = ?', id) || {};
// Completa o perfil com os dados digitados no checkout (compra ou teste), caso ainda
// faltem. Procura pelo usuário, pelo pedido ligado à linha e pelo registro do teste.
// Funciona também para quem comprou/testou antes desta correção.
export function ensureProfile(l) {
  const p = profileOf(l.id);
  if (p.name && p.email && p.phone) return p;
  const src = [
    one('SELECT name, email, phone FROM checkout_profiles WHERE username = ?', String(l.username || '')),
    one("SELECT payer_name AS name, payer_email AS email, payer_whatsapp AS phone FROM checkout_orders WHERE line_id = ? AND (payer_email != '' OR payer_name != '') ORDER BY id DESC LIMIT 1", l.id),
    one("SELECT NULL AS name, email, whatsapp AS phone FROM free_trials WHERE username = ? ORDER BY id DESC LIMIT 1", String(l.username || '')),
  ].filter(Boolean);
  const pick = (k) => p[k] || src.map((x) => x[k]).find((v) => v && String(v).trim()) || null;
  const next = { name: pick('name'), email: pick('email'), phone: pick('phone') };
  if (next.name === (p.name || null) && next.email === (p.email || null) && next.phone === (p.phone || null)) return p;
  try {
    run(`INSERT INTO profiles(line_id, name, email, phone, updated_at) VALUES(?,?,?,?,?)
         ON CONFLICT(line_id) DO UPDATE SET name=excluded.name, email=excluded.email, phone=excluded.phone, updated_at=excluded.updated_at`,
      l.id, next.name, next.email, next.phone, nowIso());
  } catch { /* best-effort */ }
  return next;
}
function customerView(l) {
  const p = ensureProfile(l);
  return {
    username: l.username, status: l.status, isTrial: l.isTrial, expDate: l.expDate, daysLeft: daysLeft(l), situation: situation(l),
    // Rótulo do plano exibido ao cliente (apenas visual; não afeta a assinatura).
    plan: { id: l.planId, name: 'Pacote Wapp TV' }, addons: (l.addons || []).map((id) => CAT.ADDONS.find((a) => a.id === id)?.name).filter(Boolean),
    // Pacote atual como UM nome só (IPTV+P2P pareados por país).
    package: { name: CAT.combinedName(l.packageIptv, l.packageP2p), iptv: l.packageIptv ?? null, p2p: l.packageP2p ?? null },
    // WhatsApp: o da conta no fornecedor; se não houver, o informado no checkout.
    whatsapp: l.whatsapp || p.phone || null, createdAt: l.createdAt, profile: { name: p.name || null, email: p.email || null, phone: p.phone || null },
  };
}
const pubPay = (p) => ({ id: p.id, amountCents: p.amount_cents, method: p.method, paidAt: p.paid_at, periodDays: p.period_days, periodMonths: p.period_months, reference: p.reference });

// Código de indicação do cliente (gera na primeira vez e reaproveita depois).
export function ensureReferralCode(lineId) {
  const row = one('SELECT code FROM referral_codes WHERE line_id = ?', lineId);
  if (row) return row.code;
  let code = '';
  for (let i = 0; i < 25; i++) {
    code = 'WAPP' + Math.random().toString(36).slice(2, 7).toUpperCase();
    if (!one('SELECT code FROM referral_codes WHERE code = ?', code)) break;
  }
  run('INSERT INTO referral_codes(line_id, code, created_at) VALUES(?,?,?)', lineId, code, nowIso());
  return code;
}

// Link do servidor com o usuário e a senha do cliente (só username e password mudam).
function buildServerUrl(username, password) {
  const tpl = String(appSettings().server_url || '').trim();
  if (!tpl) return null;
  try {
    const u = new URL(tpl);
    u.searchParams.set('username', username);
    u.searchParams.set('password', password);
    return u.toString();
  } catch { return null; }
}

// Confere usuário e senha no servidor configurado (player_api.php).
async function checkOnServer(username, password) {
  const tpl = String(appSettings().server_url || '').trim();
  if (!tpl) return null; // não configurado
  const u = new URL(tpl);
  const check = new URL('/player_api.php', u.origin);
  check.searchParams.set('username', username);
  check.searchParams.set('password', password);
  try {
    const r = await fetch(check, { signal: AbortSignal.timeout(10_000), headers: { Accept: 'application/json' } });
    const j = await r.json().catch(() => null);
    const auth = j?.user_info?.auth;
    return auth === 1 || auth === '1' || auth === true;
  } catch (e) {
    log('Servidor de acesso não respondeu à verificação de login:', e.message);
    fail(503, 'Não foi possível confirmar seu acesso agora. Tente de novo em instantes.');
  }
}

/** Confere usuário e senha do app (teste ou ativo). Usado aqui e no portal do colaborador. */
export async function verifyCustomer(username, password) {
  let line = await fetchLineWithPassword(username);
  let valid;
  if (line && line.password != null && String(line.password) !== '') {
    valid = safeEqual(String(line.password), password);
  } else {
    const srv = await checkOnServer(username, password);
    if (srv === null) fail(503, 'Login indisponível: a API não informa a senha e o "Endereço do servidor" não está configurado no painel.');
    valid = srv;
    if (valid && !line) {
      await syncLines();
      line = cachedLineByUsername(username);
      if (!line) { await syncLines({ force: true }); line = cachedLineByUsername(username); }
    }
  }
  return { valid: Boolean(valid), line };
}

function me(ctx) {
  if (!ctx.session) fail(401, 'Sessão inválida ou expirada.');
  const l = cachedLine(ctx.session.subject);
  if (!l || l.trash) fail(401, 'Sessão inválida ou expirada.');
  return l;
}

// Regras de quem pode entrar no portal + abertura da sessão (senha ou link do e-mail).
export function openPortal(ctx, line, username, password) {
  // Contas "somente app": usuários que o lojista marcou para NÃO acessar o portal
  // do cliente (ex.: conta de teste). Continuam funcionando no aplicativo.
  const blocked = (appSettings().portal_blocked_usernames || []).map((u) => String(u).trim().toLowerCase()).filter(Boolean);
  if (blocked.includes(username.toLowerCase())) {
    audit({ actorType: 'customer', actorId: line.id, actorName: line.username, action: 'portal.login', ok: false, detail: 'conta somente-app (bloqueada no portal)', ip: ctx.ip });
    fail(403, 'Esta conta é somente para o aplicativo e não tem acesso ao portal do cliente.');
  }
  // Contas criadas ANTES da data configurada não entram no portal (continuam no app).
  // A data vale a partir de 00:00 no horário de Brasília. Contas sem data de criação passam.
  const cutoffDay = String(appSettings().portal_block_created_before || '').trim();
  // Usuários na lista de exceções continuam entrando mesmo criados antes da data.
  const allowed = (appSettings().portal_allowed_usernames || []).map((u) => String(u).trim().toLowerCase()).filter(Boolean);
  if (/^\d{4}-\d{2}-\d{2}$/.test(cutoffDay) && line.createdAt && !allowed.includes(username.toLowerCase())) {
    const cutoff = Date.parse(`${cutoffDay}T00:00:00-03:00`);
    const created = Date.parse(line.createdAt);
    if (Number.isFinite(cutoff) && Number.isFinite(created) && created < cutoff) {
      audit({ actorType: 'customer', actorId: line.id, actorName: line.username, action: 'portal.login', ok: false, detail: `conta criada antes de ${cutoffDay} (bloqueada no portal)`, ip: ctx.ip });
      fail(403, 'Sua conta não tem acesso ao portal do cliente. Fale com o suporte pelo WhatsApp.');
    }
  }
  const sid = createSession('customer', line.id, ctx.ip);
  const url = buildServerUrl(line.username, password);
  if (url) run('UPDATE sessions SET extra = ? WHERE id = ?', seal(url), sid);
  ctx.setCookie(sessionCookie('customer', sid, ctx.secure));
  audit({ actorType: 'customer', actorId: line.id, actorName: line.username, action: 'portal.login', line, ok: true, ip: ctx.ip });
}

// Cache em memória da lista de aplicativos do fornecedor (acelera a aba "Aplicativos").
let _appsListCache = { at: 0, raw: [] };

// Teste que veio por indicação e assina pelo link pessoal: a comissão de quem indicou continua valendo.
const promoRef = (l, p) => (l.isTrial && !alreadyCustomer({ email: p.email, phone: p.whatsapp, cpf: p.cpf }) ? trialRef({ username: l.username, email: p.email, phone: p.whatsapp }) || undefined : undefined);
export const portalRoutes = {
  'GET /public': () => pubSettings(),

  'POST /auth/login': async (ctx) => {
    const username = String(ctx.body.username || '').trim();
    const password = String(ctx.body.password || '');
    if (!username || !password || username.length > 60 || password.length > 100) fail(400, 'Informe usuário e senha.');
    const key = `cli:${ctx.ip}`;
    const keyUser = `cliu:${username}`;
    if (!loginAllowed(key) || !loginAllowed(keyUser)) fail(429, 'Muitas tentativas. Aguarde 15 minutos e tente de novo.');

    // Validação do login em duas frentes, nesta ordem:
    //  1) API do fornecedor: se ela entrega a senha da linha, conferimos aqui.
    //     Funciona mesmo quando o servidor de streaming bloqueia o IP da nuvem.
    //  2) Servidor de streaming (player_api.php): usado só quando a API NÃO
    //     informa a senha. Depende do "Endereço do servidor" e de o servidor
    //     aceitar o acesso do painel.
    const { valid, line } = await verifyCustomer(username, password);
    if (!valid || !line || line.trash) {
      loginFailed(key); loginFailed(keyUser);
      audit({ actorType: 'customer', actorName: username.slice(0, 60), action: 'portal.login', ok: false, detail: valid && !line ? 'acesso válido, mas linha não encontrada na API' : 'credenciais inválidas', ip: ctx.ip });
      fail(401, valid && !line ? 'Seu acesso existe, mas sua conta ainda não aparece no sistema. Fale com o suporte.' : 'Usuário ou senha incorretos.');
    }
    openPortal(ctx, line, username, password);
    loginOk(key); loginOk(keyUser);
    return { ok: true };
  },
  // Link do e-mail (teste e compra): entra sem digitar, enquanto valer e a senha for a mesma.
  'POST /auth/link': async (ctx) => {
    const key = `cli:${ctx.ip}`;
    if (!loginAllowed(key)) fail(429, 'Muitas tentativas. Aguarde 15 minutos e tente de novo.');
    const d = readLoginToken(ctx.body?.t);
    if (!d) { loginFailed(key); fail(401, 'Este link venceu. Entre com usuário e senha.'); }
    const line = await fetchLineWithPassword(d.u);
    if (!line || line.trash || Number(line.id) !== d.l || !samePassword(d, line.password)) fail(401, 'Este link não vale mais. Entre com usuário e senha.');
    openPortal(ctx, line, d.u, line.password || '');
    return { ok: true };
  },
  'POST /auth/logout': (ctx) => { destroySession(ctx.req, 'customer'); ctx.setCookie(sessionCookie('customer', null, ctx.secure)); return { ok: true }; },

  // Troca de senha feita pelo APP (sem cookie/sessão). A API Key NUNCA sai do servidor.
  // O app envia usuário + senha atual + nova; aqui conferimos a senha atual e
  // chamamos a API admin (PATCH /lines/recreate/{id}) para aplicar a nova.
  'POST /app/change-password': async (ctx) => {
    if (!appSettings().allow_client_password_change) fail(403, 'A troca de senha pelo cliente está desativada.');
    const username = String(ctx.body.username || '').trim();
    const cur = String(ctx.body.current || '');
    const next = String(ctx.body.next || '');
    if (!username) fail(400, 'Informe o usuário.');
    const key = `apppw:${ctx.ip}`;
    if (!loginAllowed(key)) fail(429, 'Muitas tentativas. Aguarde 15 minutos e tente de novo.');
    if (!/^[A-Za-z0-9@#$%&*_.!-]{6,60}$/.test(next)) fail(400, 'Nova senha: de 6 a 60 caracteres (letras, números e @ # $ % & * _ - . !).');
    let okCur = await checkOnServer(username, cur);
    let line = null;
    if (okCur === null) {
      const x = await fetchLineWithPassword(username);
      if (x && x.password === null) fail(503, 'Troca indisponível: configure o "Endereço do servidor" no painel (a API não informa a senha da linha).');
      okCur = Boolean(x && safeEqual(x.password, cur));
      line = x;
    }
    if (!okCur) { loginFailed(key); fail(400, 'Senha atual incorreta.'); }
    if (!line) {
      await syncLines();
      line = cachedLineByUsername(username);
      if (!line) { await syncLines({ force: true }); line = cachedLineByUsername(username); }
    }
    if (!line || line.trash) fail(404, 'Conta não encontrada.');
    loginOk(key);
    await api('PATCH', `/lines/recreate/${line.id}`, { body: { password: next } });
    audit({ actorType: 'customer', actorId: line.id, actorName: line.username, action: 'app.change_password', line, endpoint: 'PATCH /lines/recreate/{id}', ok: true, ip: ctx.ip });
    return { ok: true };
  },

  'GET /me': async (ctx) => {
    if (!ctx.session) fail(401, 'Sessão inválida ou expirada.');
    // Rápido: responde já com o cache. Só espera a API se a linha ainda não
    // estiver no cache (ex.: servidor reiniciou). Caso contrário, atualiza em
    // segundo plano para a próxima vez, sem travar a tela do cliente.
    if (cachedLine(ctx.session.subject)) syncLines().catch(() => {});
    else await syncLines({ force: true }).catch(() => {});
    const l = me(ctx);
    const lp = one("SELECT * FROM payments WHERE line_id = ? AND status = 'valid' ORDER BY paid_at DESC LIMIT 1", l.id);
    // SEGURANÇA: o portal NUNCA recebe o link/endereço do servidor (lista m3u8).
    // O link pronto continua guardado criptografado na sessão (ctx.session.extra)
    // só para uso interno do servidor; não é mais exposto ao cliente.
    const packages = appSettings().allow_client_package_change ? CAT.COMBINED_PACKAGES.map((c) => ({ key: c.key, name: c.name, group: c.group })) : [];
    return { account: customerView(l), lastPayment: lp ? pubPay(lp) : null, settings: pubSettings(), access: null, packages };
  },

  // Troca o pacote do cliente: UM nome -> muda IPTV e P2P de uma vez (PATCH manage-plan).
  'POST /me/package': async (ctx) => {
    if (!appSettings().allow_client_package_change) fail(403, 'A troca de pacote pelo cliente está desativada.');
    const l = me(ctx);
    const combo = CAT.combinedByKey(ctx.body.key);
    if (!combo) fail(400, 'Pacote inválido.');
    // Já está nesse pacote? Evita chamada desnecessária à API.
    if (Number(l.packageIptv) === combo.iptv && String(l.packageP2p) === combo.p2p) {
      return { account: customerView(l) };
    }
    await api('PATCH', `/lines/manage-plan/${l.id}`, { body: { package_iptv: combo.iptv, package_p2p: combo.p2p } });
    audit({ actorType: 'customer', actorId: l.id, actorName: l.username, action: 'portal.change_package', line: l, endpoint: 'PATCH /lines/manage-plan/{id}', ok: true, detail: combo.name, ip: ctx.ip });
    await syncLines({ force: true }).catch(() => {});
    const fresh = cachedLine(l.id) || { ...l, packageIptv: combo.iptv, packageP2p: combo.p2p };
    return { account: customerView(fresh) };
  },
  'PATCH /me': (ctx) => {
    const l = me(ctx);
    const b = ctx.body;
    // Nome e e-mail ficam no banco próprio. WhatsApp é dado da linha na API.
    if (b.name !== undefined || b.email !== undefined) {
      const p = { ...profileOf(l.id) };
      if (b.name !== undefined) p.name = str(b.name, 120, 'Nome');
      if (b.email !== undefined) {
        p.email = str(b.email, 160, 'E-mail');
        if (p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) fail(400, 'E-mail inválido.');
      }
      run('INSERT INTO profiles(line_id, name, email, updated_at) VALUES(?,?,?,?) ON CONFLICT(line_id) DO UPDATE SET name=excluded.name, email=excluded.email, updated_at=excluded.updated_at', l.id, p.name || null, p.email || null, nowIso());
      audit({ actorType: 'customer', actorId: l.id, actorName: l.username, action: 'portal.update_profile', line: l, ok: true, ip: ctx.ip });
    }
    if (b.whatsapp !== undefined && b.whatsapp !== '') {
      const w = wa(b.whatsapp);
      // Guarda também no perfil (o portal mostra daqui se o fornecedor não devolver).
      try { run('INSERT INTO profiles(line_id, phone, updated_at) VALUES(?,?,?) ON CONFLICT(line_id) DO UPDATE SET phone=excluded.phone, updated_at=excluded.updated_at', l.id, w, nowIso()); } catch { /* best-effort */ }
      return api('PATCH', `/lines/${l.id}`, { body: { whatsapp: w } }).then(() => {
        audit({ actorType: 'customer', actorId: l.id, actorName: l.username, action: 'portal.update_whatsapp', line: l, endpoint: 'PATCH /lines/{id}', ok: true, ip: ctx.ip });
        return { account: customerView({ ...l, whatsapp: w }) };
      });
    }
    return { account: customerView(l) };
  },
  // PATCH /lines/recreate/{id}: troca a senha (que é a mesma dos aplicativos)
  'POST /me/password': async (ctx) => {
    if (!appSettings().allow_client_password_change) fail(403, 'A troca de senha pelo cliente está desativada.');
    const l = me(ctx);
    const cur = String(ctx.body.current || '');
    const next = String(ctx.body.next || '');
    if (!/^[A-Za-z0-9@#$%&*_.!-]{6,60}$/.test(next)) fail(400, 'Nova senha: de 6 a 60 caracteres (letras, números e @ # $ % & * _ - . !).');
    let okCur = await checkOnServer(l.username, cur);
    if (okCur === null) { const x = await fetchLineWithPassword(l.username); okCur = Boolean(x?.password && safeEqual(x.password, cur)); }
    if (!okCur) fail(400, 'Senha atual incorreta.');
    await api('PATCH', `/lines/recreate/${l.id}`, { body: { password: next } });
    audit({ actorType: 'customer', actorId: l.id, actorName: l.username, action: 'portal.change_password', line: l, endpoint: 'PATCH /lines/recreate/{id}', ok: true, ip: ctx.ip });
    destroySessionsOf('customer', l.id);
    const sid = createSession('customer', l.id, ctx.ip);
    const url = buildServerUrl(l.username, next);
    if (url) run('UPDATE sessions SET extra = ? WHERE id = ?', seal(url), sid);
    ctx.setCookie(sessionCookie('customer', sid, ctx.secure));
    return { ok: true };
  },

  // Parar (ou voltar) a receber promoções por e-mail.
  'POST /email-unsubscribe': (ctx) => { if (!setOptout(ctx.query.t, ctx.query.voltar !== '1')) fail(400, 'Link inválido.'); return { ok: true }; },

  // Planos ativos para o checkout público (sem login).
  'GET /public-plans': (ctx) => (ensureDevice(ctx), {
    items: all('SELECT * FROM sale_plans WHERE active = 1 ORDER BY sort, id').map((r) => {
      let features = [];
      try { features = JSON.parse(r.features || '[]'); } catch { features = []; }
      return { id: r.id, name: r.name, priceCents: r.price_cents, oldPriceCents: r.old_price_cents || 0, days: r.days, screens: r.screens, isTest: !!r.is_test, badge: r.badge || null, features, image: r.image || '' };
    }),
  }),

  // Valida um cupom no checkout público (sem login). Não consome o uso aqui;
  // o uso é contado quando o pagamento for confirmado (fase do Mercado Pago).
  'GET /validate-coupon': (ctx) => {
    const price = Math.max(0, Number(ctx.query.priceCents) || 0);
    if (ctx.query.volta && ctx.query.email) claimCart(ctx.query.volta, ctx.query.email);
    const plan = ctx.query.planId ? one('SELECT * FROM sale_plans WHERE id=? AND active=1', Number(ctx.query.planId)) : null;
    const r = checkCoupon(ctx.query.code, { plan, email: ctx.query.email, priceCents: price, device: ensureDevice(ctx), lineId: ctx.session ? cachedLine(ctx.session.subject)?.id : null });
    if (!r.ok) return { valid: false, message: r.message };
    const c = r.coupon; const discount = r.discount;
    if (!discount && r.bonusDays) return { valid: true, code: c.code, discountCents: 0, finalCents: plan ? plan.price_cents : price, label: `+${r.bonusDays} dias grátis` };
    const finalCents = Math.max(0, (plan ? plan.price_cents : price) - discount);
    if (c.type === 'price') return { valid: true, code: c.code, discountCents: discount, finalCents, closed: true, label: 'Preço da promoção' };
    const label = c.type === 'months' ? `Pague só ${c.value} meses` : c.type === 'percent' ? `${c.value}% de desconto` : `R$ ${(c.value / 100).toFixed(2).replace('.', ',')} de desconto`;
    return { valid: true, code: c.code, discountCents: discount, finalCents, label };
  },

  // Registro de visita (contador do site). Público, leve e nunca quebra.
  // Guarda só uma marca anônima (gerada no navegador) + a página + o horário.
  // Página "Baixar o aplicativo" (Android).
  'GET /app-android': async () => {
    const base = { enabled: apkOn(), playstoreUrl: appSettings().playstore_url || '' };
    const v = base.enabled ? await apkInfo() : null;
    return v ? { ...base, version: v.version, size: v.size, date: v.date, android: v.android, notes: (v.notes || []).slice(0, 8) } : base;
  },
  'GET /hit': (ctx) => {
    try {
      const v = String(ctx.query.v || 'anon').replace(/[^a-zA-Z0-9]/g, '').slice(0, 40) || 'anon';
      const p = String(ctx.query.p || '/').slice(0, 60);
      run('INSERT INTO visits(ts, visitor, path) VALUES(?,?,?)', nowIso(), v, p);
      if (ctx.query.e === '1') track(ctx, { v, step: 'entrou', s: ctx.query.s });
    } catch { /* nunca atrapalha o site */ }
    return { ok: 1 };
  },

  // Etapas do funil de vendas (abriu o checkout, escolheu o plano, preencheu os dados...).
  'POST /checkout/step': (ctx) => { try { ensureDevice(ctx); track(ctx, ctx.body || {}); } catch (e) { log('Funil:', e.message); } return { ok: 1 }; },
  'POST /click': (ctx) => { try { trackClick(ctx, ctx.body || {}); } catch (e) { log('Funil:', e.message); } return { ok: 1 }; },
  // Voltou pelo e-mail "faltou pouco": preenche o que a própria pessoa tinha digitado.
  'GET /checkout/volta': (ctx) => cartOf(ctx.query.t),

  // ---------- App de TV: teste automático e QR code (tv.js) ----------
  'POST /tv/start': (ctx) => tvStart(ctx),
  'POST /tv/link': (ctx) => tvLink(ctx, async (u, p) => {
    const key = `tv:${ctx.ip}`;
    if (!loginAllowed(key)) fail(429, 'Muitas tentativas. Aguarde 15 minutos e tente de novo.');
    const r = await verifyCustomer(u, p);
    if (!r.valid && r.line) loginFailed(key);
    return r;
  }),
  'GET /tv/status': (ctx) => tvStatus(ctx),

  // ---------- Checkout com Mercado Pago (Checkout Pro) ----------
  // Base pública do site (para back_urls e webhook do Mercado Pago).
  // Cria o pedido + a preferência e devolve o link de pagamento do Mercado Pago.
  // Quem está logado neste aparelho: o checkout mostra o acesso que será ativado/renovado
  // e já preenche os dados da própria pessoa.
  'GET /checkout/me': (ctx) => {
    const l = ctx.session ? cachedLine(ctx.session.subject) : null;
    if (!l || l.trash) return { logged: false, trialRef: trialRef({ deviceId: ensureDevice(ctx) }) };
    const p = contact(l.id);
    return { logged: true, trialRef: l.isTrial ? trialRef({ username: l.username, email: p.email, phone: p.phone }) : '', username: l.username, isTrial: Boolean(l.isTrial), name: p.name || '', email: p.email || '', phone: p.phone || l.whatsapp || '' };
  },
  // Testou com indicação e voltou por outro navegador ou aparelho: acha o código pelo e-mail ou WhatsApp.
  'POST /checkout/trial-ref': (ctx) => ({ code: trialRef({ email: str(ctx.body?.email, 160), phone: str(ctx.body?.whatsapp, 40) }) }),
  'POST /checkout/create': async (ctx) => {
    const b = ctx.body || {};
    if (!mpConfig().configured) fail(503, 'O pagamento ainda não está disponível. Fale com o suporte.');
    const plan = one('SELECT * FROM sale_plans WHERE id = ? AND active = 1', Number(b.planId));
    if (!plan) fail(400, 'Plano indisponível.');
    { b.whatsapp = phoneOrFail(b.whatsapp); noteConsent(b); }
    const order = createOrder({ type: 'new', plan, payer: { name: b.name, email: b.email, whatsapp: b.whatsapp, cpf: b.cpf, device: deviceOf(ctx.req), deviceId: ensureDevice(ctx), emailSrc: b.em, tv: tvTag(ctx) }, coupon: b.coupon, ref: b.ref });
    const baseUrl = `${ctx.secure ? 'https' : 'http'}://${ctx.req.headers.host}`;
    try {
      const pref = await createPreference({ ref: order.ref, planId: plan.id, planName: plan.name, amountCents: order.amount_cents, payerName: order.payer_name, payerEmail: order.payer_email, type: 'new' }, baseUrl);
      run('UPDATE checkout_orders SET mp_preference_id = ?, updated_at = ? WHERE id = ?', pref.id, nowIso(), order.id);
      return { ref: order.ref, initPoint: pref.initPoint };
    } catch (e) { fail(502, `Não foi possível iniciar o pagamento: ${e.message}`); }
  },

  // BOLETO (Mercado Pago): cria o pedido + uma preferência do Checkout Pro só com boleto
  // e devolve o link. O Mercado Pago coleta o endereço e gera o boleto. Observação: o
  // boleto compensa em 1 a 3 dias úteis (não é na hora), então o acesso sai quando o
  // pagamento é confirmado pelo webhook.
  'POST /checkout/boleto': async (ctx) => {
    const b = ctx.body || {};
    if (!mpConfig().configured) fail(503, 'O boleto do Mercado Pago ainda não está disponível. Fale com o suporte.');
    const plan = one('SELECT * FROM sale_plans WHERE id = ? AND active = 1', Number(b.planId));
    if (!plan) fail(400, 'Plano indisponível.');
    const lineId = ctx.session ? (cachedLine(ctx.session.subject)?.id ?? null) : null;
    if (!lineId || b.whatsapp) { b.whatsapp = phoneOrFail(b.whatsapp); noteConsent(b); }
    const order = createOrder({ type: lineId ? 'renew' : 'new', lineId, plan, payer: { name: b.name, email: b.email, whatsapp: b.whatsapp, cpf: b.cpf, device: deviceOf(ctx.req), deviceId: ensureDevice(ctx), emailSrc: b.em, tv: tvTag(ctx) }, coupon: b.coupon, ref: b.ref });
    const baseUrl = `${ctx.secure ? 'https' : 'http'}://${ctx.req.headers.host}`;
    try {
      const pref = await createPreference({ ref: order.ref, planId: plan.id, planName: plan.name, amountCents: order.amount_cents, payerName: order.payer_name, payerEmail: order.payer_email, type: order.type }, baseUrl, { restrictTo: 'ticket' });
      run('UPDATE checkout_orders SET gateway=?, mp_preference_id=?, updated_at=? WHERE id=?', 'mercadopago', pref.id, nowIso(), order.id);
      return { ref: order.ref, initPoint: pref.initPoint };
    } catch (e) { fail(502, `Não foi possível gerar o boleto: ${e.message}`); }
  },

  // Cria o pedido ANTES do cartão (para ter o valor autoritativo + a Public Key que o
  // Card Brick precisa). A Public Key é pública por natureza (usada no navegador).
  'POST /checkout/order-init': (ctx) => {
    const b = ctx.body || {};
    if (!mpConfig().configured) fail(503, 'O pagamento ainda não está disponível. Fale com o suporte.');
    const plan = one('SELECT * FROM sale_plans WHERE id = ? AND active = 1', Number(b.planId));
    if (!plan) fail(400, 'Plano indisponível.');
    const lineId = ctx.session ? (cachedLine(ctx.session.subject)?.id ?? null) : null;
    if (!lineId || b.whatsapp) { b.whatsapp = phoneOrFail(b.whatsapp); noteConsent(b); }
    const order = createOrder({ type: lineId ? 'renew' : 'new', lineId, plan, payer: { name: b.name, email: b.email, whatsapp: b.whatsapp, cpf: b.cpf, device: deviceOf(ctx.req), deviceId: ensureDevice(ctx), emailSrc: b.em, tv: tvTag(ctx) }, coupon: b.coupon, ref: b.ref });
    return { ref: order.ref, amountCents: order.amount_cents, nextCents: order.type === 'new' && !isFirstOnly(order.coupon_code) && order.next_cents > order.amount_cents ? order.next_cents : null, days: order.days, publicKey: mpConfig().publicKey };
  },

  // Cartão transparente: recebe o TOKEN do cartão (gerado no navegador pelo Card Brick)
  // e cria o pagamento. Os dados do cartão nunca passam aqui — só o token.
  'POST /checkout/card': async (ctx) => {
    const b = ctx.body || {};
    const order = orderByRef(b.ref) || fail(404, 'Pedido não encontrado.');
    // Já pago (mesmo que o acesso ainda não tenha saído): nunca cobra de novo.
    if (order.paid_at || FINAL.includes(order.status) || ['error', 'processing', 'mismatch'].includes(order.status)) return { id: order.mp_payment_id, status: 'approved', status_detail: 'already' };
    const plan = one('SELECT * FROM sale_plans WHERE id=?', order.plan_id);
    // O CPF só aparece aqui, no cartão: confere o cupom de uso único antes de cobrar.
    const cardCpf = b.payer?.identification?.number;
    if (cpfKey(cardCpf)) {
      if (couponByCode(order.coupon_code)?.once && usedOnce({ cpf: cardCpf })) fail(400, 'Este CPF já usou um cupom de 50%. Ele vale uma única vez por pessoa.');
      if (order.coupon_code && order.type === 'new' && usedCode(order.coupon_code, { cpf: cardCpf })) fail(400, 'Este CPF já usou este cupom. O desconto vale para um pagamento só. Volte e continue sem o cupom.');
      if (order.ref_code && alreadyCustomer({ cpf: cardCpf })) fail(400, 'O código de indicação vale só na primeira assinatura, e este CPF já é de cliente. Volte e continue sem o código.');
      run('UPDATE checkout_orders SET cpf_key=? WHERE id=?', cpfKey(cardCpf), order.id);
    }
    // Compra nova no cartão => vira ASSINATURA: o cartão fica salvo no Mercado Pago e
    // renova sozinho. O acesso é liberado NA HORA (quando a assinatura é autorizada).
    // Cupom "só no primeiro mês" é cobrado UMA vez: se virasse assinatura, o desconto
    // se repetiria em todas as cobranças.
    // Renovação de quem JÁ tinha cartão salvo: o cartão continua salvo no plano escolhido.
    // Cliente que pediu a renovação automática no portal: idem (viu e aceitou o aviso na tela).
    if ((order.type === 'new' || order.auto_renew || keepsCard(order.line_id)) && plan && !plan.is_test && !isFirstOnly(order.coupon_code)) {
      try {
        const r = await activateCardSubscription({ order, plan, cardToken: b.token, payerEmail: b.payer?.email || order.payer_email });
        // Final do cartão, para o cliente reconhecer qual está salvo.
        if (/^\d{4}$/.test(String(b.last4 || ''))) run("UPDATE subscriptions SET card_masked=? WHERE preapproval_id=? AND COALESCE(card_masked,'')=''", `•••• ${b.last4}`, String(r.preapprovalId));
        if (r.approved) return { id: r.preapprovalId, status: 'approved', status_detail: 'subscription' };
        return { id: r.preapprovalId, status: r.status || 'pending', status_detail: 'subscription_pending' };
      } catch (e) { fail(502, e.message || 'Não foi possível processar o cartão.'); }
    }
    // Demais casos (ex.: renovação avulsa): pagamento único.
    // A tentativa anterior ficou sem resposta do banco? Confere antes de cobrar de novo.
    const settle = async (raw) => { await fulfillOrder(orderByRef(order.ref), raw); return { id: raw.id, status: 'approved', status_detail: 'accredited' }; };
    if (order.mp_status === 'timeout') {
      const p = await findPaymentByRef(order.ref).catch(() => fail(503, 'O banco ainda está processando a tentativa anterior. Aguarde 1 minuto antes de tentar de novo.'));
      if (p) return settle(p);
    }
    let pay;
    try {
      pay = await createCardPayment(
        { amountCents: order.amount_cents, description: order.plan_name, ref: order.ref, baseUrl: `${ctx.secure ? 'https' : 'http'}://${ctx.req.headers.host}` },
        { token: b.token, installments: b.installments, payment_method_id: b.payment_method_id, issuer_id: b.issuer_id, payer: b.payer },
      );
    } catch (e) {
      if (e.status === 503 || e.status >= 500) run("UPDATE checkout_orders SET mp_status='timeout', updated_at=? WHERE id=?", nowIso(), order.id);
      fail(502, e.message || 'Não foi possível processar o cartão.');
    }
    run('UPDATE checkout_orders SET mp_payment_id = ?, mp_status = ?, updated_at = ? WHERE id = ?', String(pay.id), pay.status, nowIso(), order.id);
    if (pay.status === 'approved') await settle(pay.raw);
    return { id: pay.id, status: pay.status, status_detail: pay.statusDetail };
  },

  // PIX NA PRÓPRIA TELA (sem redirecionar): gera o QR Code e o copia-e-cola.
  'POST /checkout/pix': async (ctx) => {
    const b = ctx.body || {};
    if (!pixReady()) fail(503, 'O pagamento ainda não está disponível. Fale com o suporte.');
    const plan = one('SELECT * FROM sale_plans WHERE id = ? AND active = 1', Number(b.planId));
    if (!plan) fail(400, 'Plano indisponível.');
    const lineId = ctx.session ? (cachedLine(ctx.session.subject)?.id ?? null) : null;
    if (!lineId || b.whatsapp) { b.whatsapp = phoneOrFail(b.whatsapp); noteConsent(b); }
    const order = createOrder({ type: lineId ? 'renew' : 'new', lineId, plan, payer: { name: b.name, email: b.email, whatsapp: b.whatsapp, cpf: b.cpf, device: deviceOf(ctx.req), deviceId: ensureDevice(ctx), emailSrc: b.em, tv: tvTag(ctx) }, coupon: b.coupon, ref: b.ref });
    const baseUrl = `${ctx.secure ? 'https' : 'http'}://${ctx.req.headers.host}`;
    try {
      // Segue o seletor do painel NA HORA: Asaas gera QR Asaas, Mercado Pago gera QR MP.
      const pix = await createPixForOrder(order, { name: b.name, email: b.email, cpf: b.cpf, whatsapp: b.whatsapp }, baseUrl);
      run('UPDATE checkout_orders SET gateway=?, mp_payment_id=?, mp_status=?, pix_code=?, pix_qr=?, updated_at=? WHERE id=?',
        pix.gateway, String(pix.paymentId), pix.status, pix.copiaCola || '', pix.qrBase64 || '', nowIso(), order.id);
      // Guarda o CPF do cliente já existente (renovação) para os próximos Pix pelo Asaas.
      const cpf = String(b.cpf || '').replace(/\D/g, '');
      if (lineId && cpf.length === 11) { try { run("UPDATE profiles SET cpf=? WHERE line_id=?", cpf, lineId); } catch { /* best-effort */ } }
      return { ref: order.ref, amountCents: order.amount_cents, qrBase64: pix.qrBase64, qrCode: pix.copiaCola };
    } catch (e) { fail(e.status || 502, e.needCpf ? e.message : `Não foi possível gerar o PIX: ${e.message}`); }
  },

  // TESTE GRÁTIS (sem pagamento), limitado a 1 por IP. Cria o teste na hora e devolve o acesso.
  'POST /checkout/free-trial': async (ctx) => {
    const b = ctx.body || {};
    const plan = one('SELECT * FROM sale_plans WHERE id = ? AND active = 1', Number(b.planId));
    if (!plan) fail(400, 'Plano indisponível.');
    if (!plan.is_test || (plan.price_cents || 0) > 0) fail(400, 'Este plano não é um teste grátis.');
    if (!str(b.name, 120) || !str(b.email, 160)) fail(400, 'Preencha seu nome e e-mail para liberar o teste.');
    { b.whatsapp = phoneOrFail(b.whatsapp); noteConsent(b); }
    if (tvTrialUsed(ctx)) fail(409, 'O teste grátis já foi usado nesta TV. Para continuar assistindo, é só escolher um plano. 😊');
    const ipKey = trialKey(ctx.ip);
    if (!ipKey) fail(400, 'Não foi possível identificar sua conexão. Tente de novo.');
    // Limite REAL de teste: por IP (rede /64 no IPv6), por e-mail e por WhatsApp.
    // A vaga é reservada antes de criar o teste, então cliques repetidos e várias
    // abas/navegadores ao mesmo tempo não passam.
    const resv = reserveFreeTrial({ ipKey, email: b.email, whatsapp: b.whatsapp, deviceId: ensureDevice(ctx), ref: b.ref });
    if (resv.reason) {
      audit({ actorType: 'customer', actorName: String(b.email || '').slice(0, 60), action: 'free_trial.blocked', ok: false, detail: `repetido por ${resv.reason} (${ipKey})`, ip: ctx.ip });
      try { noteRepeat({ name: b.name, email: b.email, whatsapp: b.whatsapp, reason: resv.reason, ip: ipKey, deviceId: ensureDevice(ctx) }); } catch (e) { log('Tentativa repetida não anotada:', e.message); }
      // Mesmo aparelho: mostra os dados do teste que ele já tem.
      const prev = resv.reason === 'device' ? existingTrialCredentials(ensureDevice(ctx)) : null;
      if (prev && prev.username) {
        return { paid: true, type: 'trial', existing: true, freeTrial: true, credentials: prev,
          note: 'Você já usou o teste grátis neste aparelho. Aqui estão os dados do teste que você já tem. Para continuar assistindo, é só escolher um plano. 😊' };
      }
      fail(409, resv.reason === 'ip'
        ? 'O teste grátis já foi usado nesta internet. Se foi você, seus dados estão no e-mail que enviamos. Para continuar assistindo, é só escolher um plano. 😊'
        : resv.reason === 'device' ? 'O teste grátis já foi usado neste aparelho. Para continuar assistindo, é só escolher um plano. 😊'
        : 'Este e-mail ou WhatsApp já usou o teste grátis. Para continuar assistindo, é só escolher um plano. 😊');
    }
    let done;
    try {
      const order = createOrder({ type: 'new', plan, payer: { name: b.name, email: b.email, whatsapp: b.whatsapp, cpf: b.cpf, device: deviceOf(ctx.req), deviceId: ensureDevice(ctx), tv: tvTag(ctx) }, ref: b.ref });
      done = await fulfillFreeTrial(order, ipKey, resv.id);
    } catch (e) { releaseFreeTrial(resv.id); throw e; }
    const pub = orderPublic(done);
    // Não liberou (erro no fornecedor): devolve a vaga para a pessoa tentar de novo.
    if (!pub.paid) { releaseFreeTrial(resv.id); fail(502, pub.note || 'Não foi possível liberar o teste agora. Tente de novo ou fale com o suporte.'); }
    try { linkVisitor(b.v, orderByRef(done.ref)); } catch (e) { log('Funil:', e.message); }
    return { ...pub, freeTrial: true };
  },

  // Renovação por quem já é cliente (logado). Estende a própria linha ao pagar.
  'POST /me/checkout': async (ctx) => {
    const l = me(ctx);
    if (!mpConfig().configured) fail(503, 'O pagamento ainda não está disponível. Fale com o suporte.');
    const plan = one('SELECT * FROM sale_plans WHERE id = ? AND active = 1', Number(ctx.body.planId));
    if (!plan) fail(400, 'Plano indisponível.');
    const p = profileOf(l.id);
    const order = createOrder({ type: 'renew', lineId: l.id, plan, payer: { name: p.name, email: p.email, whatsapp: l.whatsapp } });
    const baseUrl = `${ctx.secure ? 'https' : 'http'}://${ctx.req.headers.host}`;
    try {
      const pref = await createPreference({ ref: order.ref, planId: plan.id, planName: `Renovação ${plan.name}`, amountCents: order.amount_cents, payerName: p.name, payerEmail: p.email, type: 'renew' }, baseUrl);
      run('UPDATE checkout_orders SET mp_preference_id = ?, updated_at = ? WHERE id = ?', pref.id, nowIso(), order.id);
      return { ref: order.ref, initPoint: pref.initPoint };
    } catch (e) { fail(502, `Não foi possível iniciar o pagamento: ${e.message}`); }
  },

  // Webhook do Mercado Pago (chamado pelos servidores do MP; sem cookie/sessão).
  // Não confiamos no corpo: usamos o ID só para BUSCAR o pagamento real na API.
  'POST /mp/webhook': async (ctx) => {
    try {
      const b = ctx.body || {}; const q = ctx.query || {};
      const topic = String(b.type || b.topic || q.type || q.topic || '');
      const id = b.data?.id || q['data.id'] || q.id;
      if (!id) return { ok: true };
      // Assinaturas (renovação automática no cartão): status e cobranças recorrentes.
      if (/^subscription_/i.test(topic)) { await handleSubscriptionWebhook(topic, id); return { ok: true }; }
      if (topic && !/payment/i.test(topic)) return { ok: true };
      const payment = await getPayment(id);
      const ref = payment.external_reference || payment.metadata?.ref;
      const order = ref ? orderByRef(ref) : null;
      if (!order) return { ok: true };
      if (payment.status === 'approved') await fulfillOrder(order, payment);
      // Recusado/estornado: anota, mas uma tentativa recusada não apaga o pagamento que valeu.
      else if (order.status === 'pending') run('UPDATE checkout_orders SET mp_payment_id = ?, mp_status = ?, updated_at = ? WHERE id = ?', String(payment.id), payment.status, nowIso(), order.id);
      else if (order.mp_payment_id === String(payment.id)) run('UPDATE checkout_orders SET mp_status = ? WHERE id = ?', payment.status, order.id);
      return { ok: true };
    } catch (e) { return webhookFailed('Mercado Pago', e); }
  },

  // Situação do pedido (a tela de retorno consulta aqui). Se vier o payment_id do
  // Mercado Pago e o pedido ainda não liberou, confirma na hora (reforço ao webhook).
  'GET /checkout/order/:ref': (ctx) => {
    const order = orderByRef(ctx.params.ref) || fail(404, 'Pedido não encontrado.');
    // Responde NA HORA com o status atual (leitura do banco, instantânea) e dispara
    // a confirmação do pagamento em SEGUNDO PLANO. A tela consulta de novo em 2-3s e
    // já vê 'fulfilled' quando a confirmação terminar — sem travar esperando as APIs.
    if (![...FINAL, 'error'].includes(order.status)) {
      const pid = ctx.query.payment_id || ctx.query.collection_id || order.mp_payment_id;
      confirmOrderBg(order.ref, pid);
    }
    return orderPublic(order);
  },

  // Conteúdos recém-adicionados (lidos do catálogo do servidor do cliente).
  // As imagens passam pelo proxy /api/portal/content/img (o cliente não vê o servidor).
  'GET /content': async (ctx) => {
    me(ctx);
    const raw = ctx.session.extra ? open(ctx.session.extra) : null;
    if (!raw) return { movies: [], series: [], available: false };
    let origin; let user; let pass;
    try { const u = new URL(raw); origin = u.origin; user = u.searchParams.get('username'); pass = u.searchParams.get('password'); } catch { return { movies: [], series: [], available: false }; }
    if (!origin || !user || !pass) return { movies: [], series: [], available: false };
    const call = async (action) => {
      try {
        const u = new URL('/player_api.php', origin);
        u.searchParams.set('username', user); u.searchParams.set('password', pass); u.searchParams.set('action', action);
        const r = await fetch(u, { signal: AbortSignal.timeout(12_000), headers: { Accept: 'application/json' } });
        const j = await r.json().catch(() => null);
        return Array.isArray(j) ? j : [];
      } catch { return []; }
    };
    const [vod, series] = await Promise.all([call('get_vod_streams'), call('get_series')]);
    const tok = (u) => (u && /^https?:\/\//i.test(String(u)) ? `/api/portal/content/img?t=${encodeURIComponent(seal(String(u)))}` : null);
    const top = (arr, iconKey, dateKey) => arr
      .map((x) => ({ name: str(x.name, 160) || '', img: tok(x[iconKey] || x.cover || x.stream_icon), added: Number(x[dateKey]) || 0 }))
      .filter((x) => x.name)
      .sort((a, b) => b.added - a.added)
      .slice(0, 12)
      .map(({ name, img }) => ({ name, img }));
    return { movies: top(vod, 'stream_icon', 'added'), series: top(series, 'cover', 'last_modified'), available: true };
  },

  'GET /payments': (ctx) => ({ items: all("SELECT * FROM payments WHERE line_id = ? AND status = 'valid' ORDER BY paid_at DESC", me(ctx).id).map(pubPay) }),

  // Apps recomendados (editados pelo lojista no painel ADM).
  'GET /portal-apps': (ctx) => { me(ctx); return { items: appSettings().portal_apps || [] }; },

  // Pix de renovação para a PÁGINA pública /renovar/ (o cliente chega pelo link do e-mail).
  // É público de propósito: o `ref` é um token secreto do pedido; sem ele não há acesso.
  'GET /renew-pix': (ctx) => {
    const ref = String(ctx.query.ref || '');
    const o = ref ? orderByRef(ref) : null;
    if (!o || o.type !== 'renew' || !o.pix_code) fail(404, 'Renovação não encontrada ou expirada.');
    const paid = ['fulfilled', 'test_fulfilled'].includes(o.status);
    return { planName: o.plan_name, amountCents: o.amount_cents, copiaCola: o.pix_code, qrBase64: o.pix_qr || '', paid };
  },

  // ---------- Página /renovar/?o=TOKEN (botões dos e-mails): Pix ou cartão, sem login ----------
  'GET /renew-offer': async (ctx) => {
    const o = offerBy(ctx.query.o) || fail(404, 'Este link não existe mais. Entre no portal do cliente para renovar.');
    const l = cachedLine(o.line_id);
    if (!l || l.trash) fail(404, 'Não encontramos este acesso. Você pode assinar de novo pelo site.');
    run('UPDATE offers SET opened_at=? WHERE token=?', nowIso(), o.token);
    const p = contactAll(l); const { promos, normal } = planOptions(o);
    // A data da próxima cobrança é a do Mercado Pago (pode ser antes do vencimento).
    const saved = savedCard(l.id);
    if (saved) {
      const pre = await Promise.race([getSubscription(savedCardSub(l.id).preapproval_id).catch(() => null), new Promise((ok) => { setTimeout(ok, 4000, null); })]);
      if (pre?.next_payment_date && !saved.paused) saved.next = pre.next_payment_date;
      const sub = savedCardSub(l.id); for (const x of normal) x.sameCard = canKeepCard(sub, x.days);
    }
    return {
      isTrial: Boolean(l.isTrial), username: l.username, expDate: l.expDate || null, expired: Boolean(l.expDate && Date.parse(l.expDate) < Date.now()),
      hadPromo: o.codes !== '[]', promoUsed: Boolean(o.used_at), promoUntil: promos.length ? o.expires_at : null,
      promos, plans: normal, currentPlanId: currentPlan(l.id, p.plan_id), method: payMethod(l.id), savedCard: saved, refused: refusedCard(l.id), publicKey: mpConfig().publicKey || '', email: p.email || '',
      pix: pixReady(), card: mpConfig().configured && Boolean(mpConfig().publicKey), needCpf: pixGateway() === 'asaas' && String(p.cpf || '').replace(/\D/g, '').length !== 11,
    };
  },
  // Troca de plano com o cartão salvo: sem digitar de novo. O plano novo começa na próxima cobrança.
  'POST /renew-offer/plan': async (ctx) => {
    const b = ctx.body || {};
    const o = offerBy(b.o) || fail(404, 'Este link não existe mais.');
    const plan = one('SELECT * FROM sale_plans WHERE id=? AND active=1 AND is_test=0 AND price_cents>0', Number(b.planId)) || fail(400, 'Plano indisponível.');
    const sub = savedCardSub(o.line_id);
    if (!canKeepCard(sub, plan.days)) fail(409, 'Para este plano é preciso digitar o cartão. Escolha "Usar outro cartão".');
    if (sub.status === 'authorized') {
      const pre = await getSubscription(sub.preapproval_id).catch(() => fail(503, 'Não conseguimos falar com o banco agora. Tente de novo em instantes.'));
      if (Date.parse(pre?.next_payment_date || '') < Date.now() + 86_400_000) fail(409, 'A cobrança do seu plano atual já está em andamento. Assim que ela terminar, você pode trocar de plano.');
    }
    try { await switchPlanSameCard(sub, plan); } catch (e) { log('Troca de plano no mesmo cartão falhou:', sub.preapproval_id, e.message); fail(502, 'O banco não confirmou a troca. Nada mudou: tente de novo em instantes.'); }
    audit({ actorType: 'customer', actorId: o.line_id, action: 'subscription.plan_changed', ok: true, detail: `${plan.name} (R$ ${(plan.price_cents / 100).toFixed(2)})`, ip: ctx.ip });
    return { savedCard: savedCard(o.line_id) };
  },
  // Troca o cartão da renovação automática. O token vem do formulário do Mercado Pago; nada é cobrado agora.
  'POST /renew-offer/card': async (ctx) => {
    const b = ctx.body || {};
    const o = offerBy(b.o) || fail(404, 'Este link não existe mais.');
    const sub = savedCardSub(o.line_id) || fail(404, 'Não encontramos uma renovação automática neste acesso.');
    if (!b.token) fail(400, 'Preencha os dados do cartão.');
    let r;
    try { r = await setSubscriptionCard(sub.preapproval_id, b.token); } catch (e) { log('Troca de cartão recusada:', sub.preapproval_id, e.message); fail(502, 'O banco não aceitou este cartão. Confira os dados ou use outro. O cartão anterior continua valendo.'); }
    const last4 = /^\d{4}$/.test(String(b.last4 || '')) ? `•••• ${b.last4}` : '';
    run('UPDATE subscriptions SET card_masked=?, updated_at=? WHERE id=?', last4, nowIso(), sub.id);
    audit({ actorType: 'customer', actorId: o.line_id, action: 'subscription.card_changed', ok: true, detail: last4, ip: ctx.ip });
    log('Cartão da renovação trocado', 'linha=', o.line_id, 'status=', r?.status);
    return { savedCard: savedCard(o.line_id) };
  },
  'POST /renew-offer/order': async (ctx) => {
    const b = ctx.body || {};
    const o = offerBy(b.o) || fail(404, 'Este link não existe mais.');
    const l = cachedLine(o.line_id);
    if (!l || l.trash) fail(404, 'Não encontramos este acesso. Fale com o suporte.');
    const plan = one('SELECT * FROM sale_plans WHERE id=? AND active=1 AND is_test=0 AND price_cents>0', Number(b.planId)) || fail(400, 'Plano indisponível.');
    const p = contactAll(l); const cpf = String(b.cpf || p.cpf || '').replace(/\D/g, '');
    const deviceId = ensureDevice(ctx);
    const coupon = b.coupon ? String(b.coupon).toUpperCase() : '';
    const payer = { name: p.name || l.username, email: p.email, whatsapp: p.phone || l.whatsapp, cpf, device: deviceOf(ctx.req), deviceId };
    if (b.method === 'card') {
      if (!mpConfig().configured) fail(503, 'O pagamento no cartão não está disponível agora.');
      // Abriu de novo o mesmo link: continua no mesmo pedido em vez de criar outro.
      const same = one("SELECT * FROM checkout_orders WHERE offer_token=? AND plan_id=? AND COALESCE(coupon_code,'')=? AND status='pending' AND pix_code IS NULL AND created_at > ? ORDER BY id DESC LIMIT 1", o.token, plan.id, coupon, new Date(Date.now() - 20 * 3600_000).toISOString());
      const ok = same && (!coupon || checkCoupon(coupon, { plan, ...p, lineId: l.id, offer: o, device: deviceId }).ok);
      const order = ok ? same : createOrder({ type: 'renew', lineId: l.id, plan, payer, coupon, offer: o, ref: promoRef(l, payer) });
      const auto = b.auto === true && !isFirstOnly(order.coupon_code) ? 1 : 0;
      run('UPDATE checkout_orders SET auto_renew=? WHERE id=?', auto, order.id);
      return { ref: order.ref, amountCents: order.amount_cents, publicKey: mpConfig().publicKey, email: p.email || '',
        autoCents: (auto || keepsCard(l.id)) && !isFirstOnly(order.coupon_code) ? Math.max(order.next_cents || 0, order.amount_cents) : 0 };
    }
    if (!pixReady()) fail(503, 'O Pix não está disponível agora.');
    // Voltou à página: devolve o mesmo Pix (criado há menos de 20 h) em vez de gerar outro.
    const old = one("SELECT * FROM checkout_orders WHERE offer_token=? AND plan_id=? AND COALESCE(coupon_code,'')=? AND status='pending' AND pix_code != '' AND created_at > ? ORDER BY id DESC LIMIT 1",
      o.token, plan.id, coupon, new Date(Date.now() - 20 * 3600_000).toISOString());
    if (old && (!coupon || checkCoupon(coupon, { plan, ...p, lineId: l.id, offer: o, device: deviceId }).ok)) return { ref: old.ref, amountCents: old.amount_cents, qrBase64: old.pix_qr || '', qrCode: old.pix_code };
    const order = createOrder({ type: 'renew', lineId: l.id, plan, payer, coupon, offer: o, ref: promoRef(l, payer) });
    const baseUrl = `${ctx.secure ? 'https' : 'http'}://${ctx.req.headers.host}`;
    try {
      const pix = await createPixForOrder({ ...order, plan_name: `Renovação ${plan.name}` }, { name: payer.name, email: p.email, cpf, whatsapp: payer.whatsapp }, baseUrl);
      run('UPDATE checkout_orders SET gateway=?, mp_payment_id=?, mp_status=?, pix_code=?, pix_qr=?, updated_at=? WHERE id=?', pix.gateway, String(pix.paymentId), pix.status, pix.copiaCola || '', pix.qrBase64 || '', nowIso(), order.id);
      if (cpf.length === 11) run('UPDATE profiles SET cpf=? WHERE line_id=?', cpf, l.id);
      return { ref: order.ref, amountCents: order.amount_cents, qrBase64: pix.qrBase64, qrCode: pix.copiaCola };
    } catch (e) { fail(e.status || 502, e.needCpf ? e.message : `Não foi possível gerar o Pix: ${e.message}`); }
  },

  // Botão "Ativar renovação automática" do portal: abre a página pessoal já no cartão.
  'POST /me/auto-renew': (ctx) => {
    const l = me(ctx);
    if (l.isTrial) return { url: '/checkout/?ativar=1' }; // ainda no teste: primeiro assina (no cartão já fica automático)
    if (!mpConfig().configured || !mpConfig().publicKey) fail(503, 'A renovação automática no cartão não está disponível agora. Fale com o suporte.');
    const old = one("SELECT token FROM offers WHERE line_id=? AND stage='portal' AND codes='[]' ORDER BY created_at DESC LIMIT 1", l.id);
    return { url: `/renovar/?auto=1&m=card&o=${(old || createOffer(l.id, 'portal')).token}` };
  },
  // Renovação automática no cartão: status da assinatura do cliente.
  'GET /me/subscription': (ctx) => {
    const l = me(ctx);
    const s = subByLine(l.id);
    if (!s) return { active: false };
    return { active: s.status === 'authorized' || (s.status === 'paused' && s.paused_reason === 'long_plan'), status: s.status, cardMasked: s.card_masked || '', nextChargeAt: s.next_charge_at || null, amountCents: s.amount_cents };
  },
  // Remover o cartão / desligar a renovação automática.
  'POST /me/subscription/cancel': async (ctx) => {
    const l = me(ctx);
    await cancelCardSubscription(l.id);
    return { ok: true };
  },

  // Pix Automático (recorrente, via Asaas): situação atual do cliente.
  'GET /me/pix-auto': (ctx) => {
    const l = me(ctx);
    const available = asaasConfig().configured;
    const s = pixAutoByLine(l.id);
    return { available, active: Boolean(s && s.status === 'authorized'), pending: Boolean(s && s.status === 'pending') };
  },
  // Ativar o Pix Automático: devolve o 1º QR (pagamento inicial + mandato). Pede CPF.
  'POST /me/pix-auto/activate': async (ctx) => {
    const l = me(ctx);
    if (!asaasConfig().configured) fail(400, 'O Pix Automático ainda não está configurado. Fale com o suporte.');
    const b = ctx.body || {};
    const cpf = String(b.cpf || '').replace(/\D/g, '');
    if (cpf.length !== 11) fail(400, 'Informe um CPF válido (11 dígitos) para ativar o Pix Automático.');
    const email = b.email || one('SELECT email FROM profiles WHERE line_id=?', l.id)?.email || '';
    try {
      const r = await activatePixAuto({ line: l, cpf, name: b.name || l.name, email, phone: b.phone });
      try { run("UPDATE profiles SET cpf=? WHERE line_id=?", cpf, l.id); } catch { /* best-effort */ }
      return { ok: true, copiaCola: r.copiaCola, qrBase64: r.qrBase64, amountCents: r.amountCents, planName: r.planName };
    } catch (e) { fail(e.status || 502, e.message); }
  },
  // Desligar o Pix Automático.
  'POST /me/pix-auto/cancel': async (ctx) => {
    const l = me(ctx);
    await cancelPixAuto(l.id);
    return { ok: true };
  },

  // Webhook do Asaas (chamado pelos servidores do Asaas; sem cookie/sessão).
  // Não confiamos no corpo: usamos o ID só para BUSCAR o pagamento real na API.
  // Roteia: 'order:REF' = pedido do checkout/renovação; 'line:ID' = Pix Automático.
  'POST /asaas/webhook': async (ctx) => {
    try {
      const ev = ctx.body || {};
      if (!/^PAYMENT_(RECEIVED|CONFIRMED)$/.test(String(ev.event || ''))) return { ok: true };
      const pid = ev.payment?.id;
      if (!pid) return { ok: true };
      const pay = await asaasGetPayment(pid);
      if (!/^(RECEIVED|CONFIRMED|RECEIVED_IN_CASH)$/.test(String(pay?.status || ''))) return { ok: true };
      const ext = String(pay.externalReference || '');
      const mo = /^order:(.+)$/.exec(ext);
      if (mo) {
        const order = orderByRef(mo[1]);
        if (order) await fulfillOrder(order, { id: pay.id, status: 'approved', transaction_amount: Number(pay.value) || 0, payment_type_id: 'pix' });
        return { ok: true };
      }
      return await applyPixAutoPayment(pay); // Pix Automático (line:ID)
    } catch (e) { return webhookFailed('Asaas', e); }
  },

  // Usuário e senha do próprio cliente (para apps que só pedem login, como o Max Player).
  // A senha vem do link guardado criptografado na sessão (ctx.session.extra); nada é exposto
  // além dos dados do próprio cliente logado.
  'GET /me/credentials': async (ctx) => {
    const l = me(ctx);
    let password = '';
    try { const raw = ctx.session.extra ? open(ctx.session.extra) : null; if (raw) { const u = new URL(raw); password = u.searchParams.get('password') || ''; } } catch { /* sem senha salva */ }
    if (!password) password = (await fetchLineWithPassword(l.username).catch(() => null))?.password || '';
    return { username: l.username, password, zuxoCode: appSettings().zuxo_code || '' };
  },

  // ---------- Aplicativos (ativação pelo cliente) ----------
  // Lista os aplicativos que o fornecedor oferece (vem da API, acessível pela nuvem).
  'GET /apps-list': async (ctx) => {
    me(ctx);
    try {
      // Cache de 10 min da lista do fornecedor: evita bater na API a cada vez que
      // o cliente abre a aba (deixa a aba "Aplicativos" rápida). As logos/TVs/tutoriais
      // são lidas sempre frescas das configurações, então editar no painel aparece na hora.
      let raw = _appsListCache.raw;
      if (!raw.length || Date.now() - _appsListCache.at > 10 * 60_000) {
        const r = await api('GET', '/app-activations/apps');
        raw = listFrom(r.data).length ? listFrom(r.data) : (Array.isArray(r.data) ? r.data : []);
        _appsListCache = { at: Date.now(), raw };
      }
      const logos = appSettings().app_logos || {};
      const tvs = appSettings().app_tvs || {};
      const tutorials = appSettings().app_tutorials || {};
      const items = raw
        .map((a) => { const code = String(a.code ?? a.nameApp ?? a.id ?? ''); return { code, name: String(a.name ?? a.title ?? a.code ?? a.id ?? ''), logo: logos[code] || '', tvs: tvs[code] || '', tutorial: tutorials[code] || '', loginOnly: loginOnly(code) || loginOnly(a.name ?? a.title) }; })
        .filter((a) => a.code && a.name);
      return { items };
    } catch (e) { return { items: [], error: e.message }; }
  },
  // Ativa um aplicativo no aparelho do próprio cliente (usa a API do fornecedor).
  'POST /me/apps': async (ctx) => {
    const l = me(ctx);
    const b = ctx.body || {};
    const key = `cliapp:${l.id}`;
    if (!loginAllowed(key)) fail(429, 'Muitas solicitações. Aguarde alguns minutos e tente de novo.');
    const nameApp = str(b.nameApp, 60, 'Aplicativo') || fail(400, 'Escolha o aplicativo.');
    const noMac = loginOnly(nameApp) || loginOnly(_appsListCache.raw.find((a) => String(a.code ?? a.nameApp ?? a.id ?? '') === nameApp)?.name);
    // MAC digitado sem os dois-pontos (001A2B3C4D5E): coloca no formato que os aplicativos usam.
    let mac = (str(b.mac, 64, 'MAC') || '').replace(/\s+/g, '');
    if (/^[0-9a-f]{12}$/i.test(mac)) mac = mac.match(/../g).join(':'); else if (/^([0-9a-f]{2}-){5}[0-9a-f]{2}$/i.test(mac)) mac = mac.replace(/-/g, ':');
    if (!mac && !noMac) fail(400, 'Informe o MAC ou código do aparelho.');
    try {
      const row = await requestActivation(l, { nameApp, mac: noMac ? '' : mac, namePlaylist: str(b.namePlaylist, 30, 'Nome da lista') || 'Wapp TV', deviceKey: b.deviceKey ? str(b.deviceKey, 64, 'Chave do dispositivo') : '' });
      audit({ actorType: 'customer', actorId: l.id, actorName: l.username, action: 'portal.app_activate', line: l, ok: true, detail: nameApp, ip: ctx.ip });
      loginFailed(key); // consome 1 do limite por solicitação
      return { ok: true, id: row.id, status: outcome(row.status) };
    } catch (e) {
      audit({ actorType: 'customer', actorId: l.id, actorName: l.username, action: 'portal.app_activate', line: l, ok: false, detail: `${nameApp}: ${e.message}`, ip: ctx.ip });
      // Fica na lista do painel com o motivo real; o cliente vê uma mensagem simples.
      run("INSERT INTO app_activations(line_id, app_name, mac, playlist_name, status, error_message, created_at, updated_at) VALUES(?,?,?,'','failed',?,?,?)", l.id, nameApp, mac, String(e.message).slice(0, 300), nowIso(), nowIso());
      fail(502, !noMac && [400, 422].includes(e.status) ? 'O aplicativo não aceitou estes dados. Confira o MAC e a Device key e tente de novo.' : 'Não foi possível ativar agora. Tente de novo em instantes ou chame o suporte.');
    }
  },
  // Resultado de um pedido do próprio cliente.
  'GET /me/apps/:id': async (ctx) => {
    const l = me(ctx);
    const row = one('SELECT * FROM app_activations WHERE id=? AND line_id=?', Number(ctx.params.id), l.id) || fail(404, 'Pedido não encontrado.');
    const r = await checkActivation(row.id).catch(() => row);
    return { status: outcome(r.status) };
  },
  'GET /me/apps': async (ctx) => {
    const l = me(ctx);
    await refreshPending(l.id);
    return { items: all('SELECT * FROM app_activations WHERE line_id=? ORDER BY id DESC LIMIT 10', l.id).map((a) => ({ id: a.id, app: a.app_name, mac: a.mac === l.username ? '' : a.mac, status: outcome(a.status), at: a.created_at })) };
  },

  // Valida um código de indicação no checkout e calcula o desconto (público).
  'GET /validate-referral': (ctx) => {
    const code = String(ctx.query.code || '').trim().toUpperCase();
    const priceCents = Math.max(0, Math.round(Number(ctx.query.priceCents) || 0));
    const days = Math.max(0, Math.round(Number(ctx.query.days) || 0));
    if (!code) return { valid: false };
    if (!refOwner(code)) return { valid: false, reason: 'Código de indicação inválido.' };
    // Regra: o desconto da indicação só vale para planos de 1 mês (30 dias) ou mais.
    if (days && days < 30) return { valid: false, reason: 'O desconto por indicação vale só para planos de 1 mês ou mais.' };
    const percent = Math.max(0, Math.min(100, Number(appSettings().referral_discount_percent) || 0));
    const discountCents = Math.round(priceCents * percent / 100);
    return { valid: true, code, percent, discountCents, finalCents: Math.max(0, priceCents - discountCents), label: percent ? `${percent}% de desconto na primeira assinatura` : 'Código de indicação' };
  },

  // ---------- Indicação (indique e ganhe) ----------
  'GET /me/referral': (ctx) => {
    const l = me(ctx);
    const code = ensureReferralCode(l.id);
    const items = all('SELECT referred_label, status, reward_days, created_at FROM referrals WHERE referrer_line_id = ? ORDER BY id DESC', l.id)
      .map((r) => ({ label: r.referred_label || 'Indicação', status: r.status, rewardDays: r.reward_days || 0, createdAt: r.created_at }));
    const confirmed = items.filter((x) => x.status === 'confirmed').length;
    const daysEarned = items.filter((x) => x.status === 'confirmed').reduce((s, x) => s + (x.rewardDays || 0), 0);
    return { code, createUrl: pubSettings().createUrl || '', items, confirmed, daysEarned };
  },

  // ---------- Indique e Ganhe (programa de comissões em dinheiro) ----------
  'GET /me/indique': (ctx) => {
    const l = me(ctx);
    const code = ensureReferralCode(l.id);
    const cfg = refConfig();
    const pub = pubSettings();
    return {
      enabled: cfg.enabled,
      code,
      createUrl: pub.createUrl || '',
      supportWhatsapp: pub.supportWhatsapp || '',
      commissionCents: cfg.commissionCents,
      commissionTiers: { base: cfg.commissionCents, m3: cfg.commission3mCents, m6: cfg.commission6mCents, m12: cfg.commission12mCents },
      discountPercent: cfg.discountPercent,
      minPayoutCents: cfg.minPayoutCents,
      dayOptions: daySwapOptions(),
      balance: balance(l.id),
      history: clientHistory(l.id),
      payouts: clientPayouts(l.id),
      pixKey: getPixKeyMasked(l.id),
    };
  },
  'POST /me/pix-key': (ctx) => {
    const l = me(ctx);
    return { pixKey: setPixKey(l.id, String(ctx.body.type || ''), ctx.body.key) };
  },
  'POST /me/payout/pix': (ctx) => {
    const l = me(ctx);
    const p = requestPixPayout(l.id, Math.round(Number(ctx.body.amountCents) || 0));
    return { ok: true, payout: { id: p.id, amountCents: p.amount_cents, status: p.status }, balance: balance(l.id) };
  },
  'POST /me/payout/days': async (ctx) => {
    const l = me(ctx);
    const r = await requestDaysPayout(l.id, Math.round(Number(ctx.body.days) || 0));
    return { ...r, balance: balance(l.id) };
  },

  'GET /tickets': (ctx) => ({ items: all('SELECT id, subject, status, created_at, updated_at FROM tickets WHERE line_id = ? ORDER BY updated_at DESC', me(ctx).id) }),
  'POST /tickets': (ctx) => {
    const l = me(ctx);
    const subject = str(ctx.body.subject, 120, 'Assunto') || fail(400, 'Informe o assunto.');
    const body = str(ctx.body.body, 4000, 'Mensagem') || fail(400, 'Escreva a mensagem.');
    const open7 = one("SELECT COUNT(*) AS n FROM tickets WHERE line_id = ? AND status = 'open'", l.id).n;
    if (open7 >= 5) fail(429, 'Você já tem 5 chamados aguardando resposta.');
    const r = run("INSERT INTO tickets(line_id, username, subject, status, created_at, updated_at) VALUES(?,?,?, 'open', ?, ?)", l.id, l.username, subject, nowIso(), nowIso());
    const id = Number(r.lastInsertRowid);
    run('INSERT INTO messages(ticket_id, author_type, author_name, body, created_at) VALUES(?,?,?,?,?)', id, 'customer', profileOf(l.id).name || l.username, body, nowIso());
    audit({ actorType: 'customer', actorId: l.id, actorName: l.username, action: 'portal.ticket_create', line: l, ok: true, detail: `#${id}`, ip: ctx.ip });
    return { ticket: { id } };
  },
  'GET /tickets/:id': (ctx) => {
    const l = me(ctx);
    const t = one('SELECT id, subject, status, created_at, updated_at FROM tickets WHERE id = ? AND line_id = ?', Number(ctx.params.id), l.id) || fail(404, 'Chamado não encontrado.');
    return { ticket: t, messages: all('SELECT body, created_at, author_type FROM messages WHERE ticket_id = ? ORDER BY id', t.id).map((m) => ({ body: m.body, createdAt: m.created_at, author: m.author_type === 'customer' ? 'customer' : 'support' })) };
  },
  'POST /tickets/:id/reply': (ctx) => {
    const l = me(ctx);
    const t = one('SELECT * FROM tickets WHERE id = ? AND line_id = ?', Number(ctx.params.id), l.id) || fail(404, 'Chamado não encontrado.');
    if (t.status === 'closed') fail(400, 'Este chamado foi encerrado.');
    const body = str(ctx.body.body, 4000, 'Mensagem') || fail(400, 'Escreva a mensagem.');
    run('INSERT INTO messages(ticket_id, author_type, author_name, body, created_at) VALUES(?,?,?,?,?)', t.id, 'customer', l.username, body, nowIso());
    run("UPDATE tickets SET status = 'open', updated_at = ? WHERE id = ?", nowIso(), t.id);
    return { ok: true };
  },
};
