// App de TV (Fire TV, Google TV, TV Box): teste automático, QR code de pagamento e servidor próprio.
import { h, toast, fmtInt } from '../ui.js';
import { put } from '../api.js';

const field = (id, label, el, hint) => { el.id = id; return h('div', { class: 'field' }, h('label', { for: id }, label), el, h('span', { class: 'hint' }, hint)); };

export function tvPanel({ settings: s, items }, { switchBtn, switchRow }) {
  const save = (tv, msg) => put('/settings', { tv }).then(() => toast(msg));
  // Teste grátis: uma chave liga; a segunda só aparece com o teste ligado.
  const ask = switchBtn('Perguntar antes de começar', s.trial === 'ask', (v) => save({ trial: v ? 'ask' : 'auto' }, v ? 'A TV vai perguntar antes.' : 'O teste vai começar sozinho.'));
  const askRow = switchRow('Perguntar antes de começar', 'Ligado: a TV mostra "Assistir grátis por 4 horas" e "Já tenho conta". Desligado: o teste começa sozinho quando o cliente abre o app pela primeira vez.', ask);
  askRow.style.paddingLeft = '16px'; askRow.hidden = s.trial === 'off';
  const trial = switchBtn('Teste grátis de 4 horas', s.trial !== 'off', async (v) => {
    await save({ trial: v ? 'auto' : 'off' }, `Teste grátis ${v ? 'ligado' : 'desligado'}.`);
    ask.set(false); askRow.hidden = !v;
  });
  const sales = switchBtn('QR code de pagamento na TV', s.sales, (v) => save({ sales: v }, `QR code de pagamento ${v ? 'ativado' : 'desativado'}.`));
  const support = switchBtn('QR code do suporte', s.support_qr, (v) => save({ support_qr: v }, `QR code do suporte ${v ? 'ativado' : 'desativado'}.`));

  const help = switchBtn('Ajuda na tela de entrar', s.help_login, (v) => save({ help_login: v }, `Botão de ajuda na tela de entrar ${v ? 'ativado' : 'desativado'}.`));
  const wa = h('input', { class: 'input', type: 'tel', value: s.whatsapp, maxlength: 20, placeholder: 'Vazio = o mesmo WhatsApp do celular' });
  const mail = h('input', { class: 'input', type: 'email', value: s.support_email, maxlength: 120, placeholder: 'Vazio = support@wapptv.tv' });

  const qr = h('input', { class: 'input', type: 'url', value: s.qr_url, maxlength: 500, placeholder: 'Vazio = checkout do site (recomendado)' });
  const srv = h('input', { class: 'input', type: 'url', value: s.server_url, maxlength: 500, placeholder: 'Vazio = o mesmo servidor do celular' });
  const perIp = h('input', { class: 'input', type: 'number', min: 1, max: 50, value: s.max_per_ip, inputmode: 'numeric' });
  const perDay = h('input', { class: 'input', type: 'number', min: 1, max: 5000, value: s.daily_max, inputmode: 'numeric' });
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Salvar');
  const form = h('form', { style: 'margin-top:16px' },
    h('div', { class: 'form-grid two' },
      field('tv-wa', 'WhatsApp do suporte nas TVs', wa, 'Com DDD. Use se quiser um número diferente só para as TVs.'),
      field('tv-mail', 'E-mail do suporte nas TVs', mail, 'Aparece embaixo do QR code de ajuda.'),
      field('tv-qr', 'Link do QR code de pagamento', qr, 'Vazio: abre o checkout já com a conta da TV, e a TV entra sozinha quando pagar. Se usar outro link, escreva {link} onde quiser o endereço automático, {usuario} ou {codigo}.'),
      field('tv-srv', 'Servidor (m3u8) só das TVs', srv, 'Use para apontar as TVs para outro servidor sem mexer no celular. Vale na próxima vez que o app abrir.'),
      field('tv-ip', 'Testes por internet (30 dias)', perIp, 'Quantas TVs da mesma casa podem fazer o teste.'),
      field('tv-day', 'Testes de TV por dia, no total', perDay, 'Trava de segurança: evita que alguém gere testes sem parar.')),
    h('div', { class: 'btn-row', style: 'margin-top:12px' }, btn));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); btn.disabled = true;
    try { await save({ whatsapp: wa.value.trim(), support_email: mail.value.trim(), qr_url: qr.value.trim(), server_url: srv.value.trim(), max_per_ip: Number(perIp.value), daily_max: Number(perDay.value) }, 'App de TV salvo.'); }
    catch (ex) { toast(ex.message, 'err'); } finally { btn.disabled = false; }
  });

  const sum = items.length ? h('div', { style: 'margin-top:18px' }, h('strong', {}, 'TVs que abriram o app'),
    h('div', { class: 'rows', style: 'margin-top:6px' }, items.map((r) => h('div', { class: 'row' }, h('div', { class: 'who' }, h('strong', {}, r.name)),
      h('span', { class: 'muted num' }, `${fmtInt(r.tvs)} TV${r.tvs === 1 ? '' : 's'} · ${fmtInt(r.trials)} teste${r.trials === 1 ? '' : 's'} · ${fmtInt(r.paid)} assinou${r.paid === 1 ? '' : 'aram'}`.replace('assinouaram', 'assinaram'))))),
    h('p', { class: 'hint' }, 'O caminho completo de cada pessoa está em Funil de vendas, com a origem "App Fire TV", "App Google TV"...')) : null;

  return h('div', { class: 'panel panel-pad' }, h('h3', {}, 'App de TV (Fire TV, Google TV e projetor)'),
    switchRow('Teste grátis de 4 horas', 'Quem instala o app na TV pode assistir 4 horas sem pagar.', trial), askRow,
    switchRow('QR code de pagamento na TV', 'Aparece em Config (para pagar antes de vencer), quando o teste ou a assinatura vence, e para quem ainda não tem conta. Não use na versão da Play Store e da Amazon.', sales),
    switchRow('QR code do suporte (WhatsApp)', 'Aparece em Config, no app de TV. Com o pagamento ligado, vira o botão "Precisa de ajuda?".', support),
    switchRow('Ajuda na tela de entrar', 'Botão "Precisa de ajuda?" para quem ainda não entrou. Ao abrir, mostra o QR code do WhatsApp e o e-mail.', help),
    h('details', { style: 'margin-top:14px' }, h('summary', { style: 'cursor:pointer;font-weight:600' }, 'Mais opções (WhatsApp, e-mail, link do QR code, servidor e limites)'), form), sum);
}
