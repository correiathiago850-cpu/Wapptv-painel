// Escolha do período (Visitas e Funil): atalhos + data específica ou intervalo. O período fica no endereço da tela.
import { h, toast } from './ui.js';

const PRESETS = [['hoje', 'Hoje'], ['ontem', 'Ontem'], ['7', '7 dias'], ['30', '30 dias']];
const br = (d) => d.split('-').reverse().join('/');
const WEEK = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
export const weekday = (d) => WEEK[new Date(`${d}T12:00:00Z`).getUTCDay()];
const shift = (d, n) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** O pedaço do endereço com o período atual (serve para a tela e para a API). */
export const periodQuery = (q) => (DATE.test(q.de || '') ? `de=${q.de}${DATE.test(q.ate || '') && q.ate !== q.de ? `&ate=${q.ate}` : ''}` : `dias=${PRESETS.some(([k]) => k === q.dias) ? q.dias : '30'}`);
export const periodName = (d) => (d.from === d.to ? `${weekday(d.from)}, ${br(d.from)}` : `${br(d.from)} a ${br(d.to)}`);

/** go(texto do período) abre a tela no novo período; d = { from, to } que a API devolveu. */
export function periodBar(query, d, go) {
  const cur = DATE.test(query.de || '') ? '' : periodQuery(query).slice(5); const today = new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  const field = (label, value) => { const i = h('input', { class: 'input', type: 'date', max: today, value, 'aria-label': label }); return [h('label', { class: 'per-f' }, h('span', {}, label), i), i]; };
  const [l1, de] = field('De', d.from); const [l2, ate] = field('Até', d.to);
  const show = (e) => { e.preventDefault(); if (!de.value) { toast('Escolha a data.', 'err'); de.focus(); return; } go(`de=${de.value}${ate.value && ate.value !== de.value ? `&ate=${ate.value}` : ''}`); };
  // Escolheu uma data inicial: o fim acompanha, para ver um dia só sem mexer em dois campos.
  de.addEventListener('change', () => { ate.value = de.value; });
  const one = d.from === d.to;
  return h('section', { class: 'panel panel-pad per' },
    h('div', { class: 'seg seg-4', role: 'group', 'aria-label': 'Período' }, PRESETS.map(([k, l]) => h('button', { type: 'button', class: k === cur ? 'on' : '', 'aria-pressed': String(k === cur), onclick: () => go(`dias=${k}`) }, l))),
    h('form', { class: 'per-form', onsubmit: show }, l1, l2, h('button', { class: 'btn btn-primary', type: 'submit' }, 'Ver')),
    h('div', { class: 'per-now' },
      one ? h('button', { class: 'btn btn-sm', type: 'button', 'aria-label': 'Dia anterior', onclick: () => go(`de=${shift(d.from, -1)}`) }, '‹') : null,
      h('strong', {}, periodName(d)),
      one ? h('button', { class: 'btn btn-sm', type: 'button', 'aria-label': 'Próximo dia', disabled: d.to >= today, onclick: () => go(`de=${shift(d.from, 1)}`) }, '›') : null));
}
