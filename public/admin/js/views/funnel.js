// Funil de vendas: quantas pessoas chegaram em cada etapa, de onde vieram e onde pararam.
import { h, fmtInt, fmtMoney, fmtDate, fmtDateTime, empty, toast } from '../ui.js';
import { get } from '../api.js';
import { openPromo } from './promo.js';
import { periodBar, periodQuery } from '../period.js';

// Cada aba mostra só o seu assunto: [chave, nome, filtros da lista de pessoas].
const TABS = [['resumo', 'Resumo'], ['teste', 'Teste grátis', [['teste', 'Fizeram o teste']]],
  ['assinatura', 'Assinaturas', [['pagou', 'Assinaram'], ['parou', 'Pararam no pagamento']]],
  ['app', 'App e portal', [['conta', 'Todos'], ['entrou_conta', 'Já entraram'], ['nunca', 'Não fizeram nada'], ['nloja', 'Não foram à Google Play'], ['falhou', 'Erro no portal']]],
  ['origem', 'Origem'], ['pessoas', 'Pessoas', [['', 'Todas'], ['parou', 'Pararam no pagamento'], ['teste', 'Fizeram o teste'], ['loja', 'Foram baixar o app'], ['pagou', 'Pagaram']]]];
const pct = (a, b) => (a && b ? `${(a / b * 100).toFixed(a / b < 0.1 ? 1 : 0).replace('.', ',')}%` : '0%');
const wa = (p) => { const n = String(p || '').replace(/\D/g, ''); return n.length < 10 ? '' : n.length <= 11 ? `55${n}` : n; };
const people = (n) => `${fmtInt(n)} pessoa${n === 1 ? '' : 's'}`;

