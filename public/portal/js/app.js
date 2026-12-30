// Área do cliente: login, início, pagamentos, suporte e conta.
import {
  h, icon, spinner, errorBox, meter, pill, fmtDate, fmtDateTime, fmtMoney, METHODS, toast, empty, copyText, modal, confirmModal, formModal,
} from './ui.js';
import { get, post, patch, setUnauthorizedHandler } from './api.js';

const root = document.getElementById('app');
const state = { me: null, pub: null, meAt: 0 };

// Imagens não baixáveis: bloqueia o menu de "salvar imagem" (segurar/clique direito/arrastar).
(() => { const stop = (e) => { if (e.target && e.target.tagName === 'IMG') e.preventDefault(); }; document.addEventListener('contextmenu', stop, { capture: true }); document.addEventListener('dragstart', stop, { capture: true }); })();

// Reaproveita o /me recém-carregado por alguns segundos para o portal não pedir
// os mesmos dados duas vezes ao abrir (boot + tela inicial). Depois de qualquer
// alteração (trocar pacote, salvar dados) chamamos invalidateMe() para buscar de novo.
async function freshMe() {
  if (state.me && Date.now() - state.meAt < 3000) return state.me;
  state.me = await get('/me');
  state.meAt = Date.now();
  return state.me;
}
const invalidateMe = () => { state.meAt = 0; };

const NAV = [
  ['#/', 'Início', 'dashboard', /^\/$/],
  // Aba 'Conteúdos' desativada por enquanto (o servidor bloqueia o painel na nuvem).
  // Para reativar, basta voltar esta linha: ['#/conteudos', 'Conteúdos', 'tv', /^\/conteudos/],
  ['#/aplicativos', 'Apps & TV', 'tv', /^\/aplicativos/],
  ['#/pagamentos', 'Pagamentos', 'wallet', /^\/pagamentos/],
  ['#/indique', 'Indique', 'userPlus', /^\/indique/],
  ['#/suporte', 'Suporte', 'chat', /^\/suporte/],
  ['#/conta', 'Conta', 'settings', /^\/conta/],
];

// ---------- WhatsApp ----------
function waUrl(extra) {
  const s = state.me?.settings || state.pub;
  if (!s?.supportWhatsapp) return null;
  const msg = [s.whatsappMessage, state.me ? `Usuário: ${state.me.account.username}` : null, extra].filter(Boolean).join('\n');
  return `https://wa.me/${s.supportWhatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(msg)}`;
}
function waButton(label = 'Falar no WhatsApp', extra) {
  const url = waUrl(extra);
  if (!url) return null;
  return h('a', { class: 'btn btn-wa', href: url, target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp', 18), label);
}

// ---------- Login ----------
// Chevron da Wapp TV com gradiente verde (igual ao app), fundo transparente.
function wappMark(px = 24) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('viewBox', '0 0 48 48'); el.setAttribute('width', px); el.setAttribute('height', px);
  el.setAttribute('aria-hidden', 'true'); el.classList.add('wapp-mark');
  el.innerHTML = '<defs><linearGradient id="wmk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#43d873"/><stop offset="1" stop-color="#139a44"/></linearGradient></defs>'
    + '<g fill="none" stroke="url(#wmk)" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M12 13 L26 24 L12 35"/><path d="M24 13 L38 24 L24 35"/></g>';
  return el;
}

// Conta que não foi ativada pelo checkout: não entra no portal.
const NEW_ACCESS = 'Solicite um novo acesso para acessar o portal.';
function renderDenied(message = NEW_ACCESS, username = '') {
  const name = state.pub?.companyName || 'Minha assinatura';
  root.replaceChildren(h('div', { class: 'login-wrap' },
    h('div', { class: 'login-head' }, h('img', { class: 'login-logo', src: '/assets/wapp-logo.png', alt: name }), h('p', { class: 'login-tag' }, 'Seu entretenimento, do seu jeito')),
    h('div', { class: 'login panel panel-pad form-grid denied', role: 'alert' },
      h('div', { class: 'denied-ico' }, icon('lock', 30)),
      h('h1', {}, message.replace(/\.$/, '')),
      h('p', { class: 'muted' }, 'Fale com o suporte para continuar.'),
      waButton('Falar com o suporte', `Quero solicitar um novo acesso para o portal do cliente.${username ? ` Meu usuário: ${username}` : ''}`),
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => renderLogin() }, 'Entrar com outra conta'))));
}

function renderLogin(message) {
  if (message === NEW_ACCESS) return renderDenied();
  const name = state.pub?.companyName || 'Minha assinatura';
  const err = h('div', { class: message ? 'error-box' : 'hidden', role: 'alert' }, message || '');
  const user = h('input', { class: 'input', id: 'user', autocomplete: 'username', required: true, autocapitalize: 'none', spellcheck: 'false' });
  const pass = h('input', { class: 'input', id: 'pass', type: 'password', autocomplete: 'current-password', required: true });
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Entrar');
  const form = h('form', { class: 'form-grid' },
    h('div', { class: 'field' }, h('label', { for: 'user' }, 'Usuário'), user),
    h('div', { class: 'field' }, h('label', { for: 'pass' }, 'Senha'), pass),
    err, btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    btn.disabled = true;
    btn.replaceChildren(spinner(), document.createTextNode(' Entrando…'));
    err.className = 'hidden';
    try {
      await post('/auth/login', { username: user.value.trim(), password: pass.value });
      await boot();
    } catch (ex) {
      if (ex.status === 403) return renderDenied(ex.message, user.value.trim());
      err.className = 'error-box';
      err.textContent = ex.message;
      pass.value = '';
    } finally { btn.disabled = false; btn.replaceChildren(document.createTextNode('Entrar')); }
  });
  setTimeout(() => user.focus(), 20);

  // "Esqueci minha senha": sempre aparece. Com WhatsApp do suporte -> abre a conversa.
  // Sem WhatsApp -> explica que é a mesma senha dos apps e como recuperar.
  const forgotWa = waUrl('Esqueci minha senha e não consigo acessar minha conta.');
  const forgot = forgotWa
    ? h('a', { class: 'btn btn-ghost btn-link', href: forgotWa, target: '_blank', rel: 'noopener noreferrer' }, 'Esqueci minha senha')
    : h('button', { class: 'btn btn-ghost btn-link', type: 'button', onclick: () => modal('Esqueci minha senha',
        h('div', { class: 'form-grid' },
          h('p', {}, 'Sua senha é a mesma usada nos aplicativos Wapp TV.'),
          h('p', { class: 'muted' }, 'Se você não lembra, fale com o suporte para redefinir o seu acesso.'))) }, 'Esqueci minha senha');

  // "Ainda não tenho conta": leva ao checkout (ou link configurado); na falta, WhatsApp.
  const createUrl = state.pub?.createUrl;
  const waNew = waUrl('Olá! Ainda não tenho conta e quero assinar.');
  const signupHref = createUrl || '/checkout/' || waNew;
  const signup = h('a', { class: 'btn', href: signupHref, target: signupHref.startsWith('http') ? '_blank' : null, rel: 'noopener noreferrer' }, icon('userPlus', 18), 'Ainda não tenho conta');

  root.replaceChildren(h('div', { class: 'login-wrap' },
    h('div', { class: 'login-head' },
      h('img', { class: 'login-logo', src: '/assets/wapp-logo.png', alt: name }),
      h('p', { class: 'login-tag' }, 'Seu entretenimento, do seu jeito')),
    h('div', { class: 'login panel panel-pad' },
      h('h1', {}, 'Acesse sua assinatura'),
      h('p', { class: 'muted' }, 'Use o mesmo usuário e senha dos seus aplicativos.'),
      form,
      h('div', { class: 'login-forgot' }, forgot),
      h('div', { class: 'login-sep' }, h('span', {}, 'ou')),
      signup)));
}

