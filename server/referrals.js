// Programa "Indique e Ganhe" — comissão em DINHEIRO por compra válida.
//
// O "dono" de uma comissão/saldo pode ser:
//   - um CLIENTE (linha do streaming): owner = <lineId> (número)
//   - um COLABORADOR/parceiro (só indica): owner = { aff: <affiliateId> }
// Tudo é validado no backend; o dono nunca altera o próprio saldo.
//  - A comissão nasce PENDENTE quando uma compra REAL e PAGA usa o código de alguém.
//  - Só vira VÁLIDA após verificação (pagamento aprovado no MP + assinatura criada).
//  - 1 comissão por pedido (order_ref UNIQUE). Sem autoindicação. Sem teste/grátis.
//  - Saldo = histórico imutável (referral_ledger). Saques reservam o valor.
import { one, all, run, appSettings } from './db.js';
import { api } from './supplier.js';
import { cachedLine, cachedLineByUsername, fetchLineWithPassword, syncLines, normalizeLine, absorbLine } from './lines.js';
import { combinedByKey } from './catalog.js';
import { getPayment } from './mercadopago.js';
import { fetchOrderPayment } from './pix.js';
import { seal } from './crypto-box.js';
import { nowIso, log, fail, parsePhone } from './util.js';
import { phoneKey } from './coupons.js';
import { sendReferralReversedEmail, sendActionEmail } from './email.js';

// ---------- Dono (cliente-linha ou colaborador) ----------
const asOwner = (o) => (o && typeof o === 'object') ? o : { line: Number(o) };
const isAff = (o) => asOwner(o).aff != null;
const commWhere = (o) => isAff(o) ? { sql: 'affiliate_id=?', a: [asOwner(o).aff] } : { sql: 'referrer_line_id=? AND affiliate_id IS NULL', a: [asOwner(o).line] };
const ledgWhere = (o) => isAff(o) ? { sql: 'affiliate_id=?', a: [asOwner(o).aff] } : { sql: 'line_id=? AND affiliate_id IS NULL', a: [asOwner(o).line] };
const payWhere = (o) => isAff(o) ? { sql: 'affiliate_id=?', a: [asOwner(o).aff] } : { sql: 'line_id=? AND affiliate_id IS NULL', a: [asOwner(o).line] };
const ownerOfCommission = (c) => (c.affiliate_id ? { aff: c.affiliate_id } : { line: c.referrer_line_id });
const ownerOfPayout = (p) => (p.affiliate_id ? { aff: p.affiliate_id } : { line: p.line_id });

// ---------- Configuração (editável no painel) ----------
export function refConfig() {
  const s = appSettings();
  return {
    enabled: s.referral_program_enabled !== false,
    commissionCents: Math.max(0, Number(s.referral_commission_cents) || 0),
    commission3mCents: Math.max(0, Number(s.referral_commission_3m_cents) || 0),
    commission6mCents: Math.max(0, Number(s.referral_commission_6m_cents) || 0),
    commission12mCents: Math.max(0, Number(s.referral_commission_12m_cents) || 0),
    discountPercent: Math.max(0, Math.min(100, Number(s.referral_discount_percent) || 0)),
    minPayoutCents: Math.max(0, Number(s.referral_min_payout_cents) || 0),
  };
}
export function commissionForDays(days) {
  const c = refConfig(); const d = Number(days) || 0;
  if (d >= 360) return c.commission12mCents || c.commissionCents;
  if (d >= 180) return c.commission6mCents || c.commissionCents;
  if (d >= 90) return c.commission3mCents || c.commissionCents;
  return c.commissionCents;
}
function planLabelDays(d) {
  d = Number(d) || 0;
  if (d >= 360 && d % 365 === 0) { const y = d / 365; return y === 1 ? '1 ano' : `${y} anos`; }
  if (d >= 360) return '1 ano';
  if (d % 30 === 0) { const m = d / 30; return m === 1 ? '1 mês' : `${m} meses`; }
  return `${d} dias`;
}
// Troca por dias do CLIENTE (tem acesso): 15 dias + planos reais.
export function daySwapOptions() {
  const plans = all("SELECT days, price_cents FROM sale_plans WHERE active=1 AND is_test=0 AND price_cents>0 ORDER BY days ASC");
  const opts = [];
  if (plans.length) {
    const monthly = plans.find((p) => p.days >= 28 && p.days <= 31) || plans[0];
    opts.push({ days: 15, cost: Math.max(1, Math.round((monthly.price_cents * 15) / monthly.days)), label: '15 dias' });
  }
  const seen = new Set([15]);
  for (const p of plans) { const dd = Number(p.days) || 0; if (dd < 15 || seen.has(dd)) continue; seen.add(dd); opts.push({ days: dd, cost: p.price_cents, label: planLabelDays(dd) }); }
  return opts.sort((a, b) => a.days - b.days);
}
// Troca por ACESSO do COLABORADOR (cria/estende linha): 15 dias + planos de 1 mês ou mais.
export function affiliateSwapOptions() {
  const plans = all("SELECT id, days, price_cents FROM sale_plans WHERE active=1 AND is_test=0 AND price_cents>0 AND days>=30 ORDER BY days ASC");
  const opts = [];
  if (plans.length) {
    const monthly = plans.find((p) => p.days >= 28 && p.days <= 31) || plans[0];
    // 15 dias = metade do preço do plano mensal; usa o plano mensal como base da linha.
    opts.push({ planId: monthly.id, days: 15, cost: Math.max(1, Math.round((monthly.price_cents * 15) / monthly.days)), label: '15 dias' });
  }
  for (const p of plans) opts.push({ planId: p.id, days: p.days, cost: p.price_cents, label: planLabelDays(p.days) });
  return opts.sort((a, b) => a.days - b.days);
}

