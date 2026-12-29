// Shell do painel: autenticação, menu lateral e roteamento por hash.
import { h, icon, spinner, errorBox } from './ui.js';
import { get, post, setUnauthorizedHandler } from './api.js';
import { renderLogin, renderSetup } from './views/login.js';
import { renderDashboard } from './views/dashboard.js';
import { renderVisits } from './views/visits.js';
import { renderReviews } from './views/reviews.js';
import { renderWhatsapp } from './views/whatsapp.js';
import { renderFunnel } from './views/funnel.js';
import { renderPromos } from './views/promo.js';
import { renderCustomers } from './views/customers.js';
import { renderCustomer } from './views/customer.js';
import { renderNewCustomer } from './views/new-customer.js';
import { renderTrialRepeats } from './views/trial-repeats.js';
import { renderTrials } from './views/trials.js';
import { renderHistory } from './views/history.js';
import { renderSupport, renderTicket } from './views/support.js';
import { renderCatalog } from './views/catalog.js';
import { renderSalePlans } from './views/sale-plans.js';
import { renderMessages } from './views/messages.js';
import { renderAutoMessages, renderEmailsOverview, renderEmailConfig } from './views/auto-messages.js';
import { renderCompraMessages } from './views/compra-messages.js';
import { renderTrialMessages } from './views/trial-messages.js';
import { renderCoupons } from './views/coupons.js';
import { renderIndicacoes } from './views/indicacoes.js';
import { renderPortalApps } from './views/portal-apps.js';
import { renderFinance } from './views/finance.js';
import { renderCheckoutConfig } from './views/checkout-config.js';
import { renderCheckoutOrders } from './views/checkout-orders.js';
import { renderSiteCover } from './views/site-cover.js';
import { renderEmailsSent } from './views/email-sent.js';
import { renderEmailResults } from './views/email-results.js';
import { renderSettings, renderPortalConfig, renderAppConfig } from './views/settings.js';
import { renderResellers } from './views/resellers.js';
import { renderMigrations } from './views/migrations.js';

const root = document.getElementById('app');
const state = { user: null, apiConfigured: true, company: 'Painel' };

// Chevron da Wapp TV com gradiente verde (igual ao app).
function wappMark(px = 24) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('viewBox', '0 0 48 48'); el.setAttribute('width', px); el.setAttribute('height', px); el.setAttribute('aria-hidden', 'true'); el.classList.add('wapp-mark');
  el.innerHTML = '<defs><linearGradient id="wmk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#43d873"/><stop offset="1" stop-color="#139a44"/></linearGradient></defs><g fill="none" stroke="url(#wmk)" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 13 L26 24 L12 35"/><path d="M24 13 L38 24 L24 35"/></g>';
  return el;
}

