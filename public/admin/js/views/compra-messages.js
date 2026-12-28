// Mensagens enviadas NA HORA por e-mail:
//  - COMPRA (boas-vindas de quem pagou) — texto padrão; cada plano pode ter o seu
//    próprio texto no editor de Planos (campo "Mensagem de compra deste plano").
//  - TESTE GRÁTIS — enviada assim que o teste é criado (com usuário e senha).
import { h, icon, spinner, errorBox, toast } from '../ui.js';
import { get, put, post } from '../api.js';
import { mailCard, saveButton } from './email-parts.js';

export { editor };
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

export function legendPanel() {
  return h('div', { class: 'panel panel-pad', style: 'font-size:.9rem;line-height:1.7' },
    h('b', {}, 'Como escrever o texto:'),
    h('ul', { style: 'margin:8px 0 0;padding-left:18px' },
      h('li', {}, h('code', {}, '{nome}'), ' — nome do cliente'),
      h('li', {}, h('code', {}, '{usuario}'), ' e ', h('code', {}, '{senha}'), ' — dados de acesso (texto puro)'),
      h('li', {}, h('code', {}, '{plano}'), ' — ex.: "3 meses — válido até 12/03/2027" (ou o nome, no teste)'),
      h('li', {}, h('code', {}, '{acesso}'), ' — caixa bonita com usuário e senha (coloque numa linha sozinha)'),
      h('li', {}, h('code', {}, '{botao_portal}'), ' — botão "Portal do Cliente" (linha sozinha)'),
      h('li', {}, h('code', {}, '{botao_app}'), ' — botão "Baixar na Play Store" (linha sozinha)'),
      h('li', {}, h('code', {}, '{botao_tv}'), ' — botão "Ativar na TV", já logado (linha sozinha)'),
      h('li', {}, h('code', {}, '{botao_ativar}'), ' — botão "Assinar com este acesso", já logado (linha sozinha; use no e-mail do teste)'),
      h('li', {}, h('code', {}, '{botao_whatsapp}'), ' — fim do e-mail: "Portal do Cliente" e "Ajuda no WhatsApp" (linha sozinha)'),
      h('li', {}, 'Comece a linha com ', h('code', {}, '# '), ' para virar título, ou com ', h('code', {}, '> '), ' para um texto pequeno; use ', h('code', {}, '**texto**'), ' para negrito.')));
}

export async function renderCompraMessages() {
  const wrap = h('div', { class: 'view' }, spinner());
  let compra; let auto; let coupons; let inv; let cart; let ren;
  try { [compra, auto, coupons, inv, cart, ren] = await Promise.all([get('/compra-message'), get('/automessages'), get('/coupons').then((r) => r.items), get('/invite-message'), get('/cart-message'), get('/renew-message')]); } catch (e) { wrap.replaceChildren(errorBox(e.message)); return wrap; }
  const up = auto.stages.find((s) => s.key === 'upsell7');
  const upCard = mailCard({ key: 'upsell7', title: 'Oferta de 3 meses ou 1 ano', hint: 'Sai 7 dias depois de o cliente assinar o plano mensal. Uma vez por acesso. Cada promoção vira uma caixa com preço e botão.', enabled: up.enabled, subject: up.subject, message: up.message, coupons, slots: up.couponSlots, chosen: up.coupons });
  const invCard = mailCard({ key: 'referral_invite', title: 'Indique e ganhe dinheiro', hint: 'Sai 24 horas depois de assinar, ou 3 dias depois do teste para quem não assinou. Uma vez por pessoa. Variáveis: {nome} · {usuario} · {minimo} · {maximo}.', enabled: inv.enabled, subject: inv.subject, message: inv.message, rows: 9 });
  const cartCard = mailCard({ key: 'cart_1h', title: 'Faltou pagar', hint: 'Sai 1 hora depois, para quem gerou o Pix ou digitou os dados no pagamento e não pagou. No máximo uma vez a cada 30 dias por pessoa. Não vai para quem escolheu boleto nem para quem já é cliente. A promoção só aparece quando vale para o plano que a pessoa escolheu. Assunto vazio usa o texto pronto. Variáveis: {nome} · {plano} · {preco}.', coupons, slots: 1, chosen: [cart.coupon], enabled: cart.enabled, subject: cart.subject, message: cart.message, rows: 3 });
  cartCard.node.append(h('div', { class: 'btn-row' }, saveButton(() => put('/cart-message', cartCard.value()))));
  const renCard = mailCard({ key: 'renew_1h', title: 'Faltou renovar', hint: 'Sai 1 hora depois, para o cliente vencido (ou com uma promoção sua) que abriu o link de renovação ou gerou o Pix e não pagou. No máximo um a cada 7 dias. Se ele tinha uma promoção, ela aparece no e-mail. Variáveis: {nome} · {usuario}.', enabled: ren.enabled, subject: ren.subject, message: ren.message, rows: 3 });
  renCard.node.append(h('div', { class: 'btn-row' }, saveButton(() => put('/renew-message', renCard.value()))));
  upCard.node.append(h('div', { class: 'btn-row' }, saveButton(() => put('/automessages', { stages: { upsell7: { ...upCard.value(), channels: ['email'] } } }))));
  invCard.node.append(h('div', { class: 'btn-row' }, saveButton(() => put('/invite-message', invCard.value()))));
  wrap.replaceChildren(h('div', { class: 'form-grid' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'E-mails de compra e indicação'), h('p', { class: 'muted' }, 'Na ordem em que o cliente recebe.'))),
    cartCard.node, renCard.node,
    editor({
      cfg: compra, title: 'Compra confirmada', intro: 'Sai na hora em que o cliente paga. Cada plano pode ter o seu próprio texto no editor de Planos.',
      switchLabel: 'Enviar este e-mail', savePath: '/compra-message', testPath: '/compra-message/test', savedMsg: 'Mensagem de compra salva!',
    }), legendPanel(), invCard.node, upCard.node));
  return wrap;
}
