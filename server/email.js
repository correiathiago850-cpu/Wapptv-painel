// Envio de e-mails automáticos com design, via Resend.
// A chave do Resend fica guardada CRIPTOGRAFADA em getSetting('automsg').resend_key_enc
// (nunca é devolvida pela API nem vai pro código). As 7 etapas (régua) ficam na mesma config.
import { getSetting, setSetting, run, one, all, appSettings, DEFAULT_SETTINGS } from './db.js';
import { open } from './crypto-box.js';
import { log, nowIso, daysLeft, DAY } from './util.js';
import { cachedLines } from './lines.js';
import { couponByCode, grantCoupon, emailKey, paidOrders } from './coupons.js';

const RESEND_API = 'https://api.resend.com/emails';

// Etapas (as mensagens). offset null = disparada por AÇÃO (compra/renovação);
// offset número = disparada por TEMPO (dias para vencer/depois de vencer).
// Modelo PADRÃO do e-mail de compra (boas-vindas). Editável no painel (global e por plano).
// Tokens inline: {nome} {usuario} {senha} {plano} {validade}
// Blocos (sozinhos na linha): {acesso} (caixa de usuário/senha), {botao_portal}, {botao_app}
// "# " no começo da linha = título; **texto** = negrito.
export const WELCOME_DEFAULT_MSG = `Olá {nome}! 👋
# Assinatura confirmada! 🎉
Sua assinatura Wapp TV foi confirmada com sucesso!
**Seus dados de acesso:**
{acesso}
📅 Seu plano: {plano}
Para acessar as informações da sua assinatura, realizar renovações ou adicionar novos aparelhos, basta acessar nosso Portal do Cliente.
{botao_portal}
📲 Baixe nosso aplicativo oficial Wapp TV diretamente pela Play Store.
{botao_app}
Agradecemos pela confiança e desejamos uma ótima experiência!
Equipe Wapp TV 💙`;
export const WELCOME_DEFAULT_SUBJECT = 'Bem-vindo à Wapp TV! 🎉';

// E-mail enviado NA HORA em que o TESTE grátis é criado (texto próprio, editável no painel).
export const TRIAL_WELCOME_DEFAULT_MSG = `Olá {nome}! 👋
# Seu teste grátis foi liberado! 🎉
Você já pode assistir à Wapp TV por 4 horas, com canais ao vivo, filmes e séries.
**Seus dados de acesso:**
{acesso}
📲 Baixe nosso aplicativo oficial Wapp TV pela Play Store e entre com o usuário e a senha acima.
{botao_app}
Gostou? Antes do teste acabar, escolha um plano no Portal do Cliente e continue assistindo sem interrupção.
{botao_portal}
Qualquer dúvida, é só chamar o nosso suporte.
Equipe Wapp TV 💙`;
export const TRIAL_WELCOME_DEFAULT_SUBJECT = 'Seu teste grátis da Wapp TV foi liberado! 🎉';

export const AUTO_STAGES = [
  { key: 'before7', label: '7 dias antes de vencer', offset: -7 },
  { key: 'before3', label: '3 dias antes de vencer', offset: -3 },
  { key: 'before1', label: '1 dia antes de vencer', offset: -1 },
  { key: 'expired0', label: 'No dia em que vence', offset: 0 },
  { key: 'renewed', label: 'Renovação confirmada', offset: null },
  { key: 'after3', label: '3 dias depois de vencer', offset: 3 },
  { key: 'after7', label: '7 dias depois de vencer', offset: 7 },
  { key: 'after30', label: '30 dias depois de vencer', offset: 30 },
];
export const AUTO_DEFAULT_MSG = {
  before7: 'Oi {nome}! Sua Wapp TV vence em 7 dias. Garanta já sua renovação e continue assistindo 📺',
  before3: '{nome}, faltam 3 dias para o seu plano vencer. Renove e não fique sem seus canais e filmes!',
  before1: '⏰ {nome}, seu plano vence amanhã! Renove hoje para não ter interrupção.',
  expired0: '{nome}, seu plano venceu hoje. Renove agora e volte a assistir na hora!',
  renewed: 'Renovação confirmada, {nome}! ✅ Seu acesso continua liberado. Obrigado por seguir com a gente 💚',
  after3: 'Sentimos sua falta, {nome}! Faz 3 dias que seu plano venceu. Volte com 1 clique 💚',
  after7: '{nome}, última chamada! Renove e recupere seu acesso completo à Wapp TV.',
  after30: 'Oi {nome}! Já faz um mês que seu plano venceu. Que tal voltar? É só renovar para assistir de novo aos seus canais, filmes e séries.',
};
const DEFAULT_SUBJECT = {
  before7: 'Sua Wapp TV vence em 7 dias',
  before3: 'Faltam 3 dias para o seu plano vencer',
  before1: 'Seu plano vence amanhã ⏰',
  expired0: 'Seu plano venceu hoje',
  renewed: 'Renovação confirmada ✅',
  after3: 'Sentimos sua falta na Wapp TV',
  after7: 'Última chamada para voltar à Wapp TV',
  after30: 'Que tal voltar para a Wapp TV? 💚',
};

