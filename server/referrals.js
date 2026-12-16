// Programa "Indique e Ganhe" — comissão em DINHEIRO por compra válida.
//
// Regras centrais (TUDO validado no backend; o cliente nunca altera saldo):
//  - A comissão nasce PENDENTE quando uma compra REAL e PAGA usa o código de alguém.
//  - Só vira VÁLIDA depois da verificação: pagamento aprovado no Mercado Pago E a
//    assinatura foi criada no fornecedor. Estorno/chargeback -> INVÁLIDA.
//  - 1 comissão por pedido (order_ref UNIQUE). Sem autoindicação. Sem teste/grátis.
//  - Saldo = histórico imutável (referral_ledger). Saques reservam o valor.
import { one, all, run, appSettings } from './db.js';
import { api } from './supplier.js';
import { cachedLine, cachedLineByUsername, fetchLineWithPassword, syncLines } from './lines.js';
import { getPayment } from './mercadopago.js';
import { seal, open } from './crypto-box.js';
import { nowIso, log, fail } from './util.js';
import { sendReferralReversedEmail } from './email.js';

// ---------- Configuração (editável no painel) ----------
export function refConfig() {
  const s = appSettings();
  return {
    enabled: s.referral_program_enabled !== false,
    commissionCents: Math.max(0, Number(s.referral_commission_cents) || 0),       // 1 mês (base)
    commission3mCents: Math.max(0, Number(s.referral_commission_3m_cents) || 0),  // 3 meses
    commission6mCents: Math.max(0, Number(s.referral_commission_6m_cents) || 0),  // 6 meses
    commission12mCents: Math.max(0, Number(s.referral_commission_12m_cents) || 0),// 1 ano
    discountPercent: Math.max(0, Math.min(100, Number(s.referral_discount_percent) || 0)),
    minPayoutCents: Math.max(0, Number(s.referral_min_payout_cents) || 0),
  };
}
// Comissão conforme a DURAÇÃO do plano comprado (quanto maior, maior a comissão).
export function commissionForDays(days) {
  const c = refConfig(); const d = Number(days) || 0;
  if (d >= 360) return c.commission12mCents || c.commissionCents;
  if (d >= 180) return c.commission6mCents || c.commissionCents;
  if (d >= 90) return c.commission3mCents || c.commissionCents;
  return c.commissionCents;
}
// Rótulo amigável a partir dos dias (30 => "1 mês", 90 => "3 meses", 365 => "1 ano").
function planLabelDays(d) {
  d = Number(d) || 0;
  if (d >= 360 && d % 365 === 0) { const y = d / 365; return y === 1 ? '1 ano' : `${y} anos`; }
  if (d >= 360) return '1 ano';
  if (d % 30 === 0) { const m = d / 30; return m === 1 ? '1 mês' : `${m} meses`; }
  return `${d} dias`;
}
// Opções de troca por dias, com os PREÇOS REAIS dos planos ativos.
// 15 dias é derivado do plano mensal (metade do valor de 1 mês).
export function daySwapOptions() {
  const plans = all("SELECT days, price_cents FROM sale_plans WHERE active=1 AND is_test=0 AND price_cents>0 ORDER BY days ASC");
  const opts = [];
  if (plans.length) {
    const monthly = plans.find((p) => p.days >= 28 && p.days <= 31) || plans[0];
    const cost15 = Math.max(1, Math.round((monthly.price_cents * 15) / monthly.days));
    opts.push({ days: 15, cost: cost15, label: '15 dias' });
  }
  const seen = new Set([15]);
  for (const p of plans) { const dd = Number(p.days) || 0; if (dd < 15 || seen.has(dd)) continue; seen.add(dd); opts.push({ days: dd, cost: p.price_cents, label: planLabelDays(dd) }); }
  return opts.sort((a, b) => a.days - b.days);
}

