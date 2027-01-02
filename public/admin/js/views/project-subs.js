// Minhas assinaturas: o que você paga para o projeto funcionar, quando vence e o limite de e-mails.
import { h, icon, fmtMoney, fmtInt, fmtDateTime, formModal, confirmModal, toast } from '../ui.js';
import { get, post, put, del } from '../api.js';

const CYCLE = { mensal: 'por mês', trimestral: 'a cada 3 meses', semestral: 'a cada 6 meses', anual: 'por ano', bienal: 'a cada 2 anos', unico: 'pagamento único', uso: 'conforme o uso', gratis: 'grátis' };
const LABEL = { mensal: 'Todo mês', trimestral: 'A cada 3 meses', semestral: 'A cada 6 meses', anual: 'Todo ano', bienal: 'A cada 2 anos', unico: 'Pagamento único', uso: 'Conforme o uso', gratis: 'Grátis' };
const money = (c, cur) => (cur === 'USD' ? `US$ ${(c / 100).toFixed(2).replace('.', ',')}` : fmtMoney(c));
const day = (d) => d.split('-').reverse().join('/');
const noDue = (c) => ['unico', 'uso', 'gratis'].includes(c);

export async function renderProjectSubs({ navigate }) {
  const d = await get('/project-subs'); const reload = () => navigate('#/assinaturas');
  const edit = (i) => formModal(i ? i.name : 'Nova assinatura', [
    { name: 'name', label: 'Nome do serviço', required: true, max: 80, value: i?.name },
    { name: 'site', label: 'Site para pagar ou ver a conta', max: 300, value: i?.site, placeholder: 'https://', inputmode: 'url' },
    { name: 'cycle', label: 'Quando paga', type: 'select', value: i?.cycle || 'mensal', options: Object.entries(LABEL).map(([value, label]) => ({ value, label })) },
    { name: 'amount', label: 'Valor', inputmode: 'decimal', value: i?.amountCents != null ? (i.amountCents / 100).toFixed(2).replace('.', ',') : '', placeholder: '0,00' },
    { name: 'currency', label: 'Moeda', type: 'select', value: i?.currency || 'BRL', options: [{ value: 'BRL', label: 'Real (R$)' }, { value: 'USD', label: 'Dólar (US$)' }] },
    { name: 'due', label: 'Próximo vencimento', type: 'date', value: i?.due || '' },
    { name: 'notes', label: 'Observação', type: 'textarea', max: 300, value: i?.notes },
  ], { submitLabel: 'Salvar', onSubmit: async (v, m) => { await (i ? put(`/project-subs/${i.id}`, v) : post('/project-subs', v)); m.close(); toast('Salvo.'); reload(); } });
  const act = async (fn, msg) => { try { const r = await fn(); toast(typeof msg === 'function' ? msg(r) : msg); reload(); } catch (e) { toast(e.message, 'err'); } };

  const pillOf = (i) => (i.state === 'late' ? ['expired', `Venceu há ${-i.daysLeft} ${i.daysLeft === -1 ? 'dia' : 'dias'}`] : i.state === 'soon' ? ['expiring', i.daysLeft === 0 ? 'Vence hoje' : i.daysLeft === 1 ? 'Vence amanhã' : `Vence em ${i.daysLeft} dias`]
    : i.state === 'nodate' ? ['', 'Falta a data'] : i.due ? ['active', 'Em dia'] : null);
  const card = (i) => { const p = pillOf(i); return h('div', { class: 'panel panel-pad plan-item' },
    h('div', { class: 'plan-item-top' },
      h('div', { class: 'plan-head' }, h('div', { class: 'plan-title' }, i.name),
        h('div', { class: 'plan-price' }, i.amountCents != null ? h('strong', { class: 'num' }, money(i.amountCents, i.currency)) : h('span', { class: 'muted' }, noDue(i.cycle) ? '' : 'Valor não informado'), h('span', { class: 'muted' }, `${i.amountCents != null || !noDue(i.cycle) ? ' · ' : ''}${CYCLE[i.cycle]}`))),
      p ? h('div', { class: 'plan-tags' }, h('span', { class: `pill ${p[0]}` }, p[1])) : null),
    i.due ? h('p', { style: 'margin:4px 0' }, 'Vence em ', h('strong', { class: 'num' }, day(i.due))) : null,
    i.notes ? h('p', { class: 'muted', style: 'margin:4px 0;overflow-wrap:anywhere' }, i.notes) : null,
    h('div', { class: 'btn-row', style: 'margin-top:10px' },
      i.due && i.state !== 'ok' ? h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => act(() => post(`/project-subs/${i.id}/paid`, {}), (r) => `Pronto. Próximo vencimento: ${day(r.due)}.`) }, 'Já paguei') : null,
      i.site ? h('a', { class: 'btn btn-sm', href: i.site, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir site') : null,
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => edit(i) }, icon('edit', 16), i.amountCents == null && !noDue(i.cycle) ? 'Preencher' : 'Editar'),
      h('button', { class: 'btn btn-sm btn-ghost', type: 'button', 'aria-label': `Excluir ${i.name}`, onclick: async () => { if (await confirmModal('Excluir da lista', `Tirar ${i.name} desta lista? Isso não cancela nada no serviço.`, { confirmLabel: 'Excluir', danger: true })) act(() => del(`/project-subs/${i.id}`), 'Excluído.'); } }, icon('trash', 16)))); };

  const u = d.usage;
  const bar = (label, q) => { const pct = Math.min(100, Math.round((q.used / q.limit) * 100)); const fill = h('i'); fill.style.cssText = `display:block;height:100%;width:${pct}%;border-radius:99px;background:${pct >= 100 ? '#f87171' : pct >= 80 ? '#fbbf24' : '#22c55e'}`;
    return h('div', { style: 'margin-top:12px' }, h('div', { style: 'display:flex;justify-content:space-between;gap:12px;margin-bottom:6px' }, h('span', {}, label), h('strong', { class: 'num' }, `${fmtInt(q.used)} de ${fmtInt(q.limit)}`)),
      h('div', { role: 'progressbar', 'aria-label': label, 'aria-valuenow': String(pct), 'aria-valuemin': '0', 'aria-valuemax': '100', style: 'height:8px;border-radius:99px;background:rgba(255,255,255,.1);overflow:hidden' }, fill),
      q.resetsAt ? h('span', { class: 'hint' }, `Renova em ${fmtDateTime(q.resetsAt)}`) : null); };
  const mail = h('section', { class: 'panel panel-pad' }, h('h2', { style: 'margin:0;font-size:1.05rem' }, 'Limite de e-mails (Resend)'),
    u.known ? [u.daily?.limit ? bar('Hoje', u.daily) : null, u.monthly?.limit ? bar('Este mês', u.monthly) : null]
      : h('p', { class: 'muted', style: 'margin:8px 0 0' }, `A Resend não deixou consultar o limite com a chave atual. Enviados por aqui: ${fmtInt(u.sentToday)} hoje e ${fmtInt(u.sentMonth)} neste mês. Para ver o limite, use uma chave com acesso completo em E-mails enviados.`),
    h('p', { class: 'hint', style: 'margin:12px 0 0' }, 'A Visão geral avisa quando passar de 80% e quando os e-mails pararem.'));

  return h('div', {}, h('div', { class: 'page-head' }, h('h1', {}, 'Minhas assinaturas'), h('div', { class: 'spacer' }), h('button', { class: 'btn btn-primary', type: 'button', onclick: () => edit() }, icon('plus', 18), 'Adicionar')),
    h('p', { class: 'muted' }, 'O que você paga para o projeto funcionar. Só você vê, aqui no painel.'),
    h('div', { class: 'form-grid' },
      d.notices.length ? h('div', { class: 'form-grid' }, d.notices.map((n) => h('div', { class: n.level === 'bad' ? 'error-box' : 'note-box', role: 'alert' }, n.text))) : null,
      h('section', { class: 'panel panel-pad' }, h('span', { class: 'muted' }, 'Custo por mês, somando tudo'), h('div', { style: 'font-size:1.5rem;font-weight:700', class: 'num' }, [fmtMoney(d.monthlyBrl), d.monthlyUsd ? money(d.monthlyUsd, 'USD') : null].filter(Boolean).join(' + ')),
        d.missing ? h('span', { class: 'hint' }, `${d.missing === 1 ? 'Falta' : 'Faltam'} valor ou data em ${d.missing}. Toque em Editar para completar.`) : null),
      mail, h('div', { class: 'plan-cards' }, d.items.map(card))));
}
