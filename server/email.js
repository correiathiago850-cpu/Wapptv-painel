// Envio de e-mails automáticos com design, via Resend.
// A chave do Resend fica guardada CRIPTOGRAFADA em getSetting('automsg').resend_key_enc
// (nunca é devolvida pela API nem vai pro código). As 7 etapas (régua) ficam na mesma config.
import { repeatsToEmail } from './trial-repeats.js';
import { getSetting, setSetting, run, one, all, appSettings, siteWhatsapp, DEFAULT_SETTINGS } from './db.js';
import { open, seal } from './crypto-box.js';
import { loginUrl } from './login-link.js';
import { isBuyer, hasReview, reviewToken } from './reviews.js';
import { abandoned, abandonedRenewals, newCart, dropCart } from './funnel.js';
import { log, nowIso, daysLeft, DAY } from './util.js';
import { cachedLines, cachedLine } from './lines.js';
import { couponByCode, applyCoupon, inScope, alreadyCustomer, phoneKey, grantCoupon, emailKey, paidOrders, usedOnce } from './coupons.js';
import { createOffer, dropOffer, promoOption, payMethod, autoRenewOk, savedCard, refusedCard, contact, endOfDayIn } from './offers.js';

const RESEND_API = 'https://api.resend.com/emails';

// Etapas (as mensagens). offset null = disparada por AÇÃO (compra/renovação);
// offset número = disparada por TEMPO (dias para vencer/depois de vencer).
// Modelo PADRÃO do e-mail de compra (boas-vindas). Editável no painel (global e por plano).
// Tokens inline: {nome} {usuario} {senha} {plano} {validade}
// Blocos (sozinhos na linha): {acesso} (caixa de usuário/senha), {botao_portal}, {botao_app}
// "# " no começo da linha = título; **texto** = negrito.
export const WELCOME_DEFAULT_MSG = `Olá {nome}! 👋
# Assinatura confirmada! 🎉
Este é o seu acesso:
{acesso}
📅 Plano: {plano}
**📺 Para assistir na TV**
{botao_tv}
> Lá você também vê como instalar no celular.
**📱 Para assistir no celular**
{botao_app}
{botao_whatsapp}`;
export const WELCOME_DEFAULT_SUBJECT = 'Bem-vindo à Wapp TV! 🎉';

// E-mail enviado NA HORA em que o TESTE grátis é criado (texto próprio, editável no painel).
export const TRIAL_WELCOME_DEFAULT_MSG = `Olá {nome}! 👋
# Seu teste grátis foi liberado! 🎉
Este é o seu acesso. Ele vale por 4 horas:
{acesso}
**📺 Para assistir na TV**
{botao_tv}
> Lá você também vê como instalar no celular.
**📱 Para assistir no celular**
{botao_app}
**💚 Gostou? Continue assistindo**
{botao_ativar}
{botao_whatsapp}`;
export const TRIAL_WELCOME_DEFAULT_SUBJECT = 'Seu teste grátis da Wapp TV foi liberado! 🎉';

export const AUTO_STAGES = [
  { key: 'before7', label: '7 dias antes de vencer', offset: -7 },
  { key: 'before3', label: '3 dias antes de vencer', offset: -3 },
  { key: 'before1', label: '1 dia antes de vencer', offset: -1 },
  { key: 'expired0', label: 'No dia em que vence', offset: 0 },
  { key: 'renewed', label: 'Renovação confirmada', offset: null },
  { key: 'card_notice', label: '3 dias antes de cobrar no cartão', offset: null },
  { key: 'after3', label: '3 dias depois de vencer', offset: 3 },
  { key: 'after7', label: '7 dias depois de vencer', offset: 7 },
  // Mesma data do after7, para quem JÁ usou um cupom de 50%.
  { key: 'after7b', label: '7 dias depois de vencer (já usou os 50%)', offset: null },
  // Só para quem já usou um cupom de 50%.
  { key: 'after15', label: '15 dias depois de vencer (já usou os 50%)', offset: 15 },
  { key: 'after30', label: '30 dias depois de vencer', offset: 30 },
  { key: 'upsell7', label: '7 dias depois de assinar o mensal', offset: null },
];
// Cupons de cada e-mail (editáveis no painel).
const STAGE_COUPONS = { after7: ['RETORNO50'], after7b: ['GANHE1'], after15: ['VOLTA20'], after30: ['MAIS15'], upsell7: ['GANHE1', 'ANO10'] };
export const AUTO_DEFAULT_MSG = {
  before7: 'Oi {nome}! Sua Wapp TV vence em 7 dias. Garanta já sua renovação e continue assistindo 📺',
  before3: '{nome}, faltam 3 dias para o seu plano vencer. Renove e não fique sem seus canais e filmes!',
  before1: '⏰ {nome}, seu plano vence amanhã! Renove hoje para não ter interrupção.',
  expired0: '{nome}, seu plano venceu hoje. Renove agora e volte a assistir na hora!',
  renewed: 'Renovação confirmada, {nome}! ✅ Seu acesso continua liberado. Obrigado por seguir com a gente 💚',
  after3: 'Sentimos sua falta, {nome}! Faz 3 dias que seu plano venceu. Volte com 1 clique 💚',
  after7: 'Oi {nome}! Faz 7 dias que seu plano venceu e queremos você de volta.\nRenove o plano mensal com {desconto} e pague só {preco}.\nVale até {validade}, uma única vez por cliente.',
  after7b: 'Oi {nome}! Faz 7 dias que seu plano venceu. Que tal voltar com vantagem?\nRenove por 3 meses e ganhe {desconto}: você paga {preco} e assiste por 4 meses.\nVale até {validade}.',
  after15: 'Oi {nome}! Sentimos sua falta: já são 15 dias sem a Wapp TV.\nVolte no plano mensal por {preco}.\nVale até {validade}.',
  after30: 'Oi {nome}! Já faz 30 dias que seu plano venceu. Vamos voltar a assistir?\nRenove o plano mensal por {preco} e ganhe {desconto}: são 45 dias de acesso.\nVale até {validade}.',
  card_notice: 'Oi {nome}! Em {validade} vamos renovar sua Wapp TV no cartão salvo. Se estiver tudo certo, não precisa fazer nada.\nQuer trocar o cartão, mudar de plano ou pagar com Pix? Toque no botão abaixo.',
  upsell7: 'Oi {nome}! Obrigado por assinar a Wapp TV.\nSeparamos duas vantagens só para você, válidas até {validade}.\nO tempo novo soma ao que você já tem: nada se perde.',
};
const DEFAULT_SUBJECT = {
  before7: 'Sua Wapp TV vence em 7 dias',
  before3: 'Faltam 3 dias para o seu plano vencer',
  before1: 'Seu plano vence amanhã ⏰',
  expired0: 'Seu plano venceu hoje',
  renewed: 'Renovação confirmada ✅',
  after3: 'Sentimos sua falta na Wapp TV',
  after7: 'Volte para a Wapp TV com {desconto} 💚',
  after7b: 'Renove 3 meses e ganhe {desconto} 🎁',
  after15: 'Volte para a Wapp TV por {preco} no mês 💚',
  after30: 'Volte e ganhe {desconto} na Wapp TV 🎁',
  card_notice: 'Sua Wapp TV renova em {validade} 💳',
  upsell7: 'Pegue o plano anual pagando só 10 meses 🎁',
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
      coupons: Array.isArray(savedStages[s.key]?.coupons) ? savedStages[s.key].coupons : (STAGE_COUPONS[s.key] || []),
      couponSlots: (STAGE_COUPONS[s.key] || []).length,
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
    message: typeof s.welcome_msg === 'string' && s.welcome_msg.trim() && s.welcome_wa ? s.welcome_msg : WELCOME_DEFAULT_MSG,
  };
}

