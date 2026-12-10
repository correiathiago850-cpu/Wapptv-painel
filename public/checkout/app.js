// Checkout público (esboço). Passo 1: escolher plano. Passo 2: dados + pagamento.
const view = document.getElementById('view');
const subtitle = document.getElementById('subtitle');

const money = (c) => 'R$ ' + (c / 100).toFixed(2).replace('.', ',');
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (v != null) n.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null) n.append(kid.nodeType ? kid : document.createTextNode(kid));
  return n;
};
const CHECK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>';
const PIX = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4 12l8 9 8-9z"/></svg>';
const CARD = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/></svg>';
const LOCK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

async function loadPlans() {
  view.replaceChildren(el('p', { class: 'trust' }, 'Carregando planos…'));
  try {
    const r = await fetch('/api/portal/public-plans').then((x) => x.json());
    const plans = r.items || [];
    if (!plans.length) { view.replaceChildren(el('p', { class: 'trust' }, 'Nenhum plano disponível no momento.')); return; }
    renderPlans(plans);
  } catch {
    view.replaceChildren(el('p', { class: 'trust' }, 'Não foi possível carregar os planos.'));
  }
}

function renderPlans(plans) {
  subtitle.textContent = 'Escolha seu plano e comece a assistir';
  const paid = plans.filter((p) => !p.isTest);
  const tests = plans.filter((p) => p.isTest);

  const grid = el('div', { class: 'grid' });
  for (const p of paid) {
    const feats = (p.features || []).map((f) => el('li', {}, el('span', { html: CHECK }), f));
    grid.append(el('div', { class: 'plan' + (p.badge ? ' pop' : '') },
      p.badge ? el('span', { class: 'badge' }, p.badge) : null,
      el('h3', {}, p.name),
      el('div', { class: 'price' }, el('b', {}, money(p.priceCents)), el('span', {}, `/ ${p.days} dias`)),
      el('div', { class: 'screens' }, el('span', { html: CHECK }), `${p.screens} ${p.screens > 1 ? 'telas' : 'tela'} inclusa${p.screens > 1 ? 's' : ''}`),
      el('ul', {}, ...feats),
      el('button', { class: 'btn btn-green btn-block', onclick: () => renderCheckout(p) }, 'Assinar')));
  }

  view.replaceChildren(grid);

  // Notificação no rodapé, no estilo da faixa de teste (desliza ao abrir).
  removeTestToast();
  if (tests.length) {
    const t = tests[0];
    const toast = el('div', { class: 'test-toast' },
      el('div', { class: 'tt-info' },
        el('div', { class: 'tt-title' }, 'Prefere experimentar antes?'),
        el('div', { class: 'tt-sub' }, `Faça um teste de ${t.days} ${t.days > 1 ? 'dias' : 'dia'} por ${money(t.priceCents)}`)),
      el('button', { class: 'btn btn-dark', onclick: () => renderCheckout(t) }, 'Fazer teste'),
      el('button', { class: 'test-toast-x', 'aria-label': 'Fechar', onclick: removeTestToast }, '✕'));
    document.body.append(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
  }
}

function removeTestToast() { document.querySelector('.test-toast')?.remove(); }

function renderCheckout(plan) {
  removeTestToast();
  subtitle.textContent = 'Finalize sua assinatura';
  let method = 'pix';

  const name = el('input', { class: 'input', placeholder: 'Seu nome completo' });
  const email = el('input', { class: 'input', type: 'email', placeholder: 'voce@email.com' });
  const phone = el('input', { class: 'input', inputmode: 'tel', placeholder: '(85) 9 9999-9999' });

  const methodBox = el('div', { class: 'method-box' });
  const payPix = el('div', { class: 'pay sel', onclick: () => setMethod('pix') }, el('span', { html: PIX }), 'PIX', el('small', {}, 'Aprovação na hora'));
  const payCard = el('div', { class: 'pay', onclick: () => setMethod('card') }, el('span', { html: CARD }), 'Cartão', el('small', {}, 'Renova sozinho'));

  function setMethod(m) {
    method = m;
    payPix.classList.toggle('sel', m === 'pix');
    payCard.classList.toggle('sel', m === 'card');
    // Com o Checkout Pro, o pagamento é finalizado no ambiente seguro do Mercado Pago
    // (PIX, cartão ou boleto). Não pedimos dados de cartão aqui.
    const txt = m === 'pix'
      ? 'Ao finalizar, você vai para o ambiente seguro do Mercado Pago e paga com PIX na hora (aprovação imediata).'
      : 'Ao finalizar, você vai para o ambiente seguro do Mercado Pago e paga com cartão (pode parcelar).';
    methodBox.replaceChildren(el('div', {}, txt));
  }
  setMethod('pix');

  // Cupom de desconto
  let finalCents = plan.priceCents;
  const priceEl = el('div', { class: 's-price' }, money(plan.priceCents));
  const couponInput = el('input', { class: 'input', placeholder: 'Tem um cupom?' });
  const couponMsg = el('div', { class: 'coupon-msg' });
  const applyCoupon = async () => {
    const code = couponInput.value.trim();
    if (!code) return;
    couponMsg.className = 'coupon-msg'; couponMsg.textContent = 'Validando…';
    try {
      const r = await fetch(`/api/portal/validate-coupon?code=${encodeURIComponent(code)}&priceCents=${plan.priceCents}`).then((x) => x.json());
      if (r.valid) {
        finalCents = r.finalCents;
        couponMsg.className = 'coupon-msg ok'; couponMsg.textContent = `✓ ${r.label} aplicado`;
        priceEl.replaceChildren(el('span', { class: 'old-price' }, money(plan.priceCents)), el('span', {}, money(finalCents)));
      } else {
        finalCents = plan.priceCents;
        couponMsg.className = 'coupon-msg err'; couponMsg.textContent = r.message || 'Cupom inválido.';
        priceEl.replaceChildren(document.createTextNode(money(plan.priceCents)));
      }
    } catch { couponMsg.className = 'coupon-msg err'; couponMsg.textContent = 'Erro ao validar o cupom.'; }
  };
  const couponPanel = el('div', { class: 'panel' },
    el('h4', {}, 'Cupom de desconto'),
    el('div', { class: 'coupon-row' }, couponInput, el('button', { class: 'btn btn-dark', onclick: applyCoupon }, 'Aplicar')),
    couponMsg);

  // Código de indicação (desconto para quem foi indicado). Preenche sozinho pelo link ?ref=.
  const refParam = (new URLSearchParams(location.search).get('ref') || '').toUpperCase();
  const refInput = el('input', { class: 'input', placeholder: 'Código de indicação' });
  if (refParam) refInput.value = refParam;
  const refMsg = el('div', { class: 'coupon-msg' });
  const applyRef = async () => {
    const code = refInput.value.trim();
    if (!code) return;
    refMsg.className = 'coupon-msg'; refMsg.textContent = 'Validando…';
    try {
      const r = await fetch(`/api/portal/validate-referral?code=${encodeURIComponent(code)}&priceCents=${plan.priceCents}&days=${plan.days}`).then((x) => x.json());
      if (r.valid) {
        finalCents = r.finalCents;
        refMsg.className = 'coupon-msg ok'; refMsg.textContent = `✓ ${r.label} aplicado`;
        priceEl.replaceChildren(el('span', { class: 'old-price' }, money(plan.priceCents)), el('span', {}, money(finalCents)));
      } else {
        finalCents = plan.priceCents;
        refMsg.className = 'coupon-msg err'; refMsg.textContent = r.reason || 'Código de indicação inválido.';
        priceEl.replaceChildren(document.createTextNode(money(plan.priceCents)));
      }
    } catch { refMsg.className = 'coupon-msg err'; refMsg.textContent = 'Erro ao validar o código.'; }
  };
  const refPanel = el('div', { class: 'panel' },
    el('h4', {}, 'Código de indicação'),
    el('div', { class: 'coupon-row' }, refInput, el('button', { class: 'btn btn-dark', onclick: applyRef }, 'Aplicar')),
    refMsg);
  if (refParam) applyRef();

  const finalize = el('button', { class: 'btn btn-green btn-block' }, 'Finalizar pagamento');
  finalize.addEventListener('click', async () => {
    if (!name.value.trim() || !email.value.trim()) { alert('Preencha seu nome e e-mail para continuar.'); return; }
    finalize.disabled = true; finalize.textContent = 'Abrindo o pagamento…';
    try {
      const r = await fetch('/api/portal/checkout/create', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' },
        body: JSON.stringify({ planId: plan.id, name: name.value.trim(), email: email.value.trim(), whatsapp: phone.value.trim() || undefined, coupon: couponInput.value.trim() || undefined, ref: refInput.value.trim() || undefined }),
      }).then((x) => x.json());
      if (r.initPoint) { location.href = r.initPoint; return; }
      alert(r.error || 'Não foi possível iniciar o pagamento agora. Tente de novo em instantes.');
    } catch { alert('Erro ao iniciar o pagamento. Verifique sua conexão e tente de novo.'); }
    finalize.disabled = false; finalize.textContent = 'Finalizar pagamento';
  });

  view.replaceChildren(el('div', { class: 'co' },
    el('button', { class: 'back', onclick: loadPlans }, '‹ Trocar plano'),
    el('div', { class: 'summary' },
      el('div', {}, el('div', { class: 's-name' }, plan.name), el('div', { class: 's-sub' }, `${plan.days} dias de acesso · ${plan.screens} ${plan.screens > 1 ? 'telas' : 'tela'}`)),
      priceEl),
    el('div', { class: 'panel' },
      el('h4', {}, 'Seus dados'),
      el('div', { class: 'field' }, el('label', {}, 'Nome'), name),
      el('div', { class: 'field' }, el('label', {}, 'E-mail'), email),
      el('div', { class: 'field' }, el('label', {}, 'WhatsApp'), phone)),
    couponPanel,
    refPanel,
    el('div', { class: 'panel' },
      el('h4', {}, 'Forma de pagamento'),
      el('div', { class: 'pays' }, payPix, payCard),
      methodBox),
    finalize,
    el('p', { class: 'trust' }, el('span', { html: LOCK }), 'Pagamento seguro • seus dados ficam protegidos')));
}

loadPlans();
