// Regras e utilitários compartilhados pelas rotas.
export const DAY = 86_400_000;
export const nowIso = () => new Date().toISOString();

export class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}
export const fail = (status, message, extra) => { throw new HttpError(status, message, extra); };

// Período: dias OU meses (como nas telas e nos endpoints de extensão/ativação).
export function period(b) {
  const days = b.days !== undefined && b.days !== '' ? Number(b.days) : null;
  const months = b.months !== undefined && b.months !== '' ? Number(b.months) : null;
  if (days && months) fail(400, 'Informe dias OU meses, não os dois.');
  if (!days && !months) fail(400, 'Informe a quantidade de dias ou de meses.');
  const n = days || months;
  if (!Number.isInteger(n) || n < 1 || n > 3650) fail(400, 'Quantidade de dias ou meses inválida.');
  return days ? { days } : { months };
}

export function money(v) {
  const s = String(v ?? '').trim().replace(/^R\$\s*/i, '');
  const n = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) fail(400, 'Valor inválido.');
  return Math.round(n * 100);
}

export function wa(v) {
  const d = String(v).replace(/[\s().-]/g, '');
  if (!/^\+?\d{10,15}$/.test(d)) fail(400, 'WhatsApp inválido. Use o número com DDI, ex.: +5585999999999.');
  return d.startsWith('+') ? d : `+${d}`;
}

export const str = (v, max, label) => {
  if (v === undefined || v === null) return undefined;
  const s = String(v).trim();
  if (s.length > max) fail(400, `${label}: no máximo ${max} caracteres.`);
  return s;
};

export function situation(l) {
  const exp = Date.parse(l.expDate);
  const expired = Number.isFinite(exp) ? exp <= Date.now() : false;
  if (l.trash) return { code: 'trash', label: 'Na lixeira' };
  if (l.status === 0) return { code: 'blocked', label: 'Bloqueado' };
  if (l.isTrial) return expired ? { code: 'trial_expired', label: 'Teste vencido' } : { code: 'trial', label: 'Teste' };
  if (!Number.isFinite(exp)) return { code: 'active', label: 'Ativo' };
  if (expired) return { code: 'expired', label: 'Vencido' };
  if (exp - Date.now() <= 7 * DAY) return { code: 'expiring', label: 'Vence em breve' };
  return { code: 'active', label: 'Ativo' };
}
export const daysLeft = (l) => {
  const exp = Date.parse(l.expDate);
  return Number.isFinite(exp) ? Math.ceil((exp - Date.now()) / DAY) : null;
};

export const page = (arr, p = 1, per = 50) => {
  const pg = Math.max(1, Number(p) || 1);
  const pp = Math.min(200, Math.max(1, Number(per) || 50));
  return { items: arr.slice((pg - 1) * pp, pg * pp), total: arr.length, page: pg, pages: Math.max(1, Math.ceil(arr.length / pp)) };
};

// Remove segredos de qualquer texto antes de ir para log/histórico.
const SECRET_KEYS = /pass(word)?|senha|token|api[-_]?key|authorization|secret/i;
export function redact(value) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return value.replace(/wz_[A-Za-z0-9]+/g, 'wz_***').replace(/Bearer\s+[\w.-]+/gi, 'Bearer ***').replace(/([?&](password|senha)=)[^&\s]*/gi, '$1***');
  if (Array.isArray(value)) return value.map(redact);
  if (typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = SECRET_KEYS.test(k) ? '***' : redact(v);
    return out;
  }
  return value;
}
export const log = (...a) => console.log(new Date().toISOString(), ...a.map(redact));
