// Planos de venda: o que aparece no checkout e no portal (preço, duração, benefícios).
import { h, icon, spinner, errorBox, empty, toast, fmtMoney, formModal, confirmModal } from '../ui.js';
import { get, post, put, del } from '../api.js';

const DEFAULT_FEATURES = [
  'Pacote completo',
  'Conteúdo adulto',
  'Canais ao vivo',
  'Alta qualidade de imagem',
  'Assista em qualquer aparelho',
];

const parsePrice = (s) => Math.round((parseFloat(String(s).replace(/\./g, '').replace(',', '.')) || 0) * 100);
const toReais = (cents) => (cents / 100).toFixed(2).replace('.', ',');

export async function renderSalePlans() {
  const wrap = h('div', { class: 'view' });

  async function load() {
    wrap.replaceChildren(spinner());
    let data;
    try { data = await get('/plans'); } catch (e) { wrap.replaceChildren(errorBox(e.message)); return; }
    const { items, packages, supplierPlans } = data;

    const head = h('div', { class: 'page-head' },
      h('div', {}, h('h1', {}, 'Planos de venda'),
        h('p', { class: 'muted' }, 'Planos que aparecem no checkout e no portal do cliente. Preço, duração, telas e benefícios.')),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn btn-primary', onclick: () => openForm() }, icon('plus', 18), 'Adicionar plano'));

    const list = items.length
      ? h('div', { class: 'plan-cards' }, items.map(card))
      : empty('Nenhum plano cadastrado ainda. Clique em "Adicionar plano" para começar.');

    wrap.replaceChildren(h('div', { class: 'form-grid' }, head, list));

    function card(p) {
      return h('div', { class: 'panel panel-pad plan-item' },
        h('div', { class: 'plan-item-top' },
          h('div', { class: 'plan-head' },
            h('div', { class: 'plan-title' }, p.name, p.badge ? h('span', { class: 'pill' }, p.badge) : null),
            h('div', { class: 'plan-price' }, h('strong', {}, `R$ ${toReais(p.priceCents)}`),
              h('span', { class: 'muted' }, ` · ${p.days} dia(s) · ${p.screens} tela(s)`))),
          h('div', { class: 'plan-tags' },
            p.isTest ? h('span', { class: 'pill' }, 'Teste') : null,
            h('span', { class: `pill ${p.active ? 'active' : ''}` }, p.active ? 'Ativo' : 'Inativo'))),
        p.features.length ? h('ul', { class: 'plan-feats' }, p.features.map((f) => h('li', {}, icon('check', 15), f))) : null,
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn btn-sm', onclick: () => openForm(p) }, icon('edit', 16), 'Editar'),
          h('button', { class: 'btn btn-sm btn-danger', onclick: () => remove(p) }, icon('trash', 16), 'Excluir')));
    }

    function openForm(p) {
      const pkgOptions = packages && packages.length
        ? [{ group: 'Pacotes', items: packages.map((x) => ({ value: x.key, label: x.name })) }]
        : [];
      formModal(p ? 'Editar plano' : 'Novo plano', [
        { name: 'name', label: 'Nome do plano', value: p?.name, required: true, placeholder: 'Ex.: Mensal' },
        { name: 'price', label: 'Preço (R$)', type: 'text', inputmode: 'decimal', value: p ? toReais(p.priceCents) : '', placeholder: '29,90' },
        { name: 'oldPrice', label: 'Preço antigo (riscado, opcional)', type: 'text', inputmode: 'decimal', value: (p && p.oldPriceCents) ? toReais(p.oldPriceCents) : '', placeholder: '40,00', hint: 'Aparece riscado ("DE R$ 40 POR...") no site e no checkout, pra dar sensação de promoção. Deixe vazio pra não mostrar.' },
        { name: 'days', label: 'Duração (dias)', type: 'number', min: 1, value: p?.days ?? 30, hint: 'Plano pago: 30 = 1 mês, 90 = 3 meses (o sistema converte para o fornecedor). Em plano de teste, a duração segue o limite de teste do seu fornecedor.' },
        { name: 'screens', label: 'Telas incluídas', type: 'number', min: 1, value: p?.screens ?? 2 },
        { name: 'badge', label: 'Selo (opcional)', value: p?.badge ?? '', placeholder: 'Ex.: Mais popular' },
        { name: 'image', type: 'image', label: 'Imagem do plano (aparece no checkout)', value: p?.image ?? '', hint: 'Opcional. Uma foto chamativa no topo do card (16:9). Sem imagem, mostramos um banner verde com ícone de TV.' },
        { name: 'features', label: 'Benefícios (um por linha)', type: 'textarea', value: (p ? p.features : DEFAULT_FEATURES).join('\n') },
        ...(pkgOptions.length ? [{ name: 'packageKey', label: 'Pacote de canais (para liberar sozinho ao pagar)', type: 'select', placeholder: '— Escolha o pacote —', options: pkgOptions, value: p?.packageKey ?? '', hint: 'Obrigatório para o checkout criar a conta sozinho — vale para plano pago E plano de teste.' }] : []),
        ...((supplierPlans && supplierPlans.length) ? [{ name: 'supplierPlanId', label: 'Plano do fornecedor (só para plano PAGO)', type: 'select', placeholder: '— Escolha o plano —', options: supplierPlans.map((x) => ({ value: String(x.id), label: `${x.id} — ${x.name}` })), value: p?.supplierPlanId != null ? String(p.supplierPlanId) : '', hint: 'Plano de teste NÃO precisa disto — ele usa só o pacote de canais acima.' }] : []),
        { name: 'isTest', type: 'checkbox', label: 'É plano de teste', value: p?.isTest, hint: 'Cria uma conta de TESTE no fornecedor (não gasta crédito pago). O teste libera 4 horas (limite do fornecedor), independente dos dias do plano.' },
        { name: 'active', type: 'checkbox', label: 'Ativo (aparece no checkout)', value: p ? p.active : true },
        { name: 'welcomeSubject', label: 'Assunto do e-mail de compra (opcional)', value: p?.welcomeSubject ?? '', placeholder: 'Vazio = usa o padrão' },
        { name: 'welcomeMsg', label: 'Mensagem de compra DESTE plano (opcional)', type: 'textarea', value: p?.welcomeMsg ?? '', hint: 'Deixe vazio para usar o texto padrão (aba "Mensagens de compra"). Variáveis: {nome} {usuario} {senha} {plano} {acesso} {botao_portal} {botao_app}.' },
      ], {
        submitLabel: p ? 'Salvar' : 'Criar plano',
        onSubmit: async (v, m) => {
          const body = {
            name: v.name,
            priceCents: parsePrice(v.price),
            oldPriceCents: v.oldPrice ? parsePrice(v.oldPrice) : 0,
            days: Number(v.days) || 30,
            screens: Number(v.screens) || 1,
            badge: v.badge,
            image: v.image || '',
            isTest: v.isTest,
            active: v.active,
            packageKey: v.packageKey || null,
            supplierPlanId: v.supplierPlanId || null,
            features: String(v.features).split('\n').map((s) => s.trim()).filter(Boolean),
            welcomeMsg: v.welcomeMsg || '',
            welcomeSubject: v.welcomeSubject || '',
          };
          if (p) await put(`/plans/${p.id}`, body); else await post('/plans', body);
          m.close();
          toast(p ? 'Plano atualizado.' : 'Plano criado.');
          load();
        },
      });
    }

    async function remove(p) {
      if (!(await confirmModal('Excluir plano', `Tem certeza que quer excluir o plano "${p.name}"?`, { confirmLabel: 'Excluir', danger: true }))) return;
      try { await del(`/plans/${p.id}`); toast('Plano excluído.'); load(); }
      catch (e) { toast(e.message, 'err'); }
    }
  }

  await load();
  return wrap;
}
