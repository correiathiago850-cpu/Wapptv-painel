// Promoções / mensagens: escolhe um grupo e envia por WhatsApp (semi-automático) ou e-mail.
import { h, icon, spinner, errorBox, empty, toast, fmtDate } from '../ui.js';
import { get } from '../api.js';

const SEGMENTS = [
  ['expired', 'Vencidos (não renovaram)'],
  ['expiring7', 'Vencendo em 7 dias'],
  ['expiring48', 'Vencendo em 48h'],
  ['active', 'Ativos'],
  ['trial', 'Contas de teste'],
  ['all', 'Todos os clientes'],
];

const DEFAULT_MSG = 'Olá {nome}! Tudo bem? Sua assinatura Wapp TV está prestes a vencer. Renove agora e não fique sem seus canais e filmes. Qualquer dúvida, é só chamar! 📺';
const onlyDigits = (s) => String(s || '').replace(/\D/g, '');
const firstName = (n) => String(n || '').trim().split(' ')[0] || 'cliente';
const fill = (tpl, c) => tpl.replace(/\{nome\}/g, firstName(c.name)).replace(/\{dias\}/g, c.daysLeft == null ? '' : String(Math.abs(c.daysLeft)));

export async function renderMessages() {
  const wrap = h('div', { class: 'view' });

  const seg = h('select', { class: 'input' }, SEGMENTS.map(([v, l]) => h('option', { value: v }, l)));
  seg.value = 'expired';
  const msg = h('textarea', { class: 'input', rows: '4' }); msg.value = DEFAULT_MSG;
  const result = h('div', {});

  const load = async () => {
    result.replaceChildren(spinner());
    let data;
    try { data = await get(`/broadcast?view=${encodeURIComponent(seg.value)}`); }
    catch (e) { result.replaceChildren(errorBox(e.message)); return; }
    if (!data.items.length) { result.replaceChildren(empty('Nenhum cliente neste grupo.')); return; }

    const head = h('div', { class: 'msg-counts' },
      h('span', { class: 'pill' }, `${data.total} cliente(s)`),
      h('span', { class: 'pill' }, `${data.withWhatsapp} com WhatsApp`),
      h('span', { class: 'pill' }, `${data.withEmail} com e-mail`));

    const note = h('div', { class: 'note-box' },
      'Envie em pequenos lotes (ex.: 20 a 30 por vez, com intervalos) para o WhatsApp não bloquear. Clique em "Enviar" em cada cliente — abre a conversa com a mensagem pronta.');

    const rows = data.items.map((c) => {
      const waNum = onlyDigits(c.whatsapp);
      const waHref = waNum ? `https://wa.me/${waNum}?text=${encodeURIComponent(fill(msg.value, c))}` : null;
      return h('div', { class: 'msg-row' },
        h('div', { class: 'msg-who' },
          h('strong', {}, c.name), h('span', { class: 'muted' }, c.whatsapp || 'sem WhatsApp'),
          c.expDate ? h('span', { class: 'muted' }, `vence ${fmtDate(c.expDate)}`) : null),
        h('div', { class: 'btn-row' },
          waHref
            ? h('a', { class: 'btn btn-sm btn-primary', href: waHref, target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp', 16), 'Enviar')
            : h('span', { class: 'muted' }, '—')));
    });

    result.replaceChildren(head, note, h('div', { class: 'msg-list' }, ...rows));
  };

  wrap.replaceChildren(
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Promoções e mensagens'),
      h('p', { class: 'muted' }, 'Escolha um grupo de clientes e envie uma mensagem por WhatsApp (um a um, sem risco de bloqueio).'))),
    h('div', { class: 'panel panel-pad form-grid' },
      h('div', { class: 'field' }, h('label', {}, 'Grupo de clientes'), seg),
      h('div', { class: 'field' }, h('label', {}, 'Mensagem'), msg,
        h('span', { class: 'hint' }, 'Use {nome} para o nome do cliente e {dias} para os dias (de vencimento).')),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn btn-primary', onclick: load }, icon('megaphone', 18), 'Carregar clientes'))),
    result);

  return wrap;
}
