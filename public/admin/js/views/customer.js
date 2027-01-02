// Ficha do cliente: dados da API + ficha local, ações e históricos.
import { openPayLink } from './pay-link.js';
import {
  h, icon, meter, pill, displayName, fmtDate, fmtDateTime, fmtMoney, METHODS, toast,
  formModal, confirmModal, copyText, empty, waHref, mailPill } from '../ui.js';
import { get, post, patch, del, catalog } from '../api.js';
import {
  planOptions, iptvOptions, p2pOptions, periodFields, periodFrom, paymentFields, paymentFrom, methodOptions, DEFAULT_IPTV, DEFAULT_P2P,
} from './forms.js';
import { actionLabel } from './history.js';
import { openPromo } from './promo.js';
import { openTrialEmail } from './trial-email.js';
import { orderWaButton } from './order-wa.js';

export async function renderCustomer({ params, navigate }) {
  const id = Number(params[0]);
  const [data, cat] = await Promise.all([get(`/customers/${id}`), catalog()]);
  const c = data.customer;
  const reload = () => navigate(`#/clientes/${id}`);
  const done = (msg) => { toast(msg); reload(); };

  // ---------- Ações ----------
  const renew = () => formModal('Renovar assinatura', [...periodFields(), ...paymentFields()], {
    submitLabel: 'Renovar',
    note: `Vencimento atual: ${fmtDate(c.expDate)}. A renovação usa créditos da sua conta no fornecedor.`,
    onSubmit: async (v, m) => {
      const r = await post(`/customers/${id}/extend`, { ...periodFrom(v), payment: paymentFrom(v) });
      m.close();
      done(`Renovado. Novo vencimento: ${fmtDate(r.newExpDate)}.`);
    },
  });

  const bonus = async () => {
    if (!(await confirmModal('Adicionar 48 horas', `Adicionar 48 horas de bônus à validade de ${displayName(c)}?`, { confirmLabel: 'Adicionar 48 horas' }))) return;
    try {
      const r = await post(`/customers/${id}/bonus48h`);
      done(`48 horas adicionadas. Novo vencimento: ${fmtDate(r.newExpDate)}.`);
    } catch (e) { toast(e.message, 'err'); }
  };

  const toggleBlock = async () => {
    const blocking = c.status === 1;
    const ok = await confirmModal(blocking ? 'Bloquear cliente' : 'Desbloquear cliente',
      blocking ? `${displayName(c)} perde o acesso imediatamente. O vencimento não muda.` : `${displayName(c)} volta a ter acesso.`,
      { confirmLabel: blocking ? 'Bloquear' : 'Desbloquear', danger: blocking });
    if (!ok) return;
    try {
      await post(`/customers/${id}/${blocking ? 'block' : 'unblock'}`);
      done(blocking ? 'Cliente bloqueado.' : 'Cliente desbloqueado.');
    } catch (e) { toast(e.message, 'err'); }
  };

  const edit = () => formModal('Editar dados', [
    { type: 'section', label: 'Ficha (base própria)' },
    { name: 'name', label: 'Nome', value: c.profile?.name, max: 120 },
    { name: 'email', label: 'E-mail', type: 'email', value: c.profile?.email, max: 160 },
    { name: 'phone', label: 'Telefone alternativo', value: c.profile?.phone, max: 30 },
    { name: 'internal_notes', label: 'Observações internas', type: 'textarea', value: c.profile?.internalNotes, max: 1000, hint: 'Visível só no painel.' },
    { type: 'section', label: 'Dados na API' },
    { name: 'whatsapp', label: 'WhatsApp (com DDI)', value: c.whatsapp, inputmode: 'tel', placeholder: '+5585999999999' },
    { name: 'country', label: 'País', value: c.country || c.profile?.country || '', max: 60 },
    { name: 'notes', label: 'Observações na API', type: 'textarea', value: c.notes, max: 255 },
  ], {
    onSubmit: async (v, m) => {
      const body = {};
      const local = { name: c.profile?.name, email: c.profile?.email, phone: c.profile?.phone, internal_notes: c.profile?.internalNotes };
      for (const k of Object.keys(local)) if ((v[k] || '') !== (local[k] || '')) body[k] = v[k];
      if (v.whatsapp && v.whatsapp !== (c.whatsapp || '')) body.whatsapp = v.whatsapp;
      if (v.country && v.country !== (c.country || c.profile?.country || '')) body.country = v.country;
      if ((v.notes || '') !== (c.notes || '')) body.notes = v.notes;
      if (!Object.keys(body).length) { m.close(); return; }
      await patch(`/customers/${id}`, body);
      m.close();
      done('Dados atualizados.');
    },
  });

  const changePlan = () => {
    const addonBoxes = cat.addons.map((a) => ({ name: `addon_${a.id}`, label: a.name, type: 'checkbox', value: c.addons.some((x) => x.id === a.id) }));
    formModal('Plano e pacotes', [
      { name: 'planId', label: 'Plano', type: 'select', value: c.planId ?? '', placeholder: 'Manter atual', options: planOptions(cat) },
      { name: 'package_iptv', label: 'Pacote IPTV', type: 'select', value: c.packageIptv ?? '', placeholder: 'Manter atual', options: iptvOptions(cat) },
      { name: 'package_p2p', label: 'Pacote P2P', type: 'select', value: c.packageP2p ?? '', placeholder: 'Manter atual', options: p2pOptions(cat) },
      { name: 'access', label: 'Telas IPTV', type: 'number', min: 0, max: 20, placeholder: 'Manter atual' },
      { name: 'access_nexus', label: 'Telas Nexus', type: 'number', min: 0, max: 20, placeholder: 'Manter atual' },
      { type: 'section', label: 'Adicionais' },
      ...addonBoxes,
    ], {
      submitLabel: 'Aplicar',
      note: 'Somente os campos alterados são enviados. Os adicionais marcados substituem a lista atual.',
      onSubmit: async (v, m) => {
        const body = {};
        if (v.planId && Number(v.planId) !== c.planId) body.planId = Number(v.planId);
        if (v.package_iptv && Number(v.package_iptv) !== c.packageIptv) body.package_iptv = Number(v.package_iptv);
        if (v.package_p2p && v.package_p2p !== c.packageP2p) body.package_p2p = v.package_p2p;
        if (v.access !== '') body.access = Number(v.access);
        if (v.access_nexus !== '') body.access_nexus = Number(v.access_nexus);
        const addons = cat.addons.filter((a) => v[`addon_${a.id}`]).map((a) => a.id);
        const current = c.addons.map((a) => a.id).sort().join(',');
        if (addons.slice().sort().join(',') !== current) body.addons = addons;
        if (!Object.keys(body).length) { m.close(); return; }
        await post(`/customers/${id}/plan`, body);
        m.close();
        done('Plano atualizado.');
      },
    });
  };

  const activateTrial = () => formModal('Converter teste em cliente', [
    { name: 'planId', label: 'Plano', type: 'select', required: true, value: c.planId ?? '', placeholder: 'Escolha', options: planOptions(cat) },
    { name: 'package_iptv', label: 'Pacote IPTV', type: 'select', required: true, value: c.packageIptv ?? DEFAULT_IPTV, options: iptvOptions(cat) },
    { name: 'package_p2p', label: 'Pacote P2P', type: 'select', required: true, value: c.packageP2p ?? DEFAULT_P2P, options: p2pOptions(cat) },
    { name: 'access_iptv', label: 'Telas IPTV', type: 'number', min: 0, max: 20, value: 1, required: true },
    { name: 'access_nexus', label: 'Telas Nexus', type: 'number', min: 0, max: 20, value: 0, required: true },
    { name: 'country', label: 'País', value: c.profile?.country || 'Brasil', required: true },
    { name: 'whatsapp', label: 'WhatsApp (com DDI)', value: c.whatsapp || '', inputmode: 'tel' },
    ...periodFields(), ...paymentFields(),
  ], {
    submitLabel: 'Ativar cliente',
    note: 'A ativação usa créditos da sua conta no fornecedor.',
    onSubmit: async (v, m) => {
      await post(`/customers/${id}/activate`, {
        planId: Number(v.planId), package_iptv: Number(v.package_iptv), package_p2p: v.package_p2p,
        access_iptv: Number(v.access_iptv), access_nexus: Number(v.access_nexus), country: v.country,
        whatsapp: v.whatsapp || undefined, ...periodFrom(v), payment: paymentFrom(v),
      });
      m.close();
      done('Teste convertido em cliente ativo.');
    },
  });

  const recreate = () => formModal('Recriar com nova senha', [
    { name: 'password', label: 'Nova senha', required: true, min: 4, max: 60, autocomplete: 'new-password' },
  ], {
    submitLabel: 'Recriar', danger: true,
    note: 'O cliente precisará usar a nova senha nos aplicativos e na área do cliente. Ele também será desconectado automaticamente do portal do cliente.',
    onSubmit: async (v, m) => {
      await post(`/customers/${id}/recreate`, { password: v.password });
      m.close();
      done('Cliente recriado com a nova senha. Ele foi desconectado do portal.');
    },
  });

  // Desconecta o cliente do portal (encerra a sessão) sem trocar a senha.
  const logoutPortal = async () => {
    const ok = await confirmModal(
      'Desconectar do portal',
      'O cliente será deslogado da área do cliente e precisará entrar de novo com usuário e senha. A senha NÃO muda. Deseja continuar?',
      { confirmLabel: 'Desconectar' });
    if (!ok) return;
    await post(`/customers/${id}/logout-portal`, {});
    done('Cliente desconectado do portal.');
  };

  const remove = () => formModal('Excluir cliente', [
    { name: 'confirmUsername', label: `Digite "${c.username}" para confirmar`, required: true, autocomplete: 'off' },
  ], {
    submitLabel: 'Excluir definitivamente', danger: true,
    note: h('div', { class: 'error-box' }, 'A documentação da API descreve a exclusão como definitiva. Esta ação não pode ser desfeita pelo sistema.'),
    onSubmit: async (v, m) => {
      await del(`/customers/${id}`, { confirmUsername: v.confirmUsername });
      m.close();
      toast('Cliente excluído.');
      navigate('#/clientes');
    },
  });

  const addPayment = () => formModal('Registrar pagamento', [
    { name: 'amount', label: 'Valor (R$)', required: true, inputmode: 'decimal', placeholder: '0,00' },
    { name: 'method', label: 'Forma de pagamento', type: 'select', value: 'pix', options: methodOptions() },
    { name: 'paid_at', label: 'Data do pagamento', type: 'date', value: new Date().toISOString().slice(0, 10) },
    { name: 'reference', label: 'Referência (opcional)', max: 120 },
    { name: 'notes', label: 'Observação (opcional)', type: 'textarea', max: 500 },
  ], {
    submitLabel: 'Registrar',
    note: 'Registrar o pagamento não renova a assinatura. Para renovar e registrar juntos, use "Renovar".',
    onSubmit: async (v, m) => {
      await post('/payments', { lineId: id, amount: v.amount, method: v.method, paid_at: v.paid_at ? `${v.paid_at}T12:00:00.000Z` : undefined, reference: v.reference || undefined, notes: v.notes || undefined });
      m.close();
      done('Pagamento registrado.');
    },
  });

  const voidPayment = (p) => formModal('Estornar pagamento', [
    { name: 'reason', label: 'Motivo', required: true, max: 300 },
  ], {
    submitLabel: 'Estornar', danger: true,
    note: `${fmtMoney(p.amount_cents)} em ${fmtDate(p.paid_at)}. O registro continua no histórico, marcado como estornado.`,
    onSubmit: async (v, m) => {
      await post(`/payments/${p.id}/void`, { reason: v.reason });
      m.close();
      done('Pagamento estornado.');
    },
  });

  // ---------- Ativação em apps ----------
  const appsBox = h('div', {}, h('div', { class: 'empty' }, h('button', { class: 'btn btn-sm', onclick: () => loadApps() }, 'Consultar ativações')));
  const loadApps = async () => {
    appsBox.replaceChildren(h('div', { class: 'loading' }, h('div', { class: 'spinner' })));
    try {
      const r = await get(`/customers/${id}/apps`);
      appsBox.replaceChildren(r.items.length
        ? h('ul', { class: 'timeline' }, r.items.map((a) => h('li', {},
          h('span', { class: `dot ${a.status === 'failed' ? 'fail' : ''}` }),
          h('span', {}, `${a.app_name} · ${a.mac} · ${{ pending: 'Pendente', processing: 'Processando', success: 'Ativado', failed: 'Falhou' }[a.status] || a.status}`),
          h('small', {}, `${fmtDateTime(a.created_at)}${a.error_message ? ' · ' + a.error_message : ''}`))))
        : h('div', { class: 'empty' }, 'Nenhuma ativação solicitada para este cliente.'));
    } catch (e) { appsBox.replaceChildren(h('div', { class: 'empty' }, e.message)); }
  };
  let appList = null;
  const activateApp = async () => {
    if (appList === null) { try { appList = (await get('/apps')).items || []; } catch { appList = []; } }
    const opts = appList.map((a) => ({ value: String(a.code ?? a.nameApp ?? a.id ?? ''), label: `${a.name ?? a.title ?? a.code ?? a.id}${a.code ? ` (${a.code})` : ''}` })).filter((o) => o.value);
    return activateAppForm(opts);
  };
  const activateAppForm = (opts) => formModal('Ativar em aplicativo', [
    opts.length
      ? { name: 'nameApp', label: 'Aplicativo', type: 'select', required: true, placeholder: 'Escolha o aplicativo', options: opts }
      : { name: 'nameApp', label: 'Código do aplicativo', required: true, max: 60, hint: 'Campo "code" do aplicativo no fornecedor.' },
    { name: 'mac', label: 'MAC ou código do dispositivo', max: 64, hint: 'Exatamente como aparece no aplicativo do cliente. No Max Player, deixe em branco.' },
    { name: 'namePlaylist', label: 'Nome da playlist', required: true, max: 30 },
    { name: 'deviceKey', label: 'Device key (se o app exigir)', max: 64 },
  ], {
    submitLabel: 'Solicitar ativação',
    note: opts.length ? 'A ativação é processada em segundo plano. O resultado final aparece em "Consultar ativações".' : 'Não foi possível carregar a lista de aplicativos (GET /app-activations/apps), por isso o código é digitado. A ativação é processada em segundo plano.',
    onSubmit: async (v, m) => {
      await post(`/customers/${id}/apps`, { nameApp: v.nameApp, mac: v.mac, namePlaylist: v.namePlaylist, deviceKey: v.deviceKey || undefined });
      m.close();
      toast('Pedido enviado. Isso ainda não confirma a ativação: acompanhe o status abaixo.');
      loadApps();
    },
  });

  // ---------- Credenciais ----------
  let shown = false;
  const passText = h('code', { class: 'num' }, '••••••••');
  const eyeBtn = h('button', { class: 'btn btn-ghost btn-sm', 'aria-label': 'Mostrar senha' }, icon('eye', 18));
  eyeBtn.onclick = () => {
    shown = !shown;
    passText.textContent = shown ? c.password || '—' : '••••••••';
    eyeBtn.replaceChildren(icon(shown ? 'eyeOff' : 'eye', 18));
    eyeBtn.setAttribute('aria-label', shown ? 'Ocultar senha' : 'Mostrar senha');
  };

  const isTrial = c.isTrial === 1;
  const waLink = waHref(c.whatsapp, c.profile?.phone);

  return h('div', {},
    h('div', { class: 'page-head' },
      h('a', { class: 'btn btn-ghost btn-sm', href: isTrial ? '#/testes' : '#/clientes' }, icon('back', 18), isTrial ? 'Contas de teste' : 'Clientes'),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn btn-sm', onclick: () => navigate(`#/clientes/${id}`) }, icon('refresh', 16), 'Atualizar')),

    h('section', { class: 'panel', style: null },
      h('div', { class: 'profile-head' },
        h('div', { class: 'ident' },
          h('div', {}, pill(c.situation)),
          h('h1', {}, displayName(c)),
          h('p', { class: 'muted num' }, [c.profile?.name ? c.username : null, `ID ${c.id}`, c.planName].filter(Boolean).join(' · '))),
        meter(c, { big: true })),
      h('div', { class: 'actions' },
        isTrial
          ? h('button', { class: 'btn btn-primary', onclick: activateTrial }, icon('zap', 18), 'Converter em cliente')
          : h('button', { class: 'btn btn-primary', onclick: renew }, icon('refresh', 18), 'Renovar'),
        isTrial ? h('button', { class: 'btn', onclick: () => openTrialEmail(c.id, c.profile?.email, reload) }, icon('mail', 18), 'Enviar e-mail do teste') : null,
        orderWaButton({ phones: [c.whatsapp, c.profile?.phone, data.waMessage?.phone], text: data.waMessage?.text, ref: data.waMessage?.ref, cls: 'btn', size: 18 }),
        h('button', { class: 'btn', onclick: () => openPayLink(c.id) }, icon('wallet', 18), 'Link de pagamento'),
        h('button', { class: 'btn', onclick: () => openPromo(`l${c.id}`) }, icon('whatsapp', 18), 'Enviar promoção'),
        h('button', { class: 'btn', onclick: bonus }, icon('clock', 18), '+48 horas'),
        h('button', { class: `btn ${c.status === 1 ? 'btn-danger' : ''}`, onclick: toggleBlock }, icon(c.status === 1 ? 'lock' : 'unlock', 18), c.status === 1 ? 'Bloquear' : 'Desbloquear'),
        h('button', { class: 'btn', onclick: addPayment }, icon('wallet', 18), 'Registrar pagamento'),
        h('button', { class: 'btn', onclick: edit }, icon('edit', 18), 'Editar'),
        h('button', { class: 'btn', onclick: changePlan }, icon('layers', 18), 'Plano'),
        h('button', { class: 'btn', onclick: activateApp }, icon('tv', 18), 'Ativar app'),
        h('button', { class: 'btn', onclick: recreate }, icon('key', 18), 'Nova senha'),
        h('button', { class: 'btn', onclick: logoutPortal }, icon('logout', 18), 'Desconectar do portal'),
        waLink ? h('a', { class: 'btn', href: waLink, target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp', 18), 'WhatsApp') : null,
        h('button', { class: 'btn btn-danger', onclick: remove }, icon('trash', 18), 'Excluir'))),

    h('div', { class: 'grid grid-2' },
      h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', {}, 'Acesso e contato')),
        h('dl', { class: 'kv' },
          h('dt', {}, 'Usuário'), h('dd', {}, h('span', { class: 'secret' }, h('code', {}, c.username),
            h('button', { class: 'btn btn-ghost btn-sm', 'aria-label': 'Copiar usuário', onclick: () => copyText(c.username) }, icon('copy', 16)))),
          h('dt', {}, 'Senha'), h('dd', {}, h('span', { class: 'secret' }, passText, eyeBtn,
            h('button', { class: 'btn btn-ghost btn-sm', 'aria-label': 'Copiar senha', onclick: () => copyText(c.password || '') }, icon('copy', 16)))),
          h('dt', {}, 'WhatsApp'), h('dd', { class: 'num' }, c.whatsapp || '—'),
          h('dt', {}, 'E-mail'), h('dd', {}, c.profile?.email || '—'),
          h('dt', {}, 'Telefone'), h('dd', { class: 'num' }, c.profile?.phone || '—'),
          h('dt', {}, 'País'), h('dd', {}, c.country || c.profile?.country || '—'),
          h('dt', {}, 'Cadastro'), h('dd', { class: 'num' }, fmtDate(c.createdAt)),
          h('dt', {}, 'Obs. na API'), h('dd', {}, c.notes || '—'),
          h('dt', {}, 'Obs. internas'), h('dd', {}, c.profile?.internalNotes || '—'))),
      h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', {}, 'Plano')),
        h('dl', { class: 'kv' },
          h('dt', {}, 'Plano'), h('dd', {}, c.planName || '—'),
          h('dt', {}, 'Pacote IPTV'), h('dd', {}, c.packageIptvName || (c.packageIptv ?? '—')),
          h('dt', {}, 'Pacote P2P'), h('dd', {}, c.packageP2pName || c.packageP2p || '—'),
          h('dt', {}, 'Adicionais'), h('dd', {}, c.addons.length ? c.addons.map((a) => a.name || `#${a.id}`).join(', ') : 'Nenhum'),
          h('dt', {}, 'Conexões'), h('dd', { class: 'num' }, c.maxConnections ?? '—'),
          h('dt', {}, 'Vencimento'), h('dd', { class: 'num' }, fmtDateTime(c.expDate)),
          h('dt', {}, 'Último pagamento'), h('dd', { class: 'num' }, c.lastPaidAt ? fmtDate(c.lastPaidAt) : '—')))),

    h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', {}, 'Pagamentos'), h('span', { class: 'spacer' }),
        h('button', { class: 'btn btn-sm', onclick: addPayment }, icon('plus', 16), 'Registrar')),
      data.payments.length
        ? h('div', { class: 'rows' }, data.payments.map((p) => h('div', { class: 'row' },
          h('div', { class: 'who' },
            h('strong', { class: 'num' }, `${fmtMoney(p.amount_cents)} · ${METHODS[p.method] || p.method}`),
            h('span', { class: 'num' }, [fmtDate(p.paid_at), p.period_days ? `${p.period_days} dia(s)` : null, p.period_months ? `${p.period_months} mês(es)` : null, p.reference, p.status === 'void' ? `estornado: ${p.void_reason}` : null].filter(Boolean).join(' · '))),
          p.status === 'void' ? h('span', { class: 'pill expired' }, 'Estornado')
            : h('button', { class: 'btn btn-ghost btn-sm', onclick: () => voidPayment(p) }, 'Estornar'))))
        : empty('Nenhum pagamento registrado para este cliente.')),

    h('section', { class: 'panel' },
      h('div', { class: 'panel-head' }, h('h2', {}, `E-mails enviados (${data.emails.items.length})`)),
      data.emails.optout ? h('p', { class: 'hint', style: 'padding:0 16px' }, 'Este cliente pediu para não receber promoções.') : null,
      data.emails.items.length
        ? h('div', { class: 'rows' }, data.emails.items.map((m) => h('div', { class: 'row' },
          h('div', { class: 'who' }, h('strong', { style: 'white-space:normal' }, m.label), h('span', { class: 'num' }, fmtDateTime(m.sentAt))), mailPill(m.status))))
        : empty(data.emails.email ? 'Nenhum e-mail automático enviado para este cliente.' : 'Este cliente não tem e-mail cadastrado, por isso não recebe nada.')),

    h('div', { class: 'grid grid-2' },
      h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', {}, 'Histórico de operações')),
        data.history.length
          ? h('ul', { class: 'timeline' }, data.history.map((a) => h('li', {},
            h('span', { class: `dot ${a.ok ? '' : 'fail'}` }),
            h('span', {}, `${actionLabel(a.action)}${a.detail ? ' · ' + a.detail : ''}`),
            h('small', {}, `${a.actor_name || a.actor_type} · ${fmtDateTime(a.at)}`))))
          : empty('Nenhuma operação registrada.')),
      h('div', { class: 'grid' },
        h('section', { class: 'panel' },
          h('div', { class: 'panel-head' }, h('h2', {}, 'Ativações em apps'), h('span', { class: 'spacer' }),
            h('button', { class: 'btn btn-sm', onclick: activateApp }, icon('plus', 16), 'Ativar')),
          appsBox),
        h('section', { class: 'panel' },
          h('div', { class: 'panel-head' }, h('h2', {}, 'Chamados de suporte')),
          data.tickets.length
            ? h('div', { class: 'rows' }, data.tickets.map((t) => h('a', { class: 'row', href: `#/suporte/${t.id}` },
              h('div', { class: 'who' }, h('strong', {}, t.subject), h('span', {}, fmtDateTime(t.updated_at))),
              h('span', { class: `pill ${t.status === 'open' ? 'expiring' : t.status === 'answered' ? 'active' : ''}` },
                { open: 'Aguardando', answered: 'Respondido', closed: 'Encerrado' }[t.status]))))
            : empty('Nenhum chamado aberto por este cliente.')))));
}
