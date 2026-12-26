// Portal do COLABORADOR/parceiro (quem só indica). Conta própria, separada do portal
// do cliente e dos acessos do streaming. Mostra comissões, código e troca (Pix/acesso).
import { h, icon, spinner, errorBox, fmtDate, fmtMoney, toast, empty, copyText, modal, confirmModal } from '/portal/js/ui.js';

const root = document.getElementById('app');
const brl = (c) => fmtMoney(c);

// ---------- API (/api/affiliate) ----------
async function api(method, path, body) {
  const res = await fetch('/api/affiliate' + path, {
    method, credentials: 'same-origin',
    headers: { Accept: 'application/json', ...(method !== 'GET' ? { 'X-Requested-With': 'fetch' } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let data = null; try { data = await res.json(); } catch { /* sem corpo */ }
  if (!res.ok) throw Object.assign(new Error(data?.error || `Erro ${res.status}`), { status: res.status });
  return data;
}
const get = (p) => api('GET', p);
const post = (p, b = {}) => api('POST', p, b);
const patch = (p, b) => api('PATCH', p, b);

const parseReais = (s) => Math.round((parseFloat(String(s).replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.')) || 0) * 100);
const PIX_TYPES = [['cpf_cnpj', 'CPF/CNPJ'], ['email', 'E-mail'], ['phone', 'Telefone'], ['random', 'Chave aleatória']];
const COMM_STATUS = { pending: ['Aguardando validação', 'expiring'], valid: ['Aprovada', 'active'], redeemed: ['Resgatada', 'active'], invalid: ['Recusada', 'expired'], paid: ['Paga', 'active'] };

const wrap = (...kids) => h('div', { style: 'max-width:620px;margin:0 auto;padding:16px' }, ...kids);
let ACTIVE_TAB = 'painel'; // aba atual do painel do colaborador

// Chaves para esconder partes do portal (false = escondido). Todas ligadas desde 26/12/2026.
const SHOW_WA_SHARE = true;   // botões que enviam o link pelo WhatsApp
const SHOW_DIVULGACAO = true; // aba "Divulgação"
const SHOW_BANNER = true;     // banner da tela de entrada
// Banner ilustrado do topo (celular com a plataforma de streaming + tags dos apps + 💰).
const BANNER_TAG = (dot, name) => `<span style="display:inline-flex;align-items:center;gap:5px;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.16);color:#fff;font-size:.68rem;font-weight:700;padding:3px 8px;border-radius:7px"><i style="width:7px;height:7px;border-radius:50%;background:${dot};display:inline-block"></i>${name}</span>`;
const BANNER_PHONE = `<svg viewBox="0 0 110 212" style="width:100%;height:auto;display:block;transform:rotate(-7deg);filter:drop-shadow(0 10px 18px rgba(0,0,0,.45))">
<defs>
<linearGradient id="bpf" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4338ca"/><stop offset="55%" stop-color="#9333ea"/><stop offset="1" stop-color="#db2777"/></linearGradient>
<linearGradient id="bpfade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".5"/></linearGradient>
<linearGradient id="bp1" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#e11d48"/><stop offset="1" stop-color="#fb923c"/></linearGradient>
<linearGradient id="bp2" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0891b2"/><stop offset="1" stop-color="#22d3ee"/></linearGradient>
<linearGradient id="bp3" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b45309"/><stop offset="1" stop-color="#facc15"/></linearGradient>
<linearGradient id="bp4" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6d28d9"/><stop offset="1" stop-color="#ec4899"/></linearGradient>
<linearGradient id="bp5" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#047857"/><stop offset="1" stop-color="#34d399"/></linearGradient>
<linearGradient id="bp6" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1d4ed8"/><stop offset="1" stop-color="#60a5fa"/></linearGradient>
</defs>
<rect x="3" y="3" width="104" height="206" rx="18" fill="#05070e" stroke="#243452" stroke-width="2"/>
<rect x="8" y="10" width="94" height="192" rx="12" fill="#0b1324"/>
<rect x="44" y="14" width="22" height="3" rx="1.5" fill="#1b2740"/>
<text x="13" y="29" font-family="Arial,Helvetica,sans-serif" font-size="10" font-weight="800" fill="#fff">wapp<tspan fill="#22c55e"> tv</tspan></text>
<rect x="13" y="35" width="84" height="40" rx="7" fill="url(#bpf)"/><rect x="13" y="35" width="84" height="40" rx="7" fill="url(#bpfade)"/>
<circle cx="24" cy="62" r="6" fill="#fff" fill-opacity=".92"/><path d="M22 59l4 3-4 3z" fill="#0b1324"/>
<rect x="34" y="57" width="40" height="4" rx="2" fill="#fff" fill-opacity=".85"/><rect x="34" y="64" width="26" height="3" rx="1.5" fill="#fff" fill-opacity=".5"/>
<rect x="13" y="83" width="25" height="34" rx="5" fill="url(#bp1)"/><rect x="42" y="83" width="25" height="34" rx="5" fill="url(#bp2)"/><rect x="71" y="83" width="26" height="34" rx="5" fill="url(#bp3)"/>
<rect x="13" y="123" width="25" height="34" rx="5" fill="url(#bp4)"/><rect x="42" y="123" width="25" height="34" rx="5" fill="url(#bp5)"/><rect x="71" y="123" width="26" height="34" rx="5" fill="url(#bp6)"/>
<line x1="13" y1="170" x2="97" y2="170" stroke="#13223a" stroke-width="1"/>
<circle cx="25" cy="182" r="3" fill="#22c55e"/><circle cx="55" cy="182" r="3" fill="#44557a"/><circle cx="85" cy="182" r="3" fill="#44557a"/>
</svg>`;
const BANNER_HTML = `<div style="background:linear-gradient(135deg,#0a1a10,#123d24 52%,#22c55e);border-radius:16px;padding:16px;display:flex;gap:14px;align-items:center;overflow:hidden;position:relative;color:#fff;box-shadow:0 12px 30px rgba(0,0,0,.3)">
  <div style="flex:1;min-width:0;position:relative;z-index:1">
    <div style="font-size:1.3rem;font-weight:800;display:flex;align-items:center;gap:8px">Indique e Ganhe <span style="font-size:1.4rem">💰</span></div>
    <div style="font-size:.82rem;color:#cfe9d8;margin-top:3px">Ganhe por cada pessoa que assinar com o seu código.</div>
    <div style="font-size:.62rem;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:#9fdfb6;margin:11px 0 6px">Todos os streamings</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px">
      ${BANNER_TAG('#e50914', 'Netflix')}${BANNER_TAG('#ff5a1f', 'Globoplay')}${BANNER_TAG('#1aa7e0', 'Prime Vídeo')}${BANNER_TAG('#8b5cf6', 'HBO Max')}
    </div>
  </div>
  <div style="flex:none;width:94px;position:relative;z-index:1">${BANNER_PHONE}</div>
</div>`;

// ---------- Login / Cadastro ----------
function renderAuth(mode = 'login') {
  const title = h('div', { style: 'text-align:center;margin:24px 0 16px' },
    h('div', { style: 'font-size:1.8rem;font-weight:800' }, '» wapp ', h('span', { style: 'color:#22c55e' }, 'tv')),
    h('div', { class: 'muted', style: 'margin-top:4px' }, 'Programa de Parceiros — Indique e Ganhe'));
  // Banner ilustrado: celular com a plataforma + tags dos streamings + símbolo de dinheiro.
  const banner = h('div', { style: 'margin-bottom:14px' });
  banner.innerHTML = BANNER_HTML;
  const err = h('div', { class: 'coupon-msg err', style: 'display:none' });

  const u = h('input', { class: 'input', placeholder: 'Usuário', autocomplete: 'username' });
  const p = h('input', { class: 'input', type: 'password', placeholder: 'Senha', autocomplete: 'current-password' });
  const name = h('input', { class: 'input', placeholder: 'Seu nome' });
  const email = h('input', { class: 'input', type: 'email', placeholder: 'voce@email.com' });
  const whats = h('input', { class: 'input', inputmode: 'tel', placeholder: 'WhatsApp (85) 9 9999-9999' });

  const submit = h('button', { class: 'btn btn-primary btn-block' }, mode === 'login' ? 'Entrar' : 'Criar minha conta');
  submit.onclick = async () => {
    err.style.display = 'none'; submit.disabled = true;
    try {
      const r = mode === 'login'
        ? await post('/auth/login', { username: u.value.trim(), password: p.value })
        : await post('/auth/register', { username: u.value.trim(), password: p.value, name: name.value.trim(), email: email.value.trim(), whatsapp: whats.value.trim() });
      renderDashboard(r.me);
    } catch (e) { err.style.display = 'block'; err.textContent = e.message; submit.disabled = false; }
  };
  const toggle = h('button', { class: 'btn btn-block', style: 'margin-top:8px', onclick: () => renderAuth(mode === 'login' ? 'register' : 'login') },
    mode === 'login' ? 'Ainda não tem conta? Cadastre-se' : 'Já tenho conta — entrar');

  const panel = h('div', { class: 'panel panel-pad form-grid' },
    h('h2', {}, mode === 'login' ? 'Entrar' : 'Criar conta de parceiro'),
    mode === 'login' ? h('p', { class: 'muted', style: 'font-size:.86rem' }, 'Já é cliente ou fez o teste? Entre com o mesmo usuário e senha do aplicativo.') : null,
    mode === 'register' ? h('p', { class: 'muted', style: 'font-size:.86rem' }, 'Crie sua conta só para indicar e ganhar. Não precisa ser cliente nem ter assinatura.') : null,
    mode === 'register' ? h('div', { class: 'field' }, h('label', {}, 'Nome'), name) : null,
    mode === 'register' ? h('div', { class: 'field' }, h('label', {}, 'E-mail'), email) : null,
    mode === 'register' ? h('div', { class: 'field' }, h('label', {}, 'WhatsApp'), whats) : null,
    h('div', { class: 'field' }, h('label', {}, 'Usuário'), u),
    h('div', { class: 'field' }, h('label', {}, 'Senha'), p),
    err, submit, toggle);
  root.replaceChildren(wrap(title, SHOW_BANNER ? banner : null, panel));
}

// ---------- Painel do parceiro ----------
function renderDashboard(me) {
  const b = me.balance;
  // Link de indicação sempre leva ao checkout do SITE (com o código aplicado).
  const base = location.origin + '/checkout/';
  const link = base + '?ref=' + encodeURIComponent(me.code);
  const shareMsg = `Vem pra Wapp TV! 📺 Assine com o meu código ${me.code} e ganhe ${me.discountPercent}% de desconto na primeira assinatura. ${link}`;
  const waShare = `https://wa.me/?text=${encodeURIComponent(shareMsg)}`;
  const reload = async () => { try { renderDashboard((await get('/me')).me); } catch (e) { toast(e.message, 'err'); } };

  const header = h('div', { style: 'display:flex;justify-content:space-between;align-items:center;margin:8px 0 14px' },
    h('div', { style: 'font-weight:800;font-size:1.2rem' }, '» wapp ', h('span', { style: 'color:#22c55e' }, 'tv'), h('span', { class: 'muted', style: 'font-weight:600;font-size:.9rem' }, ' · Parceiro')),
    h('button', { class: 'btn btn-sm', onclick: async () => { try { await post('/auth/logout'); } catch { /* ignora */ } renderAuth('login'); } }, icon('logout', 16), 'Sair'));

  const stat = (label, val) => h('div', { style: 'background:rgba(255,255,255,.04);border:1px solid var(--line);border-radius:12px;padding:12px;text-align:center' },
    h('div', { class: 'num', style: 'font-size:1.25rem;font-weight:800' }, val),
    h('div', { class: 'muted', style: 'font-size:.78rem;margin-top:2px' }, label));
  const resumo = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Resumo financeiro'),
    h('div', { style: 'background:linear-gradient(135deg,#123d24,#22c55e);border-radius:14px;padding:16px;color:#fff;display:flex;justify-content:space-between;align-items:center' },
      h('span', { style: 'opacity:.9' }, 'Saldo disponível'), h('strong', { style: 'font-size:1.8rem' }, brl(b.availableCents))),
    h('div', { style: 'display:grid;grid-template-columns:repeat(3,1fr);gap:10px' },
      stat('Indicações', String(b.totalCount)), stat('Aguardando', String(b.pendingCount)), stat('Aprovadas', String(b.approvedCount)),
      stat('Recusadas', String(b.rejectedCount)), stat('Já recebido', brl(b.paidCents)), stat('Em análise', brl(b.reservedCents))),
    h('p', { class: 'muted', style: 'font-size:.85rem' }, `Comissão de ${brl(me.commissionTiers.base)} a ${brl(me.commissionTiers.m12)} por compra (conforme o plano) · saque mínimo ${brl(me.minPayoutCents)}.`));

  // ----- Tabela de comissões por plano -----
  const t = me.commissionTiers;
  const tierRow = (nome, val) => h('div', { class: 'row', style: 'justify-content:space-between' }, h('span', {}, nome), h('strong', { class: 'num' }, brl(val)));
  const comissao = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Quanto você ganha por plano'),
    h('p', { class: 'muted', style: 'font-size:.85rem' }, 'Comissão para cada compra válida feita com o seu código, conforme a duração do plano:'),
    h('div', { class: 'rows' }, tierRow('Plano de 1 mês', t.base), tierRow('Plano de 3 meses', t.m3), tierRow('Plano de 6 meses', t.m6), tierRow('Plano de 1 ano', t.m12)),
    h('p', { class: 'muted', style: 'font-size:.82rem' }, `Quem usa seu código ganha ${me.discountPercent}% de desconto na primeira assinatura. Saque mínimo em dinheiro: ${brl(me.minPayoutCents)}.`));

  const codigo = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Seu código de indicação'),
    h('div', { class: 'ref-code' },
      h('div', { class: 'ref-code-box' }, h('span', { class: 'muted' }, 'Código'), h('code', { class: 'ref-code-val' }, me.code)),
      h('button', { class: 'btn btn-sm', onclick: () => copyText(me.code) }, icon('copy', 16), 'Copiar')),
    h('div', { class: 'btn-row' },
      SHOW_WA_SHARE ? h('a', { class: 'btn btn-primary', href: waShare, target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp', 18), 'Indicar pelo WhatsApp') : null,
      h('button', { class: 'btn', onclick: () => copyText(link) }, icon('copy', 18), 'Copiar link')),
    h('p', { class: 'muted', style: 'font-size:.82rem' }, 'Quem abrir o seu link já entra no checkout com o seu código preenchido. O código fica guardado no aparelho da pessoa por 30 dias.'));

  const resgate = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Usar meu saldo'),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn btn-primary', onclick: openPix }, icon('wallet', 18), 'Solicitar por Pix'),
      me.accessSwapEnabled ? h('button', { class: 'btn', onclick: openAccess }, icon('tv', 18), 'Trocar por acesso') : null),
    h('div', { class: 'row', style: 'justify-content:space-between' },
      h('div', { class: 'who' }, h('strong', {}, 'Chave Pix'), h('span', { class: 'muted' }, me.pixKey ? `${PIX_TYPES.find((t) => t[0] === me.pixKey.type)?.[1] || ''}: ${me.pixKey.masked}` : 'Não cadastrada')),
      h('button', { class: 'btn btn-sm', onclick: () => openPixKey() }, icon('key', 16), me.pixKey ? 'Alterar' : 'Cadastrar')),
    me.hasAccess && me.accessSwapEnabled ? h('p', { class: 'muted', style: 'font-size:.84rem' }, 'Você já tem um acesso — novas trocas por acesso somam dias nele.') : null);

  // ----- Meu acesso (quando o colaborador já trocou saldo por acesso) -----
  const meuAcesso = me.hasAccess ? h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Meu acesso'),
    (me.access && me.access.username)
      ? h('div', { style: 'background:rgba(34,197,94,.1);border:1px solid var(--line);border-radius:12px;padding:12px' },
        h('div', { class: 'muted', style: 'font-size:.8rem' }, 'Usuário'),
        h('strong', { style: 'font-size:1.1rem' }, me.access.username),
        me.access.expDate ? h('div', { class: 'muted', style: 'font-size:.82rem;margin-top:6px' }, `${me.access.isTrial ? 'Teste' : 'Assinatura'}: ${me.access.expired ? 'venceu' : 'vence'} em ${me.access.expDate.split('-').reverse().join('/')}`) : null)
      : h('p', { class: 'muted' }, 'Seu acesso foi criado e está sincronizando com o fornecedor. Atualize em instantes para ver o usuário.'),
    me.isClient ? h('a', { class: 'btn', href: '/area-cliente/' }, 'Abrir portal do cliente') : h('p', { class: 'muted', style: 'font-size:.82rem' }, 'A senha aparece só no momento em que o acesso é criado, por segurança. Os e-mails de boas-vindas, vencimento e renovação chegam automaticamente no seu e-mail cadastrado.' + (me.accessSwapEnabled ? ' Para somar dias, use "Trocar por acesso".' : ''))) : null;

  const histRows = me.history.length
    ? h('div', { class: 'rows' }, me.history.map((it) => {
      const [label, cls] = COMM_STATUS[it.status] || [it.status, ''];
      return h('div', { class: 'row' },
        h('div', { class: 'who' }, h('strong', {}, it.buyer), h('span', { class: 'muted num' }, `${fmtDate(it.createdAt)} · ${brl(it.amountCents)}`)),
        h('span', { class: `pill ${cls}` }, label));
    }))
    : empty('Você ainda não tem indicações. Compartilhe seu código!');
  const historico = h('section', { class: 'panel panel-pad form-grid' }, h('h2', {}, 'Histórico de indicações'), histRows);

  const como = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Como funciona?'),
    h('ol', { style: 'margin:0;padding-left:18px;line-height:1.7' },
      h('li', {}, 'Compartilhe seu código com amigos e familiares.'),
      h('li', {}, `Quando alguém assinar com seu código, essa pessoa ganha ${me.discountPercent}% de desconto na primeira assinatura.`),
      h('li', {}, `Após a compra confirmada, você ganha a comissão (${brl(me.commissionTiers.base)} a ${brl(me.commissionTiers.m12)}, conforme o plano).`),
      h('li', {}, me.accessSwapEnabled ? `Junte ${brl(me.minPayoutCents)} e receba via Pix — ou troque seu saldo por um acesso do streaming.` : `Junte ${brl(me.minPayoutCents)} e receba via Pix.`)));

  // ----- Aba Divulgação: textos prontos, link/código e materiais do painel -----
  const copyBtn = (text, label) => h('button', { class: 'btn btn-sm', onclick: () => copyText(text) }, icon('copy', 15), label || 'Copiar');
  const waBtn = (text, label) => !SHOW_WA_SHARE ? null : h('a', { class: 'btn btn-primary btn-sm', href: `https://wa.me/?text=${encodeURIComponent(text)}`, target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp', 16), label || 'Enviar');
  const templates = [
    `📺 Assine a Wapp TV com o meu código ${me.code} e ganhe ${me.discountPercent}% de desconto na primeira assinatura! Filmes, séries, canais ao vivo e esportes num app só. ${link}`,
    `Cansou de pagar vários streamings? 😱 Na Wapp TV tem tudo num lugar só. Use meu código ${me.code} e ganhe ${me.discountPercent}% OFF na primeira assinatura: ${link}`,
    `Netflix, Prime Vídeo, HBO, Globoplay, canais ao vivo e futebol — tudo junto na Wapp TV! 🔥 Código ${me.code} = ${me.discountPercent}% de desconto na primeira assinatura. ${link}`,
  ];
  const linkSec = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Seu link e código'),
    h('div', { class: 'ref-code' },
      h('div', { class: 'ref-code-box' }, h('span', { class: 'muted' }, 'Código'), h('code', { class: 'ref-code-val' }, me.code)),
      copyBtn(me.code, 'Copiar')),
    h('div', { class: 'btn-row' }, waBtn(templates[0], 'Compartilhar'), h('button', { class: 'btn btn-sm', onclick: () => copyText(link) }, icon('copy', 16), 'Copiar link')),
    h('p', { class: 'muted', style: 'font-size:.82rem' }, 'O link leva direto ao site, já com o seu código aplicado e o desconto do cliente.'));
  const templatesSec = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Mensagens prontas'),
    h('p', { class: 'muted', style: 'font-size:.85rem' }, SHOW_WA_SHARE ? 'Copie e cole no WhatsApp, status ou grupos.' : 'Copie o texto e cole onde quiser divulgar.'),
    ...templates.map((tpl) => h('div', { class: 'panel panel-pad', style: 'display:flex;flex-direction:column;gap:10px' },
      h('div', { style: 'font-size:.9rem;line-height:1.5' }, tpl),
      h('div', { class: 'btn-row' }, waBtn(tpl), copyBtn(tpl, 'Copiar texto')))));
  const assetCard = (a) => {
    if (a.type === 'image') return h('div', { class: 'panel panel-pad', style: 'display:flex;flex-direction:column;gap:10px' },
      h('strong', {}, a.title || 'Banner'),
      h('img', { src: a.url, alt: a.title || 'Banner', loading: 'lazy', style: 'width:100%;border-radius:10px;border:1px solid var(--line)' }),
      h('div', { class: 'btn-row' }, h('a', { class: 'btn btn-sm', href: a.url, target: '_blank', rel: 'noopener noreferrer' }, icon('eye', 15), 'Abrir'), copyBtn(a.url, 'Copiar link')));
    if (a.type === 'video') return h('div', { class: 'row', style: 'justify-content:space-between' },
      h('div', { class: 'who' }, h('strong', {}, a.title || 'Vídeo'), h('span', { class: 'muted', style: 'font-size:.82rem' }, 'Vídeo para divulgar')),
      h('div', { class: 'btn-row' }, h('a', { class: 'btn btn-sm', href: a.url, target: '_blank', rel: 'noopener noreferrer' }, icon('tv', 15), 'Assistir'), copyBtn(a.url, 'Copiar link')));
    return h('div', { class: 'panel panel-pad', style: 'display:flex;flex-direction:column;gap:10px' },
      h('strong', {}, a.title || 'Texto'),
      h('div', { style: 'font-size:.9rem;line-height:1.5' }, a.url),
      h('div', { class: 'btn-row' }, waBtn(a.url), copyBtn(a.url, 'Copiar')));
  };
  const assets = me.marketing || [];
  const materiaisSec = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Banners e vídeos'),
    assets.length ? h('div', { class: 'form-grid' }, ...assets.map(assetCard)) : empty('Ainda não há banners ou vídeos. O administrador adiciona no painel.'));
  const divulgacao = h('div', { class: 'form-grid' }, linkSec, templatesSec, materiaisSec);

  // ----- Abas -----
  const tabBtn = (id, label, ic) => h('button', { class: 'btn btn-block' + (ACTIVE_TAB === id ? ' btn-primary' : ''), style: 'flex:1', onclick: () => { ACTIVE_TAB = id; renderDashboard(me); } }, icon(ic, 16), label);
  const tabbar = h('div', { style: 'display:flex;gap:8px;margin-bottom:14px' }, tabBtn('painel', 'Painel', 'wallet'), tabBtn('divulgacao', 'Divulgação', 'zap'));

  const painel = h('div', { class: 'form-grid' }, resumo, comissao, codigo, resgate, meuAcesso, historico, como);
  // Sem a aba Divulgação sobra só "Painel": a barra de abas some junto.
  if (!SHOW_DIVULGACAO) ACTIVE_TAB = 'painel';
  root.replaceChildren(wrap(header, SHOW_DIVULGACAO ? tabbar : null, ACTIVE_TAB === 'divulgacao' ? divulgacao : painel));

  // ----- Modais -----
  function openPixKey(then) {
    const typeSel = h('select', { class: 'input' }, PIX_TYPES.map(([v, l]) => h('option', { value: v }, l)));
    if (me.pixKey) typeSel.value = me.pixKey.type;
    const keyInp = h('input', { class: 'input', placeholder: 'Sua chave Pix' });
    const err = h('div', { class: 'coupon-msg err', style: 'display:none' });
    const save = h('button', { class: 'btn btn-primary btn-block' }, 'Salvar chave Pix');
    save.onclick = async () => {
      err.style.display = 'none'; save.disabled = true;
      try { await post('/pix-key', { type: typeSel.value, key: keyInp.value.trim() }); m.close(); toast('Chave Pix salva.'); then ? then() : reload(); }
      catch (e) { err.style.display = 'block'; err.textContent = e.message; save.disabled = false; }
    };
    const m = modal('Cadastrar chave Pix', h('div', { class: 'form-grid' },
      h('p', { class: 'muted', style: 'font-size:.86rem' }, 'Sua chave fica protegida (criptografada). Nunca pedimos senha do GOV.BR.'),
      h('div', { class: 'field' }, h('label', {}, 'Tipo'), typeSel),
      h('div', { class: 'field' }, h('label', {}, 'Chave'), keyInp), err, save));
  }

  function openPix() {
    if (!me.pixKey) { toast('Cadastre sua chave Pix primeiro.', 'err'); openPixKey(() => openPix()); return; }
    if (b.availableCents < me.minPayoutCents) { toast(`Saldo mínimo para saque: ${brl(me.minPayoutCents)}.`, 'err'); return; }
    const amount = h('input', { class: 'input', inputmode: 'decimal', value: (b.availableCents / 100).toFixed(2).replace('.', ',') });
    const err = h('div', { class: 'coupon-msg err', style: 'display:none' });
    const send = h('button', { class: 'btn btn-primary btn-block' }, 'Solicitar saque');
    send.onclick = async () => {
      err.style.display = 'none'; send.disabled = true;
      try { await post('/payout/pix', { amountCents: parseReais(amount.value) }); m.close(); toast('Solicitação enviada! Está em análise.'); reload(); }
      catch (e) { err.style.display = 'block'; err.textContent = e.message; send.disabled = false; }
    };
    const m = modal('Solicitar por Pix', h('div', { class: 'form-grid' },
      h('p', { class: 'muted', style: 'font-size:.86rem' }, `Saldo disponível: ${brl(b.availableCents)}. Chave: ${me.pixKey.masked}.`),
      h('div', { class: 'field' }, h('label', {}, 'Valor (R$)'), amount),
      h('p', { class: 'muted', style: 'font-size:.82rem' }, 'O valor fica reservado e entra "em análise". O pagamento é feito manualmente.'),
      err, send));
  }

  function openAccess() {
    const options = me.swapOptions || [];
    if (!options.length) { toast('Nenhum plano disponível para troca no momento.', 'err'); return; }
    const btns = options.map((o) => {
      const can = o.cost <= b.availableCents;
      const bt = h('button', { class: `btn ${can ? '' : 'btn-ghost'}`, disabled: can ? undefined : 'disabled', style: 'justify-content:space-between;width:100%;opacity:' + (can ? '1' : '.5') },
        h('span', {}, o.label), h('span', { class: 'num' }, brl(o.cost)));
      if (can) bt.onclick = async () => {
        if (!(await confirmModal('Trocar por acesso', `Trocar ${brl(o.cost)} do seu saldo por um acesso de ${o.label}?`, { confirmLabel: 'Trocar' }))) return;
        bt.disabled = true;
        try {
          const r = await post('/payout/days', { days: o.days });
          m.close();
          if (r.status === 'paid' && r.credentials && r.credentials.username) showAccess(r.credentials);
          else if (r.status === 'paid') toast('Dias somados ao seu acesso! 🎉');
          else toast('Processando pagamento… assim que liberar, seu acesso é criado.');
          reload();
        } catch (e) { toast(e.message, 'err'); bt.disabled = false; }
      };
      return bt;
    });
    const m = modal('Trocar saldo por acesso', h('div', { class: 'form-grid' },
      h('p', { class: 'muted', style: 'font-size:.86rem' }, `Saldo disponível: ${brl(b.availableCents)}. O acesso é criado no seu nome (a partir do plano de 1 mês) e os e-mails de vencimento passam a valer para você.`),
      ...btns));
  }

  function showAccess(c) {
    modal('Seu acesso foi criado! 🎉', h('div', { class: 'form-grid' },
      h('p', { class: 'muted' }, 'Guarde seus dados de acesso. Use no app do streaming.'),
      h('div', { style: 'background:rgba(34,197,94,.1);border:1px solid var(--line);border-radius:12px;padding:12px' },
        h('div', { class: 'muted', style: 'font-size:.8rem' }, 'Usuário'), h('strong', { style: 'font-size:1.1rem' }, c.username),
        h('div', { class: 'muted', style: 'font-size:.8rem;margin-top:8px' }, 'Senha'), h('strong', { style: 'font-size:1.1rem' }, c.password)),
      h('button', { class: 'btn btn-primary btn-block', onclick: () => copyText(`Usuário: ${c.username}\nSenha: ${c.password}`) }, 'Copiar dados')));
  }
}

// ---------- Boot ----------
(async () => {
  try { const r = await get('/me'); renderDashboard(r.me); }
  catch { renderAuth('login'); }
})();
