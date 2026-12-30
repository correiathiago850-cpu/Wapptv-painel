// App de TV (Fire TV, Google TV, TV Box): teste automático, QR code de pagamento e servidor próprio.
import { h, icon, toast, fmtInt, spinner, copyText } from '../ui.js';
import { put, post } from '../api.js';

const field = (id, label, el, hint) => { el.id = id; return h('div', { class: 'field' }, h('label', { for: id }, label), el, h('span', { class: 'hint' }, hint)); };

// Perfil infantil: pergunta ao servidor da lista (m3u8) se ele informa a idade de cada filme e série.
const KINDS = [['vod', 'Filmes'], ['series', 'Séries']];
function verdict(d) {
  const got = KINDS.map(([k, name]) => { const r = d[k]; const inList = r.list.total && r.list.age / r.list.total; const inInfo = r.info.total && r.info.age / r.info.total; return { name, r, best: Math.max(inList || 0, inInfo || 0), inList: inList || 0 }; });
  const line = (g) => (!g.r.list.total ? `${g.name}: nenhum título encontrado na amostra.`
    : `${g.name}: ${g.r.info.age} de ${g.r.info.total} têm a idade na ficha e ${g.r.list.age} de ${g.r.list.total} na lista. Gênero: ${g.r.info.genre} de ${g.r.info.total}.`);
  const top = Math.max(...got.map((g) => g.best)); const low = Math.min(...got.map((g) => g.best));
  const title = !got.some((g) => g.r.list.total) ? 'Não deu para concluir: a amostra veio vazia.' : top === 0 ? 'Não tem classificação por idade.' : low >= 0.8 ? 'Tem classificação por idade.' : 'Tem classificação por idade, mas só em parte dos títulos.';
  return { title, lines: got.map(line) };
}
function ratingBox() {
  const user = h('input', { class: 'input', id: 'rt-user', autocomplete: 'off', autocapitalize: 'off', placeholder: 'usuário de um cliente ativo' });
  const pass = h('input', { class: 'input', id: 'rt-pass', type: 'password', autocomplete: 'new-password', placeholder: 'só se o painel pedir' });
  const out = h('div', {}); const btn = h('button', { class: 'btn', type: 'submit' }, icon('search', 18), 'Verificar agora');
  const form = h('form', { class: 'form-grid' }, h('p', { class: 'muted', style: 'margin:0' }, 'Confere se o servidor da lista (m3u8) informa a idade de cada filme e série. Serve para o perfil infantil da TV. Olha só uma amostra e não muda nada.'),
    h('div', { class: 'form-grid two' }, h('div', { class: 'field' }, h('label', { for: 'rt-user' }, 'Usuário'), user), h('div', { class: 'field' }, h('label', { for: 'rt-pass' }, 'Senha (opcional)'), pass)),
    h('div', { class: 'btn-row' }, btn), out);
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); btn.disabled = true; out.replaceChildren(spinner(), h('p', { class: 'hint' }, 'Pode levar até 1 minuto.'));
    try {
      const d = await post('/tv/rating-check', { username: user.value.trim(), password: pass.value }); const v = verdict(d);
      const cat = (k) => d.cats[k].map((c) => `${c.kid ? '[infantil] ' : ''}${c.name}`).join('\n');
      const text = [v.title, ...v.lines, '', ...KINDS.flatMap(([k, n]) => [`EXEMPLOS DE ${n.toUpperCase()}`, ...d[k].titles.map((t) => `${t.name} | pasta: ${t.cat} | idade: ${t.age || 'não tem'} | gênero: ${t.genre || 'não tem'}`), '']),
        'CATEGORIAS DE CANAIS', cat('live'), '', 'CATEGORIAS DE FILMES', cat('vod'), '', 'CATEGORIAS DE SÉRIES', cat('series')].join('\n');
      out.replaceChildren(h('div', { class: 'note-box' }, h('strong', {}, v.title), ...v.lines.map((l) => h('div', { style: 'margin-top:4px' }, l))),
        h('button', { class: 'btn btn-primary btn-block', type: 'button', style: 'margin-top:10px', onclick: () => copyText(text) }, icon('copy', 16), 'Copiar resultado completo'),
        h('p', { class: 'hint' }, 'O resultado leva os exemplos e os nomes das categorias. Não leva usuário, senha nem o link do servidor.'));
    } catch (ex) { out.replaceChildren(h('div', { class: 'error-box' }, ex.message)); } finally { btn.disabled = false; }
  });
  return h('details', { style: 'margin-top:14px' }, h('summary', { style: 'cursor:pointer;font-weight:600' }, 'Verificar classificação por idade'), form);
}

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
    switchRow('Teste grátis de 4 horas', 'Quem instala o app na TV pode assistir 4 horas sem pagar.', trial), askRow,
    switchRow('QR code de pagamento na TV', 'Aparece em Config (para pagar antes de vencer), quando o teste ou a assinatura vence, e para quem ainda não tem conta. Não use na versão da Play Store e da Amazon.', sales),
    switchRow('QR code do suporte (WhatsApp)', 'Aparece em Config, no app de TV. Com o pagamento ligado, vira o botão "Precisa de ajuda?".', support),
    h('details', { style: 'margin-top:14px' }, h('summary', { style: 'cursor:pointer;font-weight:600' }, 'Mais opções (link do QR code, servidor e limites)'), form), ratingBox(), sum);
}
