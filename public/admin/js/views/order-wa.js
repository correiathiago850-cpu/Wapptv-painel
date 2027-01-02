// Botão que abre o WhatsApp da pessoa com a mensagem pronta (pagamento aprovado ou teste liberado).
import { h, icon, waHref, modal, spinner, errorBox, toast } from '../ui.js';
import { get, post, put } from '../api.js';

export function orderWaButton({ phones, text, ref, sentAt, cls = 'btn btn-sm', size = 16, onSent }) {
  const wa = text && waHref(...phones); if (!wa) return null;
  const label = h('span', {}, sentAt ? 'Enviar mensagem de novo' : 'Enviar mensagem pronta');
  return h('a', { class: cls, href: `${wa}?text=${encodeURIComponent(text)}`, target: '_blank', rel: 'noopener noreferrer',
    onclick: () => { if (ref) post(`/checkout-orders/${encodeURIComponent(ref)}/wa-sent`, {}).catch(() => {}); label.textContent = 'Enviar mensagem de novo'; onSent?.(); } }, icon('whatsapp', size), label);
}

const KINDS = [['paid', 'Pagamento aprovado'], ['renew', 'Renovação'], ['trial', 'Teste grátis']];
/** Editar os textos prontos. Ao salvar, valem para os próximos envios. */
export async function openWaMessages(after) {
  const box = h('div', { class: 'form-grid' }, spinner()); modal('Mensagens do WhatsApp', box);
  let d; try { d = await get('/order-wa/messages'); } catch (e) { box.replaceChildren(errorBox(e.message)); return; }
  let kind = 'paid'; const draft = {};
  const pick = h('select', { class: 'input', id: 'wa-kind' }, KINDS.map(([v, l]) => h('option', { value: v }, l)));
  const t = h('textarea', { class: 'input', id: 'wa-text', rows: '16', maxlength: 2000, 'aria-label': 'Texto da mensagem' });
  const show = () => { t.value = draft[kind] ?? d[kind].text; };
  pick.onchange = () => { kind = pick.value; show(); };
  t.oninput = () => { draft[kind] = t.value; };
  const save = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    save.disabled = true;
    try { for (const k of Object.keys(draft)) d = await put('/order-wa/messages', { kind: k, text: draft[k].trim() }); for (const k of Object.keys(draft)) delete draft[k]; show(); toast('Mensagem salva.'); after?.(); } catch (e) { toast(e.message, 'err'); }
    save.disabled = false;
  } }, 'Salvar');
  show();
  box.replaceChildren(h('div', { class: 'field' }, h('label', { for: 'wa-kind' }, 'Qual mensagem'), pick), t,
    h('span', { class: 'hint' }, 'O sistema troca {nome}, {data}, {valor}, {plano}, {validade}, {usuario}, {senha}, {aplicativo} e {portal}. Se faltar um dado, a linha dele não aparece.'),
    h('div', { class: 'btn-row' }, save, h('button', { class: 'btn', type: 'button', onclick: () => { draft[kind] = t.value = d[kind].standard; } }, 'Voltar ao texto padrão')));
}
