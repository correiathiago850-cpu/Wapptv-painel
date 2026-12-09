import { h, icon, toast } from '../ui.js';
import { get, put } from '../api.js';

const GATEWAYS = [
  ['none', 'Nenhum (checkout em esboço)'],
  ['mercadopago', 'Mercado Pago'],
  ['asaas', 'Asaas'],
  ['outro', 'Outro gateway'],
];

export async function renderCheckoutConfig() {
  const { settings: s } = await get('/settings');
  const active = h('select', { class: 'input' }, GATEWAYS.map(([v, l]) => h('option', { value: v }, l)));
  active.value = s.payment_gateway || 'none';
  const backup = h('select', { class: 'input' }, GATEWAYS.map(([v, l]) => h('option', { value: v }, l)));
  backup.value = s.payment_gateway_backup || 'none';
  const save = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    save.disabled = true;
    try { await put('/settings', { payment_gateway: active.value, payment_gateway_backup: backup.value }); toast('Checkout salvo.'); }
    catch (e) { toast(e.message, 'err'); } finally { save.disabled = false; }
  } }, icon('check', 18), 'Salvar');

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Checkout')),
    h('div', { class: 'note-box' },
      h('strong', {}, 'Como funciona: '),
      'a tela que o cliente vê (layout) é sempre a mesma. Aqui você escolhe qual "motor de pagamento" ela usa por trás e deixa um reserva. Trocar aqui ', h('strong', {}, 'não muda nada'), ' para o cliente.'),
    h('section', { class: 'panel panel-pad form-grid' },
      h('h3', {}, 'Gateway de pagamento'),
      h('div', { class: 'form-grid two' },
        h('div', { class: 'field' }, h('label', {}, 'Gateway ativo'), active, h('span', { class: 'hint' }, 'O que será usado para cobrar.')),
        h('div', { class: 'field' }, h('label', {}, 'Gateway reserva'), backup, h('span', { class: 'hint' }, 'Para trocar rápido se o ativo falhar.'))),
      h('div', {}, save)),
    h('section', { class: 'panel panel-pad form-grid' },
      h('h3', {}, 'Próximo passo'),
      h('p', { class: 'muted' }, 'A estrutura ja esta pronta. Quando voce tiver a conta do gateway (ex.: Mercado Pago), me envie as chaves (Access Token / Public Key) e eu ligo a cobranca e a liberacao automatica do acesso, sem mexer no layout. Da para plugar qualquer gateway, nao so Mercado Pago e Asaas.')));
}