// ---------- Acesso ao servidor (HTTP) ----------
// (Removido) O cliente NÃO vê o link/endereço do servidor (lista) em hipótese
// alguma. Esse dado não é mais enviado ao portal pelo backend (GET /me).

// ---------- Pacote (cliente escolhe UM nome; o sistema muda tudo de uma vez) ----------
function packageCard(me) {
  const pkg = me.account.package;
  if (!pkg || !pkg.name) return null;
  const canChange = me.settings.allowPackageChange && (me.packages || []).length > 0;
  return h('section', { class: 'panel panel-pad pkg-card' },
    h('div', { class: 'pkg-top' },
      h('span', { class: 'pkg-ico' }, icon('tv', 22)),
      h('div', { class: 'pkg-info' }, h('p', { class: 'muted' }, 'Seu pacote Wapp TV'), h('h2', {}, pkg.name))),
    canChange
      ? h('button', { class: 'btn btn-primary pkg-change', type: 'button', onclick: () => openPackageModal(me) }, icon('refresh', 18), 'Mudar pacote')
      : null);
}

function openPackageModal(me) {
  const currentName = me.account.package?.name;
  let selected = me.packages.find((p) => p.name === currentName)?.key || null;

  const groups = {};
  for (const p of me.packages) (groups[p.group] ||= []).push(p);

  const rows = [];
  const list = h('div', { class: 'pkg-list' });
  for (const [group, items] of Object.entries(groups)) {
    list.append(h('div', { class: 'pkg-group' }, group));
    for (const p of items) {
      const row = h('button', { class: `pkg-opt${p.key === selected ? ' sel' : ''}`, type: 'button' },
        h('span', { class: 'pkg-opt-name' }, p.name), h('span', { class: 'pkg-opt-check' }, icon('check', 18)));
      row.addEventListener('click', () => { selected = p.key; rows.forEach((r) => r.el.classList.toggle('sel', r.key === selected)); });
      rows.push({ el: row, key: p.key });
      list.append(row);
    }
  }

  let m;
  const cancel = h('button', { class: 'btn', type: 'button', onclick: () => m.close() }, 'Cancelar');
  const confirm = h('button', { class: 'btn btn-primary', type: 'button' }, 'Mudar pacote');
  confirm.addEventListener('click', async () => {
    if (!selected) return toast('Escolha um pacote.', 'err');
    confirm.disabled = true;
    try { await post('/me/package', { key: selected }); invalidateMe(); m.close(); toast('Pacote alterado.'); route(); }
    catch (ex) { toast(ex.message, 'err'); confirm.disabled = false; }
  });

  const body = h('div', { class: 'pkg-modal' },
    h('p', { class: 'muted' }, 'Escolha o pacote da sua Wapp TV. Quer tudo liberado? Escolha "Todos os pacotes (Completo)". A troca vale na hora e muda os canais e os filmes/séries de uma vez.'),
    list,
    h('div', { class: 'form-actions' }, cancel, confirm));
  m = modal('Mude seu pacote', body);
}

// ---------- Shell ----------
let main;
function buildShell() {
  const s = state.me.settings;
  const navLinks = (cls) => NAV.map(([href, label, ic, re]) => {
    const a = h('a', { href }, cls === 'tab' ? icon(ic, 22) : null, label);
    a._re = re;
    return a;
  });
  const desk = navLinks('desk');
  const tabs = navLinks('tab');
  main = h('main', { class: 'p-main', id: 'main', tabindex: '-1' });
  const wa = waUrl();
  root.replaceChildren(h('div', { class: 'portal' },
    h('header', { class: 'p-top' },
      h('div', { class: 'brand' }, h('span', { class: 'brand-mark' }, wappMark(24)), s.companyName),
      h('nav', { class: 'p-nav-desk', 'aria-label': 'Menu' }, desk),
      h('button', { class: 'btn btn-ghost icon-btn', 'aria-label': 'Sair', title: 'Sair', onclick: logout }, icon('logout'))),
    main,
    h('nav', { class: 'p-tabbar', 'aria-label': 'Menu' }, tabs),
    wa ? h('a', { class: 'fab-wa', href: wa, target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'Falar com o suporte no WhatsApp' }, icon('whatsapp', 28)) : null));
  return [...desk, ...tabs];
}
let links = [];

async function logout() {
  await post('/auth/logout').catch(() => {});
  state.me = null;
  renderLogin();
}

// ---------- Páginas ----------
function daysText(d) {
  if (d === null || d === undefined) return ['—', 'sem data de vencimento'];
  if (d > 1) return [String(d), 'dias restantes'];
  if (d === 1) return ['1', 'dia restante'];
  if (d === 0) return ['Hoje', 'é o último dia'];
  return [String(Math.abs(d)), Math.abs(d) === 1 ? 'dia vencido' : 'dias vencida'];
}

// Ativa a renovação automática no cartão (página pessoal /renovar/, com o plano da pessoa).
const autoRenewBtn = (primary) => { const b = h('button', { class: `btn${primary ? ' btn-primary' : ''}`, type: 'button', onclick: async () => {
  b.disabled = true;
  try { location.href = (await post('/me/auto-renew', {})).url; } catch (e) { toast(e.message, 'err'); b.disabled = false; }
} }, icon('zap', 18), 'Ativar renovação automática'); return b; };

// Aplicativo da Wapp TV, em destaque em Apps & TV. Abre a Google Play;
// sem o link da loja no painel, baixa pelo site (se estiver ligado).
function appCard() {
  const st = state.me?.settings || {};
  const viaSite = st.apkDownload && !st.playstoreUrl;
  const url = viaSite ? '/baixar/' : st.playstoreUrl;
  if (!url) return null;
  return h('section', { class: 'panel panel-pad wtv-app', 'aria-label': 'Aplicativo Wapp TV' },
    h('div', { class: 'wtv-app-top' },
      h('img', { src: '/assets/wapp-mark.png', alt: '' }),
      h('div', {}, h('h2', {}, 'Aplicativo Wapp TV'), h('p', { class: 'muted' }, viaSite ? 'Para celular Android. Entre com seu usuário e senha.' : 'Grátis na Google Play. Entre com seu usuário e senha.'))),
    h('a', { class: 'btn btn-primary wtv-app-btn', href: url, ...(viaSite ? {} : { target: '_blank', rel: 'noopener noreferrer' }) }, icon('playstore', 26), viaSite ? 'Baixar aplicativo' : 'Baixar na Google Play'),
    st.appstoreUrl ? h('a', { class: 'btn', href: st.appstoreUrl, target: '_blank', rel: 'noopener noreferrer', style: 'justify-content:center' }, 'Baixar para iPhone')
      : h('p', { class: 'muted wtv-app-ios' }, 'Ainda não disponível para iPhone.'));
}

