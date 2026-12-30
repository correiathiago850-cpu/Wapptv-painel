// LINK DE PAGAMENTO de um acesso: copia ou manda pelo WhatsApp. O cliente escolhe o plano, digita os dados e paga.
import { h, icon, modal, spinner, errorBox, copyText, fmtDateTime, waHref } from '../ui.js';
import { post } from '../api.js';

export async function openPayLink(id) {
  const box = h('div', { class: 'form-grid' }, spinner()); modal('Link de pagamento', box);
  let d; try { d = await post(`/customers/${id}/pay-link`, {}); } catch (e) { box.replaceChildren(errorBox(e.message)); return; }
  const first = String(d.name || '').trim().split(/\s+/)[0] || '';
  const msg = `Oi${first ? `, ${first}` : ''}! 👋\n\nEste é o link para pagar o seu acesso da Wapp TV (usuário *${d.username}*):\n${d.url}\n\nÉ só escolher o plano, preencher seus dados e pagar com Pix ou cartão. A liberação é automática. 📺`;
  const wa = waHref(d.phone);
  box.replaceChildren(...[
    h('p', { style: 'margin:0' }, 'O pagamento vale só para o acesso ', h('strong', {}, d.username), '.'),
    d.blocked ? h('div', { class: 'note-box' }, 'Este acesso está bloqueado. O pagamento soma os dias, mas você precisa desbloquear para ele voltar a funcionar.') : null,
    h('div', { class: 'note-box', style: 'overflow-wrap:anywhere' }, d.url),
    h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: () => copyText(d.url) }, icon('copy', 16), 'Copiar link'),
    h('a', { class: 'btn btn-block', href: `${wa || 'https://wa.me/'}?text=${encodeURIComponent(msg)}`, target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp', 16), 'Enviar pelo WhatsApp'),
    h('p', { class: 'hint', style: 'margin:0' }, `${wa ? '' : 'Este acesso não tem WhatsApp salvo: você escolhe a conversa na hora. '}O link é sempre o mesmo para este acesso e serve também para os próximos meses.${d.openedAt ? ` Aberto pela última vez em ${fmtDateTime(d.openedAt)}.` : ''}`),
  ].filter(Boolean));
}
