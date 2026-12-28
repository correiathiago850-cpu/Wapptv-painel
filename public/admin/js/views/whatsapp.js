// WhatsApp automático (API oficial da Meta): ligação, envios, limite por dia e respostas das pessoas.
import { h, icon, toast, modal, spinner, errorBox, empty, copyText, fmtInt, fmtDateTime } from '../ui.js';
import { get, post, put } from '../api.js';

const ST = { queued: ['Na fila', 'expiring'], sending: ['Enviando', 'expiring'], sent: ['Enviada', ''], delivered: ['Entregue', 'active'], read: ['Lida', 'active'], failed: ['Falhou', 'expired'], skipped: ['Não enviada', ''] };
const TPL = { APPROVED: ['Aprovado', 'active'], PENDING: ['Em análise', 'expiring'], REJECTED: ['Recusado', 'expired'], PAUSED: ['Pausado', 'expired'], DISABLED: ['Desativado', 'expired'] };
const pill = ([t, c]) => h('span', { class: `pill ${c}`, style: 'flex:none' }, t);
const f = (label, el, hint) => h('div', { class: 'field' }, h('label', {}, label), el, hint ? h('span', { class: 'hint' }, hint) : null);
const wrap = 'white-space:normal;overflow-wrap:anywhere';

export async function renderWhatsapp() {
  const box = h('div', { class: 'form-grid' });
  const load = async () => { try { draw(await get('/whatsapp')); } catch (e) { box.replaceChildren(errorBox(e.message)); } };
  const act = (btn, fn, done) => async () => { btn.disabled = true; try { await fn(); toast(done); await load(); } catch (e) { toast(e.message, 'err'); await load(); } finally { btn.disabled = false; } };
  const button = (label, fn, done, cls = 'btn') => { const b = h('button', { class: cls, type: 'button' }, label); b.onclick = act(b, fn, done); return b; };
  const copyRow = (label, value) => f(label, h('div', { style: 'display:flex;gap:8px' }, h('input', { class: 'input', readonly: true, value, style: 'min-width:0' }), h('button', { class: 'btn', type: 'button', 'aria-label': `Copiar ${label}`, onclick: () => copyText(value) }, icon('copy', 18))));

  function draw(d) {
    const ready = d.hasToken && d.phoneId; const okT = d.templates.filter((t) => t.status === 'APPROVED').length;
    const steps = [[d.hasToken && d.phoneId, 'Chave e ID do número preenchidos'], [Boolean(d.number), 'Ligação com a Meta conferida'], [d.hasSecret, 'Chave secreta preenchida (para receber as respostas)'], [okT === d.templates.length, 'Modelos aprovados pela Meta'], [d.enabled, 'Envio automático ligado']];
    const sw = (key, title, hint) => { const c = h('input', { type: 'checkbox', style: 'flex:none;width:20px;height:20px' }); c.checked = d[key]; c.onchange = async () => { c.disabled = true; try { await put('/whatsapp', { [key]: c.checked }); toast('Salvo.'); } catch (e) { toast(e.message, 'err'); } load(); }; return h('label', { class: 'row', style: 'display:flex;gap:12px;justify-content:flex-start;cursor:pointer' }, c, h('div', { class: 'who', style: 'flex:1 1 0;min-width:0;margin-right:auto;text-align:left' }, h('strong', {}, title), h('span', { style: wrap }, hint))); };

    const status = h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, d.enabled ? 'Ligado' : 'Desligado'), pill(d.enabled ? ['Ligado', 'active'] : ['Desligado', ''])),
      h('div', { style: 'padding:0 14px 12px' }, d.problem ? h('div', { class: 'error-box' }, d.problem) : null,
        h('p', { style: 'margin:8px 0' }, h('strong', {}, `${fmtInt(d.usedToday)} de ${fmtInt(d.perDay)}`), ' mensagens usadas hoje', d.number ? ` · número ${d.number}` : ''),
        h('ul', { style: 'list-style:none;margin:0;padding:0;line-height:1.9' }, steps.map(([ok, t]) => h('li', {}, ok ? '✅ ' : '⬜ ', t)))),
      h('div', { class: 'rows' }, sw('enabled', 'Envio automático', 'Envia só entre 8h e 22h, para quem marcou "Aceito receber ajuda e avisos no WhatsApp" no teste ou na compra.'),
        d.templates.map((t) => sw(t.key, t.label, `${t.when}.`))));

    const cap = h('input', { class: 'input', type: 'number', min: 1, max: 100, value: d.perDay, inputmode: 'numeric' });
    const token = h('input', { class: 'input', type: 'password', autocomplete: 'off', placeholder: d.hasToken ? 'Já salva. Cole outra só para trocar.' : 'Cole a chave aqui' });
    const secret = h('input', { class: 'input', type: 'password', autocomplete: 'off', placeholder: d.hasSecret ? 'Já salva. Cole outra só para trocar.' : 'Cole aqui' });
    const phoneId = h('input', { class: 'input', inputmode: 'numeric', value: d.phoneId }); const waba = h('input', { class: 'input', inputmode: 'numeric', value: d.wabaId });
    const pin = h('input', { class: 'input', inputmode: 'numeric', maxlength: 6, autocomplete: 'off' });
    const conf = h('details', { class: 'panel panel-pad', open: !ready }, h('summary', { style: 'cursor:pointer;font-weight:700' }, 'Ligação com a Meta'),
      h('div', { class: 'form-grid', style: 'margin-top:12px' },
        h('ol', { style: 'margin:0;padding-left:20px;line-height:1.6' }, h('li', {}, 'Entre em developers.facebook.com, crie um aplicativo e adicione o WhatsApp.'), h('li', {}, 'Em "Configuração da API", escolha o número de teste e cadastre o seu WhatsApp como destinatário.'), h('li', {}, 'Copie os dados de lá para os campos abaixo.')),
        f('Chave de acesso (token)', token, 'A chave temporária vence rápido. Para deixar funcionando, use a chave permanente de um "usuário do sistema".'), f('ID do número de telefone', phoneId, 'É um código da Meta, não é o seu número.'), f('ID da conta do WhatsApp Business', waba), f('Chave secreta do aplicativo', secret, 'Fica em Configurações do app → Básico. Serve para receber as respostas.'), f('Máximo de mensagens por dia', cap),
        button('Salvar e conferir', async () => { await put('/whatsapp', { token: token.value, appSecret: secret.value, phoneId: phoneId.value, wabaId: waba.value, perDay: Number(cap.value) }); if ((token.value || d.hasToken) && phoneId.value) await post('/whatsapp/check', {}); }, 'Salvo e conferido.', 'btn btn-primary'),
        ...(ready ? [h('h3', { style: 'margin:10px 0 0' }, 'Usar um número seu'), h('p', { class: 'muted', style: 'margin:0' }, 'Só para número próprio, já confirmado na Meta. O número de teste não precisa.'), f('PIN de 6 números', pin, 'Crie um PIN e anote: a Meta pede ele se você trocar de sistema.'), button('Ativar meu número', () => post('/whatsapp/register', { pin: pin.value }), 'Número ativado.')] : []),
        h('h3', { style: 'margin:10px 0 0' }, 'Para receber as respostas'), h('p', { class: 'muted', style: 'margin:0' }, 'Na Meta, em WhatsApp → Configuração → Webhook, cole os dois campos e assine o item "messages".'), copyRow('URL de retorno', d.webhookUrl), copyRow('Token de verificação', d.verify)));

    const tpl = h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Mensagens')),
      h('div', { class: 'rows' }, d.templates.map((t) => h('div', { class: 'row', style: 'align-items:flex-start;gap:10px' }, h('div', { class: 'who', style: 'flex:1' }, h('strong', {}, t.label), h('span', { style: wrap }, t.text), t.category === 'MARKETING' ? h('span', { style: wrap }, 'A Meta classificou como promoção: custa mais por mensagem.') : null), pill(TPL[t.status] || [t.status || 'Não criado', ''])))),
      ready && d.wabaId ? h('div', { style: 'padding:12px 14px', class: 'btn-row' }, d.templates.some((t) => !t.status) ? button('Criar na Meta', () => post('/whatsapp/templates', {}), 'Enviados para análise da Meta.', 'btn btn-primary btn-sm') : null, button('Atualizar situação', () => post('/whatsapp/check', {}), 'Atualizado.', 'btn btn-sm')) : null);

    const to = h('input', { class: 'input', inputmode: 'tel', placeholder: 'Seu WhatsApp com DDD' });
    const kind = h('select', { class: 'input' }, h('option', { value: '' }, 'Modelo de teste da Meta (em inglês)'), d.templates.filter((t) => t.status === 'APPROVED').map((t) => h('option', { value: t.key }, t.label)));
    const test = ready ? h('section', { class: 'panel panel-pad form-grid' }, h('h2', { style: 'margin:0' }, 'Enviar um teste'), f('Para', to), f('Mensagem', kind), button('Enviar teste', () => post('/whatsapp/test', { phone: to.value, kind: kind.value }), 'Enviado. Confira seu WhatsApp.', 'btn btn-primary')) : null;

    const chats = h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Respostas das pessoas')),
      d.chats.length ? h('div', { class: 'rows' }, d.chats.map((c) => h('button', { class: 'row', type: 'button', style: 'width:100%;text-align:left;background:none;border-left:0;border-right:0;color:inherit;font:inherit;cursor:pointer', onclick: () => openChat(c, load) }, h('div', { class: 'who', style: 'flex:1' }, h('strong', {}, c.name || `+${c.phone}`), h('span', { style: wrap }, `${c.dir === 'out' ? 'Você: ' : ''}${String(c.body || '').slice(0, 90)}`), h('span', {}, fmtDateTime(c.at))), c.unread ? pill([`${c.unread} nova${c.unread > 1 ? 's' : ''}`, 'active']) : null))) : h('p', { class: 'muted', style: 'padding:0 14px 14px' }, 'Ninguém respondeu ainda.'));

    const sent = h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Últimos envios')),
      d.recent.length ? h('div', { class: 'rows' }, d.recent.map((m) => h('div', { class: 'row', style: 'align-items:flex-start;gap:10px' }, h('div', { class: 'who', style: 'flex:1' }, h('strong', {}, m.name || `+${m.phone}`), h('span', { style: wrap }, m.body), h('span', { style: wrap }, m.sentAt ? fmtDateTime(m.sentAt) : m.status === 'queued' ? `Sai a partir de ${fmtDateTime(m.dueAt)}` : fmtDateTime(m.at)), m.error ? h('span', { style: wrap }, m.error) : null), pill(ST[m.status] || [m.status, ''])))) : h('p', { class: 'muted', style: 'padding:0 14px 14px' }, 'Nenhuma mensagem enviada ainda.'));
    box.replaceChildren(...[h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'WhatsApp automático'), h('p', { class: 'muted' }, 'Usa a API oficial da Meta. O sistema nunca passa do limite por dia que você definir.'))), status, conf, tpl, test, chats, sent].filter(Boolean));
  }
  await load();
  return box;
}

