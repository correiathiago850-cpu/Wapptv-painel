// Mensagens para quem fez SÓ o teste grátis (reconquista). Enviadas automaticamente:
// 1h antes de acabar, ao acabar, 24h depois e 7 dias depois — com um cupom pro cliente usar.
import { h, icon, spinner, errorBox, toast } from '../ui.js';
import { get, put, post } from '../api.js';

export async function renderTrialMessages() {
  const wrap = h('div', { class: 'view' });
  wrap.replaceChildren(spinner());

  let cfg;
  try { cfg = await get('/trial-messages'); }
  catch (e) { wrap.replaceChildren(errorBox(e.message)); return wrap; }

  const enabled = h('input', { type: 'checkbox' }); enabled.checked = cfg.enabled === true;
  const promo = h('input', { class: 'input', placeholder: 'Ex.: VOLTA10', value: cfg.promoCode || '' });

  // Campos por etapa
  const stageEls = (cfg.stages || []).map((st) => {
    const on = h('input', { type: 'checkbox' }); on.checked = st.enabled !== false;
    const subject = h('input', { class: 'input', placeholder: 'Assunto', value: st.subject || '' });
    const message = h('textarea', { class: 'input', rows: '4', style: 'font-family:inherit;line-height:1.5' });
    message.value = st.message || '';
    const testBtn = h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => {
      const to = prompt('Enviar teste desta etapa para qual e-mail?');
      if (!to) return;
      try { await post('/trial-messages/test', { to, stage: st.key }); toast('E-mail de teste enviado!'); }
      catch (e) { toast(e.message, 'err'); }
    } }, 'Enviar teste');
    const box = h('div', { class: 'panel panel-pad form-grid', style: 'margin-top:10px' },
      h('label', { class: 'switch' }, on, h('span', {}, st.label)),
      h('div', { class: 'field' }, h('label', {}, 'Assunto'), subject),
      h('div', { class: 'field' }, h('label', {}, 'Mensagem'), message),
      testBtn);
    return { key: st.key, on, subject, message, box };
  });

  const saveBtn = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    saveBtn.disabled = true; saveBtn.textContent = 'Salvando…';
    try {
      const stages = {};
      stageEls.forEach((s) => { stages[s.key] = { enabled: s.on.checked, subject: s.subject.value.trim(), message: s.message.value }; });
      await put('/trial-messages', { enabled: enabled.checked, promoCode: promo.value.trim(), stages });
      toast('Mensagens de teste salvas!');
    } catch (e) { toast(e.message, 'err'); }
    finally { saveBtn.disabled = false; saveBtn.textContent = 'Salvar'; }
  } }, 'Salvar');

  const legend = h('div', { class: 'panel panel-pad', style: 'font-size:.9rem;line-height:1.7' },
    h('b', {}, 'Variáveis que você pode usar no texto:'),
    h('ul', { style: 'margin:8px 0 0;padding-left:18px' },
      h('li', {}, h('code', {}, '{nome}'), ' — nome do cliente'),
      h('li', {}, h('code', {}, '{cupom}'), ' — o código de desconto que você definir acima')));

  wrap.replaceChildren(
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Mensagens de teste'),
      h('p', { class: 'muted' }, 'E-mails automáticos para quem fez só o teste grátis, pra convencer a assinar. O teste dura 4h.'))),

    h('div', { class: 'panel panel-pad form-grid' },
      h('label', { class: 'switch' }, enabled, h('span', {}, 'Ativar e-mails de reconquista do teste')),
      h('div', { class: 'field' }, h('label', {}, 'Código de desconto (cupom)'), promo,
        h('span', { class: 'hint' }, 'Crie o cupom na aba "Cupons" e coloque o mesmo código aqui. Ele entra nos e-mails como {cupom}.')),
      saveBtn),

    legend,

    h('div', {}, h('h3', { style: 'margin:16px 0 0' }, 'As 4 mensagens'), ...stageEls.map((s) => s.box)),
  );
  return wrap;
}
