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
// Tempo restante em formato amigável a partir dos dias (ex.: "1 mês e 3 dias").
const restante = (days) => {
  if (days == null) return '';
  const d = Math.abs(days);
  if (d >= 30) { const m = Math.floor(d / 30); const r = d % 30; return `${m} ${m > 1 ? 'meses' : 'mês'}${r ? ` e ${r} ${r > 1 ? 'dias' : 'dia'}` : ''}`; }
  return `${d} ${d > 1 ? 'dias' : 'dia'}`;
};
const fill = (tpl, c, links = {}) => tpl
  .replace(/\{nome\}/g, firstName(c.name))
  .replace(/\{dias\}/g, c.daysLeft == null ? '' : String(Math.abs(c.daysLeft)))
  .replace(/\{restante\}/g, restante(c.daysLeft))
  .replace(/\{(data|vencimento|expiracao|expiração)\}/g, c.expDate ? fmtDate(c.expDate) : '')
  .replace(/\{(ativacao|ativação)\}/g, c.createdAt ? fmtDate(c.createdAt) : '')
  .replace(/\{plano\}/g, c.planName || 'Pacote Wapp TV')
  .replace(/\{usuario\}/g, c.username || '')
  .replace(/\{(portal|area)\}/g, links.portal || '')
  .replace(/\{(renovar|link)\}/g, links.renovar || links.portal || '');

export async function renderMessages() {
  const wrap = h('div', { class: 'view' });

  // Links usados nas variáveis {portal} (área do cliente) e {renovar} (pagamento).
  const links = { portal: `${location.origin}/`, renovar: `${location.origin}/` };
  try {
    const s = (await get('/settings')).settings || {};
    links.portal = s.site_url || `${location.origin}/`;
    links.renovar = s.renew_url || s.site_url || `${location.origin}/`;
  } catch { /* usa os padrões */ }

  const seg = h('select', { class: 'input' }, SEGMENTS.map(([v, l]) => h('option', { value: v }, l)));
  seg.value = 'expired';
  const from = h('input', { class: 'input', type: 'date' });
  const to = h('input', { class: 'input', type: 'date' });
  const dateRow = h('div', { class: 'field' },
    h('label', {}, 'Período de vencimento (opcional)'),
    h('div', { class: 'form-grid two' },
      h('div', { class: 'field' }, h('span', { class: 'hint' }, 'De'), from),
      h('div', { class: 'field' }, h('span', { class: 'hint' }, 'Até'), to)),
    h('span', { class: 'hint' }, 'Deixe em branco para todos. Ex.: para quem venceu em novembro, escolha de 01/11 até 30/11.'));
  const msg = h('textarea', { class: 'input', rows: '4' }); msg.value = DEFAULT_MSG;
  const result = h('div', {});

  const load = async () => {
    result.replaceChildren(spinner());
    let data;
    const qs = new URLSearchParams({ view: seg.value });
    if (from.value) qs.set('from', from.value);
    if (to.value) qs.set('to', to.value);
    try { data = await get(`/broadcast?${qs}`); }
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
      const waHref = waNum ? `https://wa.me/${waNum}?text=${encodeURIComponent(fill(msg.value, c, links))}` : null;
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
    h('div', { class: 'note-box' },
      h('strong', {}, 'Manual × Automático: '),
      'Aqui é o envio ', h('strong', {}, 'manual'), ' (você dispara a promoção para o grupo que quiser, quando quiser). As mensagens de ',
      h('strong', {}, 'cobrança e renovação'), ' que saem sozinhas ficam na aba ', h('strong', {}, '“Mensagens automáticas”'), '.'),
    h('div', { class: 'panel panel-pad form-grid' },
      h('div', { class: 'field' }, h('label', {}, 'Grupo de clientes'), seg),
      dateRow,
      h('div', { class: 'field' }, h('label', {}, 'Mensagem'), msg,
        h('span', { class: 'hint' }, 'Variáveis: {nome} · {dias} · {restante} (ex.: “1 mês e 3 dias”) · {data} (vencimento) · {ativacao} · {plano} · {usuario} · {portal} (área do cliente) · {renovar} (link de renovação).')),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn btn-primary', onclick: load }, icon('megaphone', 18), 'Carregar clientes'))),
    result);

  return wrap;
}
