// Migração em lote: validar, enviar (até 50 itens), acompanhar e histórico.
// O formato de cada item segue a documentação do fornecedor e é colado como JSON.
import { h, icon, toast } from '../ui.js';
import { get, post } from '../api.js';

const pretty = (x) => JSON.stringify(x, null, 2);

export async function renderMigrations() {
  const input = h('textarea', { class: 'input', id: 'mig-items', rows: 12, spellcheck: 'false', placeholder: '[\n  { ...item 1 conforme a documentação... },\n  { ...item 2... }\n]' });
  input.style.fontFamily = 'ui-monospace, Menlo, monospace';
  const out = h('pre', { class: 'access-url hidden' });
  const show = (title, data) => { out.className = 'access-url'; out.textContent = `${title}\n\n${pretty(data)}`; };
  const parse = () => {
    let items;
    try { items = JSON.parse(input.value); } catch { throw new Error('O conteúdo não é um JSON válido.'); }
    if (!Array.isArray(items)) throw new Error('Cole uma lista (começando com [ e terminando com ]).');
    if (items.length > 50) throw new Error(`O lote tem ${items.length} itens. O limite é 50 por lote.`);
    return items;
  };
  const busy = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (e) { toast(e.message, 'err'); } finally { btn.disabled = false; } };

  const bValidate = h('button', { class: 'btn', type: 'button' }, icon('check', 18), 'Validar lote');
  const bSend = h('button', { class: 'btn btn-primary', type: 'button' }, icon('zap', 18), 'Enviar lote');
  const bLatest = h('button', { class: 'btn btn-sm', type: 'button' }, 'Último lote');
  const bHistory = h('button', { class: 'btn btn-sm', type: 'button' }, 'Histórico');
  const batchId = h('input', { class: 'input', placeholder: 'ID do lote', maxlength: 80 });
  const bStatus = h('button', { class: 'btn btn-sm', type: 'button' }, 'Consultar lote');

  bValidate.onclick = () => busy(bValidate, async () => show('Resultado da validação', (await post('/migrations/validate', { items: parse() })).result));
  bSend.onclick = () => busy(bSend, async () => {
    const items = parse();
    if (!confirm(`Enviar ${items.length} item(ns)? A migração pode usar créditos da sua conta.`)) return;
    let r = await post('/migrations', { items });
    if (r.duplicate) {
      show('Este lote já foi enviado antes', r.batch);
      if (!confirm('Este mesmo lote já foi enviado. Consulte o andamento antes. Reenviar mesmo assim? (a chave de idempotência é a mesma)')) return;
      r = await post('/migrations', { items, confirmResend: true });
    }
    batchId.value = r.batchId || '';
    show(`Lote enviado${r.batchId ? ` · ID ${r.batchId}` : ''}. Acompanhe pelo botão "Consultar lote".`, r.result);
  });
  bLatest.onclick = () => busy(bLatest, async () => show('Último lote', (await get('/migrations/batches/latest')).result));
  bHistory.onclick = () => busy(bHistory, async () => { const r = await get('/migrations/history'); show('Histórico (API)', r.result); });
  bStatus.onclick = () => busy(bStatus, async () => {
    if (!batchId.value.trim()) throw new Error('Informe o ID do lote.');
    show(`Lote ${batchId.value.trim()}`, (await get(`/migrations/batches/${encodeURIComponent(batchId.value.trim())}`)).result);
  });

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Migração em lote')),
    h('p', { class: 'note-box' }, 'Cada item precisa de "package_id" (ID do pacote IPTV) e de "link" OU "username"+"password" da origem. Valide sempre antes de enviar. Limite de 50 itens. O mesmo lote não é cobrado duas vezes (chave de idempotência).'),
    h('details', { class: 'panel panel-pad' }, h('summary', {}, 'Ver formato de um item'),
      h('pre', { class: 'access-url' }, '[\n  { "link": "http://painel-origem:8080/get.php?username=U&password=P", "package_id": 30 },\n  { "username": "cliente07", "password": "senha", "package_id": 30, "notes": "migrado" }\n]')),
    h('section', { class: 'panel' },
      h('div', { class: 'form-section' }, h('h3', {}, 'Itens do lote (JSON)'),
        h('div', { class: 'field' }, h('label', { for: 'mig-items' }, 'Cole a lista de itens no formato da documentação'), input)),
      h('div', { class: 'form-actions' }, bValidate, bSend)),
    h('section', { class: 'panel panel-pad form-grid' },
      h('h2', {}, 'Acompanhar'),
      h('div', { class: 'btn-row' }, batchId, bStatus, bLatest, bHistory),
      out));
}
