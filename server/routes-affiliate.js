// Rotas /api/affiliate/* — portal do COLABORADOR/parceiro (quem só indica).
// Conta própria (login separado), sem relação com os acessos do streaming nem com o
// portal do cliente. Só vê comissões, código e pode trocar saldo por Pix ou por acesso.
import { one, run, appSettings } from './db.js';
import { hashPassword, verifyPassword, createSession, destroySession, sessionCookie, loginAllowed, loginFailed, loginOk } from './auth.js';
import { fail, str, wa, nowIso } from './util.js';
import { open } from './crypto-box.js';
import { safeEqual } from './auth.js';
import { cachedLineByUsername } from './lines.js';
import { verifyCustomer, ensureReferralCode, ensureProfile } from './routes-portal.js';
import { emailLinks } from './email.js';
import { refConfig, balance, clientHistory, clientPayouts, getPixKeyMasked, setPixKey, requestPixPayout, requestDaysPayout, affiliateSwapOptions, accessInfo } from './referrals.js';

function genCode() {
  let c;
  do { c = 'WAPP' + Math.random().toString(36).slice(2, 7).toUpperCase(); }
  while (one('SELECT 1 FROM affiliates WHERE code=?', c) || one('SELECT 1 FROM referral_codes WHERE code=?', c));
  return c;
}
// Cliente do app usa o MESMO saldo e código que tem no portal do cliente.
const ownerOf = (aff) => (aff.client_line_id ? aff.client_line_id : { aff: aff.id });
function affOwner(ctx) { if (!ctx.affiliate) fail(401, 'Sessão inválida ou expirada.'); return ownerOf(ctx.affiliate); }

// ---------- Entrar com o acesso do aplicativo (teste ou ativo) ----------
// Senha do teste guardada (criptografada) no pedido: funciona mesmo se o teste já venceu.
function trialPasswordOk(username, password) {
  const t = one("SELECT o.result FROM free_trials f JOIN checkout_orders o ON o.ref=f.order_ref WHERE f.username=? ORDER BY f.id DESC LIMIT 1", username);
  try { const r = JSON.parse(open(t.result) || '{}'); return r.username === username && Boolean(r.password) && safeEqual(String(r.password), password); } catch { return false; }
}
async function clientAffiliate(username, password) {
  const blocked = (appSettings().portal_blocked_usernames || []).map((u) => String(u).trim().toLowerCase());
  if (blocked.includes(username.toLowerCase())) return null;
  let line = null;
  if (trialPasswordOk(username, password)) line = cachedLineByUsername(username);
  else {
    const r = await verifyCustomer(username, password);
    if (!r.valid || !r.line || r.line.trash) return null;
    line = r.line;
  }
  const known = (line && one('SELECT * FROM affiliates WHERE client_line_id=?', line.id)) || one('SELECT * FROM affiliates WHERE client_username=? ORDER BY id DESC LIMIT 1', username);
  if (known) { run('UPDATE affiliates SET pass_hash=? WHERE id=?', hashPassword(password), known.id); return known; }
  const p = (line ? ensureProfile(line) : one('SELECT email, whatsapp AS phone FROM free_trials WHERE username=? ORDER BY id DESC LIMIT 1', username)) || {};
  // O "#" evita confundir com contas de parceiro que tenham o mesmo nome de usuário.
  const r = run('INSERT INTO affiliates(name, email, username, pass_hash, whatsapp, code, client_line_id, client_username, created_at) VALUES(?,?,?,?,?,?,?,?,?)',
    p.name || username, p.email || '', `${username}#${line ? line.id : 'teste'}`, hashPassword(password), p.phone || '',
    line ? ensureReferralCode(line.id) : genCode(), line ? line.id : null, username, nowIso());
  return one('SELECT * FROM affiliates WHERE id=?', Number(r.lastInsertRowid));
}
function pub() {
  const s = appSettings();
  return {
    supportWhatsapp: s.support_whatsapp || '', createUrl: emailLinks().checkout,
    siteUrl: s.app_site_url || s.site_url || '',
    marketing: Array.isArray(s.marketing_assets) ? s.marketing_assets : [],
  };
}

// "Trocar saldo por acesso" no portal do colaborador. OCULTO por enquanto (a pedido
// do dono). O código continua aqui: para voltar, é só trocar para true.
const ACCESS_SWAP_ENABLED = false;

function meData(aff) {
  const owner = ownerOf(aff); const cfg = refConfig(); const p = pub();
  return {
    name: aff.name || '', username: aff.client_username || aff.username, isClient: !!aff.client_username, email: aff.email || '', whatsapp: aff.whatsapp || '',
    hasAccess: !!(aff.line_id || aff.client_line_id), access: accessInfo(aff.line_id || aff.client_line_id), code: aff.code, createUrl: p.createUrl, supportWhatsapp: p.supportWhatsapp, siteUrl: p.siteUrl,
    commissionTiers: { base: cfg.commissionCents, m3: cfg.commission3mCents, m6: cfg.commission6mCents, m12: cfg.commission12mCents },
    discountPercent: cfg.discountPercent, minPayoutCents: cfg.minPayoutCents,
    accessSwapEnabled: ACCESS_SWAP_ENABLED, swapOptions: ACCESS_SWAP_ENABLED ? affiliateSwapOptions() : [], marketing: p.marketing,
    balance: balance(owner), history: clientHistory(owner), payouts: clientPayouts(owner), pixKey: getPixKeyMasked(owner),
  };
}