// Dados do acesso salvo (para mostrar no portal do colaborador). Não expõe senha.
export function accessInfo(lineId) {
  if (!lineId) return null;
  const l = cachedLine(lineId);
  if (!l) return { lineId, username: null, pending: true };
  return { lineId, username: l.username || null, expDate: l.expDate ? String(l.expDate).slice(0, 10) : null, isTrial: Boolean(l.isTrial), expired: Boolean(l.expDate && Date.parse(l.expDate) < Date.now()) };
}

// ---------- Saldo (derivado do histórico imutável) ----------
export function balance(owner) {
  const wl = ledgWhere(owner); const wp = payWhere(owner); const wc = commWhere(owner);
  const settled = (one(`SELECT COALESCE(SUM(delta_cents),0) s FROM referral_ledger WHERE ${wl.sql}`, ...wl.a) || {}).s || 0;
  const reserved = (one(`SELECT COALESCE(SUM(amount_cents),0) s FROM referral_payouts WHERE ${wp.sql} AND status IN ('review','processing')`, ...wp.a) || {}).s || 0;
  const paid = (one(`SELECT COALESCE(SUM(amount_cents),0) s FROM referral_payouts WHERE ${wp.sql} AND status='paid'`, ...wp.a) || {}).s || 0;
  const byStatus = (st) => one(`SELECT COUNT(*) c, COALESCE(SUM(amount_cents),0) s FROM referral_commissions WHERE ${wc.sql} AND status=?`, ...wc.a, st) || { c: 0, s: 0 };
  const pend = byStatus('pending'); const valid = byStatus('valid'); const inval = byStatus('invalid'); const red = byStatus('redeemed');
  return {
    availableCents: Math.max(0, settled - reserved),
    reservedCents: reserved, paidCents: paid,
    pendingCount: pend.c, pendingCents: pend.s,
    approvedCount: valid.c + red.c, rejectedCount: inval.c,
    totalCount: pend.c + valid.c + inval.c + red.c,
    minPayoutCents: refConfig().minPayoutCents,
  };
}

/** Dono de um código de indicação: cliente (line) ou colaborador (aff). null = código não existe. */
export function refOwner(code) {
  const c = String(code || '').trim().toUpperCase(); if (!c) return null;
  const rc = one('SELECT line_id FROM referral_codes WHERE code=?', c);
  if (rc) return { code: c, line: Number(rc.line_id) };
  const aff = one('SELECT id FROM affiliates WHERE code=?', c);
  return aff ? { code: c, aff: aff.id } : null;
}