async function pageHome() {
  const me = await freshMe();
  const a = me.account;
  const sub = await get('/me/subscription').catch(() => ({ active: false }));
  const pixAuto = await get('/me/pix-auto').catch(() => ({ available: false, active: false }));
  const [big, small] = daysText(a.daysLeft);
  const first = (a.profile.name || '').split(' ')[0];
  const code = a.situation.code;
  const d = a.daysLeft;
  // Urgência: vermelho (bloqueado/vencido) ou amarelo (vence em até 7 dias).
  const urgency = (code === 'blocked' || code === 'expired' || code === 'trial_expired' || (d !== null && d <= 0)) ? 'bad'
    : (code === 'expiring' || (code === 'trial' && d !== null && d <= 3) || (d !== null && d > 0 && d <= 7)) ? 'warn' : '';

  // Botão "Renovar": usa o link de RENOVAÇÃO próprio (cai no de assinar, senão WhatsApp).
  const renewUrl = me.settings?.renewUrl || me.settings?.createUrl;
  const renewButton = (label = 'Renovar agora') => (renewUrl
    ? h('a', { class: 'btn btn-primary', href: renewUrl, target: '_blank', rel: 'noopener noreferrer' }, icon('refresh', 18), label)
    : waButton(label, 'Quero renovar minha assinatura.'));
  // Botão "Ativar renovação automática": abre a página pessoal já no cartão, com o plano dele.
  const autoRenewButton = () => (sub.active || pixAuto.active ? null : autoRenewBtn());

  // Mostra o QR do Pix Automático (1ª cobrança + autorização das próximas) num modal,
  // com botão que COPIA o código de verdade.
  const showPixAutoQr = (r) => {
    const copyBtn = h('button', { class: 'btn btn-primary', onclick: async () => { await copyText(r.copiaCola); copyBtn.replaceChildren(icon('check', 18), 'Código copiado!'); } }, icon('copy', 18), 'Copiar código Pix');
    modal('Pix Automático', h('div', { class: 'form-grid', style: 'text-align:center' },
      h('p', { class: 'muted' }, `Pague este Pix de ${fmtMoney(r.amountCents)} para ativar. A partir daqui, a sua renovação acontece sozinha por Pix — sem precisar copiar código de novo.`),
      r.qrBase64 ? h('img', { src: r.qrBase64.startsWith('data:') ? r.qrBase64 : `data:image/png;base64,${r.qrBase64}`, alt: 'QR Code Pix', style: 'width:220px;height:220px;margin:0 auto;border-radius:12px;background:#fff;padding:8px' }) : null,
      h('div', { class: 'btn-row', style: 'justify-content:center' }, copyBtn)));
  };
  // Botão "Ativar Pix Automático" (recorrente, via Asaas). Pede o CPF (exigência do Pix
  // Automático) e mostra o 1º QR. Só aparece quando o lojista ligou o Asaas.
  const pixAutoButton = () => ((!pixAuto.available || pixAuto.active || sub.active) ? null :
    h('button', { class: 'btn', onclick: () => {
      formModal('Ativar Pix Automático', [
        { name: 'cpf', label: 'CPF', type: 'text', required: true, inputmode: 'numeric', placeholder: 'Somente números', hint: 'Necessário para o Pix Automático do seu banco.' },
      ], { submitLabel: 'Gerar Pix', note: 'Você paga um Pix agora e autoriza as próximas renovações automáticas. Dá para desligar quando quiser.', onSubmit: async (v, m) => {
        const r = await post('/me/pix-auto/activate', { cpf: v.cpf });
        m.close(); showPixAutoQr(r);
      } });
    } }, icon('zap', 18), 'Ativar Pix Automático'));
  const cancelPixAuto = async () => {
    const ok = await confirmModal('Desligar Pix Automático', 'Vamos desligar o Pix Automático. Seu acesso continua até o vencimento; depois você renova quando quiser. Deseja continuar?', { confirmLabel: 'Desligar' });
    if (!ok) return;
    try { await post('/me/pix-auto/cancel', {}); toast('Pix Automático desligado.'); location.reload(); }
    catch (e) { toast(e.message, 'err'); }
  };

  // Cartão de renovação automática (quando o cliente tem assinatura ativa no cartão).
  const removeCard = async () => {
    const ok = await confirmModal('Remover cartão', 'Vamos desligar a renovação automática. Seu acesso continua até o vencimento; depois você renova por Pix ou cadastra o cartão de novo. Deseja continuar?', { confirmLabel: 'Remover cartão' });
    if (!ok) return;
    try { await post('/me/subscription/cancel', {}); toast('Renovação automática desligada.'); location.reload(); }
    catch (e) { toast(e.message, 'err'); }
  };
  const subCard = sub.active
    ? h('section', { class: 'callout', role: 'status' }, icon('zap', 22), h('div', { class: 'grow' },
      h('strong', {}, 'Renovação automática ativa ✅'),
      h('p', { class: 'muted' }, `Seu cartão ${sub.cardMasked || 'salvo'} renova sozinho${sub.nextChargeAt ? ` · próxima cobrança em ${fmtDate(sub.nextChargeAt)}` : ''}.`),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn btn-sm', onclick: removeCard }, icon('trash', 16), 'Remover cartão'))))
    : (pixAuto.active
      ? h('section', { class: 'callout', role: 'status' }, icon('zap', 22), h('div', { class: 'grow' },
        h('strong', {}, 'Pix Automático ativo ✅'),
        h('p', { class: 'muted' }, 'Sua renovação acontece sozinha por Pix, sem precisar copiar código toda vez.'),
        h('div', { class: 'btn-row' }, h('button', { class: 'btn btn-sm', onclick: cancelPixAuto }, icon('trash', 16), 'Desligar Pix Automático'))))
      : (d !== null && d > 7 && code !== 'blocked' && !a.isTrial && code !== 'trial'
        ? h('section', { class: 'callout' }, icon('zap', 22), h('div', { class: 'grow' }, h('strong', {}, 'Não quer se preocupar com o vencimento?'),
          h('p', { class: 'muted' }, 'Deixe seu cartão salvo e o acesso renova sozinho.'), h('div', { class: 'btn-row' }, autoRenewBtn()))) : null));

  let callout = null;
  if (code === 'blocked') {
    callout = h('div', { class: 'callout bad', role: 'status' }, icon('lock', 22), h('div', { class: 'grow' },
      h('strong', {}, 'Sua conta está bloqueada'), h('p', { class: 'muted' }, 'Fale com o suporte para entender o motivo e regularizar.'), waButton('Falar com o suporte', 'Minha conta aparece como bloqueada.')));
  } else if (code === 'expired' || code === 'trial_expired') {
    callout = h('div', { class: 'callout bad', role: 'status' }, icon('alert', 22), h('div', { class: 'grow' },
      h('strong', {}, code === 'trial_expired' ? 'Seu período de teste terminou' : 'Sua assinatura venceu'),
      h('p', { class: 'muted' }, 'Renove agora para voltar a assistir na hora.'),
      h('div', { class: 'btn-row' }, renewButton('Renovar agora'), autoRenewButton(), pixAutoButton())));
  } else if (code === 'expiring' || (code === 'trial' && d !== null && d <= 3)) {
    const quando = d === 0 ? 'Vence hoje!' : d === 1 ? 'Vence amanhã' : `Faltam ${d} dias`;
    callout = h('div', { class: 'callout warn', role: 'status' }, icon('clock', 22), h('div', { class: 'grow' },
      h('strong', {}, `${quando} — vence em ${fmtDate(a.expDate)}`),
      h('p', { class: 'muted' }, 'Fica ligado: renove antes para não ficar sem acesso.'),
      h('div', { class: 'btn-row' }, renewButton('Renovar agora'), autoRenewButton(), pixAutoButton())));
  }

  return h('div', { class: 'p-main-inner form-grid' },
    h('section', { class: 'panel hero', 'aria-label': 'Situação da assinatura' },
      h('div', {}, h('p', { class: 'hero-hello' }, first ? `Olá, ${first}` : `Olá, ${a.username}`), pill(a.situation)),
      h('div', { class: 'hero-days' }, h('strong', { class: urgency }, big), h('span', {}, small)),
      meter({ ...a, situation: a.situation }, { big: true }),
      h('div', { class: 'hero-facts' },
        h('div', { class: 'fact' }, h('span', {}, 'Plano'), h('strong', {}, a.plan.name || '—')),
        h('div', { class: 'fact' }, h('span', {}, 'Vencimento'), h('strong', { class: 'num' }, fmtDate(a.expDate))),
        h('div', { class: 'fact' }, h('span', {}, 'Usuário'), h('strong', {}, a.username)),
        h('div', { class: 'fact' }, h('span', {}, 'Último pagamento'), h('strong', { class: 'num' }, me.lastPayment ? `${fmtMoney(me.lastPayment.amountCents)} · ${fmtDate(me.lastPayment.paidAt)}` : '—')))),
    callout,
    code === 'blocked' ? null : h('section', { class: 'callout', 'aria-label': 'Ativar na TV' }, icon('tv', 22), h('div', { class: 'grow' },
      h('strong', {}, 'Quer assistir na sua TV?'),
      h('p', { class: 'muted' }, 'Escolha o aplicativo da sua TV, veja como instalar e ative por aqui.'),
      h('div', { class: 'btn-row' }, h('a', { class: 'btn btn-primary', href: '#/aplicativos' }, icon('tv', 18), 'Ativar na minha TV')))),
    subCard,
    packageCard(me),
    a.addons.length ? h('section', { class: 'panel panel-pad' }, h('h2', {}, 'Adicionais'), h('p', { class: 'muted' }, a.addons.join(', '))) : null,
    h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', {}, 'Precisa de ajuda?')),
      h('div', { class: 'panel-pad form-grid' },
        h('p', { class: 'muted' }, me.settings.supportHours ? `Atendimento: ${me.settings.supportHours}` : 'Fale com a gente quando precisar.'),
        h('div', { class: 'btn-row' }, waButton(), h('a', { class: 'btn', href: '#/suporte' }, icon('chat', 18), 'Abrir chamado')))));
}

async function pageContent() {
  const r = await get('/content');
  const section = (title, items) => (items && items.length
    ? h('section', { class: 'panel panel-pad form-grid' }, h('h2', {}, title),
      h('div', { class: 'content-grid' }, items.map((it) => h('div', { class: 'content-card' },
        it.img
          ? h('img', { class: 'content-img', src: it.img, alt: '', loading: 'lazy' })
          : h('div', { class: 'content-img ph' }, icon('tv', 26)),
        h('div', { class: 'content-name' }, it.name)))))
    : null);
  const has = (r.movies && r.movies.length) || (r.series && r.series.length);
  return h('div', { class: 'form-grid' },
    h('h1', {}, 'Conteúdos'),
    h('p', { class: 'muted' }, 'Novidades adicionadas recentemente na sua Wapp TV.'),
    section('Filmes recém-adicionados', r.movies),
    section('Séries recém-adicionadas', r.series),
    has ? null : empty('Os conteúdos adicionados recentemente vão aparecer aqui.'));
}

// Aplicativos (do fornecedor) que o cliente pode ativar + tutoriais por TV.
async function pageApps() {
  // Pede a ativação ao fornecedor e espera o RESULTADO: só diz "ativado" quando foi mesmo.
  const run = async (app, body, { form, retry }) => {
    const m = modal(`Ativar ${app.name}`, h('div', { class: 'form-grid' }, h('p', {}, 'Ativando… isso pode levar até 1 minuto.'), h('div', { class: 'spin-row' }, spinner())));
    let open = true; const bodyBox = m.box.querySelector('.modal-body');
    const close = m.close; m.close = () => { open = false; close(); };
    const show = (...kids) => bodyBox.replaceChildren(h('div', { class: 'form-grid' }, ...kids.filter(Boolean)));
    const failed = (text) => show(h('div', { class: 'error-box' }, text),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn btn-primary', onclick: () => { m.close(); retry(); } }, 'Tentar de novo'),
        waButton('Pedir ajuda no WhatsApp', `Tentei ativar o ${app.name} na minha TV e não funcionou. Pode me ajudar?`)));
    let r;
    try { r = await post('/me/apps', { nameApp: app.code, ...body }); } catch (ex) { failed(ex.message); return; }
    for (let n = 0; r.status === 'pending' && n < 25 && open && m.box.isConnected; n++) {
      await new Promise((ok) => setTimeout(ok, n < 5 ? 2000 : 4000));
      try { r = { ...r, ...(await get(`/me/apps/${r.id}`)) }; } catch { /* tenta de novo */ }
    }
    loadMine();
    if (!m.box.isConnected) return;
    if (r.status === 'failed') { failed(app.loginOnly ? 'O aplicativo não aceitou a ativação agora.' : 'O aplicativo recusou a ativação. Confira o MAC e a Device key: precisam estar iguais aos da tela da TV.'); return; }
    if (r.status !== 'success') { show(h('p', {}, 'O pedido foi enviado e ainda está sendo processado. Você pode fechar: o resultado aparece em "Minhas ativações".')); return; }
    if (!app.loginOnly) { show(h('p', {}, h('strong', {}, `${app.name} ativado! 🎉`)), h('p', {}, 'Na TV, feche o aplicativo e abra de novo. Sua lista já vai estar lá.')); return; }
    const cred = await get('/me/credentials').catch(() => ({ username: state.me?.account?.username || '', password: '' }));
    const row = (label, val) => h('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid var(--line)' }, h('span', { class: 'muted' }, label), h('strong', { style: 'font-size:1.05rem' }, val || '—'));
    show(h('p', {}, h('strong', {}, `${app.name} ativado! 🎉`)), h('p', {}, 'Abra o aplicativo e entre com seu usuário e senha:'),
      h('div', { style: 'background:rgba(34,197,94,.08);border:1px solid var(--line);border-radius:12px;padding:4px 14px' }, row('Usuário', cred.username), row('Senha', cred.password)),
      cred.password ? h('button', { class: 'btn btn-sm', onclick: () => copyText(`Usuário: ${cred.username}\nSenha: ${cred.password}`) }, icon('copy', 16), 'Copiar dados') : null);
  };

  const askDevice = (app, prev = {}) => {
    const mac = h('input', { class: 'input', placeholder: 'Ex.: 00:1A:2B:3C:4D:5E', autocomplete: 'off', value: prev.mac || '' });
    const device = h('input', { class: 'input', placeholder: 'Device key / código do dispositivo', autocomplete: 'off', value: prev.deviceKey || '' });
    const pl = h('input', { class: 'input', value: prev.namePlaylist || 'Wapp TV', autocomplete: 'off' });
    const form = h('form', { class: 'form-grid' },
      h('div', { class: 'field' }, h('label', {}, 'MAC do aparelho'), mac, h('span', { class: 'hint' }, 'Abra o aplicativo na TV: o MAC e a Device key aparecem na tela ou nas configurações.')),
      h('div', { class: 'field' }, h('label', {}, 'Device key'), device, h('span', { class: 'hint' }, 'Se o aplicativo não mostrar, deixe em branco.')),
      h('div', { class: 'field' }, h('label', {}, 'Nome da lista'), pl),
      h('p', { class: 'note-box' }, 'Deixe o aplicativo aberto na TV até terminar.'),
      h('button', { class: 'btn btn-primary', type: 'submit' }, 'Ativar'));
    const m = modal(`Ativar ${app.name}`, form);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!mac.value.trim()) { toast('Informe o MAC que aparece na TV.', 'err'); mac.focus(); return; }
      const body = { mac: mac.value.trim(), deviceKey: device.value.trim() || undefined, namePlaylist: pl.value.trim() };
      m.close(); run(app, body, { retry: () => askDevice(app, body) });
    });
  };
  // Zuxo Player: não passa pela ativação. Mostra o código do provedor e o acesso do cliente.
  const isZuxo = (name) => /zuxo/i.test(String(name || ''));
  const showZuxo = async (name, logo) => {
    const m = modal(name, h('div', { class: 'spin-row' }, spinner()));
    let c;
    try { c = await get('/me/credentials'); } catch { c = { username: state.me?.account?.username || '', password: '', zuxoCode: '' }; }
    const row = (label, val) => h('div', { class: 'cred-row' }, h('span', { class: 'muted' }, label), h('strong', {}, val || '—'),
      val ? h('button', { class: 'btn btn-ghost btn-sm', type: 'button', 'aria-label': `Copiar ${label.toLowerCase()}`, onclick: () => copyText(val) }, icon('copy', 16)) : h('span', {}));
    m.box.querySelector('.modal-body').replaceChildren(h('div', { class: 'form-grid' },
      h('div', { style: 'text-align:center' }, h('img', { src: logo || '/assets/zuxo-player.webp', alt: '', style: 'width:84px;height:84px;border-radius:20px;object-fit:cover' })),
      h('p', { style: 'text-align:center;margin:0' }, 'Abra o aplicativo na TV e digite:'),
      h('div', { class: 'cred-box' }, row('Código', c.zuxoCode), row('Usuário', c.username), row('Senha', c.password)),
      h('div', { style: 'text-align:center' }, h('p', { class: 'muted', style: 'margin:0 0 8px' }, 'Precisa de ajuda?'),
        waButton('Chamar no WhatsApp', `Preciso de ajuda para usar o ${name} na minha TV.`))));
  };
  const onActivate = (app) => (isZuxo(app.name) || isZuxo(app.code) ? showZuxo(app.name, app.logo) : app.loginOnly ? run(app, {}, { retry: () => onActivate(app) }) : askDevice(app));

  // Pedidos já feitos, com o resultado.
  const mineBox = h('div', {});
  const loadMine = async () => {
    let items = []; try { items = (await get('/me/apps')).items || []; } catch { /* sem lista */ }
    const ST = { success: ['Ativado', 'active'], failed: ['Não ativou', 'expired'], pending: ['Processando', 'expiring'] };
    mineBox.replaceChildren(...(items.length ? [h('h3', { style: 'margin:0 0 6px' }, 'Minhas ativações'), h('div', { class: 'rows' }, items.map((a) => h('div', { class: 'row' },
      h('div', { class: 'who' }, h('strong', {}, apps.find((x) => x.code === a.app)?.name || a.app), h('span', { class: 'num' }, [a.mac, fmtDateTime(a.at)].filter(Boolean).join(' · '))),
      h('span', { class: `pill ${ST[a.status][1]}` }, ST[a.status][0]))))] : []));
  };

  let apps = [];
  try { apps = (await get('/apps-list')).items || []; } catch { apps = []; }
  for (const a of apps) if (!a.logo && isZuxo(a.name)) a.logo = '/assets/zuxo-player.webp';
  const appsGrid = apps.length
    ? h('div', { class: 'apps-grid' }, apps.map((a) => {
      // A seta aparece SEMPRE: ao tocar, mostra em quais TVs o app funciona.
      // Se o lojista ainda não informou as TVs desse app, mostra um texto padrão.
      const tvsText = a.tvs || 'Compatível com a maioria das Smart TVs (Samsung, LG, Android TV), TV Box e celular. Na dúvida sobre o seu aparelho, fale com o suporte.';
      const tvsBox = h('div', { class: 'app-tvs', hidden: true },
        h('div', {}, h('strong', {}, 'Funciona em: '), tvsText),
        a.tutorial ? h('div', { style: 'margin-top:10px;padding-top:10px;border-top:1px solid var(--line)' },
          h('strong', {}, 'Como colocar na TV:'),
          h('p', { style: 'margin:4px 0 0;white-space:pre-wrap' }, a.tutorial)) : null);
      const chev = h('button', { class: 'btn btn-ghost btn-sm app-chev', type: 'button', 'aria-label': 'Ver em quais TVs funciona e como instalar' },
        h('span', { class: 'app-chev-tx' }, 'Ver TVs'), icon('chevron', 15));
      chev.onclick = () => { tvsBox.hidden = !tvsBox.hidden; chev.classList.toggle('open', !tvsBox.hidden); };
      return h('div', { class: 'app-card-wrap' },
        h('div', { class: 'app-card' },
          a.logo ? h('img', { class: 'app-ico-img', src: a.logo, alt: '' }) : h('div', { class: 'app-ico' }, icon('tv', 26)),
          h('div', { class: 'app-info' }, h('strong', {}, a.name)),
          chev,
          h('button', { class: 'btn btn-sm btn-primary', onclick: () => onActivate(a) }, isZuxo(a.name) || isZuxo(a.code) ? 'Ver código' : 'Ativar')),
        tvsBox);
    }))
    : empty('A lista de aplicativos não pôde ser carregada agora. Tente de novo em instantes ou fale com o suporte.');

  loadMine();

  // Aplicativos recomendados (editados pelo lojista). Cada item abre/fecha.
  let recommended = [];
  try { recommended = (await get('/portal-apps')).items || []; } catch { recommended = []; }
  // O site manda pegar o código do Zuxo aqui: garante que ele sempre apareça na aba.
  for (const g of recommended) if (!g.logo && isZuxo(g.name)) g.logo = '/assets/zuxo-player.webp';
  if (![...recommended, ...apps].some((x) => isZuxo(x.name) || isZuxo(x.code))) recommended = [{ name: 'Zuxo Player', logo: '/assets/zuxo-player.webp' }, ...recommended];
  const guides = recommended.length
    ? h('div', { class: 'form-grid' }, recommended.map((g) => {
      const body = h('div', { class: 'guide-steps', hidden: true },
        g.description ? h('p', { style: 'margin:0;white-space:pre-wrap' }, g.description) : null,
        g.tvs ? h('p', { class: 'guide-tvs' }, h('strong', {}, 'Funciona em: '), g.tvs) : null);
      const head = h('button', { class: 'guide-head', type: 'button' },
        g.logo ? h('img', { class: 'guide-logo', src: g.logo, alt: '' }) : icon('tv', 18),
        h('span', { class: 'grow' }, g.name), icon('chevron', 16));
      head.onclick = isZuxo(g.name) ? () => showZuxo(g.name, g.logo) : () => { body.hidden = !body.hidden; head.classList.toggle('open', !body.hidden); };
      return h('div', { class: 'guide-item' }, head, body);
    }))
    : h('p', { class: 'muted' }, 'Em breve: recomendações de aplicativos.');

  return h('div', { class: 'form-grid' },
    h('h1', {}, 'Aplicativos e TVs'),
    appCard(),
    h('section', { class: 'panel panel-pad form-grid' },
      h('h2', {}, 'Ative nos seus aparelhos'),
      h('p', { class: 'muted' }, 'Escolha o aplicativo da sua TV e solicite a ativação. Toque na seta (›) de cada app para ver em quais TVs ele funciona.'),
      appsGrid, mineBox),
    h('section', { class: 'panel panel-pad form-grid' },
      h('h2', {}, 'Aplicativos recomendados'),
      h('p', { class: 'muted' }, 'Toque em cada aplicativo para ver a explicação e as TVs que funcionam.'),
      guides));
}

