// Contador de visitas da Wapp TV — anônimo e leve. Gera uma marca aleatória por
// navegador (só para não contar a mesma pessoa várias vezes) e avisa o servidor
// a cada carregamento e enquanto a aba fica aberta (para o "online agora").
(function () {
  var v;
  try {
    v = localStorage.getItem('wtv_v');
    if (!v) { v = Date.now().toString(36) + Math.random().toString(36).slice(2, 8); localStorage.setItem('wtv_v', v); }
  } catch (e) { v = Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  var p = location.pathname || '/';
  // Abriu pelo aplicativo do celular: guarda a marca por 7 dias para o pedido (app-sales.js).
  var doApp = /[?&]app=1(&|$)/.test(location.search);
  if (doApp) document.cookie = 'wtvapp=1; Path=/; Max-Age=604800; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
  // De onde a pessoa veio (só na primeira vez) e até onde ela foi, para o funil do painel.
  function origem() {
    var q = new URLSearchParams(location.search); var h = '';
    try { h = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, '') : ''; } catch (e) { h = ''; }
    if (doApp) return 'App do celular';
    if (q.get('em') || q.get('o')) return 'E-mail';
    if (q.get('ref')) return 'Indicação';
    if (q.get('gclid') || q.get('gbraid') || q.get('wbraid')) return 'Google (anúncio)';
    if (q.get('utm_source')) return q.get('utm_source').slice(0, 30);
    if (!h || h === location.hostname || /wapptv\.tv$/.test(h)) return 'Direto';
    var m = [[/google\./, 'Google (busca)'], [/instagram/, 'Instagram'], [/facebook|fb\./, 'Facebook'], [/whatsapp|wa\.me/, 'WhatsApp'], [/youtu/, 'YouTube'], [/tiktok/, 'TikTok'], [/bing\./, 'Bing']];
    for (var i = 0; i < m.length; i++) if (m[i][0].test(h)) return m[i][1];
    return h.slice(0, 30);
  }
  var src; try { src = localStorage.getItem('wtv_src'); if (!src || doApp) { src = origem(); localStorage.setItem('wtv_src', src); } } catch (e) { src = 'Direto'; }
  window.wtvV = v;
  window.wtvStep = function (step, d) {
    try { return fetch('/api/portal/checkout/step', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' }, body: JSON.stringify(Object.assign({ v: v, s: src, step: step }, d || {})) }).catch(function () {}); } catch (e) { /* ignora */ }
  };
  // Em quais botões a pessoa clicou (só o nome do botão; nunca o que ela digita).
  var site = p === '/' || p.indexOf('/checkout') === 0 || p.indexOf('/baixar') === 0;
  // Foi para a Google Play: conta por lugar (no portal, só este botão é contado).
  var lugar = function (b) { return p === '/' ? (b.id === 'playCta' ? 'topo do site' : 'como instalar no celular') : p.indexOf('/checkout') === 0 ? 'depois do teste ou da compra' : p.indexOf('/baixar') === 0 ? 'página de baixar' : 'portal do cliente'; };
  if (site || p.indexOf('/area-cliente') === 0) document.addEventListener('click', function (e) {
    try {
      var b = e.isTrusted && e.target && e.target.closest ? e.target.closest('a,button,[role="button"],summary,.pay') : null;
      if (!b) return;
      var loja = /^https:\/\/play\.google\.com\/store/.test(b.href || '');
      if (!site && !loja) return;
      var name = (b.getAttribute('aria-label') || b.innerText || b.getAttribute('title') || (b.querySelector('img') || {}).alt || '').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (loja) name = 'Google Play: ' + lugar(b);
      if (!name) return;
      var plan = b.closest('.plan'); var h = plan && plan.querySelector('h3');
      if (h) name += ' (' + h.innerText.trim().slice(0, 30) + ')';
      fetch('/api/portal/click', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' }, body: JSON.stringify({ v: v, p: p, b: name }) }).catch(function () {});
    } catch (x) { /* ignora */ }
  }, true);
  var first = p === '/' || p.indexOf('/checkout') === 0 && p.indexOf('retorno') < 0 || p.indexOf('/baixar') === 0;
  function hit(aberta) {
    var e = first ? '&e=1&s=' + encodeURIComponent(src) : aberta ? '&b=1' : ''; first = false;
    try { fetch('/api/portal/hit?v=' + encodeURIComponent(v) + '&p=' + encodeURIComponent(p) + e, { cache: 'no-store', keepalive: true }); } catch (e) { /* ignora */ }
  }
  hit();
  setInterval(function () { if (document.visibilityState === 'visible') hit(1); }, 60000);
})();
// Link de indicação aberto em qualquer página: guarda o código para o checkout (ver assets/ref.js).
(function () {
  try {
    var c = (new URLSearchParams(location.search).get('ref') || '').trim().toUpperCase();
    if (/^[A-Z0-9_-]{3,20}$/.test(c) && location.pathname.indexOf('/renovar') !== 0 && location.pathname.indexOf('/retorno') < 0) localStorage.setItem('wtv_ref', JSON.stringify({ code: c, at: Date.now() }));
  } catch (e) { /* ignora */ }
})();
