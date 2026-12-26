// Capa do site: o carrossel do topo de wapptv.tv. Nada muda no site até tocar em "Publicar".
import { h, icon, toast, confirmModal, fmtDateTime } from '../ui.js';
import { get, post, put } from '../api.js';

const url = (id) => (id ? `/site-img/${id}` : '');
const AGES = [['L', 'Livre'], ['10', '10 anos'], ['12', '12 anos'], ['14', '14 anos'], ['16', '16 anos'], ['18', '18 anos']];

/** Reduz a foto no próprio celular e envia. Devolve o id. */
async function upload(file, maxW, maxH) {
  const src = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => no(new Error('Não consegui ler o arquivo.')); r.readAsDataURL(file); });
  {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Não consegui abrir esta imagem. Use JPG, PNG ou WebP.')); i.src = src; });
    if (!img.naturalWidth) throw new Error('Não consegui abrir esta imagem.');
    let data = '';
    for (const k of [1, 0.75, 0.55]) {
      const s = Math.min(1, maxW / img.naturalWidth, maxH / img.naturalHeight) * k;
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      data = c.toDataURL('image/webp', 0.84); // sem WebP o navegador devolve PNG (mantém fundo transparente)
      if (data.length < 1_400_000) break;
    }
    return (await post('/site-images', { data })).id;
  }
}

