// Avaliação de quem já é cliente (link pessoal do portal ou do e-mail).
const card = document.getElementById('card'); const t = new URLSearchParams(location.search).get('t') || '';
function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k === 'onclick') n.onclick = v; else if (v != null) n.setAttribute(k, v); }
  n.append(...kids.flat().filter((x) => x != null)); return n;
}
const WORDS = ['', 'Muito ruim', 'Ruim', 'Regular', 'Bom', 'Muito bom'];
const err = el('p', { class: 'err', role: 'alert' });
const r = await fetch(`/api/portal/review?t=${encodeURIComponent(t)}`).catch(() => null); const d = await r?.json().catch(() => null);
if (!r?.ok) card.replaceChildren(el('h1', {}, 'Link indisponível'), el('p', { class: 'sub' }, d?.error?.message || d?.message || 'Abra a avaliação pelo Portal do Cliente.'), el('button', { onclick: () => { location.href = '/area-cliente/'; } }, 'Portal do Cliente'));
else {
  let stars = d.mine?.stars || 0;
  const word = el('p', { class: 'word', 'aria-live': 'polite' });
  const bs = [1, 2, 3, 4, 5].map((n) => el('button', { type: 'button', 'aria-label': `${n} estrela${n > 1 ? 's' : ''}`, onclick: () => { stars = n; err.textContent = ''; draw(); } }, '★'));
  const draw = () => { bs.forEach((b, i) => { b.className = i < stars ? 'on' : ''; b.setAttribute('aria-pressed', String(i + 1 === stars)); }); word.textContent = WORDS[stars] || 'Toque nas estrelas'; };
  const text = el('textarea', { id: 'txt', maxlength: d.max, placeholder: 'Ex.: Foi fácil instalar na TV.' }); text.value = d.mine?.text || '';
  const cnt = el('div', { class: 'cnt' }); const count = () => { cnt.textContent = `${text.value.length}/${d.max}`; }; text.addEventListener('input', count);
  const cb = el('input', { type: 'checkbox' }); cb.checked = Boolean(d.mine?.showName);
  const go = el('button', { type: 'button' }, d.mine ? 'Atualizar avaliação' : 'Enviar avaliação');
  go.onclick = async () => {
    err.textContent = ''; if (!stars) { err.textContent = 'Escolha de 1 a 5 estrelas.'; return; }
    go.disabled = true;
    try {
      const x = await fetch('/api/portal/review', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'fetch' }, body: JSON.stringify({ t, stars, text: text.value, showName: cb.checked }) });
      const j = await x.json().catch(() => ({})); if (!x.ok) throw new Error(j.error?.message || j.message || 'Não foi possível enviar.');
      card.replaceChildren(el('div', { class: 'ok' }, el('div', { class: 'big' }, '💚'), el('h1', {}, 'Obrigado pela avaliação!'), el('p', { class: 'sub' }, stars <= 3 ? 'Sentimos muito que não tenha sido melhor. Vamos ler com atenção. Se quiser, abra um chamado no portal para a gente resolver.' : 'Sua opinião ajuda outras pessoas a escolher.')), el('button', { type: 'button', onclick: () => { location.href = '/area-cliente/'; } }, 'Portal do Cliente'));
    } catch (e) { err.textContent = e.message; go.disabled = false; }
  };
  card.replaceChildren(el('h1', {}, d.name ? `${d.name}, o que está achando da Wapp TV?` : 'O que está achando da Wapp TV?'), el('p', { class: 'sub' }, 'Leva menos de 1 minuto.'),
    el('div', { class: 'stars', role: 'group', 'aria-label': 'Sua nota' }, bs), word, el('label', { class: 't', for: 'txt' }, 'Comentário (se quiser)'), text, cnt,
    el('label', { class: 'chk' }, cb, el('span', {}, 'Pode mostrar meu primeiro nome')), err, go, el('p', { class: 'note' }, 'Seu comentário pode aparecer no site, sem seu contato.'));
  draw(); count();
}