// ---------- Registrar comissão (checkout, compra PAGA e REAL) ----------
export function recordReferralCommission(order, buyerUsername, buyerLineId) {
  try {
    if (!refConfig().enabled) return;
    const commissionCents = commissionForDays(order && order.days);
    if (commissionCents <= 0) return;
    if (!order || !order.ref_code) return;
    if ((order.mode || 'test') === 'test') return;
    if ((Number(order.amount_cents) || 0) <= 0) return;
    if (!['fulfilled'].includes(order.status)) return;
    // Resolve o dono do código: cliente (referral_codes) ou colaborador (affiliates).
    const rc = one('SELECT line_id FROM referral_codes WHERE code=?', order.ref_code);
    const aff = rc ? null : one('SELECT id, line_id, username, email, whatsapp FROM affiliates WHERE code=?', order.ref_code);
    if (!rc && !aff) return;
    const emailEq = (a, b) => a && b && a.trim().toLowerCase() === b.trim().toLowerCase();
    // Antifraude: sem autoindicação.
    if (rc) {
      const referrer = Number(rc.line_id);
      if (buyerLineId && Number(buyerLineId) === referrer) return;
      const refLine = cachedLine(referrer);
      if (refLine && buyerUsername && String(refLine.username) === String(buyerUsername)) return;
      const prof = one('SELECT email, phone FROM profiles WHERE line_id=?', referrer) || {};
      if (emailEq(order.payer_email, prof.email)) return;
      if (phoneKey(order.payer_whatsapp) && phoneKey(order.payer_whatsapp) === phoneKey(prof.phone)) return;
    } else {
      if (aff.line_id && buyerLineId && Number(buyerLineId) === Number(aff.line_id)) return;
      if (buyerUsername && aff.username && String(buyerUsername) === String(aff.username)) return;
      if (emailEq(order.payer_email, aff.email)) return;
      if (phoneKey(order.payer_whatsapp) && phoneKey(order.payer_whatsapp) === phoneKey(aff.whatsapp)) return;
    }
    run(`INSERT INTO referral_commissions(referrer_line_id, affiliate_id, code, order_ref, buyer_username, buyer_label, buyer_email, buyer_whatsapp,
          amount_cents, order_amount_cents, discount_cents, status, created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?, 'pending', ?)`,
      rc ? Number(rc.line_id) : 0, aff ? aff.id : null, order.ref_code, order.ref,
      buyerUsername || null, buyerUsername || order.payer_name || 'Indicação', order.payer_email || null, order.payer_whatsapp || null,
      commissionCents, Number(order.amount_cents) || 0, 0, nowIso());
    log('Comissão registrada (pendente)', order.ref, '->', rc ? `linha ${rc.line_id}` : `parceiro ${aff.id}`);
  } catch (e) { log('recordReferralCommission falhou (não bloqueia a compra):', e.message); }
}

// ---------- Histórico imutável ----------
function ledger(owner, deltaCents, kind, refId, note) {
  const o = asOwner(owner);
  run('INSERT INTO referral_ledger(line_id, affiliate_id, delta_cents, kind, ref_id, note, created_at) VALUES(?,?,?,?,?,?,?)',
    o.aff != null ? 0 : o.line, o.aff != null ? o.aff : null, Math.round(deltaCents), kind, refId || null, note || '', nowIso());
}

// ---------- Ajuste manual de saldo (testes/correções) ----------
// Credita (ou debita, com valor negativo) o saldo de um dono resolvido pelo código.
export function adminAdjustByCode(code, deltaCents, note) {
  const c = String(code || '').trim();
  if (!c) fail(400, 'Informe o código.');
  const amt = Math.round(Number(deltaCents) || 0);
  if (!amt) fail(400, 'Informe um valor diferente de zero.');
  const rc = one('SELECT line_id FROM referral_codes WHERE code=?', c);
  const aff = rc ? null : one('SELECT id, name, username FROM affiliates WHERE code=?', c);
  if (!rc && !aff) fail(404, 'Código não encontrado em clientes nem colaboradores.');
  const owner = rc ? Number(rc.line_id) : { aff: aff.id };
  ledger(owner, amt, 'adjust', null, note || 'Ajuste manual (painel)');
  log('Ajuste manual de saldo', c, amt, 'centavos');
  return {
    ok: true, code: c, kind: rc ? 'line' : 'aff',
    name: aff ? (aff.name || aff.username) : null,
    deltaCents: amt, balance: balance(owner),
  };
}

