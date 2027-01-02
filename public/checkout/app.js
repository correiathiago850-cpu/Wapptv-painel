// Checkout público (esboço). Passo 1: escolher plano. Passo 2: dados + pagamento.
import { parsePhone, maskPhone } from '/assets/phone.js';
import { getRef, changeRef } from '/assets/ref.js';
const view = document.getElementById('view');
const subtitle = document.getElementById('subtitle');

const money = (c) => 'R$ ' + (c / 100).toFixed(2).replace('.', ',');

// Carrega o SDK do Mercado Pago sob demanda (mesmo se a tag do HTML estiver velha).
function loadMpSdk() {
  return new Promise((resolve, reject) => {
    if (window.MercadoPago) return resolve();
    let s = document.getElementById('mp-sdk');
    if (!s) { s = document.createElement('script'); s.id = 'mp-sdk'; s.src = 'https://sdk.mercadopago.com/js/v2'; document.head.append(s); }
    s.addEventListener('load', () => (window.MercadoPago ? resolve() : reject(new Error('sdk'))));
    s.addEventListener('error', () => reject(new Error('sdk')));
    setTimeout(() => (window.MercadoPago ? resolve() : reject(new Error('timeout'))), 8000);
  });
}
// O banner amarelo "Pagamento seguro..." só faz sentido onde há pagamento.
function setDemoBanner(show) { const d = document.getElementById('demoBanner'); if (d) d.style.display = show ? '' : 'none'; }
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
const TV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="7" width="20" height="13" rx="2"/><path d="m7 3 5 4 5-4"/></svg>';
const PLAY_SM = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
const BALL_SM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18"/></svg>';

// Celular (vetor leve) com cara de app de streaming: barra de topo com busca e perfil,
// um destaque grande com botão "assistir", fileiras de pôsteres com play e menu embaixo.
const PHONE_SVG = `<svg viewBox="0 0 150 300" xmlns="http://www.w3.org/2000/svg">
<defs>
<linearGradient id="pf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4338ca"/><stop offset="55%" stop-color="#9333ea"/><stop offset="1" stop-color="#db2777"/></linearGradient>
<linearGradient id="fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".55"/></linearGradient>
<linearGradient id="t1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e11d48"/><stop offset="1" stop-color="#fb923c"/></linearGradient>
<linearGradient id="t2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0891b2"/><stop offset="1" stop-color="#22d3ee"/></linearGradient>
<linearGradient id="t3" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b45309"/><stop offset="1" stop-color="#facc15"/></linearGradient>
<linearGradient id="t4" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6d28d9"/><stop offset="1" stop-color="#ec4899"/></linearGradient>
<linearGradient id="t5" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#047857"/><stop offset="1" stop-color="#34d399"/></linearGradient>
<linearGradient id="t6" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1d4ed8"/><stop offset="1" stop-color="#60a5fa"/></linearGradient>
</defs>
<rect x="4" y="4" width="142" height="292" rx="24" fill="#05070e" stroke="#243452" stroke-width="2"/>
<rect x="11" y="14" width="128" height="272" rx="16" fill="#0b1324"/>
<rect x="60" y="19" width="30" height="4" rx="2" fill="#1b2740"/>
<text x="17" y="42" font-family="Segoe UI,Arial" font-size="13" font-weight="800" fill="#ffffff">wapp<tspan fill="#22c55e"> tv</tspan></text>
<circle cx="116" cy="37" r="6.5" fill="none" stroke="#5b6b8c" stroke-width="1.6"/><line x1="120.5" y1="41.5" x2="124" y2="45" stroke="#5b6b8c" stroke-width="1.6" stroke-linecap="round"/>
<circle cx="132" cy="37" r="7" fill="#22c55e" fill-opacity=".85"/>
<rect x="17" y="50" width="116" height="66" rx="9" fill="url(#pf)"/>
<rect x="17" y="50" width="116" height="66" rx="9" fill="url(#fade)"/>
<rect x="25" y="92" width="48" height="16" rx="8" fill="#ffffff"/><path d="M33 96l6 4-6 4z" fill="#0b1324"/><rect x="43" y="98" width="22" height="4" rx="2" fill="#0b1324" fill-opacity=".8"/>
<rect x="82" y="94" width="42" height="14" rx="7" fill="#ffffff" fill-opacity=".18" stroke="#ffffff" stroke-opacity=".4"/>
<rect x="25" y="58" width="52" height="6" rx="3" fill="#ffffff" fill-opacity=".9"/>
<rect x="25" y="68" width="34" height="4" rx="2" fill="#ffffff" fill-opacity=".55"/>
<rect x="17" y="124" width="42" height="6" rx="3" fill="#dbe6fb"/>
<g><rect x="17" y="135" width="35" height="50" rx="7" fill="url(#t1)"/><rect x="17" y="135" width="35" height="50" rx="7" fill="url(#fade)"/><circle cx="26" cy="177" r="5.5" fill="#fff" fill-opacity=".9"/><path d="M24 174.5l4 2.5-4 2.5z" fill="#0b1324"/></g>
<g><rect x="57" y="135" width="35" height="50" rx="7" fill="url(#t2)"/><rect x="57" y="135" width="35" height="50" rx="7" fill="url(#fade)"/><circle cx="66" cy="177" r="5.5" fill="#fff" fill-opacity=".9"/><path d="M64 174.5l4 2.5-4 2.5z" fill="#0b1324"/></g>
<g><rect x="97" y="135" width="35" height="50" rx="7" fill="url(#t3)"/><rect x="97" y="135" width="35" height="50" rx="7" fill="url(#fade)"/><circle cx="106" cy="177" r="5.5" fill="#fff" fill-opacity=".9"/><path d="M104 174.5l4 2.5-4 2.5z" fill="#0b1324"/></g>
<rect x="17" y="196" width="56" height="6" rx="3" fill="#dbe6fb"/>
<g><rect x="17" y="207" width="35" height="50" rx="7" fill="url(#t4)"/><rect x="17" y="207" width="35" height="50" rx="7" fill="url(#fade)"/><circle cx="26" cy="249" r="5.5" fill="#fff" fill-opacity=".9"/><path d="M24 246.5l4 2.5-4 2.5z" fill="#0b1324"/></g>
<g><rect x="57" y="207" width="35" height="50" rx="7" fill="url(#t5)"/><rect x="57" y="207" width="35" height="50" rx="7" fill="url(#fade)"/><circle cx="66" cy="249" r="5.5" fill="#fff" fill-opacity=".9"/><path d="M64 246.5l4 2.5-4 2.5z" fill="#0b1324"/></g>
<g><rect x="97" y="207" width="35" height="50" rx="7" fill="url(#t6)"/><rect x="97" y="207" width="35" height="50" rx="7" fill="url(#fade)"/><circle cx="106" cy="249" r="5.5" fill="#fff" fill-opacity=".9"/><path d="M104 246.5l4 2.5-4 2.5z" fill="#0b1324"/></g>
<rect x="11" y="267" width="128" height="19" fill="#070b16"/>
<path d="M29 277l5-4 5 4v4h-10z" fill="none" stroke="#22c55e" stroke-width="1.6" stroke-linejoin="round"/>
<circle cx="63" cy="277" r="4" fill="none" stroke="#5b6b8c" stroke-width="1.6"/><line x1="66" y1="280" x2="68.5" y2="282.5" stroke="#5b6b8c" stroke-width="1.6" stroke-linecap="round"/>
<rect x="88" y="273" width="12" height="8" rx="1.5" fill="none" stroke="#5b6b8c" stroke-width="1.6"/><path d="M91 270l3 3 3-3" fill="none" stroke="#5b6b8c" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="121" cy="275" r="3" fill="none" stroke="#5b6b8c" stroke-width="1.6"/><path d="M116 282c1-3 9-3 10 0" fill="none" stroke="#5b6b8c" stroke-width="1.6" stroke-linecap="round"/>
</svg>`;

