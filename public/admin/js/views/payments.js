// Pagamentos registrados no banco próprio (a API não tem pagamentos).
import { h, icon, fmtMoney, fmtDate, METHODS, empty, toast, formModal } from '../ui.js';
import { get, post } from '../api.js';

const monthRange = (offset = 0) => {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0);
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { from: iso(start), to: iso(end) };
};

export async function renderPayments({ query, navigate }) {
  const def = monthRange(0);
  const from = query.from || def.from;
  const to = query.to || def.to;
  const page = Math.max(1, Number(query.page) || 1);
  const params = new URLSearchParams({ from, to, page, perPage: 50 });
  if (query.status) params.set('status', query.status);
  const data = await get(`/payments?${params}`);

  const go = (patch) => navigate(`#/pagamentos?${new URLSearchParams({ from, to, ...(query.status ? { status: query.status } : {}), ...patch })}`);
  const fromIn = h('input', { class: 'input', type: 'date', value: from, 'aria-label': 'De' });
  const toIn = h('input', { class: 'input', type: 'date', value: to, 'aria-label': 'Até' });
  const status = h('select', { class: 'input', 'aria-label': 'Situação' },
    h('option', { value: '' }, 'Todos'), h('option', { value: 'valid' }, 'Válidos'), h('option', { value: 'void' }, 'Estornados'));
  status.value = query.status || '';
  const apply = () => go({ from: fromIn.value, to: toIn.value, status: status.value });
  fromIn.onchange = apply; toIn.onchange = apply; status.onchange = apply;

  const voidPayment = (p) => formModal('Estornar pagamento', [{ name: 'reason', label: 'Motivo', required: true, max: 300 }], {
    submitLabel: 'Estornar', danger: true,
    note: `${fmtMoney(p.amount_cents)} de ${p.username} em ${fmtDate(p.paid_at)}.`,
    onSubmit: async (v, m) => {
      await post(`/payments/${p.id}/void`, { reason: v.reason });
      m.close();
      toast('Pagamento estornado.');
      go({});
    },
  });

  const exportCsv = () => {
    const rows = [['data', 'usuario', 'valor', 'forma', 'referencia', 'situacao', 'registrado_por']];
    for (const p of data.items) rows.push([fmtDate(p.paid_at), p.username, (p.amount_cents / 100).toFixed(2).replace('.', ','), METHODS[p.method] || p.method, p.reference || '', p.status === 'void' ? 'estornado' : 'valido', p.created_by]);
    const csv = rows.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
    const url = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = h('a', { href: url, download: `pagamentos_${from}_${to}.csv` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Pagamentos'), h('div', { class: 'spacer' }),
      h('button', { class: 'btn', onclick: exportCsv, disabled: !data.items.length }, 'Exportar CSV')),
    h('div', { class: 'toolbar' },
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Período rápido' },
        h('button', { type: 'button', onclick: () => go(monthRange(0)) }, 'Este mês'),
        h('button', { type: 'button', onclick: () => go(monthRange(-1)) }, 'Mês passado')),
      fromIn, toIn, status),
    h('section', { class: 'panel panel-pad' },
      h('div', { class: 'money' }, h('strong', { class: 'num' }, fmtMoney(data.sumCents)),
        h('span', { class: 'muted num' }, `${data.total} registro(s) no período · estornos não entram na soma`))),
    h('section', { class: 'panel' },
      data.items.length
        ? h('div', { class: 'rows' }, data.items.map((p) => h('div', { class: 'row' },
          h('a', { class: 'who', href: `#/clientes/${p.line_id}` },
            h('strong', { class: 'num' }, `${fmtMoney(p.amount_cents)} · ${p.username}`),
            h('span', { class: 'num' }, [fmtDate(p.paid_at), METHODS[p.method] || p.method, p.reference, p.status === 'void' ? `estornado: ${p.void_reason}` : null, `por ${p.created_by}`].filter(Boolean).join(' · '))),
          p.status === 'void' ? h('span', { class: 'pill expired' }, 'Estornado')
            : h('button', { class: 'btn btn-ghost btn-sm', onclick: () => voidPayment(p) }, 'Estornar'))))
        : empty('Nenhum pagamento neste período. Pagamentos são registrados na ficha do cliente ou ao renovar.'),
      data.pages > 1 ? h('div', { class: 'pager' },
        h('button', { class: 'btn btn-sm', disabled: page <= 1, onclick: () => go({ page: page - 1 }) }, 'Anterior'),
        h('span', { class: 'num' }, `Página ${page} de ${data.pages}`),
        h('button', { class: 'btn btn-sm', disabled: page >= data.pages, onclick: () => go({ page: page + 1 }) }, 'Próxima')) : null));
}
