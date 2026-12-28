// CÓPIA DE SEGURANÇA dos dados (clientes, pedidos, comissões, ajustes).
//   1) O dono baixa pelo painel, a qualquer hora: arquivo cifrado com a senha dele.
//   2) Todo dia o servidor guarda uma cópia inteira ao lado do banco (as 7 últimas).
// Para restaurar: scripts/restaurar-copia.mjs.
import { DatabaseSync } from 'node:sqlite';
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';
import { mkdirSync, readFileSync, rmSync, readdirSync, existsSync, renameSync, chmodSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { config } from './env.js';
import { db, getSetting, setSetting } from './db.js';
import { masterKey } from './crypto-box.js';
import { log, nowIso } from './util.js';

const MAGIC = Buffer.from('WTVBK1');
const DIR = join(dirname(config.dbFile), 'copias');
const day = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Fortaleza' });

/** Cópia inteira e consistente do banco, mesmo com o site em uso. Sem as sessões abertas. */
function snapshot(file) {
  rmSync(file, { force: true });
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const c = new DatabaseSync(file);
  try {
    c.exec('DELETE FROM sessions');
    if (c.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('A cópia não passou na conferência.');
  } finally { c.close(); }
  chmodSync(file, 0o600);
}
const keyOf = (pw, salt) => scryptSync(String(pw), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

export function makeBackup(password) {
  mkdirSync(DIR, { recursive: true });
  const tmp = join(DIR, `baixar-${randomBytes(6).toString('hex')}.tmp`);
  try {
    snapshot(tmp);
    const head = Buffer.from(JSON.stringify({ at: nowIso(), key: masterKey() })); const len = Buffer.alloc(4); len.writeUInt32BE(head.length);
    const salt = randomBytes(16); const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', keyOf(password, salt), iv);
    const enc = Buffer.concat([c.update(gzipSync(Buffer.concat([len, head, readFileSync(tmp)]))), c.final()]);
    setSetting('backup_last', { at: nowIso() });
    return { name: `wapptv-copia-${day()}.wtvbackup`, data: Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), enc]).toString('base64') };
  } finally { rmSync(tmp, { force: true }); }
}
/** Abre o arquivo baixado: { at, key, db }. Senha errada ou arquivo alterado: erro. */
export function openBackup(buf, password) {
  if (!buf.subarray(0, 6).equals(MAGIC)) throw new Error('Este arquivo não é uma cópia de segurança da Wapp TV.');
  const d = createDecipheriv('aes-256-gcm', keyOf(password, buf.subarray(6, 22)), buf.subarray(22, 34)); d.setAuthTag(buf.subarray(34, 50));
  let raw; try { raw = gunzipSync(Buffer.concat([d.update(buf.subarray(50)), d.final()])); } catch { throw new Error('Senha incorreta ou arquivo danificado.'); }
  const n = raw.readUInt32BE(0);
  return { ...JSON.parse(raw.subarray(4, 4 + n).toString('utf8')), db: raw.subarray(4 + n) };
}

const daily = () => (existsSync(DIR) ? readdirSync(DIR).filter((f) => /^app-\d{4}-\d\d-\d\d\.db$/.test(f)).sort() : []);
export const backupStatus = () => ({ last: getSetting('backup_last', null)?.at || null, daily: daily().map((f) => f.slice(4, 14)).reverse() });
export function dailyBackup() {
  try {
    mkdirSync(DIR, { recursive: true });
    const file = join(DIR, `app-${day()}.db`);
    if (existsSync(file)) return;
    snapshot(`${file}.tmp`); renameSync(`${file}.tmp`, file);
    for (const f of daily().slice(0, -7)) rmSync(join(DIR, f), { force: true });
    log('Cópia diária do banco guardada.');
  } catch (e) { rmSync(join(DIR, `app-${day()}.db.tmp`), { force: true }); log('Cópia diária falhou:', e.message); }
}
