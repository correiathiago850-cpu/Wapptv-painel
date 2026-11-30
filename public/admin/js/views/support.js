// Chamados de suporte abertos pelos clientes (banco próprio).
import { h, icon, fmtDateTime, empty, toast } from '../ui.js';
import { get, post } from '../api.js';

const STATUS = { open: ['Aguardando resposta', 'expiring'], answered: ['Respondido', 'active'], closed: ['Encerrado', ''] };

export async function renderSupport({ query, navigate }) {
  const status = ['open', 'answered', 'closed'].includes(query.status) ? query.status : '';
  const data = await get(`/tickets${status ? `?status=${status}` : ''}`);
  const tabs = [['', 'Todos'], ['open', 'Aguardando'], ['answered', 'Respondidos'], ['closed', 'Encerrados']];
  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Suporte')),
    h('nav', { class: 'tabs', 'aria-label': 'Filtrar chamados' }, tabs.map(([k, l]) =>
      h('a', { href: `#/suporte${k ? '?status=' + k : ''}`, class: k === status ? 'on' : '' }, l))),
    h('section', { class: 'panel' },
      data.items.length
        ? h('div', { class: 'rows' }, data.items.map((t) => h('a', { class: 'row', href: `#/suporte/${t.id}` },
          h('div', { class: 'who' }, h('strong', {}, t.subject), h('span', {}, `${t.username} · #${t.id} · ${fmtDateTime(t.updated_at)}`)),
          h('span', { class: `pill ${STATUS[t.status][1]}` }, STATUS[t.status][0]))))
        : empty('Nenhum chamado aqui. Os clientes abrem chamados pela área do cliente.')));
}

export async function renderTicket({ params, navigate }) {
  const id = Number(params[0]);
  const data = await get(`/tickets/${id}`);
  const t = data.ticket;
  const text = h('textarea', { class: 'input', id: 'reply', maxlength: 4000, required: true, placeholder: 'Escreva a resposta ao cliente' });
  const send = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Enviar resposta');
  const form = h('form', { class: 'form-section' },
    h('div', { class: 'field' }, h('label', { for: 'reply' }, 'Responder'), text),
    h('div', { class: 'form-actions' },
      t.status !== 'closed'
        ? h('button', { class: 'btn', type: 'button', onclick: async () => { await post(`/tickets/${id}/status`, { status: 'closed' }); toast('Chamado encerrado.'); navigate(`#/suporte/${id}`); } }, 'Encerrar chamado')
        : h('button', { class: 'btn', type: 'button', onclick: async () => { await post(`/tickets/${id}/status`, { status: 'open' }); navigate(`#/suporte/${id}`); } }, 'Reabrir'),
      send));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!text.value.trim()) return;
    send.disabled = true;
    try {
      await post(`/tickets/${id}/reply`, { body: text.value.trim() });
      toast('Resposta enviada.');
      navigate(`#/suporte/${id}`);
    } catch (ex) { toast(ex.message, 'err'); send.disabled = false; }
  });

  return h('div', {},
    h('div', { class: 'page-head' }, h('a', { class: 'btn btn-ghost btn-sm', href: '#/suporte' }, icon('back', 18), 'Suporte')),
    h('section', { class: 'panel' },
      h('div', { class: 'panel-head' },
        h('div', { class: 'who' }, h('h2', {}, t.subject),
          h('a', { class: 'muted', href: `#/clientes/${t.line_id}` }, `${data.profile?.name ? data.profile.name + ' · ' : ''}${t.username}`)),
        h('span', { class: 'spacer' }), h('span', { class: `pill ${STATUS[t.status][1]}` }, STATUS[t.status][0])),
      h('div', { class: 'thread' }, data.messages.map((m) =>
        h('div', { class: `msg ${m.author_type === 'admin' ? 'mine' : ''}` }, m.body,
          h('small', {}, `${m.author_type === 'admin' ? 'Você' : m.author_name || t.username} · ${fmtDateTime(m.created_at)}`)))),
      form));
}
