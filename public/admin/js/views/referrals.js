import { h, icon, fmtDate, empty, formModal, confirmModal, toast } from '../ui.js';
import { get, post, put, del } from '../api.js';

export async function renderReferrals({ navigate }) {
  const [data, cfg] = await Promise.all([get('/referrals'), get('/settings')]);
  const reload = () => navigate(location.hash || '#/indicacoes');

  // Configuração: desconto para quem usa + dias de bônus para quem indicou.
  const pct = h('input', { class: 'input', type: 'number', min: 0, max: 100, value: cfg.settings.referral_discount_percent ?? 10, style: 'max-width:120px' });
  const days = h('input', { class: 'input', type: 'number', min: 0, max: 3650, value: cfg.settings.referral_bonus_days ?? 15, style: 'max-width:120px' });
  const cfgSave = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    cfgSave.disabled = true;
    try { await put('/settings', { referral_discount_percent: Number(pct.value) || 0, referral_bonus_days: Number(days.value) || 0 }); toast('Configuração salva.'); }
    catch (e) { toast(e.message, 'err'); } finally { cfgSave.disabled = false; }
  } }, 'Salvar');
  const cfgPanel = h('section', { class: 'panel panel-pad form-grid' },
    h('h3', {}, 'Regras da indicação'),
    h('div', { class: 'form-grid two' },
      h('div', { class: 'field' }, h('label', {}, 'Desconto para quem usa o código (%)'), pct, h('span', { class: 'hint' }, 'No checkout, só para planos de 1 mês ou mais.')),
      h('div', { class: 'field' }, h('label', {}, 'Bônus para quem indicou (dias)'), days, h('span', { class: 'hint' }, 'Dias somados ao acesso do cliente que indicou, por indicação.'))),
    h('div', {}, cfgSave));

  const register = () => formModal('Registrar indicação', [
    { name: 'code', label: 'Código de indicação (de quem indicou)', max: 20, placeholder: 'Ex.: WAPP3F9K2', hint: 'O cliente vê o código dele na aba "Conta" do portal.' },
    { name: 'referrerUsername', label: 'OU usuário de quem indicou', max: 60, placeholder: 'usuario_do_cliente' },
    { name: 'referred_label', label: 'Quem foi indicado (nome/WhatsApp)', max: 80, placeholder: 'Ex.: Maria (85 9 9999-9999)' },
  ], {
    submitLabel: 'Registrar indicação',
    note: 'Use quando um cliente novo chegar por indicação de outro. Depois de registrar, clique em "Aplicar bônus" para somar os dias ao cliente que indicou.',
    onSubmit: async (v, m) => {
      await post('/referrals', { code: v.code || undefined, referrerUsername: v.referrerUsername || undefined, referred_label: v.referred_label || undefined });
      m.close(); toast('Indicação registrada.'); reload();
    },
  });

  const applyBonus = async (r) => {
    if (!(await confirmModal('Aplicar bônus', `Somar ${cfg.settings.referral_bonus_days ?? 15} dias ao acesso de ${r.referrerName}? Isso usa créditos da sua conta no fornecedor.`, { confirmLabel: 'Aplicar bônus' }))) return;
    try { const res = await post(`/referrals/${r.id}/bonus`); toast(`Bônus aplicado: +${res.result?.days || ''} dias.`); reload(); }
    catch (e) { toast(e.message, 'err'); }
  };
  const remove = async (r) => {
    if (!(await confirmModal('Excluir indicação', `Excluir a indicação de ${r.referrerName}?`, { confirmLabel: 'Excluir', danger: true }))) return;
    try { await del(`/referrals/${r.id}`); toast('Indicação excluída.'); reload(); }
    catch (e) { toast(e.message, 'err'); }
  };

  const list = data.items.length
    ? h('div', { class: 'rows cards' }, data.items.map((r) =>
      h('div', { class: 'row card-row' },
        h('div', { class: 'row-main', style: 'grid-template-columns:1fr auto;cursor:default' },
          h('div', { class: 'who' },
            h('strong', {}, `${r.referrerName} indicou ${r.referredLabel || '—'}`),
            h('span', {}, [`código ${r.code}`, fmtDate(r.createdAt), r.bonusApplied ? `✓ +${r.rewardDays} dias aplicados` : 'bônus pendente'].filter(Boolean).join(' · '))),
          h('span', { class: `pill ${r.bonusApplied ? 'active' : 'expiring'}` }, r.bonusApplied ? 'Bônus dado' : 'Bônus pendente')),
        r.bonusApplied
          ? null
          : h('button', { class: 'btn btn-sm btn-primary', onclick: () => applyBonus(r), title: 'Somar os dias ao cliente que indicou' }, icon('zap', 16), 'Aplicar bônus'),
        h('button', { class: 'btn btn-ghost btn-sm btn-danger', onclick: () => remove(r), 'aria-label': 'Excluir' }, icon('trash', 18)))))
    : empty('Nenhuma indicação registrada ainda. Quando um cliente novo chegar por indicação, registre aqui.');

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Indicações'),
      h('span', { class: 'muted num' }, `${data.totalConfirmed} confirmada(s)`),
      h('div', { class: 'spacer' }),
      h('button', { class: 'btn btn-primary', onclick: register }, icon('plus', 18), 'Registrar indicação')),
    h('div', { class: 'note-box' },
      h('strong', {}, 'Bônus automático: '),
      'quando o Mercado Pago estiver conectado, o bônus de dias entra sozinho assim que o indicado pagar. Por enquanto, registre a indicação e clique em ',
      h('strong', {}, '"Aplicar bônus"'), ' para somar os dias ao cliente que indicou.'),
    cfgPanel,
    h('section', { class: 'panel panel-plain' }, list));
}
