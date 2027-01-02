// FUNIL DE VENDAS e RECUPERAÇÃO de quem parou no pagamento.
//   funnel_people = cada visitante (marca anônima do navegador) e até onde ele foi.
//   Nome, e-mail e WhatsApp só entram quando a própria pessoa digita no checkout.
import { randomBytes } from 'node:crypto';
import { db, one, all, run } from './db.js';
import { emailKey, phoneKey, deviceId, deviceOf } from './coupons.js';
import { cachedLines, cachedLine } from './lines.js';
import { daysLeft, nowIso, DAY } from './util.js';

db.exec(`CREATE TABLE IF NOT EXISTS funnel_people (
  visitor TEXT PRIMARY KEY, first_at TEXT NOT NULL, last_at TEXT NOT NULL, source TEXT NOT NULL DEFAULT 'Direto', device TEXT NOT NULL DEFAULT '',
  device_id TEXT, name TEXT, email TEXT, email_key TEXT, phone TEXT, phone_key TEXT, plan_id INTEGER, plan_name TEXT, ref_code TEXT, data_at TEXT);
CREATE TABLE IF NOT EXISTS funnel_steps (visitor TEXT NOT NULL, step TEXT NOT NULL, first_at TEXT NOT NULL, last_at TEXT NOT NULL, PRIMARY KEY(visitor, step));
CREATE INDEX IF NOT EXISTS funnel_steps_last ON funnel_steps(last_at);
CREATE TABLE IF NOT EXISTS funnel_clicks (id INTEGER PRIMARY KEY, visitor TEXT NOT NULL, at TEXT NOT NULL, page TEXT NOT NULL, label TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS funnel_clicks_v ON funnel_clicks(visitor, at);
CREATE INDEX IF NOT EXISTS funnel_clicks_at ON funnel_clicks(at);
CREATE TABLE IF NOT EXISTS cart_mails (id INTEGER PRIMARY KEY, token TEXT NOT NULL UNIQUE, email TEXT NOT NULL, email_key TEXT NOT NULL,
  name TEXT, phone TEXT, plan_id INTEGER, plan_name TEXT, ref_code TEXT, coupon TEXT, at TEXT NOT NULL);`);

// Caminho principal, na ordem. "gerou" e "pagou" vêm dos pedidos (certeza), não do navegador.
export const STEPS = [['entrou', 'Entrou no site'], ['checkout', 'Abriu o checkout'], ['plano', 'Escolheu um plano'], ['dados', 'Preencheu os dados'], ['gerou', 'Gerou o pagamento'], ['pagou', 'Pagou']];
const TRIAL = [['teste_abriu', 'Abriu o teste grátis'], ['teste_fez', 'Fez o teste']];
const ORDER = STEPS.map((s) => s[0]); const FROM_CLIENT = ['entrou', 'checkout', 'plano', 'dados', 'teste_abriu'];
const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|lighthouse|headless|monitor|uptime/i;
const cut = (v, n) => String(v ?? '').trim().slice(0, n) || null;
const MAIL = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

function deviceName(req) {
  const ua = String(req?.headers?.['user-agent'] || '');
  if (/smart-?tv|tizen|web0?s|aft[a-z]|bravia|googletv/i.test(ua)) return 'TV';
  return { ios: 'iPhone', android: 'Android' }[deviceOf(req)] || 'Computador';
}
const markStep = (v, step, at) => run('INSERT INTO funnel_steps(visitor, step, first_at, last_at) VALUES(?,?,?,?) ON CONFLICT(visitor, step) DO UPDATE SET last_at=excluded.last_at', v, step, at, at);

