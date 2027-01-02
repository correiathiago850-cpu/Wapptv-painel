// Visitas do site: online agora e o período escolhido, por dia (ou por hora, quando é um dia só) e por página.
import { h, icon, fmtInt, confirmModal, toast } from '../ui.js';
import { get, post } from '../api.js';
import { periodBar, periodQuery, periodName, weekday } from '../period.js';

const br = (k) => `${k.slice(8)}/${k.slice(5, 7)}`;
const plural = (n, a, b) => `${fmtInt(n)} ${n === 1 ? a : b}`;

export async function renderVisits({ query, navigate }) {
  const d = await get(`/visits?${periodQuery(query)}`);
  const go = (p) => navigate(`#/visitas?${p}`);
  const again = () => navigate(location.hash || '#/visitas');

  const stat = (label, value, hint, accent) => h('div', { class: `fin-stat ${accent ? 'accent' : ''}` },
    h('span', { class: 'fin-stat-label' }, label), h('strong', { class: 'num' }, fmtInt(value)), hint ? h('span', { class: 'fin-stat-hint' }, hint) : null);
  const name = (x) => (d.one ? `${x.k}h` : br(x.k));
  const some = d.series.some((x) => x.uv);
  const max = Math.max(1, ...d.series.map((x) => x.uv));

  // Barras por dia ou por hora; tocar num dia abre aquele dia.
  const n = d.series.length; const every = Math.ceil(n / 6);
  const chart = h('div', { class: 'vis-chart', role: 'img', 'aria-label': `Visitantes ${d.one ? 'por hora' : 'por dia'}` }, d.series.map((x, i) => h('button', {
    type: 'button', class: 'vis-col', tabindex: '-1', title: `${name(x)}: ${plural(x.uv, 'visitante', 'visitantes')}, ${plural(x.pv, 'visualização', 'visualizações')}`, disabled: d.one, onclick: () => go(`de=${x.k}`),
  }, h('span', { class: 'vis-bar', style: `height:calc((100% - 20px) * ${x.uv ? Math.max(0.03, x.uv / max) : 0})` }), h('small', {}, i % every === 0 ? name(x) : ''))));

  // Lista: do dia mais novo para o mais antigo, 10 por vez. Num dia só, as horas com movimento.
  const list = d.one ? d.series.filter((x) => x.uv) : [...d.series].reverse();
  const row = (x) => h(d.one ? 'div' : 'button', { class: 'row', ...(d.one ? {} : { type: 'button', onclick: () => go(`de=${x.k}`) }) },
    h('div', { class: 'who' }, h('strong', {}, d.one ? `${x.k}:00 às ${x.k}:59` : `${br(x.k)}/${x.k.slice(0, 4)}`), h('span', {}, [d.one ? '' : weekday(x.k), plural(x.pv, 'visualização', 'visualizações')].filter(Boolean).join(' · '))),
    h('strong', { class: 'num', style: 'text-align:right' }, plural(x.uv, 'visitante', 'visitantes')));
  const rows = h('div', { class: 'rows' }); let shown = 0;
  const more = h('button', { class: 'btn btn-block', type: 'button', onclick: () => next() }, 'Ver mais dias');
  const next = () => { rows.append(...list.slice(shown, shown + 10).map(row)); shown += 10; more.parentElement && (more.parentElement.hidden = shown >= list.length); };
  const moreBox = h('div', { style: 'padding:12px 14px' }, more); next();

  return h('div', { class: 'form-grid' },
    h('div', { class: 'page-head' }, h('h1', {}, 'Visitas do site'), h('div', { class: 'spacer' }),
      h('button', { class: 'btn', type: 'button', onclick: again }, icon('refresh', 18), 'Atualizar')),
    periodBar(query, d, go),
    h('div', { class: 'fin-grid', style: 'margin:0' },
      stat('Online agora', d.online, 'nos últimos 5 minutos', true),
      stat('Visitantes', d.uniques, d.one ? 'pessoas neste dia' : 'pessoas diferentes no período'),
      stat('Visualizações', d.views, 'páginas abertas'),
      d.one ? h('div', { class: 'fin-stat' }, h('span', { class: 'fin-stat-label' }, 'Hora mais forte'), h('strong', {}, some ? `${d.series.reduce((a, x) => (x.uv > a.uv ? x : a)).k}h` : '—'), h('span', { class: 'fin-stat-hint' }, 'com mais visitantes')) : stat('Média por dia', Math.round(d.series.reduce((a, x) => a + x.uv, 0) / (n || 1)), 'visitantes')),
    h('section', { class: 'panel panel-pad form-grid' }, h('h2', {}, d.one ? 'Visitantes por hora' : 'Visitantes por dia'),
      some ? [chart, d.one ? null : h('p', { class: 'hint' }, 'Toque em um dia para abrir só ele.')] : h('p', { class: 'muted' }, `Nenhuma visita em ${periodName(d)}.`)),
    h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Por página')),
      d.byPath.length ? h('div', { class: 'rows' }, d.byPath.map((r) => h('div', { class: 'row' }, h('div', { class: 'who' }, h('strong', {}, r.name), h('span', { class: 'num' }, plural(r.pv, 'visualização', 'visualizações'))),
        h('strong', { class: 'num', style: 'text-align:right' }, plural(r.uv, 'visitante', 'visitantes'))))) : h('p', { class: 'muted', style: 'padding:14px' }, 'Sem visitas neste período.')),
    some ? h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, d.one ? 'Hora a hora' : 'Dia a dia')), rows, list.length > 10 ? moreBox : null) : null,
    h('p', { class: 'muted', style: 'font-size:.85rem' }, 'Contagem anônima do site, checkout e portal, guardada por 90 dias. A mesma pessoa no mesmo aparelho conta uma vez.'),
    h('div', {}, h('button', { class: 'btn btn-danger', type: 'button', onclick: async () => {
      if (!(await confirmModal('Zerar visitas', 'Isso apaga TODAS as visitas registradas e o funil de vendas (ex.: suas visitas de teste). Não dá para desfazer. Continuar?', { confirmLabel: 'Zerar visitas', danger: true }))) return;
      try { const r = await post('/visits/reset'); toast(`Visitas zeradas (${r.removed || 0} removidas).`); again(); } catch (e) { toast(e.message, 'err'); }
    } }, icon('trash', 18), 'Zerar visitas')));
}
