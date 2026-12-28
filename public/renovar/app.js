// Página de renovação aberta pelos botões dos e-mails.
//   ?o=TOKEN  link pessoal: escolhe o plano/promoção e paga no Pix ou no cartão
//   ?ref=REF  links antigos: só mostra o Pix daquele pedido
const card = document.getElementById('card');
const q = new URLSearchParams(location.search);
const AUTO = q.get('auto') === '1'; // veio do botão "Ativar renovação automática" do portal
const brl = (c) => `R$ ${(c / 100).toFixed(2).replace('.', ',')}`;
const day = (iso) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' });
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === 'onclick') n.onclick = v; else if (v != null) n.setAttribute(k, v); }
  n.append(...kids.flat().filter((x) => x != null && x !== false)); return n;
}
const HEAD = { 'content-type': 'application/json', 'x-requested-with': 'fetch' };
async function api(path, body) {
  const r = await fetch(`/api/portal${path}`, body ? { method: 'POST', headers: HEAD, body: JSON.stringify(body) } : { headers: HEAD, cache: 'no-store' });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Não foi possível concluir. Tente de novo.');
  return d;
}
const error = (m) => card.replaceChildren(el('p', { class: 'err' }, m), el('p', { class: 'note' }, el('a', { href: '/area-cliente/', style: 'color:#4ade80' }, 'Abrir o portal do cliente')));
const done = (name) => { stopPoll(); card.replaceChildren(el('div', { class: 'ok' }, el('div', { class: 'big' }, '✅'), el('h1', {}, 'Renovação confirmada!'), el('p', { class: 'sub' }, `Seu plano ${name || ''} já está ativo. Bom proveito! 📺`))); };

let timer = null; const stopPoll = () => { clearInterval(timer); timer = null; };
function poll(ref) {
  stopPoll();
  timer = setInterval(async () => {
    try {
      const d = await api(`/checkout/order/${encodeURIComponent(ref)}?t=${Date.now()}`);
      if (d.paid) done(d.planName);
      else if (d.needsSupport) { stopPoll(); error('Seu pagamento foi confirmado, mas a renovação precisa do suporte. Fale com a gente que resolvemos rapidinho.'); }
    } catch { /* tenta de novo */ }
  }, 3000);
}
function copyBtn(code) {
  const b = el('button', { type: 'button' }, 'Copiar código Pix');
  b.onclick = async () => {
    try { await navigator.clipboard.writeText(code); } catch {
      const t = el('textarea', { style: 'position:fixed;opacity:0' }); t.value = code; document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
    }
    b.textContent = '✅ Código copiado!'; b.className = 'copied';
    setTimeout(() => { b.textContent = 'Copiar código Pix'; b.className = ''; }, 2500);
  };
  return b;
}
function showPix(d, back, plan) {
  const qr = d.qrBase64 ? el('div', { class: 'qr' }, el('img', { alt: 'QR Code Pix', src: `data:image/png;base64,${d.qrBase64}` }), el('p', {}, 'Ou escaneie o QR Code no app do seu banco')) : null;
  card.replaceChildren(...[el('h1', {}, 'Pague com Pix'), el('p', { class: 'sub' }, `${plan ? `Plano de ${plan} · ` : 'Valor: '}${brl(d.amountCents)}`), qr, copyBtn(d.qrCode),
    el('p', { class: 'note' }, 'Abra o app do seu banco, escolha Pix > Copia e cola e confirme. Esta tela avisa quando o pagamento cair.'),
    back ? el('button', { class: 'link', type: 'button', onclick: () => { stopPoll(); back(); } }, 'Trocar plano') : null].filter(Boolean));
  if (d.ref) poll(d.ref);
}