async function openChat(c, reload) {
  const body = h('div', { class: 'form-grid' }, spinner()); modal(c.name || `+${c.phone}`, body);
  const show = async () => {
    const d = await get(`/whatsapp/chat/${encodeURIComponent(c.key)}`);
    const list = h('div', { style: 'display:flex;flex-direction:column;gap:8px;max-height:50vh;overflow:auto' }, d.items.map((m) => h('div', { style: `max-width:85%;padding:8px 12px;border-radius:12px;white-space:pre-wrap;overflow-wrap:anywhere;${m.dir === 'out' ? 'align-self:flex-end;background:rgba(34,197,94,.18)' : 'align-self:flex-start;background:rgba(127,127,127,.16)'}` }, m.body, h('div', { class: 'muted', style: 'font-size:.75rem;margin-top:3px' }, `${fmtDateTime(m.at)}${m.dir === 'out' ? ` · ${(ST[m.status] || [m.status])[0]}` : ''}`))));
    const t = h('textarea', { class: 'input', rows: '3', maxlength: 4000, placeholder: 'Escreva sua resposta', style: 'font-family:inherit' });
    const b = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => { b.disabled = true; try { await post(`/whatsapp/chat/${encodeURIComponent(c.key)}`, { text: t.value }); await show(); } catch (e) { toast(e.message, 'err'); b.disabled = false; } } }, 'Responder');
    body.replaceChildren(...[list, d.stopped ? h('p', { class: 'note-box' }, 'Esta pessoa pediu para não receber mais mensagens automáticas.') : null, ...(d.canReply ? [t, b] : [h('p', { class: 'note-box' }, 'Passaram 24 horas da última mensagem dela. Pela regra da Meta, chame pelo seu WhatsApp normal.'), h('a', { class: 'btn btn-block', href: `https://wa.me/${c.phone}`, target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp', 18), 'Abrir no WhatsApp')])].filter(Boolean));
    list.scrollTop = list.scrollHeight; reload();
  };
  try { await show(); } catch (e) { body.replaceChildren(errorBox(e.message)); }
}