// Apps de streaming como REFERÊNCIA (só o nome em texto + bolinha de cor — não são os
// logos reais, por causa de direito de marca). Mostra o tipo de conteúdo disponível.
const REF_APPS = [
  { name: 'Netflix', dot: '#e50914' },
  { name: 'Globoplay', dot: '#ff5a1f' },
  { name: 'Prime Vídeo', dot: '#1aa7e0' },
  { name: 'HBO Max', dot: '#8b5cf6' },
  { name: 'Disney+', dot: '#113ccf' },
];

// Card "gift" com as cores do app: título + apps de referência + celular de lado.
// Usado no pagamento e no teste grátis (textos personalizáveis por `opts`).
function heroStrip(plan, opts = {}) {
  const dur = plan.isTest ? '4 horas' : `${plan.days} dias`;
  const eyebrow = opts.eyebrow || 'Acesso completo';
  const title = opts.title || plan.name;
  const sub = opts.sub || `${dur} · ${plan.screens} ${plan.screens > 1 ? 'telas' : 'tela'} · Full HD e 4K`;
  const chip = (ic, t) => `<span class="hero-chip">${ic}<span>${t}</span></span>`;
  const appv = (a) => `<span class="hero-appv"><i style="background:${a.dot}"></i>${a.name}</span>`;
  return el('div', { class: 'hero-strip', html: `
    <div class="hero-left">
      <div class="hero-eyebrow">${CHECK} ${eyebrow}</div>
      <div class="hero-title">${title}</div>
      <div class="hero-sub">${sub}</div>
      <div class="hero-chips">${chip(PLAY_SM, 'Filmes')}${chip(PLAY_SM, 'Séries')}${chip(TV, 'Canais ao vivo')}${chip(BALL_SM, 'Esportes')}</div>
    </div>
    <div class="hero-apps-col"><span class="al">Conteúdos de</span>${REF_APPS.map(appv).join('')}</div>
    <div class="hero-phone">${PHONE_SVG}</div>` });
}

// Vitrine DENTRO de cada plano (estilo do detalhe, mais baixa): nome do plano,
// texto do plano, tags, streamings e o celular com o app.
function planShowcase(p) {
  const appv = (a) => `<span class="hero-appv"><i style="background:${a.dot}"></i>${a.name}</span>`;
  const sub = `${p.days} dias · ${p.screens} ${p.screens > 1 ? 'telas' : 'tela'} · Full HD e 4K`;
  const chip = (ic, t) => `<span class="hero-chip">${ic}<span>${t}</span></span>`;
  return el('div', { class: 'hero-strip plan-show', html: `
    ${p.badge ? `<span class="ps-badge">${p.badge}</span>` : ''}
    <div class="hero-left">
      <div class="hero-eyebrow">${CHECK} ${p.name}</div>
      <div class="hero-sub">${sub}</div>
      <div class="hero-chips">${chip(PLAY_SM, 'Filmes')}${chip(PLAY_SM, 'Séries')}${chip(TV, 'Canais ao vivo')}${chip(BALL_SM, 'Esportes')}</div>
    </div>
    <div class="hero-apps-col"><span class="al">Conteúdos de</span>${REF_APPS.map(appv).join('')}</div>
    <div class="hero-phone">${PHONE_SVG}</div>` });
}

// Guarda o PIX em andamento para sobreviver a um recarregamento da página.
const PIX_PENDING = 'wapptv_pix_pendente';
function savePixPending(r) { try { sessionStorage.setItem(PIX_PENDING, JSON.stringify({ acesso: ACESSO, ref: r.ref, qrBase64: r.qrBase64 || '', qrCode: r.qrCode || '', amountCents: r.amountCents })); } catch { /* ignora */ } }
function clearPixPending() { try { sessionStorage.removeItem(PIX_PENDING); } catch { /* ignora */ } }
function getPixPending() { try { return JSON.parse(sessionStorage.getItem(PIX_PENDING) || 'null'); } catch { return null; } }

// Guarda a TELA DE ACESSO no aparelho por 24 horas: a pessoa pode fechar a aba, abrir o
// e-mail ou trocar de aplicativo e, ao voltar, os dados continuam aqui.
const ACCESS_DONE = 'wapptv_acesso_liberado';
const ACCESS_HOURS = 24;
function saveAccess(d) { try { localStorage.setItem(ACCESS_DONE, JSON.stringify({ credentials: d.credentials || {}, type: d.type || '', ref: d.ref || '', at: d.at || Date.now() })); } catch { /* ignora */ } }
function clearAccess() { try { localStorage.removeItem(ACCESS_DONE); } catch { /* ignora */ } }
function getAccess() {
  try {
    const d = JSON.parse(localStorage.getItem(ACCESS_DONE) || 'null');
    if (d && d.credentials?.username && Date.now() - d.at < ACCESS_HOURS * 36e5) return d;
    if (d) clearAccess();
  } catch { /* ignora */ }
  return null;
}
// Faixa no topo dos planos para voltar aos dados de acesso.
const accessBar = el('div', { class: 'access-bar', style: 'display:none' });
// Logado: o pagamento ativa (teste) ou renova (cliente) ESTE acesso. A faixa deixa isso claro.
// Link de pagamento de um acesso (/pagar/CODIGO): tudo nesta página paga aquele acesso.
const ACESSO = new URLSearchParams(location.search).get('acesso') || '';
const whoAmI = () => fetch(`/api/portal/checkout/me${ACESSO ? `?acesso=${encodeURIComponent(ACESSO)}` : ''}`, { cache: 'no-store' }).then((x) => x.json()).catch(() => ({ logged: false }));
let me = { logged: false };
// Fez o teste com indicação: o mesmo código continua valendo na assinatura, mesmo em outro
// navegador. Se a pessoa apagou o código, respeita.
let refCleared = false;
const useTrialRef = (code) => { if (!code || getRef() || refCleared) return false; changeRef(code); return true; };
// Chegou pelo QR code da TV: explica o que acontece com a TV depois de pagar. Fica também na tela de pagamento.
const tvBar = el('div', { class: 'tv-bar', style: 'display:none', role: 'status' });
function showTvBar() {
  if (me.tv) tvBar.replaceChildren(el('b', {}, '📺 Pagamento da sua TV'), el('span', {}, ...(me.tv === 'same'
    ? ['Assim que o pagamento for aprovado, sua TV é liberada sozinha, com o mesmo usuário: ', el('b', {}, me.username), '. Não precisa digitar nada.']
    : ['Assim que o pagamento for aprovado, sua TV entra sozinha. Deixe-a na tela do QR Code.'])));
  tvBar.style.display = me.tv ? '' : 'none';
}
async function showAccessBar(on) {
  accessBar.style.display = 'none';
  if (!on) { accessBar.dataset.on = ''; return; }
  accessBar.dataset.on = '1';
  me = await whoAmI();
  showTvBar();
  useTrialRef(me.trialRef);
  if (!accessBar.dataset.on) return; // já saiu da tela dos planos
  const d = getAccess();
  if (me.logged) {
    removeTestToast(); // já tem acesso: não convida para outro teste
    accessBar.replaceChildren(...[el('span', {}, me.isTrial ? 'Você vai assinar com o acesso ' : 'Você vai renovar o acesso ', el('b', {}, me.username), me.isTrial && me.tv !== 'same' ? '. O usuário e a senha continuam os mesmos.' : '.'),
      ACESSO ? null : el('button', { class: 'btn', onclick: async () => {
        try { await fetch('/api/portal/auth/logout', { method: 'POST', headers: { 'x-requested-with': 'fetch', 'content-type': 'application/json' }, body: '{}' }); } catch { /* ignora */ }
        me = { logged: false }; loadPlans();
      } }, 'Usar outro')].filter(Boolean));
  } else if (d) accessBar.replaceChildren(el('span', {}, d.type === 'trial' ? 'Você já tem um teste grátis.' : 'Seu acesso já foi liberado.'), el('button', { class: 'btn', onclick: () => renderSuccess(d) }, 'Ver meus dados'));
  else return;
  accessBar.style.display = '';
}
// Preenche o que já sabemos de quem está logado (sem apagar o que a pessoa digitou).
// Etapas do funil (track.js). Quem já é cliente e está só renovando não entra na conta.
const step = (name, d) => { if (ACESSO ? me.isTrial : !(me.logged && !me.isTrial)) window.wtvStep?.(name, d); };
async function prefill(name, email, phone) {
  const back = new URLSearchParams(location.search).get('volta'); // voltou pelo e-mail "faltou pouco"
  if (back) {
    const c = await fetch(`/api/portal/checkout/volta?t=${encodeURIComponent(back)}`).then((x) => x.json()).catch(() => ({}));
    if (c.ok) {
      if (!name.value) name.value = c.name;
      if (!phone.value && c.phone) { phone.value = c.phone.replace(/^\+?55(?=\d{10,11}$)/, ''); phone.dispatchEvent(new Event('input')); }
      if (!email.value && c.email) { email.value = c.email; email.dispatchEvent(new Event('change')); }
    }
  }
  const w = await (me.logged ? me : whoAmI()); // sempre depois de a tela estar montada
  if (!w.logged) return;
  if (!name.value) name.value = w.name; if (!email.value && w.email) { email.value = w.email; email.dispatchEvent(new Event('change')); } // aplica o cupom do e-mail
  if (!phone.value && w.phone) { phone.value = w.phone.replace(/^\+?55(?=\d{10,11}$)/, ''); phone.dispatchEvent(new Event('input')); }
}

