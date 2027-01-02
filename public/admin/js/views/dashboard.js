import { h, icon, fmtInt, fmtMoney, fmtDateTime, meter, displayName } from '../ui.js';
import { get } from '../api.js';
import { actionLabel } from './history.js';

export async function renderDashboard() {
  const d = await get('/dashboard');
  const c = d.counts;
  const segments = [
    { key: 'active', label: 'Ativos', value: c.active, color: 'var(--ok)', view: 'active' },
    { key: 'expired', label: 'Vencidos', value: c.expired, color: 'var(--bad)', view: 'expired' },
    { key: 'blocked', label: 'Bloqueados', value: c.blocked, color: '#7d86a8', view: 'blocked' },
    { key: 'trials', label: 'Testes', value: c.trials, color: 'var(--trial)', view: 'trial' },
  ];
  const sum = segments.reduce((s, x) => s + x.value, 0) || 1;
  const bar = h('div', { class: 'stack-bar', role: 'img', 'aria-label': segments.map((s) => `${s.label}: ${s.value}`).join(', ') },
    segments.filter((s) => s.value > 0).map((s) => {
      const el = h('span', { title: `${s.label}: ${s.value}` });
      el.style.flex = String(s.value / sum);
      el.style.background = s.color;
      return el;
    }));

  const delta = d.revenue.lastMonthCents ? Math.round(((d.revenue.thisMonthCents - d.revenue.lastMonthCents) / d.revenue.lastMonthCents) * 100) : null;

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Visão geral'), h('div', { class: 'spacer' }),
      h('span', { class: 'muted', title: 'A lista de clientes é relida da API a cada poucos minutos' }, `Clientes lidos da API ${d.lastSyncAt ? fmtDateTime(d.lastSyncAt) : '— ainda não'}`)),
    d.syncError ? h('div', { class: 'error-box', role: 'alert' }, `Não foi possível ler os clientes na API: ${d.syncError}`) : null,

    (d.notices || []).map((n) => h('a', { class: n.level === 'bad' ? 'error-box' : 'note-box', role: 'alert', href: n.href, style: 'display:block;text-decoration:none;margin-bottom:10px' }, n.text)),
    d.paidProblems ? h('a', { class: 'error-box', role: 'alert', href: '#/checkout-pedidos', style: 'display:block;text-decoration:none' }, `${d.paidProblems === 1 ? '1 pagamento precisa' : `${d.paidProblems} pagamentos precisam`} da sua atenção. Toque para ver.`) : null,

    h('section', { class: 'panel status-band', 'aria-labelledby': 'base-title' },
      // Prioridade: clientes ATIVOS em destaque.
      h('a', { class: 'active-hero', href: '#/clientes?view=active' },
        h('div', { class: 'active-hero-main' },
          h('strong', { class: 'num' }, fmtInt(c.active)),
          h('span', {}, 'clientes ATIVOS')),
        h('span', { class: 'active-hero-link' }, 'Ver ativos', icon('back', 16))),
      h('div', { class: 'total', id: 'base-title' }, h('span', { class: 'muted' }, `${fmtInt(c.total)} clientes na base (sem testes)`)),
      bar,
      h('div', { class: 'legend' }, segments.map((s) => {
        const sw = h('i');
        sw.style.background = s.color;
        return h('a', { href: `#/clientes?view=${s.view}`, class: s.key === 'active' ? 'leg-active' : '' }, h('span', { class: 'lbl' }, sw, s.label), h('strong', { class: 'num' }, fmtInt(s.value)));
      })),
      h('div', { class: 'alerts' },
        h('a', { class: `alert-chip ${c.expiring48 ? 'hot' : ''}`, href: '#/clientes?view=expiring48' }, icon('clock', 18), h('span', { class: 'num' }, `${fmtInt(c.expiring48)} vencem em 48 h`)),
        h('a', { class: 'alert-chip', href: '#/clientes?view=expiring7' }, icon('calendar', 18), h('span', { class: 'num' }, `${fmtInt(c.expiring7)} vencem em 7 dias`)),
        h('a', { class: `alert-chip ${d.openTickets ? 'hot' : ''}`, href: '#/suporte' }, icon('chat', 18), h('span', { class: 'num' }, `${fmtInt(d.openTickets)} chamados aguardando`)))),

    h('div', { class: 'grid grid-main' },
      h('section', { class: 'panel', 'aria-labelledby': 'up-title' },
        h('div', { class: 'panel-head' }, h('h2', { id: 'up-title' }, 'Próximos vencimentos'), h('span', { class: 'spacer' }),
          h('a', { class: 'btn btn-sm', href: '#/clientes?view=expiring7' }, 'Ver todos')),
        d.upcoming.length
          ? h('div', { class: 'rows cards' }, d.upcoming.map((u) =>
            h('div', { class: 'row customer card-row' },
              h('a', { class: 'row-main up-row', href: `#/clientes/${u.id}` },
                h('div', { class: 'who' },
                  h('strong', {}, displayName(u)),
                  h('span', {}, [u.username, u.planName || (u.planId != null ? 'Plano ' + u.planId : null)].filter(Boolean).join(' · '))),
                meter(u)),
              u.whatsapp
                ? h('a', { class: 'btn btn-ghost kebab', href: `https://wa.me/${u.whatsapp.replace(/\D/g, '')}`, target: '_blank', rel: 'noopener noreferrer', 'aria-label': 'WhatsApp', title: 'Abrir WhatsApp' }, icon('whatsapp', 20))
                : null)))
          : h('div', { class: 'empty' }, 'Nenhum cliente vence nos próximos 7 dias.')),

      h('div', { class: 'grid' },
        h('section', { class: 'panel panel-pad', 'aria-labelledby': 'rev-title' },
          h('h2', { id: 'rev-title' }, 'Recebido este mês'),
          h('div', { class: 'money', }, h('strong', { class: 'num' }, fmtMoney(d.revenue.thisMonthCents)),
            h('span', { class: 'muted num' }, `${d.revenue.thisMonthCount} pagamento(s)` +
              (delta !== null ? ` · ${delta >= 0 ? '+' : ''}${delta}% em relação ao mês passado` : ''))),
          h('p', { class: 'muted' }, 'Soma dos pagamentos registrados no sistema.')),
        h('section', { class: 'panel', 'aria-labelledby': 'act-title' },
          h('div', { class: 'panel-head' }, h('h2', { id: 'act-title' }, 'Atividade recente'), h('span', { class: 'spacer' }),
            h('a', { class: 'btn btn-sm', href: '#/historico' }, 'Histórico')),
          d.recentActivity.length
            ? h('ul', { class: 'timeline' }, d.recentActivity.map((a) =>
              h('li', {}, h('span', { class: `dot ${a.ok ? '' : 'fail'}` }),
                h('span', {}, `${actionLabel(a.action)}${a.target ? ' · ' + a.target : ''}`),
                h('small', {}, `${a.actor_name || a.actor_type} · ${fmtDateTime(a.at)}`))))
            : h('div', { class: 'empty' }, 'Nenhuma operação registrada ainda.')))));
}
