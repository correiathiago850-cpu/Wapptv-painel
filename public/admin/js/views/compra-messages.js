// Mensagens enviadas NA HORA por e-mail:
//  - COMPRA (boas-vindas de quem pagou) — texto padrão; cada plano pode ter o seu
//    próprio texto no editor de Planos (campo "Mensagem de compra deste plano").
//  - TESTE GRÁTIS — enviada assim que o teste é criado (com usuário e senha).
import { h, icon, spinner, errorBox, toast } from '../ui.js';
import { get, put, post } from '../api.js';

// Editor reutilizável (assunto + texto + ligar/desligar + enviar teste).
function editor({ cfg, title, intro, switchLabel, savePath, testPath, savedMsg }) {
  const enabled = h('input', { type: 'checkbox' }); enabled.checked = cfg.enabled !== false;
  const subject = h('input', { class: 'input', placeholder: cfg.defaultSubject || '', value: cfg.subject && cfg.subject !== cfg.defaultSubject ? cfg.subject : '' });
  const message = h('textarea', { class: 'input', rows: '14', style: 'font-family:inherit;line-height:1.5' });
  message.value = cfg.message || cfg.defaultMessage || '';

  const testTo = h('input', { class: 'input', type: 'email', placeholder: 'seu@email.com' });
  const testBtn = h('button', { class: 'btn', type: 'button', onclick: async () => {
    if (!testTo.value.trim()) { toast('Digite um e-mail para o teste.', 'err'); return; }
    testBtn.disabled = true; testBtn.textContent = 'Enviando…';
    try { await post(testPath, { to: testTo.value.trim(), message: message.value }); toast('E-mail de teste enviado! Confira a caixa de entrada (e o spam).'); }
    catch (e) { toast(e.message, 'err'); }
    finally { testBtn.disabled = false; testBtn.replaceChildren(icon('mail', 18), document.createTextNode(' Enviar teste')); }
  } }, icon('mail', 18), ' Enviar teste');

  const restoreBtn = h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => {
    message.value = cfg.defaultMessage || '';
    subject.value = '';
    toast('Texto padrão restaurado (lembre de salvar).');
  } }, 'Restaurar texto padrão');

  const saveBtn = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    saveBtn.disabled = true; saveBtn.textContent = 'Salvando…';
    try { await put(savePath, { enabled: enabled.checked, subject: subject.value.trim(), message: message.value }); toast(savedMsg); }
    catch (e) { toast(e.message, 'err'); }
    finally { saveBtn.disabled = false; saveBtn.textContent = 'Salvar'; }
  } }, 'Salvar');

  return h('div', { class: 'panel panel-pad form-grid' },
    h('h3', {}, title),
    h('span', { class: 'muted' }, intro),
    h('label', { class: 'switch' }, enabled, h('span', {}, switchLabel)),
    h('div', { class: 'field' }, h('label', {}, 'Assunto do e-mail'), subject, h('span', { class: 'hint' }, `Deixe em branco para usar o padrão: "${cfg.defaultSubject || ''}"`)),
    h('div', { class: 'field' }, h('label', {}, 'Texto do e-mail'), message),
    h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap' }, saveBtn, restoreBtn),
    h('div', { class: 'field' }, h('label', {}, 'Enviar um teste deste texto para'), testTo),
    h('div', {}, testBtn));
}

export async function renderCompraMessages() {
  const wrap = h('div', { class: 'view' });
  wrap.replaceChildren(spinner());

  let compra, teste;
  try { [compra, teste] = await Promise.all([get('/compra-message'), get('/trial-welcome')]); }
  catch (e) { wrap.replaceChildren(errorBox(e.message)); return wrap; }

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
    h('div', { class: 'view-head' }, h('h1', {}, 'Mensagens de compra e de teste'),
      h('p', { class: 'muted' }, 'E-mails enviados automaticamente na hora: quando o cliente compra e quando ele cria um teste grátis.')),
    editor({
      cfg: teste, title: 'Teste grátis — enviada na hora em que o teste é criado',
      intro: 'Vale para todo teste grátis criado pelo site. Se o plano de teste tiver um texto próprio no editor de Planos, o texto do plano tem prioridade.',
      switchLabel: 'Enviar e-mail quando o teste grátis for criado',
      savePath: '/trial-welcome', testPath: '/trial-welcome/test', savedMsg: 'Mensagem do teste grátis salva!',
    }),
    editor({
      cfg: compra, title: 'Compra — enviada quando o cliente paga',
      intro: 'Texto padrão para todos os planos pagos. Cada plano pode ter o seu próprio texto no editor de Planos.',
      switchLabel: 'Enviar e-mail de compra automaticamente',
      savePath: '/compra-message', testPath: '/compra-message/test', savedMsg: 'Mensagem de compra salva!',
    }),
    legend,
  );
  return wrap;
}
