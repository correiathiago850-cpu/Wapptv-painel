// Envio de e-mails automáticos com design, via Resend.
// A chave do Resend fica guardada CRIPTOGRAFADA em getSetting('automsg').resend_key_enc
// (nunca é devolvida pela API nem vai pro código). As 7 etapas (régua) ficam na mesma config.
import { getSetting, run, one } from './db.js';
import { open } from './crypto-box.js';
import { log, nowIso, daysLeft } from './util.js';
import { cachedLines } from './lines.js';

const RESEND_API = 'https://api.resend.com/emails';

// Etapas (as mensagens). offset null = disparada por AÇÃO (compra/renovação);
// offset número = disparada por TEMPO (dias para vencer/depois de vencer).
export const AUTO_STAGES = [
  { key: 'welcome', label: 'Parabéns pela compra', offset: null },
  { key: 'before7', label: '7 dias antes de vencer', offset: -7 },
  { key: 'before3', label: '3 dias antes de vencer', offset: -3 },
  { key: 'before1', label: '1 dia antes de vencer', offset: -1 },
  { key: 'expired0', label: 'No dia em que vence', offset: 0 },
  { key: 'renewed', label: 'Renovação confirmada', offset: null },
  { key: 'after3', label: '3 dias depois de vencer', offset: 3 },
  { key: 'after7', label: '7 dias depois de vencer', offset: 7 },
  { key: 'after30', label: '30 dias depois (promoção)', offset: 30 },
];
export const AUTO_DEFAULT_MSG = {
  welcome: 'Seja bem-vindo(a) à Wapp TV, {nome}! 🎉 Seu acesso já está liberado. Bom divertimento!',
  before7: 'Oi {nome}! Sua Wapp TV vence em 7 dias. Garanta já sua renovação e continue assistindo 📺',
  before3: '{nome}, faltam 3 dias para o seu plano vencer. Renove e não fique sem seus canais e filmes!',
  before1: '⏰ {nome}, seu plano vence amanhã! Renove hoje para não ter interrupção.',
  expired0: '{nome}, seu plano venceu hoje. Renove agora e volte a assistir na hora!',
  renewed: 'Renovação confirmada, {nome}! ✅ Seu acesso continua liberado. Obrigado por seguir com a gente 💚',
  after3: 'Sentimos sua falta, {nome}! Faz 3 dias que seu plano venceu. Volte com 1 clique 💚',
  after7: '{nome}, última chamada! Renove e recupere seu acesso completo à Wapp TV.',
  after30: '🎁 {nome}, uma oferta especial para você voltar! Condição exclusiva por tempo limitado.',
};
const DEFAULT_SUBJECT = {
  welcome: 'Bem-vindo(a) à Wapp TV! 🎉',
  before7: 'Sua Wapp TV vence em 7 dias',
  before3: 'Faltam 3 dias para o seu plano vencer',
  before1: 'Seu plano vence amanhã ⏰',
  expired0: 'Seu plano venceu hoje',
  renewed: 'Renovação confirmada ✅',
  after3: 'Sentimos sua falta na Wapp TV',
  after7: 'Última chamada para voltar à Wapp TV',
  after30: '🎁 Oferta especial para você voltar',
};

// Configuração completa da régua (lida pela API e pelo envio).
export function autoConfig() {
  const saved = getSetting('automsg', {}) || {};
  const savedStages = saved.stages || {};
  return {
    emailEnabled: !!saved.email_enabled,
    senderEmail: saved.senderEmail || '',
    senderName: saved.senderName || 'Wapp TV',
    hasResendKey: !!saved.resend_key_enc,
    senderWhatsapp: saved.senderWhatsapp || '',
    throttlePerMinute: saved.throttlePerMinute ?? 30,
    throttleSeconds: saved.throttleSeconds ?? 2,
    stages: AUTO_STAGES.map((s) => ({
      key: s.key, label: s.label, offset: s.offset,
      enabled: savedStages[s.key]?.enabled ?? true,
      channels: Array.isArray(savedStages[s.key]?.channels) ? savedStages[s.key].channels : ['email'],
      subject: typeof savedStages[s.key]?.subject === 'string' ? savedStages[s.key].subject : DEFAULT_SUBJECT[s.key],
      message: typeof savedStages[s.key]?.message === 'string' ? savedStages[s.key].message : AUTO_DEFAULT_MSG[s.key],
    })),
  };
}

