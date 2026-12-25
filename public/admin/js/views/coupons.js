// Cupons de desconto: criar/editar códigos usados no checkout.
import { h, icon, spinner, errorBox, empty, toast, fmtDate, formModal, confirmModal } from '../ui.js';
import { get, post, put, del } from '../api.js';

const toReais = (c) => (c / 100).toFixed(2).replace('.', ',');
const parseReais = (s) => Math.round((parseFloat(String(s).replace(/\./g, '').replace(',', '.')) || 0) * 100);
const discountText = (c) => (c.type === 'percent' ? `${c.value}% OFF` : `R$ ${toReais(c.value)} OFF`);

export async function renderCoupons() {
  const wrap = h('div', { class: 'view' });

  async function load() {
    wrap.replaceChildren(spinner());
    let data; let plans = [];
    try { [data, plans] = await Promise.all([get('/coupons'), get('/plans').then((r) => (r.items || []).filter((p) => !p.isTest))]); } catch (e) { wrap.replaceChildren(errorBox(e.message)); return; }
    const items = data.items;
    const scopes = [{ value: '', label: 'Todos os planos' }, { value: 'days:30', label: 'Só plano mensal (1 mês)' },
      ...plans.map((p) => ({ value: `plan:${p.id}`, label: `Só o plano ${p.name}` }))];

    const head = h('div', { class: 'page-head' },
      h('div', {}, h('h1', {}, 'Cupons de desconto'),
        h('p', { class: 'muted' }, 'Crie códigos de desconto para o cliente usar no checkout.')),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn btn-primary', onclick: () => openForm() }, icon('plus', 18), 'Novo cupom'));

    const list = items.length
      ? h('div', { class: 'plan-cards' }, items.map(card))
      : empty('Nenhum cupom ainda. Clique em "Novo cupom".');

    wrap.replaceChildren(h('div', { class: 'form-grid' }, head, list));

    function rules(c) {
      return [scopes.find((s) => s.value === c.scope)?.label || 'Plano que não existe mais',
        c.firstOnly ? 'só na primeira compra' : '', c.validDays ? `vale ${c.validDays} dias para cada cliente que recebe por e-mail` : ''].filter(Boolean).join(' · ');
    }
    function card(c) {
      const uses = c.maxUses > 0 ? `${c.usedCount}/${c.maxUses} usos` : `${c.usedCount} usos (ilimitado)`;
      return h('div', { class: 'panel panel-pad plan-item' },
        h('div', { class: 'plan-item-top' },
          h('div', { class: 'plan-head' },
            h('div', { class: 'plan-title' }, h('code', { class: 'coupon-code' }, c.code)),
            h('div', { class: 'plan-price' }, h('strong', {}, discountText(c)))),
          h('div', { class: 'plan-tags' }, h('span', { class: `pill ${c.active ? 'active' : ''}` }, c.active ? 'Ativo' : 'Inativo'))),
        h('div', { class: 'muted', style: 'font-size:.9rem' },
          uses + (c.expiresAt ? ` · válido até ${fmtDate(c.expiresAt)}` : ' · sem data de validade')),
        h('div', { class: 'muted', style: 'font-size:.9rem' }, rules(c)),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn btn-sm', onclick: () => openForm(c) }, icon('edit', 16), 'Editar'),
          h('button', { class: 'btn btn-sm btn-danger', onclick: () => remove(c) }, icon('trash', 16), 'Excluir')));
    }

    function openForm(c) {
      formModal(c ? 'Editar cupom' : 'Novo cupom', [
        { name: 'code', label: 'Código', value: c?.code, required: true, placeholder: 'Ex.: PROMO10' },
        { name: 'type', label: 'Tipo de desconto', type: 'select', value: c?.type || 'percent',
          options: [{ value: 'percent', label: 'Porcentagem (%)' }, { value: 'amount', label: 'Valor fixo (R$)' }] },
        { name: 'value', label: 'Desconto', type: 'text', inputmode: 'decimal',
          value: c ? (c.type === 'percent' ? String(c.value) : toReais(c.value)) : '',
          hint: 'Porcentagem: digite 10 (= 10%). Valor fixo: digite 5,00 (= R$ 5).' },
        { name: 'scope', label: 'Vale para', type: 'select', value: c?.scope || '', options: scopes },
        { name: 'firstOnly', type: 'checkbox', label: 'Só na primeira compra (no cartão, desconta só o primeiro pagamento)', value: c ? c.firstOnly : false },
        { name: 'validDays', label: 'Dias de validade para cada cliente (0 = não usar)', type: 'number', min: 0, value: c?.validDays ?? 0, hint: 'Conta a partir do e-mail com o cupom. Só quem recebeu consegue usar.' },
        { name: 'maxUses', label: 'Limite de usos (0 = ilimitado)', type: 'number', min: 0, value: c?.maxUses ?? 0 },
        { name: 'expires', label: 'Validade (opcional)', type: 'date', value: c?.expiresAt || '' },
        { name: 'active', type: 'checkbox', label: 'Ativo', value: c ? c.active : true },
      ], {
        submitLabel: c ? 'Salvar' : 'Criar cupom',
        onSubmit: async (v, m) => {
          const type = v.type === 'amount' ? 'amount' : 'percent';
          const value = type === 'percent' ? (parseInt(v.value, 10) || 0) : parseReais(v.value);
          const body = { code: v.code, type, value, maxUses: Number(v.maxUses) || 0, expiresAt: v.expires || null, active: v.active, scope: v.scope || '', firstOnly: Boolean(v.firstOnly), validDays: Number(v.validDays) || 0 };
          if (c) await put(`/coupons/${c.id}`, body); else await post('/coupons', body);
          m.close(); toast(c ? 'Cupom atualizado.' : 'Cupom criado.'); load();
        },
      });
    }

    async function remove(c) {
      if (!(await confirmModal('Excluir cupom', `Excluir o cupom "${c.code}"?`, { confirmLabel: 'Excluir', danger: true }))) return;
      try { await del(`/coupons/${c.id}`); toast('Cupom excluído.'); load(); } catch (e) { toast(e.message, 'err'); }
    }
  }

  await load();
  return wrap;
}