/** Anota que este visitante chegou nesta etapa (e os dados, quando ele digitou). Nunca quebra o site. */
export function track(ctx, b = {}) {
  const v = String(b.v || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 40);
  if (v.length < 8 || !FROM_CLIENT.includes(b.step) || BOT.test(ctx.req.headers['user-agent'] || '')) return false;
  const at = nowIso(); const dev = ctx.wdev || deviceId(ctx.req) || null;
  run(`INSERT INTO funnel_people(visitor, first_at, last_at, source, device, device_id) VALUES(?,?,?,?,?,?)
    ON CONFLICT(visitor) DO UPDATE SET last_at=excluded.last_at, source=CASE WHEN excluded.source='App do celular' THEN excluded.source ELSE source END, device_id=COALESCE(excluded.device_id, device_id)`, v, at, at, cut(b.s, 40) || 'Direto', deviceName(ctx.req), dev);
  const plan = Number(b.planId) ? one('SELECT id, name FROM sale_plans WHERE id=? AND is_test=0', Number(b.planId)) : null;
  if (plan) run('UPDATE funnel_people SET plan_id=?, plan_name=? WHERE visitor=?', plan.id, plan.name, v);
  if (b.step === 'dados') {
    const email = cut(b.email, 160);
    if (!email || !MAIL.test(email)) return false;
    // Trava contra abuso: a mesma internet não cadastra muitos e-mails diferentes.
    if (dev && one('SELECT COUNT(DISTINCT email_key) n FROM funnel_people WHERE device_id=? AND data_at>?', dev, new Date(Date.now() - DAY).toISOString()).n >= 5) return false;
    run('UPDATE funnel_people SET name=COALESCE(?, name), email=?, email_key=?, phone=COALESCE(?, phone), phone_key=COALESCE(?, phone_key), ref_code=?, data_at=? WHERE visitor=?',
      cut(b.name, 120), email, emailKey(email), cut(b.phone, 40), phoneKey(b.phone) || null, cut(b.ref, 20), at, v);
  }
  markStep(v, b.step, at);
  return true;
}

