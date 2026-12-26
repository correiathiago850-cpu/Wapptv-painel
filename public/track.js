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
  function hit() {
    try { fetch('/api/portal/hit?v=' + encodeURIComponent(v) + '&p=' + encodeURIComponent(p), { cache: 'no-store', keepalive: true }); } catch (e) { /* ignora */ }
  }
  hit();
  setInterval(function () { if (document.visibilityState === 'visible') hit(); }, 60000);
})();
// Link de indicação aberto em qualquer página: guarda o código para o checkout (ver assets/ref.js).
(function () {
  try {
    var c = (new URLSearchParams(location.search).get('ref') || '').trim().toUpperCase();
    if (/^[A-Z0-9_-]{3,20}$/.test(c) && location.pathname.indexOf('/renovar') !== 0 && location.pathname.indexOf('/retorno') < 0) localStorage.setItem('wtv_ref', JSON.stringify({ code: c, at: Date.now() }));
  } catch (e) { /* ignora */ }
})();
