// Gestão de Indicações (programa "Indique e Ganhe"): clientes com código, comissões,
// verificação (Mercado Pago + fornecedor), saques (Pix/dias) e aprovação manual.
import { h, icon, spinner, errorBox, empty, fmtDate, fmtMoney, toast, modal, confirmModal } from '../ui.js';
import { get, post, put } from '../api.js';

const COMM = {
  pending: ['Aguardando', 'pill'],
  valid: ['Válida', 'pill active'],
  redeemed: ['Resgatada', 'pill active'],
  invalid: ['Inválida', 'pill danger'],
  paid: ['Paga', 'pill active'],
};
const parseReais = (s) => Math.round((parseFloat(String(s).replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.')) || 0) * 100);
const brl = (c) => fmtMoney(c);
const kindLabel = (p) => (p.kind === 'pix' ? 'Pix' : `Troca por ${p.days} dia(s)`);

export async function renderIndicacoes({ navigate }) {
  const wrap = h('div', { class: 'view' });
  wrap.replaceChildren(spinner());
  let data;
  try { data = await get('/indicacoes'); } catch (e) { wrap.replaceChildren(errorBox(e.message)); return wrap; }
  const reload = () => navigate('#/indicacoes');
  const cfg = data.config || {};

  // ---------- Configuração (regras e valores) ----------
  const money = (c, def) => ((c ?? def) / 100).toFixed(2).replace('.', ',');
  const enabled = h('input', { type: 'checkbox' }); enabled.checked = cfg.enabled !== false;
  const pct = h('input', { class: 'input', type: 'number', min: 0, max: 100, value: cfg.discountPercent ?? 10, style: 'max-width:110px' });
  const comm1 = h('input', { class: 'input', inputmode: 'decimal', value: money(cfg.commissionCents, 1000), style: 'max-width:120px' });
  const comm3 = h('input', { class: 'input', inputmode: 'decimal', value: money(cfg.commission3mCents, 1500), style: 'max-width:120px' });
  const comm6 = h('input', { class: 'input', inputmode: 'decimal', value: money(cfg.commission6mCents, 2000), style: 'max-width:120px' });
  const comm12 = h('input', { class: 'input', inputmode: 'decimal', value: money(cfg.commission12mCents, 3000), style: 'max-width:120px' });
  const minp = h('input', { class: 'input', inputmode: 'decimal', value: money(cfg.minPayoutCents, 5000), style: 'max-width:120px' });
  const cfgSave = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    cfgSave.disabled = true;
    try {
      await put('/settings', {
        referral_program_enabled: enabled.checked,
        referral_discount_percent: Number(pct.value) || 0,
        referral_commission_cents: parseReais(comm1.value),
        referral_commission_3m_cents: parseReais(comm3.value),
        referral_commission_6m_cents: parseReais(comm6.value),
        referral_commission_12m_cents: parseReais(comm12.value),
        referral_min_payout_cents: parseReais(minp.value),
      });
      toast('Regras salvas.');
    } catch (e) { toast(e.message, 'err'); } finally { cfgSave.disabled = false; }
  } }, 'Salvar regras');
  const cfgPanel = h('section', { class: 'panel panel-pad form-grid' },
    h('h3', {}, 'Regras do programa'),
    h('label', { class: 'switch' }, enabled, h('span', {}, 'Programa "Indique e Ganhe" ativo')),
    h('div', { class: 'field' }, h('label', {}, 'Desconto para quem usa o código (%)'), pct, h('span', { class: 'hint' }, 'No checkout, só em planos de 1 mês ou mais.')),
    h('h4', { style: 'margin:4px 0 0' }, 'Comissão por compra (conforme o plano)'),
    h('div', { class: 'form-grid two' },
      h('div', { class: 'field' }, h('label', {}, '1 mês (R$)'), comm1),
      h('div', { class: 'field' }, h('label', {}, '3 meses (R$)'), comm3),
      h('div', { class: 'field' }, h('label', {}, '6 meses (R$)'), comm6),
      h('div', { class: 'field' }, h('label', {}, '1 ano (R$)'), comm12)),
    h('div', { class: 'field' }, h('label', {}, 'Saque mínimo em dinheiro (R$)'), minp),
    h('p', { class: 'hint' }, 'A troca por dias usa os preços reais dos seus planos (1 mês, 3 meses, 1 ano…). Os 15 dias saem pela metade do valor do plano mensal. Nada a configurar aqui.'),
    h('div', {}, cfgSave));

  // ---------- Saques pendentes ----------
  const payoutsPanel = h('section', { class: 'panel panel-pad form-grid' },
    h('h3', {}, 'Saques aguardando'),
    data.payouts.length
      ? h('div', { class: 'rows' }, data.payouts.map((p) => payoutRow(p, reload)))
      : empty('Nenhum saque aguardando.'));

  // ---------- Clientes com indicações ----------
  const clientsPanel = h('section', { class: 'panel panel-pad form-grid' },
    h('h3', {}, 'Clientes com indicações'),
    data.clients.length
      ? h('div', { class: 'rows' }, data.clients.map((c) => h('div', { class: 'row', style: 'cursor:pointer', onclick: () => openClient(c, reload) },
        h('div', { class: 'who' },
          h('strong', {}, `${c.name} `, h('code', { style: 'font-size:.8rem;opacity:.8' }, c.code)),
          h('span', { class: 'muted', style: 'font-size:.85rem' }, `${c.total} indicação(ões) · ${c.pending} aguardando · ${c.approved} aprovadas${c.invalid ? ` · ${c.invalid} inválidas` : ''}`)),
        h('div', { style: 'text-align:right' },
          h('strong', {}, brl(c.availableCents)),
          h('div', { class: 'muted', style: 'font-size:.78rem' }, c.paidCents ? `pago ${brl(c.paidCents)}` : 'disponível')))))
      : empty('Ainda não há indicações com comissão. Elas aparecem aqui quando um cliente comprar usando um código.'));

  // ---------- Ajuste manual de saldo (testes/correções) ----------
  const adjCode = h('input', { class: 'input', placeholder: 'Código (ex.: WAPPA90ND)', style: 'text-transform:uppercase' });
  const adjVal = h('input', { class: 'input', inputmode: 'decimal', placeholder: 'Valor R$ (ex.: 50)', style: 'max-width:150px' });
  const adjMsg = h('div', { class: 'muted', style: 'font-size:.85rem' });
  const adjBtn = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    const code = adjCode.value.trim().toUpperCase();
    const reais = parseFloat(String(adjVal.value).replace(',', '.'));
    if (!code || !reais) { adjMsg.className = 'coupon-msg err'; adjMsg.textContent = 'Informe o código e o valor.'; return; }
    adjBtn.disabled = true; adjMsg.className = 'muted'; adjMsg.textContent = 'Aplicando…';
    try {
      const r = await post('/indicacoes/credit', { code, reais, note: 'Ajuste manual (teste)' });
      const tipo = r.kind === 'aff' ? 'colaborador' : 'cliente';
      adjMsg.className = 'coupon-msg ok';
      adjMsg.textContent = `✓ ${reais >= 0 ? 'Creditado' : 'Debitado'} em ${code} (${tipo}). Saldo disponível: ${brl(r.balance.availableCents)}.`;
      toast('Saldo ajustado.');
    } catch (e) { adjMsg.className = 'coupon-msg err'; adjMsg.textContent = e.message; } finally { adjBtn.disabled = false; }
  } }, 'Aplicar');
  const adjustPanel = h('section', { class: 'panel panel-pad form-grid' },
    h('h3', {}, 'Ajustar saldo (teste)'),
    h('p', { class: 'hint' }, 'Credita (ou debita, com valor negativo) o saldo da conta pelo código — serve para testar o fluxo de saque. Fica registrado no histórico.'),
    h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap;align-items:flex-end' },
      h('div', { class: 'field', style: 'flex:1;min-width:180px' }, h('label', {}, 'Código'), adjCode),
      h('div', { class: 'field' }, h('label', {}, 'Valor (R$)'), adjVal),
      h('div', {}, adjBtn)),
    adjMsg);

  // ---------- Materiais de divulgação (banners, vídeos, textos) ----------
  const TYPES = [['image', 'Banner (imagem)'], ['video', 'Vídeo'], ['text', 'Texto pronto']];
  let assets = Array.isArray(data.marketing) ? data.marketing.map((a) => ({ ...a })) : [];
  const assetsBox = h('div', { class: 'rows' });
  const renderAssets = () => {
    assetsBox.replaceChildren(...(assets.length ? assets.map((a, i) => {
      const typeSel = h('select', { class: 'input', style: 'max-width:160px', onchange: (e) => { a.type = e.target.value; } },
        TYPES.map(([v, l]) => h('option', { value: v, selected: a.type === v ? 'selected' : undefined }, l)));
      const title = h('input', { class: 'input', placeholder: 'Título (ex.: Banner promo)', value: a.title || '', oninput: (e) => { a.title = e.target.value; } });
      const url = h('input', { class: 'input', placeholder: a.type === 'text' ? 'Texto da mensagem' : 'https://link da imagem/vídeo', value: a.url || '', oninput: (e) => { a.url = e.target.value; } });
      const del = h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => { assets.splice(i, 1); renderAssets(); } }, icon('trash', 15));
      return h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap;align-items:flex-end' },
        h('div', { class: 'field', style: 'min-width:150px' }, h('label', {}, 'Tipo'), typeSel),
        h('div', { class: 'field', style: 'flex:1;min-width:150px' }, h('label', {}, 'Título'), title),
        h('div', { class: 'field', style: 'flex:2;min-width:200px' }, h('label', {}, a.type === 'text' ? 'Texto' : 'Link'), url),
        h('div', {}, del));
    }) : [empty('Nenhum material ainda. Adicione banners, vídeos ou textos prontos para seus colaboradores divulgarem.')]));
  };
  renderAssets();
  const addAsset = h('button', { class: 'btn', type: 'button', onclick: () => { assets.push({ type: 'image', title: '', url: '' }); renderAssets(); } }, icon('plus', 16), 'Adicionar material');
  const saveAssets = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    saveAssets.disabled = true;
    try {
      const clean = assets.map((a) => ({ type: a.type, title: (a.title || '').trim(), url: (a.url || '').trim() })).filter((a) => a.url);
      await put('/settings', { marketing_assets: clean });
      toast('Materiais salvos. Já aparecem no portal do colaborador.');
    } catch (e) { toast(e.message, 'err'); } finally { saveAssets.disabled = false; }
  } }, 'Salvar materiais');
  const marketingPanel = h('section', { class: 'panel panel-pad form-grid' },
    h('h3', {}, 'Materiais de divulgação'),
    h('p', { class: 'hint' }, 'Banners (link de imagem), vídeos (link do YouTube/Drive/arquivo) e textos prontos. Aparecem na aba "Divulgação" do portal do colaborador, com botões de copiar/compartilhar.'),
    assetsBox,
    h('div', { class: 'btn-row' }, addAsset, saveAssets));

  wrap.replaceChildren(
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Gestão de Indicações'),
      h('p', { class: 'muted' }, 'Comissões em dinheiro, verificação pela API e pagamentos manuais.'))),
    cfgPanel, adjustPanel, marketingPanel, payoutsPanel, clientsPanel);
  return wrap;
}

