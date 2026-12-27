
  const qs = new URLSearchParams(location.search);
  const ref = qs.get('ref');
  const st = qs.get('st'); // ok | pendente | erro (das back_urls)
  const paymentId = qs.get('payment_id') || qs.get('collection_id') || '';
  const card = document.getElementById('card');
  const money = (c) => 'R$ ' + ((c||0)/100).toFixed(2).replace('.', ',');

  function render(html){ card.innerHTML = html; }
  function ico(kind, path){ return `<div class="ico ${kind}"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">${path}</svg></div>`; }
  const CHECK = '<path d="M20 6 9 17l-5-5"/>', CLOCK = '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', X = '<path d="M18 6 6 18M6 6l12 12"/>';

  function showPaid(d){
    try { localStorage.removeItem('wtv_ref'); } catch { /* código de indicação já usado */ }
    const isNew = d.type === 'new';
    // Compra nova no cartão: usa a MESMA tela de "acesso liberado" do Pix e do teste
    // (ativar na TV, portal já logado, lojas e ajuda), que fica salva por 24 horas.
    if (isNew && !d.test && d.credentials && d.credentials.username) {
      try {
        localStorage.setItem('wapptv_acesso_liberado', JSON.stringify({ credentials: d.credentials, type: 'new', ref: ref || '', at: Date.now() }));
        location.replace('/checkout/');
        return;
      } catch { /* sem armazenamento: mostra aqui mesmo */ }
    }
    let creds = '';
    if (d.credentials && d.credentials.username){
      creds = `<div class="creds">
        <div class="row"><span class="lbl">Usuário</span><span class="val" id="u">${d.credentials.username}</span><button class="copy" data-cp="u">copiar</button></div>
        <div class="row"><span class="lbl">Senha</span><span class="val" id="p">${d.credentials.password||''}</span><button class="copy" data-cp="p">copiar</button></div>
      </div>`;
    }
    const testNote = d.test ? '<div class="note test">Pagamento de teste: nenhuma cobrança real e a conta é simulada (modo teste do Mercado Pago).</div>' : '';
    render(`${ico('ok', CHECK)}
      <h1>${isNew ? 'Assinatura confirmada! 🎉' : 'Renovação confirmada! 🎉'}</h1>
      <p>${isNew ? 'Sua conta está pronta. Guarde seus dados de acesso:' : 'Seu acesso foi renovado com sucesso.'}</p>
      ${creds}
      ${isNew && d.credentials ? '<p style="font-size:.86rem">Use esse usuário e senha no app e no portal.</p>' : ''}
      <a class="btn" href="/area-cliente/">Entrar no portal</a>
      ${testNote}`);
  }
  function showPending(){
    render(`${ico('wait', CLOCK)}
      <h1>Pagamento em processamento</h1>
      <p>Assim que o Mercado Pago confirmar, seu acesso é liberado automaticamente. Se pagou por PIX, costuma ser em segundos; por boleto, pode levar mais tempo.</p>
      <a class="btn ghost" href="/area-cliente/">Ir para o portal</a>
      <div class="note info">Você pode fechar esta tela. Quando o pagamento cair, é só entrar no portal com seus dados.</div>`);
  }
  function showManual(d){
    render(`${ico('ok', CHECK)}
      <h1>Pagamento aprovado!</h1>
      <p>Recebemos seu pagamento. Sua conta será liberada em instantes${d.note ? '' : ''}. Se precisar, fale com o suporte.</p>
      <a class="btn ghost" href="/area-cliente/">Ir para o portal</a>`);
  }
  function showFail(){
    render(`${ico('err', X)}
      <h1>Pagamento não concluído</h1>
      <p>O pagamento não foi aprovado ou foi cancelado. Você pode tentar de novo.</p>
      <a class="btn" href="/checkout/">Tentar de novo</a>`);
  }
  window.cp = (id) => { const t = document.getElementById(id)?.textContent || ''; navigator.clipboard?.writeText(t).then(()=>{}, ()=>{}); };

  if (!ref) { showFail(); }
  else if (st === 'erro') { showFail(); }
  else {
    let tries = 0;
    const poll = async () => {
      tries++;
      try {
        const u = `/api/portal/checkout/order/${encodeURIComponent(ref)}?t=${Date.now()}` + (paymentId ? `&payment_id=${encodeURIComponent(paymentId)}` : '');
        const d = await fetch(u, { cache: 'no-store' }).then((x) => x.json());
        if (d.paid) { showPaid(d); return; }
        if (d.status === 'manual' || d.status === 'error') { showManual(d); return; }
      } catch {}
      if (tries >= 20) { showPending(); return; } // ~40s
      setTimeout(poll, 2000);
    };
    poll();
  }

document.addEventListener('click', (e) => { const b = e.target.closest('[data-cp]'); if (b) { window.cp(b.dataset.cp); b.textContent = 'copiado'; } });
