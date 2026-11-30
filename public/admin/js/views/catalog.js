// Planos, adicionais e pacotes — copiados da documentação (não há endpoint de consulta).
import { h } from '../ui.js';
import { catalog } from '../api.js';

const table = (title, items, { showGroup = false } = {}) =>
  h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', {}, title), h('span', { class: 'spacer' }), h('span', { class: 'muted num' }, `${items.length}`)),
    h('div', { class: 'rows' }, items.map((i) => h('div', { class: 'row' },
      h('div', { class: 'who' }, h('strong', {}, i.name), h('span', {}, [showGroup ? i.group : null, i.unavailable].filter(Boolean).join(' · '))),
      h('code', { class: 'muted num' }, `ID ${i.id}`)))));

export async function renderCatalog() {
  const c = await catalog();
  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Planos e pacotes')),
    h('p', { class: 'note-box' }, 'A API não tem endpoint para consultar planos e pacotes. Esta lista é a que consta na documentação do fornecedor. Se o fornecedor criar ou mudar algum item, a lista precisa ser atualizada no sistema.'),
    h('div', { class: 'grid grid-2' },
      table('Planos', c.plans), table('Adicionais', c.addons)),
    h('div', { class: 'grid grid-2' },
      table('Pacotes IPTV', c.iptvPackages, { showGroup: true }),
      h('div', { class: 'grid' },
        table('Pacotes P2P', c.p2pPackages, { showGroup: true }),
        table('Pacotes Krator', c.kratorPackages),
        table('Pacotes Nexus', c.nexusPackages))));
}
