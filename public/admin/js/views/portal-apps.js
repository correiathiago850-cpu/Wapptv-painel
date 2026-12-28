import { h, icon, toast, empty, fmtDateTime } from '../ui.js';
import { get, put } from '../api.js';

// Reduz a imagem escolhida para no máx. 140px e devolve um data URL (callback).
// Com avisos claros se a imagem não puder ser lida (ex.: formato HEIC do iPhone).
function pickLogo(onReady) {
  const file = h('input', { type: 'file', accept: 'image/*', style: 'display:none' });
  file.onchange = () => {
    const f = file.files && file.files[0]; if (!f) return;
    const reader = new FileReader();
    reader.onerror = () => toast('Não foi possível ler essa imagem. Tente outra foto (JPG ou PNG).', 'err');
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => toast('Formato de imagem não suportado. Use uma foto JPG ou PNG (evite HEIC do iPhone).', 'err');
      img.onload = () => {
        const max = 140; const scale = Math.min(1, max / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale)); const hh = Math.max(1, Math.round(img.height * scale));
        const cv = document.createElement('canvas'); cv.width = w; cv.height = hh;
        cv.getContext('2d').drawImage(img, 0, 0, w, hh);
        let out = cv.toDataURL('image/png');
        if (out.length > 180000) out = cv.toDataURL('image/jpeg', 0.85); // foto detalhada: JPEG fica menor
        onReady(out);
        toast('Logo carregada. Não esqueça de clicar em "Salvar".');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(f);
  };
  return file;
}

