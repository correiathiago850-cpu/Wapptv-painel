// Checkout: cria pedidos, calcula preço (cupom/indicação) e, quando o pagamento é
// confirmado, LIBERA o acesso automaticamente.
//
// SEGURANÇA DE CRÉDITOS: o fornecedor não tem "modo teste". Então, quando o
// Mercado Pago está em modo TESTE, a liberação é SIMULADA (não cria linha de
// verdade, não gasta crédito). Só no modo PRODUÇÃO a conta é criada na API.
import { one, run, db, appSettings, audit } from './db.js';
import { api } from './supplier.js';
import { normalizeLine, syncLines, cachedLines, cachedLine, absorbLine, patchCachedLine, fetchLineWithPassword } from './lines.js';
import { durationBody, extendVerified, isUnsure, nextTry, addJob, runJob } from './extend.js';
import { asaasConfig } from './asaas.js';
import { sendActionEmail, emailLinks } from './email.js';
import { combinedByKey } from './catalog.js';
import { seal, open } from './crypto-box.js';
import { mpConfig, createPixPayment } from './mercadopago.js';
import { pauseCardForPixCycle } from './subscriptions-pix.js';
import { createPixForOrder, pixReady } from './pix.js';
import { checkCoupon, isRestricted, emailKey, phoneKey, cpfKey, markCouponUsed, alreadyCustomer } from './coupons.js';
import { recordReferralCommission, refOwner } from './referrals.js';
import { cleanSrc } from './conversions.js';
import { log, nowIso, fail, parsePhone } from './util.js';
import { randomBytes } from 'node:crypto';

// Guarda nome/e-mail/WhatsApp do checkout pelo USUÁRIO criado. É a garantia de que o
// portal mostra esses dados mesmo se o id devolvido pelo fornecedor na criação não
// bater com o id da lista (ou vier vazio).
export function rememberCheckoutProfile(username, order) {
  const u = String(username || '').trim();
  if (!u || u.startsWith('(')) return;
  try {
    run(`INSERT INTO checkout_profiles(username, name, email, phone, created_at) VALUES(?,?,?,?,?)
         ON CONFLICT(username) DO UPDATE SET name=COALESCE(excluded.name, name), email=COALESCE(excluded.email, email), phone=COALESCE(excluded.phone, phone)`,
      u, order.payer_name || null, order.payer_email || null, order.payer_whatsapp || null, nowIso());
  } catch (e) { log('Falha ao guardar perfil do checkout:', e.message); }
}

const newRef = () => 'WT' + Date.now().toString(36).toUpperCase() + randomBytes(3).toString('hex').toUpperCase();

// Preço final de um plano com cupom e/ou indicação aplicados (validação central).
export function priceFor(plan, { coupon, ref, ...who } = {}) {
  let price = plan.price_cents; let bonusDays = 0;
  let couponCode = null; let refCode = null; let closed = false; // closed: preço final fechado, a indicação não desconta de novo
  if (coupon) {
    const r = checkCoupon(coupon, { plan, ...who });
    if (r.ok) { bonusDays = r.bonusDays; price = Math.max(0, price - r.discount); couponCode = r.coupon.code; closed = r.coupon.type === 'price'; }
    // Cupom com regra (plano, prazo, 1ª compra): avisa em vez de cobrar o preço cheio calado.
    else if (r.used || isRestricted(r.coupon)) fail(400, r.message);
  }
  if (ref && plan.days >= 30) {
    const own = refOwner(ref); // código de cliente OU de colaborador
    if (own) {
      // Só na primeira assinatura da pessoa. Avisa em vez de cobrar o preço cheio calado.
      if (alreadyCustomer(who)) fail(400, 'O código de indicação vale só na primeira assinatura, e você já é cliente.');
      const pct = closed ? 0 : Math.max(0, Math.min(100, Number(appSettings().referral_discount_percent) || 0));
      price = Math.max(0, price - Math.round((price * pct) / 100)); refCode = own.code;
    }
  }
  // Todo desconto vale só para este pagamento: no cartão, as renovações voltam ao preço do plano.
  return { amountCents: price, couponCode, refCode, bonusDays, nextCents: price < plan.price_cents ? plan.price_cents : null };
}