async function pagePayments() {
  const r = await get('/payments');
  const renewUrl = state.me?.settings?.renewUrl || state.me?.settings?.createUrl || '/checkout/';
  const renewExternal = renewUrl.startsWith('http');
  const payBtn = h('a', { class: 'btn btn-primary', href: renewUrl, target: renewExternal ? '_blank' : null, rel: 'noopener noreferrer' }, icon('refresh', 18), 'Renovar / pagar assinatura');
  const [sub, pixAuto] = await Promise.all([get('/me/subscription').catch(() => ({})), get('/me/pix-auto').catch(() => ({}))]);
  const autoOn = sub.active ? `Renovação automática ativa ✅ Cartão ${sub.cardMasked || 'salvo'}${sub.nextChargeAt ? `, próxima cobrança em ${fmtDate(sub.nextChargeAt)}` : ''}.` : pixAuto.active ? 'Pix Automático ativo ✅' : '';
  const autoBtn = autoOn ? null : autoRenewBtn();
  return h('div', { class: 'form-grid' },
    h('h1', {}, 'Pagamentos'),
    h('section', { class: 'panel panel-pad form-grid' },
      h('h2', {}, 'Renovar assinatura'),
      h('p', { class: 'muted' }, 'Renove ou pague sua assinatura Wapp TV com segurança.'),
      autoOn ? h('p', {}, h('strong', {}, autoOn)) : null,
      h('div', { class: 'btn-row' }, payBtn, autoBtn),
      h('div', { class: 'btn-row' }, waButton('Falar no WhatsApp', 'Quero renovar/pagar minha assinatura.'))),
    h('section', { class: 'panel' },
      h('div', { class: 'panel-head panel-pad' }, h('h2', {}, 'Meus pagamentos')),
      r.items.length
        ? h('div', { class: 'rows' }, r.items.map((p) => h('div', { class: 'row' },
          h('div', { class: 'who' }, h('strong', { class: 'num' }, fmtMoney(p.amountCents)),
            h('span', { class: 'num' }, [fmtDate(p.paidAt), METHODS[p.method] || p.method, p.periodMonths ? `${p.periodMonths} mês(es)` : null, p.periodDays ? `${p.periodDays} dia(s)` : null].filter(Boolean).join(' · '))),
          h('span', { class: 'pill active' }, 'Confirmado'))))
        : empty('Você ainda não tem pagamentos registrados. Depois de pagar, seu histórico aparece aqui.')));
}