export async function renderPortalApps() {
  // ----- Logos dos apps de ativação (vêm do fornecedor) -----
  let supplierApps = [];
  try { supplierApps = (await get('/apps')).items || []; } catch { supplierApps = []; }
  let logosMap = {}; let tvsMap = {}; let tutMap = {};
  try { const r = await get('/app-logos'); logosMap = r.logos || {}; tvsMap = r.tvs || {}; tutMap = r.tutorials || {}; } catch {}
  const logosState = { ...logosMap };
  const tvsState = { ...tvsMap };
  const tutState = { ...tutMap };

  const actList = h('div', { class: 'form-grid' });
  if (supplierApps.length) {
    for (const a of supplierApps) {
      const code = String(a.code ?? a.nameApp ?? a.id ?? '');
      const name = String(a.name ?? a.title ?? a.code ?? a.id ?? '');
      if (!code) continue;
      const prev = h('img', { class: 'app-logo-prev', alt: '', src: logosState[code] || '' });
      prev.style.display = logosState[code] ? 'block' : 'none';
      const file = pickLogo((dataUrl) => { logosState[code] = dataUrl; prev.src = dataUrl; prev.style.display = 'block'; });
      const pick = h('button', { type: 'button', class: 'btn btn-sm', onclick: () => file.click() }, icon('plus', 16), 'Logo');
      const clr = h('button', { type: 'button', class: 'btn btn-ghost btn-sm btn-danger', onclick: () => { delete logosState[code]; prev.style.display = 'none'; } }, 'Remover');
      const tvsIn = h('input', { class: 'input', value: tvsState[code] || '', maxlength: 200, placeholder: 'Ex.: Samsung, LG, Android TV' });
      tvsIn.oninput = () => { tvsState[code] = tvsIn.value; };
      const tutIn = h('textarea', { class: 'input', rows: '4', maxlength: 3000, placeholder: 'Passo a passo de como colocar o acesso na TV (ex.: 1. Baixe o app... 2. Abra a aba Playlist...)' });
      tutIn.value = tutState[code] || '';
      tutIn.oninput = () => { tutState[code] = tutIn.value; };
      actList.append(h('div', { class: 'app-logo-item' },
        h('div', { class: 'app-logo-row' }, prev, h('strong', {}, name)),
        h('div', { class: 'field', style: 'flex:1 1 260px;min-width:220px' }, h('label', {}, 'TVs que funcionam'), tvsIn),
        h('div', { class: 'field', style: 'flex:1 1 100%' }, h('label', {}, 'Tutorial — como colocar na TV'), tutIn, h('span', { class: 'hint' }, 'Aparece no portal do cliente, abaixo de "Funciona em", quando ele toca em "Ver TVs".')),
        h('div', { class: 'btn-row' }, pick, clr), file));
    }
  } else {
    actList.append(h('p', { class: 'muted' }, 'A lista de aplicativos do fornecedor não carregou agora. Verifique a API do fornecedor e recarregue a página — sem a lista, não há onde anexar as logos.'));
  }
  const saveLogos = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    saveLogos.disabled = true;
    try { await put('/app-logos', { logos: logosState, tvs: tvsState, tutorials: tutState }); toast('Apps de ativação salvos.'); }
    catch (e) { toast(e.message, 'err'); } finally { saveLogos.disabled = false; }
  } }, icon('check', 18), 'Salvar');

  // ----- Aplicativos recomendados (conteúdo editável) -----
  const data = await get('/portal-apps');
  const list = h('div', { class: 'form-grid' });
  const addRow = (item = {}) => {
    const name = h('input', { class: 'input', value: item.name || '', maxlength: 80, placeholder: 'Ex.: IBO Player Pro' });
    const desc = h('textarea', { class: 'input', maxlength: 2000, rows: '4', placeholder: 'Explicação: como baixar, onde achar o MAC/Device key, dicas…' }); desc.value = item.description || '';
    const tvs = h('input', { class: 'input', value: item.tvs || '', maxlength: 200, placeholder: 'Ex.: Samsung (Tizen), LG (webOS), Android TV' });
    let logo = item.logo || '';
    const preview = h('img', { class: 'app-logo-prev', alt: '', src: logo || '' });
    preview.style.display = logo ? 'block' : 'none';
    const file = pickLogo((dataUrl) => { logo = dataUrl; preview.src = dataUrl; preview.style.display = 'block'; pick.replaceChildren(icon('plus', 16), document.createTextNode('Trocar logo')); });
    const pick = h('button', { type: 'button', class: 'btn btn-sm', onclick: () => file.click() }, icon('plus', 16), logo ? 'Trocar logo' : 'Enviar logo');
    const clear = h('button', { type: 'button', class: 'btn btn-ghost btn-sm btn-danger', onclick: () => { logo = ''; preview.style.display = 'none'; pick.replaceChildren(icon('plus', 16), document.createTextNode('Enviar logo')); } }, 'Remover logo');
    const card = h('div', { class: 'panel panel-pad form-grid' },
      h('div', { class: 'field' }, h('label', {}, 'Logo (opcional)'),
        h('div', { class: 'app-logo-row' }, preview, pick, clear), file,
        h('span', { class: 'hint' }, 'Imagem PNG/JPG quadrada. É reduzida automaticamente.')),
      h('div', { class: 'field' }, h('label', {}, 'Nome do aplicativo'), name),
      h('div', { class: 'field' }, h('label', {}, 'Explicação'), desc),
      h('div', { class: 'field' }, h('label', {}, 'TVs que funcionam'), tvs, h('span', { class: 'hint' }, 'Separe por vírgula. Aparece como "Funciona em: …".')),
      h('div', {}, h('button', { type: 'button', class: 'btn btn-ghost btn-sm btn-danger', onclick: () => card.remove() }, icon('trash', 16), 'Remover app')));
    card._get = () => ({ name: name.value.trim(), description: desc.value.trim(), tvs: tvs.value.trim(), logo });
    list.append(card);
  };
  (data.items || []).forEach(addRow);
  if (!(data.items || []).length) addRow();
  // ----- Código do Zuxo Player (o cliente vê no portal, junto do usuário e da senha) -----
  const zx = h('input', { class: 'input', id: 'zuxo-code', maxlength: 40, autocapitalize: 'none', autocomplete: 'off', spellcheck: 'false', value: (await get('/settings')).settings.zuxo_code || '' });
  const zxSave = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    zxSave.disabled = true;
    try { await put('/settings', { zuxo_code: zx.value.trim() }); toast('Código salvo.'); } catch (e) { toast(e.message, 'err'); } finally { zxSave.disabled = false; }
  } }, 'Salvar código');

  const save = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    const items = [...list.children].map((c) => c._get()).filter((x) => x.name);
    save.disabled = true;
    try { await put('/portal-apps', { items }); toast('Aplicativos recomendados salvos.'); }
    catch (e) { toast(e.message, 'err'); } finally { save.disabled = false; }
  } }, icon('check', 18), 'Salvar aplicativos');

  // ----- Ativações pedidas (mostra o motivo quando não funciona) -----
  const recent = h('div', { class: 'rows' }, h('p', { class: 'muted' }, 'Carregando…'));
  const byApp = h('div', { class: 'rows' }, h('p', { class: 'muted' }, 'Carregando…'));
  const loadRecent = () => get('/app-activations').then((r) => {
    // Todos os aplicativos do fornecedor, mesmo os que ninguém pediu ainda.
    const of = (x) => r.summary.find((s) => s.app === x) || { ok: 0, bad: 0, pending: 0 };
    const known = supplierApps.map((a) => ({ code: String(a.code ?? a.nameApp ?? a.id ?? ''), name: a.name ?? a.title ?? a.code }));
    const apps = [...known, ...r.summary.filter((s) => !known.some((k) => k.code === s.app)).map((s) => ({ code: s.app, name: s.app }))];
    byApp.replaceChildren(...(apps.length ? apps.map(({ code, name }) => { const s = of(code);
      const st = s.ok ? ['Funciona', 'active'] : s.bad ? ['Não ativou', 'expired'] : s.pending ? ['Processando', 'expiring'] : ['Sem teste', 'expiring'];
      return h('div', { class: 'row' }, h('div', { class: 'who', style: 'min-width:0' }, h('strong', {}, name),
        h('span', { style: 'white-space:normal;overflow-wrap:anywhere' }, s.ok || s.bad || s.pending ? [`${s.ok} ativou`, `${s.bad} falhou`, s.pending ? `${s.pending} processando` : '', s.reason ? `Último erro: ${s.reason}` : ''].filter(Boolean).join(' · ') : 'Ninguém pediu ainda')),
      h('span', { class: `pill ${st[1]}` }, st[0])); }) : [empty('Nenhum aplicativo ainda.')]));
    const ST = { success: ['Ativado', 'active'], failed: ['Não ativou', 'expired'] };
    recent.replaceChildren(...(r.items.length ? r.items.map((a) => { const st = ST[a.status] || ['Processando', 'expiring']; return h('a', { class: 'row', href: `#/clientes/${a.lineId}` },
      h('div', { class: 'who', style: 'min-width:0' }, h('strong', {}, `${a.app} · ${a.username}`), h('span', { class: 'num', style: 'white-space:normal;overflow-wrap:anywhere' }, [a.mac, fmtDateTime(a.at), a.error].filter(Boolean).join(' · '))),
      h('span', { class: `pill ${st[1]}` }, st[0])); }) : [empty('Nenhuma ativação pedida ainda.')]));
  }).catch((e) => { recent.replaceChildren(h('p', { class: 'muted' }, e.message)); byApp.replaceChildren(h('p', { class: 'muted' }, e.message)); });
  loadRecent();

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Apps do portal')),
    h('section', { class: 'panel panel-pad form-grid', style: 'margin-bottom:16px' },
      h('h2', {}, 'Situação de cada aplicativo'),
      h('p', { class: 'muted' }, 'Quais já ativaram de verdade e quais deram erro.'), byApp),
    h('section', { class: 'panel panel-pad form-grid', style: 'margin-bottom:16px' },
      h('h2', {}, 'Ativações recentes'),
      h('p', { class: 'muted' }, 'Pedidos dos clientes no portal e os feitos por você. Quando não funciona, o motivo dado pelo fornecedor aparece aqui.'),
      recent, h('div', {}, h('button', { class: 'btn btn-sm', type: 'button', onclick: loadRecent }, icon('refresh', 16), 'Atualizar'))),
    h('section', { class: 'panel panel-pad form-grid' },
      h('h2', {}, 'Logos dos apps de ativação'),
      h('p', { class: 'muted' }, 'Estes são os aplicativos que o seu fornecedor oferece (os que aparecem para o cliente ativar). Envie a logo de cada um.'),
      supplierApps.length ? h('div', {}, actList, h('div', { class: 'form-actions' }, saveLogos))
        : empty('Nenhum aplicativo de ativação retornado pela API do fornecedor agora. Tente novamente mais tarde.')),
    h('section', { class: 'panel panel-pad form-grid', style: 'margin-bottom:16px' },
      h('h2', {}, 'Zuxo Player'),
      h('div', { class: 'field' }, h('label', { for: 'zuxo-code' }, 'Código do provedor'), zx, h('span', { class: 'hint' }, 'No portal, o cliente toca no Zuxo Player e vê este código, o usuário e a senha dele.')),
      h('div', {}, zxSave)),
    h('section', { class: 'panel panel-pad form-grid' },
      h('div', { class: 'page-head' }, h('h2', {}, 'Aplicativos recomendados'), h('div', { class: 'spacer' }),
        h('button', { class: 'btn', type: 'button', onclick: () => addRow() }, icon('plus', 18), 'Adicionar app')),
      h('p', { class: 'muted' }, 'Lista editável que aparece no portal, na seção "Aplicativos recomendados". Cada um abre mostrando a explicação e as TVs.'),
      list,
      h('div', { class: 'form-actions' }, save)));
}
