import { h, icon, toast } from '../ui.js';
import { get, put } from '../api.js';

export async function renderPortalApps() {
  const data = await get('/portal-apps');
  const list = h('div', { class: 'form-grid' });

  const addRow = (item = {}) => {
    const name = h('input', { class: 'input', value: item.name || '', maxlength: 80, placeholder: 'Ex.: IBO Player Pro' });
    const desc = h('textarea', { class: 'input', maxlength: 2000, rows: '4', placeholder: 'Explicação: como baixar, onde achar o MAC/Device key, dicas…' }); desc.value = item.description || '';
    const tvs = h('input', { class: 'input', value: item.tvs || '', maxlength: 200, placeholder: 'Ex.: Samsung (Tizen), LG (webOS), Android TV' });
    let logo = item.logo || '';
    const preview = h('img', { class: 'app-logo-prev', alt: '', src: logo || '' });
    preview.style.display = logo ? 'block' : 'none';
    const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', style: 'display:none' });
    const pick = h('button', { type: 'button', class: 'btn btn-sm' }, icon('plus', 16), logo ? 'Trocar logo' : 'Enviar logo');
    const clear = h('button', { type: 'button', class: 'btn btn-ghost btn-sm btn-danger', onclick: () => { logo = ''; preview.style.display = 'none'; pick.replaceChildren(icon('plus', 16), document.createTextNode('Enviar logo')); } }, 'Remover logo');
    pick.onclick = () => file.click();
    file.onchange = () => {
      const f = file.files && file.files[0]; if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const max = 96; const scale = Math.min(1, max / Math.max(img.width, img.height));
          const w = Math.round(img.width * scale); const hh = Math.round(img.height * scale);
          const cv = document.createElement('canvas'); cv.width = w; cv.height = hh;
          cv.getContext('2d').drawImage(img, 0, 0, w, hh);
          logo = cv.toDataURL('image/png');
          preview.src = logo; preview.style.display = 'block';
          pick.replaceChildren(icon('plus', 16), document.createTextNode('Trocar logo'));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(f);
    };
    const card = h('div', { class: 'panel panel-pad form-grid' },
      h('div', { class: 'field' }, h('label', {}, 'Logo (opcional)'),
        h('div', { class: 'app-logo-row' }, preview, pick, logo ? clear : clear), file,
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

  const save = h('button', { class: 'btn btn-primary', type: 'button' }, icon('check', 18), 'Salvar aplicativos');
  save.onclick = async () => {
    const items = [...list.children].map((c) => c._get()).filter((x) => x.name);
    save.disabled = true;
    try { await put('/portal-apps', { items }); toast('Aplicativos recomendados salvos.'); }
    catch (e) { toast(e.message, 'err'); } finally { save.disabled = false; }
  };

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Apps do portal'), h('div', { class: 'spacer' }),
      h('button', { class: 'btn', type: 'button', onclick: () => addRow() }, icon('plus', 18), 'Adicionar app')),
    h('p', { class: 'muted' }, 'Estes aplicativos aparecem no portal do cliente (aba "Apps & TV"), na seção "Aplicativos recomendados". Cada um abre mostrando a explicação e as TVs que funcionam.'),
    list,
    h('div', { class: 'form-actions' }, save));
}
