// Pedidos do checkout: diagnóstico. Mostra os últimos pedidos com status e motivo,
// e permite reprocessar um pedido pago que ficou preso — sem precisar comprar de novo.
import { helpButton } from './help.js';
import { orderWaButton, openWaMessages } from './order-wa.js';
import { h, icon, fmtMoney, fmtDateTime, toast, spinner, errorBox, empty, waHref, confirmModal } from '../ui.js';
import { get, post } from '../api.js';

const LABEL = {
  fulfilled: { t: 'Liberado', c: 'active' },
  test_fulfilled: { t: 'Teste liberado', c: 'active' },
  manual: { t: 'Liberar na mão', c: 'expiring' },
  resolved: { t: 'Resolvido à mão', c: 'active' },
  processing: { t: 'Processando…', c: 'info' },
  pending: { t: 'Aguardando pagamento', c: 'muted' },
  error: { t: 'Erro ao criar conta', c: 'expired' },
  mismatch: { t: 'Valor divergente', c: 'expired' },
};

// O filtro fica guardado enquanto o painel está aberto: abriu uma ficha e voltou, continua no mesmo lugar.
let from = ''; let kind = ''; let limit = 40;
const FROM = [['', 'Todos', 'todos'], ['site', 'Site', 'site'], ['tv', 'TV', 'tv'], ['app', 'Celular', 'app']];
const KIND = [['', 'Todos os tipos'], ['pagos', 'Pagos'], ['testes', 'Testes grátis'], ['espera', 'Aguardando pagamento']];
const DAY = (d) => new Date(d).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' });
const dayName = (d) => { const x = DAY(d); return x === DAY(Date.now()) ? 'Hoje' : x === DAY(Date.now() - 864e5) ? 'Ontem' : x; };