// Cria o pedido (fica "pending" até o pagamento confirmar).
export function createOrder({ type = 'new', lineId = null, plan, payer = {}, coupon, ref, offer }) {
  // Quem ainda está no TESTE não renova: assina, mantendo o mesmo usuário e senha.
  if (type === 'renew' && lineId && cachedLine(lineId)?.isTrial) type = 'new';
  const { amountCents, couponCode, refCode, bonusDays, nextCents } = priceFor(plan, { coupon, ref, lineId, offer, email: payer.email, phone: payer.whatsapp, cpf: payer.cpf, device: payer.deviceId });
  const refToken = newRef();
  const r = run(
    `INSERT INTO checkout_orders(ref, type, line_id, plan_id, plan_name, amount_cents, days, screens,
      payer_name, payer_email, payer_whatsapp, coupon_code, ref_code, status, mode, device, bonus_days, offer_token, device_id, cpf_key, email_src, next_cents, created_at, updated_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    refToken, type, lineId, plan.id, plan.name, amountCents, plan.days, plan.screens || 1,
    (payer.name || '').slice(0, 120) || null, (payer.email || '').slice(0, 160) || null, (payer.whatsapp || '').slice(0, 40) || null,
    couponCode, refCode, mpConfig().mode || 'test', payer.device || '', bonusDays, offer?.token || null, payer.deviceId || '', cpfKey(payer.cpf), cleanSrc(payer.emailSrc), nextCents, nowIso(), nowIso());
  // Veio do QR code da TV: guarda de qual (a TV recebe o acesso sozinha e o funil mostra a origem).
  if (payer.tv) run('UPDATE checkout_orders SET tv_code=?, tv_visitor=?, tv_platform=? WHERE id=?', payer.tv.code || null, payer.tv.visitor, payer.tv.platform, Number(r.lastInsertRowid));
  if (payer.app && !payer.tv) run('UPDATE checkout_orders SET from_app=1 WHERE id=?', Number(r.lastInsertRowid)); // veio do app do celular (app-sales.js)
  return one('SELECT * FROM checkout_orders WHERE id=?', Number(r.lastInsertRowid));
}

// Pix de RENOVAÇÃO do cliente (copia-e-cola dos e-mails): no valor do plano que ele
// já usa e válido até o dia do vencimento. Reaproveita o mesmo Pix dentro do ciclo,
// para não gerar vários códigos. Quando pago, o webhook renova a conta sozinho.
export async function ensureRenewalPix(line) {
  try {
    if (!pixReady() && !mpConfig().configured) return null;
    const plan = one('SELECT * FROM sale_plans WHERE id=(SELECT plan_id FROM profiles WHERE line_id=?)', line.id);
    if (!plan || !plan.price_cents) return null;
    // Dia do vencimento no horário do Brasil. Se o plano JÁ venceu, o Pix antigo expirou:
    // gera um novo, válido por 3 dias (e reaproveita enquanto ainda valer).
    const ymdBr = (t) => new Date(t).toLocaleDateString('sv-SE', { timeZone: 'America/Fortaleza' });
    const exp = Date.parse(line.expDate);
    if (!Number.isFinite(exp)) return null;
    const today = ymdBr(Date.now());
    const expired = ymdBr(exp) < today;
    const cycle = expired ? ymdBr(Date.now() + 3 * 86_400_000) : ymdBr(exp);
    const site = emailLinks().portal; // não depende dos links do app
    let baseUrl = '';
    try { baseUrl = new URL(site).origin; } catch { return null; } // sem URL pública não dá p/ confirmar o pagamento
    const renovarUrl = (ref) => `${baseUrl}/renovar/?ref=${encodeURIComponent(ref)}`;
    const existing = one("SELECT * FROM checkout_orders WHERE line_id=? AND type='renew' AND renew_cycle BETWEEN ? AND ? AND status='pending' AND pix_code IS NOT NULL AND pix_code != '' ORDER BY id DESC LIMIT 1", line.id, expired ? today : cycle, cycle);
    if (existing && existing.pix_code) return { copiaCola: existing.pix_code, renovarUrl: renovarUrl(existing.ref), amountCents: existing.amount_cents, planName: existing.plan_name };
    const prof = one('SELECT email, cpf FROM profiles WHERE line_id=?', line.id) || {};
    const email = prof.email || '';
    const order = createOrder({ type: 'renew', lineId: line.id, plan, payer: { email } });
    run('UPDATE checkout_orders SET renew_cycle=? WHERE id=?', cycle, order.id);
    const expiresAt = `${cycle}T23:59:59.000-03:00`; // válido até o fim do dia (Brasília)
    // Segue o seletor do painel. O Asaas exige CPF: se o cliente ainda não tem CPF
    // salvo, cai no Mercado Pago para o cliente não ficar sem o Pix do e-mail.
    let pix;
    try {
      const r = await createPixForOrder({ ...order, plan_name: `Renovação ${plan.name}` }, { email, cpf: prof.cpf, name: '' }, baseUrl, { dueYmd: cycle });
      pix = { gateway: r.gateway, paymentId: r.paymentId, status: r.status, copiaCola: r.copiaCola, qrBase64: r.qrBase64 };
    } catch (e) {
      if (!e.needCpf || !mpConfig().configured) throw e;
      const mp = await createPixPayment({ amountCents: order.amount_cents, planName: `Renovação ${plan.name}`, ref: order.ref, dateOfExpiration: expiresAt }, { email, name: '' }, baseUrl);
      pix = { gateway: 'mercadopago', paymentId: mp.paymentId, status: mp.status, copiaCola: mp.qrCode, qrBase64: mp.qrBase64 };
    }
    run('UPDATE checkout_orders SET gateway=?, mp_payment_id=?, mp_status=?, pix_code=?, pix_qr=?, updated_at=? WHERE id=?', pix.gateway, String(pix.paymentId), pix.status, pix.copiaCola || '', pix.qrBase64 || '', nowIso(), order.id);
    return pix.copiaCola ? { copiaCola: pix.copiaCola, renovarUrl: renovarUrl(order.ref), amountCents: order.amount_cents, planName: plan.name } : null;
  } catch (e) { log('ensureRenewalPix falhou:', e.message); return null; }
}

export const orderByRef = (ref) => one('SELECT * FROM checkout_orders WHERE ref=?', String(ref));

function setOrder(id, fields) {
  const keys = Object.keys(fields);
  run(`UPDATE checkout_orders SET ${keys.map((k) => `${k}=?`).join(', ')}, updated_at=? WHERE id=?`, ...keys.map((k) => fields[k]), nowIso(), id);
}

// Bônus de meses vai junto na renovação (3 + 1 = 4 meses); o de 15 dias é uma segunda tarefa.
async function extendWithBonus(order, days, bonus) {
  const whole = bonus % 30 === 0;
  const newExp = await extendVerified(order.line_id, days + (whole ? bonus : 0), { expBefore: order.exp_before, retry: order.attempts > 0, force: Boolean(order.forced) });
  if (whole) return newExp;
  addJob({ key: `bonus:${order.ref}`, lineId: order.line_id, days: bonus, source: 'bonus', expBefore: newExp });
  const j = await runJob(`bonus:${order.ref}`);
  return j?.status === 'done' ? cachedLine(order.line_id)?.expDate || newExp : newExp;
}

// Transforma o TESTE em assinatura (PATCH /lines/v2/active), com o mesmo usuário e senha.
// Devolve null quando não dá (teste apagado ou recusado): aí o pagamento vira conta nova.
async function activateTrialLine(order, plan, body) {
  const id = Number(order.line_id);
  if (order.attempts > 0 || !cachedLine(id)) await syncLines({ force: true });
  let l = cachedLine(id);
  if (!l || l.trash) return null;
  const days = plan.days;
  if (l.isTrial) {
    try { await api('PATCH', `/lines/v2/active/${id}`, { body: Object.fromEntries(Object.entries(body).filter(([k]) => k !== 'isTrial')) }); } catch (e) {
      log('Ativação do teste não confirmada:', order.ref, 'linha=', id, e.message);
      if (!isUnsure(e)) return null;
      await new Promise((ok) => setTimeout(ok, 1500));
      try { await syncLines({ force: true }); } catch { throw e; }
      if (cachedLine(id)?.isTrial) { if (order.attempts > 0) return null; throw e; }
    }
    patchCachedLine(id, { isTrial: false, status: 1, expDate: new Date(Date.now() + days * 86_400_000).toISOString() });
  } else {
    // Já é assinante (pagou duas vezes, ou esta é uma nova tentativa): só soma os dias que faltam.
    await extendVerified(id, days, { expBefore: order.exp_before, retry: order.attempts > 0, force: Boolean(order.forced) });
  }
  l = cachedLine(id);
  const full = await fetchLineWithPassword(l.username).catch(() => null);
  log('Teste virou assinatura', order.ref, 'linha=', id);
  return full && Number(full.id) === id ? full : { ...l, password: '' };
}

// Cria a conta paga. Se o fornecedor não respondeu (ou se é nova tentativa), procura antes a
// conta que pode ter sido criada, pelo WhatsApp: assim não cria duas nem gasta crédito à toa.
async function createPaidLine(order, path, body) {
  const find = async () => {
    const k = phoneKey(order.payer_whatsapp);
    if (!k) return null;
    await syncLines({ force: true });
    const l = cachedLines().filter((x) => x.id > (order.lines_mark ?? Infinity) && !x.isTrial && phoneKey(x.whatsapp) === k && !one('SELECT 1 AS x FROM checkout_profiles WHERE username=?', String(x.username))).sort((a, b) => a.id - b.id)[0];
    return l ? (await fetchLineWithPassword(l.username)) || l : null;
  };
  if (order.attempts > 0) { const l = await find(); if (l) return l; }
  try {
    const r = await api('POST', path, { body });
    const line = normalizeLine(r.data?.line || r.data?.data || r.data || {});
    try { absorbLine(r.data); } catch { /* cache best-effort */ }
    return line;
  } catch (e) {
    if (!isUnsure(e)) throw e;
    await new Promise((ok) => setTimeout(ok, 1500));
    let checked = false;
    try { const l = await find(); if (l) return l; checked = Boolean(phoneKey(order.payer_whatsapp)); } catch { /* sem como conferir */ }
    if (!checked) e.mayExist = true;
    throw e;
  }
}
// Pago, mas o fornecedor falhou: guarda o motivo e marca a próxima tentativa automática.
function failOrder(order, what, e) {
  const n = (order.attempts || 0) + 1; const at = e.mayExist ? null : nextTry(n);
  const tail = e.mayExist ? 'O fornecedor não respondeu: confira na lista de clientes se a conta foi criada ANTES de reprocessar.'
    : at ? 'O sistema tenta de novo sozinho. Se resolver à mão, toque em "Já resolvi".' : 'As tentativas automáticas acabaram: toque em Reprocessar ou resolva à mão.';
  setOrder(order.id, { status: 'error', attempts: n, retry_at: at, result: seal(JSON.stringify({ note: `Pagamento aprovado, mas ${what}: ${e.message}. ${tail}` })) });
  if (n === 1) audit({ actorType: 'system', actorName: 'Sistema', action: 'order.paid_failed', line: { id: order.line_id || null }, ok: false, detail: `${order.ref}: ${e.message}` });
  log('Checkout: pago e não liberado', order.ref, 'tentativa=', n, e.message);
}

// Registra a indicação quando o indicado compra. A RECOMPENSA agora é em DINHEIRO
// (programa "Indique e Ganhe"): nasce uma comissão PENDENTE, validada depois pelo
// admin. Mantemos também a linha em `referrals` para o histórico/ranking existente,
// mas sem estender dias automaticamente (o cliente escolhe Pix ou troca por dias).
async function applyReferral(order, newLabel) {
  if (!order.ref_code) return;
  const own = refOwner(order.ref_code);
  if (!own) return;
  const fresh = orderByRef(order.ref) || order; // pega o status final já gravado (fulfilled)
  if (own.line) try {
    run(`INSERT INTO referrals(referrer_line_id, code, referred_label, status, reward_days, created_at, confirmed_at, bonus_applied)
         VALUES(?,?,?, 'confirmed', 0, ?, ?, 1)`,
      own.line, order.ref_code, newLabel || 'Indicação', nowIso(), nowIso());
  } catch (e) { log('referrals (histórico) não gravado:', e.message); }
  // Comissão em dinheiro — só em compra REAL e paga (a própria função barra teste/grátis/autoindicação).
  try { recordReferralCommission(fresh, newLabel, fresh.line_id); } catch (e) { log('comissão não registrada:', e.message); }
}

// Libera o acesso para um pagamento aprovado. Idempotente: se já liberou, não repete.
// `payment` é o objeto do pagamento vindo da API do Mercado Pago (fonte da verdade).
// { force } = o dono tocou em "Reprocessar". Sem isso, um pedido com erro só é repetido no
// horário marcado (a tela do cliente consulta a cada 2 s e não pode disparar tentativas).
export const FINAL = ['fulfilled', 'test_fulfilled', 'manual', 'resolved'];
export async function fulfillOrder(order, payment, { force = false } = {}) {
  if (FINAL.includes(order.status) && !(force && order.status === 'manual')) return order; // já tratado
  // Trava de concorrência: a tela de pagamento consulta a cada 3s, então várias
  // verificações podem chegar ao mesmo tempo. Marca 'processing' de forma ATÔMICA
  // (node:sqlite é síncrono) para que só UMA criação de conta aconteça por pedido.
  const stale = new Date(Date.now() - 90_000).toISOString(); // retoma um 'processing' preso há mais de 90s
  const claim = run(`UPDATE checkout_orders SET status='processing', mp_payment_id=?, mp_status=?, paid_at=COALESCE(paid_at, ?), updated_at=? WHERE id=?
    AND (status='pending' OR (status='error' AND (?=1 OR (retry_at IS NOT NULL AND retry_at<=?))) OR (status='manual' AND ?=1) OR (status='processing' AND updated_at < ?))`,
  String(payment.id), payment.status, nowIso(), nowIso(), order.id, force ? 1 : 0, nowIso(), force ? 1 : 0, stale);
  if (!claim.changes) return orderByRef(order.ref); // outra verificação já está cuidando agora
  if (order.status === 'processing' && !order.attempts) run('UPDATE checkout_orders SET attempts=1 WHERE id=?', order.id); // parou no meio: confere antes de repetir
  order = orderByRef(order.ref);
  if (!order.attempts) { // retrato de antes, para conferir se uma tentativa sem resposta funcionou
    setOrder(order.id, { exp_before: order.line_id ? cachedLine(order.line_id)?.expDate || null : null, lines_mark: one('SELECT MAX(id) AS m FROM lines_cache')?.m || 0 });
    order = orderByRef(order.ref);
  }
  order.forced = force;
  const paidCents = Math.round((Number(payment.transaction_amount) || 0) * 100);
  log('Checkout fulfill INÍCIO', order.ref, 'tipo=', order.type, 'modo=', order.mode, 'pago=', paidCents, 'pedido=', order.amount_cents, 'mp_status=', payment.status);
  // Só rejeita se pagou MENOS que o devido. Pagar igual ou a MAIS é aceito
  // (o PIX tem mínimo de R$0,50, que pode ultrapassar o valor de um teste barato).
  if (paidCents + 1 < order.amount_cents) {
    setOrder(order.id, { status: 'mismatch', mp_payment_id: String(payment.id), mp_status: payment.status });
    log('Checkout: valor pago MENOR que o pedido', order.ref, paidCents, order.amount_cents);
    return orderByRef(order.ref);
  }
  const plan = one('SELECT * FROM sale_plans WHERE id=?', order.plan_id);
  // O modo é o do banco que RECEBEU: Pix do Asaas em produção não pode virar conta simulada.
  const testMode = order.gateway === 'asaas' ? asaasConfig().mode !== 'prod' : (order.mode || mpConfig().mode) === 'test';
  try { markCouponUsed(order); } catch (e) { log('Uso do cupom não registrado:', order.ref, e.message); }

  // Renovação de cliente existente.
  if (order.type === 'renew' && order.line_id && !(!order.attempts && cachedLine(order.line_id)?.isTrial)) {
    const days = plan?.days || order.days || 30;
    let newExp = null;
    if (!testMode) {
      try { newExp = await extendWithBonus(order, days, order.bonus_days || 0); }
      catch (e) { failOrder(order, 'a renovação falhou', e); return orderByRef(order.ref); }
    }
    recordPayment(order, order.line_id, payment, testMode);
    // Acesso sem dados: guarda o que a pessoa digitou ao pagar. O que já estava na ficha não muda.
    if (!testMode) try {
      const user = cachedLine(order.line_id)?.username; const nm = order.payer_name && order.payer_name !== user ? order.payer_name : null;
      run(`INSERT INTO profiles(line_id, name, email, phone, updated_at) VALUES(?,?,?,?,?) ON CONFLICT(line_id) DO UPDATE SET name=COALESCE(NULLIF(name,''), excluded.name),
        email=COALESCE(NULLIF(email,''), excluded.email), phone=COALESCE(NULLIF(phone,''), excluded.phone), updated_at=excluded.updated_at`, order.line_id, nm, order.payer_email || null, order.payer_whatsapp || null, nowIso());
    } catch (e) { log('Dados do acesso não guardados:', order.ref, e.message); }
    // Mantém o plano atual do cliente salvo (para o Pix de renovação e a confirmação).
    if (plan) { try { run('UPDATE profiles SET plan_id=?, updated_at=? WHERE line_id=?', plan.id, nowIso(), order.line_id); } catch { /* best-effort */ } }
    setOrder(order.id, { status: testMode ? 'test_fulfilled' : 'fulfilled', mp_payment_id: String(payment.id), mp_status: payment.status });
    const rline = cachedLines().find((x) => x.id === Number(order.line_id));
    // e-mail de renovação confirmada — mostra o plano e o NOVO vencimento.
    if (rline) sendActionEmail('renewed', rline, { email: order.payer_email, planDays: days, planName: plan?.name || order.plan_name, expDate: newExp, bonusDays: order.bonus_days || 0 }).catch(() => {});
    if (order.ref_code) await applyReferral(order, rline?.username).catch(() => {}); // quem testou e assinou já logado
    // Coordenação: se o cliente tem cartão ativo no MP e pagou este ciclo por Pix,
    // pausa o cartão para o MP não cobrar de novo (retoma antes do próximo vencimento).
    // Vale também para cartão avulso: senão a assinatura antiga cobraria o mesmo período.
    const byCard = one('SELECT 1 AS x FROM subscriptions WHERE preapproval_id=?', String(payment.id)); // é a própria assinatura nova
    if (!testMode && !byCard) { try { pauseCardForPixCycle(order.line_id, newExp, order.plan_id); } catch { /* best-effort */ } }
    return orderByRef(order.ref);
  }

  // Cliente novo: cria a conta (só em produção; em teste é simulado).
  const combo = plan && plan.package_key ? combinedByKey(plan.package_key) : null;
  if (testMode) {
    const fake = { username: `teste_${order.ref.toLowerCase()}`, password: '(simulado — modo teste)' };
    setOrder(order.id, { status: 'test_fulfilled', mp_payment_id: String(payment.id), mp_status: payment.status, result: seal(JSON.stringify(fake)) });
    await applyReferral(order, fake.username).catch(() => {});
    return orderByRef(order.ref);
  }
  // Plano de TESTE (trial): o fornecedor cria pelo endpoint /lines/test (testDuration),
  // não pelo /lines/v2. Precisa só do PACOTE DE CANAIS (não do "plano do fornecedor").
  if (plan && plan.is_test) {
    if (!combo) {
      setOrder(order.id, { status: 'manual', mp_payment_id: String(payment.id), mp_status: payment.status,
        result: seal(JSON.stringify({ note: 'Pagamento aprovado. Configure o PACOTE DE CANAIS no plano de teste para liberar automático; por enquanto, crie o teste manualmente.' })) });
      return orderByRef(order.ref);
    }
    try {
      // O teste do fornecedor é em HORAS, com limite de 4h. Enviar o nº de "dias"
      // do plano ficava acima do limite e o fornecedor liberava só 1h. Fixamos em 4h.
      const body = { testDuration: 4, package_iptv: combo.iptv, package_p2p: combo.p2p };
      const line = await createPaidLine(order, '/lines/test', body);
      const cred = { username: line.username || '(ver no painel)', password: line.password || '(ver no painel)' };
    rememberCheckoutProfile(line.username, order);
      syncLines({ force: true }).catch(() => {}); // em 2º plano: nao bloqueia a liberacao
      if (line.id) {
        run(`INSERT INTO profiles(line_id, name, email, phone, updated_at) VALUES(?,?,?,?,?)
             ON CONFLICT(line_id) DO UPDATE SET name=excluded.name, email=excluded.email, phone=excluded.phone, updated_at=excluded.updated_at`,
          line.id, order.payer_name || null, order.payer_email || null, order.payer_whatsapp || null, nowIso());
        recordPayment(order, line.id, payment, false);
      }
      setOrder(order.id, { status: 'fulfilled', line_id: line.id || null, mp_payment_id: String(payment.id), mp_status: payment.status, result: seal(JSON.stringify(cred)) });
      log('Checkout fulfill OK (teste)', order.ref, 'linha=', line.id, 'user=', line.username);
      if (line.id) sendActionEmail('welcome', line, { email: order.payer_email, password: cred.password, isTrial: true, planName: plan?.name, welcomeMsg: plan?.welcome_msg, welcomeSubject: plan?.welcome_subject }).catch(() => {}); // boas-vindas (2º plano)
      await applyReferral(order, cred.username).catch(() => {});
      return orderByRef(order.ref);
    } catch (e) {
      failOrder(order, 'a criação do teste falhou', e);
      return orderByRef(order.ref);
    }
  }
  if (!plan || !plan.supplier_plan_id || !combo) {
    // Sem mapeamento para o fornecedor: não dá para criar sozinho. Marca para você liberar.
    setOrder(order.id, { status: 'manual', mp_payment_id: String(payment.id), mp_status: payment.status,
      result: seal(JSON.stringify({ note: 'Pagamento aprovado. Configure o plano de venda com o plano/pacote do fornecedor para liberar automático; por enquanto, crie a conta manualmente.' })) });
    return orderByRef(order.ref);
  }
  try {
    const body = {
      isTrial: 0, planId: Number(plan.supplier_plan_id), package_iptv: combo.iptv, package_p2p: combo.p2p,
      access_iptv: Math.max(1, Number(plan.screens) || 1), access_nexus: 0, country: 'Brasil', ...durationBody(plan.days),
      // Já pagou: número ruim nunca pode impedir a criação da conta (vai sem ele).
      ...(parsePhone(order.payer_whatsapp).phone ? { whatsapp: parsePhone(order.payer_whatsapp).phone } : {}),
    };
    const line = (order.line_id && await activateTrialLine(order, plan, body)) || await createPaidLine(order, '/lines/v2', body);
    const cred = { username: line.username || '(ver no painel)', password: line.password || '(ver no painel)' };
    rememberCheckoutProfile(line.username, order);
    syncLines({ force: true }).catch(() => {}); // em 2º plano: nao bloqueia a liberacao
    if (line.id) {
      run(`INSERT INTO profiles(line_id, name, email, phone, plan_id, updated_at) VALUES(?,?,?,?,?,?)
           ON CONFLICT(line_id) DO UPDATE SET name=excluded.name, email=excluded.email, phone=excluded.phone, plan_id=excluded.plan_id, updated_at=excluded.updated_at`,
        line.id, order.payer_name || null, order.payer_email || null, order.payer_whatsapp || null, plan.id, nowIso());
      recordPayment(order, line.id, payment, false);
    }
    setOrder(order.id, { status: 'fulfilled', line_id: line.id || null, mp_payment_id: String(payment.id), mp_status: payment.status, result: seal(JSON.stringify(cred)) });
    if (line.id) run('UPDATE subscriptions SET line_id=?, next_charge_at=?, updated_at=? WHERE preapproval_id=? AND line_id=0', line.id, line.expDate || null, nowIso(), String(payment.id));
    log('Checkout fulfill OK (pago)', order.ref, 'linha=', line.id, 'user=', line.username);
    if (line.id) sendActionEmail('welcome', line, { email: order.payer_email, password: cred.password, planDays: plan.days, planName: plan.name, welcomeMsg: plan.welcome_msg, welcomeSubject: plan.welcome_subject }).catch(() => {}); // boas-vindas (2º plano)
    await applyReferral(order, cred.username).catch(() => {});
    return orderByRef(order.ref);
  } catch (e) {
    failOrder(order, 'a criação da conta falhou', e);
    return orderByRef(order.ref);
  }
}

function recordPayment(order, lineId, payment, testMode) {
  // Registrar o pagamento é SECUNDÁRIO: a conta já foi criada. Se isto falhar, não
  // pode derrubar a liberação — por isso engole o erro (só registra no log).
  try {
    const method = mpMethod(payment);
    const line = cachedLines().find((l) => l.id === Number(lineId));
    run(`INSERT INTO payments(line_id, username, amount_cents, method, paid_at, period_days, reference, notes, status, created_by, created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      lineId, line?.username || order.payer_name || '', order.amount_cents, method, nowIso(), order.days || null,
      `MP ${payment.id}`, testMode ? 'Pagamento de teste (Mercado Pago)' : 'Mercado Pago', 'valid', 'checkout', nowIso());
  } catch (e) { log('Checkout: não registrou o pagamento (conta já criada):', order.ref, e.message); }
}

