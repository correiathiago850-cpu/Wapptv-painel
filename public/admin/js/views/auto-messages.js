// E-mails: visão geral, vencimento/retorno e configuração de envio.
import { h, spinner, errorBox, toast } from '../ui.js';
import { get, put, post } from '../api.js';
import { mailCard, saveButton, preview, sendTest, when } from './email-parts.js';

// ---------- 0. VISÃO GERAL ----------
export async function renderEmailsOverview() {
  const wrap = h('div', { class: 'view' }, spinner());
  let m; try { m = await get('/emails'); } catch (e) { wrap.replaceChildren(errorBox(e.message)); return wrap; }
  const chip = (on) => h('strong', { style: `flex:none;color:var(${on && m.sending ? '--ok' : '--bad'})` }, on ? (m.sending ? 'Ligado' : 'Parado') : 'Desligado');
  const row = (x) => h('div', { class: 'mail-row' },
    h('div', { class: 'switch-row', style: 'border:0;padding:0' }, h('div', {}, h('strong', {}, x.label), h('span', { class: 'hint' }, x.when)), chip(x.on)),
    x.coupons.length ? h('div', { class: 'hint' }, 'Cupom: ', x.coupons.map((c) => (c.ok ? c.code : `${c.code} (inativo!)`)).join(' e ')) : null,
    h('div', { class: 'hint' }, x.last ? `Último envio: ${when(x.last)} · ${x.count30} em 30 dias` : 'Nenhum envio registrado'),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => preview(x.key, x.label) }, 'Ver exemplo'),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => sendTest(x.key) }, 'Enviar exemplo'),
      x.key === 'card_fallback' ? null : h('a', { class: 'btn btn-sm', href: `#/${x.page}` }, 'Editar')));
  wrap.replaceChildren(h('div', { class: 'form-grid' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Visão geral dos e-mails'), h('p', { class: 'muted' }, 'Todos os e-mails automáticos, na ordem em que o cliente recebe.'))),
    h('div', { class: 'note-box' }, m.sending ? 'O envio geral está ligado.' : m.hasKey ? 'O envio geral está DESLIGADO: nenhum e-mail sai. Ligue em "Configuração de envio".' : 'Falta a chave do Resend: nenhum e-mail sai. Cadastre em "Configuração de envio".'),
    m.groups.map((g) => h('section', { class: 'panel panel-pad' }, h('h2', { style: 'margin:0;font-size:1.1rem' }, g.title), h('p', { class: 'muted', style: 'margin:2px 0 8px' }, g.hint), g.items.map(row)))));
  return wrap;
}

// ---------- 3. VENCIMENTO E RETORNO ----------
const GROUPS = [
  ['Antes de vencer', 'Não vai para quem tem renovação automática em dia.', ['before7', 'before3', 'before1', 'expired0']],
  ['Cartão salvo', 'Vai só para quem tem renovação automática no cartão. {validade} é o dia da cobrança.', ['card_notice']],
  ['Ao renovar', '', ['renewed']],
  ['Retorno de quem não renovou', 'Aos 7 dias o sistema escolhe sozinho: quem nunca usou um cupom de 50% recebe o primeiro; quem já usou recebe o de 3 meses. O de 15 dias também só vai para quem já usou.', ['after3', 'after7', 'after7b', 'after15', 'after30']],
];
export async function renderAutoMessages() {
  const wrap = h('div', { class: 'view' }, spinner());
  let cfg; let coupons;
  try { [cfg, coupons] = await Promise.all([get('/automessages'), get('/coupons').then((r) => r.items)]); } catch (e) { wrap.replaceChildren(errorBox(e.message)); return wrap; }
  const cards = {};
  for (const s of cfg.stages) cards[s.key] = mailCard({ key: s.key, title: s.label, enabled: s.enabled && s.channels.includes('email'), subject: s.subject, message: s.message, coupons, slots: s.couponSlots, chosen: s.coupons });
  const keys = GROUPS.flatMap((g) => g[2]);
  const save = () => put('/automessages', { stages: Object.fromEntries(keys.map((k) => [k, { ...cards[k].value(), channels: ['email'] }])) });
  wrap.replaceChildren(h('div', { class: 'form-grid' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'E-mails de vencimento e retorno'), h('p', { class: 'muted' }, 'Os botões de cartão e Pix entram sozinhos em cada e-mail, primeiro o que o cliente costuma usar.'))),
    h('div', { class: 'note-box' }, 'Variáveis: {nome} · {usuario} · {dias} · {validade}. Nos e-mails com cupom: {desconto} · {preco} · {cupom}, e {validade} vira o prazo da promoção.'),
    GROUPS.map(([t, hint, ks]) => [h('div', {}, h('h2', { style: 'margin:12px 0 0;font-size:1.15rem' }, t), hint ? h('p', { class: 'muted', style: 'margin:2px 0 0' }, hint) : null), ks.map((k) => cards[k].node)]),
    h('div', { class: 'btn-row' }, saveButton(save, 'Salvar tudo'))));
  return wrap;
}

