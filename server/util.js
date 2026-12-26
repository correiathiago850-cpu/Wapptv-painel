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

// Celular/fixo digitado pelo cliente -> +55DDDNUMERO. Recusa 0000…, número repetido,
// sequência, DDD inexistente e número incompleto. Devolve { phone } ou { error }.
// (public/assets/phone.js tem a mesma regra para avisar na tela; mude as duas juntas.)
const DDDS = new Set('11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99'.split(' '));
export function parsePhone(v) {
  const raw = String(v ?? '').trim();
  let d = raw.replace(/\D/g, '');
  if (!d) return { error: 'Informe seu WhatsApp com DDD, ex.: (85) 99999-1234.' };
  const fake = (n) => /^(\d)\1+$/.test(n) || '01234567890'.includes(n) || '09876543210'.includes(n);
  const bad = { error: 'Este número de WhatsApp não é válido. Digite o número verdadeiro, com DDD.' };
  if (raw.startsWith('+') && !d.startsWith('55')) return d.length >= 9 && d.length <= 15 && !d.startsWith('0') && !fake(d.slice(-7)) ? { phone: `+${d}` } : bad; // outro país
  if (/^0+$/.test(d)) return bad;
  d = d.replace(/^0+/, '');
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2).replace(/^0+/, '');
  if (d.length < 10) return { error: 'Número incompleto. Digite o DDD e o número, ex.: (85) 99999-1234.' };
  if (d.length > 11) return { error: 'Número com dígitos a mais. Digite só o DDD e o número, ex.: (85) 99999-1234.' };
  if (!DDDS.has(d.slice(0, 2))) return { error: 'DDD inválido. Digite o DDD e o número, ex.: (85) 99999-1234.' };
  if (d.length === 10 && /[6-9]/.test(d[2])) return { error: 'Falta o 9 na frente do número. Ex.: (85) 99999-1234.' };
  if (d.length === 11 ? d[2] !== '9' : !/[2-5]/.test(d[2])) return bad;
  if (fake(d.slice(-8))) return bad;
  return { phone: `+55${d}` };
}
export const phoneOrFail = (v) => { const p = parsePhone(v); if (p.error) fail(400, p.error); return p.phone; };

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