// ---------- Verificação (Mercado Pago + fornecedor) ----------
export async function verifyCommission(id) {
  const c = one('SELECT * FROM referral_commissions WHERE id=?', Number(id));
  if (!c) fail(404, 'Comissão não encontrada.');
  if (['paid', 'redeemed'].includes(c.status)) return { status: c.status, note: 'Já resgatada.' };
  const order = one('SELECT * FROM checkout_orders WHERE ref=?', c.order_ref);
  if (!order) return finalize(c, 'invalid', 'Pedido não encontrado no sistema.');
  if (order.mode === 'test') return finalize(c, 'invalid', 'Pedido em modo teste (não é compra real).');
  if ((Number(order.amount_cents) || 0) <= 0) return finalize(c, 'invalid', 'Pedido sem valor (grátis).');
  let payNote = '';
  if (order.mp_payment_id) {
    try {
      let pay;
      if ((order.gateway || 'mercadopago') === 'asaas') pay = await fetchOrderPayment(order, order.mp_payment_id);
      else if (/^\d+$/.test(order.mp_payment_id)) pay = await getPayment(order.mp_payment_id);
      else { // assinatura no cartão: vale a 1ª cobrança dela
        const j = one("SELECT payment_ref FROM extend_jobs WHERE status='counted' AND sub_id=(SELECT id FROM subscriptions WHERE preapproval_id=?) ORDER BY created_at LIMIT 1", order.mp_payment_id);
        if (!j) return finalize(c, 'pending', 'Cartão autorizado. Aguardando o Mercado Pago confirmar a 1ª cobrança.');
        pay = await getPayment(j.payment_ref);
      }
      const st = String(pay.status || '').toLowerCase();
      if (['refunded', 'charged_back', 'cancelled'].includes(st)) {
        const wasCredited = c.status === 'valid' || c.status === 'redeemed';
        const r = finalize(c, 'invalid', `Mercado Pago: pagamento ${st} (estornado/cancelado).`);
        if (wasCredited) notifyReversed(c);
        return r;
      }
      if (st !== 'approved') return finalize(c, 'pending', `Mercado Pago: pagamento ainda "${st || 'desconhecido'}". Aguardando aprovação.`);
      payNote = 'Pagamento aprovado no Mercado Pago';
    } catch (e) { return finalize(c, 'pending', `Não foi possível consultar o Mercado Pago agora: ${e.message}`); }
  } else if (order.status === 'fulfilled') {
    payNote = 'Pedido concluído (sem id do Mercado Pago salvo)';
  } else {
    return finalize(c, 'pending', 'Pagamento ainda não confirmado para este pedido.');
  }
  let subNote = 'Assinatura: não foi possível confirmar na API do fornecedor.';
  let subOk = Boolean(order.status === 'fulfilled' && order.line_id);
  try {
    let line = order.line_id ? cachedLine(order.line_id) : (c.buyer_username ? cachedLineByUsername(c.buyer_username) : null);
    if (!line && c.buyer_username) line = await fetchLineWithPassword(c.buyer_username).catch(() => null);
    if (line && !line.trash) { subOk = true; subNote = `Assinatura confirmada no fornecedor (usuário ${line.username}${line.expDate ? `, vence em ${String(line.expDate).slice(0, 10)}` : ''}).`; }
    else if (subOk) subNote = 'Assinatura considerada ativa pelo registro do pedido.';
  } catch (e) { subNote = `Assinatura: a API do fornecedor não respondeu agora (${e.message}).`; }
  if (!subOk) return finalize(c, 'pending', `${payNote}. Porém a assinatura não pôde ser confirmada. ${subNote}`);
  return finalize(c, 'valid', `${payNote}. ${subNote}`);
}

function finalize(c, status, note) {
  const owner = ownerOfCommission(c);
  const wasCredited = c.status === 'valid' || c.status === 'redeemed';
  if (status === 'valid' && !wasCredited) ledger(owner, c.amount_cents, 'commission', c.id, `Comissão pedido ${c.order_ref}`);
  if (status === 'invalid' && wasCredited) ledger(owner, -c.amount_cents, 'reversal', c.id, `Estorno comissão ${c.order_ref}`);
  const validatedAt = status === 'valid' ? (c.validated_at || nowIso()) : c.validated_at;
  run('UPDATE referral_commissions SET status=?, verify_note=?, validated_at=? WHERE id=?', status, String(note).slice(0, 400), validatedAt || null, c.id);
  return { status, note };
}