function mpMethod(payment) {
  const t = payment.payment_type_id || payment.payment_method_id || '';
  if (/pix/i.test(t)) return 'pix';
  if (/card|credit|debit/i.test(t)) return 'cartao';
  if (/ticket|boleto|bolbradesco/i.test(t)) return 'boleto';
  return 'outro';
}

// Dados que o cliente vê na tela de retorno. Mostra o login recém-criado (é a conta
// do próprio cliente, logo após a compra). O "ref" é um token difícil de adivinhar.
// Configuração do teste grátis (editável no painel): máximo por IP e período (dias).
export function freeTrialConfig() {
  const s = appSettings();
  return {
    maxPerIp: Math.max(1, Number(s.free_trial_max_per_ip) || 1),
    windowDays: Math.max(0, Number(s.free_trial_window_days ?? 30)), // 0 = permanente (nunca reseta)
  };
}
const sinceIso = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
// Teste GRÁTIS: este visitante já atingiu o limite no período configurado?
// Confere o IP (rede /64 no IPv6), o e-mail e o WhatsApp — qualquer um repetido bloqueia.
// Devolve o motivo ('ip' | 'email' | 'phone') ou null se pode liberar.
export function freeTrialBlockReason({ ipKey, email, whatsapp, deviceId }) {
  const { maxPerIp, windowDays } = freeTrialConfig();
  const win = windowDays > 0 ? ' AND created_at >= ?' : '';
  const extra = windowDays > 0 ? [sinceIso(windowDays)] : [];
  const count = (col, v) => (v ? (one(`SELECT COUNT(*) c FROM free_trials WHERE ${col}=?${win}`, v, ...extra) || {}).c || 0 : 0);
  if (count('device_id', deviceId) >= 1) return 'device';
  if (ipKey && count('ip', ipKey) >= maxPerIp) return 'ip';
  if (count('email_key', emailKey(email)) >= 1) return 'email';
  if (count('phone_key', phoneKey(whatsapp)) >= 1) return 'phone';
  return null;
}
export const freeTrialBlocked = (ipKey) => freeTrialBlockReason({ ipKey }) !== null;

