// Revendedores: POST /users, PATCH /users/{id}, PATCH /users/credits/{id}, DELETE /users/{id}.
// A API não tem rota de listagem no material recebido; a lista mostra os criados por este painel.
import { h, icon, toast, formModal, empty, fmtDateTime } from '../ui.js';
import { get, post, patch, del } from '../api.js';

export async function renderResellers({ navigate }) {
  const { items } = await get('/resellers');
  const reload = () => navigate('#/revendedores');

  const create = () => formModal('Novo revendedor', [
    { name: 'username', label: 'Usuário', required: true, max: 60, autocomplete: 'off' },
    { name: 'password', label: 'Senha', type: 'password', required: true, autocomplete: 'new-password', hint: 'De 6 a 60 caracteres.' },
    { name: 'credits', label: 'Créditos iniciais', type: 'number', min: 0, max: 1000000, required: true, value: 0 },
    { name: 'country', label: 'País', required: true, value: 'Brasil', max: 60 },
    { name: 'is_master', label: 'Revendedor master', type: 'checkbox' },
    { name: 'whatsapp', label: 'WhatsApp (com DDI, opcional)', inputmode: 'tel', placeholder: '+5585999999999' },
    { name: 'email', label: 'E-mail (opcional)', type: 'email', max: 160 },
  ], {
    submitLabel: 'Criar revendedor',
    note: 'Depende da permissão da sua conta no fornecedor. Os créditos são descontados do seu saldo.',
    onSubmit: async (v, m) => {
      const r = await post('/resellers', { username: v.username, password: v.password, credits: v.credits, country: v.country, is_master: v.is_master ? 1 : 0, whatsapp: v.whatsapp || undefined, email: v.email || undefined });
      m.close();
      toast(r.message || 'Revendedor criado.');
      reload();
    },
  });

  const credits = (r) => formModal(`Recarregar créditos · ${r.username}`, [
    { name: 'credits', label: 'Quantidade de créditos', type: 'number', min: 1, max: 100000, required: true },
  ], {
    submitLabel: 'Recarregar',
    note: 'Os créditos saem do seu saldo no fornecedor. A mesma recarga repetida em 2 minutos não é enviada de novo.',
    onSubmit: async (v, m) => { await post(`/resellers/${r.id}/credits`, { credits: Number(v.credits) }); m.close(); toast('Créditos enviados.'); },
  });

  const edit = (r) => formModal(`Editar · ${r.username}`, [
    { name: 'username', label: 'Usuário', required: true, value: r.username, max: 60, autocomplete: 'off' },
    { name: 'password', label: 'Senha', type: 'password', required: true, autocomplete: 'new-password', hint: 'A API exige reenviar a senha ao editar.' },
    { name: 'country', label: 'País', required: true, value: 'Brasil', max: 60 },
    { name: 'whatsapp', label: 'WhatsApp (com DDI)', required: true, inputmode: 'tel', placeholder: '+5585999999999' },
    { name: 'email', label: 'E-mail (opcional)', type: 'email', max: 160 },
  ], {
    submitLabel: 'Salvar revendedor',
    note: 'A API do fornecedor exige usuário, senha, país e WhatsApp juntos para editar um revendedor.',
    onSubmit: async (v, m) => {
      await patch(`/resellers/${r.id}`, { username: v.username, password: v.password, country: v.country, whatsapp: v.whatsapp, email: v.email || undefined });
      m.close(); toast('Revendedor atualizado.');
    },
  });

  const remove = (r) => formModal(`Excluir · ${r.username}`, [
    { name: 'confirmUsername', label: `Digite "${r.username}" para confirmar`, required: true, autocomplete: 'off' },
  ], {
    danger: true, submitLabel: 'Excluir revendedor',
    note: 'A exclusão é feita na API do fornecedor e pode não ter volta.',
    onSubmit: async (v, m) => { await del(`/resellers/${r.id}`, { confirmUsername: v.confirmUsername }); m.close(); toast('Revendedor excluído.'); reload(); },
  });

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Revendedores'), h('span', { class: 'spacer' }),
      h('button', { class: 'btn btn-primary', onclick: create }, icon('userPlus', 18), 'Novo revendedor')),
    h('p', { class: 'note-box' }, 'A lista mostra os revendedores criados por este painel, porque o material da API não traz uma rota para listar todos.'),
    h('section', { class: 'panel' },
      items.length
        ? h('div', { class: 'rows' }, items.map((r) => h('div', { class: 'row' },
          h('div', { class: 'who' }, h('strong', {}, r.username), h('span', { class: 'num' }, `ID ${r.id} · criado em ${fmtDateTime(r.created_at)}`)),
          h('div', { class: 'btn-row' },
            h('button', { class: 'btn btn-sm', onclick: () => credits(r) }, icon('wallet', 16), 'Créditos'),
            h('button', { class: 'btn btn-sm', onclick: () => edit(r) }, icon('edit', 16), 'Editar'),
            h('button', { class: 'btn btn-sm btn-ghost btn-danger', onclick: () => remove(r) }, icon('trash', 16), 'Excluir')))))
        : empty('Nenhum revendedor criado por aqui ainda.')));
}