// Formulário seguro do Mercado Pago: os dados do cartão não passam pelo nosso servidor.
const loadSdk = () => (window.MercadoPago ? Promise.resolve() : new Promise((ok, no) => { const s = el('script', { src: 'https://sdk.mercadopago.com/js/v2' }); s.onload = ok; s.onerror = no; document.head.append(s); }));
async function showCard(d, back, plan, toPix) {
  const msg = el('p', { class: 'note' }, 'Carregando o formulário seguro…');
  // O formulário do banco não abriu? Avisa e oferece o Pix, em vez de ficar carregando.
  const pixInstead = el('button', { type: 'button', class: 'hidden', onclick: () => { clearTimeout(late); toPix(); } }, 'Pagar com Pix');
  const failed = () => { clearTimeout(late); say(d.swap ? 'O formulário do cartão não abriu. Tente de novo em instantes. O cartão atual continua valendo.' : 'O formulário do cartão não abriu. Tente de novo em instantes ou pague com Pix.', true); if (toPix) pixInstead.className = ''; };
  const late = setTimeout(() => failed(), 15000);
  const leave = () => { clearTimeout(late); back(); };
  card.replaceChildren(...[el('h1', {}, d.swap ? 'Trocar cartão' : AUTO && !d.back ? 'Ative a renovação automática' : d.back ? 'Pagar com outro cartão' : 'Pague no cartão'), el('p', { class: 'sub' }, d.swap ? 'Nada é cobrado agora. O novo cartão vale para as próximas renovações.' : `${plan ? `Plano de ${plan} · ` : 'Valor: '}${brl(d.amountCents)}`), d.autoCents ? el('p', { class: 'keepcard' }, `💳 ${brl(d.amountCents)} são cobrados agora e seu acesso renova na hora. Depois, este cartão fica salvo e renova sozinho: ${brl(d.autoCents)} a cada ${d.every}. Você pode desligar no portal quando quiser.`) : null,
    el('div', { id: 'cardBrick' }), msg, pixInstead,
    AUTO && !d.swap && !d.back ? el('button', { class: 'second', type: 'button', onclick: leave }, 'Mudar plano da renovação automática')
      : el('button', { class: 'link', type: 'button', onclick: leave }, d.swap || d.back ? '‹ Voltar' : 'Trocar plano')].filter(Boolean));
  const say = (t, bad) => { msg.className = bad ? 'err' : 'note'; msg.textContent = t; };
  try {
    await loadSdk();
    const mp = new window.MercadoPago(d.publicKey, { locale: 'pt-BR' });
    await mp.bricks().create('cardPayment', 'cardBrick', {
      initialization: { amount: Math.max(0.5, d.amountCents / 100), ...(d.email ? { payer: { email: d.email } } : {}) },
      customization: { visual: { style: window.WAPP_CARD_STYLE, texts: { formSubmit: d.swap ? 'Salvar cartão' : 'Confirmar pagamento' } }, ...(d.swap ? { paymentMethods: { maxInstallments: 1 } } : {}) },
      callbacks: {
        onReady: () => { clearTimeout(late); pixInstead.className = 'hidden'; say(''); },
        onSubmit: async (form, extra) => {
          say(d.swap ? 'Salvando o cartão…' : 'Processando o pagamento…');
          try {
            if (d.swap) { d.saved((await api('/renew-offer/card', { o: q.get('o'), token: form.token, last4: extra?.lastFourDigits })).savedCard); return; }
            const r = await api('/checkout/card', { ref: d.ref, last4: extra?.lastFourDigits, ...form });
            if (r.status === 'approved') { say('Pagamento aprovado. Renovando seu acesso…'); poll(d.ref); return; }
            if (r.status === 'in_process' || r.status === 'pending') { say('Pagamento em análise. Esta tela avisa quando for aprovado.'); poll(d.ref); return; }
            say('O banco recusou. Se o cartão estava bloqueado, desbloqueie e tente de novo, use outro cartão ou volte e pague com Pix.', true);
          } catch (e) { say(e.message, true); }
        },
        onError: () => say('Confira os dados do cartão e tente de novo.', true),
      },
    });
  } catch { failed(); }
}