/** Liga o teste liberado ao visitante certo, mesmo que o navegador tenha recebido duas marcas de aparelho ao mesmo tempo. */
export function linkVisitor(v, o) {
  run('UPDATE funnel_people SET device_id=COALESCE(NULLIF(?, \'\'), device_id), name=COALESCE(name, ?), email=COALESCE(email, ?), email_key=COALESCE(email_key, ?), phone=COALESCE(phone, ?), phone_key=COALESCE(phone_key, ?) WHERE visitor=?',
    o.device_id || '', o.payer_name || null, o.payer_email || null, emailKey(o.payer_email) || null, o.payer_whatsapp || null, phoneKey(o.payer_whatsapp) || null, String(v || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 40));
}
const PAGE = (p) => (p === '/' ? 'Site' : p.startsWith('/checkout') ? 'Checkout' : p.startsWith('/area-cliente') ? 'Portal do cliente' : 'Baixar o app');
const TV_NAME = { firetv: 'Fire TV', googletv: 'Google TV', androidtv: 'Android TV', tvbox: 'TV Box / projetor', lg: 'LG', samsung: 'Samsung', roku: 'Roku' };
const STORE = 'Google Play: '; // cliques que levam para o app na loja (track.js)
/** Botão clicado (nome do botão e página). No máximo 300 por pessoa por dia. */
export function trackClick(ctx, b = {}) {
  const v = String(b.v || '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 40); const page = String(b.p || ''); const label = cut(String(b.b || '').replace(/\s+/g, ' '), 95);
  if (v.length < 8 || !label || !(page === '/' || /^\/(checkout|baixar)/.test(page) || (/^\/area-cliente/.test(page) && label.startsWith(STORE))) || BOT.test(ctx.req.headers['user-agent'] || '')) return false;
  if (one('SELECT COUNT(*) n FROM funnel_clicks WHERE visitor=? AND at>?', v, new Date(Date.now() - DAY).toISOString()).n >= 300) return false;
  run('INSERT INTO funnel_clicks(visitor, at, page, label) VALUES(?,?,?,?)', v, nowIso(), PAGE(page), label);
  return true;
}
/** Tudo em que esta pessoa clicou, do mais antigo para o mais novo. */
export const clicksOf = (v) => all('SELECT at, page, label FROM funnel_clicks WHERE visitor=? ORDER BY id DESC LIMIT 100', String(v || '')).reverse();

const PAID = ['fulfilled', 'manual', 'resolved', 'error', 'processing'];
const paid = (o) => PAID.includes(o.status);
/** Motivo da entrada recusada no portal, em palavras simples. */
const whyNot = (d) => (/credenciais/.test(d || '') ? 'usuário ou senha errados' : /não encontrada/.test(d || '') ? 'conta ainda não aparecia no fornecedor' : 'conta sem acesso ao portal');
/** O funil do período (nº de dias ou { since, until } de period.js): etapas, teste grátis, origens e pessoas. */
export function funnelReport(period = 30, step = '') {
  const { since, until } = typeof period === 'number' ? { since: new Date(Date.now() - period * DAY).toISOString(), until: new Date(Date.now() + DAY).toISOString() } : period;
  const on = (at) => at >= since && at < until;
  const old = new Date(Date.now() - 180 * DAY).toISOString();
  run('DELETE FROM funnel_steps WHERE last_at<?', old); run('DELETE FROM funnel_people WHERE last_at<?', old); run('DELETE FROM funnel_clicks WHERE at<?', old);
  const nClicks = new Map(all('SELECT visitor, COUNT(*) n FROM funnel_clicks GROUP BY visitor').map((c) => [c.visitor, c.n]));
  const ppl = new Map(all('SELECT * FROM funnel_people ORDER BY last_at DESC').map((p) => [p.visitor, { ...p, steps: new Map(), marks: [p.visitor], lines: new Set() }]));
  // Etapas que aconteceram dentro do período. O site e o checkout também saem das visitas (cada dia em que a pessoa voltou).
  const put = (v, s, at) => { const p = ppl.get(v); if (p && !(p.steps.get(s) >= at)) p.steps.set(s, at); };
  for (const s of all('SELECT * FROM funnel_steps WHERE last_at>=? AND first_at<?', since, until)) { if (on(s.last_at)) put(s.visitor, s.step, s.last_at); else if (on(s.first_at)) put(s.visitor, s.step, s.first_at); }
  for (const r of all("SELECT visitor v, CASE WHEN path='/' THEN 'entrou' ELSE 'checkout' END s, MAX(ts) at FROM visits WHERE ts>=? AND ts<? AND beat=0 AND (path='/' OR path LIKE '/checkout%') AND path NOT LIKE '%retorno%' GROUP BY v, s", since, until)) put(r.v, r.s, r.at);
  const idx = (k) => { const m = new Map(); for (const p of ppl.values()) if (p[k] && !m.has(p[k])) m.set(p[k], p); return m; };
  const byDev = idx('device_id'); const byMail = idx('email_key'); const byPhone = idx('phone_key');
  const find = (o) => byDev.get(o.device_id) || byMail.get(emailKey(o.payer_email)) || byPhone.get(phoneKey(o.payer_whatsapp));
  // Leu o QR code da TV no celular: é a mesma pessoa da TV. Junta as duas visitas numa linha só.
  for (const k of all('SELECT d.visitor, l.web_device, l.opened_at FROM tv_links l JOIN tv_devices d ON d.id=l.device WHERE l.web_device IS NOT NULL ORDER BY l.opened_at')) {
    const tv = ppl.get(k.visitor); const cel = byDev.get(k.web_device);
    if (!tv || !cel || cel === tv || Date.parse(cel.first_at) < Date.parse(k.opened_at) - 60_000) continue;
    for (const [s, at] of cel.steps) if (!tv.steps.has(s) || tv.steps.get(s) < at) tv.steps.set(s, at);
    for (const c of ['name', 'email', 'email_key', 'phone', 'phone_key', 'plan_name', 'ref_code']) tv[c] ||= cel[c];
    if (cel.last_at > tv.last_at) tv.last_at = cel.last_at;
    tv.marks.push(...cel.marks); ppl.delete(cel.visitor); byDev.set(k.web_device, tv);
    if (tv.email_key) byMail.set(tv.email_key, tv); if (tv.phone_key) byPhone.set(tv.phone_key, tv);
  }
  const trialUser = new Map(all("SELECT order_ref r, username u FROM free_trials WHERE order_ref!='' AND username!=''").map((t) => [t.r, t.u]));
  let outside = 0;
  for (const o of all("SELECT * FROM checkout_orders WHERE type='new' AND created_at>=? AND mode!='test' ORDER BY id", old)) {
    const p = (o.tv_visitor && ppl.get(o.tv_visitor)) || find(o); const free = !(o.amount_cents > 0);
    // Compra paga conta no dia em que foi paga; o resto, no dia em que foi feito.
    const paidAt = !free && paid(o) ? o.paid_at || o.updated_at : null;
    if (!p) { if (paidAt && on(paidAt)) outside++; continue; }
    const user = trialUser.get(o.ref) || cachedLine(o.line_id)?.username;
    if ((user || o.line_id) && (paidAt || ['test_fulfilled', 'fulfilled'].includes(o.status))) p.lines.add(`${o.line_id || 0}|${String(user || '').toLowerCase()}`);
    if (o.from_app) p.cel = true;
    if (!on(o.created_at) && !(paidAt && on(paidAt))) continue;
    if (free) { if (['test_fulfilled', 'fulfilled'].includes(o.status)) // teste liberado é gravado como "test_fulfilled"
      p.steps.set('teste_fez', o.created_at); } else {
      p.steps.set('gerou', o.created_at); p.pay = o.mp_preference_id ? 'boleto' : o.pix_code ? 'Pix' : 'cartão'; p.plan_name = o.plan_name || p.plan_name;
      if (paidAt && on(paidAt)) { p.steps.set('pagou', paidAt); p.cents = (p.cents || 0) + o.amount_cents; } else if (paidAt) p.later = paidAt;
    }
    p.name ||= o.payer_name; p.email ||= o.payer_email; p.phone ||= o.payer_whatsapp;
  }
  for (const [v, p] of ppl) if (!p.steps.size && !on(p.last_at)) ppl.delete(v); // não apareceu neste período
  // O que a pessoa fez com a conta: foi à loja, entrou no portal, entrou na TV, ativou outro aplicativo.
  const like = `${STORE}%`; const play = new Map(all('SELECT visitor v, MIN(at) at FROM funnel_clicks WHERE label LIKE ? GROUP BY visitor', like).map((c) => [c.v, c.at]));
  const inPortal = new Map(all("SELECT LOWER(actor_name) u, line_id id, MIN(at) at FROM audit WHERE action='portal.login' AND ok=1 GROUP BY u, id").flatMap((a) => [[a.u, a.at], [`#${a.id}`, a.at]])); // pelo usuário ou pelo número da conta
  const noPortal = new Map(all("SELECT LOWER(actor_name) u, MAX(at) at, detail FROM audit WHERE action='portal.login' AND ok=0 GROUP BY u").map((a) => [a.u, a]));
  const onTv = new Map(all("SELECT LOWER(username) u, platform, MIN(first_at) a FROM tv_devices WHERE username!='' GROUP BY u").map((t) => [t.u, TV_NAME[t.platform] || 'TV']));
  const other = new Map(all("SELECT line_id id, GROUP_CONCAT(DISTINCT app_name) a FROM app_activations WHERE LOWER(status) IN ('success','completed','done','active','activated') GROUP BY line_id").map((a) => [String(a.id), a.a]));
  for (const p of ppl.values()) {
    const ids = [...p.lines].map((x) => x.split('|')); const first = (fn) => ids.map(fn).find(Boolean) || null;
    const fail = first(([, u]) => noPortal.get(u));
    p.use = { play: p.marks.map((v) => play.get(v)).filter(Boolean).sort()[0] || null, portal: first(([id, u]) => inPortal.get(u) || inPortal.get(`#${id}`)), tv: first(([, u]) => onTv.get(u)), cel: Boolean(p.cel || p.source === 'App do celular'), other: first(([id]) => other.get(id)) };
    p.use.fail = !p.use.portal && fail ? { at: fail.at, why: whyNot(fail.detail) } : null;
    p.use.any = Boolean(p.use.portal || p.use.tv || p.use.cel || p.use.other);
  }
  const mailed = new Map(all("SELECT email_key, at FROM cart_mails WHERE via='email'").map((m) => [m.email_key, m.at]));
  const list = [...ppl.values()].map((p) => {
    // Quem chegou numa etapa passou pelas anteriores, mesmo vindo direto pelo link.
    const far = Math.max(0, ...[...p.steps.keys()].map((k) => (k.startsWith('teste') ? 1 : ORDER.indexOf(k))));
    const trial = p.steps.has('teste_fez') ? 2 : p.steps.has('teste_abriu') ? 1 : 0;
    return { p, far, trial };
  });
  const steps = STEPS.map(([key, label], i) => ({ key, label, count: list.filter((x) => x.far >= i).length }));
  const trial = [...TRIAL.map(([key, label], i) => ({ key, label, count: list.filter((x) => x.trial >= i + 1).length })),
    { key: 'teste_pagou', label: 'Fez o teste e pagou', count: list.filter((x) => x.trial === 2 && x.far === 5).length }];
  // Quem tocou no botão da Google Play, somando site, checkout e portal.
  const store = { ...one('SELECT COUNT(DISTINCT visitor) people, COUNT(*) clicks FROM funnel_clicks WHERE at>=? AND at<? AND label LIKE ?', since, until, like),
    places: all('SELECT label, COUNT(*) clicks, COUNT(DISTINCT visitor) people FROM funnel_clicks WHERE at>=? AND at<? AND label LIKE ? GROUP BY label ORDER BY people DESC, clicks DESC', since, until, like).map((c) => ({ ...c, label: c.label.slice(STORE.length) })) };
  // Quem tem conta (fez o teste ou assinou no período): onde já entrou.
  const has = (x) => x.trial === 2 || x.far === 5;
  const uses = (l) => ({ total: l.length, play: l.filter((x) => x.p.use.play).length, portal: l.filter((x) => x.p.use.portal).length, tv: l.filter((x) => x.p.use.tv).length, cel: l.filter((x) => x.p.use.cel).length, other: l.filter((x) => x.p.use.other).length, none: l.filter((x) => !x.p.use.any && !x.p.use.play && !x.p.use.fail).length, fail: l.filter((x) => x.p.use.fail).length });
  const access = { teste: uses(list.filter((x) => x.trial === 2)), pagou: uses(list.filter((x) => x.far === 5)), todos: uses(list.filter(has)) };
  const src = {};
  for (const x of list) { const s = src[x.p.source] ||= { source: x.p.source, entrou: 0, teste: 0, gerou: 0, pagou: 0, cents: 0 }; s.entrou++; if (x.trial === 2) s.teste++; if (x.far >= 4) s.gerou++; if (x.far === 5) { s.pagou++; s.cents += x.p.cents || 0; } }
  const WANT = { loja: (x) => x.p.use.play, teste: (x) => x.trial === 2, parou: (x) => (x.far === 3 || x.far === 4) && !x.p.later, conta: has, nloja: (x) => has(x) && !x.p.use.play, entrou_conta: (x) => has(x) && x.p.use.any, nunca: (x) => has(x) && !x.p.use.any && !x.p.use.play && !x.p.use.fail, falhou: (x) => has(x) && x.p.use.fail };
  const want = WANT[step] || (ORDER.includes(step) ? (x) => x.far === ORDER.indexOf(step) : () => true);
  const last = (x) => [...x.p.steps.values()].sort().pop() || x.p.last_at;
  const rows = list.filter(want).sort((a, b) => (last(a) < last(b) ? 1 : -1));
  return {
    from: period.from, to: period.to, startedAt: one('SELECT MIN(first_at) a FROM funnel_people').a, outside, steps, trial, store, access, cents: list.reduce((n, x) => n + (x.p.cents || 0), 0), total: rows.length,
    buttons: all('SELECT page, label, COUNT(*) clicks, COUNT(DISTINCT visitor) people FROM funnel_clicks WHERE at>=? AND at<? GROUP BY page, label ORDER BY people DESC, clicks DESC LIMIT 60', since, until),
    sources: Object.values(src).sort((a, b) => b.pagou - a.pagou || b.entrou - a.entrou).slice(0, 12),
    people: rows.slice(0, 200).map(({ p, far, trial: t }) => ({ id: p.visitor, clicks: nClicks.get(p.visitor) || 0, store: Boolean(p.use.play), account: t === 2 || far === 5, use: p.use, name: p.name || '', email: p.email || '', phone: p.phone || '', source: p.source, device: p.device, lastAt: last({ p }), far, step: p.later ? `Pagou em ${new Date(p.later).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' })}` : far === 4 && p.pay ? `Gerou ${p.pay} e não pagou` : STEPS[far][1],
      trial: t === 2 ? 'Fez o teste' : t === 1 ? 'Abriu o teste e não fez' : '', plan: far >= 2 ? p.plan_name || '' : '', cents: p.cents || 0, mailedAt: (p.email && mailed.get(emailKey(p.email))) || null })),
  };
}

// ---------- Quem parou no pagamento (e-mail 1 hora depois) ----------
const HOUR = 3600_000;
/** Pessoas que digitaram os dados ou geraram o Pix há mais de 1 h (até 6 h) e não pagaram. */
export function abandoned(now = Date.now()) {
  const from = new Date(now - 6 * HOUR).toISOString(); const ago2d = new Date(now - 2 * DAY).toISOString(); const m = new Map();
  const add = (x) => { const k = emailKey(x.email); if (!k || !MAIL.test(x.email)) return; const c = m.get(k); if (!c || x.at > c.at) m.set(k, { ...c, ...Object.fromEntries(Object.entries(x).filter(([, v]) => v)), key: k }); };
  for (const p of all('SELECT * FROM funnel_people WHERE data_at>=? AND plan_id IS NOT NULL', from)) add({ at: p.data_at, email: p.email, name: p.name, phone: p.phone, plan_id: p.plan_id, plan_name: p.plan_name, ref_code: p.ref_code });
  const orders = all("SELECT * FROM checkout_orders WHERE amount_cents>0 AND updated_at>=? ORDER BY id", ago2d);
  for (const o of orders) if (o.type === 'new' && o.status === 'pending' && !o.offer_token && o.created_at >= from) add({ at: o.created_at, email: o.payer_email, name: o.payer_name, phone: o.payer_whatsapp, plan_id: o.plan_id, plan_name: o.plan_name, ref_code: o.ref_code, coupon: o.coupon_code });
  if (!m.size) return [];
  // Não incomoda: quem pagou, quem espera o boleto ou a análise do cartão, e quem já é cliente em dia.
  const skipMail = new Set(); const skipPhone = new Set();
  for (const o of orders) if (paid(o) || o.mp_preference_id || ['in_process', 'authorized', 'approved'].includes(o.mp_status)) { skipMail.add(emailKey(o.payer_email)); if (phoneKey(o.payer_whatsapp)) skipPhone.add(phoneKey(o.payer_whatsapp)); }
  const active = new Map(cachedLines().filter((l) => !l.trash && !l.isTrial && daysLeft(l) >= 0).map((l) => [l.username, l.id])); const ids = new Set(active.values());
  for (const p of all('SELECT line_id, email, phone FROM profiles')) if (ids.has(p.line_id)) { skipMail.add(emailKey(p.email)); if (phoneKey(p.phone)) skipPhone.add(phoneKey(p.phone)); }
  for (const p of all('SELECT username, email, phone FROM checkout_profiles')) if (active.has(p.username)) { skipMail.add(emailKey(p.email)); if (phoneKey(p.phone)) skipPhone.add(phoneKey(p.phone)); }
  const month = new Date(now - 30 * DAY).toISOString();
  return [...m.values()].filter((x) => now - Date.parse(x.at) >= HOUR && !skipMail.has(x.key) && !(phoneKey(x.phone) && skipPhone.has(phoneKey(x.phone)))
    && one('SELECT 1 AS x FROM sale_plans WHERE id=? AND active=1 AND is_test=0', x.plan_id || 0)
    && !one("SELECT 1 AS x FROM cart_mails WHERE email_key=? AND at>? AND via='email'", x.key, month))
    .map((x) => { // tem uma promoção sua ainda valendo: o lembrete continua com ela
      const p = one("SELECT * FROM cart_mails WHERE email_key=? AND via='promo' AND until>? ORDER BY id DESC LIMIT 1", x.key, new Date(now).toISOString());
      return p ? { ...x, plan_id: p.plan_id, plan_name: p.plan_name, coupon: p.coupon, until: p.until } : x;
    });
}
/** Clientes (vencidos, vencendo hoje, ou com promoção) que abriram o link de renovação ou geraram o Pix há 1 a 6 h e não pagaram. */
export function abandonedRenewals(now = Date.now()) {
  const from = new Date(now - 6 * HOUR).toISOString(); const m = new Map();
  const add = (line, at, offer) => { const c = m.get(line); if (!c || at > c.at) m.set(line, { line, at, offer: offer || c?.offer || null }); else if (offer && !c.offer) c.offer = offer; };
  for (const o of all('SELECT * FROM offers WHERE opened_at>=? AND used_at IS NULL', from)) add(o.line_id, o.opened_at, o);
  // renew_cycle = Pix que o sistema gera sozinho para os e-mails: não é a pessoa que pediu.
  for (const o of all("SELECT * FROM checkout_orders WHERE type IN ('renew','new') AND line_id IS NOT NULL AND status='pending' AND amount_cents>0 AND renew_cycle IS NULL AND (type='renew' OR offer_token IS NOT NULL) AND created_at>=?", from)) add(o.line_id, o.created_at, o.offer_token ? one('SELECT * FROM offers WHERE token=? AND used_at IS NULL', o.offer_token) : null);
  return [...m.values()].filter((x) => {
    const l = cachedLine(x.line); if (!l || l.trash || now - Date.parse(x.at) < HOUR) return false;
    const promo = x.offer && x.offer.codes !== '[]' && Date.parse(x.offer.expires_at || 0) > now;
    if (!promo && (l.isTrial || !(Date.parse(l.expDate) < now + DAY))) return false; // em dia e sem promoção: não cobra
    if (one("SELECT 1 AS x FROM checkout_orders WHERE line_id=? AND amount_cents>0 AND updated_at>=? AND (status IN ('fulfilled','manual','resolved','error','processing') OR (status='pending' AND (mp_preference_id IS NOT NULL OR mp_status IN ('in_process','authorized','approved'))))", x.line, new Date(now - 2 * DAY).toISOString())) return false;
    return !one("SELECT 1 AS x FROM email_log WHERE line_id=? AND stage='renew_1h' AND sent_at>?", x.line, new Date(now - 7 * DAY).toISOString());
  });
}
try { db.exec("ALTER TABLE cart_mails ADD COLUMN via TEXT NOT NULL DEFAULT 'email'"); } catch { /* já existe */ }
for (const c of ['until TEXT', 'claimed INTEGER NOT NULL DEFAULT 0']) try { db.exec(`ALTER TABLE cart_mails ADD COLUMN ${c}`); } catch { /* já existe */ }
export function newCart(x, via = 'email', until = null) {
  const token = randomBytes(18).toString('hex');
  const r = run('INSERT INTO cart_mails(token, email, email_key, name, phone, plan_id, plan_name, ref_code, coupon, at, via, until) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', token, x.email, x.key, x.name || null, x.phone || null, x.plan_id, x.plan_name || null, x.ref_code || null, x.coupon || null, nowIso(), via, until);
  return { id: Number(r.lastInsertRowid), token };
}
export const dropCart = (id) => run('DELETE FROM cart_mails WHERE id=?', id);
/** Promoção para quem não tinha e-mail salvo: vale para o e-mail digitado na hora (um só; trocar o e-mail leva a promoção junto). */
export function claimCart(token, email) {
  const c = /^[a-f0-9]{36}$/.test(String(token || '')) ? one("SELECT * FROM cart_mails WHERE token=? AND via='promo'", token) : null; const k = emailKey(email);
  if (!c || c.email_key === k || !k || !MAIL.test(String(email).trim()) || !c.until || Date.parse(c.until) < Date.now() || (c.email && !c.claimed)) return;
  if (c.email_key && one('SELECT 1 AS x FROM coupon_uses WHERE code=? AND email_key=?', c.coupon, c.email_key)) return; // já foi usada
  if (c.email_key) run('DELETE FROM coupon_grants WHERE code=? AND email_key=?', c.coupon, c.email_key);
  run('INSERT INTO coupon_grants(code, email_key, granted_at, expires_at) VALUES(?,?,?,?) ON CONFLICT(code, email_key) DO UPDATE SET granted_at=excluded.granted_at, expires_at=excluded.expires_at', c.coupon, k, nowIso(), c.until);
  run('UPDATE cart_mails SET email=?, email_key=?, claimed=1 WHERE id=?', String(email).trim(), k, c.id);
}
/** Link do e-mail: devolve os dados que a própria pessoa tinha digitado (vale 7 dias). */
export function cartOf(token) {
  const c = /^[a-f0-9]{36}$/.test(String(token || '')) ? one('SELECT * FROM cart_mails WHERE token=? AND at>?', token, new Date(Date.now() - 7 * DAY).toISOString()) : null;
  return c ? { ok: true, name: c.name || '', email: c.claimed ? '' : c.email, phone: c.phone || '' } : { ok: false };
}
export const resetFunnel = () => { run('DELETE FROM funnel_clicks'); run('DELETE FROM funnel_steps'); run('DELETE FROM funnel_people'); };