// Configuração completa da régua (lida pela API e pelo envio).
export function autoConfig() {
  const saved = getSetting('automsg', {}) || {};
  const savedStages = saved.stages || {};
  return {
    emailEnabled: !!saved.email_enabled,
    senderEmail: saved.senderEmail || '',
    senderName: saved.senderName || 'Wapp TV',
    senderPurchase: saved.sender_purchase || 'contato@wapptv.tv',
    senderRenewal: saved.sender_renewal || 'assinaturas@wapptv.tv',
    supportEmail: saved.support_email || 'support@wapptv.tv',
    hasResendKey: !!saved.resend_key_enc,
    playStoreUrl: saved.play_store_url || '',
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

// Configuração da MENSAGEM DE COMPRA (boas-vindas) — separada da régua de renovação.
// Guarda o padrão global; cada plano pode ter o seu próprio texto (sale_plans.welcome_msg).
export function welcomeConfig() {
  const s = getSetting('automsg', {}) || {};
  return {
    enabled: s.welcome_enabled !== false,
    subject: typeof s.welcome_subject === 'string' && s.welcome_subject.trim() ? s.welcome_subject : WELCOME_DEFAULT_SUBJECT,
    message: typeof s.welcome_msg === 'string' && s.welcome_msg.trim() ? s.welcome_msg : WELCOME_DEFAULT_MSG,
  };
}

// Configuração do e-mail do TESTE grátis (enviado na hora da criação do teste).
export function trialWelcomeConfig() {
  const s = getSetting('automsg', {}) || {};
  return {
    enabled: s.trial_welcome_enabled !== false,
    subject: typeof s.trial_welcome_subject === 'string' && s.trial_welcome_subject.trim() ? s.trial_welcome_subject : TRIAL_WELCOME_DEFAULT_SUBJECT,
    message: typeof s.trial_welcome_msg === 'string' && s.trial_welcome_msg.trim() ? s.trial_welcome_msg : TRIAL_WELCOME_DEFAULT_MSG,
  };
}

export function emailConfig() {
  const c = getSetting('automsg', {}) || {};
  let apiKey = '';
  try { if (c.resend_key_enc) apiKey = open(c.resend_key_enc) || ''; } catch { apiKey = ''; }
  const purchase = c.sender_purchase || 'contato@wapptv.tv';
  const renewal = c.sender_renewal || 'assinaturas@wapptv.tv';
  const fallback = c.senderEmail || purchase;
  return {
    enabled: !!c.email_enabled && !!apiKey && !!(fallback || purchase || renewal),
    apiKey,
    from: fallback,
    fromName: c.senderName || 'Wapp TV',
    senderPurchase: purchase,
    senderRenewal: renewal,
    supportEmail: c.support_email || 'support@wapptv.tv',
  };
}

// Qual remetente usar em cada etapa: compra = contato@, renovação/expiração = assinaturas@.
function fromForStage(stageKey, cfg) {
  if (stageKey === 'welcome') return cfg.senderPurchase || cfg.from;
  return cfg.senderRenewal || cfg.from;
}

const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// Peças reutilizáveis (HTML seguro para clientes de e-mail: tabelas + estilo inline).
const para = (t) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.6;color:#cdd8ea">${t}</p>`;
function btnHtml(label, url, color = '#16a34a') {
  if (!label || !url) return '';
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 12px"><tr>
    <td style="border-radius:999px;background:${color}"><a href="${esc(url)}" style="display:inline-block;padding:13px 28px;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none;border-radius:999px">${esc(label)}</a></td>
  </tr></table>`;
}
// Botão contornado (verde na borda e no texto, fundo branco) — sem fundo azul.
function btnOutline(label, url, color = '#16a34a') {
  if (!label || !url) return '';
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:6px 0 12px"><tr>
    <td style="border-radius:999px;background:#0e192e;border:2px solid ${color}"><a href="${esc(url)}" style="display:inline-block;padding:11px 26px;font-size:16px;font-weight:700;color:#4ade80;text-decoration:none;border-radius:999px">${esc(label)}</a></td>
  </tr></table>`;
}
// ---------- LINKS DOS E-MAILS (separados dos links do aplicativo) ----------
// Mudar os botões/links do app NÃO muda os e-mails. Campo vazio = página do site.
// WhatsApp vazio = a linha de suporte não aparece no rodapé.
export const EMAIL_LINK_DEFAULTS = {
  checkout: 'https://www.wapptv.tv/checkout/',
  renew: 'https://www.wapptv.tv/area-cliente/',
  portal: 'https://www.wapptv.tv/area-cliente/',
};
const PARTNER_URL = 'https://www.wapptv.tv/colaborador/';
export function emailLinks() {
  const s = (getSetting('automsg', {}) || {}).links || {};
  return {
    checkout: s.checkout || EMAIL_LINK_DEFAULTS.checkout,
    renew: s.renew || EMAIL_LINK_DEFAULTS.renew,
    portal: s.portal || EMAIL_LINK_DEFAULTS.portal,
    whatsapp: s.whatsapp || '',
  };
}

// Número de suporte (WhatsApp) dos e-mails, para o rodapé.
function supportLine() {
  const digits = emailLinks().whatsapp.replace(/\D/g, '');
  if (!digits) return '';
  const link = `https://wa.me/${digits}`;
  return `<div style="margin-top:6px">Precisa de ajuda? <a href="${link}" style="color:#16a34a;font-weight:700;text-decoration:none">💬 Fale com nosso suporte no WhatsApp</a></div>`;
}
// Linha de e-mail de suporte para o rodapé dos e-mails.
function supportEmailLine() {
  const c = getSetting('automsg', {}) || {};
  const mail = String(c.support_email || 'support@wapptv.tv').trim();
  if (!mail) return '';
  return `<div style="margin-top:4px">✉️ <a href="mailto:${esc(mail)}" style="color:#16a34a;font-weight:700;text-decoration:none">${esc(mail)}</a></div>`;
}
function credsHtml(creds) {
  if (!creds || !creds.username) return '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 18px">
    <tr><td style="background:#0e192e;border:1px solid #1f2d49;border-radius:12px;padding:16px">
      <div style="font-size:13px;color:#9fb0c9;margin-bottom:2px">Usuário</div>
      <div style="font-size:18px;font-weight:700;color:#e7edf7;margin-bottom:10px">${esc(creds.username)}</div>
      <div style="font-size:13px;color:#9fb0c9;margin-bottom:2px">Senha</div>
      <div style="font-size:18px;font-weight:700;color:#e7edf7">${esc(creds.password || '')}</div>
    </td></tr></table>`;
}
// Casca do e-mail: cabeçalho com logo + card branco + rodapé. `cardHtml` é o conteúdo do card.
function shell(cardHtml) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
  <body style="margin:0;padding:0;background:#0b1324">
    <!-- Cabeçalho claro: nome "wapp tv" em preto com o traço verde da marca -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b1324">
      <tr><td align="center" style="padding:28px 12px 10px;font-family:Arial,Helvetica,sans-serif">
        <span style="font-size:32px;font-weight:800;color:#e7edf7;letter-spacing:-0.5px"><span style="color:#16a34a">&#187;</span> wapp<span style="font-size:16px;font-weight:700;color:#8294ad"> tv</span></span>
      </td></tr>
    </table>
    <!-- Conteúdo -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b1324;padding:24px 12px">
      <tr><td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%">
          <tr><td style="background:#111c33;border-radius:16px;border:1px solid #1f2d49;border-top:4px solid #16a34a;padding:30px 26px;font-family:Arial,Helvetica,sans-serif">
            ${cardHtml}
          </td></tr>
          <tr><td align="center" style="padding:18px 14px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.6;color:#9fb0c9">
            ${supportLine()}
            ${supportEmailLine()}
            <div style="margin-top:6px;font-size:12px;color:#8294ad">Wapp TV · Este é um e-mail automático, não precisa responder.</div>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </body></html>`;
}

// Resumo da conta (usuário, plano, vencimento) para os e-mails de renovação.
function summaryHtml(summary) {
  if (!summary || !summary.username) return '';
  const row = (lbl, val) => (val ? `<tr>
    <td style="padding:6px 0;font-size:13px;color:#9fb0c9">${esc(lbl)}</td>
    <td style="padding:6px 0;font-size:15px;font-weight:700;color:#e7edf7;text-align:right">${esc(val)}</td></tr>` : '');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 16px;background:#0e192e;border:1px solid #1f2d49;border-radius:12px">
    <tr><td style="padding:6px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${row('Usuário', summary.username)}${row('Plano', summary.plano)}${row('Vencimento', summary.vencimento)}
    </table></td></tr></table>`;
}

// Bloco de Pix dos e-mails de renovação: só o botão (o código Pix fica no botão,
// que abre a página de pagamento com copiar e QR Code). Sem caixa de código solta.
function pixHtml(pix) {
  if (!pix || !pix.copiaCola) return '';
  const val = (pix.amountCents / 100).toFixed(2).replace('.', ',');
  // Com link (padrão): botão que abre a PÁGINA da Wapp TV com o botão "copiar" e o QR.
  const payUrl = pix.renovarUrl || pix.ticketUrl;
  const inner = payUrl
    ? `<p style="margin:0 0 12px;font-size:13px;color:#9fb0c9">Toque no botão para copiar o código Pix e pagar (com QR Code). Seu acesso renova sozinho logo após o pagamento.</p>
      <table role="presentation" cellpadding="0" cellspacing="0" style="margin:2px 0"><tr><td style="border-radius:10px;background:#16a34a">
        <a href="${esc(payUrl)}" style="display:inline-block;padding:14px 26px;font-size:16px;font-weight:700;color:#ffffff;text-decoration:none">Copiar código Pix e pagar</a>
      </td></tr></table>`
    // Sem link (raro): mostra o copia-e-cola como alternativa para não deixar o cliente sem opção.
    : `<p style="margin:0 0 10px;font-size:13px;color:#9fb0c9">Toque e segure no código abaixo para copiar e pague no app do seu banco. Seu acesso renova sozinho após o pagamento.</p>
      <div style="font-family:Consolas,Menlo,monospace;font-size:12px;word-break:break-all;background:#0b1324;border:1px solid #1f2d49;border-radius:8px;padding:12px;color:#e7edf7">${esc(pix.copiaCola)}</div>`;
  return `<div style="margin:18px 0;padding:18px;border:1px solid #1f2d49;border-radius:12px;background:#0e192e">
    <p style="margin:0 0 6px;font-size:16px;color:#e7edf7"><strong>Renove agora com Pix — R$ ${val}</strong></p>
    ${inner}
  </div>`;
}

// Botões das lojas: mostra primeiro a do aparelho do cliente. Sem saber o aparelho,
// mostra as duas. A App Store só aparece quando o link estiver cadastrado no painel.
function storeLinks() {
  const app = getSetting('app', {}) || {}; const auto = getSetting('automsg', {}) || {};
  return {
    android: auto.play_store_url || app.playstore_url || 'https://play.google.com/store/search?q=wapp%20tv&c=apps',
    ios: app.appstore_url || '',
  };
}
function storeButtons(device) {
  const s = storeLinks();
  const play = () => btnOutline('Baixar na Play Store', s.android); const apple = () => btnOutline('Baixar na App Store', s.ios);
  const small = (t, u) => `<p style="margin:0 0 14px;font-size:13px;color:#9fb0c9">${t} <a href="${esc(u)}" style="color:#4ade80">Baixe aqui</a></p>`;
  if (!s.ios) return play();
  if (device === 'ios') return apple() + small('Também usa Android?', s.android);
  if (device === 'android') return play() + small('Também usa iPhone?', s.ios);
  return play() + apple();
}
const storeText = (t, device) => { const has = storeLinks().ios; return !has || device === 'android' ? t : t.replace(/Play Store/g, device === 'ios' ? 'App Store' : 'Play Store ou App Store'); };
/** Aparelho usado no último teste/compra feito com este e-mail. */
const deviceFor = (email) => one("SELECT device FROM checkout_orders WHERE LOWER(payer_email)=LOWER(?) AND device != '' ORDER BY id DESC LIMIT 1", String(email || ''))?.device || '';

function renderTemplate({ title, message, creds, ctaLabel, ctaUrl, footerNote, pix, summary }) {
  const paras = String(message || '').split(/\n+/).filter(Boolean).map((x) => para(esc(x))).join('');
  const card = `<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#e7edf7">${esc(title)}</h1>
    ${paras}${credsHtml(creds)}${summaryHtml(summary)}${pixHtml(pix)}${btnHtml(ctaLabel, ctaUrl)}
    ${footerNote ? `<p style="margin:16px 0 0;font-size:13px;color:#8294ad">${esc(footerNote)}</p>` : ''}`;
  return shell(card);
}

// E-mail de boas-vindas (layout próprio): saudação, dados de acesso, botão do Portal
// do Cliente, botão da Play Store e assinatura da equipe.
// Rótulo do plano a partir dos dias (90 => "3 meses", 365 => "1 ano", etc.).
function planLabel(days) {
  const d = Number(days);
  if (!Number.isFinite(d) || d <= 0) return '';
  if (d % 365 === 0) { const y = d / 365; return y === 1 ? '1 ano' : `${y} anos`; }
  if (d % 30 === 0) { const m = d / 30; return m === 1 ? '1 mês' : `${m} meses`; }
  return `${d} dias`;
}
// Negrito simples (**texto**) depois de escapar o HTML.
function mdInline(s) { return esc(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>'); }
// Renderiza o e-mail de compra a partir de um TEXTO-MODELO editável, com tokens e blocos.
function renderWelcomeTemplate(tmpl, ctx) {
  const creds = { username: ctx.username, password: ctx.password };
  const blocks = {
    '{acesso}': () => credsHtml(creds),
    '{botao_portal}': () => btnHtml('Portal do Cliente', ctx.portalUrl),
    '{botao_app}': () => storeButtons(ctx.device),
  };
  const fillTokens = (s) => s
    .replace(/\{nome\}/gi, ctx.name || '')
    .replace(/\{usuario\}/gi, ctx.username || '')
    .replace(/\{senha\}/gi, ctx.password || '')
    .replace(/\{plano\}/gi, ctx.planPhrase || '')
    .replace(/\{validade\}/gi, ctx.validade || '');
  let html = '';
  for (const raw of String(tmpl || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (blocks[line]) { html += blocks[line](); continue; }
    if (line.startsWith('# ')) { html += `<h1 style="margin:0 0 14px;font-size:23px;line-height:1.3;color:#e7edf7">${mdInline(fillTokens(line.slice(2)))}</h1>`; continue; }
    // "Wapp TV" ganha a cor da marca automaticamente; tokens inline preenchidos.
    html += para(mdInline(storeText(fillTokens(line), ctx.device)).replace(/Wapp TV/g, '<strong style="color:#16a34a">Wapp TV</strong>'));
  }
  return shell(html);
}

export async function sendEmail(to, subject, html, fromAddr) {
  const cfg = emailConfig();
  if (!cfg.enabled) return { ok: false, skipped: true, reason: 'Envio de e-mail desligado ou sem chave/remetente.' };
  if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(to))) return { ok: false, reason: 'E-mail do destinatário inválido.' };
  const addr = fromAddr || cfg.from;
  const from = cfg.fromName ? `${cfg.fromName} <${addr}>` : addr;
  const replyTo = cfg.supportEmail || undefined;
  try {
    const r = await fetch(RESEND_API, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to, subject, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) { log('Resend falhou:', r.status, data?.message || JSON.stringify(data).slice(0, 200)); return { ok: false, status: r.status, reason: data?.message || `Erro ${r.status}` }; }
    return { ok: true, id: data.id };
  } catch (e) { log('Resend erro de rede:', e.message); return { ok: false, reason: e.message }; }
}

// Aviso ao cliente que INDICOU: uma comissão foi retirada porque a compra indicada
// foi reembolsada/cancelada. Enviado automaticamente quando o estorno é detectado.
export async function sendReferralReversedEmail(to, name, amountCents) {
  const brl = (c) => (Number(c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const html = renderTemplate({
    title: 'Atualização na sua comissão de indicação',
    message: `Oi ${name || ''}! Uma compra feita por indicação sua foi reembolsada ou cancelada, então a comissão de ${brl(amountCents)} dessa indicação foi retirada do seu saldo.\n\nIsso acontece automaticamente quando um pedido não se concretiza. Você continua indicando normalmente e ganhando por cada nova compra confirmada. 💚`,
  });
  return sendEmail(to, 'Sua comissão de indicação foi ajustada', html);
}

function fillVars(text, ctx) {
  return String(text || '')
    .replace(/\{nome\}/gi, ctx.name || 'cliente')
    .replace(/\{usuario\}/gi, ctx.username || '')
    .replace(/\{senha\}/gi, ctx.password || '')
    .replace(/\{dias\}/gi, ctx.daysLeft != null ? String(ctx.daysLeft) : '')
    .replace(/\{validade\}/gi, ctx.validade || '')
    .replace(/\{restante\}/gi, ctx.daysLeft != null ? String(ctx.daysLeft) : '')
    .replace(/\{plano\}/gi, ctx.planPhrase || '')
    .replace(/\{portal\}/gi, ctx.portalUrl || '')
    .replace(/\{renovar\}/gi, ctx.renewUrl || '');
}

// Monta e envia o e-mail de uma etapa para um destinatário. Não deduplica aqui
// (quem chama decide); devolve o resultado do envio.
export async function sendStageEmail(stageKey, ctx) {
  if (!ctx.email) return { ok: false, skipped: true, reason: 'Cliente sem e-mail cadastrado.' };
  const links = emailLinks();
  const emCfg = emailConfig();

  // E-mail de COMPRA (boas-vindas): texto-modelo editável (por plano ou o padrão global).
  if (stageKey === 'welcome') {
    // Teste grátis usa o texto próprio de TESTE; compra usa o texto de compra.
    const wc = ctx.isTrial ? trialWelcomeConfig() : welcomeConfig();
    if (!wc.enabled) return { ok: false, skipped: true, reason: ctx.isTrial ? 'Mensagem do teste desligada.' : 'Mensagem de compra desligada.' };
    const tmpl = (ctx.welcomeMsg && ctx.welcomeMsg.trim()) ? ctx.welcomeMsg : wc.message;
    const subject = (ctx.welcomeSubject && ctx.welcomeSubject.trim()) ? ctx.welcomeSubject : wc.subject;
    const html = renderWelcomeTemplate(tmpl, {
      name: ctx.name, username: ctx.username, password: ctx.password,
      planPhrase: ctx.planPhrase || '', validade: ctx.validade || '',
      portalUrl: ctx.portalUrl || links.portal,
      device: deviceFor(ctx.email),
    });
    return sendEmail(ctx.email, fillVars(subject, ctx) || (ctx.isTrial ? TRIAL_WELCOME_DEFAULT_SUBJECT : WELCOME_DEFAULT_SUBJECT), html, emCfg.senderPurchase);
  }

  const cfg = autoConfig();
  const stage = cfg.stages.find((s) => s.key === stageKey);
  if (!stage || !stage.enabled || !stage.channels.includes('email')) return { ok: false, skipped: true, reason: 'Etapa desligada para e-mail.' };
  const full = {
    ...ctx,
    renewUrl: ctx.renewUrl || links.renew,
    portalUrl: ctx.portalUrl || links.portal,
  };
  const isRenewed = stageKey === 'renewed';
  const wantCta = !isRenewed && full.renewUrl;
  // Nos lembretes de renovação, inclui o Pix copia-e-cola do plano do cliente
  // (válido até o vencimento). Não entra na confirmação ('renewed').
  let pix = null;
  if (!isRenewed && ctx.line) {
    try { const { ensureRenewalPix } = await import('./checkout.js'); pix = await ensureRenewalPix(ctx.line); } catch { /* sem Pix, e-mail segue normal */ }
  }
  // Na confirmação de renovação, mostramos o plano do cliente no rodapé.
  const footerNote = isRenewed
    ? (full.planPhrase ? `Seu plano: ${full.planPhrase}` : (full.validade ? `Válido até ${full.validade}` : ''))
    : (full.validade ? `Validade do seu plano: ${full.validade}` : '');
  // Resumo (usuário/plano/vencimento) nos lembretes de renovação.
  const summary = (!isRenewed && ctx.username)
    ? { username: ctx.username, plano: (pix && pix.planName) || full.planPhrase || '', vencimento: ctx.validade || '' }
    : null;
  const html = renderTemplate({
    title: stage.subject || stage.label,
    message: fillVars(stage.message, full),
    creds: null,
    ctaLabel: wantCta ? 'Renovar agora' : null,
    ctaUrl: wantCta ? full.renewUrl : null,
    footerNote,
    pix,
    summary,
  });
  return sendEmail(ctx.email, fillVars(stage.subject, full) || stage.label, html, fromForStage(stageKey, emCfg));
}

const fmtDate = (iso) => { const t = Date.parse(iso); return Number.isFinite(t) ? new Date(t).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' }) : ''; };
const profileEmail = (lineId) => one('SELECT name, email FROM profiles WHERE line_id = ?', lineId) || {};
// Nome e e-mail do cliente; se o cadastro ainda não tem, usa o que ele digitou no checkout.
function contactOf(l) {
  const p = profileEmail(l.id);
  if (p.email) return p;
  const c = one('SELECT name, email FROM checkout_profiles WHERE username = ?', String(l.username || '')) || {};
  return { name: p.name || c.name, email: c.email || '' };
}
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
    // Frase do plano para o e-mail de compra: teste mostra o nome do plano (pago!),
    // pago mostra "3 meses — válido até DD/MM/AAAA". `extra.expDate` permite informar
    // o vencimento NOVO (ex.: renovação) antes do cache da linha atualizar.
    const venc = fmtDate(extra.expDate || line.expDate);
    let planPhrase = '';
    if (extra.isTrial) { planPhrase = extra.planName || 'Teste'; }
    else { const lbl = planLabel(extra.planDays); planPhrase = lbl ? (venc ? `${lbl} — válido até ${venc}` : lbl) : (venc ? `válido até ${venc}` : ''); }
    const r = await sendStageEmail(stageKey, {
      name: prof.name || line.username, email, username: line.username,
      password: extra.password || '', validade: venc, daysLeft: daysLeft(line),
      planPhrase, welcomeMsg: extra.welcomeMsg, welcomeSubject: extra.welcomeSubject, line, isTrial: Boolean(extra.isTrial),
    });
    if (r.ok) markSent(line.id, stageKey, ref);
    return r;
  } catch (e) { log('sendActionEmail erro:', stageKey, e.message); return { ok: false, reason: e.message }; }
}

// Fallback do cartão: depois de 3 tentativas falhas na assinatura, manda o cliente
// renovar por Pix (mesmo tema escuro, com o botão de copiar). Uma vez por ciclo.
export async function sendCardFallbackPix(line, extra = {}) {
  try {
    const prof = profileEmail(line.id);
    const email = extra.email || prof.email;
    if (!email) return { ok: false, skipped: true };
    const ref = `card_fallback:${line.expDate || ''}`;
    if (alreadySent(line.id, 'card_fallback', ref)) return { ok: false, skipped: true };
    let pix = null;
    try { const m = await import('./checkout.js'); pix = await m.ensureRenewalPix(line); } catch { /* sem Pix, segue mesmo assim */ }
    const venc = fmtDate(line.expDate);
    const html = renderTemplate({
      title: 'Não conseguimos renovar no seu cartão',
      message: `Oi ${prof.name || line.username}! Tentamos renovar sua assinatura no cartão, mas não deu certo. Sem problema: renove agora pelo Pix abaixo e continue assistindo.`,
      summary: { username: line.username, plano: (pix && pix.planName) || '', vencimento: venc },
      pix,
    });
    const r = await sendEmail(email, 'Renove sua Wapp TV com Pix', html, emailConfig().senderRenewal);
    if (r.ok) markSent(line.id, 'card_fallback', ref);
    return r;
  } catch (e) { log('sendCardFallbackPix erro:', e.message); return { ok: false, reason: e.message }; }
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
        const prof = contactOf(l);
        if (!prof.email) continue;
        const ref = `${s.key}:${l.expDate || ''}`;
        if (alreadySent(l.id, s.key, ref)) continue;
        const r = await sendStageEmail(s.key, { name: prof.name || l.username, email: prof.email, username: l.username, daysLeft: dl, validade: fmtDate(l.expDate), line: l });
        if (r.ok) { markSent(l.id, s.key, ref); sent++; }
      }
    }
  } catch (e) { log('runAutoEmails erro:', e.message); }
  finally { autoRunning = false; if (sent) log('Auto-emails enviados:', sent); }
}

// ---------- E-MAILS PARA QUEM FEZ SÓ O TESTE GRÁTIS (reconquista) ----------
// O teste grátis dura 4h. Enviamos: 1h antes de acabar, ao acabar, 24h depois e 7 dias depois.
// Cada e-mail traz um CUPOM configurável no painel pro cliente usar e assinar.
const TRIAL_DURATION_H = 4;
export const TRIAL_STAGES = [
  { key: 'trial_before1h', label: '1 hora antes de acabar', hoursFromExpiry: -1 },
  { key: 'trial_expired', label: 'Quando o teste acaba', hoursFromExpiry: 0 },
  { key: 'trial_after24h', label: '24 horas depois', hoursFromExpiry: 24 },
  { key: 'trial_after7d', label: '7 dias depois', hoursFromExpiry: 168 },
];
export const TRIAL_DEFAULT_SUBJECT = {
  trial_before1h: 'Seu teste está acabando ⏳',
  trial_expired: 'Seu teste acabou — continue assistindo! 📺',
  trial_after24h: 'Que tal voltar pra Wapp TV? 💚',
  trial_after7d: '50% de desconto no seu primeiro mês 🎁',
};
export const TRIAL_DEFAULT_MSG = {
  trial_before1h: 'Oi {nome}! Seu teste grátis da Wapp TV acaba em cerca de 1 hora.\nGostou da experiência? Garanta já o seu acesso e não pare de assistir aos seus canais, filmes e séries favoritos.\nUse o código {cupom} no checkout e aproveite!',
  trial_expired: 'Oi {nome}! Seu teste grátis acabou, mas a diversão não precisa parar. 😊\nAssine agora e volte a assistir tudo em alta definição, sem travamento.\nUse o código {cupom} no checkout.',
  trial_after24h: 'Oi {nome}! Passou 1 dia desde o seu teste na Wapp TV.\nQue tal voltar? Com o código {cupom} você assina com uma condição especial. É rápido, fácil e sem complicação.',
  trial_after7d: 'Oi {nome}! Liberamos um presente só seu: {desconto} de desconto no primeiro mês do Plano Mensal da Wapp TV.\nSeu cupom: {cupom}\nEle vale por 3 dias, até {validade}, só no Plano Mensal. Na hora de assinar, use este mesmo e-mail.\nDepois do primeiro mês, a renovação é pelo preço normal do plano.',
};

export function trialConfig() {
  const s = getSetting('automsg', {}) || {};
  const saved = (s.trial_stages && typeof s.trial_stages === 'object') ? s.trial_stages : {};
  return {
    enabled: s.trial_enabled === true, // começa DESLIGADO (precisa ligar + cupom no painel)
    promoCode: s.trial_promo_code || '',
    stages: TRIAL_STAGES.map((st) => {
      const d = saved[st.key] || {};
      return {
        key: st.key, label: st.label, hoursFromExpiry: st.hoursFromExpiry,
        enabled: d.enabled !== false,
        // Cada mensagem tem o seu cupom ('' = sem cupom).
        coupon: typeof d.coupon === 'string' ? d.coupon : (s.trial_promo_code || ''),
        subject: (typeof d.subject === 'string' && d.subject.trim()) ? d.subject : TRIAL_DEFAULT_SUBJECT[st.key],
        message: (typeof d.message === 'string' && d.message.trim()) ? d.message : TRIAL_DEFAULT_MSG[st.key],
      };
    }),
  };
}

// Resumo para o painel: quais e-mails estão ligados e quando saiu o último de cada.
export function emailStatus() {
  const since = new Date(Date.now() - 30 * DAY).toISOString();
  const auto = autoConfig(); const trial = trialConfig();
  const row = (key, label, on) => {
    const r = one('SELECT MAX(sent_at) AS last, SUM(sent_at >= ?) AS n FROM email_log WHERE stage = ?', since, key) || {};
    return { key, label, on, last: r.last || null, count30: r.n || 0 };
  };
  return {
    sending: emailConfig().enabled, hasKey: auto.hasResendKey,
    items: [
      row('welcome', welcomeConfig().enabled === trialWelcomeConfig().enabled ? 'Compra confirmada e teste liberado'
        : `Compra confirmada (${welcomeConfig().enabled ? 'ligado' : 'desligado'}) e teste liberado (${trialWelcomeConfig().enabled ? 'ligado' : 'desligado'})`,
      welcomeConfig().enabled && trialWelcomeConfig().enabled),
      ...trial.stages.map((s) => row(s.key, `Teste: ${s.label.toLowerCase()}`, trial.enabled && s.enabled)),
      row('referral_invite', 'Convite para indicar e ganhar (24h depois)', inviteConfig().enabled && appSettings().referral_program_enabled !== false),
      ...auto.stages.map((s) => row(s.key, s.label, s.enabled && s.channels.includes('email'))),
    ],
  };
}

// Troca {nome}, {cupom}, {desconto} e {validade}. Sem cupom, tira as frases que falam dele.
function fillTrial(text, v) {
  let t = String(text || '');
  if (!v.cupom) t = t.split('\n').map((l) => l.split(/(?<=[.!?])\s+/).filter((f) => !/\{(cupom|desconto|validade)\}/i.test(f)).join(' ')).join('\n');
  return t.replace(/\{nome\}/gi, v.name || '').replace(/\{cupom\}/gi, v.cupom || '')
    .replace(/\{desconto\}/gi, v.desconto || '').replace(/\{validade\}/gi, v.validade || '');
}
const fmtDay = (iso) => new Date(iso).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza', day: '2-digit', month: '2-digit', year: 'numeric' });
/** Cupom da etapa pronto para uso (existe e está ativo), ou null. */
function stageCoupon(stage) {
  const c = stage.coupon ? couponByCode(stage.coupon) : null;
  if (!c || !c.active || (c.expires_at && Date.parse(`${c.expires_at}T23:59:59-03:00`) < Date.now())) return null;
  return c;
}
function trialHtml(stage, name, c, expiresAt) {
  const v = {
    name, cupom: c ? c.code : '',
    desconto: !c ? '' : c.type === 'percent' ? `${c.value}%` : `R$ ${(c.value / 100).toFixed(2).replace('.', ',')}`,
    validade: expiresAt ? fmtDay(expiresAt) : (c && c.expires_at ? fmtDay(`${c.expires_at}T12:00:00-03:00`) : ''),
  };
  const subject = fillTrial(stage.subject, v);
  const url = new URL(emailLinks().checkout);
  if (c) {
    url.searchParams.set('cupom', c.code);
    const plan = c.scope === 'days:30' ? one('SELECT id FROM sale_plans WHERE active=1 AND is_test=0 AND days BETWEEN 28 AND 31 ORDER BY sort, id LIMIT 1')
      : String(c.scope).startsWith('plan:') ? { id: c.scope.slice(5) } : null;
    if (plan) url.searchParams.set('plan', plan.id);
  }
  const html = renderTemplate({
    title: subject, message: fillTrial(stage.message, v), creds: null,
    ctaLabel: c && c.scope ? `Usar meu cupom de ${v.desconto}` : 'Assinar agora', ctaUrl: url.href,
    footerNote: c ? `Seu código de desconto: ${c.code}${v.validade ? ` · válido até ${v.validade}` : ''}` : '',
  });
  return { subject, html };
}

// Monta e envia um e-mail de teste (reconquista) usando o template com design.
async function sendTrialStage(stage, ft, cfg, emCfg) {
  const order = ft.order_ref ? one('SELECT payer_name FROM checkout_orders WHERE ref=?', ft.order_ref) : null;
  const name = (order && order.payer_name) || (ft.email || '').split('@')[0] || 'cliente';
  const c = stageCoupon(stage);
  // Prazo por cliente: começa a contar no envio deste e-mail.
  const expiresAt = c && c.valid_days > 0 ? grantCoupon(c, ft.email) : null;
  const { subject, html } = trialHtml(stage, name, c, expiresAt);
  return sendEmail(ft.email, subject, html, emCfg.senderRenewal);
}

// ---------- Cupom do 7º dia para quem fez o teste HÁ MAIS TEMPO (botão no painel) ----------
// Só quem não assinou e ainda não recebeu este cupom. No máximo 60 por clique.
export function catchupList() {
  const st = trialConfig().stages.find((x) => x.key === 'trial_after7d'); const c = stageCoupon(st);
  if (!c || !(c.valid_days > 0)) return { coupon: '', items: [], stage: st };
  const limit = new Date(Date.now() - (TRIAL_DURATION_H + 168 + 6) * 3600_000).toISOString();
  const seen = new Set();
  const items = all("SELECT * FROM free_trials WHERE email IS NOT NULL AND email != '' AND username != '' AND created_at < ? ORDER BY id DESC", limit).filter((ft) => {
    const k = emailKey(ft.email);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return !one('SELECT 1 AS x FROM coupon_grants WHERE code=? AND email_key=?', c.code.toUpperCase(), k) && !paidOrders(ft.email).length;
  });
  return { coupon: c.code, items, stage: st };
}
let catchupRunning = false;
export async function sendCatchup() {
  const emCfg = emailConfig();
  if (!emCfg.enabled) return { ok: false, reason: 'O envio de e-mails está desligado ou sem a chave do Resend.' };
  if (catchupRunning) return { ok: false, reason: 'Já existe um envio em andamento.' };
  catchupRunning = true;
  let sent = 0; let failed = '';
  try {
    const { items, stage, coupon } = catchupList();
    for (const ft of items.slice(0, 60)) {
      const r = await sendTrialStage(stage, ft, null, emCfg);
      if (r.ok) { markSent(0, 'trial_after7d', `ft${ft.id}`); sent++; } else {
        run('DELETE FROM coupon_grants WHERE code=? AND email_key=?', coupon.toUpperCase(), emailKey(ft.email)); // não recebeu: pode tentar de novo
        failed = r.reason || 'falha no envio';
        if (r.status) break;
      }
      await new Promise((ok) => setTimeout(ok, 600)); // respeita o limite por segundo do Resend
    }
    return { ok: true, sent, left: catchupList().items.length, failed };
  } finally { catchupRunning = false; }
}

// ---------- CONVITE "INDIQUE E GANHE" (24h depois do teste ou da ativação) ----------
export const INVITE_DEFAULT_SUBJECT = 'Precisando de uma renda extra? Ganhe até {maximo} por indicação 💰';
export const INVITE_DEFAULT_MSG = `Oi {nome}! Sabia que dá para ganhar dinheiro indicando a Wapp TV?
Você recebe a partir de {minimo} por indicação, e até {maximo} quando a pessoa assina o plano anual. Não tem limite de indicações.
É simples: entre no Portal do Colaborador, copie o seu link e envie para amigos, família e grupos. Quando alguém assinar pelo seu link, a comissão aparece no seu saldo e você recebe por Pix.
Você já tem acesso! Entre com o mesmo usuário e senha do aplicativo.
Seu usuário: {usuario}`;
const brl = (c) => (Number(c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(',00', '');
export function inviteConfig() {
  const s = (getSetting('automsg', {}) || {}).referral_invite || {};
  return { enabled: s.enabled !== false, subject: s.subject || INVITE_DEFAULT_SUBJECT, message: s.message || INVITE_DEFAULT_MSG };
}
function inviteHtml({ name, username }) {
  const s = { ...DEFAULT_SETTINGS, ...(getSetting('app', {}) || {}) }; const cfg = inviteConfig();
  const tiers = [s.referral_commission_cents, s.referral_commission_3m_cents, s.referral_commission_6m_cents, s.referral_commission_12m_cents].map((x) => Number(x) || 0);
  const fill = (t) => String(t).split('\n').filter((l) => username || !l.includes('{usuario}')).join('\n')
    .replace(/\{nome\}/gi, name || '').replace(/\{usuario\}/gi, username || '')
    .replace(/\{minimo\}/gi, brl(tiers[0])).replace(/\{maximo\}/gi, brl(Math.max(...tiers)));
  const subject = fill(cfg.subject);
  return { subject, html: renderTemplate({
    title: subject, message: fill(cfg.message), creds: null, ctaLabel: 'Quero ganhar dinheiro', ctaUrl: PARTNER_URL,
    footerNote: `Comissão por compra paga: 1 mês ${brl(tiers[0])}, 3 meses ${brl(tiers[1])}, 6 meses ${brl(tiers[2])}, 1 ano ${brl(tiers[3])}. Saque a partir de ${brl(s.referral_min_payout_cents)}.`,
  }) };
}
let inviteRunning = false;
/** Uma vez por pessoa (e-mail). Vale para teste, compra no site e conta criada no painel. */
export async function runInviteEmails() {
  const emCfg = emailConfig();
  if (inviteRunning || !emCfg.enabled || !inviteConfig().enabled || appSettings().referral_program_enabled === false) return;
  inviteRunning = true; let sent = 0;
  try {
    const from = new Date(Date.now() - 72 * 3600_000).toISOString(); const to = new Date(Date.now() - 24 * 3600_000).toISOString();
    const list = [
      ...all(`SELECT f.email, f.username, o.payer_name AS name FROM free_trials f LEFT JOIN checkout_orders o ON o.ref=f.order_ref
        WHERE f.email != '' AND f.username != '' AND f.created_at BETWEEN ? AND ?`, from, to),
      ...cachedLines().filter((l) => !l.trash && !l.isTrial && l.createdAt && Date.parse(l.createdAt) >= Date.parse(from) && Date.parse(l.createdAt) <= Date.parse(to))
        .map((l) => { const p = contactOf(l); return { email: p.email, name: p.name, username: l.username }; }),
    ];
    for (const x of list) {
      const key = emailKey(x.email);
      if (!key || alreadySent(0, 'referral_invite', key)) continue;
      const { subject, html } = inviteHtml({ name: x.name || String(x.email).split('@')[0], username: x.username });
      const r = await sendEmail(x.email, subject, html, emCfg.senderRenewal);
      if (r.ok) { markSent(0, 'referral_invite', key); sent++; }
    }
  } catch (e) { log('runInviteEmails erro:', e.message); }
  finally { inviteRunning = false; if (sent) log('Convites de indicação enviados:', sent); }
}
export async function sendInviteTest(to) {
  const { subject, html } = inviteHtml({ name: 'Cliente', username: 'exemplo123' });
  return sendEmail(to, `${subject} (teste)`, html, emailConfig().senderRenewal);
}

// ---------- Ajuste único: cupons e mensagens pedidos pelo dono (dez/2026) ----------
export function setupCampaigns() {
  if (getSetting('campaign_2026_12', null)) return;
  const add = (code, value, scope, days, first) => {
    if (!couponByCode(code)) run('INSERT INTO coupons(code, type, value, active, max_uses, used_count, expires_at, scope, valid_days, first_only, created_at) VALUES(?,?,?,1,0,0,NULL,?,?,?,?)', code, 'percent', value, scope, days, first, nowIso());
    return code;
  };
  const ten = add('VOLTA10', 10, '', 0, 0);
  const half = add(couponByCode('VOLTA50') ? 'MENSAL50' : 'VOLTA50', 50, 'days:30', 3, 1);
  const s = getSetting('automsg', {}) || {}; const st = { ...(s.trial_stages || {}) };
  const old = st.trial_after7d || null;
  st.trial_after24h = { ...st.trial_after24h, coupon: ten };
  st.trial_after7d = { enabled: old?.enabled !== false, coupon: half }; // assunto e texto novos (padrão)
  setSetting('automsg', { ...s, trial_stages: st });
  setSetting('campaign_2026_12', { at: nowIso(), previous7d: old });
}

// Varredura dos testes grátis: envia cada etapa uma única vez, no horário certo.
let trialRunning = false;
export async function runTrialEmails() {
  const cfg = trialConfig();
  if (trialRunning || !cfg.enabled) return;
  const emCfg = emailConfig();
  if (!emCfg.enabled) return;
  trialRunning = true;
  let sent = 0;
  try {
    const now = Date.now();
    const rows = all("SELECT * FROM free_trials WHERE email IS NOT NULL AND email != ''");
    for (const ft of rows) {
      const created = Date.parse(ft.created_at);
      if (!created) continue;
      const expiry = created + TRIAL_DURATION_H * 3600_000;
      // Converteu? (assinou um plano pago com o mesmo e-mail depois do teste) → não manda win-back.
      const converted = paidOrders(ft.email).some((o) => o.created_at >= ft.created_at);
      for (const st of cfg.stages) {
        if (!st.enabled) continue;
        const threshold = expiry + st.hoursFromExpiry * 3600_000;
        if (now < threshold) continue; // ainda não chegou a hora
        if (now - threshold > 6 * 3600_000) continue; // alvo passou há muito (não reenvia retroativo)
        if (st.key === 'trial_before1h' && now >= expiry) continue; // tarde demais p/ "1h antes"
        if (converted) continue; // já virou cliente: não manda e-mail de reconquista
        const ref = `ft${ft.id}`;
        if (alreadySent(0, st.key, ref)) continue;
        const r = await sendTrialStage(st, ft, cfg, emCfg);
        if (r.ok) { markSent(0, st.key, ref); sent++; }
      }
    }
  } catch (e) { log('runTrialEmails erro:', e.message); }
  finally { trialRunning = false; if (sent) log('E-mails de teste enviados:', sent); }
}

// Envia um e-mail de TESTE (reconquista) de exemplo, pra conferir o visual.
export async function sendTrialTestEmail(to, stageKey) {
  const cfg = trialConfig();
  const st = cfg.stages.find((s) => s.key === stageKey) || cfg.stages[0];
  const emCfg = emailConfig();
  const c = stageCoupon(st);
  const { subject, html } = trialHtml(st, 'Cliente', c, c && c.valid_days > 0 ? new Date(Date.now() + c.valid_days * DAY).toISOString() : null);
  return sendEmail(to, `${subject} (teste)`, html, emCfg.senderRenewal);
}

// Envia um e-mail de TESTE: mostra o e-mail de boas-vindas REAL, com dados de exemplo,
// pra você ver exatamente o que o cliente recebe na compra.
export async function sendTestEmail(to, tmpl, { trial = false } = {}) {
  const links = emailLinks();
  const wc = trial ? trialWelcomeConfig() : welcomeConfig();
  const venc = new Date(Date.now() + 90 * DAY).toLocaleDateString('pt-BR', { timeZone: 'America/Fortaleza' });
  const html = renderWelcomeTemplate((tmpl && tmpl.trim()) ? tmpl : wc.message, {
    name: 'Cliente', username: 'exemplo123', password: 'senha456',
    planPhrase: trial ? 'Teste grátis (4 horas)' : `3 meses — válido até ${venc}`, validade: venc,
    portalUrl: links.portal, device: '',
  });
  return sendEmail(to, `${wc.subject} (teste)`, html, emailConfig().senderPurchase);
}
