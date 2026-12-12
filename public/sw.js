// Service worker mínimo: guarda só os arquivos fixos da tela para abrir rápido.
// NUNCA guarda respostas de /api/ (dados da conta e sessão).
const CACHE = 'portal-v22';
const SHELL = ['/area-cliente/', '/css/app.css', '/portal/js/app.js', '/portal/js/api.js', '/portal/js/ui.js', '/portal/js/icons.js', '/icon.svg', '/manifest.webmanifest'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  // NUNCA intercepta /api, /admin NEM /checkout — o checkout precisa ser sempre direto (sem cache).
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.startsWith('/admin') || u.pathname.startsWith('/checkout')) return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