export function adminSetCommission(id, status, note) {
  const c = one('SELECT * FROM referral_commissions WHERE id=?', Number(id));
  if (!c) fail(404, 'Comissão não encontrada.');
  if (['paid', 'redeemed'].includes(c.status)) fail(400, 'Essa comissão já foi resgatada.');
  if (!['valid', 'invalid', 'pending'].includes(status)) fail(400, 'Status inválido.');
  return finalize(c, status, note || 'Ajuste manual do administrador');
}

function notifyReversed(c) {
  try {
    let email = null; let name = '';
    if (c.affiliate_id) { const a = one('SELECT name, email FROM affiliates WHERE id=?', c.affiliate_id) || {}; email = a.email; name = a.name; }
    else { const p = one('SELECT name, email FROM profiles WHERE line_id=?', c.referrer_line_id) || {}; email = p.email; name = p.name; }
    if (email) sendReferralReversedEmail(email, name, c.amount_cents).catch(() => {});
  } catch { /* não bloqueia */ }
}

export async function scanRefunds() {
  if (!refConfig().enabled) return;
  const since = new Date(Date.now() - 120 * 864e5).toISOString();
  const rows = all(`SELECT rc.id FROM referral_commissions rc
    JOIN checkout_orders o ON o.ref = rc.order_ref
    WHERE rc.status IN('valid','redeemed') AND rc.created_at >= ? AND o.mp_payment_id IS NOT NULL AND o.mp_payment_id <> ''
    ORDER BY rc.id DESC LIMIT 40`, since);
  for (const r of rows) { try { await verifyCommission(r.id); } catch { /* continua */ } }
}

export async function verifyOwnerCommissions(owner) {
  const wc = commWhere(owner);
  const rows = all(`SELECT id FROM referral_commissions WHERE ${wc.sql} AND status IN ('pending','valid')`, ...wc.a);
  const out = [];
  for (const r of rows) { try { out.push({ id: r.id, ...(await verifyCommission(r.id)) }); } catch (e) { out.push({ id: r.id, status: 'error', note: e.message }); } }
  return out;
}
export const verifyClientCommissions = (lineId) => verifyOwnerCommissions(lineId); // compat

// ---------- Chave Pix ----------
const PIX = {
  cpf_cnpj: { re: /^\d{11}$|^\d{14}$/, clean: (v) => v.replace(/\D/g, ''), label: 'CPF/CNPJ' },
  email: { re: /^[^@\s]+@[^@\s]+\.[^@\s]+$/, clean: (v) => v.trim().toLowerCase(), label: 'E-mail' },
  phone: { re: /^\d{10,13}$/, clean: (v) => v.replace(/\D/g, ''), label: 'Telefone' },
  random: { re: /^[0-9a-fA-F-]{32,36}$/, clean: (v) => v.trim(), label: 'Chave aleatória' },
};
function maskPix(type, clean) {
  if (type === 'email') { const [u, d] = clean.split('@'); return `${u.slice(0, 2)}***@${d || ''}`; }
  if (clean.length <= 4) return '***';
  return `${clean.slice(0, 3)}***${clean.slice(-2)}`;
}
export function setPixKey(owner, type, raw) {
  const def = PIX[type];
  if (!def) fail(400, 'Tipo de chave Pix inválido.');
  const clean = def.clean(String(raw || ''));
  if (!def.re.test(clean)) fail(400, `Chave Pix inválida para o tipo ${def.label}.`);
  const masked = maskPix(type, clean); const enc = seal(clean); const o = asOwner(owner);
  if (o.aff != null) run('UPDATE affiliates SET pix_type=?, pix_enc=?, pix_masked=? WHERE id=?', type, enc, masked, o.aff);
  else run(`INSERT INTO pix_keys(line_id, key_type, key_enc, key_masked, updated_at) VALUES(?,?,?,?,?)
       ON CONFLICT(line_id) DO UPDATE SET key_type=excluded.key_type, key_enc=excluded.key_enc, key_masked=excluded.key_masked, updated_at=excluded.updated_at`,
    o.line, type, enc, masked, nowIso());
  return { type, masked };
}
export function getPixKeyMasked(owner) {
  const o = asOwner(owner);
  if (o.aff != null) { const a = one('SELECT pix_type, pix_masked FROM affiliates WHERE id=?', o.aff); return a && a.pix_masked ? { type: a.pix_type, masked: a.pix_masked } : null; }
  const r = one('SELECT key_type, key_masked FROM pix_keys WHERE line_id=?', o.line);
  return r ? { type: r.key_type, masked: r.key_masked } : null;
}
function pixOf(owner) {
  const o = asOwner(owner);
  if (o.aff != null) { const a = one('SELECT pix_enc, pix_masked FROM affiliates WHERE id=?', o.aff); return a && a.pix_enc ? { enc: a.pix_enc, masked: a.pix_masked } : null; }
  const r = one('SELECT key_enc, key_masked FROM pix_keys WHERE line_id=?', o.line);
  return r ? { enc: r.key_enc, masked: r.key_masked } : null;
}

