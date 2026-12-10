// Financeiro: duas abas na mesma tela — "Resumo" (faturamento, formas de pagamento,
// taxa de aprovação, estornos, gráfico, relatório em PDF) e "Pagamentos" (lista de
// pagamentos registrados, com estorno e exportação). A antiga aba "Pagamentos" foi
// unida aqui (#/pagamentos redireciona para cá).
import { h, icon, fmtInt, fmtMoney, fmtDate, METHODS, empty, toast, formModal } from '../ui.js';
import { get, post } from '../api.js';

const todayStr = () => new Date().toLocaleDateString('en-CA');
const shift = (date, days) => { const dt = new Date(`${date}T12:00:00`); dt.setDate(dt.getDate() + days); return dt.toLocaleDateString('en-CA'); };

export async function renderFinance({ query, navigate }) {
  const tab = query.tab === 'pagamentos' ? 'pagamentos' : 'resumo';

  const head = h('div', { class: 'page-head' }, h('h1', {}, 'Financeiro'));
  const tabs = h('div', { class: 'seg', role: 'tablist', 'aria-label': 'Seções do financeiro' },
    h('button', { type: 'button', class: tab === 'resumo' ? 'active' : '', onclick: () => navigate('#/financeiro') }, 'Resumo'),
    h('button', { type: 'button', class: tab === 'pagamentos' ? 'active' : '', onclick: () => navigate('#/financeiro?tab=pagamentos') }, 'Pagamentos'));

  const body = tab === 'pagamentos' ? await paymentsTab({ query, navigate }) : await summaryTab({ query, navigate });
  return h('div', {}, head, tabs, body);
}

// ---------- Aba: Resumo ----------
async function summaryTab({ query, navigate }) {
  const params = new URLSearchParams();
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  const d = await get(`/finance?${params}`);
  const { fromDate, toDate } = d;
  const today = todayStr();
  const go = (from, to) => navigate(`#/financeiro?from=${from}&to=${to}`);

  const presets = [
    ['Hoje', today, today],
    ['7 dias', shift(today, -6), today],
    ['30 dias', shift(today, -29), today],
    ['Este mês', `${today.slice(0, 8)}01`, today],
    ['Este ano', `${today.slice(0, 4)}-01-01`, today],
  ];
  const presetRow = h('div', { class: 'fin-presets' }, presets.map(([label, f, t]) =>
    h('button', { class: `btn btn-sm ${f === fromDate && t === toDate ? 'btn-primary' : ''}`, onclick: () => go(f, t) }, label)));

  const fromIn = h('input', { class: 'input', type: 'date', value: fromDate });
  const toIn = h('input', { class: 'input', type: 'date', value: toDate });
  const applyBtn = h('button', { class: 'btn', onclick: () => go(fromIn.value || fromDate, toIn.value || toDate) }, 'Aplicar');
  const pdfBtn = h('a', { class: 'btn btn-primary', href: `/api/admin/finance/report.pdf?from=${fromDate}&to=${toDate}`, target: '_blank', rel: 'noopener' }, icon('wallet', 18), 'Baixar relatório (PDF)');

  const stat = (label, value, hint, accent) => h('div', { class: `fin-stat ${accent ? 'accent' : ''}` },
    h('span', { class: 'fin-stat-label' }, label), h('strong', { class: 'num' }, value), hint ? h('span', { class: 'fin-stat-hint' }, hint) : null);

  const cards = h('div', { class: 'fin-grid' },
    stat('Faturamento', fmtMoney(d.revenueCents), `${fmtInt(d.payments)} pagamento(s)`, true),
    stat('Taxa de aprovação', d.approvalRate == null ? '—' : `${d.approvalRate}%`, 'aprovados ÷ total'),
    stat('No cartão', fmtMoney(d.cardCents), `${fmtInt(d.cardCount)} no cartão`),
    stat('Estornos', fmtInt(d.refunds), fmtMoney(d.refundsCents)),
    stat('Renovações', fmtInt(d.renewals)),
    stat('Novos assinantes', fmtInt(d.newClients)),
    stat('Por indicação', fmtInt(d.referrals)),
    stat('Ticket médio', fmtMoney(d.avgTicket)));

  const methodsUsed = d.byMethod.filter((m) => m.count);
  const methods = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Por forma de pagamento'),
    methodsUsed.length
      ? h('div', { class: 'rows' }, methodsUsed.map((m) => h('div', { class: 'row' },
        h('div', { class: 'who' }, h('strong', {}, `${m.label}`), h('span', { class: 'num' }, `${m.count} pagamento(s)`)),
        h('strong', { class: 'num' }, fmtMoney(m.cents)))))
      : h('p', { class: 'muted' }, 'Nenhum pagamento no período.'));

  const chart = (() => {
    const s = d.series;
    if (!s.length) return null;
    const max = Math.max(...s.map((x) => x.cents), 1);
    const W = 760, H = 180, pad = 24, bw = Math.max(2, Math.min(28, (W - pad * 2) / s.length - 4));
    const gap = s.length > 1 ? (W - pad * 2 - bw) / (s.length - 1) : 0;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'fin-chart'); svg.setAttribute('role', 'img');
    s.forEach((x, i) => {
      const bh = Math.round((x.cents / max) * (H - pad * 2));
      const rect = document.createElementNS(ns, 'rect');
      rect.setAttribute('x', pad + i * gap); rect.setAttribute('y', H - pad - bh);
      rect.setAttribute('width', bw); rect.setAttribute('height', Math.max(1, bh));
      rect.setAttribute('rx', '2'); rect.setAttribute('fill', '#22c55e');
      const title = document.createElementNS(ns, 'title');
      title.textContent = `${fmtDate(x.date)}: ${fmtMoney(x.cents)} (${x.count})`;
      rect.append(title); svg.append(rect);
    });
    return h('section', { class: 'panel panel-pad form-grid' }, h('h2', {}, 'Faturamento por dia'), svg);
  })();

  return h('div', {},
    h('div', { class: 'page-head', style: 'margin-top:12px' }, h('span', { class: 'muted' }, `Período: ${fmtDate(d.from)} a ${fmtDate(d.to)}`), h('div', { class: 'spacer' }), pdfBtn),
    h('section', { class: 'panel panel-pad form-grid' },
      presetRow,
      h('div', { class: 'fin-range' },
        h('div', { class: 'field' }, h('label', {}, 'De'), fromIn),
        h('div', { class: 'field' }, h('label', {}, 'Até'), toIn),
        h('div', { class: 'field' }, h('label', { style: 'visibility:hidden' }, '.'), applyBtn))),
    cards,
    chart,
    methods);
}

