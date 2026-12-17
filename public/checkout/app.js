// Checkout público (esboço). Passo 1: escolher plano. Passo 2: dados + pagamento.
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

// Smart TV widescreen (com pé e base) + celular na frente, ambos mostrando o app.
const TVPHONE_SVG = `<svg viewBox="0 0 210 164" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;display:block;overflow:visible">
<defs>
<linearGradient id="tvFrame" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2a3a5c"/><stop offset="1" stop-color="#0a1120"/></linearGradient>
<linearGradient id="tvScr" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0e1c38"/><stop offset="1" stop-color="#0a1322"/></linearGradient>
<linearGradient id="tvHero" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4338ca"/><stop offset="55%" stop-color="#9333ea"/><stop offset="1" stop-color="#db2777"/></linearGradient>
<linearGradient id="tA" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e11d48"/><stop offset="1" stop-color="#fb923c"/></linearGradient>
<linearGradient id="tB" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0891b2"/><stop offset="1" stop-color="#22d3ee"/></linearGradient>
<linearGradient id="tC" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6d28d9"/><stop offset="1" stop-color="#ec4899"/></linearGradient>
<linearGradient id="tD" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#047857"/><stop offset="1" stop-color="#34d399"/></linearGradient>
<linearGradient id="tE" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b45309"/><stop offset="1" stop-color="#facc15"/></linearGradient>
<radialGradient id="tvGlow" cx="0.5" cy="0.42" r="0.62"><stop offset="0" stop-color="#22c55e" stop-opacity=".45"/><stop offset="1" stop-color="#22c55e" stop-opacity="0"/></radialGradient>
</defs>
<ellipse cx="120" cy="54" rx="92" ry="64" fill="url(#tvGlow)"/>
<!-- pé e base da TV -->
<rect x="112" y="100" width="12" height="13" fill="#18233c"/>
<path d="M94 122h48l-7-10H101z" fill="#18233c"/>
<rect x="88" y="120" width="60" height="6" rx="3" fill="#24324f"/>
<!-- corpo da TV -->
<rect x="44" y="4" width="152" height="100" rx="9" fill="url(#tvFrame)"/>
<rect x="48" y="8" width="144" height="92" rx="6" fill="#060b16"/>
<rect x="52" y="12" width="136" height="84" rx="4" fill="url(#tvScr)"/>
<!-- conteúdo da tela -->
<text x="59" y="26" font-family="Arial,Helvetica,sans-serif" font-size="8.5" font-weight="800" fill="#fff">wapp<tspan fill="#22c55e"> tv</tspan></text>
<g transform="translate(150,19)"><circle cx="4" cy="3.6" r="3" fill="#ef4444"/><text x="10" y="6" font-family="Arial,Helvetica,sans-serif" font-size="6" font-weight="800" fill="#fff">AO VIVO</text></g>
<rect x="59" y="32" width="86" height="30" rx="5" fill="url(#tvHero)"/><circle cx="74" cy="47" r="7" fill="#fff" fill-opacity=".92"/><path d="M71.5 43.5l5.5 3.5-5.5 3.5z" fill="#1a1035"/>
<rect x="151" y="32" width="30" height="14" rx="3" fill="url(#tA)"/><rect x="151" y="48" width="30" height="14" rx="3" fill="url(#tB)"/>
<rect x="59" y="68" width="22" height="22" rx="3.5" fill="url(#tC)"/><rect x="85" y="68" width="22" height="22" rx="3.5" fill="url(#tD)"/><rect x="111" y="68" width="22" height="22" rx="3.5" fill="url(#tE)"/><rect x="137" y="68" width="22" height="22" rx="3.5" fill="url(#tA)"/><rect x="163" y="68" width="18" height="22" rx="3.5" fill="url(#tB)"/>
<!-- celular na frente -->
<g transform="rotate(-8 28 118)"><rect x="4" y="64" width="46" height="94" rx="10" fill="#060c18" stroke="#2c3c58" stroke-width="1.6"/><rect x="8" y="68" width="38" height="86" rx="7" fill="url(#tvScr)"/><rect x="8" y="68" width="38" height="22" rx="7" fill="#22c55e"/><text x="13" y="82" font-family="Arial,Helvetica,sans-serif" font-size="7" font-weight="800" fill="#05140d">wapp tv</text><rect x="12" y="95" width="30" height="18" rx="3.5" fill="url(#tvHero)"/><circle cx="20" cy="104" r="4" fill="#fff" fill-opacity=".92"/><path d="M18.5 101.8l3 2.2-3 2.2z" fill="#1a1035"/><rect x="12" y="117" width="13" height="16" rx="3" fill="url(#tA)"/><rect x="29" y="117" width="13" height="16" rx="3" fill="url(#tB)"/><rect x="12" y="137" width="13" height="14" rx="3" fill="url(#tC)"/><rect x="29" y="137" width="13" height="14" rx="3" fill="url(#tD)"/></g>
</svg>`;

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

