// Pedidos do checkout: diagnóstico. Mostra os últimos pedidos com status e motivo,
// e permite reprocessar um pedido pago que ficou preso — sem precisar comprar de novo.
import { h, icon, fmtMoney, fmtDateTime, toast, spinner, errorBox, empty, waHref } from '../ui.js';
import { get, post } from '../api.js';

const LABEL = {
  fulfilled: { t: 'Liberado', c: 'ok' },
  test_fulfilled: { t: 'Teste liberado', c: 'ok' },
  manual: { t: 'Liberar na mão', c: 'warn' },
  processing: { t: 'Processando…', c: 'info' },
  pending: { t: 'Aguardando pagamento', c: 'muted' },
  error: { t: 'Erro ao criar conta', c: 'danger' },
  mismatch: { t: 'Valor divergente', c: 'danger' },
};

export async function renderCheckoutOrders({ navigate }) {
  const wrap = h('div', { class: 'view' });

  async function load() {
    wrap.replaceChildren(spinner());
    let d;
    try { d = await get('/checkout-orders'); } catch (e) { wrap.replaceChildren(errorBox(e.message)); return; }

    const head = h('div', { class: 'page-head' },
      h('h1', {}, 'Pedidos do checkout'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn', type: 'button', onclick: () => load() }, icon('refresh', 18), 'Atualizar'));

    const intro = h('p', { class: 'muted' },
      'Cada pagamento feito no checkout aparece aqui com o status e o motivo. Se um pedido pago ficou preso, use "Reprocessar" para liberar — sem precisar comprar de novo.');

    if (!d.items.length) {
      wrap.replaceChildren(h('div', { class: 'form-grid' }, head, intro, empty('Nenhum pedido ainda.')));
      return;
    }

    const list = h('div', { class: 'plan-cards' }, d.items.map(cardOf));
    wrap.replaceChildren(h('div', { class: 'form-grid' }, head, intro, list));

    function cardOf(o) {
      const lab = LABEL[o.status] || { t: o.status, c: 'muted' };
      const canReprocess = !['fulfilled', 'test_fulfilled', 'manual'].includes(o.status) && o.hasPayment;
      const btn = canReprocess
        ? h('button', { class: 'btn btn-sm btn-primary', onclick: (ev) => reprocess(o.ref, ev.currentTarget) }, icon('refresh', 16), 'Reprocessar')
        : null;
      return h('div', { class: 'panel panel-pad plan-item' },
        h('div', { class: 'plan-item-top' },
          h('div', { class: 'plan-head' },
            h('div', { class: 'plan-title' }, o.planName || '(plano)',
              o.type === 'renew' ? h('span', { class: 'pill' }, 'Renovação') : null,
              o.mode === 'test' ? h('span', { class: 'pill' }, 'Modo teste') : null),
            h('div', { class: 'plan-price' }, h('strong', {}, fmtMoney(o.amountCents)),
              h('span', { class: 'muted' }, ` · ${o.payer || 'sem nome'} · ${fmtDateTime(o.createdAt)}`))),
          h('div', { class: 'plan-tags' }, h('span', { class: `pill ${lab.c}` }, lab.t))),
        o.note ? h('p', { class: 'muted', style: 'margin:4px 0' }, o.note) : null,
        h('p', { class: 'muted', style: 'font-size:.8rem' }, `Ref: ${o.ref}${o.mpStatus ? ` · MP: ${o.mpStatus}` : ''}`),
        h('p', { class: 'num', style: 'margin:4px 0;overflow-wrap:anywhere' },
          [o.username ? `Conta: ${o.username}` : null, o.phone || 'Sem WhatsApp', o.email].filter(Boolean).join(' · ')),
        h('div', { class: 'btn-row' },
          o.customerId ? h('a', { class: 'btn btn-sm btn-primary', href: `#/clientes/${o.customerId}` }, icon('eye', 16), o.isTrial ? 'Abrir ficha do teste' : 'Abrir ficha do cliente') : null,
          waHref(o.phone) ? h('a', { class: 'btn btn-sm', href: waHref(o.phone), target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp', 16), 'WhatsApp') : null,
          btn),
        !o.customerId && o.username ? h('p', { class: 'hint' }, 'Esta conta não está mais na lista do fornecedor, por isso não há ficha para abrir.') : null);
    }

    async function reprocess(ref, button) {
      button.disabled = true; button.textContent = 'Reprocessando…';
      try {
        const r = await post(`/checkout-orders/${encodeURIComponent(ref)}/reprocess`, {});
        toast(r.message || (r.ok ? 'Liberado!' : 'Não foi possível liberar.'), r.ok ? 'ok' : 'err');
        if (r.note) toast(r.note, r.ok ? 'ok' : 'err');
        load();
      } catch (e) { toast(e.message, 'err'); button.disabled = false; button.textContent = 'Reprocessar'; }
    }
  }

  await load();
  return wrap;
}