export async function renderCheckoutOrders({ navigate }) {
  const wrap = h('div', { class: 'view' });

  async function load() {
    if (!wrap.childElementCount) wrap.replaceChildren(spinner());
    wrap.style.opacity = '.6'; const mine = ++load.n;
    let d;
    try { d = await get(`/checkout-orders?origem=${from}&tipo=${kind}&limite=${limit}`); } catch (e) { if (mine === load.n) { wrap.style.opacity = ''; wrap.replaceChildren(errorBox(e.message)); } return; }

    const head = h('div', { class: 'page-head' },
      h('h1', {}, 'Pedidos do checkout'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn', type: 'button', onclick: () => openWaMessages(load) }, icon('whatsapp', 18), 'Editar mensagens'),
      h('button', { class: 'btn', type: 'button', onclick: () => load() }, icon('refresh', 18), 'Atualizar'));

    const intro = h('p', { class: 'muted' },
      'Escolha de onde veio o pedido. Os que precisam de você ficam sempre no topo.');

    // Renovações automáticas pagas que não entraram.
    const JOB = { card: 'Renovação no cartão', pixauto: 'Renovação no Pix Automático', bonus: 'Dias de bônus', unpaid: 'Acesso sem pagamento', dup: 'Assinatura em dobro' };
    const jobCard = (j) => h('div', { class: 'panel panel-pad plan-item' },
      h('div', { class: 'plan-item-top' },
        h('div', { class: 'plan-head' }, h('div', { class: 'plan-title' }, JOB[j.source] || 'Renovação'),
          h('div', { class: 'plan-price' }, h('span', { class: 'muted' }, [j.name, j.amountCents ? fmtMoney(j.amountCents) : null, j.days ? `${j.days} dias` : null, fmtDateTime(j.createdAt)].filter(Boolean).join(' · ')))),
        h('div', { class: 'plan-tags' }, h('span', { class: 'pill expired' }, 'Precisa de atenção'))),
      j.note ? h('p', { class: 'muted', style: 'margin:4px 0' }, j.note) : null,
      j.nextAt ? h('p', { class: 'hint' }, `Próxima tentativa automática: ${fmtDateTime(j.nextAt)}`) : null,
      h('div', { class: 'btn-row' },
        j.customerId ? h('a', { class: 'btn btn-sm btn-primary', href: `#/clientes/${j.customerId}` }, icon('eye', 16), 'Abrir ficha') : null,
        j.days ? h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => { if (await confirmModal('Renovar agora', `Adicionar ${j.days} dias a ${j.name}? Confira antes na ficha se isso já não foi feito.`, { confirmLabel: 'Renovar' })) act(`/extend-jobs/${encodeURIComponent(j.key)}/retry`); } }, icon('refresh', 16), 'Renovar agora') : null,
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => act(`/extend-jobs/${encodeURIComponent(j.key)}/resolved`) }, 'Já resolvi')));
    // Quem já fez o teste grátis e tentou outro (bloqueado): os 3 mais recentes e o atalho para todos.
    const rep = await get('/trial-repeats').catch(() => null);
    const repeats = rep?.items.length ? h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', {}, `Tentaram repetir o teste (${rep.people})`)),
      h('div', { class: 'rows' }, rep.items.slice(0, 3).map((g) => {
        const a = g.attempts[0]; const f = g.sure ? g.first : null; const wa = waHref(g.waPhone);
        return h('div', { class: 'row', style: 'flex-wrap:wrap;gap:8px' },
          h('div', { class: 'who', style: 'flex:1;min-width:170px' }, h('strong', {}, f?.name || a.name || f?.email || a.email || 'Sem nome'),
            h('span', { style: 'white-space:normal;overflow-wrap:anywhere' }, [a.phone, a.email].filter(Boolean).join(' · ') || 'Sem contato anotado'),
            h('span', { style: 'white-space:normal' }, `Tentou ${g.total} ${g.total === 1 ? 'vez' : 'vezes'} · última em ${fmtDateTime(a.at)}`)),
          wa ? h('a', { class: 'btn btn-sm', href: `${wa}?text=${encodeURIComponent(g.waText)}`, target: '_blank', rel: 'noopener noreferrer', onclick: () => { post('/trial-repeats/called', { key: g.key }).catch(() => {}); } }, icon('whatsapp', 16), 'WhatsApp') : null);
      })),
      h('div', { style: 'padding:12px 14px' }, h('a', { class: 'btn btn-block', href: '#/testes-repetidos' }, 'Ver todas as tentativas'))) : null;
    const act = async (path) => { try { const r = await post(path, {}); toast(r.message || 'Pronto.', r.ok === false ? 'err' : 'ok'); } catch (e) { toast(e.message, 'err'); } load(); };
    const jobs = d.jobs.length ? h('div', { class: 'plan-cards' }, d.jobs.map(jobCard)) : null;

    // Quem assinou, renovou ou testou abrindo o site pelo app do celular.
    const s = d.appSales; let open = false;
    const appRow = (o) => h('div', { class: 'row', style: 'flex-wrap:wrap;gap:8px' },
      h('div', { class: 'who', style: 'flex:1;min-width:170px' }, h('strong', {}, o.name || o.username || 'Sem nome'),
        h('span', { style: 'white-space:normal;overflow-wrap:anywhere' }, [o.amountCents ? (o.type === 'renew' ? 'Renovou' : 'Assinou') : 'Fez o teste grátis', o.amountCents ? o.planName : null, o.amountCents ? fmtMoney(o.amountCents) : null].filter(Boolean).join(' · ')),
        h('span', { style: 'white-space:normal' }, [fmtDateTime(o.at), o.username ? `Conta: ${o.username}` : null].filter(Boolean).join(' · '))),
      o.customerId ? h('a', { class: 'btn btn-sm', href: `#/clientes/${o.customerId}` }, icon('eye', 16), 'Ficha') : null,
      waHref(o.phone) ? h('a', { class: 'btn btn-sm', href: waHref(o.phone), target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp', 16), 'WhatsApp') : null);
    const appRows = h('div', { class: 'rows' });
    const drawApp = () => appRows.replaceChildren(...s.items.slice(0, open ? 100 : 3).map(appRow));
    drawApp();
    const appBox = h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', {}, 'Vieram do app do celular')),
      s.items.length ? h('p', { class: 'muted', style: 'padding:12px 14px 0;margin:0' }, `Últimos 30 dias: ${s.news} ${s.news === 1 ? 'assinatura' : 'assinaturas'} e ${s.renews} ${s.renews === 1 ? 'renovação' : 'renovações'} · ${fmtMoney(s.cents)}`)
        : h('p', { class: 'muted', style: 'padding:12px 14px;margin:0' }, 'Ninguém ainda. Quem tocar em Assinar ou Renovar no app e pagar em até 7 dias aparece aqui.'),
      appRows,
      s.items.length > 3 ? h('div', { style: 'padding:12px 14px' }, h('button', { class: 'btn btn-block', type: 'button', onclick: (e) => { open = !open; drawApp(); e.currentTarget.textContent = open ? 'Mostrar menos' : `Ver todos (${s.items.length})`; } }, `Ver todos (${s.items.length})`)) : null);

    if (mine !== load.n) return; // trocou de filtro enquanto carregava
    const set = (f, k) => { from = f; kind = k; limit = 40; load(); };
    const tabs = h('div', { class: 'seg seg-4', role: 'group', 'aria-label': 'De onde veio' }, FROM.map(([v, l, c]) => h('button', { type: 'button', class: v === from ? 'on' : '', 'aria-pressed': String(v === from), onclick: () => set(v, kind) }, l, h('small', { class: 'num' }, String(d.counts[c])))));
    const type = h('select', { class: 'input', id: 'ord-kind', 'aria-label': 'Tipo de pedido', onchange: (e) => set(from, e.target.value) }, KIND.map(([v, l]) => h('option', { value: v, selected: v === kind }, l)));
    const bad = d.items.filter((o) => o.attention); const good = d.items.filter((o) => !o.attention);
    const alerts = jobs || bad.length ? h('section', { class: 'form-grid' }, h('h2', { class: 'ord-day' }, `Precisa de atenção (${d.jobs.length + bad.length})`), jobs, bad.length ? h('div', { class: 'plan-cards' }, bad.map(cardOf)) : null) : null;
    // Separados por dia, do mais novo para o mais antigo.
    const days = new Map(); for (const o of good) { const k = dayName(o.createdAt); days.set(k, [...(days.get(k) || []), o]); }
    const list = good.length ? [...days].map(([k, l]) => h('section', { class: 'form-grid' }, h('h2', { class: 'ord-day' }, k), h('div', { class: 'plan-cards' }, l.map(cardOf)))) : [empty(from || kind ? 'Nenhum pedido com este filtro.' : 'Nenhum pedido ainda.')];
    const next = d.more ? h('button', { class: 'btn btn-block', type: 'button', onclick: () => { limit += 40; load(); } }, 'Mostrar mais') : null;
    wrap.style.opacity = '';
    wrap.replaceChildren(h('div', { class: 'form-grid' }, ...[head, intro, alerts, tabs, type, from === 'app' ? appBox : null, ...list, next, !from || kind === 'testes' ? repeats : null].filter(Boolean)));

    function cardOf(o) {
      const lab = LABEL[o.status] || { t: o.status, c: 'muted' };
      const bad = ['error', 'manual', 'mismatch'].includes(o.status);
      const canReprocess = o.status === 'pending' || o.status === 'processing' ? o.hasPayment : ['error', 'manual'].includes(o.status);
      const btn = canReprocess
        ? h('button', { class: 'btn btn-sm btn-primary', onclick: (ev) => reprocess(o, ev.currentTarget) }, icon('refresh', 16), 'Reprocessar')
        : null;
      const waSent = h('p', { class: 'hint' }, o.waSentAt ? `Mensagem aberta no WhatsApp em ${fmtDateTime(o.waSentAt)}` : ''); waSent.hidden = !o.waSentAt;
      return h('div', { class: 'panel panel-pad plan-item' },
        h('div', { class: 'plan-item-top' },
          h('div', { class: 'plan-head' },
            h('div', { class: 'plan-title' }, o.planName || '(plano)',
              o.type === 'renew' ? h('span', { class: 'pill' }, 'Renovação') : null,
              h('span', { class: 'pill info' }, o.tv ? `TV: ${o.tv}` : o.fromApp ? 'Celular (app)' : 'Site'),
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
          orderWaButton({ phones: [o.phone], text: o.waText, ref: o.ref, sentAt: o.waSentAt, onSent: () => { waSent.textContent = 'Mensagem aberta no WhatsApp agora.'; waSent.hidden = false; } }),
          waHref(o.phone) ? h('a', { class: 'btn btn-sm', href: waHref(o.phone), target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp', 16), 'WhatsApp') : null,
          o.type === 'new' && (o.status === 'fulfilled' || (o.status === 'test_fulfilled' && !o.amountCents)) ? helpButton({ name: o.payer, phones: [o.phone], trial: !(o.amountCents > 0) }) : null,
          btn,
          bad ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => act(`/checkout-orders/${encodeURIComponent(o.ref)}/resolved`) }, 'Já resolvi') : null),
        waSent,
        o.retryAt ? h('p', { class: 'hint' }, `Próxima tentativa automática: ${fmtDateTime(o.retryAt)}`) : null,
        o.fromEmail ? h('p', { class: 'hint' }, `${o.fromEmail.how === 'depois' ? 'Pagou depois de receber o e-mail' : 'Veio do e-mail'}: ${o.fromEmail.label}`) : null,
        !o.customerId && o.username ? h('p', { class: 'hint' }, 'Esta conta não está mais na lista do fornecedor, por isso não há ficha para abrir.') : null);
    }

    async function reprocess(o, button) {
      const ref = o.ref;
      if (['error', 'manual'].includes(o.status) && !(await confirmModal('Reprocessar pedido', 'O sistema confere o pagamento no banco e libera o acesso. Se você já criou ou renovou esta conta à mão, não continue: toque em "Já resolvi".', { confirmLabel: 'Reprocessar' }))) return;
      button.disabled = true; button.textContent = 'Reprocessando…';
      try {
        const r = await post(`/checkout-orders/${encodeURIComponent(ref)}/reprocess`, {});
        toast(r.message || (r.ok ? 'Liberado!' : 'Não foi possível liberar.'), r.ok ? 'ok' : 'err');
        if (r.note) toast(r.note, r.ok ? 'ok' : 'err');
        load();
      } catch (e) { toast(e.message, 'err'); button.disabled = false; button.textContent = 'Reprocessar'; }
    }
  }

  load.n = 0;
  await load();
  return wrap;
}