const TSTATUS = { open: ['Aguardando resposta', 'expiring'], answered: ['Respondido', 'active'], closed: ['Encerrado', ''] };

async function pageSupport() {
  const [tickets, me] = [await get('/tickets'), state.me];
  const subject = h('input', { class: 'input', id: 't-subject', maxlength: 120, required: true });
  const body = h('textarea', { class: 'input', id: 't-body', maxlength: 4000, required: true });
  const send = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Enviar chamado');
  const form = h('form', { class: 'panel' },
    h('div', { class: 'form-section' }, h('h3', {}, 'Abrir chamado'),
      h('div', { class: 'form-grid' },
        h('div', { class: 'field' }, h('label', { for: 't-subject' }, 'Assunto'), subject),
        h('div', { class: 'field' }, h('label', { for: 't-body' }, 'Mensagem'), body))),
    h('div', { class: 'form-actions' }, send));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    send.disabled = true;
    try {
      const r = await post('/tickets', { subject: subject.value.trim(), body: body.value.trim() });
      toast('Chamado enviado. Responderemos por aqui.');
      location.hash = `#/suporte/${r.ticket.id}`;
    } catch (ex) { toast(ex.message, 'err'); send.disabled = false; }
  });
  const faq = me?.settings?.faq || [];
  return h('div', { class: 'form-grid' },
    h('h1', {}, 'Suporte'),
    h('section', { class: 'panel panel-pad form-grid' },
      h('p', {}, 'O jeito mais rápido é pelo WhatsApp.'),
      me?.settings?.supportHours ? h('p', { class: 'muted' }, `Atendimento: ${me.settings.supportHours}`) : null,
      h('div', {}, waButton() || h('p', { class: 'muted' }, 'O WhatsApp de suporte ainda não foi configurado. Use o formulário abaixo.'))),
    faq.length ? h('section', { class: 'panel faq' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Perguntas frequentes')),
      faq.map((f) => h('details', {}, h('summary', {}, f.q), h('p', {}, f.a)))) : null,
    tickets.items.length ? h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Meus chamados')),
      h('div', { class: 'rows' }, tickets.items.map((t) => h('a', { class: 'row', href: `#/suporte/${t.id}` },
        h('div', { class: 'who' }, h('strong', {}, t.subject), h('span', { class: 'num' }, fmtDateTime(t.updated_at))),
        h('span', { class: `pill ${TSTATUS[t.status][1]}` }, TSTATUS[t.status][0]))))) : null,
    form);
}

