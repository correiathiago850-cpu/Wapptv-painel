// Servidor HTTP: entrega as telas (public/) e as rotas /api/admin e /api/portal.
// Sem dependências externas: precisa só do Node.js 22.13 ou mais novo.
import { markApp } from './app-sales.js';
import { coverVersion, homeWithCover, imageOf } from './site-cover.js';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, normalize, sep } from 'node:path';
import { config, ROOT } from './env.js';
import { one, appPublicConfig, appSettings, restoreServerLinkIfMissing } from './db.js';
import { ensureAdmin, readSession, destroySession, sessionCookie } from './auth.js';
import { open } from './crypto-box.js';
import { adminRoutes } from './routes-admin.js';
import { runWhatsapp, verifyWebhook, receive } from './whatsapp.js';
import { promoTarget } from './promos.js';
import { payOpen } from './pay-link.js';
import { kidsAges, refreshKidsAges } from './kids-ages.js';
import { portalRoutes, openPortal } from './routes-portal.js';
import { tvOpen } from './tv.js';
import { affiliateRoutes } from './routes-affiliate.js';
import { HttpError, log } from './util.js';
import { serveDemo } from './demo.js';
import { serveApk } from './apk.js';
import { apiConfigured } from './supplier.js';
import { syncLines, startAutoSync } from './lines.js';
import { resolveClientIp } from './client-ip.js';
import { financeStats, financePdf, dayStartIso, dayEndIso } from './finance.js';

const PUBLIC = resolve(ROOT, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.xml': 'application/xml; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
};
const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};
// CSP mais aberta SÓ na página de checkout: libera o SDK/componentes do Mercado Pago
// (cartão transparente). Os outros lugares do site seguem com a CSP restrita acima.
const CHECKOUT_CSP = [
  "default-src 'self'",
  "img-src 'self' data: https://http2.mlstatic.com https://*.mercadopago.com https://*.mlstatic.com",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' https://sdk.mercadopago.com https://http2.mlstatic.com",
  "connect-src 'self' https://api.mercadopago.com https://*.mercadopago.com https://*.mlstatic.com",
  "frame-src https://*.mercadopago.com https://*.mercadolibre.com",
  "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'",
].join('; ');
// A landing page (raiz) tem script/estilo embutidos e usa Google Fonts, então
// precisa de uma CSP um pouco mais aberta — só nela. O resto do site segue restrito.
const LANDING_CSP = [
  "default-src 'self'",
  "img-src 'self' data:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "script-src 'self' 'unsafe-inline'",
  "connect-src 'self'",
  "frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'",
].join('; ');

function compile(table) {
  return Object.entries(table).map(([key, fn]) => {
    const [method, pattern] = key.split(' ');
    const names = [];
    const re = new RegExp(`^${pattern.replace(/:(\w+)/g, (_, n) => { names.push(n); return '([^/]+)'; })}$`);
    return { method, re, names, fn };
  });
}
const ROUTES = { admin: compile(adminRoutes), portal: compile(portalRoutes), affiliate: compile(affiliateRoutes) };

// IP real do visitante (à prova de cabeçalho falso). Detalhes em client-ip.js.
function clientIp(req) {
  return resolveClientIp(req).ip;
}
// Detecta HTTPS. Atrás de um proxy (Render, Nginx, Caddy) a conexão até o Node é
// HTTP, mas o cabeçalho x-forwarded-proto indica o protocolo original. Confiar
// nele só decide o flag "Secure" do cookie (forjá-lo não traz risco), então
// usamos sempre que presente — assim o cookie funciona no Render sem depender
// de variável de ambiente.
const isSecure = (req) => {
  const xfp = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  if (xfp) return xfp === 'https';
  return Boolean(req.socket.encrypted);
};

async function readJson(req) {
  if (req.method === 'GET' || req.method === 'HEAD') return {};
  const chunks = [];
  let size = 0;
  // Foto da capa do site: maior, e só para o dono logado.
  const limit = String(req.url).startsWith('/api/admin/site-images') && readSession(req, 'admin') ? 2_200_000 : 256 * 1024;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, 'Requisição grande demais.');
    chunks.push(c);
  }
  if (!size) return {};
  if (String(req.url).startsWith('/api/portal/email-unsubscribe')) return {}; // vem como formulário
  if (!String(req.headers['content-type'] || '').includes('application/json')) throw new HttpError(415, 'Envie JSON.');
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'JSON inválido.'); }
}