// Linha de um saque com ações (marcar pago / recusar).
function payoutRow(p, reload) {
  const pay = h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: async () => {
    const proof = prompt('Identificador/comprovante do Pix (opcional):') ?? '';
    if (!(await confirmModal('Marcar como pago', `Confirmar pagamento de ${brl(p.amountCents)} para ${p.clientName}? Isso debita o saldo do cliente.`, { confirmLabel: 'Marcar como pago' }))) return;
    try { await post(`/payouts/${p.id}/pay`, { proof }); toast('Saque marcado como pago.'); reload(); } catch (e) { toast(e.message, 'err'); }
  } }, 'Marcar como pago');
  const rej = h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => {
    if (!(await confirmModal('Recusar saque', `Recusar a solicitação de ${p.clientName}? O valor volta ao saldo dele.`, { confirmLabel: 'Recusar', danger: true }))) return;
    try { await post(`/payouts/${p.id}/reject`, { reason: '' }); toast('Saque recusado.'); reload(); } catch (e) { toast(e.message, 'err'); }
  } }, 'Recusar');
  return h('div', { class: 'row' },
    h('div', { class: 'who' },
      h('strong', {}, `${p.clientName} — ${kindLabel(p)}`),
      h('span', { class: 'muted', style: 'font-size:.85rem' }, `${brl(p.amountCents)}${p.kind === 'pix' && p.pixMasked ? ` · Pix ${p.pixMasked}` : ''} · ${p.status === 'processing' ? 'processando' : 'em análise'} · ${fmtDate(p.createdAt)}`)),
    h('div', { class: 'btn-row' }, pay, rej));
}