// Configuração do e-mail do TESTE grátis (enviado na hora da criação do teste).
// Texto da compra salvo ANTES de existirem o aviso da TV e o botão do WhatsApp: ganha o
// aviso e os botões junto do botão do portal, e o WhatsApp no fim. Depois de salvar de novo no
// painel, vale exatamente o que está escrito lá.
function withWhatsapp(msg) {
  if (msg.includes('{botao_whatsapp}')) return msg;
  const lines = msg.split(/\r?\n/);
  const i = lines.findIndex((l) => l.trim() === '{botao_portal}');
  if (i >= 0) lines.splice(i, 1, '📺 **Quer assistir na TV?** Acesse o Portal do Cliente para ativar na sua TV.', '{botao_tv}', '{botao_portal}');
  return [...lines, '{botao_whatsapp}'].join('\n');
}
// Texto salvo antes do e-mail curto (dez/2026) dá lugar ao novo padrão; salvou de novo, vale o salvo.
export function trialWelcomeConfig() {
  const s = getSetting('automsg', {}) || {};
  return {
    enabled: s.trial_welcome_enabled !== false,
    subject: typeof s.trial_welcome_subject === 'string' && s.trial_welcome_subject.trim() ? s.trial_welcome_subject : TRIAL_WELCOME_DEFAULT_SUBJECT,
    message: typeof s.trial_welcome_msg === 'string' && s.trial_welcome_msg.trim() && s.trial_welcome_wa ? s.trial_welcome_msg : TRIAL_WELCOME_DEFAULT_MSG,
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
// Botões no formato do checkout: largura toda, cantos arredondados, texto no centro.
function btnHtml(label, url, color = '#22c55e') {
  if (!label || !url) return '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 12px"><tr>
    <td align="center" bgcolor="${color}" style="border-radius:12px;background:${color}"><a href="${esc(url)}" style="display:block;padding:15px 12px;font-size:16px;line-height:1.3;font-weight:700;color:#ffffff;text-decoration:none;text-align:center;border-radius:12px">${esc(label)}</a></td>
  </tr></table>`;
}
// Botão secundário: só o contorno verde.
function btnOutline(label, url, color = '#22c55e') {
  if (!label || !url) return '';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 12px"><tr>
    <td align="center" style="border-radius:12px;border:1px solid ${color}"><a href="${esc(url)}" style="display:block;padding:14px 12px;font-size:16px;line-height:1.3;font-weight:700;color:#4ade80;text-decoration:none;text-align:center;border-radius:12px">${esc(label)}</a></td>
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
  const row = (label, val, line) => `<tr><td style="padding:12px 0;font-size:14px;color:#9fb0c9${line}">${label}</td>
    <td align="right" style="padding:12px 0;font-size:19px;font-weight:700;color:#e7edf7;word-break:break-all${line}">${esc(val)}</td></tr>`;
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 18px;background:#0e192e;border:1px solid #1f2d49;border-radius:12px"><tr><td style="padding:2px 16px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${row('Usuário', creds.username, '')}${row('Senha', creds.password || '', ';border-top:1px solid #1f2d49')}</table>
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
            <!--sair-->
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
      ${row('Usuário', summary.username)}${row('Plano', summary.plano)}${row(summary.novo ? 'Válido até' : 'Vencimento', summary.vencimento)}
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
    android: auto.play_store_url || app.playstore_url || '',
    ios: app.appstore_url || '',
  };
}
// Selos oficiais das lojas (imagem com a logo). Sem link no painel, o selo aparece sem
// destino, com o aviso "em breve" e o caminho para instalar pelo Portal do Cliente.
function storeButtons(device, helpUrl) {
  const s = storeLinks(); const site = new URL(emailLinks().portal).origin;
  const badge = (file, alt, w, url) => {
    const img = `<img src="${site}/assets/${file}" width="${w}" height="44" alt="${alt}" style="display:inline-block;border:0;width:${w}px;height:44px;margin:0 8px 8px 0">`;
    return url ? `<a href="${esc(url)}" style="text-decoration:none">${img}</a>` : img;
  };
  const play = badge('badge-google-play.png', 'Google Play', 148, s.android);
  const apple = badge('badge-app-store.png', 'App Store', 132, s.ios);
  // Aparelho do cliente primeiro; sem saber qual é, Google Play primeiro.
  const missing = [!s.android && 'Google Play', !s.ios && 'App Store'].filter(Boolean);
  const soon = missing.length ? `<p style="margin:0 0 16px;font-size:14px;line-height:1.5;color:#9fb0c9">Em breve ${missing.length === 2 ? 'nas lojas' : `na ${missing[0]}`}. <a href="${esc(helpUrl)}" style="color:#4ade80">Veja como instalar</a></p>` : '';
  return `<div style="margin:6px 0 4px;font-size:0;line-height:0">${device === 'ios' ? apple + play : play + apple}</div>${soon}`;
}
const storeText = (t, device) => { return device === 'android' ? t : t.replace(/Play Store/g, device === 'ios' ? 'App Store' : 'Play Store ou App Store'); };
/** Aparelho usado no último teste/compra feito com este e-mail. */
const deviceFor = (email) => one("SELECT device FROM checkout_orders WHERE LOWER(payer_email)=LOWER(?) AND device != '' ORDER BY id DESC LIMIT 1", String(email || ''))?.device || '';

const money = (c) => `R$ ${(Number(c || 0) / 100).toFixed(2).replace('.', ',')}`;
// Botões de pagamento: primeiro a forma que o cliente costuma usar, depois a outra.
function payButtons(url, method, { card = 'Renovar no cartão', pix = 'Renovar com Pix' } = {}) {
  const u = (m) => `${url}&m=${m}`;
  const note = (t) => `<p style="margin:12px 0 2px;font-size:15px;color:#cdd8ea">${t}</p>`;
  return method === 'card'
    ? btnHtml(`💳 ${card}`, u('card')) + note('Se preferir, pague com Pix:') + btnOutline(pix, u('pix'))
    : btnHtml(pix, u('pix')) + note('<strong>Você também pode pagar no cartão!</strong>') + btnOutline(`💳 ${card}`, u('card'));
}
// Caixa de promoção bem destacada (preço antigo riscado, quando houver).
function offerBox(o, until, button) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 18px"><tr>
    <td style="background:#0c2a1b;border:2px solid #22c55e;border-radius:14px;padding:18px">
      <div style="display:inline-block;background:#22c55e;color:#04140a;font-size:12px;font-weight:800;border-radius:999px;padding:4px 12px;margin-bottom:10px">${esc(o.benefit.toUpperCase())}</div>
      <div style="font-size:20px;font-weight:800;color:#ffffff;line-height:1.3">${esc(o.title)}</div>
      <div style="margin:8px 0 4px">${o.oldCents ? `<span style="font-size:17px;color:#9fb0c9;text-decoration:line-through">De ${money(o.oldCents)}</span><br>` : ''}<span style="font-size:28px;font-weight:800;color:#4ade80">${o.oldCents ? 'por ' : ''}${money(o.cents)}</span></div>
      <div style="font-size:13px;color:#cdd8ea;margin-bottom:${button ? '10px' : '0'}">Cupom ${esc(o.coupon)} · válido até ${esc(until)}</div>
      ${button || ''}
    </td></tr></table>`;
}

function renderTemplate({ title, message, creds, ctaLabel, ctaUrl, footerNote, pix, summary, extra, banner }) {
  const paras = String(message || '').split(/\n+/).filter(Boolean).map((x) => para(esc(x))).join('');
  const card = `${banner || ''}<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:#e7edf7">${esc(title)}</h1>
    ${paras}${credsHtml(creds)}${summaryHtml(summary)}${extra || ''}${pixHtml(pix)}${btnHtml(ctaLabel, ctaUrl)}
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
// Fim do e-mail: dois botões pequenos, Portal do Cliente (já logado) e ajuda no WhatsApp.
function helpWhats(ctx, portal) {
  const text = `Olá! ${ctx.isTrial ? 'Estou no teste grátis da' : 'Sou cliente da'} Wapp TV${ctx.username ? ` (usuário ${ctx.username})` : ''} e preciso de ajuda.`;
  const url = `https://wa.me/${siteWhatsapp().replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
  const mini = (label, href) => `<td width="48%" align="center" style="width:48%;border-radius:10px;background:#1a2742;border:1px solid #2a3a5c"><a href="${esc(href)}" style="display:block;padding:11px 6px;font-size:13px;font-weight:700;color:#e7edf7;text-decoration:none;text-align:center">${label}</a></td>`;
  return `<div style="border-top:1px solid #1f2d49;margin:20px 0 16px;font-size:0;line-height:0">&nbsp;</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${mini('Portal do Cliente', portal)}<td width="4%" style="width:4%;font-size:0">&nbsp;</td>${mini('Ajuda no WhatsApp', url)}</tr></table>`;
}
// Renderiza o e-mail de compra a partir de um TEXTO-MODELO editável, com tokens e blocos.
function renderWelcomeTemplate(tmpl, ctx) {
  const creds = { username: ctx.username, password: ctx.password };
  // Botões que abrem já logados (teste e compra). Sem o acesso em mãos (amostra), link comum.
  const site = new URL(emailLinks().portal).origin;
  const plain = { tv: `${site}/area-cliente/#/aplicativos`, portal: ctx.portalUrl, ativar: `${site}/checkout/` };
  const to = (v) => (ctx.lineId ? loginUrl(site, v, { lineId: ctx.lineId, username: ctx.username, password: ctx.password, days: ctx.isTrial ? 7 : 30 }) : plain[v]);
  const blocks = {
    '{acesso}': () => credsHtml(creds),
    '{botao_portal}': () => btnOutline('Portal do Cliente', to('portal')),
    '{botao_app}': () => storeButtons(ctx.device, to('tv')),
    '{botao_tv}': () => btnHtml('Ativar na TV', to('tv')),
    '{botao_ativar}': () => btnOutline('Assinar com este acesso', to('ativar')),
    '{botao_whatsapp}': () => helpWhats(ctx, to('portal')),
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
    if (line.startsWith('> ')) { html += `<p style="margin:-2px 0 18px;font-size:14px;line-height:1.5;color:#9fb0c9">${mdInline(fillTokens(line.slice(2)))}</p>`; continue; } // observação pequena
    // "Wapp TV" ganha a cor da marca automaticamente; tokens inline preenchidos.
    html += para(mdInline(storeText(fillTokens(line), ctx.device)).replace(/Wapp TV/g, '<strong style="color:#16a34a">Wapp TV</strong>'));
  }
  return shell(html);
}

// ---------- "Não quero mais receber" (só promoções; acesso, vencimento e pagamento continuam) ----------
const optedOut = (email) => Boolean(one('SELECT 1 AS x FROM email_optout WHERE email_key=?', emailKey(email)));
export function setOptout(token, off) {
  const email = open(String(token || ''));
  if (!email || !emailKey(email)) return null;
  if (off) run('INSERT OR IGNORE INTO email_optout(email_key, created_at) VALUES(?,?)', emailKey(email), nowIso());
  else run('DELETE FROM email_optout WHERE email_key=?', emailKey(email));
  return email;
}
// Versão só texto: filtros de spam desconfiam de e-mail que só tem HTML.
const toText = (html) => html.replace(/<head[\s\S]*?<\/head>|<!--[\s\S]*?-->/g, '').replace(/<a [^>]*href="(http[^"]+)"[^>]*>([\s\S]*?)<\/a>/g, '$2: $1')
  .replace(/<\/(p|div|tr|h1|table)>|<br>/g, '\n').replace(/<[^>]+>/g, '').replace(/&#187;/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
  .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');

export async function sendEmail(to, subject, html, fromAddr, { promo = false } = {}) {
  const cfg = emailConfig();
  if (!cfg.enabled) return { ok: false, skipped: true, reason: 'Envio de e-mail desligado ou sem chave/remetente.' };
  if (!to || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(to))) return { ok: false, reason: 'E-mail do destinatário inválido.' };
  const addr = fromAddr || cfg.from;
  const from = cfg.fromName ? `${cfg.fromName} <${addr}>` : addr;
  const replyTo = cfg.supportEmail || undefined;
  let headers;
  if (promo) {
    if (optedOut(to)) return { ok: false, skipped: true, reason: 'Cliente pediu para não receber promoções.' };
    const t = encodeURIComponent(seal(String(to))); const site = new URL(emailLinks().portal).origin;
    html = html.replace('<!--sair-->', `<div style="margin-top:8px;font-size:12px"><a href="${site}/sair/?t=${t}" style="color:#8294ad">Não quero mais receber promoções</a></div>`);
    headers = { 'List-Unsubscribe': `<${site}/api/portal/email-unsubscribe?t=${t}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' };
  }
  try {
    const r = await fetch(RESEND_API, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to, subject, html, text: toText(html), ...(headers ? { headers } : {}), ...(replyTo ? { reply_to: replyTo } : {}) }),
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
    // O teste usa sempre o texto da tela "1. Teste grátis"; a compra pode ter texto por plano.
    const tmpl = (!ctx.isTrial && ctx.welcomeMsg && ctx.welcomeMsg.trim()) ? withWhatsapp(ctx.welcomeMsg) : wc.message;
    const subject = (ctx.welcomeSubject && ctx.welcomeSubject.trim()) ? ctx.welcomeSubject : wc.subject;
    const html = renderWelcomeTemplate(tmpl, {
      name: ctx.name, username: ctx.username, password: ctx.password,
      planPhrase: ctx.planPhrase || '', validade: ctx.validade || '',
      portalUrl: ctx.portalUrl || links.portal,
      device: deviceFor(ctx.email), isTrial: ctx.isTrial, lineId: ctx.line?.id,
    });
    return sendEmail(ctx.email, fillVars(subject, ctx) || (ctx.isTrial ? TRIAL_WELCOME_DEFAULT_SUBJECT : WELCOME_DEFAULT_SUBJECT), html, emCfg.senderPurchase);
  }

  const stage = autoConfig().stages.find((s) => s.key === stageKey);
  if (!stage || !stage.enabled || !stage.channels.includes('email')) return { ok: false, skipped: true, reason: 'E-mail desligado.' };
  if (stageKey === 'renewed') {
    const m = stageMail(stage, ctx, null);
    return sendEmail(ctx.email, m.subject, m.html, fromForStage(stageKey, emCfg));
  }
  if (!ctx.line) return { ok: false, skipped: true, reason: 'Acesso não encontrado.' };
  // Link pessoal deste envio. Se o e-mail não sair, a oferta é apagada (o prazo não corre).
  const offer = createOffer(ctx.line.id, stageKey, stage.coupons);
  const m = stageMail(stage, ctx, { url: renewUrl(offer.token), method: payMethod(ctx.line.id), promos: JSON.parse(offer.codes).map(promoOption).filter(Boolean), until: offer.expires_at });
  const r = await sendEmail(ctx.email, m.subject, m.html, fromForStage(stageKey, emCfg), { promo: /^(after|upsell)/.test(stageKey) });
  if (!r.ok) dropOffer(offer.token);
  return r;
}
const renewUrl = (token) => `${new URL(emailLinks().portal).origin}/renovar/?o=${token}`;

/** Monta assunto e corpo de um e-mail da régua (usado no envio e na prévia do painel). */
function stageMail(stage, ctx, pay) {
  const promos = pay?.promos || []; const first = promos[0]; const until = first ? fmtDay(pay.until) : '';
  const full = { ...ctx, renewUrl: pay?.url || '', portalUrl: ctx.portalUrl || emailLinks().portal, validade: first ? until : ctx.validade };
  const promoFill = (t) => (stage.couponSlots ? dropPromo(t, Boolean(first)) : String(t || '')).replace(/\{desconto\}/gi, first?.benefit || '').replace(/\{preco\}/gi, first ? money(first.cents) : '').replace(/\{cupom\}/gi, first?.coupon || '');
  const subject = fillVars(promoFill(stage.subject || ''), full) || 'Renove sua Wapp TV';
  let extra = '';
  if (pay) {
    if (promos.length > 1) {
      extra = promos.map((o) => offerBox(o, until, payButtons(`${pay.url}&p=${o.planId}`, pay.method, { card: 'Pagar no cartão', pix: 'Pagar com Pix' }))).join('');
    } else extra = (first ? offerBox(first, until) : '') + payButtons(pay.url, pay.method);
  }
  // Renovação confirmada: mostra o acesso, o plano (com bônus) e o NOVO vencimento.
  const summary = ctx.username ? { username: ctx.username, plano: pay ? ctx.planName || '' : String(ctx.planPhrase || '').split(' — ')[0], vencimento: ctx.validade || '', novo: !pay } : null;
  if (!pay) { // renovação confirmada: TV, portal já logado e ajuda
    const site = new URL(emailLinks().portal).origin; const id = ctx.line?.id;
    const to = (v, plain) => (id ? loginUrl(site, v, { lineId: id, username: ctx.username, password: ctx.password, days: 30 }) : plain);
    extra = btnHtml('Ativar na TV', to('tv', `${site}/area-cliente/#/aplicativos`)) + helpWhats({ username: ctx.username }, to('portal', full.portalUrl));
  }
  return { subject, html: renderTemplate({
    title: subject, message: fillVars(promoFill(stage.message), full), creds: null, summary, extra,
    footerNote: pay ? '' : 'Seu usuário e sua senha continuam os mesmos.',
  }) };
}
// Sem promoção ativa, tira as frases que falam dela.
function dropPromo(text, has) {
  if (has) return String(text || '');
  return String(text || '').split('\n').map((l) => l.split(/(?<=[.!?])\s+/).filter((f) => !/\{(cupom|desconto|preco)\}|\{validade\}/i.test(f)).join(' ')).filter(Boolean).join('\n');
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
const markSent = (lineId, stage, ref, id = null) => { try { run('INSERT OR IGNORE INTO email_log(line_id, stage, ref, sent_at, resend_id) VALUES(?,?,?,?,?)', lineId, stage, ref, nowIso(), id || null); } catch { /* ignora */ } };

// Dispara um e-mail de AÇÃO (compra/renovação) na hora, já deduplicando por ciclo.
export async function sendActionEmail(stageKey, line, extra = {}) {
  try {
    const prof = profileEmail(line.id);
    const email = extra.email || prof.email;
    if (!email) return { ok: false, skipped: true };
    const logKey = stageKey === 'welcome' && extra.isTrial ? 'trial_welcome' : stageKey;
    const ref = `${stageKey}:${line.expDate || extra.createdAt || ''}`;
    if (alreadySent(line.id, logKey, ref)) return { ok: false, skipped: true };
    // Frase do plano para o e-mail de compra: teste mostra o nome do plano (pago!),
    // pago mostra "3 meses — válido até DD/MM/AAAA". `extra.expDate` permite informar
    // o vencimento NOVO (ex.: renovação) antes do cache da linha atualizar.
    const venc = fmtDate(extra.expDate || line.expDate);
    let planPhrase = '';
    if (extra.isTrial) { planPhrase = extra.planName || 'Teste'; }
    else { const b = Number(extra.bonusDays) || 0; const lbl = planLabel(extra.planDays) + (b ? ` + ${b % 30 === 0 ? planLabel(b) : `${b} dias`} grátis` : ''); planPhrase = lbl ? (venc ? `${lbl} — válido até ${venc}` : lbl) : (venc ? `válido até ${venc}` : ''); }
    const r = await sendStageEmail(stageKey, {
      name: prof.name || line.username, email, username: line.username,
      password: extra.password || '', validade: venc, daysLeft: daysLeft(line),
      planPhrase, welcomeMsg: extra.welcomeMsg, welcomeSubject: extra.welcomeSubject, line, isTrial: Boolean(extra.isTrial),
    });
    if (r.ok) markSent(line.id, logKey, ref, r.id);
    return r;
  } catch (e) { log('sendActionEmail erro:', stageKey, e.message); return { ok: false, reason: e.message }; }
}

// Cartão recusado (um e-mail por recusa, até 4). Não fala em novas tentativas: quem abre quer pagar já.
function cardRefusedMail({ name, username, validade, url, n = 1, masked = '' }) {
  const subject = n === 1 ? 'Seu cartão foi recusado: veja como renovar' : 'Renove agora e continue assistindo';
  return { subject, html: renderTemplate({
    title: 'Não conseguimos renovar no seu cartão',
    message: `Oi ${name}! Tentamos renovar sua assinatura no cartão${masked ? ` ${masked}` : ''}, mas o banco recusou.\nÀs vezes é só um bloqueio de segurança. Se você já liberou no app do banco, tente de novo com o mesmo cartão. Também dá para usar outro cartão ou o Pix.\nPague agora e seu acesso renova na hora.`,
    summary: { username, plano: '', vencimento: validade },
    extra: payButtons(url, 'card', { card: 'Pagar no cartão agora' }),
  }) };
}
export async function sendCardFallbackPix(line, extra = {}) {
  try {
    const prof = profileEmail(line.id);
    const email = extra.email || prof.email;
    if (!email) return { ok: false, skipped: true };
    const ref = `card_fallback:${extra.charge || line.expDate || ''}:${extra.n || 1}`;
    if (alreadySent(line.id, 'card_fallback', ref)) return { ok: false, skipped: true };
    const offer = createOffer(line.id, 'card_fallback');
    const m = cardRefusedMail({ name: prof.name || line.username, username: line.username, validade: fmtDate(line.expDate), url: renewUrl(offer.token), n: extra.n, masked: extra.masked });
    const r = await sendEmail(email, m.subject, m.html, emailConfig().senderRenewal);
    if (r.ok) markSent(line.id, 'card_fallback', ref, r.id); else dropOffer(offer.token);
    return r;
  } catch (e) { log('sendCardFallbackPix erro:', e.message); return { ok: false, reason: e.message }; }
}

function cardNoticeMail(st, { name, username, date, card, url }) {
  const v = { name, username, validade: date };
  const subject = fillVars(st.subject, v);
  const row = (k, val) => (val ? `<tr><td style="padding:7px 0;font-size:13px;color:#9fb0c9">${k}</td><td align="right" style="padding:7px 0;font-size:15px;font-weight:700;color:#e7edf7">${esc(val)}</td></tr>` : '');
  const box = `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:6px 0 16px;background:#0e192e;border:1px solid #1f2d49;border-radius:12px"><tr><td style="padding:6px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${row('Cartão', card.masked || 'Salvo')}${row('Plano', card.plan)}${row('Valor', money(card.cents))}${row('Cobrança em', date)}</table></td></tr></table>`;
  return { subject, html: renderTemplate({ title: subject, message: fillVars(st.message, v), creds: null, extra: box + btnHtml('Ver ou trocar meu cartão', `${url}&m=card`), footerNote: `Acesso: ${username}` }) };
}
/** Aviso 3 dias antes de cobrar o cartão salvo. A data é a do Mercado Pago. */
let noticeRunning = false;
export async function runCardNotices() {
  const st = autoConfig().stages.find((s) => s.key === 'card_notice');
  if (noticeRunning || !emailConfig().enabled || !st.enabled || !st.channels.includes('email')) return;
  noticeRunning = true; let sent = 0;
  try {
    const { getSubscription } = await import('./mercadopago.js');
    for (const s of all("SELECT * FROM subscriptions WHERE method='card' AND gateway='mercadopago' AND status='authorized' AND fail_count=0 AND hold_until IS NULL AND line_id>0")) {
      const l = cachedLine(s.line_id); if (!l || l.trash) continue;
      const exp = Date.parse(l.expDate || ''); if (exp > Date.now() + 20 * DAY && Date.parse(s.created_at) > Date.now() - 20 * DAY) continue; // acabou de pagar
      const pre = await getSubscription(s.preapproval_id).catch(() => null);
      const at = Date.parse(pre?.next_payment_date || '');
      if (pre?.status !== 'authorized' || !(at > Date.now() + 0.5 * DAY && at <= Date.now() + 3.2 * DAY)) continue;
      const ref = `card_notice:${new Date(at).toISOString().slice(0, 10)}`;
      const prof = contactOf(l); const email = prof.email || s.payer_email;
      if (!email || alreadySent(l.id, 'card_notice', ref)) continue;
      const offer = createOffer(l.id, 'card_notice');
      const m = cardNoticeMail(st, { name: prof.name || l.username, username: l.username, date: fmtDate(new Date(at).toISOString()), card: savedCard(l.id), url: renewUrl(offer.token) });
      const r = await sendEmail(email, m.subject, m.html, emailConfig().senderRenewal);
      if (r.ok) { markSent(l.id, 'card_notice', ref, r.id); sent++; } else dropOffer(offer.token);
    }
  } catch (e) { log('runCardNotices erro:', e.message); }
  finally { noticeRunning = false; if (sent) log('Avisos de cobrança no cartão enviados:', sent); }
}

const planNameOf = (id) => (id ? one('SELECT name FROM sale_plans WHERE id=?', id)?.name || '' : '');

// 7 dias depois de assinar o MENSAL: oferta de 3 meses + 1 e de 1 ano pagando 10 (uma vez por acesso).
let upsellRunning = false;
export async function runUpsellEmails() {
  const st = autoConfig().stages.find((s) => s.key === 'upsell7');
  if (upsellRunning || !emailConfig().enabled || !st.enabled || !st.channels.includes('email')) return;
  upsellRunning = true; let sent = 0;
  try {
    const ago = (d) => new Date(Date.now() - d * DAY).toISOString();
    const rows = all(`SELECT o.*, p.name AS pname FROM checkout_orders o JOIN sale_plans p ON p.id=o.plan_id
      WHERE o.type='new' AND o.status='fulfilled' AND o.amount_cents>0 AND p.is_test=0 AND p.days BETWEEN 28 AND 31 AND o.line_id IS NOT NULL AND o.updated_at BETWEEN ? AND ?`, ago(9), ago(7));
    for (const o of rows) {
      const l = cachedLines().find((x) => x.id === Number(o.line_id));
      if (!l || l.trash || !o.payer_email || alreadySent(l.id, 'upsell7', 'once')) continue;
      if (one("SELECT 1 AS x FROM checkout_orders WHERE line_id=? AND type='renew' AND status='fulfilled' AND days>31", l.id)) continue; // já foi para um plano maior
      const r = await sendStageEmail('upsell7', { name: o.payer_name || l.username, email: o.payer_email, username: l.username, daysLeft: daysLeft(l), validade: fmtDate(l.expDate), planName: o.pname, line: l });
      if (r.ok) { markSent(l.id, 'upsell7', 'once', r.id); sent++; }
    }
  } catch (e) { log('runUpsellEmails erro:', e.message); }
  finally { upsellRunning = false; if (sent) log('Ofertas de 7 dias enviadas:', sent); }
}

// 10 dias depois da primeira compra: pede a avaliação (uma vez; quem já avaliou não recebe).
export const reviewMailOn = () => (getSetting('automsg', {}) || {}).review?.enabled !== false;
function reviewHtml(name, token) {
  const first = String(name || '').trim().split(/\s+/)[0] || ''; const subject = first ? `${first}, o que está achando da Wapp TV?` : 'O que está achando da Wapp TV?';
  return { subject, html: renderTemplate({ title: subject, message: 'Dê sua nota e, se quiser, deixe um comentário. Leva menos de 1 minuto.\nAlguma coisa não está funcionando bem? Conte para a gente resolver.', creds: null, ctaLabel: 'Dar minha nota ⭐', ctaUrl: `${new URL(emailLinks().portal).origin}/avaliar/?t=${token}` }) };
}
let reviewRunning = false;
export async function runReviewEmails() {
  const emCfg = emailConfig(); if (reviewRunning || !emCfg.enabled || !reviewMailOn()) return;
  reviewRunning = true; let sent = 0;
  try {
    const ago = (d) => new Date(Date.now() - d * DAY).toISOString();
    for (const o of all("SELECT * FROM checkout_orders WHERE type='new' AND status='fulfilled' AND amount_cents>0 AND mode!='test' AND line_id IS NOT NULL AND updated_at BETWEEN ? AND ?", ago(14), ago(10))) {
      const l = cachedLine(Number(o.line_id)); const email = l && (contact(l.id).email || o.payer_email);
      if (!l || l.trash || !email || daysLeft(l) < 0 || !isBuyer(l.id) || hasReview(l.id) || alreadySent(l.id, 'review10', 'once')) continue;
      const { subject, html } = reviewHtml(contact(l.id).name || o.payer_name, reviewToken(l.id));
      const r = await sendEmail(email, subject, html, emCfg.senderRenewal, { promo: true });
      if (r.ok) { markSent(l.id, 'review10', 'once', r.id); sent++; }
    }
  } catch (e) { log('runReviewEmails erro:', e.message); } finally { reviewRunning = false; if (sent) log('Pedidos de avaliação enviados:', sent); }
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
      // Cobrança automática em dia: não pede para pagar antes (o cartão renova sozinho).
      const auto = (dl > -3 && autoRenewOk(l.id)) || (dl > -6 && Boolean(refusedCard(l.id))); // cartão recusado tem e-mails próprios
      for (let s of timeStages) {
        if (dl !== -s.offset || auto) continue;
        const prof = contactOf(l);
        if (!prof.email) continue;
        const c = contact(l.id);
        const used = () => usedOnce({ email: prof.email, phone: c.phone || l.whatsapp, cpf: c.cpf, lineId: l.id });
        if (s.key === 'after15' && !used()) continue; // quem nunca usou os 50% não recebe esta
        // 7 dias: quem já usou os 50% recebe a oferta de 3 meses + 1.
        if (s.key === 'after7' && used()) {
          s = autoConfig().stages.find((x) => x.key === 'after7b');
          if (!s.enabled || !s.channels.includes('email')) continue;
        }
        const ref = `${s.key}:${l.expDate || ''}`;
        if (alreadySent(l.id, s.key, ref)) continue;
        const r = await sendStageEmail(s.key, { name: prof.name || l.username, email: prof.email, username: l.username, daysLeft: dl, validade: fmtDate(l.expDate), planName: planNameOf(c.plan_id), line: l });
        if (r.ok) { markSent(l.id, s.key, ref, r.id); sent++; }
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
  { key: 'trial_repeat', label: 'Tentou fazer outro teste (1 hora depois da tentativa)', hoursFromExpiry: null }, // não depende do fim do teste
];
export const TRIAL_DEFAULT_SUBJECT = {
  trial_before1h: 'Seu teste está acabando ⏳',
  trial_expired: 'Seu teste acabou — continue assistindo! 📺',
  trial_after24h: 'Que tal voltar pra Wapp TV? 💚',
  trial_after7d: '50% de desconto no seu primeiro mês 🎁',
  trial_repeat: 'Quer continuar assistindo? Deu tudo certo no teste? 💚',
};
export const TRIAL_DEFAULT_MSG = {
  trial_before1h: 'Oi {nome}! Seu teste grátis da Wapp TV acaba em cerca de 1 hora.\nGostou da experiência? Garanta já o seu acesso e não pare de assistir aos seus canais, filmes e séries favoritos.\nUse o código {cupom} no checkout e aproveite!',
  trial_expired: 'Oi {nome}! Seu teste grátis acabou, mas a diversão não precisa parar. 😊\nAssine agora e volte a assistir tudo em alta definição, sem travamento.\nUse o código {cupom} no checkout.',
  trial_after24h: 'Oi {nome}! Passou 1 dia desde o seu teste na Wapp TV.\nQue tal voltar? Com o código {cupom} você assina com uma condição especial. É rápido, fácil e sem complicação.',
  trial_repeat: 'Oi {nome}! Vimos que você quis fazer outro teste na Wapp TV. O teste grátis é um por pessoa, mas dá para continuar assistindo agora mesmo.\nCom o código {cupom} você ganha {desconto} de desconto no primeiro pagamento.\nTeve alguma dificuldade para instalar ou assistir? Fale com o nosso suporte que a gente ajuda.',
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
        coupon: typeof d.coupon === 'string' ? d.coupon : st.key === 'trial_repeat' ? 'VOLTA10' : (s.trial_promo_code || ''),
        subject: (typeof d.subject === 'string' && d.subject.trim()) ? d.subject : TRIAL_DEFAULT_SUBJECT[st.key],
        message: (typeof d.message === 'string' && d.message.trim()) ? d.message : TRIAL_DEFAULT_MSG[st.key],
      };
    }),
  };
}

