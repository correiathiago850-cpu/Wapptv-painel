// Mensagem de COMPRA (e-mail de boas-vindas) — separada da régua de renovação.
// Edita o texto PADRÃO (vale para todos os planos). Cada plano pode ter o seu próprio
// texto no editor de Planos (campo "Mensagem de compra deste plano").
import { h, icon, spinner, errorBox, toast } from '../ui.js';
import { get, put, post } from '../api.js';

export async function renderCompraMessages() {
  const wrap = h('div', { class: 'view' });
  wrap.replaceChildren(spinner());

  let cfg;
  try { cfg = await get('/compra-message'); }
  catch (e) { wrap.replaceChildren(errorBox(e.message)); return wrap; }

  const enabled = h('input', { type: 'checkbox', id: 'compra-on' }); enabled.checked = cfg.enabled !== false;
  const subject = h('input', { class: 'input', placeholder: cfg.defaultSubject || 'Bem-vindo à Wapp TV! 🎉', value: cfg.subject || '' });
  const message = h('textarea', { class: 'input', rows: '16', style: 'font-family:inherit;line-height:1.5' });
  message.value = cfg.message || cfg.defaultMessage || '';

  const testTo = h('input', { class: 'input', type: 'email', placeholder: 'seu@email.com' });
  const testBtn = h('button', { class: 'btn', type: 'button', onclick: async () => {
    if (!testTo.value.trim()) { toast('Digite um e-mail para o teste.', 'err'); return; }
    testBtn.disabled = true; testBtn.textContent = 'Enviando…';
    try { await post('/compra-message/test', { to: testTo.value.trim(), message: message.value }); toast('E-mail de teste enviado! Confira a caixa de entrada (e o spam).'); }
    catch (e) { toast(e.message, 'err'); }
    finally { testBtn.disabled = false; testBtn.replaceChildren(icon('mail', 18), document.createTextNode(' Enviar teste')); }
  } }, icon('mail', 18), ' Enviar teste');

  const restoreBtn = h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => {
    message.value = cfg.defaultMessage || '';
    subject.value = cfg.defaultSubject || '';
    toast('Texto padrão restaurado (lembre de salvar).');
  } }, 'Restaurar texto padrão');

  const saveBtn = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    saveBtn.disabled = true; saveBtn.textContent = 'Salvando…';
    try {
      await put('/compra-message', { enabled: enabled.checked, subject: subject.value.trim(), message: message.value });
      toast('Mensagem de compra salva!');
    } catch (e) { toast(e.message, 'err'); }
    finally { saveBtn.disabled = false; saveBtn.textContent = 'Salvar'; }
  } }, 'Salvar');

  const legend = h('div', { class: 'panel panel-pad', style: 'font-size:.9rem;line-height:1.7' },
    h('b', {}, 'Como escrever o texto:'),
    h('ul', { style: 'margin:8px 0 0;padding-left:18px' },
      h('li', {}, h('code', {}, '{nome}'), ' — nome do cliente'),
      h('li', {}, h('code', {}, '{usuario}'), ' e ', h('code', {}, '{senha}'), ' — dados de acesso (texto puro)'),
      h('li', {}, h('code', {}, '{plano}'), ' — ex.: "3 meses — válido até 12/03/2027" (ou o nome, no teste)'),
      h('li', {}, h('code', {}, '{acesso}'), ' — caixa bonita com usuário e senha (coloque numa linha sozinha)'),
      h('li', {}, h('code', {}, '{botao_portal}'), ' — botão "Portal do Cliente" (linha sozinha)'),
      h('li', {}, h('code', {}, '{botao_app}'), ' — botão "Baixar na Play Store" (linha sozinha)'),
      h('li', {}, 'Comece a linha com ', h('code', {}, '# '), ' para virar título; use ', h('code', {}, '**texto**'), ' para negrito.')));

  wrap.replaceChildren(
    h('div', { class: 'view-head' }, h('h1', {}, 'Mensagens de compra'),
      h('p', { class: 'muted' }, 'E-mail enviado automaticamente quando o cliente compra. Este é o texto padrão — cada plano pode ter o seu próprio texto no editor de Planos.')),

    h('div', { class: 'panel panel-pad form-grid' },
      h('label', { class: 'switch' }, enabled, h('span', {}, 'Enviar e-mail de compra automaticamente')),
      h('div', { class: 'field' }, h('label', {}, 'Assunto do e-mail'), subject, h('span', { class: 'hint' }, 'Deixe em branco para usar o padrão.')),
      h('div', { class: 'field' }, h('label', {}, 'Texto do e-mail (padrão)'), message),
      h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap' }, saveBtn, restoreBtn)),

    legend,

    h('div', { class: 'panel panel-pad form-grid' },
      h('h3', {}, 'Enviar um teste'),
      h('span', { class: 'muted' }, 'Manda o texto acima (com dados de exemplo) para você conferir.'),
      h('div', { class: 'field' }, h('label', {}, 'Enviar e-mail de teste para'), testTo),
      testBtn),
  );
  return wrap;
}