async function pageTicket(id) {
  const r = await get(`/tickets/${id}`);
  const t = r.ticket;
  const text = h('textarea', { class: 'input', id: 'reply', maxlength: 4000, required: true });
  const send = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Enviar');
  const form = t.status === 'closed'
    ? h('div', { class: 'form-section muted' }, 'Este chamado foi encerrado. Se precisar, abra um novo.')
    : h('form', { class: 'form-section' }, h('div', { class: 'field' }, h('label', { for: 'reply' }, 'Responder'), text), h('div', { class: 'form-actions' }, send));
  form.addEventListener?.('submit', async (e) => {
    e.preventDefault();
    send.disabled = true;
    try {
      await post(`/tickets/${id}/reply`, { body: text.value.trim() });
      route();
    } catch (ex) { toast(ex.message, 'err'); send.disabled = false; }
  });
  return h('div', { class: 'form-grid' },
    h('div', {}, h('a', { class: 'btn btn-ghost btn-sm', href: '#/suporte' }, icon('back', 18), 'Suporte')),
    h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', {}, t.subject), h('span', { class: 'spacer' }), h('span', { class: `pill ${TSTATUS[t.status][1]}` }, TSTATUS[t.status][0])),
      h('div', { class: 'thread' }, r.messages.map((m) => h('div', { class: `msg ${m.author === 'customer' ? 'mine' : ''}` }, m.body,
        h('small', {}, `${m.author === 'customer' ? 'Você' : 'Suporte'} · ${fmtDateTime(m.createdAt)}`)))),
      form));
}

async function pageAccount() {
  const me = await freshMe();
  const a = me.account;
  const name = h('input', { class: 'input', id: 'a-name', maxlength: 120, value: a.profile.name || '' });
  const email = h('input', { class: 'input', id: 'a-email', type: 'email', maxlength: 160, value: a.profile.email || '' });
  const wa = h('input', { class: 'input', id: 'a-wa', inputmode: 'tel', value: a.whatsapp || '', placeholder: '+5585999999999' });
  const save = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Salvar dados');
  const dataForm = h('form', { class: 'panel' },
    h('div', { class: 'form-section' }, h('h3', {}, 'Meus dados'),
      h('div', { class: 'form-grid two' },
        h('div', { class: 'field' }, h('label', { for: 'a-name' }, 'Nome'), name),
        h('div', { class: 'field' }, h('label', { for: 'a-email' }, 'E-mail'), email),
        h('div', { class: 'field full' }, h('label', { for: 'a-wa' }, 'WhatsApp (com DDD e código do país)'), wa))),
    h('div', { class: 'form-actions' }, save));
  dataForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = {};
    if (name.value.trim() !== (a.profile.name || '')) body.name = name.value.trim();
    if (email.value.trim() !== (a.profile.email || '')) body.email = email.value.trim();
    if (wa.value.trim() && wa.value.trim() !== (a.whatsapp || '')) body.whatsapp = wa.value.trim();
    if (!Object.keys(body).length) return toast('Nenhuma alteração.');
    save.disabled = true;
    try { await patch('/me', body); invalidateMe(); toast('Dados salvos.'); route(); } catch (ex) { toast(ex.message, 'err'); save.disabled = false; }
  });

  let pwForm = null;
  if (me.settings.allowPasswordChange) {
    const cur = h('input', { class: 'input', id: 'p-cur', type: 'password', autocomplete: 'current-password', required: true });
    const nw = h('input', { class: 'input', id: 'p-new', type: 'password', autocomplete: 'new-password', minlength: 6, maxlength: 60, required: true });
    const cf = h('input', { class: 'input', id: 'p-conf', type: 'password', autocomplete: 'new-password', required: true });
    const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Trocar senha');
    pwForm = h('form', { class: 'panel' },
      h('div', { class: 'form-section' }, h('h3', {}, 'Trocar senha'),
        h('p', { class: 'note-box' }, 'Esta é a mesma senha dos seus aplicativos. Depois de trocar, entre com a nova senha em todos eles.'),
        h('div', { class: 'form-grid' },
          h('div', { class: 'field' }, h('label', { for: 'p-cur' }, 'Senha atual'), cur),
          h('div', { class: 'field' }, h('label', { for: 'p-new' }, 'Nova senha'), nw, h('span', { class: 'hint' }, 'De 6 a 60 caracteres: letras, números e @ # $ % & * _ - . !')),
          h('div', { class: 'field' }, h('label', { for: 'p-conf' }, 'Repita a nova senha'), cf))),
      h('div', { class: 'form-actions' }, btn));
    pwForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (nw.value !== cf.value) return toast('As senhas novas não conferem.', 'err');
      btn.disabled = true;
      try { await post('/me/password', { current: cur.value, next: nw.value }); pwForm.reset(); toast('Senha trocada.'); } catch (ex) { toast(ex.message, 'err'); } finally { btn.disabled = false; }
    });
  }

  // Atalho para a aba "Indique e Ganhe" (o programa completo fica lá).
  const refCard = h('a', { class: 'panel panel-pad row', href: '#/indique', style: 'text-decoration:none' },
    h('div', { class: 'who' }, h('strong', {}, 'Indique e Ganhe 🎁'), h('span', { class: 'muted' }, 'Ganhe R$ por cada amigo que assinar')),
    icon('chevron', 20));

  return h('div', { class: 'form-grid' },
    h('h1', {}, 'Minha conta'),
    h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', {}, 'Assinatura')),
      h('dl', { class: 'kv' },
        h('dt', {}, 'Usuário'), h('dd', {}, a.username),
        h('dt', {}, 'Situação'), h('dd', {}, pill(a.situation)),
        h('dt', {}, 'Plano'), h('dd', {}, a.plan.name || '—'),
        h('dt', {}, 'Vencimento'), h('dd', { class: 'num' }, fmtDateTime(a.expDate)),
        h('dt', {}, 'Cliente desde'), h('dd', { class: 'num' }, fmtDate(a.createdAt)))),
    refCard,
    dataForm, pwForm,
    h('button', { class: 'btn', onclick: logout }, icon('logout', 18), 'Sair'));
}