// Ícone de qualidade (barrinhas) para a tag "Qualidade".
const HD = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="3" y="14" width="3.4" height="6" rx="1"/><rect x="10.3" y="9" width="3.4" height="11" rx="1"/><rect x="17.6" y="4" width="3.4" height="16" rx="1"/></svg>';

// Banner do TOPO da lista de planos: categorias no texto + TV/celular com as tags
// dos streamings AO LADO da mídia (igual você pediu).
function plansHero() {
  const chip = (ic, t) => `<span class="hero-chip">${ic}<span>${t}</span></span>`;
  const appv = (a) => `<span class="hero-appv"><i style="background:${a.dot}"></i>${a.name}</span>`;
  return el('div', { class: 'hero-strip hero-plans', html: `
    <div class="hero-left">
      <div class="hero-eyebrow">${CHECK} Tudo em um só lugar</div>
      <div class="hero-title">Assista onde quiser</div>
      <div class="hero-chips">${chip(TV, 'Canais')}${chip(PLAY_SM, 'Filmes e séries')}${chip(BALL_SM, 'Esportes')}${chip(HD, 'Qualidade')}</div>
    </div>
    <div class="hero-right">
      <div class="hero-apps-col"><span class="al">Streamings</span>${REF_APPS.map(appv).join('')}</div>
      <div class="hero-media">${TVPHONE_SVG}</div>
    </div>` });
}

// Guarda o PIX em andamento para sobreviver a um recarregamento da página.
const PIX_PENDING = 'wapptv_pix_pendente';
function savePixPending(r) { try { sessionStorage.setItem(PIX_PENDING, JSON.stringify({ ref: r.ref, qrBase64: r.qrBase64 || '', qrCode: r.qrCode || '', amountCents: r.amountCents })); } catch { /* ignora */ } }
function clearPixPending() { try { sessionStorage.removeItem(PIX_PENDING); } catch { /* ignora */ } }
function getPixPending() { try { return JSON.parse(sessionStorage.getItem(PIX_PENDING) || 'null'); } catch { return null; } }

// Guarda a TELA DE ACESSO. Usa sessionStorage: sobrevive a recarregar a página,
// mas some quando o cliente FECHA a aba (como pedido).
const ACCESS_DONE = 'wapptv_acesso_liberado';
function saveAccess(d) { try { sessionStorage.setItem(ACCESS_DONE, JSON.stringify({ credentials: d.credentials || {}, type: d.type || '', ref: d.ref || '', at: Date.now() })); } catch { /* ignora */ } }
function clearAccess() { try { sessionStorage.removeItem(ACCESS_DONE); } catch { /* ignora */ } }
function getAccess() { try { return JSON.parse(sessionStorage.getItem(ACCESS_DONE) || 'null'); } catch { /* ignora */ } return null; }

// Ícones das lojas (genéricos — não são os selos oficiais, por direito de marca).
const IC_PLAY = '<svg width="20" height="20" viewBox="0 0 24 24" fill="#22c55e"><path d="M4 3l14 9-14 9z"/></svg>';
const IC_APPLE = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11"/><path d="M8 11l4 4 4-4"/><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg>';

