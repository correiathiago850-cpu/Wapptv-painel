// Descobre o IP REAL do visitante, mesmo atrás de proxy (Render, Cloudflare, Caddy/Nginx),
// sem confiar em cabeçalhos que o próprio visitante pode inventar.
//
// Por que isso importa: o cabeçalho x-forwarded-for é uma LISTA. O visitante pode
// mandar um x-forwarded-for falso e o proxy só acrescenta o IP verdadeiro no FIM.
// Antes o sistema lia o PRIMEIRO item (o que o visitante escreveu) — e assim dava
// para criar testes grátis ilimitados trocando esse cabeçalho.
import { BlockList, isIP } from 'node:net';

// Faixas oficiais da Cloudflare (https://www.cloudflare.com/ips/).
const CF = new BlockList();
for (const c of ['173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22', '141.101.64.0/18',
  '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20', '197.234.240.0/22', '198.41.128.0/17',
  '162.158.0.0/15', '104.16.0.0/13', '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22']) {
  const [a, p] = c.split('/'); CF.addSubnet(a, Number(p), 'ipv4');
}
for (const c of ['2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32', '2405:8100::/32',
  '2a06:98c0::/29', '2c0f:f248::/32']) {
  const [a, p] = c.split('/'); CF.addSubnet(a, Number(p), 'ipv6');
}
// Redes internas (balanceadores da Render, Docker, rede local).
const PRIVATE = new BlockList();
for (const [a, p] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['127.0.0.0', 8], ['100.64.0.0', 10], ['169.254.0.0', 16]]) PRIVATE.addSubnet(a, p, 'ipv4');
for (const [a, p] of [['fc00::', 7], ['fe80::', 10], ['::1', 128]]) PRIVATE.addSubnet(a, p, 'ipv6');

/** Limpa "::ffff:1.2.3.4" → "1.2.3.4", tira porta e colchetes. Devolve '' se não for IP. */
export function cleanIp(raw) {
  let s = String(raw || '').trim().replace(/^\[|\](:\d+)?$/g, '');
  if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(s)) s = s.replace(/:\d+$/, '');
  if (/^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(s)) s = s.slice(7);
  return isIP(s) ? s.toLowerCase() : '';
}
const fam = (ip) => (isIP(ip) === 6 ? 'ipv6' : 'ipv4');
export const isCloudflare = (ip) => Boolean(ip) && CF.check(ip, fam(ip));
const isInternal = (ip) => Boolean(ip) && PRIVATE.check(ip, fam(ip));

/** IP real do visitante. Também devolve como chegou (para o diagnóstico no painel). */
export function resolveClientIp(req) {
  const h = req.headers;
  const socket = cleanIp(req.socket?.remoteAddress);
  const xff = String(h['x-forwarded-for'] || '').split(',').map(cleanIp).filter(Boolean);
  // Quem entregou a conexão: o último salto do x-forwarded-for (escrito pelo NOSSO
  // proxy) ou, sem proxy, o próprio socket.
  const peer = xff.length ? xff[xff.length - 1] : socket;
  const viaCloudflare = isCloudflare(peer) || isCloudflare(socket) || process.env.RENDER === 'true' || process.env.TRUST_CLOUDFLARE === '1';
  // Cloudflare SEMPRE sobrescreve o cf-connecting-ip com o IP verdadeiro; o visitante
  // não consegue falsificar quando o acesso passa por ela.
  if (viaCloudflare) {
    const cf = cleanIp(h['cf-connecting-ip']) || cleanIp(h['true-client-ip']);
    if (cf) return { ip: cf, source: 'cf-connecting-ip' };
  }
  // Sem Cloudflare: o IP certo é o último da lista que NÃO seja de proxy/rede interna
  // (os itens à esquerda podem ter sido escritos pelo visitante).
  for (let i = xff.length - 1; i >= 0; i--) {
    if (!isCloudflare(xff[i]) && !isInternal(xff[i])) return { ip: xff[i], source: 'x-forwarded-for' };
  }
  return { ip: socket || xff[0] || '', source: 'socket' };
}

/** Expande um IPv6 para os 8 grupos completos. */
function expand6(ip) {
  const [head, tail = ''] = ip.split('::');
  const a = head ? head.split(':') : [];
  const b = tail ? tail.split(':') : [];
  if (b.length && b[b.length - 1].includes('.')) { // fim em IPv4 embutido
    const [p, q, r, s] = b.pop().split('.').map(Number);
    b.push(((p << 8) | q).toString(16), ((r << 8) | s).toString(16));
  }
  const fill = ip.includes('::') ? Array(8 - a.length - b.length).fill('0') : [];
  return [...a, ...fill, ...b].map((g) => g.padStart(4, '0'));
}

/**
 * Chave usada no limite de teste. IPv4 = o próprio IP. IPv6 = a rede /64 inteira:
 * celulares e PCs trocam o final do IPv6 a toda hora (endereço temporário de
 * privacidade), mas a rede /64 é a mesma da casa/aparelho.
 */
export function trialKey(ip) {
  const c = cleanIp(ip);
  if (!c) return '';
  if (isIP(c) === 4) return c;
  return `${expand6(c).slice(0, 4).join(':')}::/64`;
}
