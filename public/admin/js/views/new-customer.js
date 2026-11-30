// Cadastro de cliente (POST /lines/v2 + ficha local + pagamento opcional).
import { h, icon, modal, copyText, METHODS } from '../ui.js';
import { post, catalog } from '../api.js';
import { DEFAULT_IPTV, DEFAULT_P2P } from './forms.js';

function field(label, input, hint) {
  if (!input.id) input.id = `nc-${input.name}`;
  return h('div', { class: 'field' }, h('label', { for: input.id }, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
}
const sel = (name, options, value) => {
  const s = h('select', { class: 'input', name }, options);
  if (value !== undefined) s.value = String(value);
  return s;
};
const grouped = (list, def) => {
  const groups = new Map();
  for (const p of list) {
    if (!groups.has(p.group)) groups.set(p.group, h('optgroup', { label: p.group }));
    groups.get(p.group).append(h('option', { value: p.id, disabled: Boolean(p.unavailable) }, p.unavailable ? `${p.name} (indisponível)` : p.name));
  }
  return [...groups.values()];
};

export function showCredentials(title, creds, extra) {
  const text = `Usuário: ${creds.username}\nSenha: ${creds.password}`;
  modal(title, h('div', { class: 'form-grid' },
    h('p', {}, 'Repasse estes dados ao cliente. Eles também servem para entrar na área do cliente.'),
    h('div', { class: 'creds' },
      h('span', { class: 'muted' }, 'Usuário'), h('code', {}, creds.username || '—'),
      h('button', { class: 'btn btn-ghost btn-sm', 'aria-label': 'Copiar usuário', onclick: () => copyText(creds.username) }, icon('copy', 16)),
      h('span', { class: 'muted' }, 'Senha'), h('code', {}, creds.password || '—'),
      h('button', { class: 'btn btn-ghost btn-sm', 'aria-label': 'Copiar senha', onclick: () => copyText(creds.password) }, icon('copy', 16))),
    h('button', { class: 'btn', onclick: () => copyText(text) }, icon('copy', 16), 'Copiar os dois'),
    extra || null));
}

export async function renderNewCustomer({ navigate }) {
  const cat = await catalog();
  const err = h('div', { class: 'hidden', role: 'alert' });

  const f = {
    name: h('input', { class: 'input', name: 'name', maxlength: 120, autocomplete: 'off' }),
    whatsapp: h('input', { class: 'input', name: 'whatsapp', inputmode: 'tel', placeholder: '+5585999999999', autocomplete: 'off' }),
    email: h('input', { class: 'input', name: 'email', type: 'email', maxlength: 160, autocomplete: 'off' }),
    country: h('input', { class: 'input', name: 'country', value: 'Brasil', required: true, maxlength: 60 }),
    internal_notes: h('textarea', { class: 'input', name: 'internal_notes', maxlength: 1000 }),
    isTrial: sel('isTrial', [h('option', { value: '0' }, 'Cliente'), h('option', { value: '1' }, 'Teste (avaliação)')], 0),
    planId: sel('planId', [h('option', { value: '' }, 'Escolha o plano'), cat.plans.map((p) => h('option', { value: p.id }, `${p.name} (ID ${p.id})`))]),
    package_iptv: sel('package_iptv', grouped(cat.iptvPackages), DEFAULT_IPTV),
    package_p2p: sel('package_p2p', grouped(cat.p2pPackages), DEFAULT_P2P),
    access_iptv: h('input', { class: 'input', name: 'access_iptv', type: 'number', min: 0, max: 20, value: '1', required: true }),
    access_nexus: h('input', { class: 'input', name: 'access_nexus', type: 'number', min: 0, max: 20, value: '0', required: true }),
    unit: sel('unit', [h('option', { value: 'months' }, 'Meses'), h('option', { value: 'days' }, 'Dias')], 'months'),
    qty: h('input', { class: 'input', name: 'qty', type: 'number', min: 1, max: 3650, value: '1', required: true }),
    pay: h('input', { type: 'checkbox', name: 'pay', id: 'nc-pay' }),
    amount: h('input', { class: 'input', name: 'amount', inputmode: 'decimal', placeholder: '0,00' }),
    method: sel('method', Object.entries(METHODS).map(([v, l]) => h('option', { value: v }, l)), 'pix'),
    reference: h('input', { class: 'input', name: 'reference', maxlength: 120 }),
  };
  f.planId.required = true;
  const payBox = h('div', { class: 'form-grid two hidden' }, field('Valor (R$)', f.amount), field('Forma de pagamento', f.method), h('div', { class: 'full' }, field('Referência (opcional)', f.reference)));
  f.pay.onchange = () => payBox.classList.toggle('hidden', !f.pay.checked);

  const submit = h('button', { class: 'btn btn-primary', type: 'submit' }, icon('check', 18), 'Cadastrar cliente');
  const form = h('form', { class: 'panel', novalidate: false },
    h('div', { class: 'form-section' }, h('h3', {}, 'Cliente'),
      h('div', { class: 'form-grid two' },
        field('Nome', f.name, 'Guardado na base própria (a API não tem campo nome).'),
        field('WhatsApp (com DDI)', f.whatsapp),
        field('E-mail', f.email),
        field('País', f.country),
        h('div', { class: 'full' }, field('Observações internas', f.internal_notes, 'Visível só no painel.')))),
    h('div', { class: 'form-section' }, h('h3', {}, 'Plano'),
      h('div', { class: 'form-grid two' },
        field('Tipo de conta', f.isTrial),
        field('Plano', f.planId),
        field('Pacote IPTV', f.package_iptv),
        field('Pacote P2P', f.package_p2p),
        field('Telas IPTV simultâneas', f.access_iptv),
        field('Telas Nexus simultâneas', f.access_nexus),
        field('Validade em', f.unit),
        field('Quantidade', f.qty))),
    h('div', { class: 'form-section' }, h('h3', {}, 'Pagamento'),
      h('label', { class: 'check', for: 'nc-pay' }, f.pay, 'Registrar o pagamento deste cadastro'),
      payBox),
    h('div', { class: 'form-section' }, err,
      h('p', { class: 'muted' }, 'O usuário e a senha são gerados pela API e aparecem logo após o cadastro. O cadastro usa créditos da sua conta no fornecedor.')),
    h('div', { class: 'form-actions' }, h('a', { class: 'btn', href: '#/clientes' }, 'Cancelar'), submit));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.className = 'hidden';
    const v = Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.type === 'checkbox' ? el.checked : el.value.trim()]));
    try {
      if (!v.planId) throw new Error('Escolha o plano.');
      if (v.pay && !v.amount) throw new Error('Informe o valor do pagamento ou desmarque a opção.');
      submit.disabled = true;
      const body = {
        isTrial: Number(v.isTrial), planId: Number(v.planId), package_iptv: Number(v.package_iptv), package_p2p: v.package_p2p,
        access_iptv: Number(v.access_iptv), access_nexus: Number(v.access_nexus), country: v.country,
        [v.unit]: Number(v.qty),
        name: v.name || undefined, whatsapp: v.whatsapp || undefined, email: v.email || undefined, internal_notes: v.internal_notes || undefined,
        payment: v.pay ? { amount: v.amount, method: v.method, reference: v.reference || undefined } : undefined,
      };
      const r = await post('/customers', body);
      navigate(`#/clientes/${r.customer.id}`);
      showCredentials('Cliente cadastrado', r.credentials);
    } catch (ex) {
      err.className = 'error-box';
      err.textContent = ex.message;
      err.scrollIntoView({ block: 'center', behavior: 'smooth' });
    } finally {
      submit.disabled = false;
    }
  });

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Novo cliente')),
    form);
}