// Compressão gzip: textos (JSON, JS, CSS, HTML) chegam 3–5x menores no navegador.
const acceptsGzip = (req) => /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''));
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.webmanifest', '.xml', '.txt', '.map']);
const gzCache = new Map(); // arquivo -> { etag, buf } (comprime cada versão uma vez só)

function send(res, status, data, cookies = []) {
  const json = JSON.stringify(data ?? {});
  const gz = json.length > 1024 && acceptsGzip(res.req);
  res.writeHead(status, {
    ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    Vary: 'Accept-Encoding', ...(gz ? { 'Content-Encoding': 'gzip' } : {}),
    ...(cookies.length ? { 'Set-Cookie': cookies } : {}),
  });
  res.end(gz ? gzipSync(json, { level: 6 }) : json);
}

async function handleApi(req, res, area, path, query) {
  const cookies = [];
  try {
    // Proteção CSRF: toda escrita precisa do cabeçalho enviado pelo fetch das telas
    // (formulários de outros sites não conseguem enviá-lo). Cookies são SameSite=Strict.
    // Exceção: o webhook do Mercado Pago é chamado pelos servidores do MP (sem esse
    // cabeçalho). Ele é seguro porque não confia no corpo — busca o pagamento na API.
    // Idem o "cancelar inscrição" do Gmail/Outlook: o link leva um código cifrado do e-mail.
    const isWebhook = area === 'portal' && (path === '/mp/webhook' || path === '/asaas/webhook' || path === '/email-unsubscribe');
    if (!isWebhook && req.method !== 'GET' && req.headers['x-requested-with'] !== 'fetch') throw new HttpError(403, 'Requisição recusada.');
    const route = ROUTES[area].find((r) => r.method === req.method && r.re.test(path));
    if (!route) throw new HttpError(404, 'Rota não encontrada.');
    const m = route.re.exec(path);
    const params = Object.fromEntries(route.names.map((n, i) => [n, decodeURIComponent(m[i + 1])]));
    const ctx = {
      req, area, params, query, ip: clientIp(req), secure: isSecure(req), body: await readJson(req),
      setCookie: (c) => cookies.push(c),
    };
    if (area === 'admin') {
      const open = path === '/auth/login' || path === '/auth/setup' || path === '/auth/setup-status';
      ctx.session = readSession(req, 'admin');
      if (!open) {
        if (!ctx.session) throw new HttpError(401, 'Sessão inválida ou expirada.');
        ctx.admin = one('SELECT id, username FROM admins WHERE id = ?', Number(ctx.session.subject));
        if (!ctx.admin) throw new HttpError(401, 'Sessão inválida ou expirada.');
        ctx.adminName = ctx.admin.username;
      }
    } else if (area === 'affiliate') {
      const open = path === '/auth/login' || path === '/auth/register';
      ctx.session = readSession(req, 'affiliate');
      if (!open) {
        if (!ctx.session) throw new HttpError(401, 'Sessão inválida ou expirada.');
        ctx.affiliate = one('SELECT * FROM affiliates WHERE id = ?', Number(ctx.session.subject));
        if (!ctx.affiliate) throw new HttpError(401, 'Sessão inválida ou expirada.');
      }
    } else {
      ctx.session = readSession(req, 'customer');
    }
    const data = await route.fn(ctx);
    send(res, 200, data, cookies);
  } catch (e) {
    if (e instanceof HttpError) return send(res, e.status, { error: e.message }, cookies);
    log('Erro interno:', e?.stack || e);
    send(res, 500, { error: 'Erro interno. Tente de novo.' }, cookies);
  }
}

