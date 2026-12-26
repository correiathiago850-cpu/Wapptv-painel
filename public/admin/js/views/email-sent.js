// E-mails enviados: lista geral, com busca por cliente.
import { h, icon, fmtInt, fmtDateTime, empty, debounce, errorBox } from '../ui.js';
import { get } from '../api.js';

export async function renderEmailsSent({ query }) {
  let q = query.q || ''; let stage = ''; let page = 1; let seq = 0;
  const load = () => get(`/emails-sent?${new URLSearchParams({ q, stage, page: String(page) })}`);
  const first = await load();
  const total = h('span', { class: 'muted num' }); const box = h('section', { class: 'panel panel-plain', 'aria-live': 'polite' });
  const row = (x) => {
    const body = [h('div', { class: 'who' }, h('strong', {}, x.name),
      h('span', { style: 'white-space:normal' }, x.label),
      h('span', { style: 'white-space:normal;overflow-wrap:anywhere' }, [x.username, x.email].filter(Boolean).join(' · '))),
    h('div', { style: 'text-align:right;flex:none' }, h('span', { class: 'pill' }, x.group), h('div', { class: 'muted num', style: 'font-size:.82rem;margin-top:4px' }, fmtDateTime(x.sentAt)))];
    return x.customerId ? h('a', { class: 'row', href: `#/clientes/${x.customerId}` }, body) : h('div', { class: 'row' }, body);
  };
  function show(d) {
    total.textContent = `${fmtInt(d.total)} enviado${d.total === 1 ? '' : 's'}`;
    const nav = (label, to, off) => h('button', { class: 'btn btn-sm', type: 'button', disabled: off, onclick: () => { page = to; refresh(); } }, label);
    box.replaceChildren(...[d.items.length ? h('div', { class: 'rows' }, d.items.map(row)) : empty(q || stage ? 'Nenhum e-mail encontrado com essa busca.' : 'Nenhum e-mail enviado ainda.'),
      d.pages > 1 ? h('div', { class: 'pager' }, nav('Anterior', page - 1, page <= 1), h('span', { class: 'num' }, `Página ${d.page} de ${d.pages}`), nav('Próxima', page + 1, page >= d.pages)) : null].filter(Boolean));
  }
  async function refresh() {
    const mine = ++seq;
    try { const d = await load(); if (mine === seq) show(d); } catch (e) { if (mine === seq) box.replaceChildren(errorBox(e.message)); }
  }
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Buscar cliente', 'aria-label': 'Buscar por nome, usuário, WhatsApp ou e-mail', value: q });
  search.addEventListener('input', debounce(() => { q = search.value.trim(); page = 1; refresh(); }, 350));
  const pick = h('select', { class: 'input', 'aria-label': 'Filtrar por e-mail' }, h('option', { value: '' }, 'Todos os e-mails'), first.stages.map((s) => h('option', { value: s.key }, s.label)));
  pick.onchange = () => { stage = pick.value; page = 1; refresh(); };
  show(first);
  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'E-mails enviados'), total),
    h('div', { class: 'toolbar', style: 'margin-bottom:14px' }, h('div', { class: 'search' }, icon('search', 18), search), pick),
    box,
    h('p', { class: 'hint' }, '"Enviado" quer dizer que o serviço de e-mail aceitou a mensagem. Não garante que ela caiu na caixa de entrada nem que foi aberta.'));
}