// ---------- Mapa de TODOS os e-mails automáticos (tela "Visão geral" do painel) ----------
export function emailMap() {
  const since = new Date(Date.now() - 30 * DAY).toISOString();
  const auto = autoConfig(); const trial = trialConfig(); const ref = appSettings().referral_program_enabled !== false;
  const T = (k) => trial.stages.find((s) => s.key === k); const A = (k) => auto.stages.find((s) => s.key === k);
  const row = (key, label, when, on, coupons = [], page = '') => {
    const r = one('SELECT MAX(sent_at) AS last, SUM(sent_at >= ?) AS n FROM email_log WHERE stage = ?', since, key) || {};
    return { key, label, when, on, page, last: r.last || null, count30: r.n || 0,
      coupons: coupons.filter(Boolean).map((c) => ({ code: c, ok: Boolean(couponByCode(c)?.active) })) };
  };
  const t = (k, label, when) => row(k, label, when, trial.enabled && T(k).enabled, [T(k).coupon], 'mensagens-teste');
  const a = (k, label, when) => row(k, label, when, A(k).enabled && A(k).channels.includes('email'), A(k).coupons, k === 'upsell7' ? 'mensagens-compra' : 'mensagens-automaticas');
  return {
    sending: emailConfig().enabled, hasKey: auto.hasResendKey,
    groups: [
      { title: '1. Teste grátis', hint: 'Para quem fez o teste pelo site e ainda não assinou.', items: [
        row('trial_welcome', 'Teste liberado', 'Na hora, com usuário e senha', trialWelcomeConfig().enabled, [], 'mensagens-teste'),
        t('trial_before1h', 'Teste acabando', '1 hora antes de acabar'), t('trial_expired', 'Teste acabou', 'Quando acaba'),
        t('trial_after24h', 'Convite para assinar', '24 horas depois'), t('trial_after7d', '50% no primeiro mês', '7 dias depois'),
        t('trial_repeat', 'Tentou fazer outro teste', '1 hora depois da tentativa, uma vez por pessoa')] },
      { title: '2. Compra', hint: 'Para quem parou no pagamento e para quem acabou de assinar.', items: [
        row('cart_1h', 'Faltou pagar', '1 hora depois de gerar o Pix ou digitar os dados e não pagar', cartConfig().enabled, [cartConfig().coupon], 'mensagens-compra'),
        row('welcome', 'Compra confirmada', 'Na hora, com usuário e senha', welcomeConfig().enabled, [], 'mensagens-compra'),
        a('upsell7', 'Oferta de 3 meses ou 1 ano', '7 dias depois de assinar o mensal'),
        row('review10', 'Pedir avaliação', '10 dias depois de assinar', reviewMailOn(), [], 'avaliacoes')] },
      { title: '3. Indicação', hint: 'Para teste e assinante, uma vez por pessoa.', items: [
        row('referral_invite', 'Indique e ganhe dinheiro', '24 horas depois de assinar, ou 3 dias depois do teste', inviteConfig().enabled && ref, [], 'mensagens-compra')] },
      { title: '4. Vencimento', hint: 'Não vai para quem tem renovação automática em dia.', items: [
        a('before7', 'Vence em 7 dias', '7 dias antes'), a('before3', 'Vence em 3 dias', '3 dias antes'), a('before1', 'Vence amanhã', '1 dia antes'),
        a('expired0', 'Venceu hoje', 'No dia'), a('renewed', 'Renovação confirmada', 'Na hora do pagamento'),
        row('card_fallback', 'Cartão recusado', 'A cada recusa do cartão, até 4', true),
        a('card_notice', 'Aviso de cobrança no cartão', '3 dias antes de cobrar o cartão salvo')] },
      { title: '5. Retorno', hint: 'Para quem deixou vencer e não renovou.', items: [
        row('renew_1h', 'Faltou renovar', '1 hora depois de abrir o link ou gerar o Pix e não pagar', renewConfig().enabled, [], 'mensagens-compra'),
        a('after3', 'Sentimos sua falta', '3 dias depois'), a('after7', 'Volte com 50%', '7 dias depois, para quem nunca usou os 50%'),
        a('after7b', '3 meses + 1 grátis', '7 dias depois, para quem já usou os 50%'), a('after15', 'Mensal com desconto', '15 dias depois, para quem já usou os 50%'), a('after30', '1 mês + 15 dias', '30 dias depois')] },
    ],
  };
}
/** Exemplo de qualquer e-mail, com dados fictícios e os textos/cupons salvos. */
export function sampleEmail(key) {
  const name = 'Maria'; const username = 'maria123'; const until = endOfDayIn(3); const emCfg = emailConfig();
  const url = `${new URL(emailLinks().portal).origin}/renovar/?o=exemplo`;
  if (key === 'welcome' || key === 'trial_welcome') {
    const isT = key === 'trial_welcome'; const wc = isT ? trialWelcomeConfig() : welcomeConfig();
    const planPhrase = isT ? 'Teste grátis (4 horas)' : `1 mês — válido até ${fmtDate(new Date(Date.now() + 30 * DAY).toISOString())}`;
    return { subject: fillVars(wc.subject, { name, username, planPhrase }), from: emCfg.senderPurchase, html: renderWelcomeTemplate(wc.message, { name, username, password: 'senha456', planPhrase, validade: '', portalUrl: emailLinks().portal, device: '', isTrial: isT }) };
  }
  if (key.startsWith('trial_')) {
    const st = trialConfig().stages.find((s) => s.key === key); if (!st) return null;
    const c = stageCoupon(st);
    return { ...trialHtml(st, name, c, c && c.valid_days > 0 ? until : null), from: emCfg.senderRenewal };
  }
  if (key === 'review10') return { ...reviewHtml(name, 'exemplo'), from: emCfg.senderRenewal };
  if (key === 'renew_1h') return { ...renewHtml({ name, username, token: 'exemplo' }), from: emCfg.senderRenewal };
  if (key === 'cart_1h') return { ...(() => { const p = one('SELECT id, name FROM sale_plans WHERE active=1 AND is_test=0 AND days BETWEEN 28 AND 31 ORDER BY sort, id LIMIT 1'); const x = { name, email: 'exemplo@exemplo.com', plan_id: p?.id, plan_name: p?.name || 'Mensal' }; return cartHtml(x, null, cartPromo(x), until); })(), from: emCfg.senderRenewal };
  if (key === 'referral_invite') return { ...inviteHtml({ name, username }), from: emCfg.senderRenewal };
  const day = (n) => fmtDate(new Date(Date.now() + n * DAY).toISOString());
  if (key === 'card_fallback') return { ...cardRefusedMail({ name, username, validade: day(0), url, masked: '•••• 1234' }), from: emCfg.senderRenewal };
  const st = autoConfig().stages.find((s) => s.key === key); if (!st) return null;
  if (key === 'card_notice') return { ...cardNoticeMail(st, { name, username, date: day(3), url, card: { masked: '•••• 1234', plan: '1 mês', cents: 2500 } }), from: emCfg.senderRenewal };
  const offs = { upsell7: -23, after7b: 7, renewed: -30 };
  const ctx = { name, username, daysLeft: -(offs[key] ?? st.offset), validade: day(-(offs[key] ?? st.offset)), planName: 'Mensal', planPhrase: `1 mês — válido até ${day(30)}` };
  const promos = st.coupons.map(promoOption).filter(Boolean);
  return { ...stageMail(st, ctx, key === 'renewed' ? null : { url, method: 'pix', promos, until }), from: emCfg.senderRenewal };
}
export async function sendSample(key, to) {
  const m = sampleEmail(key);
  return m ? sendEmail(to, `${m.subject} (teste)`, m.html, m.from) : { ok: false, reason: 'E-mail não encontrado.' };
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
// Acesso criado neste teste (para o e-mail abrir o pagamento já com ele). Null = o acesso
// não existe mais no fornecedor: o link vai ao checkout comum.
function trialAccess(ft) {
  if (!ft?.username) return null;
  const l = one('SELECT id FROM lines_cache WHERE username=?', String(ft.username));
  if (!l) return null;
  let password = '';
  try { password = JSON.parse(open(one('SELECT result FROM checkout_orders WHERE ref=?', ft.order_ref || '')?.result) || '{}').password || ''; } catch { /* vai sem a marca da senha */ }
  return { lineId: l.id, username: ft.username, password, days: 15 };
}
function trialHtml(stage, name, c, expiresAt, trialId, ref, access) {
  const v = {
    name, cupom: c ? c.code : '',
    desconto: !c ? '' : c.type === 'percent' ? `${c.value}%` : `R$ ${(c.value / 100).toFixed(2).replace('.', ',')}`,
    validade: expiresAt ? fmtDay(expiresAt) : (c && c.expires_at ? fmtDay(`${c.expires_at}T12:00:00-03:00`) : ''),
  };
  const subject = fillTrial(stage.subject, v);
  const url = new URL(emailLinks().checkout);
  if (ref) url.searchParams.set('ref', ref); // quem indicou continua valendo na compra
  if (trialId) url.searchParams.set('em', `${stage.key}.${trialId}`); // para saber qual e-mail trouxe o pagamento
  if (c) {
    url.searchParams.set('cupom', c.code);
    const plan = c.scope === 'days:30' ? one('SELECT id FROM sale_plans WHERE active=1 AND is_test=0 AND days BETWEEN 28 AND 31 ORDER BY sort, id LIMIT 1')
      : String(c.scope).startsWith('plan:') ? { id: c.scope.slice(5) } : null;
    if (plan) url.searchParams.set('plan', plan.id);
  }
  // Já logado no acesso do teste: cupom, plano, indicação e marca do e-mail seguem junto.
  let ctaUrl = url.href;
  if (access) {
    const u = new URL(loginUrl(url.origin, 'ativar', access));
    url.searchParams.forEach((val, k) => u.searchParams.set(k, val));
    ctaUrl = u.href;
  }
  const html = renderTemplate({
    title: subject, message: fillTrial(stage.message, v), creds: null,
    ctaLabel: c && c.scope ? `Usar meu cupom de ${v.desconto}` : 'Assinar agora', ctaUrl,
    footerNote: c ? `Seu código de desconto: ${c.code}${v.validade ? ` · válido até ${v.validade}` : ''}` : '',
  });
  return { subject, html };
}

// ---------- Ajuste único 2: cupons de retorno e de plano maior (dez/2026) ----------
export function setupReturnOffers() {
  if (getSetting('campaign_2026_12b', null)) return;
  const add = (code, type, value, scope, bonus, once) => {
    if (!couponByCode(code)) run('INSERT INTO coupons(code, type, value, active, max_uses, used_count, expires_at, scope, valid_days, first_only, bonus_days, renew_only, once, created_at) VALUES(?,?,?,1,0,0,NULL,?,3,0,?,1,?,?)', code, type, value, scope, bonus, once, nowIso());
  };
  add('RETORNO50', 'percent', 50, 'days:30', 0, 1);
  add('VOLTA20', 'percent', 20, 'days:30', 0, 0);
  add('MAIS15', 'bonus', 0, 'days:30', 15, 0);
  add('GANHE1', 'bonus', 0, 'days:90', 30, 0);
  add('ANO10', 'months', 10, 'days:365', 0, 0);
  // O cupom de 50% do teste divide o limite "uma vez na vida" com o de retorno.
  run("UPDATE coupons SET once=1 WHERE code IN ('VOLTA50','MENSAL50') AND first_only=1 AND value=50");
  const s = getSetting('automsg', {}) || {}; const st = { ...(s.stages || {}) }; const old = {};
  for (const k of ['after7', 'after30']) if (st[k]) { old[k] = st[k]; st[k] = { enabled: st[k].enabled !== false, channels: ['email'] }; }
  setSetting('automsg', { ...s, stages: st });
  setSetting('campaign_2026_12b', { at: nowIso(), previous: old });
}

// Monta e envia um e-mail de teste (reconquista) usando o template com design.
async function sendTrialStage(stage, ft, cfg, emCfg) {
  const order = ft.order_ref ? one('SELECT payer_name FROM checkout_orders WHERE ref=?', ft.order_ref) : null;
  const name = (order && order.payer_name) || (ft.email || '').split('@')[0] || 'cliente';
  const c = stageCoupon(stage);
  // Prazo por cliente: começa a contar no envio deste e-mail.
  const expiresAt = c && c.valid_days > 0 ? grantCoupon(c, ft.email) : null;
  const { subject, html } = trialHtml(stage, name, c, expiresAt, ft.id, ft.ref_code, trialAccess(ft));
  return sendEmail(ft.email, subject, html, emCfg.senderRenewal, { promo: true });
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
      if (r.ok) { markSent(0, 'trial_after7d', `ft${ft.id}`, r.id); sent++; } else {
        run('DELETE FROM coupon_grants WHERE code=? AND email_key=?', coupon.toUpperCase(), emailKey(ft.email)); // não recebeu: pode tentar de novo
        failed = r.reason || 'falha no envio';
        if (r.status) break;
      }
      await new Promise((ok) => setTimeout(ok, 600)); // respeita o limite por segundo do Resend
    }
    return { ok: true, sent, left: catchupList().items.length, failed };
  } finally { catchupRunning = false; }
}

