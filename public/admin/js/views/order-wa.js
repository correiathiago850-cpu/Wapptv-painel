// Botão que abre o WhatsApp da pessoa com a mensagem pronta (pagamento aprovado ou teste liberado).
import { h, icon, waHref } from '../ui.js';
import { post } from '../api.js';

export function orderWaButton({ phones, text, ref, sentAt, cls = 'btn btn-sm', size = 16, onSent }) {
  const wa = text && waHref(...phones); if (!wa) return null;
  const label = h('span', {}, sentAt ? 'Enviar mensagem de novo' : 'Enviar mensagem pronta');
  return h('a', { class: cls, href: `${wa}?text=${encodeURIComponent(text)}`, target: '_blank', rel: 'noopener noreferrer',
    onclick: () => { if (ref) post(`/checkout-orders/${encodeURIComponent(ref)}/wa-sent`, {}).catch(() => {}); label.textContent = 'Enviar mensagem de novo'; onSent?.(); } }, icon('whatsapp', size), label);
}
