import { h, icon, fmtDate, empty, formModal, confirmModal, toast } from '../ui.js';
import { get, post, put, del } from '../api.js';

export async function renderReferrals({ navigate }) {
  const [data, cfg] = await Promise.all([get('/referrals'), get('/settings')]);

  // Configuração do desconto da indicação
  const pct = h('input', { class: 'input', type: 'number', min: 0, max: 100, value: cfg.settings.referral_discount_percent ?? 10, style: 'max-width:120px' });
  const pctSave = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    pctSave.disabled = true;
    try { await put('/settings', { referral_discount_percent: Number(pct.value) || 0 }); toast('Desconto salvo.'); }
    catch (e) { toast(e.message, 'err'); } finally { pctSave.disabled = false; }
  } }, 'Salvar');
  const pctPanel = h('section', { class: 'panel panel-pad form-grid' },
    h('h3', {}, 'Desconto da indicação'),
    h('p', { class: 'muted' }, 'Desconto que o código de um cliente dá para quem usa (novo assinante) no checkout. Vale só para planos de 1 mês (30 dias) ou mais.'),
    h('div', { class: 'btn-row', style: 'align-items:flex-end' },
      h('div', { class: 'field' }, h('label', {}, 'Desconto (%)'), pct), pctSave));

  const register = () => formModal('Registrar indicação', [
    { name: 'code', label: 'Código de indicação (de quem indicou)', max: 20, placeholder: 'Ex.: WAPP3F9K2', hint: 'O cliente vê o código dele na aba "Conta" do portal.' },
    { name: 'referrerUsername', label: 'OU usuário de quem indicou', max: 60, placeholder: 'usuario_do_cliente' },
    { name: 'referred_label', label: 'Quem foi indicado (nome/WhatsApp)', max: 80, placeholder: 'Ex.: Maria (85 9 9999-9999)' },
    { name: 'reward_days', label: 'Bônus a conceder (dias)', type: 'number', min: 0, max: 3650, value: 0, hint: 'Apenas registro. Para dar os dias, use "Renovar/+dias" na ficha do cliente que indicou.' },
  ], {
    submitLabel: 'Registrar indicação',
    note: 'Use quando um cliente novo chegar por indicação de outro. Informe o código OU o usuário de quem indicou.',
    onSubmit: async (v, m) => {
      await post('/referrals', {
        code: v.code || undefined, referrerUsername: v.referrerUsername || undefined,
        referred_label: v.referred_label || undefined, reward_days: Number(v.reward_days) || 0,
      });
      m.close(); toast('Indicação registrada.'); navigate(location.hash || '#/indicacoes');
    },
  });

  const remove = async (r) => {
    if (!(await confirmModal('Excluir indicação', `Excluir a indicação de ${r.referrerName}?`, { confirmLabel: 'Excluir', danger: true }))) return;
    try { await del(`/referrals/${r.id}`); toast('Indicação excluída.'); navigate(location.hash || '#/indicacoes'); }
    catch (e) { toast(e.message, 'err'); }
  };

  const list = data.items.length
    ? h('div', { class: 'rows cards' }, data.items.map((r) =>
      h('div', { class: 'row card-row' },
        h('div', { class: 'row-main', style: 'grid-template-columns:1fr auto;cursor:default' },
          h('div', { class: 'who' },
            h('strong', {}, `${r.referrerName} indicou ${r.referredLabel || '—'}`),
            h('span', {}, [`código ${r.code}`, fmtDate(r.createdAt), r.rewardDays ? `${r.rewardDays} dia(s) de bônus` : null].filter(Boolean).join(' · '))),
          h('span', { class: `pill ${r.status === 'confirmed' ? 'active' : 'expiring'}` }, r.status === 'confirmed' ? 'Confirmada' : 'Pendente')),
        h('button', { class: 'btn btn-ghost btn-sm btn-danger', onclick: () => remove(r), 'aria-label': 'Excluir' }, icon('trash', 18)))))
    : empty('Nenhuma indicação registrada ainda. Quando um cliente novo chegar por indicação, registre aqui.');

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Indicações'),
      h('span', { class: 'muted num' }, `${data.totalConfirmed} confirmada(s)`),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn btn-primary', onclick: register }, icon('plus', 18), 'Registrar indicação')),
    h('p', { class: 'muted' }, 'Cada cliente tem um código de indicação na aba "Conta" do portal. Quando alguém assinar por indicação, registre aqui e, se quiser, dê o bônus na ficha do cliente que indicou.'),
    pctPanel,
    h('section', { class: 'panel panel-plain' }, list));
}