// ---------- CONVITE "INDIQUE E GANHE" (assinou: 24h depois; só testou: 3 dias depois) ----------
export const INVITE_DEFAULT_SUBJECT = 'Precisando de uma renda extra? Ganhe até {maximo} por indicação 💰';
export const INVITE_DEFAULT_MSG = `Oi {nome}! Indique a Wapp TV e receba de {minimo} a {maximo} por cada pessoa que assinar. Não tem limite de indicações.
Você já tem acesso: entre com o mesmo usuário e senha do aplicativo.
Seu usuário: {usuario}`;
const brl = (c) => (Number(c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(',00', '');
export function inviteConfig() {
  const s = (getSetting('automsg', {}) || {}).referral_invite || {};
  return { enabled: s.enabled !== false, subject: s.subject || INVITE_DEFAULT_SUBJECT, message: s.message || INVITE_DEFAULT_MSG };
}
function inviteBlocks(t) {
  const cell = (plan, v) => `<td width="50%" style="padding:5px"><div style="background:#0c2a1b;border:2px solid #22c55e;border-radius:12px;padding:14px 6px;text-align:center"><div style="font-size:13px;color:#cdd8ea">Plano de ${plan}</div><div style="font-size:26px;font-weight:800;color:#4ade80">${brl(v)}</div></div></td>`;
  const step = (n, txt) => `<tr><td width="34" valign="top" style="padding:6px 0"><div style="width:26px;height:26px;line-height:26px;border-radius:13px;background:#22c55e;color:#04140a;font-weight:800;text-align:center;font-size:14px">${n}</div></td><td style="padding:8px 0;font-size:15px;color:#e7edf7">${txt}</td></tr>`;
  return `<p style="margin:6px 0 4px;font-size:17px;font-weight:800;color:#ffffff">Quanto você ganha por indicação</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 -5px 10px"><tr>${cell('1 mês', t[0])}${cell('3 meses', t[1])}</tr><tr>${cell('6 meses', t[2])}${cell('1 ano', t[3])}</tr></table>
    <div style="background:#33270c;border:1px solid #facc15;border-radius:12px;padding:12px 14px;margin:0 0 16px;font-size:15px;line-height:1.5;color:#ffe9a8"><strong>Exemplo:</strong> 5 pessoas no plano mensal = <strong>${brl(t[0] * 5)}</strong>. No plano anual = <strong>${brl(t[3] * 5)}</strong>.</div>
    <p style="margin:0 0 4px;font-size:17px;font-weight:800;color:#ffffff">Como funciona</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 14px">${step(1, 'Entre no Portal do Colaborador e copie o seu link.')}${step(2, 'Envie para amigos, família e grupos.')}${step(3, 'Alguém assinou? A comissão entra no seu saldo e você recebe por Pix.')}</table>`;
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
    banner: `<a href="${PARTNER_URL}"><img src="${new URL(emailLinks().portal).origin}/assets/email/indique.jpg" width="548" alt="Indique e ganhe dinheiro com a Wapp TV" style="display:block;width:100%;height:auto;border:0;border-radius:12px;margin:0 0 20px;background:#16a34a;color:#ffffff;font-size:22px;font-weight:800;text-align:center"></a>`,
    extra: inviteBlocks(tiers),
    footerNote: `Comissão paga quando a pessoa indicada conclui a compra. Saque por Pix a partir de ${brl(s.referral_min_payout_cents)}.`,
  }) };
}