// Selo oficial da loja. Sem link no painel, aparece só a imagem (sem destino).
function storeBadge(file, alt, url) {
  const img = el('img', { src: `/assets/${file}`, alt });
  return url ? el('a', { href: url, target: '_blank', rel: 'noopener' }, img) : el('span', {}, img);
}

// Abre o Portal do Cliente já com o acesso recém-criado. Se a entrada automática falhar,
// o portal pede usuário e senha e depois segue para a mesma página.
function portalButton(label, url, cls, c) {
  const btn = el('a', { class: `btn ${cls} btn-block`, href: url }, label);
  btn.addEventListener('click', async (e) => {
    if (!c.username || !c.password) return;
    e.preventDefault();
    if (btn.dataset.busy) return;
    btn.dataset.busy = '1'; btn.textContent = 'Abrindo…';
    try {
      await fetch('/api/portal/auth/login', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' },
        body: JSON.stringify({ username: c.username, password: c.password }), signal: AbortSignal.timeout?.(8000),
      });
    } catch { /* segue para o portal */ }
    delete btn.dataset.busy; btn.textContent = label;
    location.href = url;
  });
  return btn;
}
// Sai da tela de acesso para os planos (limpa o "?trial=1" para não reabrir o teste).
function leaveAccess() {
  history.replaceState(null, '', ACESSO ? `/checkout/?acesso=${ACESSO}` : '/checkout/');
  loadPlans();
  window.scrollTo(0, 0);
}

// Tela de ACESSO LIBERADO (nível superior, para também restaurar ao recarregar).
async function renderSuccess(d) {
  if (!d.freeTrial && d.type !== 'trial') changeRef(''); // assinou: o código de indicação já foi usado
  saveAccess(d);
  clearPixPending();
  setDemoBanner(false);
  const c = d.credentials || {};
  const pub = await getPublic();
  const row = (label, val) => el('div', { class: 'cred' }, el('span', {}, label), el('b', {}, val || '—'));
  const isTrial = d.type === 'trial'; const isRenew = d.type === 'renew';
  const soon = [!pub.playstoreUrl && 'Google Play', !pub.appstoreUrl && 'App Store'].filter(Boolean);
  showAccessBar(false); tvBar.style.display = 'none';
  removeTestToast();
  const copy = el('button', { class: 'copy' }, 'Copiar usuário e senha');
  copy.addEventListener('click', () => { navigator.clipboard?.writeText(`Usuário: ${c.username}\nSenha: ${c.password || ''}`).then(() => { copy.textContent = 'Copiado ✓'; setTimeout(() => { copy.textContent = 'Copiar usuário e senha'; }, 1800); }, () => {}); });
  const step = (title, ...kids) => el('div', { class: 'step' }, el('b', {}, title), ...kids);
  view.replaceChildren(el('div', { class: 'co' }, el('div', { class: 'panel done' },
    el('h4', {}, isTrial ? 'Teste grátis liberado! 🎉' : d.type === 'new' ? 'Assinatura confirmada! 🎉' : isRenew ? 'Renovação confirmada! 🎉' : 'Acesso liberado! 🎉'),
    el('p', { class: 'lead' }, c.username ? (d.note || (isTrial ? 'Este é o seu acesso. Ele vale por 4 horas:' : 'Este é o seu acesso:')) : 'Seu acesso foi liberado com sucesso.'),
    d.tv ? el('p', { class: 'lead' }, el('b', {}, '📺 Olhe para a sua TV: ela já entra sozinha.')) : null,
    c.username ? el('div', { class: 'creds' }, row('Usuário', c.username), row('Senha', c.password), copy) : null,
    isRenew ? portalButton('Portal do Cliente', '/area-cliente/#/', 'btn-green', c) : [
      step('📺 Para assistir na TV', portalButton('Ativar na TV', '/area-cliente/#/aplicativos', 'btn-green', c),
        el('p', {}, 'Lá você também vê como instalar no celular.')),
      step('📱 Para assistir no celular',
        pub.apkDownload && !pub.playstoreUrl ? el('a', { class: 'btn btn-green btn-block', href: '/baixar/', style: 'margin-bottom:12px' }, 'Baixar para Android') : null,
        el('div', { class: 'stores-row' }, storeBadge('badge-google-play.png', 'Google Play', pub.playstoreUrl), storeBadge('badge-app-store.png', 'App Store', pub.appstoreUrl)),
        soon.length ? el('p', {}, soon.length === 2 ? 'Em breve nas lojas. ' : `Em breve na ${soon[0]}. `, portalButton('Veja como instalar', '/area-cliente/#/aplicativos', 'as-link', c)) : null),
      isTrial ? step('💚 Gostou? Continue assistindo', portalButton('Assinar com este acesso', '/checkout/?ativar=1', 'wa-btn', c)) : null,
      el('div', { class: 'minis' }, portalButton('Portal do Cliente', '/area-cliente/#/', 'mini', c),
        helpLink('Ajuda', `Olá! Acabei de ${isTrial ? 'liberar o teste grátis da' : 'assinar a'} Wapp TV${c.username ? ` (usuário ${c.username})` : ''} e preciso de ajuda para começar a assistir.`)),
    ],
    c.username ? el('p', { class: 'saved' }, 'Salvo neste aparelho por 24 horas e enviado ao seu e-mail. ', el('button', { class: 'forget', onclick: () => { clearAccess(); leaveAccess(); } }, 'Apagar daqui')) : null,
    isTrial ? null : el('button', { class: 'forget', onclick: () => leaveAccess() }, 'Ver planos'))));
}

