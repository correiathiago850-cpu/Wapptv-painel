// Peças comuns das telas de e-mail: cartão de edição, seletor de cupom e prévia.
import { h, toast, modal, spinner } from '../ui.js';
import { get, post } from '../api.js';

export const when = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
export function couponText(c) {
  if (c.type === 'percent') return `${c.value}% OFF`;
  if (c.type === 'months') return `paga só ${c.value} meses`;
  if (c.type === 'bonus') return `+${c.bonusDays} dias`;
  if (c.type === 'price') return `por R$ ${(c.value / 100).toFixed(2).replace('.', ',')}`;
  return `R$ ${(c.value / 100).toFixed(2).replace('.', ',')} OFF`;
}
export function couponSelect(coupons, value) {
  const list = coupons.filter((c) => c.active);
  const sel = h('select', { class: 'input' }, h('option', { value: '' }, '— Sem cupom —'), ...list.map((c) => h('option', { value: c.code }, `${c.code} · ${couponText(c)}`)));
  if (value && !list.some((c) => c.code === value)) sel.append(h('option', { value }, `${value} · (inativo ou apagado)`));
  sel.value = value || '';
  return sel;
}
/** Abre o e-mail exatamente como o cliente recebe. */
export async function preview(key, label) {
  const box = h('div', {}, spinner());
  modal(`Exemplo: ${label}`, box);
  try {
    const m = await get(`/emails/sample?key=${encodeURIComponent(key)}`);
    const frame = h('iframe', { title: label, sandbox: '', style: 'width:100%;height:60vh;border:1px solid var(--line);border-radius:10px;background:#0b1324' });
    frame.srcdoc = m.html;
    box.replaceChildren(h('p', { class: 'muted', style: 'margin:0 0 10px' }, `Assunto: ${m.subject}`), frame,
      h('p', { class: 'hint', style: 'margin:8px 0 0' }, 'Dados fictícios, com os textos e cupons salvos agora.'));
  } catch (e) { box.replaceChildren(h('p', {}, e.message)); }
}
export async function sendTest(key) {
  const to = prompt('Enviar um exemplo deste e-mail para qual endereço?');
  if (!to) return;
  try { await post('/emails/test', { key, to: to.trim() }); toast('Exemplo enviado! Confira também o spam.'); } catch (e) { toast(e.message, 'err'); }
}
export const testButtons = (key, label) => h('div', { class: 'btn-row' },
  h('button', { class: 'btn btn-sm', type: 'button', onclick: () => preview(key, label) }, 'Ver exemplo salvo'),
  h('button', { class: 'btn btn-sm', type: 'button', onclick: () => sendTest(key) }, 'Enviar exemplo'));

/** Cartão de um e-mail. `value()` devolve o que está na tela. */
export function mailCard({ key, title, hint, enabled, subject, message, coupons, slots = 0, chosen = [], rows = 5 }) {
  const on = h('input', { type: 'checkbox' }); on.checked = enabled;
  const sub = h('input', { class: 'input', maxlength: 160, value: subject || '' });
  const msg = h('textarea', { class: 'input', rows: String(rows), style: 'font-family:inherit;line-height:1.5' }); msg.value = message || '';
  const sels = Array.from({ length: slots }, (_, i) => couponSelect(coupons, chosen[i]));
  const f = (l, el) => h('div', { class: 'field' }, h('label', {}, l), el);
  return {
    key,
    value: () => ({ enabled: on.checked, subject: sub.value.trim(), message: msg.value, coupons: sels.map((s) => s.value).filter(Boolean) }),
    node: h('div', { class: 'panel panel-pad form-grid' },
      h('div', {}, h('h3', { style: 'margin:0' }, title), hint ? h('span', { class: 'muted' }, hint) : null),
      h('label', { class: 'switch' }, on, h('span', {}, 'Enviar este e-mail')),
      f('Assunto', sub), f('Mensagem', msg), ...sels.map((s, i) => f(slots > 1 ? `Promoção ${i + 1}` : 'Cupom deste e-mail', s)),
      testButtons(key, title)),
  };
}
export function saveButton(fn, label = 'Salvar') {
  const b = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    b.disabled = true; b.textContent = 'Salvando…';
    try { await fn(); toast('Salvo.'); } catch (e) { toast(e.message, 'err'); } finally { b.disabled = false; b.textContent = label; }
  } }, label);
  return b;
}
