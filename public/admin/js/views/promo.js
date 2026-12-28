// PROMOÇÃO COM PREÇO ESCOLHIDO: uma pessoa (botão na ficha e no funil), um grupo ou alguém fora da lista.
// Cada pessoa recebe um link só dela, que abre o pagamento já com aquele valor.
import { h, icon, modal, spinner, errorBox, empty, fmtInt, fmtMoney, fmtDate, copyText, toast, waHref, confirmModal } from '../ui.js';
import { get, post } from '../api.js';

const PHRASE = {
  vencido: 'Sentimos sua falta na Wapp TV! Separamos um preço especial para você voltar.',
  teste: 'Gostou do teste da Wapp TV? Separamos um preço especial para você continuar.',
  parou: 'Sua assinatura da Wapp TV ficou pela metade. Separamos um preço especial para você terminar.',
  ativo: 'Obrigado por estar com a Wapp TV! Separamos um preço especial para você renovar.',
  novo: 'Separamos um preço especial para você assistir à Wapp TV.',
};
const KIND = { vencidos: 'vencido', testes: 'teste', parou: 'parou', vence7: 'ativo', ativos: 'ativo' };
const toCents = (s) => Math.round((parseFloat(String(s).replace(/[^\d.,]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) || 0) * 100);
const day = (iso) => fmtDate(iso).slice(0, 5);
const plural = (n, one, many) => `${fmtInt(n)} ${n === 1 ? one : many}`;
const f = (label, el, hint) => h('div', { class: 'field' }, h('label', {}, label), el, hint ? h('span', { class: 'hint' }, hint) : null);

/** Mensagem do WhatsApp. *negrito* e ~riscado~ são do próprio WhatsApp. */
function waText({ name, phrase, period, cents, oldCents, until, url }) {
  const first = String(name || '').trim().split(/\s+/)[0] || '';
  return `Oi${first ? `, ${first}` : ''}! 👋\n\n${phrase}\n\n🎁 *${period} por ${cents ? fmtMoney(cents) : 'R$ …'}*\nDe ~${fmtMoney(oldCents)}~\n\n👇 Toque para pagar com Pix ou cartão:\n${url}\n\n⏳ Só até ${day(until)}`;
}

/** Plano, preço, prazo e frase, com a mensagem aparecendo embaixo enquanto digita. */
function offerForm(plans, kind) {
  const plan = h('select', { class: 'input' }, plans.map((p) => h('option', { value: p.id }, `${p.name} (normal ${fmtMoney(p.cents)})`)));
  const price = h('input', { class: 'input', inputmode: 'decimal', placeholder: 'Ex.: 9,90' });
  const days = h('select', { class: 'input' }, [[1, 'Até amanhã'], [2, '2 dias'], [3, '3 dias'], [5, '5 dias'], [7, '7 dias']].map(([v, l]) => h('option', { value: v }, l))); days.value = '3';
  const phrase = h('textarea', { class: 'input', rows: '3', maxlength: 300, style: 'font-family:inherit;line-height:1.5' }); phrase.value = PHRASE[kind];
  const see = h('div', { class: 'note-box', style: 'white-space:pre-wrap;overflow-wrap:anywhere' });
  let who = '';
  const draw = () => {
    const p = plans.find((x) => String(x.id) === plan.value); const c = toCents(price.value);
    see.textContent = waText({ name: who, phrase: phrase.value.trim(), period: p.period, cents: c || 0, oldCents: p.cents, until: new Date(Date.now() + Number(days.value) * 864e5).toISOString(), url: 'wapptv.tv/p/…' });
  };
  for (const el of [plan, price, days, phrase]) el.addEventListener('input', draw);
  draw();
  return {
    nodes: [f('Plano', plan, 'A promoção vale só para este plano.'), f('Preço da promoção (R$)', price, 'Vale só para este pagamento. As próximas renovações têm o preço normal.'), f('Vale por', days, 'Depois do prazo, o link volta ao preço normal.'), f('Sua frase', phrase), f('Como fica no WhatsApp', see)],
    price, setName: (n) => { who = n; draw(); }, setKind: (k) => { phrase.value = PHRASE[k]; draw(); },
    value: () => ({ planId: Number(plan.value), cents: toCents(price.value), days: Number(days.value), phrase: phrase.value.trim() }),
  };
}
/** Botões de envio de um link pronto. */
function sendButtons(r, v, mailOn, small) {
  const msg = waText({ name: r.name, phrase: v.phrase, period: r.period, cents: v.cents, oldCents: r.oldCents, until: r.until, url: r.url }); const wa = waHref(r.phone); const cls = small ? 'btn btn-sm' : 'btn btn-block';
  const waBtn = wa ? h('a', { class: `${cls} btn-primary`, href: `${wa}?text=${encodeURIComponent(msg)}`, target: '_blank', rel: 'noopener noreferrer', onclick: () => { post('/promo/whatsapp', { token: r.token }).catch(() => {}); waBtn.classList.remove('btn-primary'); waBtn.lastChild.textContent = 'WhatsApp aberto ✓'; } }, icon('whatsapp', 16), h('span', {}, small ? 'WhatsApp' : 'Enviar pelo WhatsApp')) : null;
  const mailBtn = r.email && mailOn ? h('button', { class: cls, type: 'button' }, h('span', {}, small ? 'E-mail' : 'Enviar por e-mail')) : null;
  const mail = async () => {
    if (!mailBtn || mailBtn.disabled) return { ok: false, reason: 'Sem e-mail' };
    mailBtn.disabled = true; mailBtn.lastChild.textContent = 'Enviando…';
    try { const x = await post('/promo/email', { token: r.token }); mailBtn.lastChild.textContent = x.ok ? 'E-mail enviado ✓' : 'Não enviado'; if (!x.ok) mailBtn.title = x.reason; return x; } catch (e) { mailBtn.disabled = false; mailBtn.lastChild.textContent = 'Tentar de novo'; return { ok: false, reason: e.message }; }
  };
  if (mailBtn) mailBtn.onclick = async () => { const x = await mail(); if (!x.ok) toast(x.reason, 'err'); };
  return { waBtn, mailBtn, mail, msg };
}
const lastText = (l) => `Última promoção: ${l.plan} por ${fmtMoney(l.cents)}, em ${fmtDate(l.at)}. ${l.paid ? 'Pagou ✅' : l.opened ? 'Abriu o link e não pagou.' : 'Ainda não abriu o link.'}`;

/** Uma pessoa: who = "l12" (acesso) ou "v..." (funil). */
export async function openPromo(who) {
  const box = h('div', { class: 'form-grid' }, spinner()); const m = modal('Enviar promoção', box);
  let d; try { d = await get(`/promo?who=${encodeURIComponent(who)}`); } catch (e) { box.replaceChildren(errorBox(e.message)); return; }
  const o = offerForm(d.plans, d.kind); o.setName(d.name); const err = h('div', { class: 'error-box', hidden: true });
  const go = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Criar link');
  const form = h('form', { class: 'form-grid' }, d.last ? h('div', { class: 'note-box' }, lastText(d.last)) : null, ...o.nodes,
    d.refCommission ? h('p', { class: 'hint' }, `Atenção: esta pessoa veio por indicação. Quem indicou recebe a comissão normal (${fmtMoney(d.refCommission)} no plano de 1 mês).`) : null, err,
    h('div', { class: 'form-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => m.close() }, 'Cancelar'), go));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.hidden = true; go.disabled = true; const v = o.value();
    try { const [r] = (await post('/promo', { ...v, who })).items; box.replaceChildren(...ready(r, v, d.mailOn)); } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { go.disabled = false; }
  });
  box.replaceChildren(form); o.price.focus();
}
function ready(r, v, mailOn) {
  const s = sendButtons(r, v, mailOn);
  return [h('p', { style: 'margin:0' }, h('strong', {}, 'Link pronto. '), 'Agora é só enviar:'),
    r.found ? h('div', { class: 'note-box' }, `Esta pessoa já tem o acesso ${r.found}. O pagamento renova esse acesso.`) : null,
    h('div', { class: 'note-box', style: 'white-space:pre-wrap;overflow-wrap:anywhere' }, s.msg), s.waBtn, s.mailBtn,
    h('button', { class: 'btn btn-block', type: 'button', onclick: () => copyText(s.msg) }, icon('copy', 16), 'Copiar mensagem')].filter(Boolean);
}

// ---------- Tela "Enviar promoção": grupo ou pessoa fora da lista ----------
export async function renderPromos() {
  const d = await get('/promo'); const o = offerForm(d.plans, 'vencido');
  const group = h('select', { class: 'input' }, Object.entries(d.groups).map(([k, l]) => h('option', { value: k }, l)), h('option', { value: 'm' }, 'Uma pessoa que não está na lista'));
  const name = h('input', { class: 'input', maxlength: 120, placeholder: 'Nome' }); const phone = h('input', { class: 'input', inputmode: 'tel', placeholder: 'WhatsApp com DDD' }); const email = h('input', { class: 'input', type: 'email', placeholder: 'E-mail (se tiver)' });
  const manual = h('div', { class: 'form-grid', hidden: true }, f('Nome', name), f('WhatsApp', phone), f('E-mail', email, 'Preencha o WhatsApp, o e-mail ou os dois.'));
  const go = h('button', { class: 'btn btn-primary', type: 'button' }, 'Ver as pessoas'); const out = h('div', { class: 'form-grid' });
  name.addEventListener('input', () => o.setName(name.value));
  group.addEventListener('change', () => { const m = group.value === 'm'; manual.hidden = !m; go.textContent = m ? 'Criar link' : 'Ver as pessoas'; o.setKind(m ? 'novo' : KIND[group.value]); o.setName(m ? name.value : ''); out.replaceChildren(); });
  const fail = (e) => out.replaceChildren(errorBox(e.message));
  const check = (v) => { const p = d.plans.find((x) => x.id === v.planId); if (v.cents < 100) throw new Error('Digite o preço da promoção.'); if (v.cents >= p.cents) throw new Error(`O preço precisa ser menor que o normal (${fmtMoney(p.cents)}).`); };

  const pick = (items, v) => {
    const row = (p) => {
      const cb = h('input', { type: 'checkbox', style: 'flex:none;width:20px;height:20px;margin:2px 0 0' }); cb.checked = !p.recent && !p.auto; cb.addEventListener('change', count);
      const why = p.auto ? 'Já renova sozinho' : p.last ? lastText(p.last) : '';
      return { p, cb, node: h('label', { class: 'row', style: 'gap:12px;align-items:flex-start;justify-content:flex-start;cursor:pointer' }, cb, h('div', { class: 'who', style: 'flex:1;min-width:0' }, h('strong', {}, p.name || p.email || p.phone),
        h('span', { style: 'white-space:normal;overflow-wrap:anywhere' }, [p.phone || 'sem WhatsApp', p.email || 'sem e-mail'].join(' · ')), why ? h('span', { style: 'white-space:normal' }, why) : null)) };
    };
    const rows = items.map(row); const info = h('p', { style: 'margin:0' }); const next = h('button', { class: 'btn btn-primary', type: 'button' }, 'Criar os links');
    const chosen = () => rows.filter((r) => r.cb.checked).map((r) => r.p);
    function count() { const c = chosen(); info.replaceChildren(h('strong', {}, plural(c.length, 'pessoa escolhida', 'pessoas escolhidas')), ` · ${fmtInt(c.filter((x) => x.email).length)} com e-mail · ${fmtInt(c.filter((x) => waHref(x.phone)).length)} com WhatsApp`); next.disabled = !c.length; }
    const all = (on) => { rows.forEach((r) => { r.cb.checked = on; }); count(); };
    next.onclick = async () => {
      const list = chosen(); next.disabled = true; const links = [];
      try { for (let i = 0; i < list.length; i += 50) { next.textContent = `Criando… ${i}/${list.length}`; links.push(...(await post('/promo', { ...v, people: list.slice(i, i + 50).map((x) => x.who) })).items); } send(links.filter((x) => x.token), v); } catch (e) { toast(e.message, 'err'); next.disabled = false; next.textContent = 'Criar os links'; }
    };
    count();
    out.replaceChildren(h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Quem vai receber')),
      h('div', { style: 'padding:0 14px 12px', class: 'form-grid' }, info, h('p', { class: 'hint', style: 'margin:0' }, 'Vêm desmarcados: quem já recebeu uma promoção nos últimos 7 dias e quem renova sozinho no cartão.'),
        h('div', { class: 'btn-row' }, h('button', { class: 'btn btn-sm', type: 'button', onclick: () => all(true) }, 'Marcar todos'), h('button', { class: 'btn btn-sm', type: 'button', onclick: () => all(false) }, 'Desmarcar todos'))),
      h('div', { class: 'rows', style: 'max-height:60vh;overflow:auto' }, rows.map((r) => r.node)), h('div', { class: 'form-actions' }, next)));
  };

  const send = (links, v) => {
    const rows = links.map((r) => { const s = sendButtons(r, v, d.mailOn, true); return { r, s, node: h('div', { class: 'row', style: 'flex-wrap:wrap;gap:8px' }, h('div', { class: 'who', style: 'flex:1;min-width:150px' }, h('strong', {}, r.name || r.email || r.phone), h('span', { style: 'overflow-wrap:anywhere;white-space:normal' }, r.email || r.phone)), h('div', { class: 'btn-row' }, s.waBtn, s.mailBtn)) }; });
    const mails = rows.filter((x) => x.s.mailBtn); const res = h('p', { class: 'hint', style: 'margin:0', role: 'status' });
    const all = h('button', { class: 'btn btn-primary', type: 'button' }, `Enviar e-mail para ${plural(mails.length, 'pessoa', 'pessoas')}`);
    all.onclick = async () => {
      if (!(await confirmModal('Enviar e-mails', `Enviar a promoção de ${fmtMoney(v.cents)} por e-mail para ${plural(mails.length, 'pessoa', 'pessoas')}?`, { confirmLabel: 'Enviar' }))) return;
      all.disabled = true; let ok = 0; let bad = 0; let why = '';
      for (const x of mails) {
        const t = await x.s.mail(); if (t.ok) ok++; else { bad++; why = t.reason || why; }
        res.textContent = `Enviando… ${ok + bad} de ${mails.length}. Não feche esta tela.`;
        if (!t.ok && /limit|quota|429/i.test(t.reason || '')) { why = 'O limite de envios do Resend acabou. Tente o resto amanhã.'; break; }
        await new Promise((r) => { setTimeout(r, 600); });
      }
      res.textContent = `${plural(ok, 'e-mail enviado', 'e-mails enviados')}.${bad ? ` ${fmtInt(mails.length - ok)} não enviado(s): ${why}` : ''}`;
    };
    out.replaceChildren(h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Links prontos')),
      h('div', { style: 'padding:0 14px 12px', class: 'form-grid' }, mails.length ? all : h('p', { class: 'note-box', style: 'margin:0' }, d.mailOn ? 'Ninguém desta lista tem e-mail.' : 'O envio de e-mails está desligado em Configuração de envio.'), res,
        h('p', { class: 'hint', style: 'margin:0' }, 'WhatsApp é um por um: toque no botão da pessoa e envie. Faça no máximo 20 a 30 por vez, com pausas, para o WhatsApp não bloquear seu número.')),
      rows.length ? h('div', { class: 'rows' }, rows.map((x) => x.node)) : empty('Não foi possível criar os links.')));
  };

  go.onclick = async () => {
    const v = o.value(); go.disabled = true;
    try {
      check(v);
      if (group.value === 'm') { const [r] = (await post('/promo', { ...v, who: 'm', name: name.value.trim(), phone: phone.value.trim(), email: email.value.trim() })).items; out.replaceChildren(h('section', { class: 'panel panel-pad form-grid' }, ready(r, v, d.mailOn))); } else {
        out.replaceChildren(spinner()); const { items } = await get(`/promo/people?group=${group.value}`);
        if (items.length) pick(items, v); else out.replaceChildren(empty('Ninguém neste grupo agora.'));
      }
      out.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) { fail(e); } finally { go.disabled = false; }
  };

  const hist = d.history; const paid = hist.filter((x) => x.paid);
  return h('div', { class: 'form-grid' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Enviar promoção'), h('p', { class: 'muted' }, 'Cada pessoa recebe um link só dela, que já abre o pagamento com o preço que você escolher.'))),
    h('section', { class: 'panel panel-pad form-grid' }, f('Para quem', group), manual, ...o.nodes, h('div', { class: 'form-actions' }, go)), out,
    hist.length ? h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Promoções enviadas')),
      h('p', { style: 'padding:0 14px;margin:0 0 10px' }, `${plural(hist.length, 'enviada', 'enviadas')} · ${fmtInt(hist.filter((x) => x.opened).length)} abriram o link · ${plural(paid.length, 'pagou', 'pagaram')} (${fmtMoney(paid.reduce((s, x) => s + x.cents, 0))})`),
      h('div', { class: 'rows' }, hist.slice(0, 30).map((x) => h('div', { class: 'row' }, h('div', { class: 'who' }, h('strong', {}, x.name), h('span', { style: 'white-space:normal' }, `${x.plan} por ${fmtMoney(x.cents)} · ${[x.wa ? 'WhatsApp' : '', x.mail ? 'e-mail' : ''].filter(Boolean).join(' e ')} · ${fmtDate(x.at)}`)), h('span', { class: `pill ${x.paid ? 'active' : ''}` }, x.paid ? 'Pagou' : x.opened ? 'Abriu' : x.expired ? 'Venceu' : 'Enviada'))))) : null);
}
