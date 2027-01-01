// Teste criado pelo PAINEL com e-mail: manda o "Teste liberado" e entra na mesma fila de e-mails
// automáticos do teste do checkout (1 h antes, acabou, 24 h, 7 dias).
import { one, run } from './db.js';
import { emailKey, phoneKey } from './coupons.js';
import { seal } from './crypto-box.js';
import { fetchLineWithPassword } from './lines.js';
import { sendActionEmail, trialConfig, emailConfig } from './email.js';
import { fail, nowIso } from './util.js';

const HOUR = 3600_000;
export function cleanEmail(v) {
  const e = String(v || '').trim().toLowerCase();
  if (e && !/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(e)) fail(400, 'E-mail inválido. Confira e tente de novo.');
  return e.slice(0, 160);
}

/** Liga o teste à fila de e-mails. Não duplica: o mesmo acesso usa sempre o mesmo registro. */
function enroll(line, { email, name, phone, password, hours }) {
  const now = nowIso(); const exp = Date.parse(line.expDate || '');
  const start = Date.parse(line.createdAt || '') || Date.now();
  const ends = exp > 0 ? new Date(exp).toISOString() : new Date(start + (hours || 4) * HOUR).toISOString();
  const old = one('SELECT * FROM free_trials WHERE username=? COLLATE NOCASE ORDER BY id DESC LIMIT 1', line.username);
  if (!old) {
    run('INSERT INTO free_trials(ip, email, whatsapp, username, order_ref, created_at, email_key, phone_key, name, secret, ends_at, mail_from) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
      '', email, phone || '', line.username, '', hours ? now : new Date(start).toISOString(), emailKey(email) || null, phoneKey(phone) || null, name || null, password ? seal(password) : null, ends, now);
    return;
  }
  // Já tinha e-mail: só corrige o endereço. Não tinha: as etapas que já passaram não saem atrasadas.
  run('UPDATE free_trials SET email=?, email_key=?, name=COALESCE(?, name), secret=COALESCE(?, secret), ends_at=?, mail_from=? WHERE id=?',
    email, emailKey(email) || null, name || null, password ? seal(password) : null, ends, old.email ? old.mail_from : now, old.id);
}

/** Salva o e-mail, liga os automáticos e envia o acesso. Devolve o que aconteceu, para mostrar na tela. */
export async function mailPanelTrial(line, { email, name = '', phone = '', password = '', hours = 0 }) {
  const fresh = password ? null : await fetchLineWithPassword(line.username);
  const l = fresh ? { ...line, ...fresh } : line; const pass = password || fresh?.password || '';
  const ended = l.expDate && Date.parse(l.expDate) <= Date.now();
  run('INSERT INTO profiles(line_id, name, email, phone, updated_at) VALUES(?,?,?,?,?) ON CONFLICT(line_id) DO UPDATE SET name=COALESCE(profiles.name, excluded.name), email=excluded.email, phone=COALESCE(profiles.phone, excluded.phone), updated_at=excluded.updated_at', l.id, name || null, email, phone || null, nowIso());
  enroll(l, { email, name, phone, password: String(pass || ''), hours });
  const auto = trialConfig().enabled && emailConfig().enabled;
  if (ended) return { ok: false, ended: true, auto, email, reason: 'Este teste já acabou, por isso o e-mail com usuário e senha não foi enviado.' };
  if (!pass) return { ok: false, auto, email, reason: 'O fornecedor não informou a senha deste teste. Tente de novo em alguns instantes.' };
  const r = await sendActionEmail('welcome', l, { email, password: String(pass), isTrial: true, planName: 'Teste grátis', again: true, trialHours: hours });
  return { ok: Boolean(r.ok), auto, email, reason: r.ok ? '' : r.reason || 'O e-mail não pôde ser enviado agora.' };
}

/** Trocou o e-mail pelo botão "Editar": os próximos automáticos vão para o novo. */
export function trialEmailChanged(username, email) {
  if (email) run("UPDATE free_trials SET email=?, email_key=? WHERE username=? COLLATE NOCASE AND email IS NOT NULL AND email!=''", email, emailKey(email) || null, username);
}
