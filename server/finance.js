// Agregação financeira por período + geração do relatório em PDF.
import { all } from './db.js';
import { cachedLines } from './lines.js';
import { createPdf } from './pdf.js';

const METHOD_LABELS = { pix: 'Pix', cartao: 'Cartão', dinheiro: 'Dinheiro', transferencia: 'Transferência', boleto: 'Boleto', outro: 'Outro' };
const fmtBRL = (cents) => (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fmtDay = (iso) => { try { return new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }); } catch { return iso; } };

// Converte uma data AAAA-MM-DD (horário local -03:00) para o limite ISO em UTC.
export function dayStartIso(date) { return new Date(`${date}T00:00:00-03:00`).toISOString(); }
export function dayEndIso(date) { return new Date(`${date}T23:59:59.999-03:00`).toISOString(); }

export function financeStats(fromIso, toIso) {
  const rows = all('SELECT * FROM payments WHERE paid_at >= ? AND paid_at <= ? ORDER BY paid_at', fromIso, toIso);
  const pays = rows.filter((p) => p.status === 'valid');
  const voids = rows.filter((p) => p.status === 'void');
  const revenueCents = pays.reduce((s, p) => s + (p.amount_cents || 0), 0);
  const byMethod = {};
  for (const k of Object.keys(METHOD_LABELS)) byMethod[k] = { key: k, label: METHOD_LABELS[k], count: 0, cents: 0 };
  for (const p of pays) {
    const k = byMethod[p.method] ? p.method : 'outro';
    byMethod[k].count++; byMethod[k].cents += p.amount_cents || 0;
  }
  const renewals = pays.filter((p) => (p.period_days || 0) > 0 || (p.period_months || 0) > 0).length;
  const avulsos = pays.length - renewals;
  const newClients = cachedLines().filter((l) => l.createdAt && l.createdAt >= fromIso && l.createdAt <= toIso && !l.trash && !l.isTrial).length;
  const refs = all("SELECT * FROM referrals WHERE status = 'confirmed' AND COALESCE(confirmed_at, created_at) >= ? AND COALESCE(confirmed_at, created_at) <= ?", fromIso, toIso);
  const seriesMap = new Map();
  for (const p of pays) {
    const d = String(p.paid_at).slice(0, 10);
    const cur = seriesMap.get(d) || { cents: 0, count: 0 };
    cur.cents += p.amount_cents || 0; cur.count++; seriesMap.set(d, cur);
  }
  const series = [...seriesMap.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([date, v]) => ({ date, cents: v.cents, count: v.count }));
  const avgTicket = pays.length ? Math.round(revenueCents / pays.length) : 0;
  // Estornos (reembolsos) e taxa de aprovação. Hoje os pagamentos são lançados à
  // mão, então "taxa de aprovação" = aprovados ÷ (aprovados + estornados). Quando o
  // Mercado Pago entrar, as recusas do cartão também passam a contar aqui.
  const refundsCents = voids.reduce((s, p) => s + (p.amount_cents || 0), 0);
  const denom = pays.length + voids.length;
  const approvalRate = denom ? Math.round((pays.length / denom) * 100) : null;
  const card = byMethod.cartao || { count: 0, cents: 0 };
  return {
    from: fromIso, to: toIso, revenueCents, payments: pays.length, renewals, avulsos,
    newClients, referrals: refs.length, avgTicket, byMethod: Object.values(byMethod), series,
    refunds: voids.length, refundsCents, approvalRate, cardCount: card.count, cardCents: card.cents,
  };
}

export function financePdf(stats, { company = 'Wapp TV', fromDate, toDate } = {}) {
  const doc = createPdf();
  doc.title(`${company} - Relatório financeiro`);
  doc.muted(`Período: ${fmtDay(stats.from)} a ${fmtDay(stats.to)}`);
  doc.muted(`Gerado em: ${new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`);
  doc.rule();
  doc.spacer(4);

  doc.h('Resumo');
  doc.kv('Faturamento no período', fmtBRL(stats.revenueCents));
  doc.kv('Pagamentos recebidos', String(stats.payments));
  doc.kv('Renovações', String(stats.renewals));
  doc.kv('Pagamentos avulsos', String(stats.avulsos));
  doc.kv('Novos assinantes', String(stats.newClients));
  doc.kv('Assinaram por indicação', String(stats.referrals));
  doc.kv('Ticket médio', fmtBRL(stats.avgTicket));
  if (stats.approvalRate !== null && stats.approvalRate !== undefined) doc.kv('Taxa de aprovação', `${stats.approvalRate}%`);
  doc.kv('Estornos (reembolsos)', `${stats.refunds || 0} (${fmtBRL(stats.refundsCents || 0)})`);
  doc.kv('Pago no cartão', `${stats.cardCount || 0} (${fmtBRL(stats.cardCents || 0)})`);
  doc.spacer(8);

  doc.h('Por forma de pagamento');
  for (const m of stats.byMethod) {
    if (!m.count) continue;
    doc.kv(`${m.label} (${m.count})`, fmtBRL(m.cents));
  }
  if (!stats.byMethod.some((m) => m.count)) doc.muted('Nenhum pagamento no período.');
  doc.spacer(8);

  if (stats.series.length) {
    doc.h('Por dia');
    for (const d of stats.series) doc.kv(`${fmtDay(d.date)} (${d.count} pgto)`, fmtBRL(d.cents));
  }
  return doc.build();
}
