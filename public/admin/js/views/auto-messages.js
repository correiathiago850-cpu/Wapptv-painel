// Mensagens automáticas: régua de boas-vindas/cobrança/renovação + envio por e-mail (Resend).
import { h, icon, spinner, errorBox, toast } from '../ui.js';
import { get, put, post } from '../api.js';

// Resumo: o que está ligado e quando saiu o último e-mail de cada tipo.
function statusPanel(st) {
  const when = (iso) => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const chip = (on, live) => h('strong', { style: `flex:none;color:var(${on && live ? '--ok' : '--bad'})` }, on ? (live ? 'Ligado' : 'Parado') : 'Desligado');
  return h('div', { class: 'panel panel-pad' }, h('h3', {}, 'Situação dos e-mails automáticos'),
    h('div', { class: 'switch-row' }, h('div', {}, h('strong', {}, 'Envio geral'),
      h('span', { class: 'hint' }, st.sending ? 'Ativado, com a chave do Resend cadastrada.' : st.hasKey ? 'Desligado: nenhum e-mail sai. Marque "Ativar envio de e-mails" abaixo e salve.' : 'Falta a chave do Resend: nenhum e-mail sai.')), chip(st.sending, true)),
    st.items.map((x) => h('div', { class: 'switch-row' }, h('div', {}, x.label,
      h('span', { class: 'hint' }, x.last ? `Último envio: ${when(x.last)} · ${x.count30} em 30 dias` : 'Nenhum envio registrado')), chip(x.on, st.sending))));
}

// Links dos botões dos e-mails: próprios, separados dos links do aplicativo.
function emailLinksPanel(l) {
  const inp = (id, type, value, placeholder) => h('input', { class: 'input', id, type, value, placeholder, maxlength: 500 });
  const checkout = inp('el-checkout', 'url', l.checkout, 'https://www.wapptv.tv/checkout/');
  const renew = inp('el-renew', 'url', l.renew, 'https://www.wapptv.tv/area-cliente/');
  const portal = inp('el-portal', 'url', l.portal, 'https://www.wapptv.tv/area-cliente/');
  const wa = inp('el-wa', 'tel', l.whatsapp, '+5585999999999');
  const save = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Salvar links dos e-mails');
  const f = (el, label, hint) => h('div', { class: 'field' }, h('label', { for: el.id }, label), el, h('span', { class: 'hint' }, hint));
  const form = h('form', { class: 'panel panel-pad form-grid' },
    h('div', {}, h('h3', {}, 'Links dos botões dos e-mails'),
      h('span', { class: 'muted' }, 'Valem só para os e-mails. Mudar os links ou botões do aplicativo não altera nada aqui.')),
    f(checkout, 'Botão "Assinar agora"', 'Usado nas mensagens de quem fez o teste.'),
    f(renew, 'Botão "Renovar agora"', 'Usado nos avisos de vencimento.'),
    f(portal, 'Botão do Portal do Cliente', 'Usado nos e-mails de compra e de teste liberado.'),
    f(wa, 'WhatsApp de suporte no rodapé', 'Vazio = o link do WhatsApp não aparece no e-mail.'),
    h('div', { class: 'btn-row' }, save));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); save.disabled = true;
    try {
      const r = await put('/email-links', { checkout: checkout.value.trim(), renew: renew.value.trim(), portal: portal.value.trim(), whatsapp: wa.value.trim() });
      checkout.value = r.checkout; renew.value = r.renew; portal.value = r.portal; wa.value = r.whatsapp;
      toast('Links dos e-mails salvos.');
    } catch (ex) { toast(ex.message, 'err'); } finally { save.disabled = false; }
  });
  return form;
}

