// "Oferecer ajuda": abre o WhatsApp da pessoa com a mensagem de boas-vindas pronta.
import { openWa } from '../wa.js';
import { h, icon, waHref } from '../ui.js';

/** Link com a mensagem pronta, ou null se não houver WhatsApp. */
export function helpHref({ name, phones, trial }) {
  const wa = waHref(...phones); if (!wa) return null;
  const first = String(name || '').trim().split(/\s+/)[0] || '';
  const text = `Oi${first ? `, ${first}` : ''}! 👋 Aqui é da Wapp TV.\n\n${trial ? 'Seu teste grátis está liberado.' : 'Obrigado pela sua assinatura!'} Conseguiu assistir?\n\nSe precisar de ajuda para instalar, é só me responder aqui dizendo qual aparelho você usa: celular, TV ou TV Box.`;
  return `${wa}?text=${encodeURIComponent(text)}`;
}
export function helpButton(who) {
  const href = helpHref(who); if (!href) return null;
  return h('button', { class: 'btn btn-sm', type: 'button', onclick: (e) => { e.preventDefault(); e.stopPropagation(); openWa(href); } }, icon('whatsapp', 16), 'Oferecer ajuda');
}
