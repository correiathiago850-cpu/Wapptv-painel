// Avaliações dos clientes: aprovar, esconder e escolher as 3 que aparecem no checkout.
import { h, icon, toast, empty, fmtInt, fmtDate, waHref } from '../ui.js';
import { get, post, put } from '../api.js';

const TABS = [['pending', 'Para aprovar'], ['approved', 'Aprovadas'], ['hidden', 'Escondidas'], ['spam', 'Ofensa ou spam']];
export async function renderReviews({ query, navigate }) {
  const box = h('div', { class: 'form-grid' }); let tab = TABS.some(([k]) => k === query?.aba) ? query.aba : 'pending';
  const load = async () => draw(await get('/reviews'));
  const act = (r, action, msg) => async (e) => { e.currentTarget.disabled = true; try { await post(`/reviews/${r.id}`, { action }); toast(msg); } catch (x) { toast(x.message, 'err'); } await load(); };
  const sw = (key, on, title, hint) => { const c = h('input', { type: 'checkbox', style: 'flex:none;width:20px;height:20px' }); c.checked = on; c.onchange = async () => { try { await put('/reviews', { [key]: c.checked }); toast('Salvo.'); } catch (x) { toast(x.message, 'err'); } load(); };
    return h('label', { class: 'row', style: 'display:flex;gap:12px;justify-content:flex-start;cursor:pointer' }, c, h('div', { class: 'who', style: 'flex:1 1 0;min-width:0;margin-right:auto;text-align:left' }, h('strong', {}, title), h('span', { style: 'white-space:normal' }, hint))); };
  const card = (r) => {
    const wa = waHref(r.phone); const low = r.stars <= 3; const b = (l, a, m, c = 'btn btn-sm') => h('button', { class: c, type: 'button', onclick: act(r, a, m) }, l);
    return h('div', { class: 'row', style: 'display:block' },
      h('div', { style: 'display:flex;justify-content:space-between;gap:10px;align-items:center' }, h('span', { style: 'color:#facc15;letter-spacing:1px', role: 'img', 'aria-label': `${r.stars} de 5 estrelas` }, '★'.repeat(r.stars), h('span', { style: 'opacity:.25' }, '★'.repeat(5 - r.stars))), r.inCheckout ? h('span', { class: 'pill active' }, 'No checkout') : null),
      h('p', { style: 'margin:6px 0;overflow-wrap:anywhere' }, r.text || h('span', { class: 'muted' }, 'Sem comentário, só a nota.')),
      h('p', { class: 'muted', style: 'margin:0;font-size:.85rem' }, h('a', { href: `#/clientes/${r.lineId}` }, r.name || r.username || 'Cliente'), ` · aparece como "${r.publicName}" · ${fmtDate(r.at)}`),
      h('div', { class: 'btn-row', style: 'margin-top:10px' }, r.status !== 'approved' ? b('Aprovar', 'approve', 'Aprovada.', 'btn btn-sm btn-primary') : null,
        r.status === 'approved' && r.text ? (r.featured ? b('Tirar dos 3 escolhidos', 'unfeature', 'Tirada.') : b('Escolher para o checkout', 'feature', 'Escolhida.')) : null,
        r.status !== 'hidden' ? b('Esconder', 'hide', 'Escondida. A nota continua na média.') : null, r.status !== 'spam' ? b('Ofensa ou spam', 'spam', 'Marcada. Não conta na média.') : null,
        low && wa ? h('a', { class: 'btn btn-sm', href: `${wa}?text=${encodeURIComponent('Oi! 👋 Aqui é da Wapp TV. Vi sua avaliação e quero resolver o que não ficou bom. Pode me contar o que aconteceu?')}`, target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp', 16), 'Resolver com o cliente') : null));
  };
  function draw(d) {
    const n = (k) => d.items.filter((r) => r.status === k).length; const list = d.items.filter((r) => r.status === tab);
    box.replaceChildren(...[h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Avaliações'), h('p', { class: 'muted' }, 'Só quem já pagou avalia. Nada aparece no site sem você aprovar.'))),
      h('section', { class: 'panel' }, h('div', { style: 'padding:14px' }, h('p', { style: 'margin:0 0 4px;font-size:1.25rem' }, h('strong', {}, d.count ? `★ ${d.average.toFixed(1).replace('.', ',')} de 5` : 'Nenhuma avaliação ainda')), h('p', { class: 'muted', style: 'margin:0' }, `${fmtInt(d.count)} ${d.count === 1 ? 'avaliação' : 'avaliações'} · `, d.live ? 'aparecendo no checkout ✅' : !d.show ? 'escondido por você' : d.count < d.min ? `aparece no checkout a partir de ${d.min} avaliações` : 'aprove um comentário para aparecer')),
        h('div', { class: 'rows' }, sw('show', d.show, 'Mostrar no checkout', 'A nota média e 3 comentários, abaixo do botão de pagar.'), sw('mail', d.mail, 'Pedir avaliação por e-mail', '10 dias depois da compra, uma vez por cliente.'))),
      h('div', { class: 'seg', role: 'group', 'aria-label': 'Situação', style: 'flex-wrap:wrap' }, TABS.map(([k, l]) => h('button', { type: 'button', class: k === tab ? 'on' : '', 'aria-pressed': String(k === tab), onclick: () => { tab = k; draw(d); } }, `${l} (${n(k)})`))),
      tab === 'approved' && list.length ? h('p', { class: 'hint', style: 'margin:0' }, 'Se você não escolher 3, o checkout completa com as mais recentes aprovadas.') : null,
      ...(list.length ? [h('section', { class: 'panel' }, h('div', { class: 'rows' }, list.map(card)))] : [empty(tab === 'pending' ? 'Nenhuma avaliação esperando.' : 'Nada aqui.')])].filter(Boolean));
  }
  await load(); return box;
}