// ---------- Saque em dinheiro (Pix) ----------
export function requestPixPayout(owner, amountCents) {
  const cfg = refConfig(); const bal = balance(owner); const o = asOwner(owner);
  amountCents = Math.round(Number(amountCents) || 0);
  if (amountCents <= 0) fail(400, 'Informe um valor válido.');
  if (amountCents < cfg.minPayoutCents) fail(400, `O valor mínimo para saque em dinheiro é R$ ${(cfg.minPayoutCents / 100).toFixed(2).replace('.', ',')}.`);
  if (amountCents > bal.availableCents) fail(400, 'Valor maior que o seu saldo disponível.');
  const pk = pixOf(owner);
  if (!pk) fail(400, 'Cadastre sua chave Pix antes de solicitar o saque.');
  const r = run(`INSERT INTO referral_payouts(line_id, affiliate_id, kind, amount_cents, pix_key_masked, pix_key_enc, status, created_at, updated_at)
                 VALUES(?,?, 'pix', ?, ?, ?, 'review', ?, ?)`,
    o.aff != null ? 0 : o.line, o.aff != null ? o.aff : null, amountCents, pk.masked, pk.enc, nowIso(), nowIso());
  return one('SELECT * FROM referral_payouts WHERE id=?', Number(r.lastInsertRowid));
}

// ---------- Troca por DIAS / ACESSO (API oficial do fornecedor) ----------
function durationBody(days) { const d = Math.max(1, Number(days) || 0); return d === 15 ? { days: 15 } : { months: Math.max(1, Math.round(d / 30)) }; }
async function extendLine(lineId, days) { await api('PATCH', `/lines/v2/extend/${lineId}`, { body: durationBody(days) }); }
async function createLineForPlan(plan, payer, overrideDays) {
  const combo = plan.package_key ? combinedByKey(plan.package_key) : null;
  if (!plan.supplier_plan_id || !combo) fail(400, 'Este plano ainda não está configurado com o fornecedor. Avise o suporte.');
  const body = {
    isTrial: 0, planId: Number(plan.supplier_plan_id), package_iptv: combo.iptv, package_p2p: combo.p2p,
    access_iptv: Math.max(1, Number(plan.screens) || 1), access_nexus: 0, country: 'Brasil', ...durationBody(overrideDays || plan.days),
    ...(parsePhone(payer.whatsapp).phone ? { whatsapp: parsePhone(payer.whatsapp).phone } : {}),
  };
  const r = await api('POST', '/lines/v2', { body });
  const line = normalizeLine(r.data?.line || r.data?.data || r.data || {});
  try { absorbLine(r.data); } catch { /* cache best-effort */ }
  return line;
}