// ---------- FALTOU PAGAR: gerou o Pix ou digitou os dados e não pagou (1 hora depois) ----------
const CART_CODE = 'MENSAL1990';
const CART_SUBJECT = 'Faltou só o pagamento 📺';
const CART_SUBJECT_PROMO = 'Liberamos 1 mês por {preco} para você 📺';
const CART_MSG = 'Oi {nome}! Faltou só o pagamento. Seus dados já estão preenchidos.';
export function cartConfig() {
  const s = (getSetting('automsg', {}) || {}).cart || {};
  return { enabled: s.enabled !== false, subject: s.subject || '', message: s.message || CART_MSG, coupon: typeof s.coupon === 'string' ? s.coupon : CART_CODE };
}
// Ajuste único: cria o cupom "1 mês por R$ 19,90". Pessoal, vale 3 dias, uma vez na vida.
export function setupCartOffer() {
  // A 1ª versão criou como "desconto em reais", que somava com a indicação: vira preço final.
  if (one("SELECT 1 AS x FROM coupons WHERE code=? AND type='amount'", CART_CODE) && !getSetting('campaign_cart_1990', {})?.price) run("UPDATE coupons SET type='price', value=1990 WHERE code=?", CART_CODE);
  if (getSetting('campaign_cart_1990', null)) return;
  const p = one('SELECT price_cents FROM sale_plans WHERE active=1 AND is_test=0 AND days BETWEEN 28 AND 31 ORDER BY sort, id LIMIT 1');
  if (!p || p.price_cents <= 1990) return;
  if (!couponByCode(CART_CODE)) run('INSERT INTO coupons(code, type, value, active, max_uses, used_count, expires_at, scope, valid_days, first_only, bonus_days, renew_only, once, created_at) VALUES(?,?,?,1,0,0,NULL,?,3,0,0,0,1,?)', CART_CODE, 'price', 1990, 'days:30', nowIso());
  setSetting('campaign_cart_1990', { at: nowIso(), price: true });
}
/** Promoção deste e-mail para o plano que a pessoa escolheu, ou null. */
function cartPromo(x) {
  const plan = one('SELECT * FROM sale_plans WHERE id=? AND active=1', x.plan_id || 0);
  if (x.until && plan && couponByCode(x.coupon)?.active) { const k = couponByCode(x.coupon); return { c: k, plan, cents: applyCoupon(k, plan).cents, own: true }; } // promoção que você enviou e ainda vale
  const c = stageCoupon({ coupon: cartConfig().coupon });
  if (!c || c.renew_only || !plan || x.coupon) return null; // já tinha um cupom: continua com o dela
  if (x.ref_code) return null; // veio por indicação: já tem o desconto dela, não soma
  if (!inScope(c.scope, plan) || (c.once && usedOnce({ email: x.email, phone: x.phone }))) return null;
  const { cents } = applyCoupon(c, plan);
  return cents < plan.price_cents ? { c, plan, cents } : null;
}
const priceBox = (plan, cents, until) => `<div style="background:#0c2a1b;border:2px solid #22c55e;border-radius:14px;padding:18px 12px;text-align:center;margin:4px 0 18px">
    <div style="font-size:15px;color:#cdd8ea">Plano ${esc(plan.name)}</div>
    <div style="margin:4px 0"><span style="font-size:18px;color:#8294ad;text-decoration:line-through">${brl(plan.price_cents)}</span> <span style="font-size:34px;font-weight:800;color:#4ade80">${brl(cents)}</span></div>
    ${until ? `<div style="font-size:14px;color:#cdd8ea">Só até ${fmtDay(until)}</div>` : ''}</div>`;