// Detalhe de um cliente OU colaborador: comissões + verificação + aprovação manual.
async function openClient(c, reload) {
  const isAff = c.kind === 'aff';
  const detailUrl = isAff ? `/indicacoes/aff/${c.id}` : `/indicacoes/${c.id}`;
  const verifyUrl = isAff ? `/indicacoes/verify-aff/${c.id}` : `/indicacoes/verify-client/${c.id}`;
  let d;
  try { d = await get(detailUrl); } catch (e) { toast(e.message, 'err'); return; }
  const body = h('div', { class: 'form-grid' });
  const m = modal(`Indicações de ${d.name}`, body);
  const render = (data) => {
    const b = data.balance;
    const verifyAll = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
      verifyAll.disabled = true; verifyAll.textContent = 'Verificando…';
      try { const r = await post(verifyUrl, {}); toast(`Verificadas ${r.results.length} indicação(ões).`); render(await get(detailUrl)); }
      catch (e) { toast(e.message, 'err'); } finally { verifyAll.disabled = false; verifyAll.textContent = 'VERIFICAR INDICAÇÕES'; }
    } }, 'VERIFICAR INDICAÇÕES');

    const commRow = (c) => {
      const [label, cls] = COMM[c.status] || [c.status, 'pill'];
      const verify = h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => {
        verify.disabled = true;
        try { const r = await post(`/indicacoes/commission/${c.id}/verify`, {}); toast(r.note || r.status, r.status === 'invalid' ? 'err' : 'ok'); render(await get(detailUrl)); }
        catch (e) { toast(e.message, 'err'); verify.disabled = false; }
      } }, 'Verificar');
      const manual = (st, txt) => h('button', { class: 'btn btn-sm', type: 'button', onclick: async () => {
        if (!(await confirmModal(txt, `Marcar a comissão de ${c.buyer} como "${txt}" manualmente?`, { confirmLabel: txt, danger: st === 'invalid' }))) return;
        try { await post(`/indicacoes/commission/${c.id}/status`, { status: st }); toast('Atualizado.'); render(await get(detailUrl)); } catch (e) { toast(e.message, 'err'); }
      } }, txt);
      const canAct = !['paid', 'redeemed'].includes(c.status);
      return h('div', { class: 'panel panel-pad', style: 'margin:0' },
        h('div', { class: 'row', style: 'padding:0' },
          h('div', { class: 'who' },
            h('strong', {}, c.buyer, ' ', h('span', { class: cls }, label)),
            h('span', { class: 'muted', style: 'font-size:.82rem' }, `${brl(c.amountCents)} · ${fmtDate(c.createdAt)} · pedido `, h('code', {}, c.orderRef))),
          h('strong', {}, brl(c.amountCents))),
        c.note ? h('p', { class: 'muted', style: 'font-size:.82rem;margin:6px 0 0' }, c.note) : null,
        h('div', { class: 'btn-row', style: 'margin-top:8px' },
          canAct ? verify : null,
          h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { navigator.clipboard?.writeText(c.orderRef); toast('Ref copiada. Procure na aba "Pedidos do checkout".'); } }, 'Copiar ref do pedido'),
          canAct ? manual('valid', 'Aprovar') : null,
          canAct ? manual('invalid', 'Recusar') : null));
    };

    body.replaceChildren(
      h('div', { class: 'panel panel-pad', style: 'margin:0;display:flex;justify-content:space-between;align-items:center' },
        h('div', {}, h('strong', { style: 'font-size:1.2rem' }, brl(b.availableCents)), h('div', { class: 'muted', style: 'font-size:.8rem' }, 'saldo disponível')),
        h('div', { style: 'text-align:right' },
          h('div', { class: 'muted', style: 'font-size:.82rem' }, `${b.approvedCount} aprovadas · ${b.pendingCount} aguardando · ${b.rejectedCount} inválidas`),
          h('div', { class: 'muted', style: 'font-size:.82rem' }, `recebido ${brl(b.paidCents)} · reservado ${brl(b.reservedCents)}`))),
      d.pixKey ? h('p', { class: 'muted', style: 'font-size:.84rem' }, `Chave Pix: ${d.pixKey.masked} (${d.pixKey.type})`) : null,
      h('div', {}, verifyAll),
      h('h4', { style: 'margin:4px 0 0' }, 'Comissões'),
      data.commissions.length ? h('div', { class: 'form-grid' }, data.commissions.map(commRow)) : empty('Nenhuma comissão.'),
      data.payouts.length ? h('h4', { style: 'margin:8px 0 0' }, 'Saques do cliente') : null,
      data.payouts.length ? h('div', { class: 'rows' }, data.payouts.map((p) => h('div', { class: 'row' },
        h('div', { class: 'who' }, h('strong', {}, kindLabel(p)), h('span', { class: 'muted', style: 'font-size:.82rem' }, `${brl(p.amountCents)} · ${p.status} · ${fmtDate(p.createdAt)}`)),
        p.status === 'processing' || p.status === 'review'
          ? h('button', { class: 'btn btn-sm btn-primary', onclick: async () => { if (!(await confirmModal('Marcar como pago', `Confirmar ${brl(p.amountCents)} para ${d.name}?`, { confirmLabel: 'Marcar como pago' }))) return; try { await post(`/payouts/${p.id}/pay`, {}); toast('Pago.'); const fresh = await get(detailUrl); render(fresh); reload(); } catch (e) { toast(e.message, 'err'); } } }, 'Marcar como pago')
          : null))) : null);
  };
  render(d);
}
