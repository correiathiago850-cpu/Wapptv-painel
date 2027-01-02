// Banco de dados próprio (SQLite embutido no Node 22+).
// Aqui ficam SÓ os dados da aplicação: administradores, sessões, perfis, pagamentos,
// chamados, histórico, configurações e uma cópia em cache das linhas lidas da API.
// Dados de assinatura (vencimento, plano, status) vêm sempre da API do fornecedor.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { config } from './env.js';

mkdirSync(dirname(config.dbFile), { recursive: true });
export const db = new DatabaseSync(config.dbFile);
// Backup do link do servidor (m3u8) em arquivo, no MESMO disco persistente do banco.
// Garante que a última m3u8 salva nunca se perde, mesmo que o banco seja recriado.
const SRV_BACKUP = join(dirname(config.dbFile), 'server-link.backup.json');
// synchronous=NORMAL é o recomendado com WAL: seguro contra corrupção e MUITO mais
// rápido (não força gravação no disco a cada linha). busy_timeout evita erro de banco ocupado.
db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL, pass_hash TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, subject TEXT NOT NULL, csrf TEXT NOT NULL,
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL, ip TEXT, extra TEXT);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS lines_cache (
  id INTEGER PRIMARY KEY, username TEXT, data TEXT NOT NULL, synced_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS lines_cache_username ON lines_cache(username);
CREATE TABLE IF NOT EXISTS profiles (
  line_id INTEGER PRIMARY KEY, name TEXT, email TEXT, phone TEXT, internal_notes TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, line_id INTEGER NOT NULL, username TEXT, amount_cents INTEGER NOT NULL, method TEXT NOT NULL,
  paid_at TEXT NOT NULL, period_days INTEGER, period_months INTEGER, reference TEXT, notes TEXT,
  status TEXT NOT NULL DEFAULT 'valid', created_by TEXT, created_at TEXT NOT NULL, voided_at TEXT, void_reason TEXT);
CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY, line_id INTEGER NOT NULL, username TEXT, subject TEXT NOT NULL, status TEXT NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_type TEXT NOT NULL, author_name TEXT, body TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY, at TEXT NOT NULL, actor_type TEXT, actor_id TEXT, actor_name TEXT, action TEXT NOT NULL,
  line_id INTEGER, target TEXT, endpoint TEXT, http_status INTEGER, ok INTEGER NOT NULL, detail TEXT, ip TEXT);