const NAV = [
  { section: 'Geral' },
  { href: '#/', label: 'Visão geral', icon: 'dashboard', match: /^\/$/ },
  { href: '#/capa-site', label: 'Editar site', icon: 'tv', match: /^\/capa-site/ },
  { href: '#/avaliacoes', label: 'Avaliações', icon: 'chat', match: /^\/avaliacoes/, badge: 'reviews' },
  { href: '#/funil', label: 'Funil de vendas', icon: 'layers', match: /^\/funil/ },
  { href: '#/visitas', label: 'Visitas do site', icon: 'eye', match: /^\/visitas/ },
  { section: 'Clientes' },
  { href: '#/clientes', label: 'Clientes', icon: 'users', match: /^\/clientes(?!\/novo)/ },
  { href: '#/clientes/novo', label: 'Novo cliente', icon: 'userPlus', match: /^\/clientes\/novo/ },
  { href: '#/testes', label: 'Contas de teste', icon: 'flask', match: /^\/testes/ },
  { href: '#/clientes?view=expiring7', label: 'Vencimentos', icon: 'calendar', match: /^\/vencimentos/ },
  { href: '#/suporte', label: 'Suporte', icon: 'chat', match: /^\/suporte/, badge: 'tickets' },
  { href: '#/historico', label: 'Histórico', icon: 'history', match: /^\/historico/ },
  { section: 'Checkout e vendas' },
  { href: '#/financeiro', label: 'Financeiro', icon: 'wallet', match: /^\/financeiro/ },
  { href: '#/checkout', label: 'Checkout', icon: 'wallet', match: /^\/checkout$/ },
  { href: '#/checkout-pedidos', label: 'Pedidos do checkout', icon: 'history', match: /^\/checkout-pedidos/ },
  { href: '#/planos-venda', label: 'Planos de venda', icon: 'tag', match: /^\/planos-venda/ },
  { href: '#/cupons', label: 'Cupons', icon: 'ticket', match: /^\/cupons/ },
  { href: '#/indicacoes', label: 'Indicações', icon: 'userPlus', match: /^\/indicacoes/ },
  { section: 'Portal do cliente' },
  { href: '#/apps-portal', label: 'Apps do portal', icon: 'tv', match: /^\/apps-portal/ },
  { href: '#/portal', label: 'Ajustes do portal', icon: 'settings', match: /^\/portal$/ },
  { section: 'Aplicativo Wapp TV' },
  { href: '#/app-wapptv', label: 'Aplicativo Wapp TV', icon: 'tv', match: /^\/app-wapptv/ },
  { section: 'E-mails automáticos' },
  { href: '#/emails', label: 'Visão geral', icon: 'layers', match: /^\/emails$/ },
  { href: '#/emails-enviados', label: 'E-mails enviados', icon: 'mail', match: /^\/emails-enviados/ },
  { href: '#/emails-resultado', label: 'Resultado dos e-mails', icon: 'wallet', match: /^\/emails-resultado/ },
  { href: '#/mensagens-teste', label: '1. Teste grátis', icon: 'mail', match: /^\/mensagens-teste/ },
  { href: '#/mensagens-compra', label: '2. Compra e indicação', icon: 'mail', match: /^\/mensagens-compra/ },
  { href: '#/mensagens-automaticas', label: '3. Vencimento e retorno', icon: 'bell', match: /^\/mensagens-automaticas/ },
  { href: '#/emails-config', label: 'Configuração de envio', icon: 'settings', match: /^\/emails-config/ },
  { section: 'WhatsApp' },
  { href: '#/whatsapp', label: 'WhatsApp automático', icon: 'whatsapp', match: /^\/whatsapp/, badge: 'whatsapp' },
  { section: 'Mensagens manuais' },
  { href: '#/enviar-promocao', label: 'Enviar promoção', icon: 'tag', match: /^\/enviar-promocao/ },
  { href: '#/promocoes', label: 'Enviar para um grupo', icon: 'megaphone', match: /^\/promocoes/ },
  { section: 'Sistema' },
  { href: '#/revendedores', label: 'Revendedores', icon: 'users', match: /^\/revendedores/ },
  { href: '#/migracao', label: 'Migração em lote', icon: 'refresh', match: /^\/migracao/ },
  { href: '#/planos', label: 'Planos e pacotes', icon: 'layers', match: /^\/planos$/ },
  { href: '#/configuracoes', label: 'Configurações', icon: 'settings', match: /^\/configuracoes/ },
];

const ROUTES = [
  [/^\/$/, renderDashboard],
  [/^\/visitas$/, renderVisits],
  [/^\/funil$/, renderFunnel],
  [/^\/whatsapp$/, renderWhatsapp],
  [/^\/avaliacoes$/, renderReviews],
  [/^\/enviar-promocao$/, renderPromos],
  [/^\/clientes\/novo$/, renderNewCustomer],
  [/^\/clientes\/(\d+)$/, renderCustomer],
  [/^\/clientes$/, renderCustomers],
  [/^\/testes$/, renderTrials],
  [/^\/testes-repetidos$/, renderTrialRepeats],
  // "Pagamentos" foi unido ao Financeiro: mantém o link antigo funcionando.
  [/^\/pagamentos$/, ({ navigate }) => { navigate('#/financeiro?tab=pagamentos'); return h('div', {}); }],
  [/^\/historico$/, renderHistory],
  [/^\/suporte\/(\d+)$/, renderTicket],
  [/^\/suporte$/, renderSupport],
  [/^\/planos-venda$/, renderSalePlans],
  [/^\/cupons$/, renderCoupons],
  [/^\/indicacoes$/, renderIndicacoes],
  [/^\/financeiro$/, renderFinance],
  [/^\/checkout$/, renderCheckoutConfig],
  [/^\/checkout-pedidos$/, renderCheckoutOrders],
  [/^\/capa-site$/, renderSiteCover],
  [/^\/emails-enviados$/, renderEmailsSent],
  [/^\/emails-resultado$/, renderEmailResults],
  [/^\/apps-portal$/, renderPortalApps],
  [/^\/portal$/, renderPortalConfig],
  [/^\/app-wapptv$/, renderAppConfig],
  [/^\/promocoes$/, renderMessages],
  [/^\/emails$/, renderEmailsOverview],
  [/^\/emails-config$/, renderEmailConfig],
  [/^\/mensagens-compra$/, renderCompraMessages],
  [/^\/mensagens-automaticas$/, renderAutoMessages],
  [/^\/mensagens-teste$/, renderTrialMessages],
  [/^\/planos$/, renderCatalog],
  [/^\/configuracoes$/, renderSettings],
  [/^\/revendedores$/, renderResellers],
  [/^\/migracao$/, renderMigrations],
];

let shell;

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  return { path: path || '/', query: Object.fromEntries(new URLSearchParams(qs || '')) };
}

