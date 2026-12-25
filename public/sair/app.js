const $ = (id) => document.getElementById(id); let off = false;
$('b').onclick = async () => {
  $('b').disabled = true;
  try {
    const t = encodeURIComponent(new URLSearchParams(location.search).get('t') || '');
    const r = await fetch(`/api/portal/email-unsubscribe?t=${t}${off ? '&voltar=1' : ''}`, { method: 'POST', headers: { 'x-requested-with': 'fetch' } });
    if (!r.ok) throw new Error('Link inválido. Responda ao e-mail que retiramos você da lista.');
    off = !off;
    $('t').textContent = off ? 'Pronto, você saiu da lista' : 'Você voltou a receber'; $('p').textContent = off ? 'Não vamos mais enviar promoções para este e-mail.' : 'As próximas ofertas chegam normalmente.';
    $('b').textContent = off ? 'Foi engano, quero voltar' : 'Não quero mais receber';
  } catch (e) { $('p').textContent = e.message; }
  $('b').disabled = false;
};