export const affiliateRoutes = {
  'POST /auth/register': (ctx) => {
    const b = ctx.body || {};
    const username = String(b.username || '').trim();
    const password = String(b.password || '');
    const email = str(b.email, 160, 'E-mail') || '';
    const name = str(b.name, 80, 'Nome') || '';
    const whats = b.whatsapp ? wa(b.whatsapp) : '';
    if (username.length < 3) fail(400, 'Escolha um usuário com pelo menos 3 letras.');
    if (!/^[a-zA-Z0-9_.]+$/.test(username)) fail(400, 'No usuário use só letras, números, ponto ou _.');
    if (password.length < 6) fail(400, 'A senha precisa de pelo menos 6 caracteres.');
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, 'Informe um e-mail válido.');
    if (!whats) fail(400, 'Informe seu WhatsApp.');
    if (one('SELECT 1 FROM affiliates WHERE username=?', username)) fail(400, 'Esse usuário já existe. Escolha outro.');
    const code = genCode();
    const r = run('INSERT INTO affiliates(name, email, username, pass_hash, whatsapp, code, created_at) VALUES(?,?,?,?,?,?,?)',
      name || null, email, username, hashPassword(password), whats, code, nowIso());
    const aff = one('SELECT * FROM affiliates WHERE id=?', Number(r.lastInsertRowid));
    const sid = createSession('affiliate', aff.id, ctx.ip);
    ctx.setCookie(sessionCookie('affiliate', sid, ctx.secure));
    return { ok: true, me: meData(aff) };
  },
  'POST /auth/login': async (ctx) => {
    const username = String(ctx.body.username || '').trim();
    const password = String(ctx.body.password || '');
    const key = `aff:${username}:${ctx.ip}`;
    if (!loginAllowed(key)) fail(429, 'Muitas tentativas. Aguarde um pouco e tente de novo.');
    if (!username || !password || username.length > 60 || password.length > 100) fail(400, 'Informe usuário e senha.');
    if (!loginAllowed(`affip:${ctx.ip}`)) fail(429, 'Muitas tentativas. Aguarde um pouco e tente de novo.');
    let aff = one('SELECT * FROM affiliates WHERE username=? AND client_username IS NULL', username);
    if (!aff || !verifyPassword(password, aff.pass_hash)) {
      aff = one('SELECT * FROM affiliates WHERE client_username=? ORDER BY id DESC LIMIT 1', username);
      if (!aff || !verifyPassword(password, aff.pass_hash)) aff = await clientAffiliate(username, password);
    }
    if (!aff) loginFailed(`affip:${ctx.ip}`);
    if (!aff) { loginFailed(key); fail(401, 'Usuário ou senha incorretos.'); }
    loginOk(key);
    const sid = createSession('affiliate', aff.id, ctx.ip);
    ctx.setCookie(sessionCookie('affiliate', sid, ctx.secure));
    return { ok: true, me: meData(aff) };
  },
  'POST /auth/logout': (ctx) => { destroySession(ctx.req, 'affiliate'); ctx.setCookie(sessionCookie('affiliate', '', ctx.secure)); return { ok: true }; },

  'GET /me': (ctx) => ({ me: meData(ctx.affiliate) }),
  'PATCH /me': (ctx) => {
    const b = ctx.body || {}; const id = ctx.affiliate.id; const cur = ctx.affiliate;
    const name = b.name !== undefined ? (str(b.name, 80, 'Nome') || null) : cur.name;
    const whats = b.whatsapp !== undefined ? (b.whatsapp ? wa(b.whatsapp) : '') : cur.whatsapp;
    run('UPDATE affiliates SET name=?, whatsapp=? WHERE id=?', name, whats, id);
    return { me: meData(one('SELECT * FROM affiliates WHERE id=?', id)) };
  },
  'POST /pix-key': (ctx) => ({ pixKey: setPixKey(affOwner(ctx), String(ctx.body.type || ''), ctx.body.key) }),
  'POST /payout/pix': (ctx) => {
    const p = requestPixPayout(affOwner(ctx), Math.round(Number(ctx.body.amountCents) || 0));
    return { ok: true, payout: { id: p.id, amountCents: p.amount_cents, status: p.status }, me: meData(ctx.affiliate) };
  },
  'POST /payout/days': async (ctx) => {
    if (!ACCESS_SWAP_ENABLED) fail(403, 'A troca de saldo por acesso está indisponível no momento.');
    const r = await requestDaysPayout(affOwner(ctx), Math.round(Number(ctx.body.days) || 0));
    const aff = one('SELECT * FROM affiliates WHERE id=?', ctx.affiliate.id);
    return { ...r, me: meData(aff) };
  },
};
