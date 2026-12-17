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

// ---------- Login / Cadastro ----------
function renderAuth(mode = 'login') {
  const title = h('div', { style: 'text-align:center;margin:24px 0 16px' },
    h('div', { style: 'font-size:1.8rem;font-weight:800' }, '» wapp ', h('span', { style: 'color:#22c55e' }, 'tv')),
    h('div', { class: 'muted', style: 'margin-top:4px' }, 'Programa de Parceiros — Indique e Ganhe'));
  // Banner: quem já é cliente deve indicar pelo portal do cliente (não precisa criar conta aqui).
  const banner = h('a', { href: '/area-cliente/#/indique', style: 'display:flex;gap:12px;align-items:center;text-decoration:none;background:rgba(34,197,94,.1);border:1px solid rgba(34,197,94,.35);border-radius:14px;padding:12px 14px;margin-bottom:14px' },
    h('span', { style: 'font-size:1.6rem;line-height:1' }, '💡'),
    h('div', {},
      h('div', { style: 'font-weight:800;color:#22c55e' }, 'Já é cliente da Wapp TV?'),
      h('div', { class: 'muted', style: 'font-size:.85rem' }, 'Indique direto pelo seu portal — não precisa criar conta aqui. Toque para entrar.')),
    h('span', { style: 'margin-left:auto;color:#22c55e;font-size:1.3rem' }, '›'));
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
    mode === 'register' ? h('p', { class: 'muted', style: 'font-size:.86rem' }, 'Crie sua conta só para indicar e ganhar. Não precisa ser cliente nem ter assinatura.') : null,
    mode === 'register' ? h('div', { class: 'field' }, h('label', {}, 'Nome'), name) : null,
    mode === 'register' ? h('div', { class: 'field' }, h('label', {}, 'E-mail'), email) : null,
    mode === 'register' ? h('div', { class: 'field' }, h('label', {}, 'WhatsApp'), whats) : null,
    h('div', { class: 'field' }, h('label', {}, 'Usuário'), u),
    h('div', { class: 'field' }, h('label', {}, 'Senha'), p),
    err, submit, toggle);
  root.replaceChildren(wrap(title, banner, panel));
}

// ---------- Painel do parceiro ----------
function renderDashboard(me) {
  const b = me.balance;
  const base = me.createUrl || (location.origin + '/checkout/');
  const link = base + (base.includes('?') ? '&' : '?') + 'ref=' + encodeURIComponent(me.code);
  const shareMsg = `Vem pra Wapp TV! 📺 Assine com o meu código ${me.code} e ganhe ${me.discountPercent}% de desconto. ${link}`;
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

  const codigo = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Seu código de indicação'),
    h('div', { class: 'ref-code' },
      h('div', { class: 'ref-code-box' }, h('span', { class: 'muted' }, 'Código'), h('code', { class: 'ref-code-val' }, me.code)),
      h('button', { class: 'btn btn-sm', onclick: () => copyText(me.code) }, icon('copy', 16), 'Copiar')),
    h('div', { class: 'btn-row' },
      h('a', { class: 'btn btn-primary', href: waShare, target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp', 18), 'Compartilhar'),
      h('button', { class: 'btn', onclick: () => copyText(link) }, icon('copy', 18), 'Copiar link')));

  const resgate = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Usar meu saldo'),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn btn-primary', onclick: openPix }, icon('wallet', 18), 'Solicitar por Pix'),
      h('button', { class: 'btn', onclick: openAccess }, icon('tv', 18), 'Trocar por acesso')),
    h('div', { class: 'row', style: 'justify-content:space-between' },
      h('div', { class: 'who' }, h('strong', {}, 'Chave Pix'), h('span', { class: 'muted' }, me.pixKey ? `${PIX_TYPES.find((t) => t[0] === me.pixKey.type)?.[1] || ''}: ${me.pixKey.masked}` : 'Não cadastrada')),
      h('button', { class: 'btn btn-sm', onclick: () => openPixKey() }, icon('key', 16), me.pixKey ? 'Alterar' : 'Cadastrar')),
    me.hasAccess ? h('p', { class: 'muted', style: 'font-size:.84rem' }, 'Você já tem um acesso — novas trocas por acesso somam dias nele.') : null);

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
      h('li', {}, `Quando alguém assinar com seu código, essa pessoa ganha ${me.discountPercent}% de desconto.`),
      h('li', {}, `Após a compra confirmada, você ganha a comissão (${brl(me.commissionTiers.base)} a ${brl(me.commissionTiers.m12)}, conforme o plano).`),
      h('li', {}, `Junte ${brl(me.minPayoutCents)} e receba via Pix — ou troque seu saldo por um acesso do streaming.`)));

  root.replaceChildren(wrap(header, resumo, codigo, resgate, historico, como));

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