// Botão de loja: abre o link se houver; se não, mostra "ainda não disponível".
function storeBtn(sub, label, iconHtml, url, msgEl) {
  const inner = `<span style="display:flex;align-items:center;gap:9px;justify-content:center">${iconHtml}<span style="text-align:left;line-height:1.15"><small style="display:block;font-size:.62rem;opacity:.75;font-weight:500">${sub}</small><b style="font-size:.92rem">${label}</b></span></span>`;
  const a = el('a', { class: 'btn', style: 'flex:1;min-width:0;background:var(--bg-2);border:1.5px solid var(--line);color:var(--ink);padding:10px', html: inner });
  if (url) { a.href = url; a.target = '_blank'; a.rel = 'noopener'; }
  else a.addEventListener('click', (e) => { e.preventDefault(); if (msgEl) msgEl.style.display = 'flex'; });
  return a;
}

// Tela de ACESSO LIBERADO (nível superior, para também restaurar ao recarregar).
async function renderSuccess(d) {
  saveAccess(d);
  clearPixPending();
  setDemoBanner(false);
  const c = d.credentials || {};
  const pub = await getPublic();
  const row = (label, val) => el('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:10px;padding:9px 0;border-top:1px dashed var(--line)' },
    el('span', { style: 'color:var(--muted);font-size:.85rem' }, label),
    el('b', { style: 'font-size:1.1rem;word-break:break-all;color:var(--ink)' }, val || '—'));
  const storeMsg = el('p', { class: 'trust', style: 'justify-content:center;font-size:.82rem;color:#9fb0cc;margin-top:8px;display:none' }, '📲 Este app ainda não está disponível. Em breve!');
  const stores = el('div', { style: 'display:flex;gap:10px;margin-top:10px' },
    storeBtn('Baixar no', 'Google Play', IC_PLAY, pub.playstoreUrl, storeMsg),
    storeBtn('Baixar na', 'App Store', IC_APPLE, pub.appstoreUrl, storeMsg));
  view.replaceChildren(el('div', { class: 'co' },
    el('div', { class: 'panel', style: 'text-align:center' },
      el('div', { style: 'font-size:2.4rem;line-height:1' }, '🎉'),
      el('h4', { style: 'margin-top:8px' }, d.type === 'trial' ? 'Teste grátis liberado! 🎉' : (d.type === 'new' ? 'Assinatura confirmada!' : (d.type === 'renew' ? 'Renovação confirmada!' : 'Acesso liberado!'))),
      el('p', { class: 'trust', style: 'justify-content:center' }, c.username ? (d.note || 'Sua conta está pronta. Guarde seus dados de acesso:') : 'Seu acesso foi liberado com sucesso.'),
      c.username ? el('div', { style: 'text-align:left;background:var(--bg-2);border:1px solid var(--line);border-radius:12px;padding:12px;margin:12px 0' }, row('Usuário', c.username), row('Senha', c.password)) : null,
      c.username ? el('p', { class: 'trust', style: 'justify-content:center;font-size:.82rem;color:#9fb0cc' }, 'No portal, entre com o usuário e a senha acima.') : null,
      el('p', { class: 'trust', style: 'justify-content:center;font-size:.8rem;color:#9fb0cc' }, '📌 Esta tela fica salva aqui — pode recarregar sem perder seus dados. Ela some quando você fechar a aba.'),
      el('a', { class: 'btn btn-green btn-block', href: '/area-cliente/', target: '_blank', rel: 'noopener', style: 'margin-top:4px' }, 'Abrir portal do cliente'),
      stores, storeMsg)));
}

// Configurações públicas (nº de suporte, etc.), buscadas uma vez e guardadas.
let _pub = null;
async function getPublic() { if (_pub) return _pub; try { _pub = await fetch('/api/portal/public').then((x) => x.json()); } catch { _pub = {}; } return _pub; }