function buildShell() {
  const sidebar = h('aside', { class: 'sidebar', id: 'sidebar' });
  const scrim = h('div', { class: 'scrim hidden', onclick: () => toggleMenu(false) });
  const toggleMenu = (open) => {
    sidebar.classList.toggle('open', open);
    scrim.classList.toggle('hidden', !open);
  };
  const nav = h('nav', { class: 'nav', 'aria-label': 'Menu principal' });
  const links = [];
  for (const n of NAV) {
    if (n.section) { nav.append(h('div', { class: 'nav-section' }, n.section)); continue; }
    const badge = n.badge ? h('span', { class: 'badge hidden', id: `badge-${n.badge}` }) : null;
    const a = h('a', { href: n.href, onclick: () => toggleMenu(false) }, icon(n.icon), n.label, badge);
    a._match = n.match;
    a._href = n.href;
    nav.append(a);
    links.push(a);
  }
  sidebar.append(
    h('div', { class: 'brand' }, h('span', { class: 'brand-mark' }, wappMark(24)), h('span', { id: 'brand-name' }, state.company)),
    nav,
    h('div', { class: 'nav-foot nav' },
      h('a', { href: '#', onclick: async (e) => { e.preventDefault(); await post('/auth/logout').catch(() => {}); state.user = null; boot(); } },
        icon('logout'), `Sair (${state.user.username})`)),
  );
  const main = h('main', { class: 'main', id: 'main', tabindex: '-1' });
  const topbar = h('header', { class: 'topbar' },
    h('button', { class: 'btn btn-ghost icon-btn menu-btn', 'aria-label': 'Abrir menu', 'aria-controls': 'sidebar', onclick: () => toggleMenu(true) }, icon('menu')),
    h('div', { class: 'brand' }, h('span', { class: 'brand-mark' }, wappMark(24)), h('span', {}, state.company)));
  const warning = state.apiConfigured ? null
    : h('div', { class: 'note-box' }, 'A conexão com a API ainda não está configurada. Vá em Configurações > Conexão com a API do fornecedor (ou preencha o arquivo .env).');
  root.replaceChildren(sidebar, scrim, h('div', { class: 'content' }, topbar, warning ? h('div', { class: 'main' }, warning) : null, main));
  return { main, links };
}

function highlight(path, query) {
  for (const a of shell.links) {
    let on = a._match.test(path);
    if (a._href === '#/clientes?view=expiring7') on = path === '/clientes' && /^expiring/.test(query.view || '');
    if (a._href === '#/clientes' && /^expiring/.test(query.view || '')) on = false;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

let renderToken = 0;
async function route() {
  if (!state.user) return;
  const { path, query } = parseHash();
  highlight(path, query);
  const found = ROUTES.find(([re]) => re.test(path));
  const token = ++renderToken;
  shell.main.replaceChildren(spinner());
  try {
    if (!found) {
      shell.main.replaceChildren(errorBox('Página não encontrada.'));
      return;
    }
    const params = path.match(found[0]).slice(1);
    const view = await found[1]({ params, query, state, navigate });
    if (token !== renderToken) return;
    shell.main.replaceChildren(view);
    shell.main.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  } catch (err) {
    if (token !== renderToken) return;
    shell.main.replaceChildren(errorBox(err.message || 'Erro ao carregar.'));
  }
  refreshBadges();
}

export function navigate(hash) {
  if (location.hash === hash) route();
  else location.hash = hash;
}

async function refreshBadges() {
  try {
    const t = await get('/tickets?status=open');
    const b = document.getElementById('badge-tickets');
    if (b) { b.textContent = t.total; b.classList.toggle('hidden', !t.total); }
    const v = await get('/reviews/waiting'); const e = document.getElementById('badge-reviews');
    if (e) { e.textContent = v.total; e.classList.toggle('hidden', !v.total); }
    const w = await get('/whatsapp/unread'); const c = document.getElementById('badge-whatsapp');
    if (c) { c.textContent = w.total; c.classList.toggle('hidden', !w.total); }
  } catch { /* silencioso */ }
}

async function boot() {
  root.replaceChildren(spinner());
  try {
    const me = await get('/auth/me');
    state.user = me.user;
    state.apiConfigured = me.apiConfigured;
    try { state.company = (await get('/settings')).settings.company_name || 'Painel'; } catch { /* usa padrão */ }
    document.title = `Painel · ${state.company}`;
    shell = buildShell();
    route();
  } catch {
    state.user = null;
    // Sem sessão: se ainda não há administrador, mostra o primeiro acesso.
    let needsSetup = false;
    try { needsSetup = (await get('/auth/setup-status')).needsSetup; } catch { /* usa login */ }
    root.replaceChildren(needsSetup ? renderSetup({ onSuccess: boot }) : renderLogin({ onSuccess: boot }));
  }
}

setUnauthorizedHandler(() => {
  if (state.user) { state.user = null; boot(); }
});
window.addEventListener('hashchange', route);
boot();