// ---------- Saldo (derivado do histórico imutável) ----------
// disponível = soma do ledger (créditos validados − débitos pagos) − valor reservado
// por saques em análise/processando (que ainda não debitaram o ledger).
export function balance(lineId) {
  lineId = Number(lineId);
  const settled = (one('SELECT COALESCE(SUM(delta_cents),0) s FROM referral_ledger WHERE line_id=?', lineId) || {}).s || 0;
  const reserved = (one("SELECT COALESCE(SUM(amount_cents),0) s FROM referral_payouts WHERE line_id=? AND status IN ('review','processing')", lineId) || {}).s || 0;
  const paid = (one("SELECT COALESCE(SUM(amount_cents),0) s FROM referral_payouts WHERE line_id=? AND status='paid'", lineId) || {}).s || 0;
  const byStatus = (st) => one("SELECT COUNT(*) c, COALESCE(SUM(amount_cents),0) s FROM referral_commissions WHERE referrer_line_id=? AND status=?", lineId, st) || { c: 0, s: 0 };
  const pend = byStatus('pending'); const valid = byStatus('valid'); const inval = byStatus('invalid'); const red = byStatus('redeemed');
  return {
    availableCents: Math.max(0, settled - reserved),
    reservedCents: reserved,
    paidCents: paid,
    pendingCount: pend.c, pendingCents: pend.s,
    approvedCount: valid.c + red.c,
    rejectedCount: inval.c,
    totalCount: pend.c + valid.c + inval.c + red.c,
    minPayoutCents: refConfig().minPayoutCents,
  };
}

// ---------- Registrar comissão (chamado pelo checkout numa compra PAGA e REAL) ----------
// Não credita o saldo aqui: nasce PENDENTE. Só o admin (verificação) valida.
export function recordReferralCommission(order, buyerUsername, buyerLineId) {
  try {
    const cfg = refConfig();
    if (!cfg.enabled) return;
    const commissionCents = commissionForDays(order && order.days);
    if (commissionCents <= 0) return;
    if (!order || !order.ref_code) return;
    if ((order.mode || 'test') === 'test') return;            // modo teste do MP não gera comissão
    if ((Number(order.amount_cents) || 0) <= 0) return;       // compra grátis não gera comissão
    if (!['fulfilled'].includes(order.status)) return;        // só compra REAL concluída
    const rc = one('SELECT line_id FROM referral_codes WHERE code=?', order.ref_code);
    if (!rc) return;
    const referrer = Number(rc.line_id);
    // Antifraude: sem autoindicação (mesma linha, mesmo usuário, mesmo contato).
    if (buyerLineId && Number(buyerLineId) === referrer) return;
    const refLine = cachedLine(referrer);
    if (refLine && buyerUsername && String(refLine.username) === String(buyerUsername)) return;
    const refProf = one('SELECT email, phone FROM profiles WHERE line_id=?', referrer) || {};
    const digits = (x) => String(x || '').replace(/\D/g, '');
    if (order.payer_email && refProf.email && order.payer_email.trim().toLowerCase() === refProf.email.trim().toLowerCase()) return;
    if (order.payer_whatsapp && refProf.phone && digits(order.payer_whatsapp).length >= 8 && digits(order.payer_whatsapp) === digits(refProf.phone)) return;
    // 1 comissão por pedido (order_ref UNIQUE evita duplicidade mesmo em corrida).
    run(`INSERT INTO referral_commissions(referrer_line_id, code, order_ref, buyer_username, buyer_label, buyer_email, buyer_whatsapp,
          amount_cents, order_amount_cents, discount_cents, status, created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?, 'pending', ?)`,
      referrer, order.ref_code, order.ref, buyerUsername || null, buyerUsername || order.payer_name || 'Indicação',
      order.payer_email || null, order.payer_whatsapp || null,
      commissionCents, Number(order.amount_cents) || 0, 0, nowIso());
    log('Comissão de indicação registrada (pendente)', order.ref, '->', referrer);
  } catch (e) { log('recordReferralCommission falhou (não bloqueia a compra):', e.message); }
}

// ---------- Movimentações no histórico imutável ----------
function ledger(lineId, deltaCents, kind, refId, note) {
  run('INSERT INTO referral_ledger(line_id, delta_cents, kind, ref_id, note, created_at) VALUES(?,?,?,?,?,?)',
    Number(lineId), Math.round(deltaCents), kind, refId || null, note || '', nowIso());
}