export async function renderAutoMessages() {
  const wrap = h('div', { class: 'view' });
  wrap.replaceChildren(spinner());

  let cfg; let links; let status;
  try { [cfg, links, status] = await Promise.all([get('/automessages'), get('/email-links'), get('/email-status')]); }
  catch (e) { wrap.replaceChildren(errorBox(e.message)); return wrap; }

  // --- Envio por e-mail (Resend) ---
  const emailOn = h('input', { type: 'checkbox', id: 'email-on' }); emailOn.checked = !!cfg.emailEnabled;
  const senderMail = h('input', { class: 'input', type: 'email', placeholder: 'naoresponda@wapptv.tv', value: cfg.senderEmail || '' });
  const senderName = h('input', { class: 'input', placeholder: 'Wapp TV', value: cfg.senderName || 'Wapp TV' });
  const resendKey = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: cfg.hasResendKey ? '•••••••• (já configurada — digite para trocar)' : 're_xxxxxxxx (cole a chave do Resend)' });
  const playStore = h('input', { class: 'input', type: 'url', placeholder: 'https://play.google.com/store/apps/details?id=...', value: cfg.playStoreUrl || '' });
  const senderWa = h('input', { class: 'input', placeholder: '+55 85 9 9999-9999', value: cfg.senderWhatsapp || '' });
  const senderPurchase = h('input', { class: 'input', type: 'email', placeholder: 'contato@wapptv.tv', value: cfg.senderPurchase || 'contato@wapptv.tv' });
  const senderRenewal = h('input', { class: 'input', type: 'email', placeholder: 'assinaturas@wapptv.tv', value: cfg.senderRenewal || 'assinaturas@wapptv.tv' });
  const supportEmail = h('input', { class: 'input', type: 'email', placeholder: 'support@wapptv.tv', value: cfg.supportEmail || 'support@wapptv.tv' });

  // --- Teste de e-mail ---
  const testTo = h('input', { class: 'input', type: 'email', placeholder: 'seu@email.com' });
  const testBtn = h('button', { class: 'btn', type: 'button', onclick: async () => {
    if (!testTo.value.trim()) { toast('Digite um e-mail para o teste.', 'err'); return; }
    testBtn.disabled = true; testBtn.textContent = 'Enviando…';
    try { await post('/automessages/test', { to: testTo.value.trim() }); toast('E-mail de teste enviado! Confira a caixa de entrada (e o spam).'); }
    catch (e) { toast(e.message, 'err'); }
    finally { testBtn.disabled = false; testBtn.replaceChildren(icon('mail', 18), document.createTextNode(' Enviar teste')); }
  } }, icon('mail', 18), ' Enviar teste');

  // --- Etapas (as mensagens) ---
  const subtitleOf = (k) => k === 'welcome' ? 'Enviada na hora da compra'
    : k === 'renewed' ? 'Enviada quando o cliente renova'
    : k === 'after30' ? 'Promoção / reconquista' : 'Lembrete por tempo';
  const stageEls = cfg.stages.map((s) => {
    const enabled = h('input', { type: 'checkbox', id: `en-${s.key}` }); enabled.checked = s.enabled;
    const chEmail = h('input', { type: 'checkbox', id: `em-${s.key}` }); chEmail.checked = s.channels.includes('email');
    const chWa = h('input', { type: 'checkbox', id: `wa-${s.key}` }); chWa.checked = s.channels.includes('whatsapp');
    const subject = h('input', { class: 'input', maxlength: 160 }); subject.value = s.subject || '';
    const msg = h('textarea', { class: 'input', rows: '3' }); msg.value = s.message;
    return {
      key: s.key, enabled, chEmail, chWa, subject, msg,
      node: h('div', { class: 'panel panel-pad form-grid stage-card' },
        h('div', { class: 'stage-top' },
          h('div', {}, h('h3', {}, s.label), h('span', { class: 'muted' }, subtitleOf(s.key))),
          h('label', { class: 'check', for: `en-${s.key}` }, enabled, 'Ativo')),
        h('div', { class: 'field' }, h('label', {}, 'Assunto do e-mail'), subject),
        h('div', { class: 'field' }, h('label', {}, 'Mensagem'), msg),
        h('div', { class: 'stage-channels' },
          h('label', { class: 'check', for: `em-${s.key}` }, chEmail, 'Enviar por e-mail'),
          h('label', { class: 'check', for: `wa-${s.key}` }, chWa, 'Enviar por WhatsApp'))),
    };
  });

  const save = h('button', { class: 'btn btn-primary', onclick: async () => {
    save.disabled = true;
    try {
      const stages = {};
      for (const s of stageEls) {
        const channels = [];
        if (s.chEmail.checked) channels.push('email');
        if (s.chWa.checked) channels.push('whatsapp');
        stages[s.key] = { enabled: s.enabled.checked, channels, subject: s.subject.value, message: s.msg.value };
      }
      const body = {
        emailEnabled: emailOn.checked,
        senderEmail: senderMail.value.trim(), senderName: senderName.value.trim() || 'Wapp TV',
        senderPurchase: senderPurchase.value.trim(), senderRenewal: senderRenewal.value.trim(),
        supportEmail: supportEmail.value.trim(),
        playStoreUrl: playStore.value.trim(),
        senderWhatsapp: senderWa.value.trim(), stages,
      };
      if (resendKey.value.trim()) body.resendKey = resendKey.value.trim(); // só envia se digitou
      await put('/automessages', body);
      resendKey.value = '';
      toast('Mensagens automáticas salvas.');
    } catch (e) { toast(e.message, 'err'); }
    finally { save.disabled = false; }
  } }, icon('check', 18), 'Salvar tudo');

  wrap.replaceChildren(h('div', { class: 'form-grid' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Mensagens de renovação'),
      h('p', { class: 'muted' }, 'E-mails automáticos de vencimento, renovação e promoção. A mensagem de compra fica na aba "Mensagens de compra".'))),
    statusPanel(status),
    h('div', { class: 'note-box' }, 'Variáveis: {nome} · {dias} (quantos faltam) · {validade} (vencimento) · {usuario} · {senha} · {portal} · {renovar}. Elas são preenchidas no envio.'),

    h('div', { class: 'panel panel-pad form-grid' },
      h('div', { class: 'stage-top' },
        h('div', {}, h('h3', {}, 'Envio por e-mail (Resend)'), h('span', { class: 'muted' }, 'Guarde a chave aqui — ela fica criptografada e nunca reaparece.')),
        h('label', { class: 'check', for: 'email-on' }, emailOn, 'Ativar envio de e-mails')),
      h('div', { class: 'two-col' },
        h('div', { class: 'field' }, h('label', {}, 'E-mail remetente padrão (reserva)'), senderMail, h('span', { class: 'hint' }, 'Usado se algum dos remetentes abaixo ficar vazio. Precisa do domínio wapptv.tv verificado no Resend.')),
        h('div', { class: 'field' }, h('label', {}, 'Nome do remetente'), senderName)),
      h('div', { class: 'field' }, h('label', {}, 'Chave do Resend (API Key)'), resendKey),
      h('div', { class: 'field' }, h('label', {}, 'Link da Play Store (botão no e-mail de boas-vindas)'), playStore, h('span', { class: 'hint' }, 'Deixe vazio por enquanto — o botão usa uma busca por "Wapp TV" na Play Store até você colar o link oficial do app.')),
      h('div', { class: 'field' }, h('label', {}, 'Enviar e-mail de teste para'),
        h('div', { class: 'two-col' }, testTo, testBtn))),

    emailLinksPanel(links),

    h('div', { class: 'panel panel-pad form-grid' },
      h('div', { class: 'stage-top' }, h('div', {}, h('h3', {}, 'Remetentes dos e-mails'),
        h('span', { class: 'muted' }, 'Cada tipo de e-mail sai de um endereço. Todos precisam ser do domínio verificado (wapptv.tv).'))),
      h('div', { class: 'two-col' },
        h('div', { class: 'field' }, h('label', {}, 'Compra / entrega de acesso'), senderPurchase, h('span', { class: 'hint' }, 'E-mail de boas-vindas. Ex.: contato@wapptv.tv')),
        h('div', { class: 'field' }, h('label', {}, 'Renovação e expiração'), senderRenewal, h('span', { class: 'hint' }, 'Lembretes 7d/3d antes, renovação e 3d/7d/30d depois. Ex.: assinaturas@wapptv.tv'))),
      h('div', { class: 'field' }, h('label', {}, 'E-mail de suporte'), supportEmail, h('span', { class: 'hint' }, 'Aparece no e-mail de compra, no rodapé dos e-mails e como "responder para". Ex.: support@wapptv.tv'))),

    h('div', { class: 'panel panel-pad form-grid' },
      h('div', { class: 'field' }, h('label', {}, 'Número do WhatsApp (reserva, para depois)'), senderWa)),

    ...stageEls.map((s) => s.node),
    h('div', { class: 'btn-row' }, save)));

  return wrap;
}
