// App de TV (Fire TV, Google TV, TV Box): teste automático, QR code de pagamento e servidor próprio.
import { h, toast, fmtInt } from '../ui.js';
import { put } from '../api.js';

const field = (id, label, el, hint) => { el.id = id; return h('div', { class: 'field' }, h('label', { for: id }, label), el, h('span', { class: 'hint' }, hint)); };
const TRIAL = [
  ['off', 'Desligado', 'Quem não tem conta vê "Ainda não tenho uma conta" e o QR code de compra.'],
  ['ask', 'Perguntar antes', 'O app abre com dois botões: "Assistir grátis por 4 horas" e "Já tenho conta".'],
  ['auto', 'Começar sozinho', 'O app abre pela primeira vez já com o teste de 4 horas ligado.'],
];

export function tvPanel({ settings: s, items }, { switchBtn, switchRow }) {
  const save = (tv, msg) => put('/settings', { tv }).then(() => toast(msg));
  // Teste automático
  const hint = h('p', { class: 'hint' });
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Teste automático na TV', style: 'flex-wrap:wrap' });
  const draw = () => {
    seg.replaceChildren(...TRIAL.map(([v, l]) => h('button', { type: 'button', class: v === s.trial ? 'on' : '', 'aria-pressed': String(v === s.trial), onclick: async () => {
      const old = s.trial; s.trial = v; draw();
      try { await save({ trial: v }, `Teste na TV: ${l.toLowerCase()}.`); } catch (e) { s.trial = old; draw(); toast(e.message, 'err'); }
    } }, l)));
    hint.textContent = TRIAL.find((t) => t[0] === s.trial)[2];
  };
  draw();
  const sales = switchBtn('QR code de pagamento na TV', s.sales, (v) => save({ sales: v }, `QR code de pagamento ${v ? 'ativado' : 'desativado'}.`));
  const support = switchBtn('QR code do suporte', s.support_qr, (v) => save({ support_qr: v }, `QR code do suporte ${v ? 'ativado' : 'desativado'}.`));

  const qr = h('input', { class: 'input', type: 'url', value: s.qr_url, maxlength: 500, placeholder: 'Vazio = checkout do site (recomendado)' });
  const srv = h('input', { class: 'input', type: 'url', value: s.server_url, maxlength: 500, placeholder: 'Vazio = o mesmo servidor do celular' });
  const perIp = h('input', { class: 'input', type: 'number', min: 1, max: 50, value: s.max_per_ip, inputmode: 'numeric' });
  const perDay = h('input', { class: 'input', type: 'number', min: 1, max: 5000, value: s.daily_max, inputmode: 'numeric' });
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Salvar');
  const form = h('form', { style: 'margin-top:16px' },
    h('div', { class: 'form-grid two' },
      field('tv-qr', 'Link do QR code de pagamento', qr, 'Vazio: abre o checkout já com a conta da TV, e a TV entra sozinha quando pagar. Se usar outro link, escreva {link} onde quiser o endereço automático, {usuario} ou {codigo}.'),
      field('tv-srv', 'Servidor (m3u8) só das TVs', srv, 'Use para apontar as TVs para outro servidor sem mexer no celular. Vale na próxima vez que o app abrir.'),
      field('tv-ip', 'Testes por internet (30 dias)', perIp, 'Quantas TVs da mesma casa podem fazer o teste.'),
      field('tv-day', 'Testes de TV por dia, no total', perDay, 'Trava de segurança: evita que alguém gere testes sem parar.')),
    h('div', { class: 'btn-row', style: 'margin-top:12px' }, btn));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); btn.disabled = true;
    try { await save({ qr_url: qr.value.trim(), server_url: srv.value.trim(), max_per_ip: Number(perIp.value), daily_max: Number(perDay.value) }, 'App de TV salvo.'); }
    catch (ex) { toast(ex.message, 'err'); } finally { btn.disabled = false; }
  });

  const sum = items.length ? h('div', { style: 'margin-top:18px' }, h('strong', {}, 'TVs que abriram o app'),
    h('div', { class: 'rows', style: 'margin-top:6px' }, items.map((r) => h('div', { class: 'row' }, h('div', { class: 'who' }, h('strong', {}, r.name)),
      h('span', { class: 'muted num' }, `${fmtInt(r.tvs)} TV${r.tvs === 1 ? '' : 's'} · ${fmtInt(r.trials)} teste${r.trials === 1 ? '' : 's'} · ${fmtInt(r.paid)} assinou${r.paid === 1 ? '' : 'aram'}`.replace('assinouaram', 'assinaram'))))),
    h('p', { class: 'hint' }, 'O caminho completo de cada pessoa está em Funil de vendas, com a origem "App Fire TV", "App Google TV"...')) : null;

  return h('div', { class: 'panel panel-pad' }, h('h3', {}, 'App de TV (Fire TV, Google TV e projetor)'),
    h('strong', {}, 'Teste grátis automático'), h('div', { style: 'margin:8px 0' }, seg), hint,
    switchRow('QR code de pagamento na TV', 'Aparece quando o teste ou a assinatura vence, e para quem ainda não tem conta. Deixe desligado na versão enviada para a Play Store e a Amazon: as lojas não aceitam pagamento por fora.', sales),
    switchRow('QR code do suporte (WhatsApp)', 'Aparece em Config, no app de TV.', support),
    form, sum);
}