export const periodName = (d) => { const m = Math.round(d / 30.4); return m === 1 ? '1 mês' : m === 12 ? '1 ano' : `${m} meses`; };
/** Promoção enviada pelo dono (uma pessoa ou um grupo). */
export async function sendPromoEmail({ name, email, phrase, plan, cents, until, url, lineId, token }) {
  const first = String(name || '').trim().split(/\s+/)[0] || ''; const offer = `${periodName(plan.days)} por ${brl(cents)}`;
  const subject = first ? `${first}, ${offer} 📺` : `${offer[0].toUpperCase()}${offer.slice(1)} na Wapp TV 📺`;
  const html = renderTemplate({ title: subject, message: phrase || 'Temos um preço especial para você na Wapp TV.', creds: null, extra: priceBox(plan, cents, until), ctaLabel: `Quero por ${brl(cents)}`, ctaUrl: url,
    footerNote: 'Preço deste pagamento. As próximas renovações têm o valor normal do plano.' });
  const r = await sendEmail(email, subject, html, emailConfig().senderRenewal, { promo: true });
  if (r.ok) markSent(lineId || 0, 'promo', `promo:${token}`, r.id);
  return r;
}
function cartHtml(x, cart, promo, until) {
  const cfg = cartConfig(); const first = String(x.name || '').trim().split(/\s+/)[0] || ''; const preco = promo ? brl(promo.cents) : '';
  const fill = (t) => String(t).replace(/ ?\{nome\}/gi, first ? ` ${first}` : '').replace(/\{plano\}/gi, x.plan_name || '').replace(/\{preco\}/gi, preco || brl(x.price_cents || 0)).trim();
  const url = new URL(emailLinks().checkout);
  if (cart) { url.searchParams.set('volta', cart.token); url.searchParams.set('plan', x.plan_id); url.searchParams.set('em', `cart_1h.${cart.id}`); }
  if (promo || x.coupon) url.searchParams.set('cupom', promo ? promo.c.code : x.coupon);
  if (x.ref_code) url.searchParams.set('ref', x.ref_code);
  const subject = fill(cfg.subject || (promo ? CART_SUBJECT_PROMO : CART_SUBJECT));
  const box = promo ? priceBox(promo.plan, promo.cents, until) : '';
  // Veio por indicação: e-mail comum, só com o desconto que ela já tem (as promoções não se somam).
  const pct = !promo && x.ref_code && !alreadyCustomer({ email: x.email, phone: x.phone }) ? Number(appSettings().referral_discount_percent) || 0 : 0;
  const msg = fill(cfg.message) + (pct ? `\nSeu desconto de ${pct}% por indicação continua valendo.` : '');
  return { subject, html: renderTemplate({ title: subject, message: msg, creds: null, extra: box, ctaLabel: promo ? `Quero por ${preco}` : 'Terminar agora', ctaUrl: url.href,
    footerNote: promo ? 'Preço deste pagamento. As próximas renovações têm o valor normal do plano.' : '' }) };
}
// Fez o teste por indicação e não digitou o código: o desconto continua sendo o da indicação.
const trialRefOf = (x) => all("SELECT ref_code, email_key, phone_key FROM free_trials WHERE ref_code IS NOT NULL AND ref_code!='' ORDER BY id DESC").find((t) => t.email_key === x.key || (phoneKey(x.phone) && t.phone_key === phoneKey(x.phone)))?.ref_code || '';
const RENEW_SUBJECT = 'Faltou só o pagamento 📺';
const RENEW_MSG = 'Oi {nome}! Você abriu a renovação, mas o pagamento não foi concluído. É só tocar no botão para terminar.';
export function renewConfig() {
  const s = (getSetting('automsg', {}) || {}).renew1h || {};
  return { enabled: s.enabled !== false, subject: s.subject || RENEW_SUBJECT, message: s.message || RENEW_MSG };
}
function renewHtml({ name, username, promo, until, token }) {
  const cfg = renewConfig(); const first = String(name || '').trim().split(/\s+/)[0] || '';
  const fill = (t) => String(t).replace(/ ?\{nome\}/gi, first ? ` ${first}` : '').replace(/\{usuario\}/gi, username || '').trim(); const subject = fill(cfg.subject);
  const box = promo && promo.oldCents > promo.cents ? priceBox({ name: promo.planName, price_cents: promo.oldCents }, promo.cents, until) : '';
  return { subject, html: renderTemplate({ title: subject, message: fill(cfg.message), creds: null, extra: box, ctaLabel: box ? `Quero por ${brl(promo.cents)}` : 'Renovar agora', ctaUrl: `${new URL(emailLinks().portal).origin}/renovar/?o=${token}`,
    footerNote: username ? `Acesso: ${username}` : '' }) };
}
let cartRunning = false;
export async function runCartEmails() {
  const emCfg = emailConfig();
  if (cartRunning || !emCfg.enabled) return;
  cartRunning = true; let sent = 0;
  try {
    if (cartConfig().enabled) for (const x of abandoned()) {
      // Acabou de receber um e-mail do teste: espera a próxima passada para não chegarem juntos.
      if (all('SELECT id FROM free_trials WHERE email_key=?', x.key).some((t) => sentWithin(`ft${t.id}`, 2))) continue;
      x.ref_code ||= trialRefOf(x); const promo = cartPromo(x); const cart = newCart({ ...x, coupon: promo?.c.code || x.coupon });
      const { subject, html } = cartHtml(x, cart, promo, promo?.own ? x.until : promo?.c.valid_days > 0 ? grantCoupon(promo.c, x.email) : null);
      const r = await sendEmail(x.email, subject, html, emCfg.senderRenewal, { promo: true });
      if (r.ok) { markSent(0, 'cart_1h', `cart${cart.id}`, r.id); sent++; } else dropCart(cart.id);
    }
    if (renewConfig().enabled) for (const x of abandonedRenewals()) {
      const l = cachedLine(x.line); const c = one('SELECT name, email, phone FROM checkout_profiles WHERE username=?', String(l.username || '')) || {}; const p = contact(l.id);
      const email = p.email || c.email; const key = emailKey(email);
      if (!key || autoRenewOk(l.id) || (l.isTrial && all('SELECT id FROM free_trials WHERE email_key=?', key).some((t) => sentWithin(`ft${t.id}`, 2)))) continue;
      const live = x.offer && x.offer.codes !== '[]' && Date.parse(x.offer.expires_at || 0) > Date.now();
      // Promoção enviada por você: mesmo link. Nos outros casos, um link novo com as mesmas condições.
      const made = x.offer?.stage === 'promo' && live ? null : createOffer(l.id, 'renew_1h', live ? JSON.parse(x.offer.codes) : []);
      if (made && live) run('UPDATE offers SET expires_at=? WHERE token=?', x.offer.expires_at, made.token);
      const promo = live ? JSON.parse(x.offer.codes).map(promoOption).filter(Boolean) : [];
      const { subject, html } = renewHtml({ name: p.name || c.name, username: l.username, promo: promo.length === 1 ? promo[0] : null, until: live ? x.offer.expires_at : null, token: (made || x.offer).token });
      const r = await sendEmail(email, subject, html, emCfg.senderRenewal, { promo: true });
      if (r.ok) { markSent(l.id, 'renew_1h', (made || x.offer).token + new Date().toISOString().slice(0, 10), r.id); sent++; } else if (made) dropOffer(made.token);
    }
  } catch (e) { log('runCartEmails erro:', e.message); }
  finally { cartRunning = false; if (sent) log('E-mails de pagamento não concluído enviados:', sent); }
}