async function serveStatic(req, res, path) {
  if (path === '/admin' ) { res.writeHead(301, { Location: '/admin/' }); return res.end(); }
  let rel = path.endsWith('/') ? `${path}index.html` : path;
  const file = normalize(resolve(PUBLIC, `.${decodeURIComponent(rel)}`));
  if (!file.startsWith(PUBLIC + sep)) { res.writeHead(403); return res.end(); }
  try {
    const st = await stat(file);
    if (!st.isFile()) throw new Error('não é arquivo');
    const ext = extname(file);
    // Código do app (html, js, css, manifest, sw) é revalidado a cada carregamento
    // (no-cache + ETag): assim toda publicação nova aparece na hora, sem esperar
    // cache do navegador. Imagens/fontes continuam guardadas por 1 dia.
    const isCode = ['.html', '.webmanifest', '.js', '.css', '.json', '.map'].includes(ext) || file.endsWith('sw.js');
    const cover = path === '/' || path === '/index.html' ? coverVersion() : '';
    const etag = `"${cover ? `${Date.parse(cover).toString(36)}-` : ''}${st.size.toString(16)}-${Math.round(st.mtimeMs).toString(16)}"`;
    const lastModified = st.mtime.toUTCString();
    // A CSP do checkout PRECISA ir também no 304, senão a revalidação sobrescreve
    // a CSP guardada pela versão restrita e o SDK do Mercado Pago é bloqueado.
    const csp = path.startsWith('/checkout') || path.startsWith('/renovar') ? { 'Content-Security-Policy': CHECKOUT_CSP }
      : (path === '/' || path === '/index.html') ? { 'Content-Security-Policy': LANDING_CSP } : {};
    // Revalidação barata: se o navegador já tem esta versão, responde 304.
    const inm = req.headers['if-none-match'];
    const ims = req.headers['if-modified-since'];
    if ((inm && inm === etag) || (!inm && !cover && ims && Date.parse(ims) >= Math.floor(st.mtimeMs / 1000) * 1000)) {
      res.writeHead(304, { ...SECURITY_HEADERS, ...csp, ETag: etag, 'Cache-Control': isCode ? 'no-cache' : 'public, max-age=86400' });
      return res.end();
    }
    let body = req.method === 'HEAD' ? undefined : await readFile(file);
    if (cover && body) { try { body = Buffer.from(homeWithCover(body.toString('utf8'))); } catch (e) { log('Capa do site com problema, usando a original:', e.message); } }
    const gz = COMPRESSIBLE.has(ext) && acceptsGzip(req) && st.size > 1024;
    if (gz && body) {
      const c = gzCache.get(file);
      if (c && c.etag === etag) body = c.buf;
      else { const buf = gzipSync(body, { level: 9 }); gzCache.set(file, { etag, buf }); body = buf; }
    }
    res.writeHead(200, {
      ...SECURITY_HEADERS, ...csp, 'Content-Type': TYPES[ext] || 'application/octet-stream',
      ETag: etag, 'Last-Modified': lastModified, Vary: 'Accept-Encoding',
      ...(gz ? { 'Content-Encoding': 'gzip' } : {}),
      'Cache-Control': isCode ? 'no-cache' : 'public, max-age=86400',
    });
    res.end(body);
  } catch {
    res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Página não encontrada.');
  }
}

