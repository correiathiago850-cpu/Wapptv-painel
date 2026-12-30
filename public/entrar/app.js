// Entra com o link do e-mail e segue para a página certa. Se o link venceu, a página
// de destino pede usuário e senha normalmente.
const q = new URLSearchParams(location.search);
// Pagamento: cupom, plano, indicação e marca do e-mail seguem para o checkout.
const extra = ['cupom', 'plan', 'ref', 'em'].filter((k) => q.get(k)).map((k) => `&${k}=${encodeURIComponent(q.get(k))}`).join('');
let go = { tv: '/area-cliente/#/aplicativos', ativar: `/checkout/?ativar=1${extra}` }[q.get('v')] || '/area-cliente/#/';
const t = q.get('t');
history.replaceState(null, '', '/entrar/'); // não deixa o link no histórico
try {
  const r = !t ? null : await fetch('/api/portal/auth/link', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' }, body: JSON.stringify({ t }), signal: AbortSignal.timeout?.(12000) });
  const d = r ? await r.json() : {};
  if (d.denied) go = q.get('v') === 'ativar' ? `/checkout/?acesso=${encodeURIComponent(d.pay)}${extra}` : '/area-cliente/?novo=1';
} catch { /* segue mesmo assim */ }
location.replace(go);
