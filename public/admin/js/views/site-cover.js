// Editar site: capa, streamings, canais, categorias, prints, logo e contato de wapptv.tv.
// Nada muda no site até tocar em "Publicar no site".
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

const TABS = [['capa', 'Capa'], ['streamings', 'Streamings'], ['canais', 'Canais'], ['categorias', 'Categorias'], ['prints', 'Prints do app'], ['geral', 'Logo e contato']];
const PART = { capa: 'slides', streamings: 'vitA', canais: 'vitB', categorias: 'cats', prints: 'prints', geral: 'geral' };
const clone = (x) => JSON.parse(JSON.stringify(x));

export async function renderSiteCover() {
  let d = await get('/site-cover');
  const parts = Object.values(PART);
  const w = Object.fromEntries(parts.map((k) => [k, clone(d[k])])); // cópia em edição
  const dirty = new Set(); let tab = 'capa'; let openAt = -1;
  const list = h('div', { class: 'form-grid' });
  const state = h('span', { class: 'muted' });
  const publish = h('button', { class: 'btn btn-primary', type: 'button', onclick: save }, 'Publicar no site');
  const addBtn = h('button', { class: 'btn', type: 'button', onclick: () => add() });
  const resetBtn = h('button', { class: 'btn btn-sm', type: 'button', onclick: () => reset() }, 'Voltar esta parte para a original');
  const touch = () => { dirty.add(PART[tab]); paintState(); };
  const nameOf = (part) => TABS.find(([k]) => PART[k] === part)[1];
  function paintState() {
    publish.disabled = !dirty.size;
    state.textContent = dirty.size ? `Ainda não foi para o site: ${[...dirty].map(nameOf).join(', ')}.` : d.at ? `Última publicação: ${fmtDateTime(d.at)}` : 'O site está como veio de fábrica.';
  }
  const field = (label, el, hint) => h('div', { class: 'field' }, h('label', {}, label, el), hint ? h('span', { class: 'hint' }, hint) : null);

  function photoField(obj, key, label, hint, wd, hh, removable, after) {
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
    const btn = h('button', { class: 'btn btn-sm', type: 'button', onclick: () => file.click() }, label);
    const del = removable ? h('button', { class: 'btn btn-sm', type: 'button', hidden: !obj[key], onclick: () => { obj[key] = ''; del.hidden = true; touch(); after(); } }, 'Tirar') : null;
    file.onchange = async () => {
      const f = file.files[0]; if (!f) return;
      btn.disabled = true; btn.textContent = 'Enviando…';
      try { obj[key] = await upload(f, wd, hh); if (del) del.hidden = false; touch(); after(); } catch (e) { toast(e.message, 'err'); }
      btn.disabled = false; btn.textContent = label; file.value = '';
    };
    return h('div', { class: 'field' }, h('div', { class: 'btn-row' }, btn, del), hint ? h('span', { class: 'hint' }, hint) : null, file);
  }
  const input = (obj, key, max, ph, after, multi) => { const el = h(multi ? 'textarea' : 'input', { class: 'input', maxlength: max, placeholder: ph || '' }); el.value = obj[key] || ''; el.addEventListener('input', () => { obj[key] = el.value; touch(); after?.(); }); return el; };

  function editor(s) {
    const prev = h('div', { class: 'cover-prev', 'aria-label': 'Como fica no celular' });
    const paint = () => prev.replaceChildren(...[
      s.image ? h('img', { src: url(s.image), alt: '', style: `object-position:${s.pos}` }) : null, h('div', { class: 'sh' }),
      h('div', { class: 'in' }, s.kind ? h('span', { class: 'tg' }, s.kind) : null, s.titleImage ? h('img', { src: url(s.titleImage), alt: '' }) : h('span', { class: 'tt' }, s.title || 'Título'),
        s.desc ? h('div', {}, s.desc) : null, h('div', { style: 'margin-top:4px;font-weight:600' }, [s.age, s.meta].filter(Boolean).join(' · '))),
    ].filter(Boolean));
    const text = (key, max, ph, multi) => { const el = h(multi ? 'textarea' : 'input', { class: 'input', maxlength: max, placeholder: ph }); el.value = s[key] || ''; el.addEventListener('input', () => { s[key] = el.value; touch(); paint(); }); return el; };
    const pick = (key, opts) => { const el = h('select', { class: 'input' }, opts.map(([v, l]) => h('option', { value: v }, l))); el.value = s[key]; el.onchange = () => { s[key] = el.value; touch(); paint(); }; return el; };
    const photo = (key, label, hint, wd, hh, removable) => photoField(s, key, label, hint, wd, hh, removable, paint);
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

  const confirmDel = (name) => confirmModal('Remover', `Tirar "${name || 'este item'}"? Só sai do site quando você publicar.`, { confirmLabel: 'Remover', danger: true });
  // Botões comuns de uma lista: subir, descer e remover.
  function tools(arr, i, name, min = 1) {
    const move = (to) => { arr.splice(to, 0, arr.splice(i, 1)[0]); openAt = openAt === i ? to : -1; touch(); paint(); };
    return [
      h('button', { class: 'btn btn-sm', type: 'button', disabled: i === 0, 'aria-label': `Subir ${i + 1}`, onclick: () => move(i - 1) }, '↑'),
      h('button', { class: 'btn btn-sm', type: 'button', disabled: i === arr.length - 1, 'aria-label': `Descer ${i + 1}`, onclick: () => move(i + 1) }, '↓'),
      h('button', { class: 'btn btn-sm btn-danger', type: 'button', disabled: arr.length <= min, 'aria-label': `Remover ${i + 1}`, onclick: async () => { if (!(await confirmDel(name))) return; arr.splice(i, 1); openAt = -1; touch(); paint(); } }, icon('trash', 16)),
    ];
  }
  const slideCard = (s, i, arr) => h('section', { class: 'panel panel-pad', style: s.on ? null : 'opacity:.65' },
    h('div', { class: 'cover-item' }, h('img', { src: url(s.image) || '/icon.svg', alt: '' }),
      h('div', {}, h('strong', {}, `${i + 1}. ${s.title || 'Sem título'}`), h('div', { class: 'muted', style: 'font-size:.85rem' }, s.on ? [s.kind, s.meta].filter(Boolean).join(' · ') : 'Escondido do site'))),
    h('div', { class: 'btn-row', style: 'margin-top:10px' },
      h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => { openAt = openAt === i ? -1 : i; paint(); } }, openAt === i ? 'Fechar' : 'Editar'),
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { s.on = !s.on; touch(); paint(); } }, s.on ? 'Esconder' : 'Mostrar'), tools(arr, i, s.title)),
    openAt === i ? editor(s) : null);
  // Logo de streaming/canal ou foto de categoria: nome e imagem direto no cartão.
  const itemCard = (logo) => (x, i, arr) => {
    const img = h('img', { alt: '', class: logo ? 'logo' : '' }); const show = () => { img.src = url(x.image) || '/icon.svg'; }; show();
    return h('section', { class: 'panel panel-pad' },
      h('div', { class: 'cover-item' }, img, h('div', {}, field(`Nome ${i + 1}`, input(x, 'name', 40, logo ? 'Ex.: Netflix' : 'Ex.: Filmes')))),
      h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin-top:10px;align-items:flex-start' },
        photoField(x, 'image', 'Trocar imagem', '', logo ? 480 : 1000, logo ? 300 : 1000, true, show), h('div', { class: 'btn-row' }, tools(arr, i, x.name))));
  };
  const note = (t) => h('p', { class: 'muted', style: 'margin:0' }, t);
  const bigPhoto = (obj, key, label, hint, wd, hh, empty) => {
    const img = h('img', { alt: '', style: 'max-width:220px;max-height:160px;border-radius:10px;background:#000;object-fit:contain' }); const none = h('span', { class: 'muted' }, empty);
    const show = () => { img.hidden = !obj[key]; none.hidden = Boolean(obj[key]); if (obj[key]) img.src = url(obj[key]); }; show();
    return h('section', { class: 'panel panel-pad form-grid' }, h('strong', {}, label), h('div', {}, img, none), photoField(obj, key, 'Trocar imagem', hint, wd, hh, true, show));
  };
  const VIEW = {
    capa: () => [note('Os destaques que passam no topo do site, nesta ordem.'), w.slides.map(slideCard)],
    streamings: () => [note('A fileira de logos que passa no site. Melhor usar PNG sem fundo.'), h('section', { class: 'panel panel-pad' }, field('Título da fileira', input(w.vitA, 'title', 40, 'Streamings'))), w.vitA.items.map(itemCard(true))],
    canais: () => [note('A segunda fileira de logos. Melhor usar PNG sem fundo.'), h('section', { class: 'panel panel-pad' }, field('Título da fileira', input(w.vitB, 'title', 40, 'Canais'))), w.vitB.items.map(itemCard(true))],
    categorias: () => [note('Os quadros de Filmes, Séries, Esportes. Melhor usar foto deitada. Sem foto, aparece um desenho padrão.'), w.cats.map(itemCard(false))],
    prints: () => [note('Fotos das telas do aplicativo. Sem foto, o site mostra uma tela de exemplo.'),
      [['tv', 'Na TV'], ['catalogo', 'Catálogo'], ['categorias', 'Categorias'], ['inicio', 'Tela inicial']].map(([k, l]) => bigPhoto(w.prints, k, l, '', 1200, 1200, 'Usando a tela de exemplo.'))],
    geral: () => [bigPhoto(w.geral, 'logo', 'Logo do site', 'PNG sem fundo. Sem imagem, vale a logo atual da Wapp TV.', 700, 300, 'Usando a logo atual da Wapp TV.'),
      h('section', { class: 'panel panel-pad form-grid' },
        field('Nome da marca', input(w.geral, 'brand', 30, 'wapp tv')),
        field('WhatsApp do site', input(w.geral, 'whatsapp', 20, '(84) 99999-1234'), 'Recebe quem toca nos botões de WhatsApp do site.'),
        field('Mensagem do botão flutuante', input(w.geral, 'waFabMsg', 300, '', null, true)),
        field('Mensagem do botão de suporte', input(w.geral, 'waSupportMsg', 300, '', null, true)),
        field('Link do botão "Área do cliente"', input(w.geral, 'clientAreaUrl', 300, '/area-cliente/')),
        field('Empresa e CNPJ (rodapé)', input(w.geral, 'footerCompany', 160)))],
  };
  const ADD = {
    capa: ['Novo destaque', () => { w.slides.unshift({ kind: 'Série', title: '', desc: '', meta: '', age: 'L', pos: 'center', on: true, image: '', titleImage: '' }); openAt = 0; }, () => w.slides.length < 12],
    streamings: ['Novo streaming', () => w.vitA.items.unshift({ name: '', image: '' }), () => w.vitA.items.length < 40],
    canais: ['Novo canal', () => w.vitB.items.unshift({ name: '', image: '' }), () => w.vitB.items.length < 40],
    categorias: ['Nova categoria', () => w.cats.unshift({ name: '', art: 'city', image: '' }), () => w.cats.length < 12],
  };
  const tabs = h('div', { class: 'btn-row', role: 'group', 'aria-label': 'Partes do site' });
  function paint() {
    tabs.replaceChildren(...TABS.map(([k, l]) => h('button', { type: 'button', class: `btn btn-sm ${k === tab ? 'btn-primary' : ''}`, 'aria-pressed': String(k === tab), onclick: () => { tab = k; openAt = -1; paint(); } }, l)));
    addBtn.hidden = !ADD[tab]; if (ADD[tab]) addBtn.replaceChildren(icon('plus', 18), ADD[tab][0]);
    resetBtn.hidden = !d.changed.includes(PART[tab]) && !dirty.has(PART[tab]);
    list.replaceChildren(...VIEW[tab]().flat(9).filter(Boolean));
    paintState();
  }
  function add() {
    const [, make, ok] = ADD[tab];
    if (!ok()) { toast('Chegou no máximo de itens desta parte.', 'err'); return; }
    make(); touch(); paint(); list.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  async function save() {
    const bad = dirty.has('slides') ? w.slides.findIndex((s) => !s.image || !s.title.trim()) : -1;
    if (bad >= 0) { tab = 'capa'; openAt = bad; paint(); toast(`Destaque ${bad + 1}: falta ${w.slides[bad].image ? 'o título' : 'a foto de fundo'}.`, 'err'); return; }
    publish.disabled = true; publish.textContent = 'Publicando…';
    try {
      d = await put('/site-cover', Object.fromEntries([...dirty].map((k) => [k, w[k]])));
      for (const k of parts) w[k] = clone(d[k]); dirty.clear(); openAt = -1; paint(); toast('Publicado no site.', 'ok');
    } catch (e) { toast(e.message, 'err'); }
    publish.textContent = 'Publicar no site'; paintState();
  }
  async function reset() {
    const part = PART[tab];
    if (!(await confirmModal('Voltar para a original', `As mudanças em "${nameOf(part)}" serão apagadas, no painel e no site.`, { confirmLabel: 'Voltar', danger: true }))) return;
    try { d = await post('/site-cover/reset', { part }); w[part] = clone(d[part]); dirty.delete(part); openAt = -1; paint(); toast('Voltou para a original.', 'ok'); } catch (e) { toast(e.message, 'err'); }
  }
  // Fechar a página com mudanças não publicadas: o navegador pergunta antes.
  const guard = (e) => { if (!root.isConnected) return window.removeEventListener('beforeunload', guard); if (dirty.size) e.preventDefault(); };
  window.addEventListener('beforeunload', guard);
  paint();
  const root = h('div', { class: 'form-grid' },
    h('div', { class: 'page-head' }, h('div', {}, h('h1', {}, 'Editar site'), h('p', { class: 'muted' }, 'Nada muda em wapptv.tv até você publicar.'))),
    tabs,
    h('section', { class: 'panel panel-pad' }, state, h('div', { class: 'btn-row', style: 'margin-top:10px' }, publish, addBtn,
      h('a', { class: 'btn', href: '/', target: '_blank', rel: 'noopener' }, 'Ver o site'))),
    list,
    h('p', { class: 'hint', style: 'margin:0' }, 'Os preços e planos são mudados em Checkout e vendas → Planos de venda.'),
    h('div', { class: 'btn-row' }, resetBtn));
  return root;
}