// Reserva a vaga ANTES de chamar o fornecedor (numa transação): assim dois cliques
// ou várias abas ao mesmo tempo não criam vários testes. Devolve o id da reserva ou
// o motivo do bloqueio.
export function reserveFreeTrial({ ipKey, email, whatsapp, deviceId, ref }) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const reason = freeTrialBlockReason({ ipKey, email, whatsapp, deviceId });
    if (reason) { db.exec('ROLLBACK'); return { reason }; }
    const r = run('INSERT INTO free_trials(ip, email, whatsapp, username, order_ref, created_at, email_key, phone_key, device_id, ref_code) VALUES(?,?,?,?,?,?,?,?,?,?)',
      String(ipKey || ''), String(email || ''), String(whatsapp || ''), '', '', nowIso(), emailKey(email) || null, phoneKey(whatsapp) || null, deviceId || null, refOwner(ref)?.code || null);
    db.exec('COMMIT');
    return { id: Number(r.lastInsertRowid) };
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* já desfeito */ } throw e; }
}
/** Quem indicou o teste desta pessoa (até 30 dias). '' se não houve indicação ou se ela já é cliente. */
export function trialRef({ username, deviceId, email, phone } = {}) {
  const find = (col, v) => (v ? one(`SELECT ref_code, email, whatsapp FROM free_trials WHERE ${col}=? AND ref_code IS NOT NULL AND username!='' AND created_at>? ORDER BY id DESC LIMIT 1`, v, sinceIso(30)) : null);
  const t = find('username', username) || find('device_id', deviceId) || find('email_key', emailKey(email)) || find('phone_key', phoneKey(phone));
  if (!t || !refOwner(t.ref_code) || alreadyCustomer({ email: t.email, phone: t.whatsapp })) return '';
  return t.ref_code;
}
export const releaseFreeTrial = (id) => run('DELETE FROM free_trials WHERE id=?', Number(id));