// 1x1 PNG transparente, usado quando a imagem não carrega.
const BLANK_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
async function serveContentImage(req, res, url) {
  const blank = () => { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(BLANK_PNG); };
  try {
    if (!readSession(req, 'customer')) return blank(); // só cliente logado
    const token = url.searchParams.get('t');
    if (!token) return blank();
    let target;
    try { target = open(token); } catch { return blank(); }
    // SSRF: só imagens do MESMO servidor configurado (origin igual), http(s).
    const s = appSettings();
    let ok = false;
    try { const t = new URL(target); ok = Boolean(s.server_url) && t.origin === new URL(s.server_url).origin && /^https?:$/.test(t.protocol); } catch {}
    if (!ok) return blank();
    const r = await fetch(target, { signal: AbortSignal.timeout(10_000), headers: { Accept: 'image/*' } });
    const ct = r.headers.get('content-type') || '';
    if (!r.ok || !ct.startsWith('image/')) return blank();
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 4 * 1024 * 1024) return blank();
    res.writeHead(200, { 'Content-Type': ct, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
    res.end(req.method === 'HEAD' ? undefined : buf);
  } catch { blank(); }
}

// Relatório financeiro em PDF (download). Exige sessão de admin.
function financeDates(q) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const firstOfMonth = `${today.slice(0, 8)}01`;
  const ok = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  return { fromDate: ok(q.from) ? q.from : firstOfMonth, toDate: ok(q.to) ? q.to : today };
}
async function serveFinancePdf(req, res, url) {
  try {
    const session = readSession(req, 'admin');
    const admin = session && one('SELECT id FROM admins WHERE id = ?', Number(session.subject));
    if (!admin) { res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Não autorizado.'); }
    const q = Object.fromEntries(url.searchParams);
    const { fromDate, toDate } = financeDates(q);
    const stats = financeStats(dayStartIso(fromDate), dayEndIso(toDate));
    const pdf = financePdf(stats, { company: appSettings().company_name || 'Wapp TV', fromDate, toDate });
    res.writeHead(200, {
      ...SECURITY_HEADERS, 'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="relatorio-financeiro-${fromDate}_a_${toDate}.pdf"`,
      'Cache-Control': 'no-store',
    });
    res.end(pdf);
  } catch (e) { log('Erro no PDF financeiro:', e?.stack || e); res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('Erro ao gerar o relatório.'); }
}

async function serveWaWebhook(req, res, url) {
  const end = (code, text = '') => { res.writeHead(code, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(text); };
  try {
    if (req.method === 'GET') { const c = verifyWebhook(Object.fromEntries(url.searchParams)); return c === null ? end(403) : end(200, c); }
    if (req.method !== 'POST') return end(405);
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 3_200_000) return end(413); chunks.push(c); }
    return end(receive(Buffer.concat(chunks), req.headers['x-hub-signature-256']) ? 200 : 403);
  } catch (e) { log('Aviso do WhatsApp:', e.message); return end(500); }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  // Proxy de imagem do catálogo (pôsteres). O cliente NUNCA vê o endereço do
  // servidor: a imagem é buscada aqui no backend e devolvida pelo próprio portal.
  if (url.pathname === '/api/portal/content/img' && req.method === 'GET') return serveContentImage(req, res, url);
  if (url.pathname === '/api/admin/finance/report.pdf' && req.method === 'GET') return serveFinancePdf(req, res, url);
  const m = url.pathname.match(/^\/api\/(admin|portal|affiliate)(\/.*)?$/);
  // Avisos da Meta (WhatsApp): sem cabeçalho do painel, conferidos pela assinatura do corpo original.
  if (url.pathname === '/api/portal/whatsapp/webhook') return serveWaWebhook(req, res, url);
  if (m) return handleApi(req, res, m[1], m[2] || '/', Object.fromEntries(url.searchParams));
  if (url.pathname.startsWith('/site-img/') && (req.method === 'GET' || req.method === 'HEAD')) {
    const im = imageOf(url.pathname.slice(10));
    if (!im) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'Content-Type': im.mime, 'Cache-Control': 'public, max-age=31536000, immutable' });
    return res.end(req.method === 'HEAD' ? undefined : Buffer.from(im.data));
  }
  if (url.pathname === '/baixar') { res.writeHead(301, { Location: '/baixar/' }); return res.end(); }
  if (url.pathname === '/baixar/wapptv.apk' && (req.method === 'GET' || req.method === 'HEAD')) return serveApk(req, res).catch((e) => { log('Download do aplicativo:', e?.message || e); if (!res.headersSent) res.writeHead(500); res.end(); });
  if (/^\/tv(\.apk|\/)?$/i.test(url.pathname) && (req.method === 'GET' || req.method === 'HEAD')) return serveApk(req, res, true).catch((e) => { log('Download do aplicativo de TV:', e?.message || e); if (!res.headersSent) res.writeHead(500); res.end(); });
  if (url.pathname === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
  // Conta ADM de teste do app (catálogo fictício no formato do Xtream).
  if (url.pathname.startsWith('/demo/')) {
    const origin = config.publicUrl.replace(/\/+$/, '') || `${isSecure(req) ? 'https' : 'http'}://${req.headers.host}`;
    return serveDemo(req, res, url, { origin, ip: clientIp(req) }).catch((e) => {
      log('Erro na conta de teste:', e?.message || e);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  }
  // O portal mudou de /app/ para /area-cliente/ — redireciona quem acessar o antigo.
  if (url.pathname === '/app' || url.pathname.startsWith('/app/')) {
    res.writeHead(301, { Location: `/area-cliente${url.pathname.slice(4)}${url.search}` });
    return res.end();
  }
  // Configuração pública lida pelo APP do cliente. Sem login, sem segredo.
  // O app busca este endereço ao abrir; edite os valores em Configurações.
  if (url.pathname === '/app-config.json') {
    const body = JSON.stringify(markApp(appPublicConfig(), req.headers.host));
    res.writeHead(200, {
      'X-Content-Type-Options': 'nosniff',
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=60',
    });
    return res.end(req.method === 'HEAD' ? undefined : body);
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); return res.end(); }
  // Link curto da promoção do WhatsApp. O robô que monta a prévia da mensagem não conta como abertura.
  if (url.pathname.startsWith('/p/')) {
    const bot = /whatsapp|facebookexternalhit|bot|preview/i.test(req.headers['user-agent'] || '');
    res.writeHead(302, { ...SECURITY_HEADERS, Location: promoTarget(url.pathname.slice(3), !bot && req.method === 'GET'), 'Cache-Control': 'no-store' });
    return res.end();
  }
  // Idade dos filmes (perfil infantil do app de TV): só números de filmes, igual para todo mundo.
  if (url.pathname === '/kids-ages.json') {
    const k = kidsAges(); const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || ''); const body = gz ? k.gz : k.body;
    res.writeHead(200, { 'X-Content-Type-Options': 'nosniff', 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=3600', Vary: 'Accept-Encoding', 'Content-Length': body.length, ...(gz ? { 'Content-Encoding': 'gzip' } : {}) });
    return res.end(req.method === 'HEAD' ? undefined : body);
  }
  // Link de pagamento de um acesso (criado na ficha dele).
  if (/^\/pagar\/[A-Za-z0-9]+\/?$/.test(url.pathname)) {
    const bot = /whatsapp|facebookexternalhit|bot|preview/i.test(req.headers['user-agent'] || '');
    res.writeHead(302, { ...SECURITY_HEADERS, Location: payOpen(url.pathname.slice(7).replace('/', ''), !bot && req.method === 'GET'), 'Cache-Control': 'no-store' });
    return res.end();
  }
  // QR code mostrado na TV: o celular entra na conta certa e segue para o pagamento.
  if (/^\/t\/[A-Za-z0-9]{8}\/?$/.test(url.pathname) && req.method === 'GET') {
    const cookies = []; const ctx = { req, ip: clientIp(req), secure: isSecure(req), setCookie: (c) => cookies.push(c) };
    let to = '/checkout/';
    try { to = await tvOpen(ctx, url.pathname.slice(3, 11).toUpperCase(), openPortal, () => { destroySession(req, 'customer'); ctx.setCookie(sessionCookie('customer', null, ctx.secure)); }); } catch (e) { log('QR da TV:', e?.message || e); }
    res.writeHead(302, { ...SECURITY_HEADERS, Location: to, 'Cache-Control': 'no-store', ...(cookies.length ? { 'Set-Cookie': cookies } : {}) });
    return res.end();
  }
  return serveStatic(req, res, url.pathname);
});

ensureAdmin();
restoreServerLinkIfMissing(); // se o banco perdeu o link do servidor, restaura do backup em disco
// WhatsApp automático: confere a fila a cada minuto (desligado, não faz nada).
setInterval(() => runWhatsapp().catch(() => {}), 60_000);
// Idade dos filmes para o perfil infantil: atualiza uma vez por semana.
setTimeout(refreshKidsAges, 5 * 60_000); setInterval(refreshKidsAges, 24 * 3600_000);
// Cópia diária do banco (guarda as 7 últimas).
import('./backup.js').then(({ dailyBackup }) => { setTimeout(dailyBackup, 60_000); setInterval(dailyBackup, 6 * 60 * 60 * 1000); }).catch((e) => log('Cópia diária:', e.message));
// E-mails automáticos (régua): varre os clientes a cada 6h e envia os avisos por tempo.
// Fica ocioso enquanto o envio estiver desligado ou sem chave do Resend.
import('./email.js').then(({ runAutoEmails, runTrialEmails, runInviteEmails, runCartEmails, runUpsellEmails, runCardNotices, setupCampaigns, setupReturnOffers, setupCartOffer }) => {
  try { setupCampaigns(); setupReturnOffers(); setupCartOffer(); } catch (e) { log('Ajuste dos cupons falhou:', e.message); }
  setTimeout(() => runInviteEmails().catch(() => {}), 240_000);
  setTimeout(() => runCartEmails().catch(() => {}), 200_000);
  setInterval(() => runCartEmails().catch(() => {}), 10 * 60 * 1000);
  setTimeout(() => runUpsellEmails().catch(() => {}), 270_000);
  setInterval(() => runUpsellEmails().catch(() => {}), 60 * 60 * 1000);
  setTimeout(() => runCardNotices().catch(() => {}), 300_000);
  setInterval(() => runCardNotices().catch(() => {}), 4 * 60 * 60 * 1000);
  setInterval(() => runInviteEmails().catch(() => {}), 30 * 60 * 1000);
  setTimeout(() => runAutoEmails().catch(() => {}), 90_000); // 1ª passada ~1,5min após subir
  setInterval(() => runAutoEmails().catch(() => {}), 6 * 60 * 60 * 1000);
  // Testes grátis duram 4h: a varredura precisa ser bem mais frequente (a cada 20 min).
  setTimeout(() => runTrialEmails().catch(() => {}), 120_000);
  setInterval(() => runTrialEmails().catch(() => {}), 20 * 60 * 1000);
}).catch(() => {});
// Reembolsos: reconfere comissões já creditadas e retira as estornadas (a cada 6h).
import('./referrals.js').then(({ scanRefunds }) => {
  setTimeout(() => scanRefunds().catch(() => {}), 180_000); // 1ª passada ~3min após subir
  setInterval(() => scanRefunds().catch(() => {}), 6 * 60 * 60 * 1000);
}).catch(() => {});
// Coordenação cartão/Pix: retoma os cartões que foram pausados porque o cliente pagou
// um ciclo no Pix, um pouco antes do próximo vencimento (verifica a cada 1h).
import('./subscriptions-pix.js').then(({ runSubReactivations }) => {
  setTimeout(() => runSubReactivations().catch(() => {}), 150_000);
  setInterval(() => runSubReactivations().catch(() => {}), 60 * 60 * 1000);
}).catch(() => {});
// Situação dos e-mails (entregue, devolvido, spam): atualiza a cada 10 min.
import('./email-tracking.js').then(({ syncDeliveries }) => {
  setTimeout(() => syncDeliveries().catch(() => {}), 60_000);
  setInterval(() => syncDeliveries().catch(() => {}), 10 * 60 * 1000);
}).catch(() => {});
// Conferência dos pagamentos no banco: pega o que o aviso automático perdeu e repete falhas.
import('./reconcile.js').then(({ runReconcile }) => {
  import('./extend.js').then(({ guardSince }) => guardSince()).catch(() => {});
  setTimeout(() => runReconcile().catch(() => {}), 45_000);
  setInterval(() => runReconcile().catch(() => {}), 5 * 60 * 1000);
}).catch((e) => log('Conferência de pagamentos não iniciou:', e.message));
server.listen(config.port, config.host, () => {
  log(`Servidor no ar em http://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`);
  log(`Área do cliente: /   ·   Painel: /admin/   ·   API configurada: ${apiConfigured() ? 'sim' : 'NÃO (veja o .env)'}`);
  if (apiConfigured()) {
    syncLines({ force: true }).catch((e) => log('Primeira leitura de clientes falhou:', e.message));
    startAutoSync(); // mantém a lista de clientes sempre atualizada em 2º plano
  }
});
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { log('Encerrando…'); server.close(() => process.exit(0)); });