// Configurações públicas (nº de suporte, etc.), buscadas uma vez e guardadas.
let _pub = null;
async function getPublic() { if (_pub) return _pub; try { _pub = await fetch('/api/portal/public').then((x) => x.json()); } catch { _pub = {}; } return _pub; }

// Botão de ajuda no WhatsApp, com a mensagem já escrita. Só aparece se houver número.
const IC_WA = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8s-.4-.1-.6.1-.6.8-.8 1-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.3a.5.5 0 0 0 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 2.9 2.9 0 0 0-.9 2.2 5 5 0 0 0 1.1 2.7 11.6 11.6 0 0 0 4.5 4c1.7.7 2.3.7 3.1.6a2.7 2.7 0 0 0 1.8-1.3 2.2 2.2 0 0 0 .1-1.2c0-.1-.2-.2-.5-.3z"/></svg>';
function helpLink(label, text) {
  const a = el('a', { class: 'btn mini', target: '_blank', rel: 'noopener', style: 'display:none' }, el('span', { html: IC_WA, style: 'display:inline-flex' }), label);
  getPublic().then((pub) => {
    const digits = String(pub.supportWhatsapp || '').replace(/\D/g, '');
    if (digits.length < 10) return;
    a.href = `https://wa.me/${digits}?text=${encodeURIComponent(text)}`; a.style.display = '';
  });
  return a;
}
function helpButton(title, label, text) {
  const box = el('div', { class: 'wa-help', style: 'display:none' });
  getPublic().then((pub) => {
    const digits = String(pub.supportWhatsapp || '').replace(/\D/g, '');
    if (digits.length < 10) return;
    box.append(
      el('p', {}, title),
      el('a', { class: 'btn btn-block wa-btn', href: `https://wa.me/${digits}?text=${encodeURIComponent(text)}`, target: '_blank', rel: 'noopener' }, el('span', { html: IC_WA, style: 'display:inline-flex' }), label));
    box.style.display = '';
  });
  return box;
}

// Pagou, mas o acesso NÃO foi gerado (ex.: fornecedor sem créditos). Mostra uma
// mensagem tranquilizadora + botão de WhatsApp pro suporte liberar manualmente.
async function renderSupportNeeded(d) {
  tvBar.style.display = 'none';
  setDemoBanner(false);
  subtitle.textContent = 'Quase lá!';
  const pub = await getPublic();
  const digits = String(pub.supportWhatsapp || '').replace(/\D/g, '');
  const text = encodeURIComponent(`Olá! Fiz um pagamento no site mas ainda não recebi meu acesso. Código do meu pedido: ${d.ref}`);
  const waLink = digits ? `https://wa.me/${digits}?text=${text}` : null;
  view.replaceChildren(el('div', { class: 'co' },
    el('div', { class: 'panel', style: 'text-align:center' },
      el('div', { style: 'font-size:2.4rem;line-height:1' }, '✅'),
      el('h4', { style: 'margin-top:8px' }, 'Pagamento confirmado!'),
      el('p', { class: 'trust', style: 'justify-content:center' }, 'Recebemos o seu pagamento, mas não conseguimos gerar o seu usuário e senha automaticamente. Fica tranquilo(a): é só falar com o nosso suporte que a gente libera o seu acesso rapidinho! 💚'),
      el('div', { style: 'background:#f0f7f3;border:1px solid #cfe7da;border-radius:12px;padding:10px;margin:14px 0;font-size:.9rem' }, 'Código do seu pedido: ', el('b', {}, d.ref)),
      waLink
        ? el('a', { class: 'btn btn-green btn-block', href: waLink, target: '_blank', rel: 'noopener' }, '💬 Falar com o suporte no WhatsApp')
        : el('p', { class: 'trust', style: 'justify-content:center' }, 'Fale com o nosso suporte pelo WhatsApp informado no site.'))));
}

// Tela do PIX (QR + copia-e-cola) com verificação automática E manual. Reaproveitada
// tanto no fluxo normal quanto ao retomar um pagamento após recarregar a página.
function renderPix(r, onBack) {
  savePixPending(r);
  const img = r.qrBase64
    ? el('img', { src: `data:image/png;base64,${r.qrBase64}`, alt: 'QR Code do PIX', style: 'display:block;width:230px;max-width:72%;margin:14px auto;background:#fff;padding:10px;border-radius:14px;border:1px solid var(--line)' })
    : null;
  const code = el('textarea', { class: 'input', readonly: 'readonly', rows: '3', style: 'font-size:.78rem;word-break:break-all;margin-top:6px' });
  code.value = r.qrCode || '';
  const copy = el('button', { class: 'btn btn-dark btn-block', style: 'margin-top:8px' }, 'Copiar código PIX');
  copy.addEventListener('click', () => { navigator.clipboard?.writeText(r.qrCode || '').then(() => { copy.textContent = 'Copiado! ✓'; setTimeout(() => { copy.textContent = 'Copiar código PIX'; }, 1600); }, () => {}); });
  if (!document.getElementById('sp-kf')) { const s = el('style', { id: 'sp-kf' }); s.textContent = '@keyframes sp{to{transform:rotate(360deg)}}'; document.head.append(s); }
  const spinEl = () => el('span', { class: 'spin', style: 'width:20px;height:20px;border:3px solid #e4e9e6;border-top-color:var(--green);border-radius:50%;display:inline-block;animation:sp 1s linear infinite' });
  const status = el('div', { style: 'display:flex;align-items:center;justify-content:center;gap:10px;margin-top:16px;color:var(--muted)' });
  const setStatus = (txt, spin = true) => status.replaceChildren(...(spin ? [spinEl()] : []), el('span', {}, txt));
  setStatus('Aguardando o pagamento…');
  let tries = 0; let done = false; let timer = null;
  const verifyBtn = el('button', { class: 'btn btn-green btn-block', style: 'margin-top:10px' }, 'Já fiz o pagamento — verificar');
  // Mostra o acesso NA PRÓPRIA tela (função de nível superior, que também salva o estado).
  const showSuccess = (d) => renderSuccess(d);
  const check = async (manual) => {
    if (done) return;
    if (manual) { verifyBtn.disabled = true; verifyBtn.textContent = 'Verificando…'; }
    try {
      const d = await fetch(`/api/portal/checkout/order/${encodeURIComponent(r.ref)}?t=${Date.now()}`, { cache: 'no-store' }).then((x) => x.json());
      if (d.paid) { done = true; if (timer) clearTimeout(timer); clearPixPending(); showSuccess(d); return; }
      // Pagou, mas não gerou o acesso (ex.: fornecedor sem créditos): tela de suporte com WhatsApp.
      if (d.needsSupport) { done = true; if (timer) clearTimeout(timer); renderSupportNeeded(d); return; }
      if (d.status === 'mismatch') {
        if (timer) clearTimeout(timer);
        setStatus(d.note ? `⚠️ ${d.note}` : '⚠️ Houve um detalhe no pagamento. Fale com o suporte que a gente resolve.', false);
        verifyBtn.disabled = false; verifyBtn.textContent = 'Verificar de novo';
        return;
      }
      // Pagamento já caiu e está liberando (não parece travado).
      if (d.status === 'processing' || d.mpStatus === 'approved') {
        setStatus('Pagamento recebido! Liberando seu acesso…');
        verifyBtn.disabled = true; verifyBtn.textContent = 'Liberando seu acesso…';
      } else if (manual) { verifyBtn.disabled = false; verifyBtn.textContent = 'Ainda não identificado — verificar de novo'; }
    } catch { if (manual) { verifyBtn.disabled = false; verifyBtn.textContent = 'Erro ao verificar — tentar de novo'; } }
  };
  verifyBtn.addEventListener('click', () => check(true));
  const poll = async () => {
    if (done) return;
    tries++;
    await check(false);
    if (!done) {
      if (tries < 300) timer = setTimeout(poll, 2000);
      else setStatus('Se você já pagou, pode fechar: o acesso é liberado automaticamente assim que o banco confirmar.', false);
    }
  };
  view.replaceChildren(el('div', { class: 'co' },
    el('button', { class: 'back', onclick: () => { clearPixPending(); onBack(); } }, '‹ Voltar'),
    el('div', { class: 'panel', style: 'text-align:center' },
      el('h4', { style: 'text-align:left' }, 'Pague com PIX'),
      el('div', { style: 'font-size:1.6rem;font-weight:800;margin-top:4px' }, money(r.amountCents)),
      img,
      el('p', { class: 'trust', style: 'justify-content:center' }, 'Abra o app do seu banco → PIX → Pagar com QR Code, ou use o copia-e-cola abaixo.'),
      code, copy, verifyBtn, status)));
  setTimeout(poll, 1500);
}

