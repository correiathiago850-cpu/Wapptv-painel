// Visitas do site: online agora, hoje, 7 e 30 dias, gráfico por dia e por página.
import { h, icon, fmtInt, fmtDate, confirmModal, toast } from '../ui.js';
import { get, post } from '../api.js';

export async function renderVisits({ navigate }) {
  const d = await get('/visits');

  const stat = (label, value, hint, accent) => h('div', { class: `fin-stat ${accent ? 'accent' : ''}` },
    h('span', { class: 'fin-stat-label' }, label),
    h('strong', { class: 'num' }, fmtInt(value)),
    hint ? h('span', { class: 'fin-stat-hint' }, hint) : null);

  const cards = h('div', { class: 'fin-grid' },
    stat('Online agora', d.online, 'nos últimos 5 min', true),
    stat('Hoje', d.today.uniques, `${fmtInt(d.today.views)} visualizações`),
    stat('7 dias', d.week.uniques, `${fmtInt(d.week.views)} visualizações`),
    stat('30 dias', d.month.uniques, `${fmtInt(d.month.views)} visualizações`));

  const chart = (() => {
    const s = d.series;
    if (!s.length) return h('p', { class: 'muted' }, 'Ainda não há visitas registradas. Assim que as pessoas acessarem o site, os números aparecem aqui.');
    const max = Math.max(...s.map((x) => x.pv), 1);
    const W = 760, H = 180, pad = 24, bw = Math.max(2, Math.min(28, (W - pad * 2) / s.length - 4));
    const gap = s.length > 1 ? (W - pad * 2 - bw) / (s.length - 1) : 0;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.setAttribute('class', 'fin-chart'); svg.setAttribute('role', 'img');
    s.forEach((x, i) => {
      const bh = Math.round((x.pv / max) * (H - pad * 2));
      const rect = document.createElementNS(ns, 'rect');
      rect.setAttribute('x', pad + i * gap); rect.setAttribute('y', H - pad - bh);
      rect.setAttribute('width', bw); rect.setAttribute('height', Math.max(1, bh));
      rect.setAttribute('rx', '2'); rect.setAttribute('fill', '#22c55e');
      const title = document.createElementNS(ns, 'title');
      title.textContent = `${fmtDate(x.d)}: ${x.uv} visitante(s), ${x.pv} visualização(ões)`;
      rect.append(title); svg.append(rect);
    });
    return svg;
  })();

  const byPath = h('section', { class: 'panel panel-pad form-grid' },
    h('h2', {}, 'Por página (30 dias)'),
    d.byPath.length
      ? h('div', { class: 'rows' }, d.byPath.map((r) => h('div', { class: 'row' },
        h('div', { class: 'who' }, h('strong', {}, r.name), h('span', { class: 'num' }, `${fmtInt(r.uv)} visitante(s)`)),
        h('strong', { class: 'num' }, `${fmtInt(r.pv)} views`))))
      : h('p', { class: 'muted' }, 'Sem dados ainda.'));

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Visitas do site'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn btn-danger', type: 'button', onclick: async () => {
        if (!(await confirmModal('Zerar visitas', 'Isso apaga TODAS as visitas registradas e o funil de vendas (ex.: suas visitas de teste). Não dá para desfazer. Continuar?', { confirmLabel: 'Zerar visitas', danger: true }))) return;
        try { const r = await post('/visits/reset'); toast(`Visitas zeradas (${r.removed || 0} removidas).`); navigate(location.hash || '#/visitas'); }
        catch (e) { toast(e.message, 'err'); }
      } }, icon('trash', 18), 'Zerar visitas'),
      h('button', { class: 'btn', type: 'button', onclick: () => navigate(location.hash || '#/visitas') }, icon('refresh', 18), 'Atualizar')),
    h('p', { class: 'muted' }, 'Contagem anônima de quem acessa seu site de vendas, checkout e portal. "Visitante" conta cada pessoa uma vez; "visualizações" conta cada abertura de página.'),
    cards,
    h('section', { class: 'panel panel-pad form-grid' }, h('h2', {}, 'Visualizações por dia (30 dias)'), chart),
    byPath);
}