// ---------- 4. CONFIGURAÇÃO DE ENVIO ----------
function emailLinksPanel(l) {
  const inp = (id, type, value, placeholder) => h('input', { class: 'input', id, type, value, placeholder, maxlength: 500 });
  const checkout = inp('el-checkout', 'url', l.checkout, 'https://www.wapptv.tv/checkout/');
  const portal = inp('el-portal', 'url', l.portal, 'https://www.wapptv.tv/area-cliente/');
  const wa = inp('el-wa', 'tel', l.whatsapp, '+5585999999999');
  const save = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Salvar links dos e-mails');
  const f = (el, label, hint) => h('div', { class: 'field' }, h('label', { for: el.id }, label), el, h('span', { class: 'hint' }, hint));
  const form = h('form', { class: 'panel panel-pad form-grid' },
    h('div', {}, h('h3', {}, 'Links dos botões dos e-mails'),
      h('span', { class: 'muted' }, 'Valem só para os e-mails. Mudar os links ou botões do aplicativo não altera nada aqui.')),
    f(checkout, 'Botão "Assinar agora"', 'Usado nas mensagens de quem fez o teste.'),
    f(portal, 'Botão do Portal do Cliente', 'Usado nos e-mails de compra e de teste liberado.'),
    f(wa, 'WhatsApp de suporte no rodapé', 'Vazio = o link do WhatsApp não aparece no e-mail.'),
    h('div', { class: 'btn-row' }, save));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); save.disabled = true;
    try {
      const r = await put('/email-links', { checkout: checkout.value.trim(), portal: portal.value.trim(), whatsapp: wa.value.trim() });
      checkout.value = r.checkout; portal.value = r.portal; wa.value = r.whatsapp;
      toast('Links dos e-mails salvos.');
    } catch (ex) { toast(ex.message, 'err'); } finally { save.disabled = false; }
  });
  return form;
}

export async function renderEmailConfig() {
  const wrap = h('div', { class: 'view' }, spinner());
  let cfg; let links;
  try { [cfg, links] = await Promise.all([get('/automessages'), get('/email-links')]); } catch (e) { wrap.replaceChildren(errorBox(e.message)); return wrap; }
  const on = h('input', { type: 'checkbox' }); on.checked = !!cfg.emailEnabled;
  const inp = (type, value, placeholder) => h('input', { class: 'input', type, value: value || '', placeholder });
  const key = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: cfg.hasResendKey ? '•••••••• (já cadastrada; digite para trocar)' : 're_xxxxxxxx (cole a chave do Resend)' });
  const name = inp('text', cfg.senderName, 'Wapp TV'); const buy = inp('email', cfg.senderPurchase, 'contato@wapptv.tv'); const ren = inp('email', cfg.senderRenewal, 'assinaturas@wapptv.tv');
  const base = inp('email', cfg.senderEmail, 'naoresponda@wapptv.tv'); const sup = inp('email', cfg.supportEmail, 'support@wapptv.tv'); const play = inp('url', cfg.playStoreUrl, 'https://play.google.com/store/apps/details?id=com.wapptv.wapptv');
  const f = (l, el, hint) => h('div', { class: 'field' }, h('label', {}, l), el, hint ? h('span', { class: 'hint' }, hint) : null);
  const save = async () => {
    const body = { emailEnabled: on.checked, senderName: name.value.trim(), senderPurchase: buy.value.trim(), senderRenewal: ren.value.trim(), senderEmail: base.value.trim(), supportEmail: sup.value.trim(), playStoreUrl: play.value.trim() };
    if (key.value.trim()) body.resendKey = key.value.trim();
    await put('/automessages', body); key.value = '';
  };
  const to = inp('email', '', 'seu@email.com');
  const test = h('button', { class: 'btn', type: 'button', onclick: async () => {
    test.disabled = true;
    try { await post('/automessages/test', { to: to.value.trim() }); toast('E-mail enviado! Confira a caixa de entrada e o spam.'); } catch (e) { toast(e.message, 'err'); } finally { test.disabled = false; }
  } }, 'Enviar teste');
  wrap.replaceChildren(h('div', { class: 'form-grid' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Configuração de envio'), h('p', { class: 'muted' }, 'Vale para todos os e-mails automáticos.'))),
    h('div', { class: 'panel panel-pad form-grid' }, h('h3', {}, 'Envio (Resend)'),
      h('label', { class: 'switch' }, on, h('span', {}, 'Ativar envio de e-mails')), f('Chave do Resend (API Key)', key, 'Fica criptografada e nunca reaparece.'),
      f('Nome do remetente', name), f('Remetente dos e-mails de compra e teste', buy), f('Remetente de vencimento, retorno e indicação', ren), f('Remetente reserva', base), f('E-mail de suporte', sup, 'Aparece no rodapé e recebe as respostas.'),
      f('Link do app na Play Store', play, 'Deixe vazio enquanto o app não estiver publicado: o botão aparece como "em breve", sem destino.'),
      h('div', { class: 'btn-row' }, saveButton(save))),
    h('div', { class: 'panel panel-pad form-grid' }, h('h3', {}, 'Testar o envio'), f('Enviar para', to), h('div', { class: 'btn-row' }, test)),
    emailLinksPanel(links)));
  return wrap;
}