export async function renderFunnel({ query, navigate }) {
  const tab = TABS.find(([k]) => k === query.aba) || (query.etapa ? TABS[5] : TABS[0]); const filters = tab[2] || [];
  const step = (filters.find(([k]) => k === (query.etapa || '')) || filters[0] || [''])[0];
  const per = periodQuery(query);
  const d = await get(`/funnel?${per}&step=${step}`);
  const go = (p, t, e) => navigate(`#/funil?${p}&aba=${t}${e ? `&etapa=${e}` : ''}`);
  const top = d.steps[0].count;

  // A maior perda entre duas etapas (só com gente suficiente para dizer algo).
  let worst = null;
  d.steps.forEach((s, i) => { const prev = d.steps[i - 1]; if (!i || prev.count < 10) return; const lost = prev.count - s.count; if (!worst || lost > worst.lost) worst = { lost, from: prev.label, to: s.label }; });

  const bar = (s, i, base, prev) => h('div', { style: 'padding:9px 0' },
    h('div', { style: 'display:flex;justify-content:space-between;gap:10px;align-items:baseline' }, h('span', {}, s.label),
      h('span', { class: 'num', style: 'flex:none' }, h('strong', {}, fmtInt(s.count)), h('span', { class: 'muted' }, `  ${pct(s.count, base)}`))),
    h('div', { style: 'height:12px;border-radius:6px;background:rgba(127,127,127,.18);margin-top:5px;overflow:hidden' }, h('div', { style: `height:100%;border-radius:6px;background:#22c55e;width:${base ? Math.max(s.count ? 1.5 : 0, s.count / base * 100) : 0}%` })),
    i && prev.count > s.count ? h('span', { class: 'hint' }, `${people(prev.count - s.count)} parou${prev.count - s.count === 1 ? '' : 'aram'} antes desta etapa`.replace('parouaram', 'pararam')) : null);

  // Os botões em que esta pessoa clicou, na ordem (abre ali mesmo).
  const clickList = (p) => {
    const list = h('ol', { hidden: true, style: 'margin:8px 0 0;padding-left:20px;width:100%;line-height:1.6;overflow-wrap:anywhere' });
    const label = () => (list.hidden ? `Ver cliques (${fmtInt(p.clicks)})` : 'Esconder cliques');
    const btn = h('button', { class: 'btn btn-sm', type: 'button', style: 'margin-top:8px', onclick: async () => {
      if (!list.childElementCount) {
        btn.disabled = true;
        try { list.append(...(await get(`/funnel/clicks?v=${encodeURIComponent(p.id)}`)).items.map((c) => h('li', {}, h('strong', {}, c.label), h('span', { class: 'muted' }, ` · ${c.page} · ${fmtDateTime(c.at)}`)))); } catch (e) { toast(e.message, 'err'); return; } finally { btn.disabled = false; }
      }
      list.hidden = !list.hidden; btn.textContent = label();
    } }, label());
    return [btn, list];
  };
  // O que a pessoa já fez com a conta: cada linha diz sim, não ou deu erro.
  const use = (p) => { const u = p.use; const li = (ok, name, text) => h('li', { class: ok }, h('b', {}, ok === 'yes' ? '✓' : ok === 'err' ? '!' : '–'), h('span', {}, h('strong', {}, `${name}: `), text));
    return h('ul', { class: 'use-list' },
      li(u.play ? 'yes' : 'no', 'Google Play', u.play ? `tocou para baixar em ${fmtDateTime(u.play)}` : 'não tocou no botão'),
      li(u.portal ? 'yes' : u.fail ? 'err' : 'no', 'Portal', u.portal ? `entrou em ${fmtDateTime(u.portal)}` : u.fail ? `tentou em ${fmtDateTime(u.fail.at)} e não entrou: ${u.fail.why}` : 'ainda não entrou'),
      li(u.tv ? 'yes' : 'no', 'App da TV', u.tv ? `entrou (${u.tv})` : 'ainda não entrou'),
      u.cel ? li('yes', 'App do celular', 'usou') : null, u.other ? li('yes', 'Outro aplicativo', `ativou ${u.other}`) : null); };
  const person = (p) => {
    const paid = p.far === 5; const n = wa(p.phone);
    return h('div', { class: 'row', style: 'display:flex;align-items:flex-start;flex-wrap:wrap;gap:8px' },
      h('div', { class: 'who', style: 'flex:1;min-width:200px' }, h('strong', {}, p.name || p.email || 'Visitante sem nome'),
        p.name && p.email ? h('span', { style: 'overflow-wrap:anywhere;white-space:normal' }, p.email) : null,
        h('span', { style: 'white-space:normal' }, [p.source, p.device, fmtDateTime(p.lastAt)].filter(Boolean).join(' · ')),
        p.trial && !(p.far < 3 && p.account) ? h('span', { style: 'white-space:normal' }, p.trial) : null,
        p.store && !p.account ? h('span', { style: 'white-space:normal' }, '📲 Foi para a Google Play') : null,
        p.mailedAt ? h('span', { style: 'white-space:normal' }, `Lembrete enviado em ${fmtDateTime(p.mailedAt)}`) : null),
      h('div', { style: 'text-align:right;margin-left:auto' }, h('span', { class: `pill ${paid ? 'active' : p.far >= 3 ? 'expiring' : p.account ? 'trial' : ''}` }, p.far < 3 && p.account ? 'Fez o teste' : p.step), p.plan ? h('div', { class: 'muted', style: 'margin-top:4px' }, `${p.plan}${paid && p.cents ? ` · ${fmtMoney(p.cents)}` : ''}`) : null,
        n && !paid ? h('a', { class: 'btn btn-sm', style: 'margin-top:6px', href: `https://wa.me/${n}`, target: '_blank', rel: 'noopener' }, 'WhatsApp') : null,
        (p.email || n) && !paid ? h('div', {}, h('button', { class: 'btn btn-sm', type: 'button', style: 'margin-top:6px', onclick: () => openPromo(`v${p.id}`) }, 'Enviar promoção')) : null),
      p.account ? use(p) : null,
      p.clicks ? h('div', { style: 'width:100%' }, clickList(p)) : null);
  };

  // 30 por vez, para a tela não ficar enorme no celular.
  const rows = h('div', { class: 'rows' }); let shown = 0;
  const more = h('button', { class: 'btn btn-block', type: 'button', onclick: () => next() }, 'Ver mais');
  const next = () => { rows.append(...d.people.slice(shown, shown + 30).map(person)); shown += 30; more.hidden = shown >= d.people.length; };
  next();

  // Botões mais clicados: 10 primeiro, o resto ao tocar.
  const btnRow = (b) => h('div', { class: 'row' }, h('div', { class: 'who' }, h('strong', { style: 'white-space:normal;overflow-wrap:anywhere' }, b.label), h('span', {}, b.page)),
    h('div', { style: 'text-align:right;flex:none' }, h('strong', { class: 'num' }, people(b.people)), h('div', { class: 'muted num' }, `${fmtInt(b.clicks)} clique${b.clicks === 1 ? '' : 's'}`)));
  const btns = h('div', { class: 'rows' }, d.buttons.slice(0, 10).map(btnRow));
  const allBtns = d.buttons.length > 10 ? h('div', { style: 'padding:12px 14px' }, h('button', { class: 'btn btn-block', type: 'button', onclick: (e) => { btns.append(...d.buttons.slice(10).map(btnRow)); e.currentTarget.parentElement.remove(); } }, 'Ver todos os botões')) : null;

  const base = top;
  const stat = (label, value, hint, t) => h('button', { class: 'fin-stat', type: 'button', onclick: () => go(per, t) }, h('span', { class: 'fin-stat-label' }, label), h('strong', { class: 'num' }, value), h('span', { class: 'fin-stat-hint' }, hint));
  const T = d.access.teste; const P = d.access.pagou; const A = d.access.todos;
  const box = (title, ...kids) => h('section', { class: 'panel panel-pad' }, h('h2', { style: 'margin:0 0 6px' }, title), ...kids);
  // Das pessoas com conta, quantas já fizeram cada coisa.
  const did = (u) => (!u.total ? h('p', { class: 'muted' }, 'Ninguém neste período.') : [['play', 'Foram à Google Play'], ['portal', 'Entraram no portal do cliente'], ['tv', 'Entraram no app da TV'], ['other', 'Ativaram outro aplicativo'], ['cel', 'Usaram o app do celular']].map(([k, label]) => bar({ label, count: u[k] }, 0, u.total)));
  const list = (title) => h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, `${title} (${fmtInt(d.total)})`)),
    filters.length > 1 ? h('div', { style: 'padding:12px 14px' }, h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtro' }, filters.map(([v, l]) => h('button', { type: 'button', class: v === step ? 'on' : '', 'aria-pressed': String(v === step), onclick: () => go(per, tab[0], v) }, l)))) : null,
    d.people.length ? [rows, d.people.length > 30 ? h('div', { style: 'padding:12px 14px' }, more) : null] : h('p', { class: 'muted', style: 'padding:14px' }, 'Ninguém aqui neste período.'),
    d.total > d.people.length ? h('p', { class: 'muted', style: 'padding:0 14px 14px' }, `Mostrando as ${d.people.length} mais recentes.`) : null);
  const mob = h('p', { class: 'muted', style: 'margin:0;font-size:.85rem' }, 'A Google não avisa quem instalou, e o app do celular de hoje não avisa quem entrou. Por isso "Google Play" quer dizer que a pessoa tocou para baixar. "App do celular" só aparece para quem abriu o site ou pagou por dentro dele. O total de instalações está no Play Console.');

  const body = {
    resumo: () => [
      h('div', { class: 'fin-grid', style: 'margin:0' }, stat('Visitantes', fmtInt(top), 'ver origem', 'origem'), stat('Fizeram o teste', fmtInt(T.total), 'ver quem', 'teste'),
        stat('Assinaram', fmtInt(P.total), d.cents ? fmtMoney(d.cents) : 'ver quem', 'assinatura'), stat('Foram à Google Play', fmtInt(d.store.people), 'ver app e portal', 'app')),
      box('Do site ao pagamento', d.steps.map((s, i) => bar(s, i, base, d.steps[i - 1])),
        worst && worst.lost > 0 ? h('p', { style: 'margin:8px 0 0' }, h('strong', {}, 'Maior perda: '), `entre "${worst.from}" e "${worst.to}" (${people(worst.lost)}).`) : null,
        d.outside ? h('p', { class: 'muted', style: 'margin:8px 0 0' }, `Mais ${fmtInt(d.outside)} compra${d.outside === 1 ? '' : 's'} no período de quem não foi reconhecido no funil.`) : null),
      d.startedAt ? h('p', { class: 'muted', style: 'font-size:.85rem' }, `Contando desde ${fmtDate(d.startedAt)}. Renovações não entram.`) : null],
    teste: () => [box('Do teste à assinatura', d.trial.map((s, i) => bar(s, i, d.trial[0].count, d.trial[i - 1]))), box('O que fez quem testou', did(T)), mob, list('Quem fez o teste')],
    assinatura: () => [box('Do plano ao pagamento', d.steps.slice(2).map((s, i) => bar(s, i, d.steps[2].count, d.steps[i + 1]))), box('O que fez quem assinou', did(P)), mob, list(step === 'parou' ? 'Pararam no pagamento' : 'Quem assinou')],
    app: () => [
      box('Quem testou ou assinou', did(A),
        A.total ? h('p', { class: `note-box ${A.fail ? '' : 'good'}`, style: 'margin-top:10px' }, A.fail ? `${people(A.fail)} ${A.fail === 1 ? 'tentou' : 'tentaram'} entrar no portal e não ${A.fail === 1 ? 'conseguiu' : 'conseguiram'}. Toque em "Erro no portal" para ver quem e o motivo.` : 'Ninguém com erro para entrar no portal.') : null), mob,
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Baixar o aplicativo')),
        h('div', { class: 'rows' }, btnRow({ label: 'Tocaram em "Baixar na Google Play"', page: 'Total', people: d.store.people, clicks: d.store.clicks }),
          d.store.places.map((x) => btnRow({ ...x, label: x.label[0].toUpperCase() + x.label.slice(1), page: 'Botão da Google Play' })))), list('Pessoas')],
    origem: () => [
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'De onde vieram')),
        h('div', { class: 'rows' }, d.sources.map((s) => h('div', { class: 'row' }, h('div', { class: 'who' }, h('strong', {}, s.source), h('span', { style: 'white-space:normal' }, `${people(s.entrou)} · ${fmtInt(s.teste)} teste${s.teste === 1 ? '' : 's'} · ${fmtInt(s.gerou)} ${s.gerou === 1 ? 'gerou' : 'geraram'} pagamento`)),
          h('div', { style: 'text-align:right' }, h('strong', { class: 'num' }, `${fmtInt(s.pagou)} ${s.pagou === 1 ? 'pagou' : 'pagaram'}`), s.cents ? h('div', { class: 'muted num' }, fmtMoney(s.cents)) : null))))),
      h('section', { class: 'panel' }, h('div', { class: 'panel-head' }, h('h2', {}, 'Botões mais clicados')), d.buttons.length ? [btns, allBtns] : h('p', { class: 'muted', style: 'padding:14px' }, 'Nenhum clique neste período.'))],
    pessoas: () => [list('Pessoas')],
  }[tab[0]];
  return h('div', { class: 'form-grid' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Funil de vendas'), h('p', { class: 'muted' }, 'Até onde cada pessoa foi, do site até assistir.'))),
    periodBar(query, d, (p) => go(p, tab[0], step)),
    h('div', { class: 'seg fun-tabs', role: 'group', 'aria-label': 'Assunto' }, TABS.map(([k, l]) => h('button', { type: 'button', class: k === tab[0] ? 'on' : '', 'aria-pressed': String(k === tab[0]), onclick: () => go(per, k) }, l))),
    !top ? empty('Ninguém passou pelo site neste período.') : body());
}