async function loadPlans() {
  view.replaceChildren(el('p', { class: 'trust' }, 'Carregando planos…'));
  if (ACESSO) { // link de um acesso: só segue se ele ainda existe (nunca vira conta nova)
    const w = await whoAmI();
    if (!w.logged) {
      setDemoBanner(false);
      view.replaceChildren(el('div', { class: 'co' }, el('div', { class: 'panel' }, el('p', { class: 'trust', style: 'display:block;text-align:center' }, w.error || 'Não foi possível abrir o link agora. Atualize a página.'),
        helpButton('Precisa de um link novo?', 'Falar no WhatsApp', 'Olá! Meu link de pagamento da Wapp TV não abriu. Pode me enviar outro?'))));
      return;
    }
    me = w;
  }
  showAccessBar(true);
  try {
    const r = await fetch('/api/portal/public-plans').then((x) => x.json());
    const plans = r.items || [];
    if (!plans.length) { view.replaceChildren(el('p', { class: 'trust' }, 'Nenhum plano disponível no momento.')); return; }
    // Vindo do site com "?trial=1": abre direto o teste grátis, se existir um.
    const wantsTrial = new URLSearchParams(location.search).get('trial') === '1';
    const freeTest = plans.find((p) => p.isTest && (p.priceCents || 0) === 0);
    if (wantsTrial && freeTest) { renderFreeTrial(freeTest); return; }
    renderPlans(plans);
  } catch {
    view.replaceChildren(el('p', { class: 'trust' }, 'Não foi possível carregar os planos.'));
  }
}

const checkRef = (code, plan) => fetch(`/api/portal/validate-referral?code=${encodeURIComponent(code)}&priceCents=${plan.priceCents}&days=${plan.days}`).then((x) => x.json()).catch(() => ({ valid: false, reason: 'Erro ao validar o código.' }));
let openedFromEmail = false;
function renderPlans(plans) {
  setDemoBanner(true);
  subtitle.textContent = 'Escolha seu plano e comece a assistir';
  const paid = plans.filter((p) => !p.isTest);
  const tests = plans.filter((p) => p.isTest);

  const grid = el('div', { class: 'grid' });
  for (const p of paid) {
    const feats = (p.features || []).map((f) => el('li', {}, el('span', { html: CHECK }), f));
    const months = Math.round(p.days / 30.4);
    const off = p.oldPriceCents > p.priceCents ? Math.round((1 - p.priceCents / p.oldPriceCents) * 100) : 0;
    grid.append(el('div', { class: 'plan' + (p.badge ? ' pop' : ''), id: 'plan-' + p.id },
      planShowcase(p),
      el('div', { class: 'plan-body' },
        el('h3', {}, p.name),
        el('div', { class: 'price' },
          off > 0 ? el('div', { class: 'price-old' }, el('s', {}, money(p.oldPriceCents)), el('span', { class: 'price-off' }, `-${off}%`)) : null,
          el('div', { class: 'price-now' }, el('b', {}, money(p.priceCents)), el('span', {}, `/ ${p.days} dias`)),
          months > 1 ? el('div', { class: 'price-month' }, `Sai por ${money(Math.round(p.priceCents / months))} por mês`) : null),
        el('div', { class: 'screens' }, el('span', { html: CHECK }), `${p.screens} ${p.screens > 1 ? 'telas' : 'tela'} inclusa${p.screens > 1 ? 's' : ''}`),
        el('ul', {}, ...feats),
        el('button', { class: 'btn btn-green btn-block', onclick: () => renderCheckout(p) }, 'Assinar agora'))));
  }

  const invited = el('div', { class: 'panel', style: 'display:none;margin-bottom:14px;border-color:#22c55e' });
  view.replaceChildren(invited, grid);
  // Veio por indicação: avisa já na lista de planos.
  const sample = paid.find((p) => p.days >= 30);
  if (getRef() && sample) checkRef(getRef(), sample).then((r) => {
    if (!r.valid) return;
    invited.replaceChildren(el('b', {}, 'Você foi indicado!'), el('div', { class: 'trust', style: 'display:block' }, `${r.percent ? `${r.percent}% de desconto na primeira assinatura` : 'Código já aplicado'} com o código ${r.code}.`)); invited.style.display = '';
  });
  highlightPlanFromUrl();
  // Link do e-mail com cupom e plano: abre direto esse plano (uma vez; "Trocar plano" continua valendo).
  const q = new URLSearchParams(location.search);
  const target = (q.get('cupom') || q.get('volta')) && !openedFromEmail ? paid.find((p) => String(p.id) === q.get('plan')) : null;
  if (target) { openedFromEmail = true; renderCheckout(target); return; }

  // Notificação no rodapé, no estilo da faixa de teste (desliza ao abrir).
  removeTestToast();
  if (tests.length && getAccess()?.type !== 'trial' && !me.logged) { // quem já fez o teste não vê o convite
    const t = tests[0];
    const freeTest = t.isTest && (t.priceCents || 0) === 0;
    const toast = el('div', { class: 'test-toast' },
      el('div', { class: 'tt-info' },
        el('div', { class: 'tt-title' }, freeTest ? 'Veja funcionando antes de assinar' : 'Prefere experimentar antes?'),
        el('div', { class: 'tt-sub' }, freeTest ? '4 horas de acesso completo, de graça e sem cartão' : `Faça um teste de 4 horas por ${money(t.priceCents)}`)),
      el('button', { class: freeTest ? 'btn btn-green' : 'btn btn-dark', onclick: () => renderCheckout(t) }, freeTest ? 'Fazer teste grátis' : 'Fazer teste'),
      el('button', { class: 'test-toast-x', 'aria-label': 'Fechar', onclick: removeTestToast }, '✕'));
    document.body.append(toast);
    requestAnimationFrame(() => toast.classList.add('show'));
  }
}

function removeTestToast() { document.querySelector('.test-toast')?.remove(); }

