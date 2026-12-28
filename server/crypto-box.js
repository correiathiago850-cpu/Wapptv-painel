// Criptografia simétrica (AES-256-GCM) para dados sensíveis guardados no servidor,
// como o link do servidor do cliente dentro da sessão. A chave vem de APP_SECRET
// no .env ou é gerada uma vez em data/secret.key (nunca versionar esse arquivo).
import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { config } from './env.js';

function loadKey() {
  if (process.env.APP_SECRET && process.env.APP_SECRET.length >= 32) return createHash('sha256').update(process.env.APP_SECRET).digest();
  const file = resolve(dirname(config.dbFile), 'secret.key');
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString('base64'), { mode: 0o600 });
  return Buffer.from(readFileSync(file, 'utf8').trim(), 'base64');
}
const KEY = loadKey();
/** Só para a cópia de segurança (vai dentro do arquivo cifrado). */
export const masterKey = () => KEY.toString('base64');

export function seal(text) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', KEY, iv);
  const enc = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}
export function open(box) {
  try {
    const [iv, tag, enc] = String(box).split('.').map((x) => Buffer.from(x, 'base64'));
    const d = createDecipheriv('aes-256-gcm', KEY, iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
  } catch { return null; }
}
