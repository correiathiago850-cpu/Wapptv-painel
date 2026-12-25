// Mensagens para quem fez SÓ o teste grátis (reconquista). Enviadas automaticamente:
// 1h antes de acabar, ao acabar, 24h depois e 7 dias depois — com um cupom pro cliente usar.
import { h, spinner, errorBox, toast, confirmModal } from '../ui.js';
import { get, put, post } from '../api.js';

export async function renderTrialMessages() {
  const wrap = h('div', { class: 'view' });
  wrap.replaceChildren(spinner());

  let cfg; let coupons = [];
  try {
    cfg = await get('/trial-messages');
    try { const c = await get('/coupons'); coupons = (c.items || []).filter((x) => x.active); } catch { coupons = []; }
  } catch (e) { wrap.replaceChildren(errorBox(e.message)); return wrap; }

  const enabled = h('input', { type: 'checkbox' }); enabled.checked = cfg.enabled === true;

  // Cupom: escolhido de uma LISTA dos cupons ativos (aba "Cupons"). O painel liga o
  // e-mail ao cupom pelo CÓDIGO escolhido aqui — tem que ser um cupom que existe lá.
  const discTxt = (c) => (c.type === 'percent' ? `${c.value}% OFF` : `R$ ${(c.value / 100).toFixed(2).replace('.', ',')} OFF`);
  const couponSelect = (value) => {
    const sel = h('select', { class: 'input' }, h('option', { value: '' }, '— Sem cupom —'),
      ...coupons.map((c) => h('option', { value: c.code }, `${c.code} · ${discTxt(c)}`)));
    // Cupom apagado ou inativo: mostra assim mesmo, para ficar claro.
    if (value && !coupons.some((c) => c.code === value)) sel.append(h('option', { value }, `${value} · (não encontrado em Cupons)`));
    sel.value = value || '';
    return sel;
  };

  // Campos por etapa
  const stageEls = (cfg.stages || []).map((st) => {
    const on = h('input', { type: 'checkbox' }); on.checked = st.enabled !== false;
    const subject = h('input', { class: 'input', placeholder: 'Assunto', value: st.subject || '' });
    const message = h('textarea', { class: 'input', rows: '4', style: 'font-family:inherit;line-height:1.5' });
    message.value = st.message || '';
    const coupon = couponSelect(st.coupon);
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
      h('div', { class: 'field' }, h('label', {}, 'Cupom desta mensagem'), coupon),
      testBtn);
    return { key: st.key, on, subject, message, coupon, box };
  });

  // Convite para indicar (24h depois do teste ou da ativação)
  const invOn = h('input', { type: 'checkbox' }); invOn.checked = cfg.invite.enabled;
  const invSubject = h('input', { class: 'input', value: cfg.invite.subject });
  const invMsg = h('textarea', { class: 'input', rows: '8', style: 'font-family:inherit;line-height:1.5' }); invMsg.value = cfg.invite.message;
  const invite = h('div', { class: 'panel panel-pad form-grid', style: 'margin-top:10px' },
    h('label', { class: 'switch' }, invOn, h('span', {}, 'Convite para indicar e ganhar dinheiro')),
    h('span', { class: 'hint' }, 'Enviado uma vez por pessoa, 24 horas depois do teste ou da ativação. O botão abre o Portal do Colaborador, onde o cliente entra com o mesmo acesso do aplicativo.'),
    h('div', { class: 'field' }, h('label', {}, 'Assunto'), invSubject),
    h('div', { class: 'field' }, h('label', {}, 'Mensagem'), invMsg, h('span', { class: 'hint' }, 'Variáveis: {nome} · {usuario} · {minimo} e {maximo} (comissões da aba Indicações)')),
    h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => {
      const to = prompt('Enviar o convite de teste para qual e-mail?');
      if (!to) return;
      try { await post('/trial-messages/test', { to, stage: 'invite' }); toast('E-mail de teste enviado!'); } catch (e) { toast(e.message, 'err'); }
    } }, 'Enviar teste'));

  // Quem fez o teste há mais de 7 dias não recebe sozinho: o dono decide enviar.
  const catchBtn = h('button', { class: 'btn', type: 'button', onclick: async () => {
    if (!(await confirmModal('Enviar cupom', `Enviar agora o e-mail do cupom para até ${Math.min(60, cfg.catchup)} pessoas que fizeram o teste e não assinaram?`, { confirmLabel: 'Enviar' }))) return;
    catchBtn.disabled = true; catchBtn.textContent = 'Enviando…';
    try {
      const r = await post('/trial-messages/catchup', {}); cfg.catchup = r.left;
      toast(`${r.sent} enviados.${r.failed ? ` Parou: ${r.failed}` : ''}`, r.failed ? 'err' : undefined);
    } catch (e) { toast(e.message, 'err'); }
    catchTxt.textContent = catchText(); catchBtn.disabled = !cfg.catchup; catchBtn.textContent = 'Enviar cupom agora';
  } }, 'Enviar cupom agora');
  const catchText = () => (cfg.catchup ? `${cfg.catchup} pessoas fizeram o teste há mais de 7 dias, não assinaram e ainda não receberam o cupom do 7º dia. O prazo de cada uma começa no envio. São até 60 por vez.` : 'Ninguém pendente: todos que fizeram o teste há mais de 7 dias já receberam o cupom ou assinaram.');
  const catchTxt = h('p', { class: 'muted' }, catchText()); catchBtn.disabled = !cfg.catchup;
  const catchup = h('div', { class: 'panel panel-pad form-grid' }, h('h3', {}, 'Quem fez o teste antes'), catchTxt, h('div', { class: 'btn-row' }, catchBtn));

  const saveBtn = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    saveBtn.disabled = true; saveBtn.textContent = 'Salvando…';
    try {
      const stages = {};
      stageEls.forEach((s) => { stages[s.key] = { enabled: s.on.checked, subject: s.subject.value.trim(), message: s.message.value, coupon: s.coupon.value }; });
      await put('/trial-messages', { enabled: enabled.checked, stages, invite: { enabled: invOn.checked, subject: invSubject.value.trim(), message: invMsg.value } });
      toast('Mensagens de teste salvas!');
    } catch (e) { toast(e.message, 'err'); }
    finally { saveBtn.disabled = false; saveBtn.textContent = 'Salvar'; }
  } }, 'Salvar');

  const legend = h('div', { class: 'panel panel-pad', style: 'font-size:.9rem;line-height:1.7' },
    h('b', {}, 'Variáveis que você pode usar no texto:'),
    h('ul', { style: 'margin:8px 0 0;padding-left:18px' },
      h('li', {}, h('code', {}, '{nome}'), ' — nome do cliente'),
      h('li', {}, h('code', {}, '{cupom}'), ' — o código do cupom daquela mensagem'),
      h('li', {}, h('code', {}, '{desconto}'), ' e ', h('code', {}, '{validade}'), ' — valor do desconto e até quando vale para o cliente')));

  wrap.replaceChildren(
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Mensagens de teste'),
      h('p', { class: 'muted' }, 'E-mails automáticos para quem fez só o teste grátis, pra convencer a assinar. O teste dura 4h.'))),

    h('div', { class: 'panel panel-pad form-grid' },
      h('label', { class: 'switch' }, enabled, h('span', {}, 'Ativar e-mails de reconquista do teste')),
      h('span', { class: 'hint' }, 'Cada mensagem abaixo tem o seu próprio cupom, criado na aba "Cupons". Depois de mudar, toque em Salvar.'),
      saveBtn),

    legend,

    h('div', {}, h('h3', { style: 'margin:16px 0 0' }, 'As 4 mensagens'), ...stageEls.map((s) => s.box)),
    catchup,
    h('div', {}, h('h3', { style: 'margin:16px 0 0' }, 'Indique e ganhe'), invite),
  );
  return wrap;
}