// Rola até o plano clicado no site (/checkout/#plan-<id> ou ?plan=<id>) e faz piscar.
function highlightPlanFromUrl() {
  let id = '';
  const m = (location.hash || '').match(/^#plan-(.+)$/);
  if (m) id = decodeURIComponent(m[1]);
  if (!id) id = new URLSearchParams(location.search).get('plan') || '';
  if (!id) return;
  const node = document.getElementById('plan-' + id);
  if (!node) return;
  if (!document.getElementById('plan-flash-kf')) {
    const s = el('style', { id: 'plan-flash-kf' });
    s.textContent = '@keyframes planflash{0%,100%{box-shadow:0 0 0 0 rgba(34,197,94,0)}25%,70%{box-shadow:0 0 0 5px rgba(34,197,94,.55)}}.plan.flash{animation:planflash 1.1s ease-in-out 2;border-color:#22c55e!important}';
    document.head.append(s);
  }
  setTimeout(() => {
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    node.classList.remove('flash');
    void node.offsetWidth; // reinicia a animação
    node.classList.add('flash');
    setTimeout(() => node.classList.remove('flash'), 2600);
  }, 180);
}

// Tela do TESTE GRÁTIS (plano de teste com preço 0): sem pagamento, libera na hora.
// Autorização para receber mensagens no WhatsApp. Só aparece se o envio estiver ligado no painel.
function waCheckbox() {
  const cb = el('input', { type: 'checkbox', style: 'width:20px;height:20px;flex:none;margin:0;accent-color:#22c55e' });
  const box = el('label', { style: 'display:none;align-items:center;gap:10px;margin:10px 0 4px;font-size:.9rem;cursor:pointer' }, cb, el('span', {}, 'Aceito receber ajuda e avisos no WhatsApp'));
  getPublic().then((p) => { if (p.waOptin) box.style.display = 'flex'; });
  return { box, ok: () => cb.checked || undefined };
}
function renderFreeTrial(plan) {
  removeTestToast();
  setDemoBanner(false);
  subtitle.textContent = 'Teste grátis'; step('teste_abriu');
  const name = el('input', { class: 'input', placeholder: 'Seu nome completo' });
  const email = el('input', { class: 'input', type: 'email', placeholder: 'voce@email.com' });
  const phone = el('input', { class: 'input', type: 'tel', inputmode: 'tel', autocomplete: 'tel', placeholder: '(85) 99999-1234' });
  maskPhone(phone);
  const err = el('div', { class: 'coupon-msg err', style: 'display:none' });
  const show = (m) => { err.style.display = 'block'; err.textContent = m; };
  const waCb = waCheckbox();
  const btn = el('button', { class: 'btn btn-green btn-block' }, 'Liberar meu teste grátis');
  btn.addEventListener('click', async () => {
    err.style.display = 'none';
    if (!name.value.trim() || !email.value.trim()) { show('Preencha seu nome e e-mail.'); return; }
    const tel = parsePhone(phone.value);
    if (tel.error) { show(tel.error); phone.focus(); return; }
    btn.disabled = true; const old = btn.textContent; btn.textContent = 'Liberando…';
    try {
      const ref = getRef() || undefined;
      const r = await fetch('/api/portal/checkout/free-trial', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' },
        body: JSON.stringify({ planId: plan.id, name: name.value.trim(), email: email.value.trim(), whatsapp: phone.value.trim() || undefined, ref, waOk: waCb.ok(), v: window.wtvV }),
      }).then((x) => x.json());
      if (r.credentials && r.credentials.username) { renderSuccess({ ...r, type: 'trial' }); return; }
      show(r.error || r.note || 'Não foi possível liberar o teste agora. Tente de novo.');
    } catch (e) { show(`Erro de conexão: ${e.message || e}. Tente de novo.`); }
    btn.disabled = false; btn.textContent = old;
  });
  view.replaceChildren(el('div', { class: 'co' },
    el('button', { class: 'back', onclick: () => loadPlans() }, '‹ Voltar'),
    heroStrip(plan, {
      eyebrow: 'Teste grátis',
      title: '4 horas de acesso completo',
      sub: 'Canais ao vivo, filmes e séries em Full HD · sem cartão',
    }),
    el('div', { class: 'panel' },
      el('h4', {}, 'É rápido: preencha e comece a assistir'),
      el('p', { class: 'trust', style: 'text-align:center;line-height:1.5;margin-top:-4px' }, 'Assim que você confirmar, seu usuário e senha aparecem aqui na hora. Sem cartão e sem pagar nada pelo teste.'),
      el('div', { class: 'field' }, el('label', {}, 'Nome'), name),
      el('div', { class: 'field' }, el('label', {}, 'E-mail'), email),
      el('div', { class: 'field' }, el('label', {}, 'WhatsApp com DDD'), phone), waCb.box,
      err, btn,
      el('p', { class: 'trust', style: 'font-size:.78rem;color:#9fb0cc;margin-top:10px;justify-content:center' }, 'Limite de 1 teste grátis por dispositivo.'),
      helpButton('Ficou com alguma dúvida?', 'Pedir ajuda no WhatsApp', 'Olá! Quero fazer o teste grátis da Wapp TV e preciso de ajuda.'))));
}

