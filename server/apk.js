// Download do aplicativo Android direto do site (enquanto ele não está na Play Store).
// O arquivo e os dados da versão ficam na ramificação "apk" do repositório público:
// ao publicar uma versão nova lá, o site passa a entregar a nova sem precisar de deploy.
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { appSettings } from './db.js';
import { log } from './util.js';

const RAW = 'https://raw.githubusercontent.com/correiathiago850-cpu/Wapptv-painel/apk';
let cache = { at: 0, info: null };

export const apkOn = () => appSettings().apk_download !== false;

/** Versão publicada: { version, file, size, date, android, notes[] } ou null. */
export async function apkInfo() {
  if (cache.info && Date.now() - cache.at < 10 * 60_000) return cache.info;
  try {
    const r = await fetch(`${RAW}/versao.json`, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const v = await r.json();
    if (!/^wapptv-[\d.]+\.apk$/.test(v.file || '')) throw new Error('dados da versão inválidos');
    cache = { at: Date.now(), info: v };
  } catch (e) { log('Versão do aplicativo não carregou:', e.message); if (cache.info) cache.at = Date.now() - 9 * 60_000; }
  return cache.info;
}

/** Entrega o APK pelo próprio site, aceitando continuar um download interrompido.
 *  [tv]: versão de TV em teste (ramificação "apk-tv"), em wapptv.tv/tv. Não aparece no site. */
export async function serveApk(req, res, tv = false) {
  const away = (to) => { res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' }); res.end(); };
  if (!tv && !apkOn()) return away('/baixar/'); // a chave do painel vale só para o app de celular
  const v = tv ? { file: 'wapptv-tv.apk' } : await apkInfo();
  if (!v) return away('/baixar/?erro=1');
  const range = /^bytes=\d*-\d*$/.test(req.headers.range || '') ? { Range: req.headers.range } : {};
  const ctl = new AbortController();
  res.on('close', () => ctl.abort());
  const wait = setTimeout(() => ctl.abort(), 20_000);
  let r;
  try {
    r = await fetch(`${tv ? RAW.replace(/apk$/, 'apk-tv') : RAW}/${v.file}`, { headers: { ...range, 'Accept-Encoding': 'identity' }, signal: ctl.signal });
    if (r.status !== 200 && r.status !== 206) throw new Error(`HTTP ${r.status}`);
  } catch (e) { clearTimeout(wait); log('Download do aplicativo falhou:', e.message); return res.destroyed ? undefined : away('/baixar/?erro=1'); }
  clearTimeout(wait);
  const h = { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Disposition': `attachment; filename="${v.file}"`, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' };
  for (const k of ['content-length', 'content-range', 'etag']) if (r.headers.get(k) && !(k === 'content-length' && r.headers.get('content-encoding'))) h[k] = r.headers.get(k);
  res.writeHead(r.status, h);
  if (req.method === 'HEAD') { ctl.abort(); return res.end(); }
  await pipeline(Readable.fromWeb(r.body), res).catch(() => res.destroy());
}
