// Página "Baixar o aplicativo": mostra a versão e adapta o botão ao aparelho.
const $ = (id) => document.getElementById(id);
const ua = navigator.userAgent;
const isAndroid = /Android/i.test(ua);
const isApple = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
// Navegador de dentro do Instagram, Facebook etc.: costuma bloquear downloads.
const inApp = isAndroid && /Instagram|FBAN|FBAV|FB_IAB|TikTok|musical_ly|; wv\)/i.test(ua);

function box(title, ...parts) {
  const b = document.createElement('b'); b.textContent = title;
  $('msg').replaceChildren(b, ...parts.map((t) => { if (typeof t !== 'string') return t; const p = document.createElement('p'); p.textContent = t; return p; }));
  $('msg').hidden = false;
}
const link = (text, href) => { const a = document.createElement('a'); a.className = 'btn sec'; a.href = href; a.textContent = text; return a; };

if (new URLSearchParams(location.search).get('erro')) box('O download não começou', 'Espere um minuto e toque em Instalar de novo.');
if (isApple) {
  $('get').hidden = true; $('under').hidden = true;
  box('Este aplicativo é para Android', 'No iPhone e no iPad, veja no portal do cliente como assistir.', link('Abrir o portal do cliente', '/area-cliente/#/aplicativos'));
} else if (!isAndroid) {
  $('get').textContent = 'Baixar para Android';
  $('under').textContent = 'No celular, abra wapptv.tv/baixar para instalar direto.';
} else if (inApp) {
  $('get').textContent = 'Abrir no Chrome para instalar';
  $('get').href = `intent://${location.host}/baixar/#Intent;scheme=https;package=com.android.chrome;end`;
  $('under').textContent = 'Este navegador não deixa baixar aplicativos.';
}

$('get').addEventListener('click', () => {
  if (inApp) return;
  let v = ''; try { v = localStorage.getItem('wtv_v') || ''; } catch { /* ignora */ }
  fetch(`/api/portal/hit?v=${encodeURIComponent(v)}&p=/baixar/instalar`, { keepalive: true }).catch(() => {});
  const ol = document.createElement('ol');
  for (const t of ['Espere terminar (cerca de 30 MB).', 'Abra o arquivo na notificação ou em Downloads.', 'Se o Android pedir, permita instalar por este navegador.', 'Toque em Instalar e entre com seu usuário e senha.']) { const li = document.createElement('li'); li.textContent = t; ol.append(li); }
  setTimeout(() => { box('Download iniciado', ol); $('msg').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, 400);
});

fetch('/api/portal/app-android').then((r) => r.json()).then((v) => {
  if (!v.enabled) { // já está na loja (ou o download foi desligado no painel)
    $('get').hidden = !v.playstoreUrl;
    if (v.playstoreUrl) { $('get').href = v.playstoreUrl; $('get').textContent = 'Abrir na Google Play'; }
    $('under').textContent = v.playstoreUrl ? 'O aplicativo agora está na loja.' : 'O download está indisponível no momento.';
    return;
  }
  if (!v.version) return;
  $('ver').textContent = v.version; $('verl').textContent = 'versão';
  $('size').textContent = `${Math.round(v.size / 1048576)} MB`;
  $('date').textContent = new Date(`${v.date}T12:00:00`).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  if (v.android) $('and').textContent = v.android;
  if (v.notes?.length) { $('notes').replaceChildren(...v.notes.map((t) => { const li = document.createElement('li'); li.textContent = t; return li; })); $('news').hidden = false; }
}).catch(() => {});

$('back').addEventListener('click', (e) => { if (history.length > 1 && document.referrer.startsWith(location.origin)) { e.preventDefault(); history.back(); } });
$('shots').addEventListener('click', (e) => { const i = e.target.closest('button')?.querySelector('img'); if (!i) return; const z = $('zoom'); z.firstChild.src = i.src; z.firstChild.alt = i.alt; z.showModal(); });
$('zoom').addEventListener('click', () => $('zoom').close());