// ---------- Indique e Ganhe ----------
const PIX_TYPES = [['cpf_cnpj', 'CPF/CNPJ'], ['email', 'E-mail'], ['phone', 'Telefone'], ['random', 'Chave aleatória']];
const parseReais = (s) => Math.round((parseFloat(String(s).replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.')) || 0) * 100);
function daysLabel(n) {
  const mo = Math.floor(n / 30); const rem = n - mo * 30;
  const parts = [];
  if (mo > 0) parts.push(`${mo} ${mo > 1 ? 'meses' : 'mês'}`);
  if (rem > 0) parts.push(`${rem} dias`);
  return parts.join(' e ') || `${n} dias`;
}
const COMM_STATUS = {
  pending: ['Aguardando validação', 'expiring'],
  valid: ['Aprovada', 'active'],
  redeemed: ['Resgatada', 'active'],
  invalid: ['Recusada', 'expired'],
  paid: ['Paga', 'active'],
};

async function pageIndique() {
  const d = await get('/me/indique');
  if (!d.enabled) return h('div', { class: 'form-grid' }, h('h1', {}, 'Indique e Ganhe'), errorBox('O programa de indicações está indisponível no momento.'));
  const b = d.balance;
  const brl = (c) => fmtMoney(c);
  // Link de indicação sempre leva ao checkout do SITE (com o código aplicado),
  // nunca ao portal do cliente — é onde um visitante novo assina.
  const base = location.origin + '/checkout/';
  const link = base + '?ref=' + encodeURIComponent(d.code);
  const shareMsg = `Vem pra Wapp TV! 📺 Assine com o meu código ${d.code} e ganhe ${d.discountPercent}% de desconto na primeira assinatura. ${link}`;
  const waShare = `https://wa.me/?text=${encodeURIComponent(shareMsg)}`;
  const reload = () => route();

  // ----- Resumo financeiro -----
  const stat = (label, val) => h('div', { style: 'background:var(--card-2,rgba(255,255,255,.04));border:1px solid var(--line);border-radius:12px;padding:12px;text-align:center' },
    h('div', { class: 'num', style: 'font-size:1.25rem;font-weight:800' }, val),
    h('div', { class: 'muted', style: 'font-size:.78rem;margin-top:2px' }, label));
  const resumo = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Resumo financeiro'),
    h('div', { style: 'background:linear-gradient(135deg,#123d24,#22c55e);border-radius:14px;padding:16px;color:#fff;display:flex;justify-content:space-between;align-items:center' },
      h('span', { style: 'opacity:.9' }, 'Saldo disponível'),
      h('strong', { style: 'font-size:1.8rem' }, brl(b.availableCents))),
    h('div', { style: 'display:grid;grid-template-columns:repeat(3,1fr);gap:10px' },
      stat('Indicações', String(b.totalCount)),
      stat('Aguardando', String(b.pendingCount)),
      stat('Aprovadas', String(b.approvedCount)),
      stat('Recusadas', String(b.rejectedCount)),
      stat('Já recebido', brl(b.paidCents)),
      stat('Em análise', brl(b.reservedCents))),
    h('p', { class: 'muted', style: 'font-size:.85rem' }, `Comissão de ${brl((d.commissionTiers && d.commissionTiers.base) || d.commissionCents)} a ${brl((d.commissionTiers && d.commissionTiers.m12) || d.commissionCents)} por compra válida (conforme o plano) · saque mínimo em dinheiro ${brl(d.minPayoutCents)}.`));

  // ----- Código + compartilhar -----
  const codigo = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Seu código de indicação'),
    h('div', { class: 'ref-code' },
      h('div', { class: 'ref-code-box' }, h('span', { class: 'muted' }, 'Código'), h('code', { class: 'ref-code-val' }, d.code)),
      h('button', { class: 'btn btn-sm', onclick: () => copyText(d.code) }, icon('copy', 16), 'Copiar')),
    h('div', { class: 'btn-row' },
      h('a', { class: 'btn btn-primary', href: waShare, target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp', 18), 'Compartilhar no WhatsApp'),
      h('button', { class: 'btn', onclick: () => copyText(link) }, icon('copy', 18), 'Copiar link')),
    h('p', { class: 'muted', style: 'font-size:.82rem' }, 'Quem abrir seu link já entra no checkout com seu código aplicado e ganha o desconto na primeira assinatura.'));

  // ----- Resgate: Pix ou dias -----
  const resgate = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Usar meu saldo'),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn btn-primary', onclick: openPix }, icon('wallet', 18), 'Solicitar por Pix'),
      h('button', { class: 'btn', onclick: openDays }, icon('clock', 18), 'Trocar por dias')),
    h('div', { class: 'row', style: 'justify-content:space-between' },
      h('div', { class: 'who' }, h('strong', {}, 'Chave Pix'), h('span', { class: 'muted' }, d.pixKey ? `${PIX_TYPES.find((t) => t[0] === d.pixKey.type)?.[1] || ''}: ${d.pixKey.masked}` : 'Não cadastrada')),
      h('button', { class: 'btn btn-sm', onclick: () => openPixKey() }, icon('key', 16), d.pixKey ? 'Alterar' : 'Cadastrar')));

  // ----- Histórico -----
  const histRows = d.history.length
    ? h('div', { class: 'rows' }, d.history.map((it) => {
      const [label, cls] = COMM_STATUS[it.status] || [it.status, ''];
      return h('div', { class: 'row' },
        h('div', { class: 'who' }, h('strong', {}, it.buyer), h('span', { class: 'muted num' }, `${fmtDate(it.createdAt)} · ${brl(it.amountCents)}`)),
        h('span', { class: `pill ${cls}` }, label));
    }))
    : empty('Você ainda não tem indicações. Compartilhe seu código!');
  const historico = h('section', { class: 'panel panel-pad form-grid' }, h('h2', {}, 'Histórico de indicações'), histRows);

  // ----- Tabela de comissão por tempo de plano -----
  const t = d.commissionTiers || { base: d.commissionCents, m3: d.commissionCents, m6: d.commissionCents, m12: d.commissionCents };
  const tierRow = (plano, valor) => h('div', { style: 'display:flex;justify-content:space-between;padding:7px 0;border-top:1px solid var(--line)' },
    h('span', { class: 'muted' }, plano), h('strong', { style: 'color:var(--accent)' }, valor));
  const comissao = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Quanto você ganha por indicação'),
    h('p', { class: 'muted', style: 'font-size:.86rem;margin:0' }, 'A comissão depende do plano que a pessoa assinar — quanto maior o plano, maior a sua comissão:'),
    h('div', {},
      tierRow('Plano de 1 mês', brl(t.base)),
      tierRow('Plano de 3 meses', brl(t.m3)),
      tierRow('Plano de 6 meses', brl(t.m6)),
      tierRow('Plano de 1 ano', brl(t.m12))));

  // ----- Como funciona -----
  const como = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Como funciona o Indique e Ganhe?'),
    h('ol', { style: 'margin:0;padding-left:18px;line-height:1.7' },
      h('li', {}, 'Compartilhe seu código exclusivo com amigos e familiares.'),
      h('li', {}, `Quando alguém assinar usando seu código, essa pessoa ganha ${d.discountPercent}% de desconto na primeira assinatura.`),
      h('li', {}, `Depois da compra confirmada e da assinatura ativada, você ganha a comissão (de ${brl((d.commissionTiers && d.commissionTiers.base) || d.commissionCents)} a ${brl((d.commissionTiers && d.commissionTiers.m12) || d.commissionCents)}, conforme o tempo do plano que a pessoa assinar).`),
      h('li', {}, 'Continue indicando e acumulando recompensas.'),
      h('li', {}, `Ao atingir ${brl(d.minPayoutCents)} de saldo, você pode solicitar o pagamento via Pix.`),
      h('li', {}, 'Ou use seu saldo para trocar por dias de assinatura, na hora.')),
    h('p', { class: 'muted', style: 'font-size:.85rem' }, 'As solicitações de Pix passam por uma análise para confirmar que as compras foram realmente aprovadas. Depois da aprovação, o pagamento é feito manualmente. Seu histórico fica sempre disponível aqui.'));

  // ====== Modais ======
  function openPixKey(then) {
    const typeSel = h('select', { class: 'input' }, PIX_TYPES.map(([v, l]) => h('option', { value: v }, l)));
    if (d.pixKey) typeSel.value = d.pixKey.type;
    const keyInp = h('input', { class: 'input', placeholder: 'Sua chave Pix' });
    const err = h('div', { class: 'coupon-msg err', style: 'display:none' });
    const save = h('button', { class: 'btn btn-primary btn-block' }, 'Salvar chave Pix');
    save.onclick = async () => {
      err.style.display = 'none'; save.disabled = true;
      try { await post('/me/pix-key', { type: typeSel.value, key: keyInp.value.trim() }); m.close(); toast('Chave Pix salva.'); then ? then() : reload(); }
      catch (e) { err.style.display = 'block'; err.textContent = e.message; save.disabled = false; }
    };
    const m = modal('Cadastrar chave Pix', h('div', { class: 'form-grid' },
      h('p', { class: 'muted', style: 'font-size:.86rem' }, 'Sua chave fica protegida (criptografada). Nunca pedimos senha do GOV.BR.'),
      h('div', { class: 'field' }, h('label', {}, 'Tipo'), typeSel),
      h('div', { class: 'field' }, h('label', {}, 'Chave'), keyInp),
      err, save));
  }

  function openPix() {
    if (!d.pixKey) { toast('Cadastre sua chave Pix primeiro.', 'err'); openPixKey(() => openPix()); return; }
    if (b.availableCents < d.minPayoutCents) { toast(`Saldo mínimo para saque: ${brl(d.minPayoutCents)}.`, 'err'); return; }
    const amount = h('input', { class: 'input', inputmode: 'decimal', value: (b.availableCents / 100).toFixed(2).replace('.', ',') });
    const err = h('div', { class: 'coupon-msg err', style: 'display:none' });
    const send = h('button', { class: 'btn btn-primary btn-block' }, 'Solicitar saque');
    send.onclick = async () => {
      err.style.display = 'none'; send.disabled = true;
      try { await post('/me/payout/pix', { amountCents: parseReais(amount.value) }); m.close(); toast('Solicitação enviada! Está em análise.'); reload(); }
      catch (e) { err.style.display = 'block'; err.textContent = e.message; send.disabled = false; }
    };
    const m = modal('Solicitar por Pix', h('div', { class: 'form-grid' },
      h('p', { class: 'muted', style: 'font-size:.86rem' }, `Saldo disponível: ${brl(b.availableCents)}. Chave: ${d.pixKey.masked}.`),
      h('div', { class: 'field' }, h('label', {}, 'Valor (R$)'), amount),
      h('p', { class: 'muted', style: 'font-size:.82rem' }, 'O valor fica reservado e sua solicitação entra "em análise". O pagamento é feito manualmente após a conferência.'),
      err, send));
  }

  function openDays() {
    const options = d.dayOptions || [];
    if (!options.length) { toast('Nenhum plano disponível para troca no momento.', 'err'); return; }
    const btns = options.map((o) => {
      const can = o.cost <= b.availableCents;
      const bt = h('button', { class: `btn ${can ? '' : 'btn-ghost'}`, disabled: can ? undefined : 'disabled', style: 'justify-content:space-between;width:100%;opacity:' + (can ? '1' : '.5') },
        h('span', {}, o.label), h('span', { class: 'num' }, brl(o.cost)));
      if (can) bt.onclick = async () => {
        if (!(await confirmModal('Trocar por dias', `Trocar ${brl(o.cost)} do seu saldo por ${o.label} de assinatura?`, { confirmLabel: 'Trocar' }))) return;
        bt.disabled = true;
        try {
          const r = await post('/me/payout/days', { days: o.days });
          m.close();
          if (r.status === 'paid') toast(`${o.label} adicionados na sua conta! 🎉`);
          else toast('Processando pagamento… assim que liberar, os dias entram na sua conta.');
          reload();
        } catch (e) { toast(e.message, 'err'); bt.disabled = false; }
      };
      return bt;
    });
    const m = modal('Trocar saldo por dias', h('div', { class: 'form-grid' },
      h('p', { class: 'muted', style: 'font-size:.86rem' }, `Saldo disponível: ${brl(b.availableCents)}. Os valores seguem os preços dos nossos planos. O valor é descontado do seu saldo e os dias entram na sua conta.`),
      ...btns));
  }

  return h('div', { class: 'form-grid' }, h('h1', {}, 'Indique e Ganhe'), resumo, codigo, comissao, resgate, historico, como);
}