// Pagou, mas o acesso NÃO foi gerado (ex.: fornecedor sem créditos). Mostra uma
// mensagem tranquilizadora + botão de WhatsApp pro suporte liberar manualmente.
async function renderSupportNeeded(d) {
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

function renderPlans(plans) {
  setDemoBanner(true);
  subtitle.textContent = 'Escolha seu plano e comece a assistir';
  const paid = plans.filter((p) => !p.isTest);
  const tests = plans.filter((p) => p.isTest);

  const grid = el('div', { class: 'grid' });
  for (const p of paid) {
    const feats = (p.features || []).map((f) => el('li', {}, el('span', { html: CHECK }), f));
    const banner = p.image
      ? el('img', { class: 'plan-img', src: p.image, alt: p.name, loading: 'lazy' })
      : el('div', { class: 'plan-img-ph' }, el('span', { html: TV }));
    const off = p.oldPriceCents > p.priceCents ? Math.round((1 - p.priceCents / p.oldPriceCents) * 100) : 0;
    grid.append(el('div', { class: 'plan' + (p.badge ? ' pop' : ''), id: 'plan-' + p.id },
      p.badge ? el('span', { class: 'badge' }, p.badge) : null,
      banner,
      el('div', { class: 'plan-body' },
        el('h3', {}, p.name),
        el('div', { class: 'price' },
          (p.oldPriceCents > p.priceCents ? el('s', { style: 'opacity:.55;font-weight:400;margin-right:6px' }, money(p.oldPriceCents)) : null),
          el('b', {}, money(p.priceCents)), el('span', {}, `/ ${p.days} dias`),
          (off > 0 ? el('span', { style: 'margin-left:auto;background:#e8f7ee;color:#0a3d20;font-weight:800;font-size:.75rem;padding:3px 9px;border-radius:20px' }, `-${off}%`) : null)),
        el('div', { class: 'screens' }, el('span', { html: CHECK }), `${p.screens} ${p.screens > 1 ? 'telas' : 'tela'} inclusa${p.screens > 1 ? 's' : ''}`),
        el('ul', {}, ...feats),
        el('button', { class: 'btn btn-green btn-block', onclick: () => renderCheckout(p) }, 'Assinar agora'))));
  }

  view.replaceChildren(plansHero(), grid);
  highlightPlanFromUrl();

  // Notificação no rodapé, no estilo da faixa de teste (desliza ao abrir).
  removeTestToast();
  if (tests.length) {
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
function renderFreeTrial(plan) {
  removeTestToast();
  setDemoBanner(false);
  subtitle.textContent = 'Teste grátis';
  const name = el('input', { class: 'input', placeholder: 'Seu nome completo' });
  const email = el('input', { class: 'input', type: 'email', placeholder: 'voce@email.com' });
  const phone = el('input', { class: 'input', inputmode: 'tel', placeholder: '(85) 9 9999-9999 (opcional)' });
  const err = el('div', { class: 'coupon-msg err', style: 'display:none' });
  const show = (m) => { err.style.display = 'block'; err.textContent = m; };
  const btn = el('button', { class: 'btn btn-green btn-block' }, 'Liberar meu teste grátis');
  btn.addEventListener('click', async () => {
    err.style.display = 'none';
    if (!name.value.trim() || !email.value.trim()) { show('Preencha seu nome e e-mail.'); return; }
    btn.disabled = true; const old = btn.textContent; btn.textContent = 'Liberando…';
    try {
      const ref = new URLSearchParams(location.search).get('ref') || undefined;
      const r = await fetch('/api/portal/checkout/free-trial', {
        method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' },
        body: JSON.stringify({ planId: plan.id, name: name.value.trim(), email: email.value.trim(), whatsapp: phone.value.trim() || undefined, ref }),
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
      el('div', { class: 'field' }, el('label', {}, 'WhatsApp (opcional)'), phone),
      err, btn,
      el('p', { class: 'trust', style: 'font-size:.78rem;color:#9fb0cc;margin-top:10px;justify-content:center' }, 'Limite de 1 teste grátis por dispositivo.'))));
}

function renderCheckout(plan) {
  removeTestToast();
  if (plan.isTest && (plan.priceCents || 0) === 0) return renderFreeTrial(plan);
  setDemoBanner(true);
  subtitle.textContent = 'Finalize sua assinatura';
  let method = 'pix';

  const name = el('input', { class: 'input', placeholder: 'Seu nome completo' });
  const email = el('input', { class: 'input', type: 'email', placeholder: 'voce@email.com' });
  const phone = el('input', { class: 'input', inputmode: 'tel', placeholder: '(85) 9 9999-9999' });
  const cpf = el('input', { class: 'input', inputmode: 'numeric', placeholder: '000.000.000-00 (para o PIX)' });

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
      ? 'O QR Code do PIX aparece aqui mesmo, nesta tela. Você paga pelo app do seu banco e a confirmação é automática — sem sair do site.'
      : 'Você digita o cartão num formulário seguro do Mercado Pago, aqui mesmo na tela (sem sair do site). Crédito ou débito, pode parcelar.';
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

  const apiPost = (path, body) => fetch(path, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' }, body: JSON.stringify(body),
  }).then((x) => x.json());
  const commonBody = () => ({ planId: plan.id, name: name.value.trim(), email: email.value.trim(), whatsapp: phone.value.trim() || undefined, coupon: couponInput.value.trim() || undefined, ref: refInput.value.trim() || undefined });

  // Linha de erro VISÍVEL (em vez de alerta que some): mostra exatamente o que deu.
  const payErr = el('div', { class: 'coupon-msg err', style: 'display:none' });
  const showErr = (m) => { payErr.style.display = 'block'; payErr.textContent = m; };
  const clearErr = () => { payErr.style.display = 'none'; payErr.textContent = ''; };

  const finalize = el('button', { class: 'btn btn-green btn-block' }, 'Finalizar pagamento');
  finalize.addEventListener('click', async () => {
    clearErr();
    if (!name.value.trim() || !email.value.trim()) { showErr('Preencha seu nome e e-mail para continuar.'); return; }
    finalize.disabled = true;
    const old = finalize.textContent;
    finalize.textContent = method === 'pix' ? 'Gerando PIX…' : 'Abrindo o pagamento…';
    try {
      if (method === 'pix') {
        if (!cpf.value.trim()) { showErr('Informe seu CPF para gerar o PIX.'); finalize.disabled = false; finalize.textContent = old; return; }
        const r = await apiPost('/api/portal/checkout/pix', { ...commonBody(), cpf: cpf.value.trim() });
        if (r.qrCode || r.qrBase64) { showPix(r); return; }
        showErr(r.error ? `Mercado Pago: ${r.error}` : 'Não foi possível gerar o PIX agora. Tente de novo em instantes.');
      } else {
        const init = await apiPost('/api/portal/checkout/order-init', commonBody());
        if (init.ref && init.publicKey) { await showCard(init); return; }
        showErr(init.error ? `Mercado Pago: ${init.error}` : 'Não foi possível iniciar o pagamento agora. Tente de novo em instantes.');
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
        callbacks: {
          onReady: () => {},
          onSubmit: async (formData) => {
            msg.className = 'coupon-msg'; msg.textContent = 'Processando o pagamento…';
            try {
              const r = await apiPost('/api/portal/checkout/card', { ref: init.ref, ...formData });
              if (r.status === 'approved') { location.href = `/checkout/retorno.html?ref=${encodeURIComponent(init.ref)}&st=ok`; return; }
              if (r.status === 'in_process' || r.status === 'pending') { location.href = `/checkout/retorno.html?ref=${encodeURIComponent(init.ref)}&st=pendente`; return; }
              msg.className = 'coupon-msg err'; msg.textContent = 'Pagamento não aprovado. Confira os dados ou tente outro cartão.';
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
      el('div', { class: 'field' }, el('label', {}, 'WhatsApp'), phone),
      el('div', { class: 'field' }, el('label', {}, 'CPF'), cpf)),
    couponPanel,
    refPanel,
    el('div', { class: 'panel' },
      el('h4', {}, 'Forma de pagamento'),
      el('div', { class: 'pays' }, payPix, payCard),
      methodBox),
    finalize,
    payErr,
    el('p', { class: 'trust' }, el('span', { html: LOCK }), 'Pagamento seguro • seus dados ficam protegidos')));
}

// Ao abrir: 1) se o acesso já foi liberado, mostra a tela de acesso salva (sobrevive
// a recarregar/sair); 2) senão, se havia um PIX em andamento, retoma o QR; 3) senão, planos.
const savedAccess = getAccess();
const pendingPix = getPixPending();
if (savedAccess && savedAccess.credentials && savedAccess.credentials.username) renderSuccess(savedAccess);
else if (pendingPix && pendingPix.ref) renderPix(pendingPix, loadPlans);
else loadPlans();