let inviteRunning = false;
/** Uma vez por pessoa (e-mail). Vale para teste, compra no site e conta criada no painel. */
export async function runInviteEmails() {
  const emCfg = emailConfig();
  if (inviteRunning || !emCfg.enabled || !inviteConfig().enabled || appSettings().referral_program_enabled === false) return;
  inviteRunning = true; let sent = 0;
  try {
    const ago = (h) => new Date(Date.now() - h * 3600_000).toISOString();
    const from = ago(72); const to = ago(24);
    // Nunca chega junto de outro e-mail automático: espera 20 h do último (a janela é de 2 dias).
    const recent = (key, line) => {
      const ids = [...all('SELECT id FROM free_trials WHERE email_key=?', key).map((t) => `ft${t.id}`)];
      return Boolean((line && one('SELECT 1 AS x FROM email_log WHERE line_id=? AND sent_at>?', line, ago(20))) || ids.some((r) => one('SELECT 1 AS x FROM email_log WHERE line_id=0 AND ref=? AND sent_at>?', r, ago(20))));
    };
    const list = [
      ...all(`SELECT f.email, f.username, o.payer_name AS name FROM free_trials f LEFT JOIN checkout_orders o ON o.ref=f.order_ref
        WHERE f.email != '' AND f.username != '' AND f.created_at BETWEEN ? AND ?`, ago(120), ago(72)), // o convite para assinar sai no dia seguinte ao teste
      ...cachedLines().filter((l) => !l.trash && !l.isTrial && l.createdAt && Date.parse(l.createdAt) >= Date.parse(from) && Date.parse(l.createdAt) <= Date.parse(to))
        .map((l) => { const p = contactOf(l); return { email: p.email, name: p.name, username: l.username, line: l.id }; }),
    ];
    for (const x of list) {
      const key = emailKey(x.email);
      if (!key || alreadySent(0, 'referral_invite', key) || recent(key, x.line)) continue;
      const { subject, html } = inviteHtml({ name: x.name || String(x.email).split('@')[0], username: x.username });
      const r = await sendEmail(x.email, subject, html, emCfg.senderRenewal, { promo: true });
      if (r.ok) { markSent(0, 'referral_invite', key, r.id); sent++; }
    }
  } catch (e) { log('runInviteEmails erro:', e.message); }
  finally { inviteRunning = false; if (sent) log('Convites de indicação enviados:', sent); }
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
const sentWithin = (ref, hours, stage = '') => Boolean(one(`SELECT 1 AS x FROM email_log WHERE line_id=0 AND ref=? AND sent_at>? ${stage ? 'AND stage=?' : ''}`, ref, new Date(Date.now() - hours * 3600_000).toISOString(), ...(stage ? [stage] : [])));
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
        if (!st.enabled || st.hoursFromExpiry === null) continue;
        const threshold = expiry + st.hoursFromExpiry * 3600_000;
        if (now < threshold) continue; // ainda não chegou a hora
        if (now - threshold > 6 * 3600_000) continue; // alvo passou há muito (não reenvia retroativo)
        if (st.key === 'trial_before1h' && now >= expiry) continue; // tarde demais p/ "1h antes"
        if (converted) continue; // já virou cliente: não manda e-mail de reconquista
        const ref = `ft${ft.id}`;
        if (alreadySent(0, st.key, ref)) continue;
        // Acabou de receber o e-mail de quem tentou repetir (mesma oferta): não manda outro no mesmo dia.
        if (st.key === 'trial_after24h' && sentWithin(ref, 20, 'trial_repeat')) continue;
        const r = await sendTrialStage(st, ft, cfg, emCfg);
        if (r.ok) { markSent(0, st.key, ref, r.id); sent++; }
      }
    }
    // Tentou fazer outro teste: chama enquanto o interesse está quente, uma vez por pessoa.
    const rep = cfg.stages.find((x) => x.key === 'trial_repeat');
    if (rep.enabled) for (const ft of repeatsToEmail()) {
      const ref = `ft${ft.id}`; const to7d = Date.parse(ft.created_at) + (TRIAL_DURATION_H + 168) * 3600_000 - now;
      if (alreadySent(0, 'trial_repeat', ref) || sentWithin(ref, 3) || sentWithin(ref, 20, 'trial_after24h') || (to7d > 0 && to7d < 20 * 3600_000)) continue;
      const r = await sendTrialStage(rep, ft, cfg, emCfg);
      if (r.ok) { markSent(0, 'trial_repeat', ref, r.id); sent++; }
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
    portalUrl: links.portal, device: '', isTrial: trial,
  });
  return sendEmail(to, `${wc.subject} (teste)`, html, emailConfig().senderPurchase);
}

