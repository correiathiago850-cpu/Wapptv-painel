// Entra com o link do e-mail e segue para a página certa. Se o link venceu, a página
// de destino pede usuário e senha normalmente.
const q = new URLSearchParams(location.search);
const go = { tv: '/area-cliente/#/aplicativos', ativar: '/checkout/?ativar=1' }[q.get('v')] || '/area-cliente/#/';
const t = q.get('t');
history.replaceState(null, '', '/entrar/'); // não deixa o link no histórico
try {
  if (t) await fetch('/api/portal/auth/link', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' }, body: JSON.stringify({ t }), signal: AbortSignal.timeout?.(12000) });
} catch { /* segue mesmo assim */ }
location.replace(go);