// ---------- Roteamento ----------
let token = 0;
async function route() {
  if (!state.me) return;
  const path = (location.hash.replace(/^#/, '') || '/').split('?')[0];
  for (const a of links) {
    const on = a._re.test(path);
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const my = ++token;
  main.replaceChildren(spinner());
  try {
    let view;
    let m;
    if (path === '/') view = await pageHome();
    else if (path === '/conteudos') { location.hash = '#/'; return; } // aba desativada por enquanto
    else if (path === '/aplicativos') view = await pageApps();
    else if (path === '/pagamentos') view = await pagePayments();
    else if (path === '/indique') view = await pageIndique();
    else if ((m = path.match(/^\/suporte\/(\d+)$/))) view = await pageTicket(m[1]);
    else if (path === '/suporte') view = await pageSupport();
    else if (path === '/conta') view = await pageAccount();
    else view = errorBox('Página não encontrada.');
    if (my !== token) return;
    main.replaceChildren(view);
    window.scrollTo(0, 0);
  } catch (ex) {
    if (my === token && state.me) main.replaceChildren(errorBox(ex.message));
  }
}

async function boot() {
  try { state.pub = await get('/public'); } catch { state.pub = null; }
  if (state.pub?.companyName) document.title = state.pub.companyName;
  try {
    state.me = await get('/me');
    state.meAt = Date.now();
    links = buildShell();
    route();
  } catch (e) {
    state.me = null;
    const novo = new URLSearchParams(location.search).get('novo') === '1';
    if (novo) history.replaceState(null, '', '/area-cliente/');
    renderLogin(novo || e.message === NEW_ACCESS ? NEW_ACCESS : undefined);
  }
}

setUnauthorizedHandler((msg) => {
  if (state.me) { state.me = null; renderLogin(msg); }
});
window.addEventListener('hashchange', route);
// Mostra um carregamento enquanto o portal abre (antes de decidir login x início).
root.replaceChildren(h('div', { class: 'boot-load' }, spinner()));
boot();
