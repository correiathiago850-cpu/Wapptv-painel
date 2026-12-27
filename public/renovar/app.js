// Página de renovação aberta pelos botões dos e-mails.
//   ?o=TOKEN  link pessoal: escolhe o plano/promoção e paga no Pix ou no cartão
//   ?ref=REF  links antigos: só mostra o Pix daquele pedido
const card = document.getElementById('card');
const q = new URLSearchParams(location.search);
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
  const failed = () => { clearTimeout(late); say('O formulário do cartão não abriu. Tente de novo em instantes ou pague com Pix.', true); if (toPix) pixInstead.className = ''; };
  const late = setTimeout(() => failed(), 15000);
  const leave = () => { clearTimeout(late); back(); };
  card.replaceChildren(el('h1', {}, 'Pague no cartão'), el('p', { class: 'sub' }, `${plan ? `Plano de ${plan} · ` : 'Valor: '}${brl(d.amountCents)}`), el('div', { id: 'cardBrick' }), msg, pixInstead,
    el('button', { class: 'link', type: 'button', onclick: leave }, 'Trocar plano'));
  const say = (t, bad) => { msg.className = bad ? 'err' : 'note'; msg.textContent = t; };
  try {
    await loadSdk();
    const mp = new window.MercadoPago(d.publicKey, { locale: 'pt-BR' });
    await mp.bricks().create('cardPayment', 'cardBrick', {
      initialization: { amount: Math.max(0.5, d.amountCents / 100), ...(d.email ? { payer: { email: d.email } } : {}) },
      callbacks: {
        onReady: () => { clearTimeout(late); pixInstead.className = 'hidden'; say(''); },
        onSubmit: async (form) => {
          say('Processando o pagamento…');
          try {
            const r = await api('/checkout/card', { ref: d.ref, ...form });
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

// Valor por mês nos planos de 3 meses ou mais (conta os meses grátis da promoção).
const perMonth = (o) => { const m = Math.round((o.days + (o.bonusDays || 0)) / 30.4); return m > 1 ? brl(Math.round(o.cents / m)) : ''; };
// Cartão salvo renovando sozinho: avisa antes, para ninguém pagar nem digitar o cartão à toa.
function cardAlready(d) {
  const c = d.savedCard;
  card.replaceChildren(el('div', { class: 'ok' }, el('div', { class: 'big' }, '💳'), el('h1', {}, 'Você não precisa pagar agora'),
    el('p', { class: 'sub' }, `Seu cartão ${c.masked || 'salvo'} já renova sozinho${c.next ? ` em ${day(c.next)}` : ''}.`)),
  el('button', { type: 'button', onclick: () => { location.href = '/area-cliente/'; } }, 'Abrir portal do cliente'),
  el('button', { class: 'link', type: 'button', onclick: () => choose({ ...d, savedCard: null, showAll: true }) }, 'Trocar plano ou pagar de outra forma'));
}
function choose(d) {
  if (d.savedCard && !d.promos.length) { cardAlready(d); return; }
  let method = ['card', 'pix'].includes(q.get('m')) ? q.get('m') : d.method;
  if (!d.card) method = 'pix'; if (!d.pix) method = 'card';
  const all = [...d.promos, ...d.plans];
  const want = q.get('p');
  let sel = all.find((o) => String(o.planId) === want) || d.promos[0] || all.find((o) => o.planId === d.currentPlanId) || all[0];
  if (!sel) { error('Nenhum plano disponível agora.'); return; }
  // Quem usa plano de 3 meses ou mais vai direto com o plano dele; o mensal vê todos os planos.
  let locked = !d.showAll && !d.promos.length && !d.hadPromo && !want && sel.planId === d.currentPlanId && sel.days >= 85;
  const cpf = el('input', { class: 'cpf', inputmode: 'numeric', placeholder: 'CPF (para gerar o Pix)' });
  const err = el('p', { class: 'err hidden' });
  const go = el('button', { type: 'button' });
  const change = () => { stopPoll(); go.disabled = false; locked = false; view(); };
  const view = () => {
    const opt = (o) => el('button', { type: 'button', class: `opt${o.coupon ? ' promo' : ''}${o === sel ? ' on' : ''}`, onclick: () => { sel = o; view(); } },
      o.benefit ? el('span', { class: 'tag' }, o.benefit.toUpperCase()) : null, el('b', {}, o.title),
      o.oldCents > o.cents ? el('span', { class: 'was' }, el('s', {}, brl(o.oldCents)), el('span', { class: 'off' }, `-${Math.round((1 - o.cents / o.oldCents) * 100)}%`)) : null,
      el('span', { class: 'line' }, el('span', { class: 'p' }, brl(o.cents)), perMonth(o) ? el('span', { class: 'pm' }, `Você paga ${perMonth(o)} por mês`) : null));
    go.textContent = method === 'card' ? `Pagar ${brl(sel.cents)} no cartão` : `Pagar ${brl(sel.cents)} com Pix`;
    const pay = (k, t) => el('button', { type: 'button', class: `pay${method === k ? ' on' : ''}`, onclick: () => { method = k; view(); } }, t);
    card.replaceChildren(...[
      el('h1', {}, 'Renove sua Wapp TV'),
      el('p', { class: 'sub' }, `Acesso: ${d.username}${d.expDate ? ` · ${d.expired ? 'venceu' : 'vence'} em ${day(d.expDate)}` : ''}`),
      d.promos.length ? el('p', { class: 'warn' }, `Promoção só sua, válida até ${day(d.promoUntil)}.`) : d.hadPromo ? el('p', { class: 'warn' }, d.promoUsed ? 'Você já usou esta promoção. Os preços abaixo são os normais.' : 'O prazo desta promoção terminou. Os preços abaixo são os normais.') : null,
      ...d.promos.map(opt), locked ? el('p', { class: 'note' }, 'Seu plano:') : null, d.promos.length && d.plans.length ? el('p', { class: 'note' }, 'Outros planos, sem promoção:') : null, ...(locked ? [sel] : d.plans).map(opt),
      d.pix && d.card ? el('div', { class: 'pays' }, pay('pix', 'Pix'), pay('card', '💳 Cartão')) : null,
      method === 'pix' && d.needCpf ? cpf : null, err, go,
      locked ? el('button', { class: 'link', type: 'button', onclick: change }, 'Trocar plano') : null].filter(Boolean));
  };
  go.onclick = async () => {
    err.className = 'err hidden'; go.disabled = true; const old = go.textContent; go.textContent = 'Aguarde…';
    try {
      const r = await api('/renew-offer/order', { o: q.get('o'), planId: sel.planId, coupon: sel.coupon || undefined, method, cpf: cpf.value.trim() || undefined });
      if (method === 'card') await showCard(r, change, sel.title, d.pix ? () => { stopPoll(); method = 'pix'; go.disabled = false; view(); if (!d.needCpf) go.click(); } : null); else showPix(r, change, sel.title);
    } catch (e) { err.className = 'err'; err.textContent = e.message; go.textContent = old; }
    go.disabled = false;
  };
  view();
  // Botão "Pix" ou "Cartão" do e-mail com o plano já definido: abre direto o pagamento.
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