// ---------- Mensagem pronta do WhatsApp (tela "Tentativas repetidas") ----------
const REPEAT_WA_DEFAULT = 'Oi {nome}, tudo bem? Aqui é da Wapp TV. 😊\nVi que você quis fazer outro teste. Deu tudo certo no primeiro ou teve alguma dificuldade?\nSe quiser continuar assistindo, separei {desconto} de desconto no primeiro pagamento com o cupom {cupom}:\n{link}';
export const repeatWaConfig = () => ({ message: (getSetting('automsg', {}) || {}).repeat_wa || REPEAT_WA_DEFAULT, standard: REPEAT_WA_DEFAULT });
export function repeatWaText(name, sure) {
  const first = String(name || '').trim().split(/\s+/)[0] || '';
  if (!sure) return `Oi${first ? ` ${first}` : ''}, tudo bem? Aqui é da Wapp TV. 😊\nVi que você tentou fazer o teste grátis e não conseguiu. Quer ajuda?`;
  const c = stageCoupon({ coupon: trialConfig().stages.find((x) => x.key === 'trial_repeat').coupon });
  const url = new URL(emailLinks().checkout); if (c) url.searchParams.set('cupom', c.code);
  const v = { nome: first, cupom: c?.code || '', desconto: !c ? '' : c.type === 'percent' ? `${c.value}%` : `R$ ${(c.value / 100).toFixed(2).replace('.', ',')}` };
  let t = repeatWaConfig().message;
  if (!c) t = t.split('\n').map((l) => (/\{(cupom|desconto)\}/i.test(l) ? 'Se quiser continuar assistindo, é só escolher um plano:' : l)).join('\n');
  return t.replace(/\{(nome|cupom|desconto|link)\}/gi, (_, k) => (k.toLowerCase() === 'link' ? url.href : v[k.toLowerCase()])).replace(/ +([,!.])/g, '$1');
}