// Nome curto do plano pelo tempo (os títulos de promoção são frases).
const span = (days) => { const m = Math.round(days / 30.4); return m === 1 ? '1 mês' : m === 12 ? '1 ano' : `${m} meses`; };
const planText = (o) => span(o.days) + (o.bonusDays ? ` + ${o.benefit}` : '');
// Valor por mês nos planos de 3 meses ou mais (conta os meses grátis da promoção).
const perMonth = (o) => { const m = Math.round((o.days + (o.bonusDays || 0)) / 30.4); return m > 1 ? brl(Math.round(o.cents / m)) : ''; };
// Cartão salvo: mostra os dados para a pessoa confirmar, trocar o cartão ou mudar o pagamento.
// Confirmar mantém a cobrança automática na data; nada é cobrado antes disso.
const cardName = (c) => c.masked || 'Cartão salvo';
// pick = plano novo escolhido, ainda não confirmado.
function cardConfirm(d, pick) {
  const c = pick ? { ...d.savedCard, plan: span(pick.days), cents: pick.cents } : d.savedCard; const when = c.next ? day(c.next) : 'na data do vencimento';
  const row = (k, v) => (v ? el('div', { class: 'row' }, el('span', {}, k), el('b', {}, v)) : null);
  const kept = () => card.replaceChildren(el('div', { class: 'ok' }, el('div', { class: 'big' }, '✅'), el('h1', {}, pick ? 'Plano trocado!' : 'Tudo certo!'),
    el('p', { class: 'sub' }, `${c.next ? `Em ${when}` : 'Na data do vencimento'} vamos cobrar ${brl(c.cents)}${pick ? ` do plano de ${c.plan}` : ''} no seu cartão${c.masked ? ` ${c.masked}` : ''} e seu acesso renova sozinho.`)),
  el('button', { type: 'button', onclick: () => { location.href = '/area-cliente/'; } }, 'Abrir portal do cliente'));
  const err = el('p', { class: 'err hidden' });
  const ok = el('button', { type: 'button' }, 'Confirmar com este cartão');
  ok.onclick = async () => {
    if (!pick) { kept(); return; }
    ok.disabled = true; ok.textContent = 'Aguarde…'; err.className = 'err hidden';
    try { d.savedCard = (await api('/renew-offer/plan', { o: q.get('o'), planId: pick.planId })).savedCard; kept(); } catch (e) { err.className = 'err'; err.textContent = e.message; ok.disabled = false; ok.textContent = 'Confirmar com este cartão'; }
  };
  card.replaceChildren(...[el('h1', {}, pick ? 'Confirme o plano novo' : 'Confirme sua renovação'), el('p', { class: 'sub' }, `Acesso: ${d.username}`),
    el('div', { class: 'rows' }, ...[row('Cartão', `💳 ${cardName(c)}`), row('Plano', c.plan), row('Valor', brl(c.cents)), row('Cobrança em', c.next ? when : 'Vencimento')].filter(Boolean)),
    pick ? el('p', { class: 'keepcard' }, 'Nada é cobrado agora. O plano novo começa na data acima e depois renova sozinho neste cartão.') : null,
    err, ok,
    d.publicKey ? el('button', { type: 'button', class: 'second', onclick: () => swapCard(d, () => cardConfirm(d, pick), pick, (m) => { err.className = 'err'; err.textContent = m; }) }, 'Trocar cartão') : null,
    el('button', { class: 'link', type: 'button', onclick: () => choose({ ...d, showAll: true }) }, pick ? 'Escolher outro plano' : 'Trocar plano ou pagar com Pix')].filter(Boolean));
}
// Trocar o cartão. Perto do vencimento (7 dias) já paga com o novo; cobrança longe: só guarda.
async function swapCard(d, back, pick, fail) {
  const c = d.savedCard; const o = pick || d.plans.find((x) => x.planId === c.planId);
  const near = o && c.next && Date.parse(c.next) - Date.now() < 7 * 864e5;
  if (!near) { showCard({ swap: true, amountCents: c.cents, publicKey: d.publicKey, email: d.email, saved: (n) => { d.savedCard = n; back(); } }, back); return; }
  try {
    const r = await api('/renew-offer/order', { o: q.get('o'), planId: o.planId, method: 'card', auto: true });
    await showCard({ ...r, every: span(o.days).replace(/^1 /, ''), back: true }, () => { stopPoll(); back(); }, planText(o));
  } catch (e) { fail(e.message); }
}
function choose(d) {
  if (AUTO) { d.pix = false; if (!d.card) { error('A renovação automática no cartão não está disponível agora. Fale com o suporte.'); return; } }
  if (d.savedCard && !d.promos.length && !d.showAll) { cardConfirm(d); return; }
  let saved = d.savedCard;
  let method = d.showAll ? 'card' : ['card', 'pix'].includes(q.get('m')) ? q.get('m') : d.method;
  if (!d.card) method = 'pix'; if (!d.pix) method = 'card';
  const all = [...d.promos, ...d.plans];
  const want = q.get('p');
  let sel = all.find((o) => String(o.planId) === want) || d.promos[0] || all.find((o) => o.planId === (saved?.planId || d.currentPlanId)) || all[0];
  if (!sel) { error('Nenhum plano disponível agora.'); return; }
  // Quem usa plano de 3 meses ou mais vai direto com o plano dele; o mensal vê todos os planos.
  let locked = !d.showAll && !d.promos.length && !d.hadPromo && !want && sel.planId === d.currentPlanId && sel.days >= 85;
  const cpf = el('input', { class: 'cpf', inputmode: 'numeric', placeholder: 'CPF (para gerar o Pix)' });
  const err = el('p', { class: 'err hidden' });
  const go = el('button', { type: 'button' });
  const change = () => { stopPoll(); go.disabled = false; locked = false; view(); };
  const same = () => method === 'card' && saved && sel.sameCard; // usa o cartão salvo, sem digitar
  const view = () => {
    const opt = (o) => el('button', { type: 'button', class: `opt${o.coupon ? ' promo' : ''}${o === sel ? ' on' : ''}`, onclick: () => { sel = o; view(); } },
      o.benefit ? el('span', { class: 'tag' }, o.benefit.toUpperCase()) : null, el('b', {}, o.title),
      o.oldCents > o.cents ? el('span', { class: 'was' }, el('s', {}, brl(o.oldCents)), el('span', { class: 'off' }, `-${Math.round((1 - o.cents / o.oldCents) * 100)}%`)) : null,
      el('span', { class: 'line' }, el('span', { class: 'p' }, brl(o.cents)), perMonth(o) ? el('span', { class: 'pm' }, `Você paga ${perMonth(o)} por mês`) : null));
    go.textContent = same() ? `Continuar com o cartão ${saved.masked || 'salvo'}` : method === 'card' ? `Pagar ${brl(sel.cents)} no cartão` : `Pagar ${brl(sel.cents)} com Pix`;
    const pay = (k, t) => el('button', { type: 'button', class: `pay${method === k ? ' on' : ''}`, onclick: () => { method = k; view(); } }, t);
    card.replaceChildren(...[
      el('h1', {}, AUTO ? 'Ative a renovação automática' : d.isTrial ? 'Assine sua Wapp TV' : 'Renove sua Wapp TV'),
      el('p', { class: 'sub' }, `Acesso: ${d.username}${d.expDate ? ` · ${d.expired ? 'venceu' : 'vence'} em ${day(d.expDate)}` : ''}`),
      AUTO ? el('p', { class: 'keepcard' }, `💳 Você paga agora e o cartão fica salvo: a cada ${span(sel.days).replace(/^1 /, '')}, ele renova sozinho.${!d.expired && d.expDate ? ' Os dias que você ainda tem são somados.' : ''} Dá para desligar no portal quando quiser.`) : null,
      d.refused && !d.promos.length ? el('p', { class: 'warn' }, `O banco recusou seu cartão${d.refused.masked ? ` ${d.refused.masked}` : ''}. Já liberou no app do banco? Tente de novo com o mesmo cartão. Se preferir, use outro cartão ou o Pix.`) : null,
      d.promos.length ? el('p', { class: 'warn' }, `Promoção só sua, válida até ${day(d.promoUntil)}.`) : d.hadPromo ? el('p', { class: 'warn' }, d.promoUsed ? 'Você já usou esta promoção. Os preços abaixo são os normais.' : 'O prazo desta promoção terminou. Os preços abaixo são os normais.') : null,
      ...d.promos.map(opt), locked ? el('p', { class: 'note' }, 'Seu plano:') : null, d.promos.length && d.plans.length ? el('p', { class: 'note' }, 'Outros planos, sem promoção:') : null, ...(locked ? [sel] : d.plans).map(opt),
      d.pix && d.card ? el('div', { class: 'pays' }, pay('pix', 'Pix'), pay('card', saved?.masked ? `💳 ${saved.masked}` : '💳 Cartão')) : null,
      method === 'card' && saved && !sel.sameCard ? el('p', { class: 'note' }, `Neste plano o banco pede para digitar o cartão uma vez. Depois ele fica salvo e só cobra a cada ${span(sel.days).replace(/^1 /, '')}.`) : null,
      method === 'pix' && d.needCpf ? cpf : null, err, go,
      same() && d.publicKey ? el('button', { type: 'button', class: 'second', onclick: () => swapCard(d, () => { saved = d.savedCard; view(); }, sel, (m) => { err.className = 'err'; err.textContent = m; }) }, 'Trocar cartão') : null,
      locked ? el('button', { class: 'link', type: 'button', onclick: change }, 'Trocar plano') : null].filter(Boolean));
  };
  go.onclick = async () => {
    if (same()) { cardConfirm(d, sel.planId === saved.planId ? null : sel); return; }
    err.className = 'err hidden'; go.disabled = true; const old = go.textContent; go.textContent = 'Aguarde…';
    try {
      const r = await api('/renew-offer/order', { o: q.get('o'), planId: sel.planId, coupon: sel.coupon || undefined, method, auto: AUTO && method === 'card' ? true : undefined, cpf: cpf.value.trim() || undefined });
      if (method === 'card') await showCard({ ...r, every: span(sel.days).replace(/^1 /, '') }, change, planText(sel), d.pix ? () => { stopPoll(); method = 'pix'; go.disabled = false; view(); if (!d.needCpf) go.click(); } : null); else showPix(r, change, planText(sel));
    } catch (e) { err.className = 'err'; err.textContent = e.message; go.textContent = old; }
    go.disabled = false;
  };
  view();
  // Botão "Pix" ou "Cartão" do e-mail com o plano já definido: abre direto o pagamento.
  // Ativar a renovação automática: vai direto digitar o cartão, no plano que a pessoa já usa.
  if (AUTO) { if (!d.showAll && !saved && sel.planId === d.currentPlanId) go.click(); return; }
  const known = d.showAll ? false : want ? String(sel.planId) === want : d.promos.length ? d.promos.length === 1 : locked;
  if (q.get('m') === method && known && !(d.hadPromo && !d.promos.length) && !(method === 'pix' && d.needCpf)) go.click();
}

(async () => {
  try {
    if (q.get('o')) choose(await api(`/renew-offer?o=${encodeURIComponent(q.get('o'))}`));
    else if (q.get('ref')) {
      const d = await api(`/renew-pix?ref=${encodeURIComponent(q.get('ref'))}`);
      if (d.paid) done(d.planName); else showPix({ ref: q.get('ref'), amountCents: d.amountCents, qrBase64: d.qrBase64, qrCode: d.copiaCola });
    } else error('Link inválido.');
  } catch (e) { error(e.message); }
})();
