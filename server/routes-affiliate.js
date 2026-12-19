// Rotas /api/affiliate/* — portal do COLABORADOR/parceiro (quem só indica).
// Conta própria (login separado), sem relação com os acessos do streaming nem com o
// portal do cliente. Só vê comissões, código e pode trocar saldo por Pix ou por acesso.
import { one, run, appSettings } from './db.js';
import { hashPassword, verifyPassword, createSession, destroySession, sessionCookie, loginAllowed, loginFailed, loginOk } from './auth.js';
import { fail, str, wa, nowIso } from './util.js';
import { refConfig, balance, clientHistory, clientPayouts, getPixKeyMasked, setPixKey, requestPixPayout, requestDaysPayout, affiliateSwapOptions, accessInfo } from './referrals.js';

function genCode() {
  let c;
  do { c = 'WAPP' + Math.random().toString(36).slice(2, 7).toUpperCase(); }
  while (one('SELECT 1 FROM affiliates WHERE code=?', c) || one('SELECT 1 FROM referral_codes WHERE code=?', c));
  return c;
}
function affOwner(ctx) { if (!ctx.affiliate) fail(401, 'Sessão inválida ou expirada.'); return { aff: ctx.affiliate.id }; }
function pub() {
  const s = appSettings();
  return {
    supportWhatsapp: s.support_whatsapp || '', createUrl: s.renew_url || '',
    siteUrl: s.app_site_url || s.site_url || '',
    marketing: Array.isArray(s.marketing_assets) ? s.marketing_assets : [],
  };
}

// "Trocar saldo por acesso" no portal do colaborador. OCULTO por enquanto (a pedido
// do dono). O código continua aqui: para voltar, é só trocar para true.
const ACCESS_SWAP_ENABLED = false;

function meData(aff) {
  const owner = { aff: aff.id }; const cfg = refConfig(); const p = pub();
  return {
    name: aff.name || '', username: aff.username, email: aff.email || '', whatsapp: aff.whatsapp || '',
    hasAccess: !!aff.line_id, access: accessInfo(aff.line_id), code: aff.code, createUrl: p.createUrl, supportWhatsapp: p.supportWhatsapp, siteUrl: p.siteUrl,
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
  'POST /auth/login': (ctx) => {
    const username = String(ctx.body.username || '').trim();
    const password = String(ctx.body.password || '');
    const key = `aff:${username}:${ctx.ip}`;
    if (!loginAllowed(key)) fail(429, 'Muitas tentativas. Aguarde um pouco e tente de novo.');
    const aff = one('SELECT * FROM affiliates WHERE username=?', username);
    if (!aff || !verifyPassword(password, aff.pass_hash)) { loginFailed(key); fail(401, 'Usuário ou senha incorretos.'); }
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