// Libera um teste GRÁTIS (sem pagamento). Cria a conta de teste no fornecedor,
// registra o IP (1 por IP) e envia o e-mail de boas-vindas. Idempotente por pedido.
export async function fulfillFreeTrial(order, ip, reservationId = null) {
  if (['fulfilled', 'test_fulfilled', 'manual'].includes(order.status)) return order;
  const stale = new Date(Date.now() - 90_000).toISOString();
  const claim = run("UPDATE checkout_orders SET status='processing', updated_at=? WHERE id=? AND (status IN ('pending','error') OR (status='processing' AND updated_at < ?))", nowIso(), order.id, stale);
  if (!claim.changes) return orderByRef(order.ref);
  order = orderByRef(order.ref);
  const plan = one('SELECT * FROM sale_plans WHERE id=?', order.plan_id);
  if (!plan || !plan.is_test) { setOrder(order.id, { status: 'error', result: 'Plano de teste inválido.' }); return orderByRef(order.ref); }
  const combo = plan.package_key ? combinedByKey(plan.package_key) : null;
  if (!combo) {
    setOrder(order.id, { status: 'manual', result: seal(JSON.stringify({ note: 'Configure o PACOTE DE CANAIS no plano de teste para liberar o teste grátis automático.' })) });
    return orderByRef(order.ref);
  }
  try {
    const body = { testDuration: 4, package_iptv: combo.iptv, package_p2p: combo.p2p };
    const r = await api('POST', '/lines/test', { body });
    const line = normalizeLine(r.data?.line || r.data?.data || r.data || {});
    try { absorbLine(r.data); } catch { /* cache best-effort */ }
    const cred = { username: line.username || '(ver no painel)', password: line.password || '(ver no painel)' };
    rememberCheckoutProfile(line.username, order);
    try {
      if (reservationId) run('UPDATE free_trials SET username=?, order_ref=? WHERE id=?', cred.username, order.ref, Number(reservationId));
      else run('INSERT INTO free_trials(ip, email, whatsapp, username, order_ref, created_at, email_key, phone_key) VALUES(?,?,?,?,?,?,?,?)', String(ip || ''), order.payer_email || '', order.payer_whatsapp || '', cred.username, order.ref, nowIso(), emailKey(order.payer_email) || null, phoneKey(order.payer_whatsapp) || null);
    } catch (e) { log('Falha ao registrar teste grátis:', e.message); }
    // Salva o perfil (nome/e-mail/telefone) também para o TESTE grátis: assim os dados
    // aparecem no portal do cliente e os e-mails automáticos (fim do teste, renovação) disparam.
    if (line.id) {
      try {
        run(`INSERT INTO profiles(line_id, name, email, phone, updated_at) VALUES(?,?,?,?,?)
             ON CONFLICT(line_id) DO UPDATE SET name=excluded.name, email=excluded.email, phone=excluded.phone, updated_at=excluded.updated_at`,
          line.id, order.payer_name || null, order.payer_email || null, order.payer_whatsapp || null, nowIso());
      } catch { /* perfil é best-effort, não bloqueia a liberação */ }
    }
    setOrder(order.id, { status: 'test_fulfilled', result: seal(JSON.stringify(cred)) });
    // Envia o e-mail do teste COM a senha (antes a senha não ia e o e-mail chegava sem ela).
    if (line.id) sendActionEmail('welcome', line, { email: order.payer_email, password: line.password || '', isTrial: true, planName: plan.name, welcomeMsg: plan.welcome_msg, welcomeSubject: plan.welcome_subject }).catch(() => {});
    await applyReferral(order, cred.username).catch(() => {});
    log('Teste grátis liberado', order.ref, 'ip=', ip);
    return orderByRef(order.ref);
  } catch (e) {
    setOrder(order.id, { status: 'error', result: `Falha ao criar o teste grátis: ${e.message}` });
    return orderByRef(order.ref);
  }
}