export function emailConfig() {
  const c = getSetting('automsg', {}) || {};
  let apiKey = '';
  try { if (c.resend_key_enc) apiKey = open(c.resend_key_enc) || ''; } catch { apiKey = ''; }
  return {
    enabled: !!c.email_enabled && !!apiKey && !!c.senderEmail,
    apiKey,
    from: c.senderEmail || '',
    fromName: c.senderName || 'Wapp TV',
  };
}

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Modelo de e-mail com a cara da Wapp TV (HTML seguro para clientes de e-mail: tabelas + estilo inline).
function renderTemplate({ title, message, creds, ctaLabel, ctaUrl, footerNote }) {
  const paras = String(message || '').split(/\n+/).filter(Boolean)
    .map((p) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.6;color:#2b3a33">${esc(p)}</p>`).join('');
  const credsBox = creds && creds.username ? `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 18px">
      <tr><td style="background:#f0f7f3;border:1px solid #cfe7da;border-radius:12px;padding:16px">
        <div style="font-size:13px;color:#5c6b64;margin-bottom:2px">Usuário</div>
        <div style="font-size:18px;font-weight:700;color:#0a1120;margin-bottom:10px">${esc(creds.username)}</div>
        <div style="font-size:13px;color:#5c6b64;margin-bottom:2px">Senha</div>
        <div style="font-size:18px;font-weight:700;color:#0a1120">${esc(creds.password || '')}</div>
      </td></tr></table>` : '';
  const cta = ctaLabel && ctaUrl ? `
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 4px"><tr>
      <td style="border-radius:999px;background:#16a34a"><a href="${esc(ctaUrl)}" style="display:inline-block;padding:14px 30px;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px">${esc(ctaLabel)}</a></td>
    </tr></table>` : '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
  <body style="margin:0;padding:0;background:#0a1120">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0a1120;padding:24px 12px">
      <tr><td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%">
          <tr><td align="center" style="padding:8px 0 20px">
            <img src="https://wapptv.tv/assets/wapp-logo.png" alt="Wapp TV" width="160" style="display:block;width:160px;max-width:60%;height:auto;border:0">
          </td></tr>
          <tr><td style="background:#ffffff;border-radius:16px;border-top:4px solid #16a34a;padding:30px 26px;font-family:Arial,Helvetica,sans-serif">
            <h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#0a1120">${esc(title)}</h1>
            ${paras}${credsBox}${cta}
            ${footerNote ? `<p style="margin:16px 0 0;font-size:13px;color:#8a978f">${esc(footerNote)}</p>` : ''}
          </td></tr>
          <tr><td align="center" style="padding:18px 10px;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#6b7a72">
            Wapp TV · Este é um e-mail automático, não precisa responder.
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body></html>`;
}

export async function sendEmail(to, subject, html) {
  const cfg = emailConfig();
  if (!cfg.enabled) return { ok: false, skipped: true, reason: 'Envio de e-mail desligado ou sem chave/remetente.' };
  if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(to))) return { ok: false, reason: 'E-mail do destinatário inválido.' };
  const from = cfg.fromName ? `${cfg.fromName} <${cfg.from}>` : cfg.from;
  try {
    const r = await fetch(RESEND_API, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to, subject, html }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { log('Resend falhou:', r.status, data?.message || JSON.stringify(data).slice(0, 200)); return { ok: false, status: r.status, reason: data?.message || `Erro ${r.status}` }; }
    return { ok: true, id: data.id };
  } catch (e) { log('Resend erro de rede:', e.message); return { ok: false, reason: e.message }; }
}

function fillVars(text, ctx) {
  return String(text || '')
    .replace(/\{nome\}/gi, ctx.name || 'cliente')
    .replace(/\{usuario\}/gi, ctx.username || '')
    .replace(/\{senha\}/gi, ctx.password || '')
    .replace(/\{dias\}/gi, ctx.daysLeft != null ? String(ctx.daysLeft) : '')
    .replace(/\{validade\}/gi, ctx.validade || '')
    .replace(/\{restante\}/gi, ctx.daysLeft != null ? String(ctx.daysLeft) : '')
    .replace(/\{portal\}/gi, ctx.portalUrl || '')
    .replace(/\{renovar\}/gi, ctx.renewUrl || '');
}

// Monta e envia o e-mail de uma etapa para um destinatário. Não deduplica aqui
// (quem chama decide); devolve o resultado do envio.
export async function sendStageEmail(stageKey, ctx) {
  const cfg = autoConfig();
  const stage = cfg.stages.find((s) => s.key === stageKey);
  if (!stage || !stage.enabled || !stage.channels.includes('email')) return { ok: false, skipped: true, reason: 'Etapa desligada para e-mail.' };
  if (!ctx.email) return { ok: false, skipped: true, reason: 'Cliente sem e-mail cadastrado.' };
  const links = getSetting('app', {}) || {};
  const full = {
    ...ctx,
    renewUrl: ctx.renewUrl || links.renovar_url || links.renew_url || '',
    portalUrl: ctx.portalUrl || links.site_url || '',
  };
  const message = fillVars(stage.message, full);
  const isWelcome = stageKey === 'welcome';
  const isRenewed = stageKey === 'renewed';
  const wantCta = !isWelcome && !isRenewed && (full.renewUrl);
  const html = renderTemplate({
    title: stage.subject || stage.label,
    message,
    creds: isWelcome ? { username: ctx.username, password: ctx.password } : null,
    ctaLabel: wantCta ? 'Renovar agora' : (isWelcome && full.portalUrl ? 'Entrar no portal' : null),
    ctaUrl: wantCta ? full.renewUrl : (isWelcome ? full.portalUrl : null),
    footerNote: full.validade && !isWelcome ? `Validade do seu plano: ${full.validade}` : '',
  });
  return sendEmail(ctx.email, fillVars(stage.subject, full) || stage.label, html);
}

const fmtDate = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' }) : ''; };
const profileEmail = (lineId) => one('SELECT name, email FROM profiles WHERE line_id = ?', lineId) || {};
const alreadySent = (lineId, stage, ref) => !!one('SELECT id FROM email_log WHERE line_id=? AND stage=? AND ref=?', lineId, stage, ref);
const markSent = (lineId, stage, ref) => { try { run('INSERT OR IGNORE INTO email_log(line_id, stage, ref, sent_at) VALUES(?,?,?,?)', lineId, stage, ref, nowIso()); } catch { /* ignora */ } };

// Dispara um e-mail de AÇÃO (compra/renovação) na hora, já deduplicando por ciclo.
export async function sendActionEmail(stageKey, line, extra = {}) {
  try {
    const prof = profileEmail(line.id);
    const email = extra.email || prof.email;
    if (!email) return { ok: false, skipped: true };
    const ref = `${stageKey}:${line.expDate || extra.createdAt || ''}`;
    if (alreadySent(line.id, stageKey, ref)) return { ok: false, skipped: true };
    const r = await sendStageEmail(stageKey, {
      name: prof.name || line.username, email, username: line.username,
      password: extra.password || '', validade: fmtDate(line.expDate), daysLeft: daysLeft(line),
    });
    if (r.ok) markSent(line.id, stageKey, ref);
    return r;
  } catch (e) { log('sendActionEmail erro:', stageKey, e.message); return { ok: false, reason: e.message }; }
}

// Varredura periódica: envia os e-mails por TEMPO (antes/depois de vencer), uma vez por ciclo.
let autoRunning = false;
export async function runAutoEmails() {
  if (autoRunning || !emailConfig().enabled) return;
  autoRunning = true;
  let sent = 0;
  try {
    const timeStages = autoConfig().stages.filter((s) => s.offset !== null && s.enabled && s.channels.includes('email'));
    if (!timeStages.length) return;
    for (const l of cachedLines().filter((x) => !x.trash && !x.isTrial)) {
      const dl = daysLeft(l);
      if (dl == null) continue;
      for (const s of timeStages) {
        if (dl !== -s.offset) continue;
        const prof = profileEmail(l.id);
        if (!prof.email) continue;
        const ref = `${s.key}:${l.expDate || ''}`;
        if (alreadySent(l.id, s.key, ref)) continue;
        const r = await sendStageEmail(s.key, { name: prof.name || l.username, email: prof.email, username: l.username, daysLeft: dl, validade: fmtDate(l.expDate) });
        if (r.ok) { markSent(l.id, s.key, ref); sent++; }
      }
    }
  } catch (e) { log('runAutoEmails erro:', e.message); }
  finally { autoRunning = false; if (sent) log('Auto-emails enviados:', sent); }
}

// Envia um e-mail de TESTE para conferir a configuração.
export async function sendTestEmail(to) {
  const html = renderTemplate({
    title: 'E-mail de teste da Wapp TV ✅',
    message: 'Se você está lendo isto, o envio de e-mails está configurado corretamente! 🎉\nA partir de agora o sistema enviará os avisos automáticos para seus clientes.',
    ctaLabel: 'Visitar o site', ctaUrl: 'https://wapptv.tv',
  });
  return sendEmail(to, 'Teste de e-mail — Wapp TV', html);
}
