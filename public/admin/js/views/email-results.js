// Resultado dos e-mails: quem pagou depois de receber um e-mail automático.
import { h, fmtInt, fmtMoney, fmtDateTime, empty } from '../ui.js';
import { get } from '../api.js';

const PERIODS = [[7, '7 dias'], [30, '30 dias'], [90, '90 dias'], [0, 'Tudo']];
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');

export async function renderEmailResults({ query, navigate }) {
  const days = PERIODS.some(([d]) => String(d) === query.dias) ? Number(query.dias) : 30;
  const d = await get(`/email-conversions?days=${days}`);
  const go = (dias) => navigate(`#/emails-resultado?dias=${dias}`);
  const times = (n) => `${fmtInt(n)} pagamento${n === 1 ? '' : 's'}`;
  const how = (x) => (x.how === 'depois' ? h('span', { class: 'pill' }, 'Pagou depois') : h('span', { class: 'pill active' }, x.how === 'cupom' ? 'Usou o cupom' : 'Pelo link'));
  const person = (x) => {
    const body = [h('div', { class: 'who' }, h('strong', {}, x.name),
      h('span', { style: 'white-space:normal' }, `E-mail: ${x.label}${x.sentAt ? `, enviado em ${fmtDateTime(x.sentAt)}` : ''}`),
      h('span', { style: 'white-space:normal' }, `Pagou em ${fmtDateTime(x.paidAt)} · ${x.planName || ''}${x.coupon ? ` · ${x.coupon}` : ''}`)),
    h('div', { style: 'text-align:right;flex:none' }, h('strong', { class: 'num', style: 'display:block;margin-bottom:4px' }, fmtMoney(x.amountCents)), how(x))];
    return x.customerId ? h('a', { class: 'row', href: `#/clientes/${x.customerId}` }, body) : h('div', { class: 'row' }, body);
  };
  // Um e-mail: números e, ao tocar, quem pagou por causa dele (abre ali mesmo).
  const stage = (s) => {
    const who = d.items.filter((x) => x.stage === s.key);
    const list = h('div', { class: 'rows', hidden: true }, who.map(person));
    const label = () => (list.hidden ? `Ver quem pagou (${who.length})` : 'Esconder');
    const btn = h('button', { class: 'btn btn-sm btn-primary', type: 'button', 'aria-expanded': 'false', onclick: () => { list.hidden = !list.hidden; btn.textContent = label(); btn.setAttribute('aria-expanded', String(!list.hidden)); } }, label());
    return h('div', { class: 'mail-row' },
      h('div', { class: 'switch-row', style: 'border:0;padding:0' },
        h('div', {}, h('strong', {}, s.label), h('span', { class: 'hint' }, `${fmtInt(s.sent)} enviado${s.sent === 1 ? '' : 's'} · ${times(s.count)} (${pct(s.count, s.sent)})`)),
        h('strong', { class: 'num', style: 'flex:none' }, fmtMoney(s.cents))),
      who.length || s.sent ? h('div', { class: 'btn-row' }, who.length ? btn : null,
        s.sent ? h('a', { class: 'btn btn-sm', href: `#/emails-enviados?etapa=${s.key}` }, 'Ver quem recebeu') : null) : null,
      list);
  };
  return h('div', { class: 'form-grid' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Resultado dos e-mails'), h('p', { class: 'muted' }, 'Quem pagou depois de receber um e-mail automático.'))),
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Período' }, PERIODS.map(([v, l]) => h('button', { type: 'button', class: v === days ? 'on' : '', 'aria-pressed': String(v === days), onclick: () => go(v) }, l))),
    h('section', { class: 'panel panel-pad' },
      h('div', { class: 'num', style: 'font-size:1.9rem;font-weight:800' }, fmtMoney(d.total.cents)),
      h('p', { style: 'margin:2px 0' }, `${times(d.total.count)} vindos dos e-mails, de ${fmtInt(d.allPaid.count)} no site.`),
      h('p', { class: 'muted', style: 'margin:0' }, `Com certeza (pelo link ou cupom): ${fmtInt(d.total.sure)}. Provável (até ${d.windowDays} dias depois do e-mail): ${fmtInt(d.total.count - d.total.sure)}.`)),
    d.groups.map((g) => h('section', { class: 'panel panel-pad' },
      h('div', { class: 'switch-row', style: 'border:0;padding:0' }, h('div', {}, h('h2', { style: 'margin:0;font-size:1.1rem' }, g.title), h('span', { class: 'muted' }, times(g.count))), h('strong', { class: 'num', style: 'flex:none;font-size:1.15rem' }, fmtMoney(g.cents))),
      g.stages.map(stage))),
    h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Todos que pagaram')),
      d.items.length ? h('div', { class: 'rows' }, d.items.map(person)) : empty('Nenhum pagamento vindo dos e-mails neste período.')),
    h('p', { class: 'hint' }, 'Conta só pagamentos feitos pelo site. Renovação registrada à mão no painel e cobrança automática no cartão não entram.'));
}