// ---------- Verificação (fonte: Mercado Pago + fornecedor) ----------
// Retorna o status novo e um bilhete explicando. Credita/estorna o ledger 1x.
export async function verifyCommission(id) {
  const c = one('SELECT * FROM referral_commissions WHERE id=?', Number(id));
  if (!c) fail(404, 'Comissão não encontrada.');
  if (['paid', 'redeemed'].includes(c.status)) return { status: c.status, note: 'Já resgatada.' };
  const order = one('SELECT * FROM checkout_orders WHERE ref=?', c.order_ref);
  if (!order) return finalize(c, 'invalid', 'Pedido não encontrado no sistema.');

  // 1) Pagamento: fonte da verdade é o Mercado Pago.
  let payNote = '';
  if (order.mode === 'test') return finalize(c, 'invalid', 'Pedido em modo teste (não é compra real).');
  if ((Number(order.amount_cents) || 0) <= 0) return finalize(c, 'invalid', 'Pedido sem valor (grátis).');
  if (order.mp_payment_id) {
    try {
      const pay = await getPayment(order.mp_payment_id);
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

  // 2) Assinatura: foi criada no fornecedor? (a linha do comprador existe)
  let subNote = 'Assinatura: não foi possível confirmar na API do fornecedor (linha não localizada).';
  let subOk = Boolean(order.status === 'fulfilled' && order.line_id); // o checkout só marca 'fulfilled' após criar a linha
  try {
    let line = order.line_id ? cachedLine(order.line_id) : (c.buyer_username ? cachedLineByUsername(c.buyer_username) : null);
    if (!line && c.buyer_username) line = await fetchLineWithPassword(c.buyer_username).catch(() => null);
    if (line && !line.trash) { subOk = true; subNote = `Assinatura confirmada no fornecedor (usuário ${line.username}${line.expDate ? `, vence em ${String(line.expDate).slice(0, 10)}` : ''}).`; }
    else if (subOk) subNote = 'Assinatura considerada ativa pelo registro do pedido (linha criada na compra).';
  } catch (e) { subNote = `Assinatura: a API do fornecedor não respondeu agora (${e.message}).`; }

  if (!subOk) return finalize(c, 'pending', `${payNote}. Porém a assinatura não pôde ser confirmada. ${subNote}`);
  return finalize(c, 'valid', `${payNote}. ${subNote}`);
}

// Aplica a transição de status e ajusta o ledger (idempotente por comissão).
function finalize(c, status, note) {
  const wasCredited = c.status === 'valid' || c.status === 'redeemed';
  if (status === 'valid' && !wasCredited) ledger(c.referrer_line_id, c.amount_cents, 'commission', c.id, `Comissão pedido ${c.order_ref}`);
  if (status === 'invalid' && wasCredited) ledger(c.referrer_line_id, -c.amount_cents, 'reversal', c.id, `Estorno comissão ${c.order_ref}`);
  const validatedAt = status === 'valid' ? (c.validated_at || nowIso()) : c.validated_at;
  run('UPDATE referral_commissions SET status=?, verify_note=?, validated_at=? WHERE id=?', status, String(note).slice(0, 400), validatedAt || null, c.id);
  return { status, note };
}

// Ajuste manual do admin (aprovar/recusar à mão) — usa a mesma lógica de ledger.
export function adminSetCommission(id, status, note) {
  const c = one('SELECT * FROM referral_commissions WHERE id=?', Number(id));
  if (!c) fail(404, 'Comissão não encontrada.');
  if (['paid', 'redeemed'].includes(c.status)) fail(400, 'Essa comissão já foi resgatada.');
  if (!['valid', 'invalid', 'pending'].includes(status)) fail(400, 'Status inválido.');
  return finalize(c, status, note || 'Ajuste manual do administrador');
}

// Avisa por e-mail o cliente que indicou que a comissão foi retirada por reembolso.
function notifyReversed(c) {
  try {
    const prof = one('SELECT name, email FROM profiles WHERE line_id=?', c.referrer_line_id) || {};
    if (prof.email) sendReferralReversedEmail(prof.email, prof.name, c.amount_cents).catch(() => {});
  } catch { /* não bloqueia */ }
}

// Varredura automática de reembolsos: reconfere comissões já creditadas (últimos 120
// dias) no Mercado Pago e retira as que foram estornadas/canceladas. Roda em 2º plano.
export async function scanRefunds() {
  if (!refConfig().enabled) return;
  const since = new Date(Date.now() - 120 * 864e5).toISOString();
  const rows = all(`SELECT rc.id FROM referral_commissions rc
    JOIN checkout_orders o ON o.ref = rc.order_ref
    WHERE rc.status IN('valid','redeemed') AND rc.created_at >= ? AND o.mp_payment_id IS NOT NULL AND o.mp_payment_id <> ''
    ORDER BY rc.id DESC LIMIT 40`, since);
  for (const r of rows) { try { await verifyCommission(r.id); } catch { /* continua */ } }
}

export async function verifyClientCommissions(lineId) {
  const rows = all("SELECT id FROM referral_commissions WHERE referrer_line_id=? AND status IN ('pending','valid')", Number(lineId));
  const out = [];
  for (const r of rows) { try { out.push({ id: r.id, ...(await verifyCommission(r.id)) }); } catch (e) { out.push({ id: r.id, status: 'error', note: e.message }); } }
  return out;
}

// ---------- Chave Pix (criptografada) ----------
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
export function setPixKey(lineId, type, raw) {
  const def = PIX[type];
  if (!def) fail(400, 'Tipo de chave Pix inválido.');
  const clean = def.clean(String(raw || ''));
  if (!def.re.test(clean)) fail(400, `Chave Pix inválida para o tipo ${def.label}.`);
  const masked = maskPix(type, clean);
  run(`INSERT INTO pix_keys(line_id, key_type, key_enc, key_masked, updated_at) VALUES(?,?,?,?,?)
       ON CONFLICT(line_id) DO UPDATE SET key_type=excluded.key_type, key_enc=excluded.key_enc, key_masked=excluded.key_masked, updated_at=excluded.updated_at`,
    Number(lineId), type, seal(clean), masked, nowIso());
  return { type, masked };
}
export function getPixKeyMasked(lineId) {
  const r = one('SELECT key_type, key_masked FROM pix_keys WHERE line_id=?', Number(lineId));
  return r ? { type: r.key_type, masked: r.key_masked } : null;
}

// ---------- Saque em dinheiro (Pix) ----------
export function requestPixPayout(lineId, amountCents) {
  const cfg = refConfig();
  const bal = balance(lineId);
  amountCents = Math.round(Number(amountCents) || 0);
  if (amountCents <= 0) fail(400, 'Informe um valor válido.');
  if (amountCents < cfg.minPayoutCents) fail(400, `O valor mínimo para saque em dinheiro é R$ ${(cfg.minPayoutCents / 100).toFixed(2).replace('.', ',')}.`);
  if (amountCents > bal.availableCents) fail(400, 'Valor maior que o seu saldo disponível.');
  const pk = one('SELECT key_type, key_enc, key_masked FROM pix_keys WHERE line_id=?', Number(lineId));
  if (!pk) fail(400, 'Cadastre sua chave Pix antes de solicitar o saque.');
  const r = run(`INSERT INTO referral_payouts(line_id, kind, amount_cents, pix_key_masked, pix_key_enc, status, created_at, updated_at)
                 VALUES(?, 'pix', ?, ?, ?, 'review', ?, ?)`, Number(lineId), amountCents, pk.key_masked, pk.key_enc, nowIso(), nowIso());
  return one('SELECT * FROM referral_payouts WHERE id=?', Number(r.lastInsertRowid));
}

// ---------- Troca por DIAS (via API oficial do fornecedor) ----------
// O fornecedor aceita extensão de 15 dias OU meses inteiros. Para um período em dias,
// mandamos 15 dias (quando for 15) ou o nº de meses equivalente (igual à criação do plano).
function extendSteps(days) {
  days = Math.max(1, Math.round(Number(days) || 0));
  if (days === 15) return [{ days: 15 }];
  return [{ months: Math.max(1, Math.round(days / 30)) }];
}
export async function requestDaysPayout(lineId, days) {
  lineId = Number(lineId);
  days = Math.max(0, Math.round(Number(days) || 0));
  if (days <= 0) fail(400, 'Escolha quantos dias quer resgatar.');
  // O custo vem do PREÇO REAL do plano correspondente (ou dos 15 dias derivados).
  const opt = daySwapOptions().find((o) => o.days === days);
  if (!opt) fail(400, 'Período indisponível para troca.');
  const cost = opt.cost;
  const steps = extendSteps(days);
  const bal = balance(lineId);
  if (cost <= 0) fail(400, 'Período inválido.');
  if (cost > bal.availableCents) fail(400, 'Saldo insuficiente para esse período.');
  const line = cachedLine(lineId);
  if (!line) fail(404, 'Sua conta não foi localizada na lista do fornecedor. Tente de novo em instantes.');
  // Cria o saque RESERVANDO o saldo (status processing) antes de chamar a API.
  const pr = run(`INSERT INTO referral_payouts(line_id, kind, amount_cents, days, status, created_at, updated_at)
                  VALUES(?, 'days', ?, ?, 'processing', ?, ?)`, lineId, cost, days, nowIso(), nowIso());
  const payoutId = Number(pr.lastInsertRowid);
  try {
    for (const body of steps) await api('PATCH', `/lines/v2/extend/${lineId}`, { body });
    // Sucesso: debita o saldo, marca pago e as comissões como resgatadas.
    ledger(lineId, -cost, 'payout_days', payoutId, `Troca por ${days} dia(s)`);
    run("UPDATE referral_payouts SET status='paid', note=?, updated_at=? WHERE id=?", `+${days} dia(s) aplicados na conta`, nowIso(), payoutId);
    redeemCommissions(lineId, cost, payoutId);
    syncLines({ force: true }).catch(() => {});
    return { ok: true, status: 'paid', days, cost, note: `${days} dia(s) adicionados na sua conta!` };
  } catch (e) {
    // Fornecedor sem crédito / fora do ar: fica "processando" (saldo segue reservado).
    run("UPDATE referral_payouts SET status='processing', note=?, updated_at=? WHERE id=?", `Falha ao aplicar agora: ${e.message}`, nowIso(), payoutId);
    log('Troca por dias em processamento (fornecedor):', lineId, e.message);
    return { ok: false, status: 'processing', days, cost, note: 'Estamos processando seu pagamento. Assim que liberar, os dias entram na sua conta.' };
  }
}

// Marca comissões válidas (mais antigas primeiro) como resgatadas até cobrir o valor.
function redeemCommissions(lineId, amountCents, payoutId) {
  let left = amountCents;
  const rows = all("SELECT id, amount_cents FROM referral_commissions WHERE referrer_line_id=? AND status='valid' ORDER BY id ASC", Number(lineId));
  for (const r of rows) {
    if (left <= 0) break;
    run("UPDATE referral_commissions SET status='redeemed', payout_id=?, settled_at=? WHERE id=?", payoutId, nowIso(), r.id);
    left -= r.amount_cents;
  }
}

// ---------- Admin: concluir / recusar saque ----------
export function markPayoutPaid(payoutId, adminName, proof) {
  const p = one('SELECT * FROM referral_payouts WHERE id=?', Number(payoutId));
  if (!p) fail(404, 'Solicitação não encontrada.');
  if (p.status === 'paid') return { already: true };
  if (p.kind === 'pix') ledger(p.line_id, -p.amount_cents, 'payout_pix', p.id, `Saque Pix pago${proof ? ` (${String(proof).slice(0, 60)})` : ''}`);
  // days já debitou no sucesso; se ainda estava 'processing', debita agora (admin concluiu manual).
  if (p.kind === 'days' && p.status !== 'paid') {
    const already = one('SELECT COUNT(*) c FROM referral_ledger WHERE kind=? AND ref_id=?', 'payout_days', p.id);
    if (!already || !already.c) ledger(p.line_id, -p.amount_cents, 'payout_days', p.id, 'Troca por dias concluída manualmente');
  }
  run("UPDATE referral_payouts SET status='paid', admin_name=?, proof=?, updated_at=? WHERE id=?", adminName || '', String(proof || '').slice(0, 200), nowIso(), p.id);
  redeemCommissions(p.line_id, p.amount_cents, p.id);
  return { ok: true };
}
export function rejectPayout(payoutId, adminName, reason) {
  const p = one('SELECT * FROM referral_payouts WHERE id=?', Number(payoutId));
  if (!p) fail(404, 'Solicitação não encontrada.');
  if (p.status === 'paid') fail(400, 'Esse saque já foi pago.');
  // Se um 'days' já tinha debitado o ledger (aplicou e depois recusou), devolve o saldo.
  const deb = one('SELECT COALESCE(SUM(delta_cents),0) s FROM referral_ledger WHERE ref_id=? AND kind=?', p.id, 'payout_days');
  if (deb && deb.s < 0) ledger(p.line_id, -deb.s, 'adjust', p.id, 'Estorno de troca recusada');
  run("UPDATE referral_payouts SET status='rejected', admin_name=?, note=?, updated_at=? WHERE id=?", adminName || '', String(reason || '').slice(0, 200), nowIso(), p.id);
  return { ok: true };
}

// ---------- Leituras para portal/admin ----------
export function clientHistory(lineId) {
  return all('SELECT id, buyer_label, code, amount_cents, status, verify_note, created_at, validated_at FROM referral_commissions WHERE referrer_line_id=? ORDER BY id DESC', Number(lineId))
    .map((r) => ({ id: r.id, buyer: r.buyer_label || 'Indicação', code: r.code, amountCents: r.amount_cents, status: r.status, note: r.verify_note || '', createdAt: r.created_at, validatedAt: r.validated_at }));
}
export function clientPayouts(lineId) {
  return all('SELECT id, kind, amount_cents, days, status, created_at, updated_at FROM referral_payouts WHERE line_id=? ORDER BY id DESC', Number(lineId))
    .map((p) => ({ id: p.id, kind: p.kind, amountCents: p.amount_cents, days: p.days, status: p.status, createdAt: p.created_at }));
}
