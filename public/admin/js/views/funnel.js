// Funil de vendas: quantas pessoas chegaram em cada etapa, de onde vieram e onde pararam.
import { h, fmtInt, fmtMoney, fmtDate, fmtDateTime, empty, toast } from '../ui.js';
import { get } from '../api.js';
import { openPromo } from './promo.js';

const PERIODS = [[1, '24 horas'], [7, '7 dias'], [30, '30 dias'], [90, '90 dias']];
const FILTERS = [['', 'Todas'], ['parou', 'Pararam no pagamento'], ['teste', 'Fizeram o teste'], ['loja', 'Foram baixar o app'], ['pagou', 'Pagaram']];
const pct = (a, b) => (b ? `${(a / b * 100).toFixed(a / b < 0.1 ? 1 : 0).replace('.', ',')}%` : '0%');
const wa = (p) => { const n = String(p || '').replace(/\D/g, ''); return n.length < 10 ? '' : n.length <= 11 ? `55${n}` : n; };
const people = (n) => `${fmtInt(n)} pessoa${n === 1 ? '' : 's'}`;

export async function renderFunnel({ query, navigate }) {
  const days = PERIODS.some(([d]) => String(d) === query.dias) ? Number(query.dias) : 30;
  const step = FILTERS.some(([k]) => k === query.etapa) ? query.etapa : '';
  const d = await get(`/funnel?days=${days}&step=${step}`);
  const go = (x, e) => navigate(`#/funil?dias=${x}${e ? `&etapa=${e}` : ''}`);
  const seg = (label, list, cur, fn) => h('div', { class: 'seg', role: 'group', 'aria-label': label, style: 'flex-wrap:wrap' }, list.map(([v, l]) => h('button', { type: 'button', class: v === cur ? 'on' : '', 'aria-pressed': String(v === cur), onclick: () => fn(v) }, l)));
  const top = d.steps[0].count;

  // A maior perda entre duas etapas (só com gente suficiente para dizer algo).
  let worst = null;
  d.steps.forEach((s, i) => { const prev = d.steps[i - 1]; if (!i || prev.count < 10) return; const lost = prev.count - s.count; if (!worst || lost > worst.lost) worst = { lost, from: prev.label, to: s.label }; });

  const bar = (s, i, base, prev) => h('div', { style: 'padding:9px 0' },
    h('div', { style: 'display:flex;justify-content:space-between;gap:10px;align-items:baseline' }, h('span', {}, s.label),
      h('span', { class: 'num' }, h('strong', {}, fmtInt(s.count)), h('span', { class: 'muted' }, `  ${pct(s.count, base)}`))),
    h('div', { style: 'height:12px;border-radius:6px;background:rgba(127,127,127,.18);margin-top:5px;overflow:hidden' }, h('div', { style: `height:100%;border-radius:6px;background:#22c55e;width:${base ? Math.max(s.count ? 1.5 : 0, s.count / base * 100) : 0}%` })),
    i && prev.count > s.count ? h('span', { class: 'hint' }, `${people(prev.count - s.count)} parou${prev.count - s.count === 1 ? '' : 'aram'} antes desta etapa`.replace('parouaram', 'pararam')) : null);

  // Os botões em que esta pessoa clicou, na ordem (abre ali mesmo).
  const clickList = (p) => {
    const list = h('ol', { hidden: true, style: 'margin:8px 0 0;padding-left:20px;width:100%;line-height:1.6;overflow-wrap:anywhere' });
    const label = () => (list.hidden ? `Ver cliques (${fmtInt(p.clicks)})` : 'Esconder cliques');
    const btn = h('button', { class: 'btn btn-sm', type: 'button', style: 'margin-top:8px', onclick: async () => {
      if (!list.childElementCount) {
        btn.disabled = true;
        try { list.append(...(await get(`/funnel/clicks?v=${encodeURIComponent(p.id)}`)).items.map((c) => h('li', {}, h('strong', {}, c.label), h('span', { class: 'muted' }, ` · ${c.page} · ${fmtDateTime(c.at)}`)))); } catch (e) { toast(e.message, 'err'); return; } finally { btn.disabled = false; }
      }
      list.hidden = !list.hidden; btn.textContent = label();
    } }, label());
    return [btn, list];
  };
  const person = (p) => {
    const paid = p.far === 5; const n = wa(p.phone);
    return h('div', { class: 'row', style: 'align-items:flex-start;flex-wrap:wrap;gap:8px' },
      h('div', { class: 'who', style: 'flex:1;min-width:200px' }, h('strong', {}, p.name || p.email || 'Visitante sem nome'),
        p.name && p.email ? h('span', { style: 'overflow-wrap:anywhere;white-space:normal' }, p.email) : null,
        h('span', { style: 'white-space:normal' }, [p.source, p.device, fmtDateTime(p.lastAt)].filter(Boolean).join(' · ')),
        p.trial ? h('span', { style: 'white-space:normal' }, p.trial) : null,
        p.store ? h('span', { style: 'white-space:normal' }, '📲 Foi para a Google Play') : null,
        p.mailedAt ? h('span', { style: 'white-space:normal' }, `Lembrete enviado em ${fmtDateTime(p.mailedAt)}`) : null),
      h('div', { style: 'text-align:right' }, h('span', { class: `pill ${paid ? 'active' : p.far >= 3 ? 'expiring' : ''}` }, p.step), p.plan ? h('div', { class: 'muted', style: 'margin-top:4px' }, `${p.plan}${paid && p.cents ? ` · ${fmtMoney(p.cents)}` : ''}`) : null,
        n && !paid ? h('a', { class: 'btn btn-sm', style: 'margin-top:6px', href: `https://wa.me/${n}`, target: '_blank', rel: 'noopener' }, 'WhatsApp') : null,
        (p.email || n) && !paid ? h('div', {}, h('button', { class: 'btn btn-sm', type: 'button', style: 'margin-top:6px', onclick: () => openPromo(`v${p.id}`) }, 'Enviar promoção')) : null),
      p.clicks ? h('div', { style: 'width:100%' }, clickList(p)) : null);
  };

  // 30 por vez, para a tela não ficar enorme no celular.
  const rows = h('div', { class: 'rows' }); let shown = 0;
  const more = h('button', { class: 'btn btn-block', type: 'button', onclick: () => next() }, 'Ver mais');
  const next = () => { rows.append(...d.people.slice(shown, shown + 30).map(person)); shown += 30; more.hidden = shown >= d.people.length; };
  next();

  // Botões mais clicados: 10 primeiro, o resto ao tocar.
  const btnRow = (b) => h('div', { class: 'row' }, h('div', { class: 'who' }, h('strong', { style: 'white-space:normal;overflow-wrap:anywhere' }, b.label), h('span', {}, b.page)),
    h('div', { style: 'text-align:right;flex:none' }, h('strong', { class: 'num' }, people(b.people)), h('div', { class: 'muted num' }, `${fmtInt(b.clicks)} clique${b.clicks === 1 ? '' : 's'}`)));
  const btns = h('div', { class: 'rows' }, d.buttons.slice(0, 10).map(btnRow));
  const allBtns = d.buttons.length > 10 ? h('div', { style: 'padding:12px 14px' }, h('button', { class: 'btn btn-block', type: 'button', onclick: (e) => { btns.append(...d.buttons.slice(10).map(btnRow)); e.currentTarget.parentElement.remove(); } }, 'Ver todos os botões')) : null;

  const base = d.steps[0].count;
  return h('div', { class: 'form-grid' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Funil de vendas'), h('p', { class: 'muted' }, 'Até onde cada pessoa foi, do site até o pagamento.'))),
    seg('Período', PERIODS, days, (v) => go(v, step)),
    d.startedAt ? h('p', { class: 'muted', style: 'margin:0' }, `Contando desde ${fmtDate(d.startedAt)}. Renovações não entram.`) : null,
    !top ? empty('Ainda não há visitas no funil. Ele começa a contar a partir de agora.') : [
      h('section', { class: 'panel panel-pad' }, h('h2', { style: 'margin:0 0 6px' }, 'Do site ao pagamento'), d.steps.map((s, i) => bar(s, i, base, d.steps[i - 1])),
        worst && worst.lost > 0 ? h('p', { style: 'margin:8px 0 0' }, h('strong', {}, 'Maior perda: '), `entre "${worst.from}" e "${worst.to}" (${people(worst.lost)}).`) : null,
        d.outside ? h('p', { class: 'muted', style: 'margin:8px 0 0' }, `Mais ${fmtInt(d.outside)} compra${d.outside === 1 ? '' : 's'} no período de quem não foi reconhecido no funil.`) : null),
      h('section', { class: 'panel panel-pad' }, h('h2', { style: 'margin:0 0 6px' }, 'Teste grátis'), d.trial.map((s, i) => bar(s, i, d.trial[0].count, d.trial[i - 1]))),
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Baixar o aplicativo')),
        h('div', { class: 'rows' }, h('div', { class: 'row' }, h('div', { class: 'who' }, h('strong', { style: 'white-space:normal' }, 'Tocaram em "Baixar na Google Play"'), h('span', {}, 'Total')),
          h('div', { style: 'text-align:right;flex:none' }, h('strong', { class: 'num' }, people(d.store.people)), h('div', { class: 'muted num' }, `${fmtInt(d.store.clicks)} clique${d.store.clicks === 1 ? '' : 's'}`))),
        d.store.places.map((x) => btnRow({ ...x, label: x.label[0].toUpperCase() + x.label.slice(1), page: 'Botão da Google Play' }))),
        h('p', { class: 'hint', style: 'padding:0 14px 14px;margin:8px 0 0' }, 'Conta quem foi até a loja. Quantos instalaram de verdade aparece no Play Console.')),
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'De onde vieram')),
        h('div', { class: 'rows' }, d.sources.map((s) => h('div', { class: 'row' }, h('div', { class: 'who' }, h('strong', {}, s.source), h('span', { style: 'white-space:normal' }, `${people(s.entrou)} · ${fmtInt(s.teste)} teste${s.teste === 1 ? '' : 's'} · ${fmtInt(s.gerou)} gerou pagamento`.replace(/(\d+) gerou/, (m, n) => (n === '1' ? m : `${n} geraram`)))),
          h('div', { style: 'text-align:right' }, h('strong', { class: 'num' }, `${fmtInt(s.pagou)} pagou`.replace(/(\d+) pagou/, (m, n) => (n === '1' ? m : `${n} pagaram`))), s.cents ? h('div', { class: 'muted num' }, fmtMoney(s.cents)) : null))))),
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Botões mais clicados')), d.buttons.length ? [btns, allBtns] : h('p', { class: 'muted', style: 'padding:0 14px 14px' }, 'Nenhum clique ainda.')),
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, `Pessoas (${fmtInt(d.total)})`)),
        h('div', { style: 'padding:0 14px 12px' }, seg('Filtro', FILTERS, step, (v) => go(days, v))),
        d.people.length ? [rows, h('div', { style: 'padding:12px 14px' }, more)] : h('p', { class: 'muted', style: 'padding:0 14px 14px' }, 'Ninguém nesta etapa.'),
        d.total > d.people.length ? h('p', { class: 'muted', style: 'padding:0 14px 14px' }, `Mostrando as ${d.people.length} mais recentes.`) : null)]);
}
