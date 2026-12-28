// Restaura uma cópia baixada pelo painel. Uso, com o site PARADO:
//   SENHA='senha do painel no dia da cópia' node scripts/restaurar-copia.mjs arquivo.wtvbackup /pasta/de/destino
// Cria app.db e secret.key na pasta. Não sobrescreve um banco que já existe.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [file, dir] = process.argv.slice(2);
if (!file || !dir || !process.env.SENHA) { console.error('Uso: SENHA=... node scripts/restaurar-copia.mjs arquivo.wtvbackup /pasta/de/destino'); process.exit(1); }
if (existsSync(join(dir, 'app.db'))) { console.error('Já existe um app.db nessa pasta. Guarde-o em outro lugar antes.'); process.exit(1); }
process.env.DB_FILE = join(tmpdir(), `restaurar-${process.pid}`, 'vazio.db'); // o módulo abre um banco ao carregar: usa um vazio
const { openBackup } = await import('../server/backup.js');
const b = openBackup(readFileSync(file), process.env.SENHA);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'app.db'), b.db, { mode: 0o600 }); writeFileSync(join(dir, 'secret.key'), b.key, { mode: 0o600 });
console.log(`Cópia de ${b.at} restaurada em ${dir}. Se o servidor usa APP_SECRET, apague essa variável para valer a secret.key.`);
process.exit(0);
