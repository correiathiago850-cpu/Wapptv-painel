// Código de quem indicou: vem no link (?ref=) e fica guardado neste aparelho por 30 dias,
// para continuar valendo mesmo se a pessoa testar hoje e assinar depois. Dá para trocar no checkout.
const KEY = 'wtv_ref'; const DAYS = 30;
const clean = (v) => { const c = String(v || '').trim().toUpperCase(); return /^[A-Z0-9_-]{3,20}$/.test(c) ? c : ''; };
export function setRef(code) {
  const c = clean(code);
  try { if (c) localStorage.setItem(KEY, JSON.stringify({ code: c, at: Date.now() })); else localStorage.removeItem(KEY); } catch { /* navegador sem armazenamento */ }
  return c;
}
let current = clean(new URLSearchParams(location.search).get('ref'));
if (current) setRef(current);
else try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && Date.now() - s.at < DAYS * 86400000) current = clean(s.code); else if (s) localStorage.removeItem(KEY); } catch { /* sem código */ }
export const getRef = () => current;
export const changeRef = (code) => { current = setRef(code); return current; };