function renderCheckout(plan) {
  removeTestToast();
  if (plan.isTest && (plan.priceCents || 0) === 0) return renderFreeTrial(plan);
  setDemoBanner(true);
  subtitle.textContent = 'Finalize sua assinatura'; step('plano', { planId: plan.id });
  let method = 'pix';

  const name = el('input', { class: 'input', placeholder: 'Seu nome completo' });
  const email = el('input', { class: 'input', type: 'email', placeholder: 'voce@email.com' });
  const phone = el('input', { class: 'input', type: 'tel', inputmode: 'tel', autocomplete: 'tel', placeholder: '(85) 99999-1234' });
  maskPhone(phone);
  prefill(name, email, phone);
  const cpf = el('input', { class: 'input', inputmode: 'numeric', placeholder: '000.000.000-00 (para o PIX)' });

  const methodBox = el('div', { class: 'method-box' });
  const BOLETO = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="5" width="18" height="14" rx="1"/><path d="M7 9v6M10 9v6M13 9v6M17 9v6"/></svg>';
  const payPix = el('div', { class: 'pay sel', onclick: () => setMethod('pix') }, el('span', { html: PIX }), 'PIX', el('small', {}, 'Aprovação na hora'));
  const payCard = el('div', { class: 'pay', onclick: () => setMethod('card') }, el('span', { html: CARD }), 'Cartão', el('small', {}, me.logged && !me.isTrial ? 'Crédito ou débito' : 'Renova sozinho'));
  const payBoleto = el('div', { class: 'pay', style: 'display:none', onclick: () => setMethod('boleto') }, el('span', { html: BOLETO }), 'Boleto', el('small', {}, 'Compensa em dias'));
  // Boleto só aparece quando o Mercado Pago está configurado (é um recurso do MP).
  getPublic().then((p) => { if (p && p.boletoEnabled) payBoleto.style.display = ''; }).catch(() => {});

  function setMethod(m) {
    method = m;
    payPix.classList.toggle('sel', m === 'pix');
    payCard.classList.toggle('sel', m === 'card');
    payBoleto.classList.toggle('sel', m === 'boleto');
    const txt = m === 'pix'
      ? 'O QR Code do PIX aparece aqui mesmo, nesta tela. Você paga pelo app do seu banco e a confirmação é automática — sem sair do site.'
      : m === 'boleto'
        ? 'Você será levado ao ambiente seguro do Mercado Pago para gerar o boleto. Atenção: o boleto leva de 1 a 3 dias úteis para compensar — seu acesso é liberado assim que o pagamento é confirmado.'
        : 'Você digita o cartão num formulário seguro do Mercado Pago, aqui mesmo na tela (sem sair do site). Crédito ou débito, pode parcelar.';
    methodBox.replaceChildren(el('div', {}, txt));
  }
  setMethod('pix');

  // Cupom de desconto
  let couponCents = plan.priceCents; let refPercent = 0; let closed = false; // cupom primeiro, depois a indicação (igual ao servidor)
  const priceEl = el('div', { class: 's-price' }, money(plan.priceCents));
  const paintPrice = () => {
    const final = Math.max(0, couponCents - (closed ? 0 : Math.round((couponCents * refPercent) / 100)));
    if (final < plan.priceCents) priceEl.replaceChildren(el('span', { class: 'old-price' }, money(plan.priceCents)), el('span', {}, money(final)));
    else priceEl.replaceChildren(document.createTextNode(money(plan.priceCents)));
  };
  const couponInput = el('input', { class: 'input', placeholder: 'Tem um cupom?' });
  const couponMsg = el('div', { class: 'coupon-msg' });
  const applyCoupon = async () => {
    const code = couponInput.value.trim();
    if (!code) return;
    couponMsg.className = 'coupon-msg'; couponMsg.textContent = 'Validando…';
    try {
      const r = await fetch(`/api/portal/validate-coupon?code=${encodeURIComponent(code)}&priceCents=${plan.priceCents}&planId=${plan.id}&email=${encodeURIComponent(email.value.trim())}&volta=${encodeURIComponent(new URLSearchParams(location.search).get('volta') || '')}${ACESSO ? `&acesso=${encodeURIComponent(ACESSO)}` : ''}`).then((x) => x.json());
      if (r.valid) {
        couponCents = r.finalCents; closed = Boolean(r.closed); // preço fechado: a indicação não desconta de novo
        couponMsg.className = 'coupon-msg ok'; couponMsg.textContent = `✓ ${r.label} aplicado`;
      } else {
        couponCents = plan.priceCents; closed = false;
        couponMsg.className = 'coupon-msg err'; couponMsg.textContent = r.message || 'Cupom inválido.';
      }
      paintPrice();
    } catch { couponMsg.className = 'coupon-msg err'; couponMsg.textContent = 'Erro ao validar o cupom.'; }
  };
  // Cupom vindo do link do e-mail (?cupom=): já preenche e aplica ao digitar o e-mail.
  const couponParam = (new URLSearchParams(location.search).get('cupom') || '').toUpperCase().slice(0, 40);
  if (couponParam) { couponInput.value = couponParam; couponMsg.textContent = new URLSearchParams(location.search).get('volta') ? 'Preencha seu e-mail acima para aplicar o preço da promoção.' : 'Digite acima o e-mail em que você recebeu o cupom.'; }
  email.addEventListener('change', () => { if (couponInput.value.trim()) applyCoupon(); });
  const couponPanel = el('div', { class: 'panel' },
    el('h4', {}, 'Cupom de desconto'),
    el('div', { class: 'coupon-row' }, couponInput, el('button', { class: 'btn btn-dark', onclick: applyCoupon }, 'Aplicar')),
    couponMsg);

  // Código de indicação (desconto para quem foi indicado). Preenche sozinho pelo link ?ref=.
  const refInput = el('input', { class: 'input', placeholder: 'Código de indicação', maxlength: '20', autocapitalize: 'characters' });
  const fromLink = getRef();
  if (fromLink) refInput.value = fromLink;
  const refMsg = el('div', { class: 'coupon-msg' });
  // Trocou ou apagou o código: vale o que está no campo.
  const applyRef = async () => {
    const code = refInput.value.trim().toUpperCase(); refInput.value = code;
    if (!code) { changeRef(''); refCleared = true; refPercent = 0; refMsg.className = 'coupon-msg'; refMsg.textContent = ''; paintPrice(); return; }
    refMsg.className = 'coupon-msg'; refMsg.textContent = 'Validando…';
    const r = await checkRef(code, plan);
    if (refInput.value.trim().toUpperCase() !== code) return; // mudou enquanto validava
    refPercent = r.valid ? r.percent : 0;
    if (r.valid) changeRef(code); else if (/inv[aá]lido/i.test(r.reason || '')) changeRef('');
    refMsg.className = `coupon-msg ${r.valid ? 'ok' : 'err'}`;
    refMsg.textContent = r.valid ? `✓ ${r.label} aplicado.${code === fromLink ? ' Se preferir, você pode trocar o código.' : ''}` : r.reason || 'Código de indicação inválido.';
    paintPrice();
  };
  refInput.addEventListener('change', applyRef);
  const refPanel = el('div', { class: 'panel' },
    el('h4', {}, 'Código de indicação'),
    el('div', { class: 'coupon-row' }, refInput, el('button', { class: 'btn btn-dark', onclick: applyRef }, 'Aplicar')),
    refMsg);
  if (fromLink) applyRef();
  // O código do teste chegou depois de a tela abrir (logado ou mesmo e-mail/WhatsApp do teste).
  const fromTrial = (code) => { if (useTrialRef(code) || (getRef() && !refInput.value)) { refInput.value = getRef(); applyRef(); } };
  const askTrialRef = async () => {
    if (getRef() || refCleared || !(email.value.trim() || phone.value.trim())) return;
    const r = await apiPost('/api/portal/checkout/trial-ref', { email: email.value.trim(), whatsapp: phone.value.trim() }).catch(() => ({}));
    fromTrial(r.code);
  };
  if (!fromLink) { fromTrial(me.trialRef); email.addEventListener('change', askTrialRef); phone.addEventListener('change', askTrialRef); }

  const apiPost = (path, body) => fetch(path, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' }, body: JSON.stringify(body),
  }).then((x) => x.json());
  // Preencheu os dados: conta no funil e permite o lembrete por e-mail se não terminar.
  let lastData = '';
  const sawData = () => {
    const d = { planId: plan.id, name: name.value.trim(), email: email.value.trim(), phone: phone.value.trim(), ref: refInput.value.trim() || undefined };
    if (!d.name || !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(d.email) || JSON.stringify(d) === lastData) return;
    lastData = JSON.stringify(d); step('dados', d);
  };
  for (const i of [name, email, phone]) i.addEventListener('change', sawData);
  const waCb = waCheckbox();
  const commonBody = () => ({ acesso: ACESSO || undefined, waOk: waCb.ok(), em: new URLSearchParams(location.search).get('em') || undefined, planId: plan.id, name: name.value.trim(), email: email.value.trim(), whatsapp: phone.value.trim() || undefined, coupon: couponInput.value.trim() || undefined, ref: refInput.value.trim() || undefined });

  // Linha de erro VISÍVEL (em vez de alerta que some): mostra exatamente o que deu.
  const payErr = el('div', { class: 'coupon-msg err', style: 'display:none' });
  const payMsg = (m) => {
    // Já é cliente: tira o código, mostra o preço normal e deixa a pessoa decidir se continua.
    if (/código de indicação/i.test(m)) { changeRef(''); refInput.value = ''; refPercent = 0; refMsg.textContent = ''; paintPrice(); return `${m.replace(/ Volte.*/, '')} Tiramos o código: o valor agora é ${money(couponCents)}. Toque de novo para continuar.`; }
    return /cupom|WhatsApp|DDD|número/i.test(m) ? m : `Mercado Pago: ${m}`;
  };
  const showErr = (m) => { payErr.style.display = 'block'; payErr.textContent = m; };
  const clearErr = () => { payErr.style.display = 'none'; payErr.textContent = ''; };

  const finalize = el('button', { class: 'btn btn-green btn-block' }, 'Finalizar pagamento');
  finalize.addEventListener('click', async () => {
    clearErr();
    if (!name.value.trim() || !email.value.trim()) { showErr('Preencha seu nome e e-mail para continuar.'); return; }
    const tel = parsePhone(phone.value);
    if (tel.error) { showErr(tel.error); phone.focus(); return; }
    sawData();
    finalize.disabled = true;
    const old = finalize.textContent;
    finalize.textContent = method === 'pix' ? 'Gerando PIX…' : method === 'boleto' ? 'Gerando boleto…' : 'Abrindo o pagamento…';
    try {
      await askTrialRef(); // garante o código de quem indicou o teste, mesmo se a busca anterior não voltou
      if (method === 'pix') {
        if (!cpf.value.trim()) { showErr('Informe seu CPF para gerar o PIX.'); finalize.disabled = false; finalize.textContent = old; return; }
        const r = await apiPost('/api/portal/checkout/pix', { ...commonBody(), cpf: cpf.value.trim() });
        if (r.qrCode || r.qrBase64) { showPix(r); return; }
        showErr(r.error ? payMsg(r.error) : 'Não foi possível gerar o PIX agora. Tente de novo em instantes.');
      } else if (method === 'boleto') {
        const r = await apiPost('/api/portal/checkout/boleto', commonBody());
        if (r.initPoint) { location.href = r.initPoint; return; }
        showErr(r.error ? payMsg(r.error) : 'Não foi possível gerar o boleto agora. Tente de novo em instantes.');
      } else {
        const init = await apiPost('/api/portal/checkout/order-init', commonBody());
        if (init.ref && init.publicKey) { await showCard(init); return; }
        showErr(init.error ? payMsg(init.error) : 'Não foi possível iniciar o pagamento agora. Tente de novo em instantes.');
      }
    } catch (e) { showErr(`Erro de conexão: ${e.message || e}. Tente de novo.`); }
    finalize.disabled = false; finalize.textContent = old;
  });

  // Formulário de cartão seguro (Card Brick do Mercado Pago) dentro do site.
  async function showCard(init) {
    const msg = el('div', { class: 'coupon-msg' });
    view.replaceChildren(el('div', { class: 'co' },
      el('button', { class: 'back', onclick: () => renderCheckout(plan) }, '‹ Voltar'),
      el('div', { class: 'panel' },
        el('h4', {}, 'Pagar com cartão'),
        el('div', { style: 'font-size:1.5rem;font-weight:800;margin:4px 0 14px' }, money(init.amountCents)),
        init.nextCents ? el('p', { class: 'trust', style: 'display:block;margin:-8px 0 14px' }, `Hoje você paga ${money(init.amountCents)}, já com o desconto. As próximas renovações, a cada ${init.days} dias, são de ${money(init.nextCents)} no mesmo cartão. Dá para cancelar quando quiser no portal.`) : null,
        el('div', { id: 'cardBrick_container' }),
        msg)));
    msg.className = 'coupon-msg'; msg.textContent = 'Carregando o formulário seguro…';
    try { await loadMpSdk(); } catch { msg.className = 'coupon-msg err'; msg.textContent = 'Não foi possível carregar o pagamento por cartão (o Mercado Pago foi bloqueado). Atualize a página ou use o PIX.'; return; }
    const MP = window.MercadoPago;
    if (!MP) { msg.className = 'coupon-msg err'; msg.textContent = 'Não foi possível carregar o pagamento por cartão. Use o PIX ou tente de novo.'; return; }
    msg.textContent = '';
    try {
      const mp = new MP(init.publicKey, { locale: 'pt-BR' });
      const bricks = mp.bricks();
      await bricks.create('cardPayment', 'cardBrick_container', {
        initialization: { amount: Math.max(0.5, init.amountCents / 100) },
        customization: { visual: { style: window.WAPP_CARD_STYLE, texts: { formSubmit: 'Confirmar pagamento' } } },
        callbacks: {
          onReady: () => {},
          onSubmit: async (formData, extra) => {
            msg.className = 'coupon-msg'; msg.textContent = 'Processando o pagamento…';
            try {
              const r = await apiPost('/api/portal/checkout/card', { ref: init.ref, last4: extra?.lastFourDigits, ...formData });
              if (r.status === 'approved') { location.href = `/checkout/retorno.html?ref=${encodeURIComponent(init.ref)}&st=ok`; return; }
              if (r.status === 'in_process' || r.status === 'pending') { location.href = `/checkout/retorno.html?ref=${encodeURIComponent(init.ref)}&st=pendente`; return; }
              if (/código de indicação/i.test(r.error || '')) changeRef('');
              msg.className = 'coupon-msg err'; msg.textContent = /código de indicação|cupom/i.test(r.error || '') ? r.error : 'Pagamento não aprovado. Confira os dados ou tente outro cartão.';
            } catch { msg.className = 'coupon-msg err'; msg.textContent = 'Não foi possível concluir. Tente de novo.'; }
          },
          onError: (e) => { msg.className = 'coupon-msg err'; msg.textContent = 'Confira os dados do cartão e tente de novo.'; console.error(e); },
        },
      });
    } catch (e) { msg.className = 'coupon-msg err'; msg.textContent = 'Erro ao abrir o formulário de cartão. Tente de novo.'; console.error(e); }
  }

  // Mostra o PIX (QR + copia-e-cola) NA PRÓPRIA TELA e fica conferindo o pagamento.
  function showPix(r) { renderPix(r, () => renderCheckout(plan)); }

  view.replaceChildren(el('div', { class: 'co' },
    el('button', { class: 'back', onclick: loadPlans }, '‹ Trocar plano'),
    heroStrip(plan),
    el('div', { class: 'summary' },
      el('div', {}, el('div', { class: 's-name' }, plan.name), el('div', { class: 's-sub' }, `${plan.isTest ? '4 horas de acesso' : `${plan.days} dias de acesso`} · ${plan.screens} ${plan.screens > 1 ? 'telas' : 'tela'}`)),
      priceEl),
    el('div', { class: 'panel' },
      el('h4', {}, 'Seus dados'),
      el('div', { class: 'field' }, el('label', {}, 'Nome'), name),
      el('div', { class: 'field' }, el('label', {}, 'E-mail'), email),
      el('div', { class: 'field' }, el('label', {}, 'WhatsApp com DDD'), phone),
      el('div', { class: 'field' }, el('label', {}, 'CPF'), cpf),
      waCb.box, el('p', { class: 'trust', style: 'display:block;font-size:.78rem;margin-top:8px' }, 'Se você não terminar o pagamento, podemos enviar um lembrete para o seu e-mail.')),
    couponPanel,
    refPanel,
    el('div', { class: 'panel' },
      el('h4', {}, 'Forma de pagamento'),
      el('div', { class: 'pays' }, payPix, payCard, payBoleto),
      methodBox),
    finalize,
    payErr,
    el('p', { class: 'trust' }, el('span', { html: LOCK }), 'Pagamento seguro • seus dados ficam protegidos')));
}

// Ao abrir: 1) quem clicou em um plano, cupom ou indicação vai aos planos (com a faixa
// para voltar aos dados); 2) acesso recém-liberado mostra a tela salva — o teste só
// enquanto ainda vale (4 h); 3) PIX em andamento retoma o QR; 4) senão, planos.
view.before(tvBar, accessBar);
const savedAccess = getAccess();
const pendingPix = getPixPending();
const q = new URLSearchParams(location.search);
const choosing = /^#plan-/.test(location.hash) || (location.search.length > 1 && q.get('trial') !== '1');
const fresh = savedAccess && (savedAccess.type !== 'trial' || Date.now() - savedAccess.at < 4 * 36e5);
if (fresh && !choosing) renderSuccess(savedAccess);
else if (pendingPix && pendingPix.ref && (pendingPix.acesso || '') === ACESSO) { renderPix(pendingPix, loadPlans); whoAmI().then((w) => { me = w; if (getPixPending()) showTvBar(); }); }
else loadPlans();
if (!fresh || choosing) addEventListener('load', () => step('checkout'));
