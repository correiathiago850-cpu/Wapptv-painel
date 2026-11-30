// Registra o service worker (necessário para instalar como app e gerar o APK via PWA/TWA).
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