// ---------- Aba: Pagamentos ----------
const monthRange = (offset = 0) => {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0);
  const iso = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  return { from: iso(start), to: iso(end) };
};

async function paymentsTab({ query, navigate }) {
  const def = monthRange(0);
  const from = query.from || def.from;
  const to = query.to || def.to;
  const page = Math.max(1, Number(query.page) || 1);
  const params = new URLSearchParams({ from, to, page, perPage: 50 });
  if (query.status) params.set('status', query.status);
  const data = await get(`/payments?${params}`);

  const go = (patch) => navigate(`#/financeiro?${new URLSearchParams({ tab: 'pagamentos', from, to, ...(query.status ? { status: query.status } : {}), ...patch })}`);
  const fromIn = h('input', { class: 'input', type: 'date', value: from, 'aria-label': 'De' });
  const toIn = h('input', { class: 'input', type: 'date', value: to, 'aria-label': 'Até' });
  const status = h('select', { class: 'input', 'aria-label': 'Situação' },
    h('option', { value: '' }, 'Todos'), h('option', { value: 'valid' }, 'Válidos'), h('option', { value: 'void' }, 'Estornados'));
  status.value = query.status || '';
  const apply = () => go({ from: fromIn.value, to: toIn.value, status: status.value, page: 1 });
  fromIn.onchange = apply; toIn.onchange = apply; status.onchange = apply;

  const voidPayment = (p) => formModal('Estornar pagamento', [{ name: 'reason', label: 'Motivo', required: true, max: 300 }], {
    submitLabel: 'Estornar', danger: true,
    note: `${fmtMoney(p.amount_cents)} de ${p.username} em ${fmtDate(p.paid_at)}.`,
    onSubmit: async (v, m) => { await post(`/payments/${p.id}/void`, { reason: v.reason }); m.close(); toast('Pagamento estornado.'); go({}); },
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
    h('div', { class: 'page-head', style: 'margin-top:12px' }, h('span', { class: 'muted' }, 'Pagamentos registrados no período'), h('div', { class: 'spacer' }),
      h('button', { class: 'btn', onclick: exportCsv, disabled: !data.items.length }, 'Exportar CSV')),
    h('div', { class: 'toolbar' },
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Período rápido' },
        h('button', { type: 'button', onclick: () => go({ ...monthRange(0), page: 1 }) }, 'Este mês'),
        h('button', { type: 'button', onclick: () => go({ ...monthRange(-1), page: 1 }) }, 'Mês passado')),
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
