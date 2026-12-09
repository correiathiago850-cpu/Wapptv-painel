import { h, icon, fmtInt, fmtMoney, fmtDate } from '../ui.js';
import { get } from '../api.js';

const todayStr = () => new Date().toLocaleDateString('en-CA');
const shift = (date, days) => { const dt = new Date(`${date}T12:00:00`); dt.setDate(dt.getDate() + days); return dt.toLocaleDateString('en-CA'); };

export async function renderFinance({ query, navigate }) {
  const params = new URLSearchParams();
  if (query.from) params.set('from', query.from);
  if (query.to) params.set('to', query.to);
  const d = await get(`/finance?${params}`);
  const { fromDate, toDate } = d;
  const today = todayStr();
  const go = (from, to) => navigate(`#/financeiro?from=${from}&to=${to}`);

  // Atalhos de período
  const presets = [
    ['Hoje', today, today],
    ['7 dias', shift(today, -6), today],
    ['30 dias', shift(today, -29), today],
    ['Este mês', `${today.slice(0, 8)}01`, today],
    ['Este ano', `${today.slice(0, 4)}-01-01`, today],
  ];
  const presetRow = h('div', { class: 'fin-presets' }, presets.map(([label, f, t]) =>
    h('button', { class: `btn btn-sm ${f === fromDate && t === toDate ? 'btn-primary' : ''}`, onclick: () => go(f, t) }, label)));

  // Período personalizado
  const fromIn = h('input', { class: 'input', type: 'date', value: fromDate });
  const toIn = h('input', { class: 'input', type: 'date', value: toDate });
  const applyBtn = h('button', { class: 'btn', onclick: () => go(fromIn.value || fromDate, toIn.value || toDate) }, 'Aplicar');

  const pdfBtn = h('a', { class: 'btn btn-primary', href: `/api/admin/finance/report.pdf?from=${fromDate}&to=${toDate}`, target: '_blank', rel: 'noopener' }, icon('wallet', 18), 'Baixar relatório (PDF)');

  const stat = (label, value, hint, accent) => h('div', { class: `fin-stat ${accent ? 'accent' : ''}` },
    h('span', { class: 'fin-stat-label' }, label), h('strong', { class: 'num' }, value), hint ? h('span', { class: 'fin-stat-hint' }, hint) : null);

  const cards = h('div', { class: 'fin-grid' },
    stat('Faturamento', fmtMoney(d.revenueCents), `${fmtInt(d.payments)} pagamento(s)`, true),
    stat('Renovações', fmtInt(d.renewals)),
    stat('Novos assinantes', fmtInt(d.newClients)),
    stat('Por indicação', fmtInt(d.referrals)),
    stat('Pagamentos avulsos', fmtInt(d.avulsos)),
    stat('Ticket médio', fmtMoney(d.avgTicket)));

  // Por forma de pagamento
  const methodsUsed = d.byMethod.filter((m) => m.count);
  const methods = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Por forma de pagamento'),
    methodsUsed.length
      ? h('div', { class: 'rows' }, methodsUsed.map((m) => h('div', { class: 'row' },
        h('div', { class: 'who' }, h('strong', {}, `${m.label}`), h('span', { class: 'num' }, `${m.count} pagamento(s)`)),
        h('strong', { class: 'num' }, fmtMoney(m.cents)))))
      : h('p', { class: 'muted' }, 'Nenhum pagamento no período.'));

  // Gráfico simples (barras por dia) em SVG inline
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
    h('div', { class: 'page-head' }, h('h1', {}, 'Financeiro'), h('div', { class: 'spacer' }), pdfBtn),
    h('p', { class: 'muted' }, `Período: ${fmtDate(d.from)} a ${fmtDate(d.to)}. Escolha um atalho ou um intervalo personalizado.`),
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
