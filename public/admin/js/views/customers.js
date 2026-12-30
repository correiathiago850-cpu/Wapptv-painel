import { openPayLink } from './pay-link.js';
import { openWa } from '../wa.js';
import { h, icon, meter, pill, displayName, fmtInt, fmtDate, empty, debounce, actionMenu, formModal, confirmModal, copyText, toast, waHref } from '../ui.js';
import { get, post, catalog } from '../api.js';
import { openPromo } from './promo.js';
import { periodFields, periodFrom, paymentFields, paymentFrom } from './forms.js';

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

  const reload = () => navigate(location.hash || '#/clientes');
  const go = (patch) => {
    const next = new URLSearchParams({ ...query, ...patch });
    for (const [k, v] of [...next]) if (!v) next.delete(k);
    if (!('page' in patch)) next.delete('page');
    navigate(`#/clientes?${next}`);
  };

  // ---------- Ações rápidas (sem abrir a ficha) ----------
  const renew = (c) => formModal(`Renovar ${displayName(c)}`, [...periodFields(), ...paymentFields()], {
    submitLabel: 'Renovar',
    note: `Vencimento atual: ${fmtDate(c.expDate)}. A renovação usa créditos da sua conta no fornecedor.`,
    onSubmit: async (v, m) => {
      const r = await post(`/customers/${c.id}/extend`, { ...periodFrom(v), payment: paymentFrom(v) });
      m.close(); toast(`Renovado. Novo vencimento: ${fmtDate(r.newExpDate)}.`); reload();
    },
  });
  const bonus = async (c) => {
    if (!(await confirmModal('Adicionar 48 horas', `Adicionar 48 horas à validade de ${displayName(c)}?`, { confirmLabel: 'Adicionar 48 horas' }))) return;
    try { const r = await post(`/customers/${c.id}/bonus48h`); toast(`48 horas adicionadas. Novo vencimento: ${fmtDate(r.newExpDate)}.`); reload(); }
    catch (e) { toast(e.message, 'err'); }
  };
  const toggleBlock = async (c) => {
    const blocking = c.status === 1;
    const ok = await confirmModal(blocking ? 'Bloquear cliente' : 'Desbloquear cliente',
      blocking ? `${displayName(c)} perde o acesso imediatamente. O vencimento não muda.` : `${displayName(c)} volta a ter acesso.`,
      { confirmLabel: blocking ? 'Bloquear' : 'Desbloquear', danger: blocking });
    if (!ok) return;
    try { await post(`/customers/${c.id}/${blocking ? 'block' : 'unblock'}`); toast(blocking ? 'Cliente bloqueado.' : 'Cliente desbloqueado.'); reload(); }
    catch (e) { toast(e.message, 'err'); }
  };
  const newPass = (c) => formModal(`Nova senha de ${displayName(c)}`, [
    { name: 'password', label: 'Nova senha', required: true, min: 4, max: 60, autocomplete: 'new-password' },
  ], {
    submitLabel: 'Recriar', danger: true,
    note: 'O cliente precisará usar a nova senha nos aplicativos e na área do cliente.',
    onSubmit: async (v, m) => { await post(`/customers/${c.id}/recreate`, { password: v.password }); m.close(); toast('Cliente recriado com a nova senha.'); reload(); },
  });
  const showPass = (c) => {
    if (!c.password) return toast('A senha não foi informada pela API. Use "Nova senha" para definir uma.', 'err');
    formModal(`Senha de ${displayName(c)}`, [], {
      submitLabel: 'Copiar senha',
      note: h('div', {}, h('p', { class: 'muted' }, 'Usuário:'), h('code', { class: 'num big-code' }, c.username),
        h('p', { class: 'muted', style: 'margin-top:10px' }, 'Senha:'), h('code', { class: 'num big-code' }, c.password)),
      onSubmit: async (_v, m) => { await copyText(c.password); m.close(); },
    });
  };
  const waOpen = (c) => openWa(waHref(c.whatsapp, c.profile?.phone));

  const menuFor = (c) => actionMenu([
    { label: 'Abrir ficha', icon: 'eye', onClick: () => navigate(`#/clientes/${c.id}`) },
    'sep',
    c.isTrial ? null : { label: 'Renovar', icon: 'refresh', onClick: () => renew(c) },
    { label: '+ 48 horas', icon: 'clock', onClick: () => bonus(c) },
    { label: c.status === 1 ? 'Bloquear' : 'Desbloquear', icon: c.status === 1 ? 'lock' : 'unlock', onClick: () => toggleBlock(c), danger: c.status === 1 },
    'sep',
    { label: 'Ver / copiar senha', icon: 'key', onClick: () => showPass(c) },
    { label: 'Definir nova senha', icon: 'key', onClick: () => newPass(c) },
    { label: 'Copiar usuário', icon: 'copy', onClick: () => copyText(c.username) },
    { label: 'Link de pagamento', icon: 'wallet', onClick: () => openPayLink(c.id) },
    { label: 'Enviar promoção', icon: 'whatsapp', onClick: () => openPromo(`l${c.id}`) },
    waHref(c.whatsapp, c.profile?.phone) ? { label: 'Abrir WhatsApp', icon: 'whatsapp', onClick: () => waOpen(c) } : null,
  ], { label: `Ações de ${displayName(c)}` });

  // ---------- Seleção e ações em massa ----------
  const selected = new Set();
  const checks = [];
  const bar = h('div', { class: 'bulk-bar', hidden: true });
  const clearSel = () => { selected.clear(); checks.forEach((x) => { x.cb.checked = false; }); if (selectAll) selectAll.checked = false; updateBar(); };
  const bulkRun = async (action, extra = {}) => {
    const ids = [...selected];
    if (!ids.length) return;
    try {
      const r = await post('/customers/bulk', { ids, action, ...extra });
      toast(`${r.ok} de ${r.total} aplicado(s)${r.failed ? ` · ${r.failed} falhou(aram)` : ''}.`, r.failed ? 'err' : undefined);
      reload();
    } catch (e) { toast(e.message, 'err'); }
  };
  const bulkRenew = () => formModal(`Renovar ${selected.size} cliente(s)`, periodFields(), {
    submitLabel: 'Renovar todos', note: 'Estende o acesso de cada cliente selecionado. Usa créditos da sua conta no fornecedor (um por cliente).',
    onSubmit: async (v, m) => { m.close(); await bulkRun('extend', periodFrom(v)); },
  });
  const bulkBonus = async () => { if (await confirmModal('+ 48 horas', `Adicionar 48 horas a ${selected.size} cliente(s)?`, { confirmLabel: 'Adicionar 48 horas' })) bulkRun('bonus48h'); };
  const bulkBlock = async () => { if (await confirmModal('Bloquear', `Bloquear ${selected.size} cliente(s)? Eles perdem o acesso na hora (o vencimento não muda).`, { confirmLabel: 'Bloquear', danger: true })) bulkRun('block'); };
  const bulkUnblock = async () => { if (await confirmModal('Desbloquear', `Desbloquear ${selected.size} cliente(s)?`, { confirmLabel: 'Desbloquear' })) bulkRun('unblock'); };
  function updateBar() {
    bar.hidden = selected.size === 0;
    bar.replaceChildren(
      h('strong', {}, `${selected.size} selecionado(s)`),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: bulkRenew }, icon('refresh', 16), 'Renovar'),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: bulkBonus }, '+ 48h'),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: bulkBlock }, 'Bloquear'),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: bulkUnblock }, 'Desbloquear'),
      h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: clearSel }, 'Limpar'));
  }
  const selectAll = h('input', { type: 'checkbox', 'aria-label': 'Selecionar todos desta página' });
  selectAll.onchange = () => { checks.forEach((x) => { x.cb.checked = selectAll.checked; if (selectAll.checked) selected.add(x.id); else selected.delete(x.id); }); updateBar(); };

  // ---------- Busca, filtros e ordenação ----------
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Buscar por nome, usuário, WhatsApp ou ID', 'aria-label': 'Buscar clientes', value: query.q || '' });
  search.addEventListener('input', debounce(() => go({ q: search.value.trim() }), 500));
  const plan = h('select', { class: 'input', 'aria-label': 'Filtrar por plano' },
    h('option', { value: '' }, 'Todos os planos'), cat.plans.map((p) => h('option', { value: p.id }, p.name)));
  plan.value = query.plan || '';
  plan.onchange = () => go({ plan: plan.value });
  const order = h('select', { class: 'input', 'aria-label': 'Ordenar' }, ORDERS.map(([v, l]) => h('option', { value: v }, l)));
  order.value = query.orderBy || 'exp_date.ASC';
  order.onchange = () => go({ orderBy: order.value });

  const curLabel = (VIEWS.find(([k]) => k === view) || VIEWS[0])[1];
  const filterBtn = actionMenu(
    VIEWS.map(([k, l]) => ({ label: l + (k === view ? '  ✓' : ''), onClick: () => go({ view: k, page: '' }) })),
    { label: 'Filtrar clientes', ico: 'filter', text: curLabel });

  const title = view.startsWith('expiring') ? 'Vencimentos' : 'Clientes';
  const list = data.items.length
    ? h('div', { class: 'rows cards' },
      data.items.map((c) => {
        const cb = h('input', { type: 'checkbox', class: 'row-check', 'aria-label': `Selecionar ${displayName(c)}` });
        cb.onchange = () => { if (cb.checked) selected.add(c.id); else selected.delete(c.id); selectAll.checked = selected.size === checks.length && checks.length > 0; updateBar(); };
        checks.push({ cb, id: c.id });
        return h('div', { class: 'row customer card-row' },
          cb,
          h('a', { class: 'row-main', href: `#/clientes/${c.id}` },
            h('div', { class: 'who' },
              h('strong', {}, displayName(c)),
              h('span', {}, [c.profile?.name ? c.username : null, c.whatsapp || c.profile?.phone, `ID ${c.id}`].filter(Boolean).join(' · '))),
            h('span', { class: 'plan' }, c.planName || '—'),
            meter(c),
            h('span', { class: 'sit' }, pill(c.situation))),
          menuFor(c));
      }))
    : empty(query.q ? `Nenhum cliente encontrado para "${query.q}".` : 'Nenhum cliente nesta lista.',
      view === 'all' && !query.q ? h('a', { class: 'btn btn-primary', href: '#/clientes/novo' }, icon('plus'), 'Cadastrar cliente') : null);

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, title), h('span', { class: 'muted num' }, `${fmtInt(data.total)} encontrado(s)`),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn', type: 'button', title: data.lastSyncAt ? `Última leitura da API: ${new Date(data.lastSyncAt).toLocaleString('pt-BR')}` : 'Reler a lista na API',
        onclick: async (e) => { e.currentTarget.disabled = true; try { await post('/sync'); } catch (ex) { alert(ex.message); } navigate(location.hash || '#/clientes'); } }, icon('refresh', 18), 'Atualizar'),
      h('a', { class: 'btn btn-primary', href: '#/clientes/novo' }, icon('plus'), 'Novo cliente')),
    h('div', { class: 'toolbar' },
      h('div', { class: 'search' }, icon('search', 18), search),
      filterBtn, plan, order),
    query.q ? h('p', { class: 'muted' }, 'A busca procura usuário, WhatsApp, observações e ID (dados lidos da API) e nome e e-mail (base própria).') : null,
    bar,
    data.items.length ? h('label', { class: 'select-all' }, selectAll, 'Selecionar todos desta página') : null,
    h('section', { class: 'panel panel-plain' }, list,
      data.pages > 1
        ? h('div', { class: 'pager' },
          h('button', { class: 'btn btn-sm', disabled: page <= 1, onclick: () => go({ page: String(page - 1) }) }, 'Anterior'),
          h('span', { class: 'num' }, `Página ${page} de ${data.pages}`),
          h('button', { class: 'btn btn-sm', disabled: page >= data.pages, onclick: () => go({ page: String(page + 1) }) }, 'Próxima'))
        : null));
}
