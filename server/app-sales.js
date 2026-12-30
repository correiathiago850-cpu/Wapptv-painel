// Quem assinou, renovou ou testou vindo do app do CELULAR.
// O app abre os endereços que o painel manda; aqui eles vão com "?app=1". O site guarda
// essa marca no navegador por 7 dias (track.js) e o pedido feito nesse prazo fica marcado.
import { db, all } from './db.js';

try { db.exec('ALTER TABLE checkout_orders ADD COLUMN from_app INTEGER'); } catch { /* já existe */ }

/** Põe a marca só em endereço do nosso site (WhatsApp e links de fora ficam como estão). */
function mark(link, host) {
  try {
    const u = new URL(link); const bare = (x) => String(x || '').replace(/^www\./, '');
    if (!/^https?:$/.test(u.protocol) || (bare(u.host) !== bare(host) && bare(u.host) !== 'wapptv.tv')) return link;
    u.searchParams.set('app', '1');
    return u.toString();
  } catch { return link; }
}
export const markApp = (cfg, host) => ({ ...cfg, ...Object.fromEntries(['createUrl', 'renewUrl', 'portalUrl', 'siteUrl'].map((k) => [k, mark(cfg[k], host)])) });

export const fromApp = (ctx) => /(?:^|;\s*)wtvapp=1(?:;|$)/.test(String(ctx.req?.headers?.cookie || ''));

const DONE = "status IN ('fulfilled','test_fulfilled','resolved')";
/** Pedidos liberados que vieram do app, do mais novo para o mais antigo. */
export const appOrders = () => all(`SELECT * FROM checkout_orders WHERE from_app=1 AND mode!='test' AND ${DONE} ORDER BY id DESC`);
