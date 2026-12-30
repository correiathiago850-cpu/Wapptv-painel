// WhatsApp Business: no Android, o link comum (wa.me) abre o WhatsApp normal. Aqui os botões do
// painel passam a pedir o aplicativo Business. Sem ele instalado, abre o link comum.
// A escolha fica guardada neste aparelho (Configurações → WhatsApp dos botões).
const KEY = 'wa_app';
export const isAndroid = /Android/i.test(navigator.userAgent);
export function waBusiness() { try { return localStorage.getItem(KEY) !== 'normal'; } catch { return true; } }
export function setWaBusiness(on) { try { localStorage.setItem(KEY, on ? 'business' : 'normal'); } catch { /* sem armazenamento: fica no padrão */ } }

/** Endereço que abre o Business (null = usar o link comum). */
export function businessUrl(href) {
  if (!isAndroid || !waBusiness()) return null;
  let u; try { u = new URL(href); } catch { return null; }
  const phone = u.pathname.replace(/\D/g, '');
  const text = u.searchParams.get('text');
  if (u.hostname !== 'wa.me' || (!phone && !text)) return null; // sem número: o WhatsApp pergunta para quem enviar
  return `intent://send?${[phone && `phone=${phone}`, text && `text=${encodeURIComponent(text)}`].filter(Boolean).join('&')}#Intent;scheme=whatsapp;package=com.whatsapp.w4b;S.browser_fallback_url=${encodeURIComponent(href)};end`;
}

/** Para botões que não são link. */
export function openWa(href) {
  const b = businessUrl(href);
  if (b) window.location.href = b; else window.open(href, '_blank', 'noopener');
}

/** Todo link wa.me do painel passa por aqui, inclusive os que forem criados depois. */
document.addEventListener('click', (e) => {
  const a = e.target instanceof Element ? e.target.closest('a[href^="https://wa.me/"]') : null;
  const b = a && businessUrl(a.href);
  if (!b || e.defaultPrevented) return;
  e.preventDefault(); window.location.href = b;
});
