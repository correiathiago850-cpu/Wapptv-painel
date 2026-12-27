// Testes repetidos: quem tentou de novo e qual foi o primeiro teste dessa pessoa.
import { h, icon, fmtInt, fmtDateTime, empty, debounce, errorBox, waHref, modal, toast } from '../ui.js';
import { get, post, put } from '../api.js';

const BY = { device: 'mesmo aparelho', email: 'mesmo e-mail', phone: 'mesmo WhatsApp', ip: 'mesma internet' };
/** Abas do topo, usadas também em "Contas de teste". */
export const trialTabs = (on) => h('div', { class: 'seg', role: 'group', 'aria-label': 'Testes', style: 'margin-bottom:14px' },
  [['#/testes', 'Testes'], ['#/testes-repetidos', 'Tentativas repetidas']].map(([href, l]) => h('button', { type: 'button', class: href === on ? 'on' : '', 'aria-pressed': String(href === on), onclick: () => { location.hash = href; } }, l)));

export async function renderTrialRepeats() {
  let q = ''; let seq = 0;
  const load = () => get(`/trial-repeats?${new URLSearchParams({ q })}`);
  const total = h('span', { class: 'muted num' }); const box = h('div', { class: 'form-grid', 'aria-live': 'polite' });
  const contact = (x) => [x.phone, x.email].filter(Boolean).join(' · ') || 'Sem contato anotado';
  const wrapTxt = 'overflow-wrap:anywhere;margin:2px 0';
  const card = (g) => {
    const f = g.first; const tries = h('div', { class: 'rows', hidden: true }, g.attempts.map((a) => h('div', { class: 'row' },
      h('div', { class: 'who' }, h('strong', { class: 'num' }, fmtDateTime(a.at)), h('span', { style: 'white-space:normal;overflow-wrap:anywhere' }, [a.name, contact(a)].filter(Boolean).join(' · '))),
      a.newData ? h('span', { class: 'pill expiring', style: 'flex:none' }, 'Outros dados') : null)));
    const label = () => (tries.hidden ? `Ver tentativas (${g.total})` : 'Esconder tentativas');
    const btn = h('button', { class: 'btn btn-sm', type: 'button', 'aria-expanded': 'false', onclick: () => { tries.hidden = !tries.hidden; btn.textContent = label(); btn.setAttribute('aria-expanded', String(!tries.hidden)); } }, label());
    const wa = waHref(g.waPhone);
    const called = h('p', { class: 'muted', style: wrapTxt }, [g.emailAt ? `E-mail enviado em ${fmtDateTime(g.emailAt)}.` : '', g.calledAt ? `Você chamou no WhatsApp em ${fmtDateTime(g.calledAt)}.` : ''].filter(Boolean).join(' '));
    return h('section', { class: 'panel panel-pad' },
      h('div', { class: 'switch-row', style: 'border:0;padding:0' },
        h('strong', { style: 'font-size:1.05rem;overflow-wrap:anywhere' }, f && g.sure ? f.name || f.email || f.username : g.attempts[0].name || g.attempts[0].email || 'Sem nome'),
        h('span', { class: `pill ${g.sure ? 'expired' : 'expiring'}`, style: 'flex:none' }, `Tentou ${g.total} ${g.total === 1 ? 'vez' : 'vezes'}`)),
      f ? h('div', { style: 'margin:8px 0' },
        h('p', { style: wrapTxt }, h('strong', {}, g.sure ? 'Primeiro teste: ' : 'Primeiro teste nesta internet: '), h('span', { class: 'num' }, fmtDateTime(f.at)), ` · ${[g.sure ? '' : f.name, f.username].filter(Boolean).join(' · ')}`),
        h('p', { class: 'muted', style: wrapTxt }, contact(f)),
        h('p', { class: 'muted', style: wrapTxt }, g.sure ? `Reconhecido pelo ${g.by.map((b) => BY[b]).join(' e ')}.` : 'Só a internet é a mesma: pode ser outra pessoa da casa.', f.paid ? ' Já assinou.' : ''))
        : h('p', { class: 'muted' }, `${contact(g.attempts[0])}. O primeiro teste não está mais no registro.`),
      h('p', { class: 'muted', style: wrapTxt }, `Última tentativa: ${fmtDateTime(g.attempts[0].at)}`),
      h('div', { class: 'btn-row', style: 'margin-top:10px' }, btn,
        f?.customerId ? h('a', { class: 'btn btn-sm', href: `#/clientes/${f.customerId}` }, icon('eye', 16), 'Abrir ficha') : null,
        wa ? h('a', { class: 'btn btn-sm btn-primary', href: `${wa}?text=${encodeURIComponent(g.waText)}`, target: '_blank', rel: 'noopener noreferrer', onclick: () => { post('/trial-repeats/called', { key: g.key }).catch(() => {}); called.textContent = 'Você abriu a conversa agora.'; } }, icon('whatsapp', 16), 'Chamar no WhatsApp') : null),
      called, tries);
  };
  const show = (d) => {
    total.textContent = `${fmtInt(d.people)} pessoa${d.people === 1 ? '' : 's'} · ${fmtInt(d.attempts)} tentativa${d.attempts === 1 ? '' : 's'}`;
    box.replaceChildren(...(d.items.length ? d.items.map(card) : [empty(q ? 'Ninguém encontrado com essa busca.' : 'Ninguém tentou repetir o teste ainda.')]));
  };
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Buscar pessoa', 'aria-label': 'Buscar por nome, usuário, WhatsApp ou e-mail' });
  search.addEventListener('input', debounce(async () => { q = search.value.trim(); const mine = ++seq; try { const d = await load(); if (mine === seq) show(d); } catch (e) { if (mine === seq) box.replaceChildren(errorBox(e.message)); } }, 350));
  const first = await load(); let wa = first.wa;
  const editMsg = () => {
    const t = h('textarea', { class: 'input', rows: '8', maxlength: 1000 }); t.value = wa.message;
    const save = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => { save.disabled = true; try { wa = await put('/trial-repeats/message', { message: t.value.trim() }); m.close(); toast('Mensagem salva.', 'ok'); show(await load()); } catch (e) { toast(e.message, 'err'); save.disabled = false; } } }, 'Salvar');
    const m = modal('Mensagem do WhatsApp', h('div', { class: 'form-grid' }, t, h('span', { class: 'hint' }, 'O sistema troca {nome}, {desconto}, {cupom} e {link}. Apague tudo e salve para voltar ao texto padrão.'), h('div', { class: 'btn-row' }, save)));
  };
  show(first);
  return h('div', {}, h('div', { class: 'page-head' }, h('h1', {}, 'Tentativas repetidas'), total), trialTabs('#/testes-repetidos'),
    h('p', { class: 'muted' }, 'Quem já fez o teste grátis e tentou fazer outro. O sistema bloqueou todas estas tentativas.'),
    h('section', { class: 'panel panel-pad', style: 'margin-bottom:14px' },
      h('p', { style: 'margin:0 0 10px' }, first.emailOn ? 'O e-mail automático está ligado: sai 1 hora depois da tentativa, uma vez por pessoa. O WhatsApp abre com a mensagem pronta, e você toca em enviar.' : 'O e-mail automático está desligado. Ligue em E-mails do teste grátis.'),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn btn-sm', type: 'button', onclick: editMsg }, 'Editar mensagem do WhatsApp'), h('a', { class: 'btn btn-sm', href: '#/mensagens-teste' }, 'Editar o e-mail'))),
    h('div', { class: 'toolbar', style: 'margin-bottom:14px' }, h('div', { class: 'search' }, icon('search', 18), search)), box);
}