export async function renderSiteCover() {
  let d = await get('/site-cover');
  let slides = d.slides.map((s) => ({ ...s })); let dirty = false; let openAt = -1;
  const list = h('div', { class: 'form-grid' });
  const state = h('span', { class: 'muted' });
  const publish = h('button', { class: 'btn btn-primary', type: 'button', onclick: save }, 'Publicar no site');
  const touch = () => { dirty = true; paintState(); };
  function paintState() {
    publish.disabled = !dirty;
    state.textContent = dirty ? 'Há mudanças que ainda não foram para o site.' : d.custom ? `Publicada em ${fmtDateTime(d.at)}` : 'O site está com a capa original.';
  }
  const field = (label, el, hint) => h('div', { class: 'field' }, h('label', {}, label, el), hint ? h('span', { class: 'hint' }, hint) : null);

  function editor(s) {
    const prev = h('div', { class: 'cover-prev', 'aria-label': 'Como fica no celular' });
    const paint = () => prev.replaceChildren(...[
      s.image ? h('img', { src: url(s.image), alt: '', style: `object-position:${s.pos}` }) : null, h('div', { class: 'sh' }),
      h('div', { class: 'in' }, s.kind ? h('span', { class: 'tg' }, s.kind) : null, s.titleImage ? h('img', { src: url(s.titleImage), alt: '' }) : h('span', { class: 'tt' }, s.title || 'Título'),
        s.desc ? h('div', {}, s.desc) : null, h('div', { style: 'margin-top:4px;font-weight:600' }, [s.age, s.meta].filter(Boolean).join(' · '))),
    ].filter(Boolean));
    const text = (key, max, ph, multi) => { const el = h(multi ? 'textarea' : 'input', { class: 'input', maxlength: max, placeholder: ph }); el.value = s[key] || ''; el.addEventListener('input', () => { s[key] = el.value; touch(); paint(); }); return el; };
    const pick = (key, opts) => { const el = h('select', { class: 'input' }, opts.map(([v, l]) => h('option', { value: v }, l))); el.value = s[key]; el.onchange = () => { s[key] = el.value; touch(); paint(); }; return el; };
    const photo = (key, label, hint, w, hh, removable) => {
      const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
      const btn = h('button', { class: 'btn btn-sm', type: 'button', onclick: () => file.click() }, label);
      const del = removable ? h('button', { class: 'btn btn-sm', type: 'button', hidden: !s[key], onclick: () => { s[key] = ''; del.hidden = true; touch(); paint(); } }, 'Tirar') : null;
      file.onchange = async () => {
        const f = file.files[0]; if (!f) return;
        btn.disabled = true; btn.textContent = 'Enviando…';
        try { s[key] = await upload(f, w, hh); if (del) del.hidden = false; touch(); paint(); } catch (e) { toast(e.message, 'err'); }
        btn.disabled = false; btn.textContent = label; file.value = '';
      };
      return h('div', { class: 'field' }, h('div', { class: 'btn-row' }, btn, del), h('span', { class: 'hint' }, hint), file);
    };
    paint();
    return h('div', { class: 'form-grid', style: 'margin-top:14px' },
      h('div', {}, prev, h('span', { class: 'hint' }, 'Como fica no celular (aproximado).')),
      photo('image', 'Trocar foto de fundo', 'Melhor deitada, com 1600 x 900 ou mais. O sistema reduz sozinho.', 1600, 1600),
      field('Parte da foto que aparece no celular', pick('pos', [['left', 'Lado esquerdo'], ['center', 'Meio'], ['right', 'Lado direito']])),
      photo('titleImage', 'Trocar logo do título', 'Opcional: PNG sem fundo, com o nome do filme ou série. Sem logo, aparece o título escrito.', 900, 500, true),
      field('Título', text('title', 60, 'Ex.: Nova temporada'), 'Aparece na miniatura e no lugar da logo, quando não há logo.'),
      field('Etiqueta', text('kind', 30, 'Ex.: Série, Filme, Esportes')),
      field('Descrição', text('desc', 240, 'Uma ou duas frases curtas', true)),
      field('Detalhes', text('meta', 80, 'Ex.: 2026 · Ação · 2 temporadas')),
      field('Classificação', pick('age', AGES)));
  }

  function paint() {
    list.replaceChildren(...slides.map((s, i) => {
      const move = (to) => { slides.splice(to, 0, slides.splice(i, 1)[0]); if (openAt === i) openAt = to; else openAt = -1; touch(); paint(); };
      return h('section', { class: 'panel panel-pad', style: s.on ? null : 'opacity:.65' },
        h('div', { class: 'cover-item' }, h('img', { src: url(s.image) || '/icon.svg', alt: '' }),
          h('div', {}, h('strong', {}, `${i + 1}. ${s.title || 'Sem título'}`), h('div', { class: 'muted', style: 'font-size:.85rem' }, [s.on ? s.kind : 'Escondido do site', s.on ? s.meta : ''].filter(Boolean).join(' · ')))),
        h('div', { class: 'btn-row', style: 'margin-top:10px' },
          h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => { openAt = openAt === i ? -1 : i; paint(); } }, openAt === i ? 'Fechar' : 'Editar'),
          h('button', { class: 'btn btn-sm', type: 'button', disabled: i === 0, 'aria-label': `Subir destaque ${i + 1}`, onclick: () => move(i - 1) }, '↑'),
          h('button', { class: 'btn btn-sm', type: 'button', disabled: i === slides.length - 1, 'aria-label': `Descer destaque ${i + 1}`, onclick: () => move(i + 1) }, '↓'),
          h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { s.on = !s.on; touch(); paint(); } }, s.on ? 'Esconder' : 'Mostrar'),
          h('button', { class: 'btn btn-sm btn-danger', type: 'button', 'aria-label': `Remover destaque ${i + 1}`, onclick: async () => { if (!(await confirmModal('Remover destaque', `Tirar "${s.title || 'este destaque'}" da capa? Ele só sai do site quando você publicar.`, { confirmLabel: 'Remover', danger: true }))) return; slides.splice(i, 1); openAt = -1; touch(); paint(); } }, icon('trash', 16))),
        openAt === i ? editor(s) : null);
    }));
  }
  const add = () => { if (slides.length >= 12) return toast('Use no máximo 12 destaques.', 'err'); slides.unshift({ kind: 'Série', title: '', desc: '', meta: '', age: 'L', pos: 'center', on: true, image: '', titleImage: '' }); openAt = 0; touch(); paint(); list.firstChild.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  async function save() {
    const bad = slides.findIndex((s) => !s.image || !s.title.trim());
    if (bad >= 0) { openAt = bad; paint(); list.children[bad].scrollIntoView({ behavior: 'smooth' }); return toast(`Destaque ${bad + 1}: falta ${slides[bad].image ? 'o título' : 'a foto de fundo'}.`, 'err'); }
    publish.disabled = true; publish.textContent = 'Publicando…';
    try { d = await put('/site-cover', { slides }); slides = d.slides.map((s) => ({ ...s })); dirty = false; openAt = -1; paint(); toast('Capa publicada no site.', 'ok'); } catch (e) { toast(e.message, 'err'); }
    publish.textContent = 'Publicar no site'; paintState();
  }
  const reset = async () => {
    if (!(await confirmModal('Voltar para a capa original', 'As mudanças feitas aqui serão apagadas e o site volta para a primeira capa.', { confirmLabel: 'Voltar', danger: true }))) return;
    try { d = await post('/site-cover/reset', {}); slides = d.slides.map((s) => ({ ...s })); dirty = false; openAt = -1; paint(); paintState(); toast('O site voltou para a capa original.', 'ok'); } catch (e) { toast(e.message, 'err'); }
  };
  // Fechar a página com mudanças não publicadas: o navegador pergunta antes.
  const guard = (e) => { if (!root.isConnected) return window.removeEventListener('beforeunload', guard); if (dirty) e.preventDefault(); };
  window.addEventListener('beforeunload', guard);
  paint(); paintState();
  const root = h('div', { class: 'form-grid' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Capa do site'), h('p', { class: 'muted' }, 'Os destaques que passam no topo de wapptv.tv, nesta ordem.'))),
    h('section', { class: 'panel panel-pad' }, state, h('div', { class: 'btn-row', style: 'margin-top:10px' }, publish,
      h('button', { class: 'btn', type: 'button', onclick: add }, icon('plus', 18), 'Novo destaque'),
      h('a', { class: 'btn', href: '/', target: '_blank', rel: 'noopener' }, 'Ver o site'))),
    list,
    h('div', { class: 'btn-row' }, h('button', { class: 'btn btn-sm', type: 'button', onclick: reset }, 'Voltar para a capa original')));
  return root;
}
