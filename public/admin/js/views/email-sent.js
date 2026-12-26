// E-mails enviados: lista geral, com busca por cliente.
import { h, icon, fmtInt, fmtDateTime, empty, debounce, errorBox, toast, mailPill } from '../ui.js';
import { get, post, put } from '../api.js';

export async function renderEmailsSent({ query }) {
  let q = query.q || ''; let stage = query.etapa || ''; let status = ''; let page = 1; let seq = 0;
  const load = () => get(`/emails-sent?${new URLSearchParams({ q, stage, status, page: String(page) })}`);
  const first = await load();
  const total = h('span', { class: 'muted num' }); const box = h('section', { class: 'panel panel-plain', 'aria-live': 'polite' });
  const row = (x) => {
    const body = [h('div', { class: 'who' }, h('strong', {}, x.name),
      h('span', { style: 'white-space:normal' }, x.label),
      h('span', { style: 'white-space:normal;overflow-wrap:anywhere' }, [x.username, x.email].filter(Boolean).join(' · '))),
    h('div', { style: 'text-align:right;flex:none' }, mailPill(x.status), h('div', { class: 'muted num', style: 'font-size:.82rem;margin-top:4px' }, fmtDateTime(x.sentAt)))];
    return x.customerId ? h('a', { class: 'row', href: `#/clientes/${x.customerId}` }, body) : h('div', { class: 'row' }, body);
  };
  const chips = h('div', { class: 'btn-row', style: 'margin-bottom:12px' });
  const info = h('div', {});
  const KINDS = [['', 'Todos'], ['ok', 'Entregues'], ['bad', 'Devolvidos'], ['spam', 'Spam'], ['wait', 'A caminho'], ['unknown', 'Sem informação']];
  function showTrack(t) {
    if (t.needKey) {
      const key = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: 're_…', 'aria-label': 'Chave de leitura do Resend' });
      const go = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
        go.disabled = true; go.textContent = 'Conferindo…';
        try { const r = await put('/emails-sent/key', { key: key.value }); if (r.error) throw new Error(r.error); toast('Pronto! A situação dos e-mails foi carregada.', 'ok'); refresh(); } catch (e) { toast(e.message, 'err'); }
        go.disabled = false; go.textContent = 'Ativar';
      } }, 'Ativar');
      info.replaceChildren(h('section', { class: 'panel panel-pad form-grid', style: 'margin-bottom:14px' },
        h('div', {}, h('h2', { style: 'margin:0;font-size:1.05rem' }, 'Falta uma chave para ver se o e-mail foi entregue'), h('p', { class: 'muted', style: 'margin:4px 0 0' }, t.error)),
        h('ol', { style: 'margin:0;padding-left:20px;line-height:1.6' }, h('li', {}, 'Entre em resend.com e abra API Keys.'), h('li', {}, 'Toque em Create API Key e escolha a permissão Full access.'), h('li', {}, 'Copie a chave e cole aqui.')),
        key, h('div', { class: 'btn-row' }, go), h('span', { class: 'hint' }, 'Fica criptografada e serve só para consultar. A chave que envia os e-mails continua a mesma.')));
      return;
    }
    const upd = h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => { upd.disabled = true; upd.textContent = 'Atualizando…'; try { const r = await post('/emails-sent/sync', {}); if (r.error) toast(r.error, 'err'); } catch (e) { toast(e.message, 'err'); } refresh(); } }, icon('refresh', 16), 'Atualizar');
    info.replaceChildren(h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center;margin-bottom:12px' }, upd,
      h('span', { class: 'muted', style: 'font-size:.85rem' }, t.error || (t.running && !t.at ? 'Lendo a situação dos e-mails no Resend…' : t.at ? `Situação lida em ${fmtDateTime(t.at)}` : 'A situação ainda não foi lida.'))));
  }
  function show(d) {
    showTrack(d.track);
    const all = Object.values(d.counts).reduce((a, b) => a + b, 0);
    chips.replaceChildren(...KINDS.filter(([k]) => !k || d.counts[k] || k === status).map(([k, l]) => h('button', { class: `btn btn-sm ${k === status ? 'btn-primary' : ''}`, type: 'button', 'aria-pressed': String(k === status), onclick: () => { status = k; page = 1; refresh(); } }, `${l} ${fmtInt(k ? d.counts[k] : all)}`)));
    total.textContent = `${fmtInt(d.total)} enviado${d.total === 1 ? '' : 's'}`;
    const nav = (label, to, off) => h('button', { class: 'btn btn-sm', type: 'button', disabled: off, onclick: () => { page = to; refresh(); } }, label);
    box.replaceChildren(...[d.items.length ? h('div', { class: 'rows' }, d.items.map(row)) : empty(q || stage || status ? 'Nenhum e-mail encontrado com essa busca.' : 'Nenhum e-mail enviado ainda.'),
      d.pages > 1 ? h('div', { class: 'pager' }, nav('Anterior', page - 1, page <= 1), h('span', { class: 'num' }, `Página ${d.page} de ${d.pages}`), nav('Próxima', page + 1, page >= d.pages)) : null].filter(Boolean));
  }
  async function refresh() {
    const mine = ++seq;
    try { const d = await load(); if (mine === seq) show(d); } catch (e) { if (mine === seq) box.replaceChildren(errorBox(e.message)); }
  }
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Buscar cliente', 'aria-label': 'Buscar por nome, usuário, WhatsApp ou e-mail', value: q });
  search.addEventListener('input', debounce(() => { q = search.value.trim(); page = 1; refresh(); }, 350));
  const pick = h('select', { class: 'input', 'aria-label': 'Filtrar por e-mail' }, h('option', { value: '' }, 'Todos os e-mails'), first.stages.map((s) => h('option', { value: s.key }, s.label)));
  pick.value = stage;
  pick.onchange = () => { stage = pick.value; page = 1; refresh(); };
  show(first);
  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'E-mails enviados'), total),
    h('div', { class: 'toolbar', style: 'margin-bottom:14px' }, h('div', { class: 'search' }, icon('search', 18), search), pick),
    info, chips, box,
    h('div', { class: 'note-box', style: 'margin-top:14px' },
      h('p', { style: 'margin:0 0 6px' }, h('strong', {}, 'Entregue: '), 'o e-mail do cliente (Gmail, Outlook…) recebeu. Ainda pode ter ido para a caixa de spam: isso nenhum serviço informa.'),
      h('p', { style: 'margin:0 0 6px' }, h('strong', {}, 'Devolvido: '), 'o endereço não existe, está errado ou com a caixa cheia. Fale pelo WhatsApp e corrija na ficha.'),
      h('p', { style: 'margin:0' }, h('strong', {}, 'Marcou como spam: '), 'o cliente tocou em "É spam". Não insista por e-mail.')));
}
