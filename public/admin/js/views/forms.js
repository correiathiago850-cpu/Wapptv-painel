// Opções de formulário vindas do catálogo da documentação.
import { METHODS } from '../ui.js';

const grouped = (list) => {
  const groups = new Map();
  for (const p of list) {
    if (!groups.has(p.group)) groups.set(p.group, []);
    groups.get(p.group).push({ value: p.id, label: p.unavailable ? `${p.name} (indisponível)` : p.name, disabled: Boolean(p.unavailable) });
  }
  return [...groups].map(([group, items]) => ({ group, items }));
};

export const planOptions = (cat) => cat.plans.map((p) => ({ value: p.id, label: `${p.name} (ID ${p.id})` }));
export const iptvOptions = (cat) => grouped(cat.iptvPackages);
export const p2pOptions = (cat) => grouped(cat.p2pPackages);
export const methodOptions = () => Object.entries(METHODS).map(([value, label]) => ({ value, label }));

export const DEFAULT_IPTV = 30; // "1. Brasil"
export const DEFAULT_P2P = '64399dca5ea59e8a1de2b083'; // "1. Brasil"

// Campos de período: o usuário escolhe a unidade e a quantidade.
export function periodFields(defaults = { unit: 'months', qty: 1 }) {
  return [
    { name: 'unit', label: 'Período em', type: 'select', value: defaults.unit, options: [{ value: 'months', label: 'Meses' }, { value: 'days', label: 'Dias' }] },
    { name: 'qty', label: 'Quantidade', type: 'number', min: 1, max: 3650, value: defaults.qty, required: true, inputmode: 'numeric' },
  ];
}
export const periodFrom = (v) => (v.unit === 'days' ? { days: Number(v.qty) } : { months: Number(v.qty) });

export function paymentFields({ checked = true } = {}) {
  return [
    { type: 'section', label: 'Pagamento' },
    { name: 'pay', label: 'Registrar pagamento desta operação', type: 'checkbox', value: checked },
    { name: 'amount', label: 'Valor (R$)', type: 'text', inputmode: 'decimal', placeholder: '0,00' },
    { name: 'method', label: 'Forma de pagamento', type: 'select', value: 'pix', options: methodOptions() },
    { name: 'reference', label: 'Referência (opcional)', type: 'text', placeholder: 'ID do Pix, comprovante…', max: 120 },
  ];
}
export function paymentFrom(v) {
  if (!v.pay) return undefined;
  if (!v.amount) throw new Error('Informe o valor do pagamento ou desmarque "Registrar pagamento".');
  return { amount: v.amount, method: v.method, reference: v.reference || undefined };
}
