// Histórico de operações (auditoria do banco próprio).
import { h, fmtDateTime, empty } from '../ui.js';
import { get } from '../api.js';

const LABELS = {
  'auth.login': 'Login no painel', 'auth.password': 'Senha do painel alterada',
  'customer.create': 'Cliente cadastrado', 'customer.edit': 'Dados editados', 'customer.profile': 'Ficha atualizada',
  'customer.block': 'Bloqueado', 'customer.unblock': 'Desbloqueado', 'customer.extend': 'Renovado',
  'customer.bonus48h': '48 horas adicionadas', 'customer.activate': 'Teste convertido em cliente',
  'customer.plan': 'Plano alterado', 'customer.recreate': 'Recriado com nova senha', 'customer.delete': 'Cliente excluído',
  'trial_coupon.catchup': 'Cupom enviado a quem fez teste antes',
  'site.cover': 'Site alterado', 'customer.pay_link': 'Link de pagamento criado', 'promo.link': 'Promoção criada para o WhatsApp', 'whatsapp.config': 'Configuração do WhatsApp automático', 'backup.download': 'Cópia de segurança baixada',
  'email_key.read': 'Chave de leitura do Resend cadastrada',
  'renew.paid_failed': 'Renovação paga não entrou', 'order.paid_failed': 'Pedido pago não liberado', 'order.reprocess': 'Pedido reprocessado', 'order.resolved': 'Problema marcado como resolvido', 'sub.first_refused': '1ª cobrança do cartão recusada',
  'renew.bonus_failed': 'Bônus não entrou: adicionar dias à mão',
  'email_links.update': 'Links dos e-mails alterados',
  'demo_account.update': 'Conta de teste do app alterada',
  'customer.app_activate': 'Ativação de app solicitada', 'portal.app_activate': 'Cliente pediu ativação de app', 'customer.app_success': 'App ativado', 'customer.app_failed': 'App não ativou',
  'trial.email': 'E-mail do teste', 'trial.create.common': 'Teste comum gerado', 'trial.create.nexus': 'Teste Nexus gerado',
  'payment.create': 'Pagamento registrado', 'payment.void': 'Pagamento estornado',
  'ticket.reply': 'Chamado respondido', 'settings.update': 'Configurações alteradas',
  'portal.login': 'Login na área do cliente', 'portal.update_whatsapp': 'Cliente alterou o WhatsApp',
  'portal.update_profile': 'Cliente alterou nome/e-mail', 'portal.change_password': 'Cliente trocou a senha',
  'portal.ticket_create': 'Cliente abriu chamado',
};
export const actionLabel = (a) => LABELS[a] || a;

export async function renderHistory({ query, navigate }) {
  const page = Math.max(1, Number(query.page) || 1);
  const params = new URLSearchParams({ page, perPage: 50 });
  if (query.actorType) params.set('actorType', query.actorType);
  if (query.ok) params.set('ok', query.ok);
  if (query.action) params.set('action', query.action);
  const data = await get(`/audit?${params}`);
  const go = (patch) => {
    const next = new URLSearchParams({ ...query, ...patch });
    for (const [k, v] of [...next]) if (!v) next.delete(k);
    if (!('page' in patch)) next.delete('page');
    navigate(`#/historico?${next}`);
  };

  const actor = h('select', { class: 'input', 'aria-label': 'Quem fez' },
    h('option', { value: '' }, 'Todos'), h('option', { value: 'admin' }, 'Administrador'), h('option', { value: 'customer' }, 'Clientes'));
  actor.value = query.actorType || '';
  actor.onchange = () => go({ actorType: actor.value });
  const ok = h('select', { class: 'input', 'aria-label': 'Resultado' },
    h('option', { value: '' }, 'Qualquer resultado'), h('option', { value: '1' }, 'Concluídas'), h('option', { value: '0' }, 'Com erro'));
  ok.value = query.ok || '';
  ok.onchange = () => go({ ok: ok.value });
  const action = h('select', { class: 'input', 'aria-label': 'Operação' },
    h('option', { value: '' }, 'Todas as operações'), Object.entries(LABELS).map(([k, l]) => h('option', { value: k }, l)));
  action.value = query.action || '';
  action.onchange = () => go({ action: action.value });

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Histórico de operações')),
    h('div', { class: 'toolbar' }, actor, ok, action),
    h('section', { class: 'panel' },
      data.items.length
        ? h('ul', { class: 'timeline' }, data.items.map((a) => h('li', {},
          h('span', { class: `dot ${a.ok ? '' : 'fail'}` }),
          h('span', {},
            a.line_id ? h('a', { href: `#/clientes/${a.line_id}` }, `${actionLabel(a.action)}${a.target ? ' · ' + a.target : ''}`)
              : `${actionLabel(a.action)}${a.target ? ' · ' + a.target : ''}`,
            a.detail ? h('span', { class: 'muted' }, ` · ${a.detail}`) : null),
          h('small', {}, [a.actor_name || a.actor_type, fmtDateTime(a.at), a.endpoint, a.http_status && !a.ok ? `HTTP ${a.http_status}` : null, a.ip].filter(Boolean).join(' · ')))))
        : empty('Nenhuma operação encontrada.'),
      data.pages > 1 ? h('div', { class: 'pager' },
        h('button', { class: 'btn btn-sm', disabled: page <= 1, onclick: () => go({ page: String(page - 1) }) }, 'Anterior'),
        h('span', { class: 'num' }, `Página ${page} de ${data.pages}`),
        h('button', { class: 'btn btn-sm', disabled: page >= data.pages, onclick: () => go({ page: String(page + 1) }) }, 'Próxima')) : null));
}