// Cliente (tem linha): troca saldo por DIAS, estendendo a própria linha.
export async function requestDaysPayout(owner, days) {
  const o = asOwner(owner);
  if (o.aff != null) return requestAffiliateAccess(o.aff, days);
  const lineId = o.line;
  days = Math.max(0, Math.round(Number(days) || 0));
  if (days <= 0) fail(400, 'Escolha quantos dias quer resgatar.');
  const opt = daySwapOptions().find((x) => x.days === days);
  if (!opt) fail(400, 'Período indisponível para troca.');
  const cost = opt.cost; const bal = balance(owner);
  if (cost > bal.availableCents) fail(400, 'Saldo insuficiente para esse período.');
  if (!cachedLine(lineId)) fail(404, 'Sua conta não foi localizada na lista do fornecedor. Tente de novo em instantes.');
  const pr = run("INSERT INTO referral_payouts(line_id, kind, amount_cents, days, status, created_at, updated_at) VALUES(?, 'days', ?, ?, 'processing', ?, ?)", lineId, cost, days, nowIso(), nowIso());
  const payoutId = Number(pr.lastInsertRowid);
  try {
    await extendLine(lineId, days);
    ledger(owner, -cost, 'payout_days', payoutId, `Troca por ${days} dia(s)`);
    run("UPDATE referral_payouts SET status='paid', note=?, updated_at=? WHERE id=?", `+${days} dia(s) na conta`, nowIso(), payoutId);
    redeemCommissions(owner, cost, payoutId);
    syncLines({ force: true }).catch(() => {});
    return { ok: true, status: 'paid', days, cost, note: `${days} dia(s) adicionados na sua conta!` };
  } catch (e) {
    run("UPDATE referral_payouts SET status='processing', note=?, updated_at=? WHERE id=?", `Falha ao aplicar agora: ${e.message}`, nowIso(), payoutId);
    log('Troca por dias em processamento (fornecedor):', lineId, e.message);
    return { ok: false, status: 'processing', days, cost, note: 'Estamos processando seu pagamento. Assim que liberar, os dias entram na sua conta.' };
  }
}

// Colaborador: troca saldo por ACESSO — cria a linha (ou estende, se já tiver).
async function requestAffiliateAccess(affId, days) {
  const aff = one('SELECT * FROM affiliates WHERE id=?', Number(affId));
  if (!aff) fail(404, 'Colaborador não encontrado.');
  days = Math.max(0, Math.round(Number(days) || 0));
  const opt = affiliateSwapOptions().find((x) => x.days === days);
  if (!opt) fail(400, 'Período indisponível (a troca por acesso começa no plano de 1 mês).');
  const plan = one('SELECT * FROM sale_plans WHERE id=?', opt.planId);
  const cost = opt.cost; const owner = { aff: affId }; const bal = balance(owner);
  if (cost > bal.availableCents) fail(400, 'Saldo insuficiente para esse plano.');
  const pr = run("INSERT INTO referral_payouts(line_id, affiliate_id, kind, amount_cents, days, status, created_at, updated_at) VALUES(?,?, 'days', ?, ?, 'processing', ?, ?)", aff.line_id || 0, affId, cost, days, nowIso(), nowIso());
  const payoutId = Number(pr.lastInsertRowid);
  try {
    let credentials = null;
    if (aff.line_id && cachedLine(aff.line_id)) {
      await extendLine(aff.line_id, days);
    } else {
      const line = await createLineForPlan(plan, { whatsapp: aff.whatsapp }, days);
      run('UPDATE affiliates SET line_id=? WHERE id=?', line.id || null, affId);
      // Vincula o e-mail do colaborador à linha: assim os e-mails de boas-vindas e
      // de vencimento/renovação automáticos passam a valer para o acesso dele.
      run(`INSERT INTO profiles(line_id, name, email, phone, updated_at) VALUES(?,?,?,?,?)
           ON CONFLICT(line_id) DO UPDATE SET name=excluded.name, email=excluded.email, phone=excluded.phone, updated_at=excluded.updated_at`,
        line.id, aff.name || null, aff.email || null, aff.whatsapp || null, nowIso());
      credentials = { username: line.username || '(ver no painel)', password: line.password || '(ver no painel)' };
      if (line.id && aff.email) sendActionEmail('welcome', line, { email: aff.email, password: line.password, planDays: days, planName: planLabelDays(days) }).catch(() => {});
    }
    ledger(owner, -cost, 'payout_days', payoutId, `Troca por acesso (${days} dia(s))`);
    run("UPDATE referral_payouts SET status='paid', note=?, updated_at=? WHERE id=?", `Acesso ${planLabelDays(days)} liberado`, nowIso(), payoutId);
    redeemCommissions(owner, cost, payoutId);
    syncLines({ force: true }).catch(() => {});
    return { ok: true, status: 'paid', days, cost, credentials, note: credentials ? 'Acesso criado! Veja seus dados abaixo.' : `${planLabelDays(days)} adicionados ao seu acesso!` };
  } catch (e) {
    run("UPDATE referral_payouts SET status='processing', note=?, updated_at=? WHERE id=?", `Falha ao liberar agora: ${e.message}`, nowIso(), payoutId);
    log('Troca por acesso em processamento (fornecedor):', affId, e.message);
    return { ok: false, status: 'processing', days, cost, note: 'Estamos processando seu pagamento. Assim que liberar, seu acesso é criado.' };
  }
}

