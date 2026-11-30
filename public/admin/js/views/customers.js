import { h, icon, meter, pill, displayName, fmtInt, empty, debounce } from '../ui.js';
import { get, post, catalog } from '../api.js';

const VIEWS = [
  ['all', 'Todos'], ['active', 'Ativos'], ['expiring48', 'Vencem em 48 h'], ['expiring7', 'Vencem em 7 dias'],
  ['expired', 'Vencidos'], ['blocked', 'Bloqueados'], ['trial', 'Testes'], ['trash', 'Lixeira'],
];
const ORDERS = [
  ['exp_date.ASC', 'Vencimento mais próximo'], ['exp_date.DESC', 'Vencimento mais distante'],
  ['createdAt.DESC', 'Cadastro mais recente'], ['createdAt.ASC', 'Cadastro mais antigo'],
];

export async function renderCustomers({ query, navigate }) {
  const view = VIEWS.some(([k]) => k === query.view) ? query.view : 'all';
  const page = Math.max(1, Number(query.page) || 1);
  const params = new URLSearchParams({ view, page, perPage: 25 });
  if (query.q) params.set('q', query.q);
  if (query.plan) params.set('plan', query.plan);
  if (query.orderBy) params.set('orderBy', query.orderBy);
  const [data, cat] = await Promise.all([get(`/customers?${params}`), catalog()]);

  const go = (patch) => {
    const next = new URLSearchParams({ ...query, ...patch });
    for (const [k, v] of [...next]) if (!v) next.delete(k);
    if (!('page' in patch)) next.delete('page');
    navigate(`#/clientes?${next}`);
  };

  const search = h('input', { class: 'input', type: 'search', placeholder: 'Buscar por nome, usuário, WhatsApp ou ID', 'aria-label': 'Buscar clientes', value: query.q || '' });
  search.addEventListener('input', debounce(() => go({ q: search.value.trim() }), 500));
  const plan = h('select', { class: 'input', 'aria-label': 'Filtrar por plano' },
    h('option', { value: '' }, 'Todos os planos'), cat.plans.map((p) => h('option', { value: p.id }, p.name)));
  plan.value = query.plan || '';
  plan.onchange = () => go({ plan: plan.value });
  const order = h('select', { class: 'input', 'aria-label': 'Ordenar' }, ORDERS.map(([v, l]) => h('option', { value: v }, l)));
  order.value = query.orderBy || 'exp_date.ASC';
  order.onchange = () => go({ orderBy: order.value });

  const title = view.startsWith('expiring') ? 'Vencimentos' : 'Clientes';
  const list = data.items.length
    ? h('div', { class: 'rows' },
      h('div', { class: 'row-head', 'aria-hidden': 'true' }, h('span', {}, 'Cliente'), h('span', {}, 'Plano'), h('span', {}, 'Validade'), h('span', {}, 'Situação')),
      data.items.map((c) =>
        h('a', { class: 'row customer', href: `#/clientes/${c.id}` },
          h('div', { class: 'who' },
            h('strong', {}, displayName(c)),
            h('span', {}, [c.profile?.name ? c.username : null, c.whatsapp, `ID ${c.id}`].filter(Boolean).join(' · '))),
          h('span', { class: 'plan' }, c.planName || '—'),
          meter(c),
          h('span', {}, pill(c.situation)))))
    : empty(query.q ? `Nenhum cliente encontrado para "${query.q}".` : 'Nenhum cliente nesta lista.',
      view === 'all' && !query.q ? h('a', { class: 'btn btn-primary', href: '#/clientes/novo' }, icon('plus'), 'Cadastrar cliente') : null);

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, title), h('span', { class: 'muted num' }, `${fmtInt(data.total)} encontrado(s)`),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn', type: 'button', title: data.lastSyncAt ? `Última leitura da API: ${new Date(data.lastSyncAt).toLocaleString('pt-BR')}` : 'Reler a lista na API',
        onclick: async (e) => { e.currentTarget.disabled = true; try { await post('/sync'); } catch (ex) { alert(ex.message); } navigate(location.hash || '#/clientes'); } }, icon('refresh', 18), 'Atualizar'),
      h('a', { class: 'btn btn-primary', href: '#/clientes/novo' }, icon('plus'), 'Novo cliente')),
    h('nav', { class: 'tabs', 'aria-label': 'Filtros rápidos' }, VIEWS.map(([k, l]) =>
      h('a', { href: `#/clientes?view=${k}${query.q ? '&q=' + encodeURIComponent(query.q) : ''}`, class: k === view ? 'on' : '', 'aria-current': k === view ? 'page' : null }, l))),
    h('div', { class: 'toolbar' }, h('div', { class: 'search' }, icon('search', 18), search), plan, order),
    query.q ? h('p', { class: 'muted' }, 'A busca procura usuário, WhatsApp, observações e ID (dados lidos da API) e nome e e-mail (base própria).') : null,
    h('section', { class: 'panel' }, list,
      data.pages > 1
        ? h('div', { class: 'pager' },
          h('button', { class: 'btn btn-sm', disabled: page <= 1, onclick: () => go({ page: String(page - 1) }) }, 'Anterior'),
          h('span', { class: 'num' }, `Página ${page} de ${data.pages}`),
          h('button', { class: 'btn btn-sm', disabled: page >= data.pages, onclick: () => go({ page: String(page + 1) }) }, 'Próxima'))
        : null));
}