CREATE INDEX IF NOT EXISTS audit_line ON audit(line_id);
CREATE TABLE IF NOT EXISTS app_activations (
  id INTEGER PRIMARY KEY, line_id INTEGER NOT NULL, activation_id TEXT, app_name TEXT, mac TEXT, playlist_name TEXT,
  status TEXT NOT NULL, error_message TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS resellers (
  id INTEGER PRIMARY KEY, username TEXT, data TEXT NOT NULL, created_at TEXT NOT NULL, deleted_at TEXT);
CREATE TABLE IF NOT EXISTS idempotency (
  key TEXT PRIMARY KEY, scope TEXT NOT NULL, state TEXT NOT NULL, response TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS migration_batches (
  id TEXT PRIMARY KEY, idempotency_key TEXT, items INTEGER, state TEXT, response TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sale_plans (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, price_cents INTEGER NOT NULL DEFAULT 0,
  old_price_cents INTEGER NOT NULL DEFAULT 0,
  days INTEGER NOT NULL DEFAULT 30, screens INTEGER NOT NULL DEFAULT 1,
  is_test INTEGER NOT NULL DEFAULT 0, badge TEXT, features TEXT NOT NULL DEFAULT '[]',
  supplier_plan_id INTEGER, package_key TEXT, active INTEGER NOT NULL DEFAULT 1,
  welcome_msg TEXT NOT NULL DEFAULT '', welcome_subject TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS checkout_profiles (
  username TEXT PRIMARY KEY COLLATE NOCASE, name TEXT, email TEXT, phone TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS free_trials (
  id INTEGER PRIMARY KEY, ip TEXT NOT NULL, email TEXT, whatsapp TEXT, username TEXT, order_ref TEXT, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_free_trials_ip ON free_trials(ip);
CREATE TABLE IF NOT EXISTS coupons (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, type TEXT NOT NULL DEFAULT 'percent',
  value INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1,
  max_uses INTEGER NOT NULL DEFAULT 0, used_count INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS referral_codes (
  line_id INTEGER PRIMARY KEY, code TEXT NOT NULL UNIQUE, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS referrals (
  id INTEGER PRIMARY KEY, referrer_line_id INTEGER NOT NULL, code TEXT NOT NULL,
  referred_label TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'pending',
  reward_days INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, confirmed_at TEXT);
CREATE TABLE IF NOT EXISTS checkout_orders (
  id INTEGER PRIMARY KEY, ref TEXT NOT NULL UNIQUE, type TEXT NOT NULL DEFAULT 'new',
  line_id INTEGER, plan_id INTEGER, plan_name TEXT, amount_cents INTEGER NOT NULL DEFAULT 0,
  days INTEGER, screens INTEGER DEFAULT 1, payer_name TEXT, payer_email TEXT, payer_whatsapp TEXT,
  coupon_code TEXT, ref_code TEXT, status TEXT NOT NULL DEFAULT 'pending',
  mp_preference_id TEXT, mp_payment_id TEXT, mp_status TEXT, mode TEXT DEFAULT 'test',
  result TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS checkout_orders_ref ON checkout_orders(ref);
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, visitor TEXT NOT NULL, path TEXT NOT NULL DEFAULT '/');
CREATE INDEX IF NOT EXISTS visits_ts ON visits(ts);
CREATE TABLE IF NOT EXISTS email_log (
  id INTEGER PRIMARY KEY, line_id INTEGER NOT NULL, stage TEXT NOT NULL, ref TEXT NOT NULL DEFAULT '', sent_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS email_log_uniq ON email_log(line_id, stage, ref);

-- Programa "Indique e Ganhe": comissão em dinheiro por compra válida.
-- UMA comissão por pedido (order_ref UNIQUE). status: pending|valid|invalid|paid|redeemed
CREATE TABLE IF NOT EXISTS referral_commissions (
  id INTEGER PRIMARY KEY,
  referrer_line_id INTEGER NOT NULL,
  code TEXT NOT NULL,
  order_ref TEXT NOT NULL UNIQUE,
  buyer_username TEXT,
  buyer_label TEXT,
  buyer_email TEXT,
  buyer_whatsapp TEXT,
  amount_cents INTEGER NOT NULL DEFAULT 0,
  order_amount_cents INTEGER NOT NULL DEFAULT 0,
  discount_cents INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  verify_note TEXT,
  payout_id INTEGER,
  created_at TEXT NOT NULL, validated_at TEXT, settled_at TEXT);
CREATE INDEX IF NOT EXISTS idx_rc_referrer ON referral_commissions(referrer_line_id);
CREATE INDEX IF NOT EXISTS idx_rc_status ON referral_commissions(status);

-- Solicitações de saque. kind: pix|days. status: review|processing|paid|rejected
CREATE TABLE IF NOT EXISTS referral_payouts (
  id INTEGER PRIMARY KEY,
  line_id INTEGER NOT NULL,
  kind TEXT NOT NULL,
  amount_cents INTEGER NOT NULL DEFAULT 0,
  days INTEGER NOT NULL DEFAULT 0,
  pix_key_masked TEXT,
  pix_key_enc TEXT,
  status TEXT NOT NULL DEFAULT 'review',
  admin_name TEXT, proof TEXT, note TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_payout_line ON referral_payouts(line_id);
CREATE INDEX IF NOT EXISTS idx_payout_status ON referral_payouts(status);

-- Chave Pix do cliente (criptografada). Um registro por cliente.
CREATE TABLE IF NOT EXISTS pix_keys (
  line_id INTEGER PRIMARY KEY,
  key_type TEXT NOT NULL,
  key_enc TEXT NOT NULL,
  key_masked TEXT NOT NULL,
  updated_at TEXT NOT NULL);

-- Histórico financeiro IMUTÁVEL (nunca editado/apagado). delta_cents: + crédito, - débito.
-- kind: commission|payout_pix|payout_days|reversal|adjust
CREATE TABLE IF NOT EXISTS referral_ledger (
  id INTEGER PRIMARY KEY,
  line_id INTEGER NOT NULL,
  delta_cents INTEGER NOT NULL,
  kind TEXT NOT NULL,
  ref_id INTEGER,
  note TEXT,
  created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ledger_line ON referral_ledger(line_id);

-- Colaboradores/parceiros: contas que SÓ indicam (login próprio, sem relação com o
-- app de streaming nem com o portal do cliente). pix_* ficam criptografados.
CREATE TABLE IF NOT EXISTS affiliates (
  id INTEGER PRIMARY KEY,
  name TEXT, email TEXT, username TEXT NOT NULL UNIQUE, pass_hash TEXT NOT NULL,
  whatsapp TEXT, code TEXT NOT NULL UNIQUE,
  line_id INTEGER,
  pix_type TEXT, pix_enc TEXT, pix_masked TEXT,
  created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS subscriptions (
  id INTEGER PRIMARY KEY,
  line_id INTEGER NOT NULL,
  plan_id INTEGER,
  preapproval_id TEXT UNIQUE,        -- id da assinatura no Mercado Pago
  status TEXT NOT NULL DEFAULT 'pending', -- pending|authorized|paused|cancelled
  method TEXT NOT NULL DEFAULT 'card',     -- card (futuro: pix)
  amount_cents INTEGER NOT NULL DEFAULT 0,
  frequency_days INTEGER NOT NULL DEFAULT 30,
  payer_email TEXT,
  card_masked TEXT,                  -- ex.: "•••• 1234" (nunca o cartão real)
  last_charge_at TEXT,
  next_charge_at TEXT,
  charges_seen INTEGER NOT NULL DEFAULT 0, -- cobranças recorrentes já vistas
  periods_granted INTEGER NOT NULL DEFAULT 0, -- períodos já liberados (1 = período inicial do checkout)
  fail_count INTEGER NOT NULL DEFAULT 0,   -- tentativas negadas no ciclo atual
  fallback_sent_at TEXT,             -- quando o Pix de fallback foi enviado neste ciclo
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_subs_line ON subscriptions(line_id);
`);

// Bancos criados antes desta versão: acrescenta colunas novas.
try { db.exec('ALTER TABLE sessions ADD COLUMN extra TEXT'); } catch { /* já existe */ }
// Teste grátis: chaves normalizadas de e-mail e WhatsApp (1 teste por pessoa, não só por IP).
try { db.exec('ALTER TABLE free_trials ADD COLUMN email_key TEXT'); } catch { /* já existe */ }
try { db.exec('ALTER TABLE free_trials ADD COLUMN phone_key TEXT'); } catch { /* já existe */ }
db.exec('CREATE INDEX IF NOT EXISTS idx_free_trials_email_key ON free_trials(email_key); CREATE INDEX IF NOT EXISTS idx_free_trials_phone_key ON free_trials(phone_key);');
try { db.exec('ALTER TABLE referrals ADD COLUMN bonus_applied INTEGER NOT NULL DEFAULT 0'); } catch { /* já existe */ }
try { db.exec('ALTER TABLE sale_plans ADD COLUMN old_price_cents INTEGER NOT NULL DEFAULT 0'); } catch { /* já existe */ }
try { db.exec("ALTER TABLE sale_plans ADD COLUMN welcome_msg TEXT NOT NULL DEFAULT ''"); } catch { /* já existe */ }
try { db.exec("ALTER TABLE sale_plans ADD COLUMN welcome_subject TEXT NOT NULL DEFAULT ''"); } catch { /* já existe */ }
try { db.exec("ALTER TABLE sale_plans ADD COLUMN image TEXT NOT NULL DEFAULT ''"); } catch { /* já existe */ }
// Programa de indicações: dono da comissão/saque/histórico pode ser um colaborador.
try { db.exec('ALTER TABLE referral_commissions ADD COLUMN affiliate_id INTEGER'); } catch { /* já existe */ }
try { db.exec('ALTER TABLE referral_payouts ADD COLUMN affiliate_id INTEGER'); } catch { /* já existe */ }
try { db.exec('ALTER TABLE referral_ledger ADD COLUMN affiliate_id INTEGER'); } catch { /* já existe */ }
// Guarda o plano que o cliente usa (para gerar o Pix de renovação no valor certo).
try { db.exec('ALTER TABLE profiles ADD COLUMN plan_id INTEGER'); } catch { /* já existe */ }
// CPF do cliente (quando informado): necessário para gerar Pix pelo Asaas nas renovações.
try { db.exec("ALTER TABLE profiles ADD COLUMN cpf TEXT NOT NULL DEFAULT ''"); } catch { /* já existe */ }
// Contadores da assinatura (bancos criados na 1ª versão da tabela).
try { db.exec('ALTER TABLE subscriptions ADD COLUMN charges_seen INTEGER NOT NULL DEFAULT 0'); } catch { /* já existe */ }
try { db.exec('ALTER TABLE subscriptions ADD COLUMN periods_granted INTEGER NOT NULL DEFAULT 0'); } catch { /* já existe */ }
// Pix de renovação reaproveitado por ciclo (para o copia-e-cola dos e-mails).
// Cupons: plano em que vale, validade por cliente (dias) e "só na primeira compra".
for (const c of ["scope TEXT NOT NULL DEFAULT ''", 'valid_days INTEGER NOT NULL DEFAULT 0', 'first_only INTEGER NOT NULL DEFAULT 0',
  // bonus_days: dias extras · renew_only: só pelo botão do e-mail de renovação · once: 1 vez na vida por pessoa
  'bonus_days INTEGER NOT NULL DEFAULT 0', 'renew_only INTEGER NOT NULL DEFAULT 0', 'once INTEGER NOT NULL DEFAULT 0']) {
  try { db.exec(`ALTER TABLE coupons ADD COLUMN ${c}`); } catch { /* já existe */ }
}
db.exec(`CREATE TABLE IF NOT EXISTS coupon_grants (
  code TEXT NOT NULL, email_key TEXT NOT NULL, granted_at TEXT NOT NULL, expires_at TEXT NOT NULL, PRIMARY KEY(code, email_key))`);
// Link pessoal de renovação (com ou sem promoção), sempre ligado ao ACESSO do cliente.
db.exec(`CREATE TABLE IF NOT EXISTS offers (
  token TEXT PRIMARY KEY, line_id INTEGER NOT NULL, stage TEXT NOT NULL, codes TEXT NOT NULL DEFAULT '[]',
  expires_at TEXT, created_at TEXT NOT NULL, used_at TEXT, order_ref TEXT);
CREATE INDEX IF NOT EXISTS idx_offers_line ON offers(line_id);
CREATE TABLE IF NOT EXISTS email_optout (email_key TEXT PRIMARY KEY, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS coupon_uses (
  order_ref TEXT PRIMARY KEY, code TEXT NOT NULL, once INTEGER NOT NULL DEFAULT 0, email_key TEXT, phone_key TEXT,
  cpf_key TEXT, device_id TEXT, line_id INTEGER, used_at TEXT NOT NULL)`);
for (const c of ['bonus_days INTEGER NOT NULL DEFAULT 0', 'offer_token TEXT', 'device_id TEXT', 'cpf_key TEXT']) {
  try { db.exec(`ALTER TABLE checkout_orders ADD COLUMN ${c}`); } catch { /* já existe */ }
}
try { db.exec('ALTER TABLE free_trials ADD COLUMN device_id TEXT'); } catch { /* já existe */ }
// Teste criado pelo painel: nome, senha (cifrada), fim de verdade e desde quando recebe os automáticos.
for (const c of ['name', 'secret', 'ends_at', 'mail_from']) try { db.exec(`ALTER TABLE free_trials ADD COLUMN ${c} TEXT`); } catch { /* já existe */ }
try { db.exec('ALTER TABLE free_trials ADD COLUMN ref_code TEXT'); } catch { /* já existe */ } // quem indicou o teste
// Aparelho usado na compra/teste (botão certo da loja no e-mail).
try { db.exec("ALTER TABLE checkout_orders ADD COLUMN device TEXT NOT NULL DEFAULT ''"); } catch { /* já existe */ }
// Cliente (teste ou ativo) que entrou no portal do colaborador com o acesso do app.
for (const c of ['client_line_id INTEGER', 'client_username TEXT']) {
  try { db.exec(`ALTER TABLE affiliates ADD COLUMN ${c}`); } catch { /* já existe */ }
}
try { db.exec('ALTER TABLE checkout_orders ADD COLUMN renew_cycle TEXT'); } catch { /* já existe */ }
try { db.exec('ALTER TABLE checkout_orders ADD COLUMN pix_code TEXT'); } catch { /* já existe */ }
try { db.exec('ALTER TABLE checkout_orders ADD COLUMN pix_ticket TEXT'); } catch { /* já existe */ }
try { db.exec('ALTER TABLE checkout_orders ADD COLUMN pix_qr TEXT'); } catch { /* já existe */ }
// Qual "motor" (gateway) gerou este Pix do pedido: mercadopago | asaas.
try { db.exec("ALTER TABLE checkout_orders ADD COLUMN gateway TEXT NOT NULL DEFAULT 'mercadopago'"); } catch { /* já existe */ }
// Assinatura: qual gateway, e a coordenação cartão/Pix (pausa quando o cliente paga Pix).
try { db.exec("ALTER TABLE subscriptions ADD COLUMN gateway TEXT NOT NULL DEFAULT 'mercadopago'"); } catch { /* já existe */ }
try { db.exec('ALTER TABLE subscriptions ADD COLUMN paused_reason TEXT'); } catch { /* já existe */ }      // ex.: 'pix_paid'
try { db.exec('ALTER TABLE subscriptions ADD COLUMN reactivate_at TEXT'); } catch { /* já existe */ }       // quando retomar o cartão (antes do próximo ciclo)
try { db.exec('ALTER TABLE subscriptions ADD COLUMN last_payment_ref TEXT'); } catch { /* já existe */ }    // id do último pagamento externo (evita processar 2x)

// Pagamento conferido no banco, novas tentativas e origem (e-mail automático) do pedido.
for (const c of ['attempts INTEGER NOT NULL DEFAULT 0', 'retry_at TEXT', 'checked_at TEXT', 'paid_at TEXT', 'exp_before TEXT', 'lines_mark INTEGER', 'email_src TEXT']) {
  try { db.exec(`ALTER TABLE checkout_orders ADD COLUMN ${c}`); } catch { /* já existe */ }
}
// Cupom ou indicação: desconto só na 1ª cobrança. next_cents/full_cents = preço das renovações.
try { db.exec('ALTER TABLE checkout_orders ADD COLUMN next_cents INTEGER'); } catch { /* já existe */ }
// 1 = o cliente pediu a renovação automática nesta compra (aceitou deixar o cartão salvo).
try { db.exec('ALTER TABLE checkout_orders ADD COLUMN auto_renew INTEGER NOT NULL DEFAULT 0'); } catch { /* já existe */ }
// Troca de plano com o MESMO cartão: o período da assinatura no MP não muda (base_days); mudam o
// valor e a pausa até o próximo vencimento. next_* = plano que começa na próxima cobrança.
for (const c of ['base_days INTEGER', 'next_plan_id INTEGER', 'next_cents INTEGER', 'next_sent INTEGER NOT NULL DEFAULT 0', 'hold_until TEXT', 'paused_at TEXT']) try { db.exec(`ALTER TABLE subscriptions ADD COLUMN ${c}`); } catch { /* já existe */ }
try { db.exec('ALTER TABLE subscriptions ADD COLUMN full_cents INTEGER'); } catch { /* já existe */ }
try { db.exec('ALTER TABLE subscriptions ADD COLUMN checked_at TEXT'); } catch { /* já existe */ }
// Uma linha por cobrança automática/bônus. status: queued|processing|done|counted|error|review|refused|resolved
db.exec(`CREATE TABLE IF NOT EXISTS extend_jobs (
  key TEXT PRIMARY KEY, line_id INTEGER NOT NULL DEFAULT 0, days INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL,
  status TEXT NOT NULL, note TEXT, attempts INTEGER NOT NULL DEFAULT 0, next_at TEXT, exp_before TEXT,
  amount_cents INTEGER NOT NULL DEFAULT 0, email TEXT, plan_id INTEGER, payment_ref TEXT, sub_id INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON extend_jobs(status);
CREATE INDEX IF NOT EXISTS idx_orders_status ON checkout_orders(status);
CREATE INDEX IF NOT EXISTS idx_email_stage ON email_log(stage, sent_at);
CREATE TABLE IF NOT EXISTS email_deliveries (id TEXT PRIMARY KEY, to_key TEXT NOT NULL, subject TEXT, created_at TEXT NOT NULL, event TEXT NOT NULL, updated_at TEXT NOT NULL)`);
try { db.exec('ALTER TABLE email_log ADD COLUMN resend_id TEXT'); } catch { /* já existe */ }

export const one = (sql, ...a) => db.prepare(sql).get(...a) ?? null;
export const all = (sql, ...a) => db.prepare(sql).all(...a);
export const run = (sql, ...a) => db.prepare(sql).run(...a);

export function getSetting(key, fallback = null) {
  const r = one('SELECT value FROM settings WHERE key = ?', key);
  if (!r) return fallback;
  try { return JSON.parse(r.value); } catch { return fallback; }
}
export function setSetting(key, value) {
  if (value === undefined) return;
  if (value === null) run('DELETE FROM settings WHERE key = ?', key);
  else run('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
  // Sempre que o link do servidor (m3u8) mudar, guarda uma cópia em arquivo no disco.
  if (key === 'app' && value && typeof value === 'object' && value.server_url) {
    try { writeFileSync(SRV_BACKUP, JSON.stringify({ server_url: value.server_url, server_url_backup: value.server_url_backup || '', at: new Date().toISOString() })); } catch { /* best-effort */ }
  }
}

// Se o link do servidor sumir do banco (ex.: banco recriado), restaura a última
// cópia salva no arquivo — assim o app volta a funcionar sozinho, sem você reconfigurar.
export function restoreServerLinkIfMissing() {
  try {
    const app = getSetting('app', {}) || {};
    if (app.server_url) return;
    if (!existsSync(SRV_BACKUP)) return;
    const bak = JSON.parse(readFileSync(SRV_BACKUP, 'utf8') || '{}');
    if (bak.server_url) setSetting('app', { ...app, server_url: bak.server_url, server_url_backup: app.server_url_backup || bak.server_url_backup || '' });
  } catch { /* best-effort */ }
}

export const DEFAULT_SETTINGS = {
  company_name: 'Minha Empresa',
  support_whatsapp: '',
  support_hours: '',
  whatsapp_message: 'Olá! Preciso de ajuda com minha assinatura.',
  allow_client_password_change: false,
  allow_client_package_change: false,
  portal_checkout_only: true, // só entra no portal quem ativou pelo checkout (as exceções abaixo também entram)
  portal_blocked_usernames: [], // contas "somente app" — não entram no portal do cliente
  portal_block_created_before: '', // AAAA-MM-DD: contas criadas ANTES dessa data não entram no portal ('' = desligado)
  portal_allowed_usernames: [],   // exceções: entram no portal mesmo criadas antes da data de bloqueio
  server_url: '',
  server_url_backup: '',   // servidor reserva (não vai pro app; vira principal ao "trocar")
  // Checkout: gateway de pagamento ativo e reserva (a integração entra quando houver conta).
  payment_gateway: 'none', // none | mercadopago | asaas | outro (legado/global)
  payment_gateway_backup: 'none',
  // Seleção POR TIPO de pagamento (o que o cliente escolheu: cartão no MP, Pix no Asaas).
  payment_gateway_card: 'mercadopago',
  payment_gateway_pix: 'mercadopago',
  // Mensagem de boas-vindas (ao assinar) — pronta para disparar quando e-mail/WhatsApp ligarem.
  welcome_enabled: false,
  welcome_channels: ['whatsapp'],
  welcome_message: 'Olá {nome}! Seja bem-vindo(a) à Wapp TV. 🎉\n\nSeu acesso:\nUsuário: {usuario}\nSenha: {senha}\n\nBaixe o app e entre com esses dados. Qualquer dúvida, é só chamar!\nÁrea do cliente: {portal}',
  // Desconto (%) que o código de indicação dá para quem usa (novo assinante).
  referral_discount_percent: 10,
  // Dias de bônus que o cliente que indicou ganha por cada indicação confirmada.
  // (Legado — o programa novo paga comissão em dinheiro, abaixo.)
  referral_bonus_days: 15,
  // Programa "Indique e Ganhe" (comissão em dinheiro):
  referral_program_enabled: true,     // liga/desliga a aba no portal
  // Comissão por compra válida, conforme a DURAÇÃO do plano comprado:
  referral_commission_cents: 1000,     // 1 mês (base)  -> R$ 10,00
  referral_commission_3m_cents: 1500,  // 3 meses       -> R$ 15,00
  referral_commission_6m_cents: 2000,  // 6 meses       -> R$ 20,00
  referral_commission_12m_cents: 3000, // 1 ano         -> R$ 30,00
  referral_min_payout_cents: 5000,     // saque mínimo em dinheiro (R$ 50,00)
  // (legado) taxa fixa saldo→dias; hoje a troca usa os PREÇOS REAIS dos planos.
  referral_day_rate_cents: 2000,
  // Logo (data URL) e TVs compatíveis por aplicativo de ativação do fornecedor,
  // indexadas pelo código do app.
  app_logos: {},
  app_tvs: {},
  // Aplicativos recomendados exibidos no portal (editáveis pelo painel ADM).
  // Cada item: { name, description, tvs, logo }.
  portal_apps: [
    { name: 'IBO Player Pro', description: 'Player estável para Smart TVs. Baixe na loja da TV, anote o MAC e a Device key que aparecem e faça a ativação aqui pelo portal.', tvs: 'Samsung (Tizen), LG (webOS)' },
    { name: 'IPTV Smarters Pro', description: 'Funciona bem em aparelhos Android. Instale pela Play Store e entre com seu usuário e senha.', tvs: 'Android TV, TV Box, Celular' },
  ],
  faq: [],
  // Configuração lida pelo APP do cliente (rota pública /app-config.json).
  // Pode trocar aqui a qualquer momento, sem atualizar o app na loja.
  app_name: 'Meu Player',
  renew_url: '',   // link de pagamento (Assinar / Criar conta)
  renovar_url: '', // link de renovação (Renovar conta) — destino DIFERENTE do "Assinar"
  site_url: '',    // link da área do cliente
  app_site_url: '', // link do site (botão "Nosso site" no app)
  zuxo_code: 'wrtf', // código do provedor no Zuxo Player (mostrado ao cliente no portal)
  apk_download: true, // botão "Baixar para Android" no checkout (desligar quando sair na Play Store)
  playstore_url: 'https://play.google.com/store/apps/details?id=com.wapptv.wapptv', // link do app na Google Play (botão "Baixar")
  appstore_url: '',  // link do app na App Store (Apple)
  // Botões do app que podem ser desligados no painel (false = some do app).
  app_buttons: {},
  app_notice: '',  // aviso/promoção exibido no topo do app (vazio = some)
  // Materiais de divulgação mostrados ao colaborador. Cada item:
  // { type:'image'|'video'|'text', title, url } (para 'text', o conteúdo vai em `url`).
  marketing_assets: [],
};
// WhatsApp de ajuda mostrado no SITE. Se o painel estiver sem número, ou com um
// número de mentira (zeros), usa o mesmo WhatsApp que já aparece na página inicial:
// quem pediu ajuda (inclusive quem já pagou) nunca cai em um número que não existe.
const SITE_WHATSAPP = '+5584981181070';
export function siteWhatsapp() {
  const saved = String(appSettings().support_whatsapp || '');
  const d = saved.replace(/\D/g, '');
  return d.length >= 10 && !/^(\d)\1+$/.test(d) ? saved : SITE_WHATSAPP;
}

export const appSettings = () => ({ ...DEFAULT_SETTINGS, ...(getSetting('app', {}) || {}) });

// Só o que o APP do cliente precisa ler. NÃO leva nenhum segredo (sem API Key).
// Apenas os 3 destinos editáveis: Criar conta, Renovar conta e Ajuda (WhatsApp).
// O nome do app é fixo no aplicativo ("Wapp TV").
export const APP_BUTTONS = ['renew', 'password', 'site', 'support', 'login_create', 'login_renew'];
export function appPublicConfig() {
  const s = appSettings();
  return {
    serverUrl: s.server_url || '',       // servidor de streaming (trocável se cair)
    createUrl: s.renew_url || '',        // "Criar conta / Assinar" -> link de pagamento
    renewUrl: s.renovar_url || s.renew_url || '', // "Renovar conta" -> link PRÓPRIO (cai no de assinar se vazio)
    portalUrl: s.site_url || '',         // "Alterar senha no portal" -> area do cliente
    siteUrl: s.app_site_url || '',       // "Nosso site"
    supportWhatsapp: s.support_whatsapp || '', // "Ajuda" (WhatsApp)
    renewButtonText: s.app_renew_button_text || '', // texto do botão "Renovar / Assinar" (cliente logado)
    buttons: Object.fromEntries(APP_BUTTONS.map((k) => [k, s.app_buttons?.[k] !== false])), // liga/desliga
    // App de TV (ver tv.js): teste automático, QR code de pagamento e servidor próprio das TVs.
    tv: { trial: s.tv?.trial || 'off', sales: Boolean(s.tv?.sales), supportQr: Boolean(s.tv?.support_qr), serverUrl: s.tv?.server_url || '',
      helpLogin: s.tv?.help_login !== false, whatsapp: s.tv?.whatsapp || '', supportEmail: s.tv?.support_email || 'support@wapptv.tv' },
  };
}

export function audit({ actorType, actorId = null, actorName = null, action, line = null, endpoint = null, status = null, ok = true, detail = null, ip = null }) {
  run(`INSERT INTO audit(at, actor_type, actor_id, actor_name, action, line_id, target, endpoint, http_status, ok, detail, ip)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
  new Date().toISOString(), actorType, actorId === null ? null : String(actorId), actorName, action,
  line?.id ?? null, line?.username ?? null, endpoint, status, ok ? 1 : 0, detail === null ? null : String(detail).slice(0, 500), ip);
}

// beat = a página só continuou aberta (aviso de 1 em 1 minuto): conta para o "online agora", não como nova visualização.
if (!all('PRAGMA table_info(visits)').some((c) => c.name === 'beat')) {
  db.exec('ALTER TABLE visits ADD COLUMN beat INTEGER NOT NULL DEFAULT 0');
  try { // O histórico guardava os dois iguais: separa pelo intervalo certinho de 1 minuto.
    let prev = {}; const fix = db.prepare('UPDATE visits SET beat=1 WHERE id=?'); db.exec('BEGIN');
    for (const r of all('SELECT id, ts, visitor, path FROM visits ORDER BY visitor, path, ts')) { const gap = Date.parse(r.ts) - Date.parse(prev.ts); if (r.visitor === prev.visitor && r.path === prev.path && gap > 57_000 && gap < 64_000) fix.run(r.id); prev = r; }
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* sem transação */ } console.error('Visitas antigas:', e.message); }
}
try { db.exec('ALTER TABLE offers ADD COLUMN opened_at TEXT'); } catch { /* já existe */ } // última vez que a pessoa abriu o link

// 30/12/2026: o app entrou na Google Play. Preenche o link uma vez onde estava vazio; depois disso vale o que estiver no painel.
if (!getSetting('play_link_set', null)) {
  const app = getSetting('app', null);
  setSetting('app', { ...(app || {}), playstore_url: app?.playstore_url || DEFAULT_SETTINGS.playstore_url });
  setSetting('play_link_set', true);
}