function redeemCommissions(owner, amountCents, payoutId) {
  let left = amountCents; const wc = commWhere(owner);
  const rows = all(`SELECT id, amount_cents FROM referral_commissions WHERE ${wc.sql} AND status='valid' ORDER BY id ASC`, ...wc.a);
  for (const r of rows) { if (left <= 0) break; run("UPDATE referral_commissions SET status='redeemed', payout_id=?, settled_at=? WHERE id=?", payoutId, nowIso(), r.id); left -= r.amount_cents; }
}

// ---------- Admin: concluir / recusar saque ----------
export function markPayoutPaid(payoutId, adminName, proof) {
  const p = one('SELECT * FROM referral_payouts WHERE id=?', Number(payoutId));
  if (!p) fail(404, 'Solicitação não encontrada.');
  if (p.status === 'paid') return { already: true };
  const owner = ownerOfPayout(p);
  if (p.kind === 'pix') ledger(owner, -p.amount_cents, 'payout_pix', p.id, `Saque Pix pago${proof ? ` (${String(proof).slice(0, 60)})` : ''}`);
  if (p.kind === 'days' && p.status !== 'paid') {
    const already = one('SELECT COUNT(*) c FROM referral_ledger WHERE kind=? AND ref_id=?', 'payout_days', p.id);
    if (!already || !already.c) ledger(owner, -p.amount_cents, 'payout_days', p.id, 'Troca concluída manualmente');
  }
  run("UPDATE referral_payouts SET status='paid', admin_name=?, proof=?, updated_at=? WHERE id=?", adminName || '', String(proof || '').slice(0, 200), nowIso(), p.id);
  redeemCommissions(owner, p.amount_cents, p.id);
  return { ok: true };
}
export function rejectPayout(payoutId, adminName, reason) {
  const p = one('SELECT * FROM referral_payouts WHERE id=?', Number(payoutId));
  if (!p) fail(404, 'Solicitação não encontrada.');
  if (p.status === 'paid') fail(400, 'Esse saque já foi pago.');
  const deb = one('SELECT COALESCE(SUM(delta_cents),0) s FROM referral_ledger WHERE ref_id=? AND kind=?', p.id, 'payout_days');
  if (deb && deb.s < 0) ledger(ownerOfPayout(p), -deb.s, 'adjust', p.id, 'Estorno de troca recusada');
  run("UPDATE referral_payouts SET status='rejected', admin_name=?, note=?, updated_at=? WHERE id=?", adminName || '', String(reason || '').slice(0, 200), nowIso(), p.id);
  return { ok: true };
}

// ---------- Leituras ----------
export function clientHistory(owner) {
  const wc = commWhere(owner);
  return all(`SELECT id, buyer_label, code, amount_cents, status, verify_note, created_at, validated_at FROM referral_commissions WHERE ${wc.sql} ORDER BY id DESC`, ...wc.a)
    .map((r) => ({ id: r.id, buyer: r.buyer_label || 'Indicação', code: r.code, amountCents: r.amount_cents, status: r.status, note: r.verify_note || '', createdAt: r.created_at, validatedAt: r.validated_at }));
}
export function clientPayouts(owner) {
  const wp = payWhere(owner);
  return all(`SELECT id, kind, amount_cents, days, status, created_at, updated_at FROM referral_payouts WHERE ${wp.sql} ORDER BY id DESC`, ...wp.a)
    .map((p) => ({ id: p.id, kind: p.kind, amountCents: p.amount_cents, days: p.days, status: p.status, createdAt: p.created_at }));
}
