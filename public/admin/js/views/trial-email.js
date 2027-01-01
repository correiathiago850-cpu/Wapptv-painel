// E-mail "Teste liberado": resultado do envio e o botão para enviar (ou enviar de novo).
import { h, modal, formModal } from '../ui.js';
import { post } from '../api.js';

export function mailResult(m) {
  const auto = m.auto === false
    ? 'Atenção: os e-mails automáticos do teste estão desligados. Ligue no menu E-mails automáticos → 1. Teste grátis.'
    : m.ok ? 'Os próximos e-mails do teste vão sozinhos.' : m.ended ? 'Os próximos e-mails do teste vão sozinhos para este endereço.' : '';
  return h('div', { class: m.ok ? 'note-box good' : 'error-box', role: 'status' },
    h('strong', {}, m.ok ? `E-mail enviado para ${m.email}.` : `E-mail não enviado. ${m.reason || ''}`), auto ? h('div', {}, auto) : null);
}

export const openTrialEmail = (id, email, after) => formModal('Enviar e-mail do teste', [
  { name: 'email', label: 'E-mail do cliente', type: 'email', required: true, max: 160, value: email || '', autocomplete: 'off' },
], {
  submitLabel: 'Enviar e-mail',
  note: 'O cliente recebe o usuário e a senha do teste. Depois disso, os e-mails automáticos do teste vão sozinhos.',
  onSubmit: async (v, m) => {
    const r = await post(`/customers/${id}/trial-email`, { email: v.email });
    if (!r.ok && !r.ended) throw new Error(`E-mail não enviado. ${r.reason}`);
    m.close();
    after?.();
    modal(r.ok ? 'E-mail enviado' : 'E-mail salvo', mailResult(r));
  },
});
