// Mensagens automáticas: régua de cobrança/renovação (configuração no painel).
// O envio real (e-mail/WhatsApp) é ligado depois; aqui o admin edita tudo.
import { h, icon, spinner, errorBox, toast } from '../ui.js';
import { get, put } from '../api.js';

export async function renderAutoMessages() {
  const wrap = h('div', { class: 'view' });
  wrap.replaceChildren(spinner());

  let cfg;
  try { cfg = await get('/automessages'); }
  catch (e) { wrap.replaceChildren(errorBox(e.message)); return wrap; }

  // Config global (número reserva, e-mail remetente, limites de envio)
  const senderWa = h('input', { class: 'input', placeholder: '+55 85 9 9999-9999', value: cfg.senderWhatsapp || '' });
  const senderMail = h('input', { class: 'input', type: 'email', placeholder: 'nao-responda@seudominio.com', value: cfg.senderEmail || '' });
  const perMin = h('input', { class: 'input', type: 'number', min: 1, max: 300, value: cfg.throttlePerMinute });
  const secs = h('input', { class: 'input', type: 'number', min: 1, max: 120, value: cfg.throttleSeconds });

  // Estágios (as 7 mensagens)
  const stageEls = cfg.stages.map((s) => {
    const enabled = h('input', { type: 'checkbox', id: `en-${s.key}` }); enabled.checked = s.enabled;
    const chEmail = h('input', { type: 'checkbox', id: `em-${s.key}` }); chEmail.checked = s.channels.includes('email');
    const chWa = h('input', { type: 'checkbox', id: `wa-${s.key}` }); chWa.checked = s.channels.includes('whatsapp');
    const msg = h('textarea', { class: 'input', rows: '3' }); msg.value = s.message;
    return {
      key: s.key, enabled, chEmail, chWa, msg,
      node: h('div', { class: 'panel panel-pad form-grid stage-card' },
        h('div', { class: 'stage-top' },
          h('div', {}, h('h3', {}, s.label), h('span', { class: 'muted' }, s.key === 'after30' ? 'Mensagem de promoção / reconquista' : 'Lembrete de renovação')),
          h('label', { class: 'check', for: `en-${s.key}` }, enabled, 'Ativo')),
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
        stages[s.key] = { enabled: s.enabled.checked, channels, message: s.msg.value };
      }
      await put('/automessages', {
        senderWhatsapp: senderWa.value.trim(), senderEmail: senderMail.value.trim(),
        throttlePerMinute: Number(perMin.value) || 30, throttleSeconds: Number(secs.value) || 2, stages,
      });
      toast('Mensagens automáticas salvas.');
    } catch (e) { toast(e.message, 'err'); }
    finally { save.disabled = false; }
  } }, icon('check', 18), 'Salvar tudo');

  wrap.replaceChildren(h('div', { class: 'form-grid' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Mensagens automáticas'),
      h('p', { class: 'muted' }, 'Régua que avisa o cliente perto de vencer e depois de vencer. Edite os textos; o envio por e-mail/WhatsApp é ligado em seguida.'))),
    h('div', { class: 'note-box' }, 'Variáveis: {nome} · {dias} · {restante} · {data} (vencimento) · {ativacao} · {plano} · {usuario} · {portal} · {renovar}. O envio automático por e-mail e WhatsApp entra depois (serviço de e-mail e número reserva) — aí as variáveis são preenchidas no envio.'),
    h('div', { class: 'panel panel-pad form-grid' },
      h('h3', {}, 'Envio'),
      h('div', { class: 'two-col' },
        h('div', { class: 'field' }, h('label', {}, 'Número do WhatsApp (reserva)'), senderWa),
        h('div', { class: 'field' }, h('label', {}, 'E-mail remetente'), senderMail)),
      h('div', { class: 'two-col' },
        h('div', { class: 'field' }, h('label', {}, 'Máximo por minuto'), perMin),
        h('div', { class: 'field' }, h('label', {}, 'Intervalo entre mensagens (segundos)'), secs)),
      h('span', { class: 'hint' }, 'Limites para o WhatsApp não bloquear (ex.: 30 por minuto, 1 a cada 2 segundos).')),
    ...stageEls.map((s) => s.node),
    h('div', { class: 'btn-row' }, save)));

  return wrap;
}