// Dados do teste já criado NESTE APARELHO. Nunca pela conexão: no mesmo Wi-Fi (ou na mesma
// operadora) pode ser outra pessoa, e ela veria o usuário e a senha de quem testou antes.
export function existingTrialCredentials(device) {
  if (!device) return null;
  const ft = one("SELECT order_ref, username FROM free_trials WHERE device_id=? AND username != '' ORDER BY id DESC LIMIT 1", String(device));
  if (!ft) return null;
  if (ft.order_ref) {
    const o = one('SELECT result FROM checkout_orders WHERE ref=?', ft.order_ref);
    if (o && o.result) {
      try { const r = JSON.parse(open(o.result) || '{}'); if (r.username) return { username: r.username, password: r.password || '' }; } catch { /* ignora */ }
    }
  }
  if (ft.username) return { username: ft.username, password: '' };
  return null;
}

export function orderPublic(order) {
  const paid = ['fulfilled', 'test_fulfilled'].includes(order.status);
  // Pagou, mas não gerou o acesso (ex.: fornecedor sem créditos, ou pacote não configurado).
  const needsSupport = ['error', 'manual', 'resolved'].includes(order.status);
  let credentials = null;
  if (order.result) {
    try { const r = JSON.parse(open(order.result) || '{}'); if (r.username) credentials = { username: r.username, password: r.password }; }
    catch { /* ignora: o motivo técnico real fica só no painel (aba Pedidos) */ }
  }
  // O cliente NÃO vê o erro técnico do fornecedor — só uma mensagem amigável.
  // O motivo real continua salvo no pedido (visível no painel do admin).
  const note = needsSupport
    ? 'Seu pagamento foi confirmado, mas não conseguimos gerar seu usuário e senha automaticamente. Fica tranquilo: nosso suporte libera o seu acesso rapidinho! 💚'
    : (order.status === 'mismatch' ? 'O valor pago foi menor que o do pedido. Fale com o suporte para a gente resolver.' : null);
  return {
    ref: order.ref, status: order.status, mpStatus: order.mp_status || null, planName: order.plan_name, amountCents: order.amount_cents,
    paid, needsSupport, tv: Boolean(order.tv_code), type: order.type, test: (order.mode === 'test'), credentials, note,
  };
}
