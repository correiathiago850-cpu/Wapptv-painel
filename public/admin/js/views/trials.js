// Contas de teste: POST /lines/test, /lines/nexus/test e /lines/krator/test.
import { h, icon, meter, pill, displayName, empty, fmtDateTime } from '../ui.js';

// Tempo que falta para o teste acabar, em horas/minutos (testes são curtos: ~4h).
function remainingShort(expIso) {
  if (!expIso) return '';
  const ms = Date.parse(expIso) - Date.now();
  if (!(ms > 0)) return 'Expirado';
  const totalMin = Math.floor(ms / 60000);
  const hh = Math.floor(totalMin / 60);
  const mm = totalMin % 60;
  if (hh >= 24) return `Faltam ${Math.floor(hh / 24)}d ${hh % 24}h`;
  if (hh >= 1) return `Faltam ${hh}h ${mm}min`;
  return `Faltam ${mm}min`;
}
import { get, post, put, catalog } from '../api.js';
import { DEFAULT_IPTV, DEFAULT_P2P } from './forms.js';
import { showCredentials } from './new-customer.js';

export async function renderTrials({ navigate }) {
  const [cat, list, ft] = await Promise.all([catalog(), get('/customers?view=trial&perPage=15&orderBy=createdAt.DESC'), get('/free-trials').catch(() => ({ count: 0 }))]);
  const err = h('div', { class: 'hidden', role: 'alert' });
  let kind = 'common';

  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Tipo de teste' });
  const kinds = [['common', 'Comum'], ['nexus', 'Nexus'], ['krator', 'Krator']];
  const serviceId = h('input', { class: 'input', id: 't-service', maxlength: 64 });
  const kratorBox = h('div', { class: 'field hidden' }, h('label', { for: 't-service' }, 'serviceId do Krator'), serviceId, h('span', { class: 'hint' }, 'Obrigatório no teste Krator. Fornecido pelo fornecedor.'));
  const buttons = kinds.map(([k, l]) => {
    const b = h('button', { type: 'button', class: k === kind ? 'on' : '', 'aria-pressed': String(k === kind) }, l);
    b.onclick = () => {
      kind = k;
      buttons.forEach((x, i) => { x.className = kinds[i][0] === k ? 'on' : ''; x.setAttribute('aria-pressed', String(kinds[i][0] === k)); });
      kratorBox.classList.toggle('hidden', k !== 'krator');
    };
    seg.append(b);
    return b;
  });

  const opt = (list, def) => {
    const s = h('select', { class: 'input' });
    const groups = new Map();
    for (const p of list) {
      if (!groups.has(p.group)) groups.set(p.group, h('optgroup', { label: p.group }));
      groups.get(p.group).append(h('option', { value: p.id, disabled: Boolean(p.unavailable) }, p.name));
    }
    s.append(...groups.values());
    s.value = String(def);
    return s;
  };
  const duration = h('input', { class: 'input', id: 't-dur', type: 'number', min: 1, max: 30, value: '1', required: true });
  const iptv = opt(cat.iptvPackages, DEFAULT_IPTV); iptv.id = 't-iptv';
  const p2p = opt(cat.p2pPackages, DEFAULT_P2P); p2p.id = 't-p2p';
  const name = h('input', { class: 'input', id: 't-name', maxlength: 120 });
  const phone = h('input', { class: 'input', id: 't-phone', maxlength: 30, inputmode: 'tel' });
  const notes = h('input', { class: 'input', id: 't-notes', maxlength: 255 });
  const submit = h('button', { class: 'btn btn-primary', type: 'submit' }, icon('flask', 18), 'Gerar teste');
  const f = (id, label, el, hint) => h('div', { class: 'field' }, h('label', { for: id }, label), el, hint ? h('span', { class: 'hint' }, hint) : null);

  const form = h('form', { class: 'panel' },
    h('div', { class: 'form-section' }, h('div', { class: 'form-grid' }, seg, kratorBox)),
    h('div', { class: 'form-section' }, h('div', { class: 'form-grid two' },
      f('t-dur', 'Duração (dias)', duration),
      f('t-iptv', 'Pacote IPTV', iptv),
      f('t-p2p', 'Pacote P2P', p2p),
      f('t-notes', 'Observações na API', notes),
      f('t-name', 'Nome do interessado', name, 'Base própria, para localizar depois.'),
      f('t-phone', 'Telefone do interessado', phone))),
    h('div', { class: 'form-section' }, err),
    h('div', { class: 'form-actions' }, submit));

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.className = 'hidden';
    submit.disabled = true;
    try {
      const r = await post('/trials', {
        kind, testDuration: Number(duration.value), package_iptv: Number(iptv.value), package_p2p: p2p.value,
        notes: notes.value.trim() || undefined, name: name.value.trim() || undefined, phone: phone.value.trim() || undefined,
        ...(kind === 'krator' ? { serviceId: serviceId.value.trim(), krator_package: '1' } : {}),
      });
      navigate('#/testes');
      showCredentials('Teste gerado', r.credentials,
        r.customer?.id ? h('a', { class: 'btn', href: `#/clientes/${r.customer.id}` }, 'Abrir ficha do teste') : null);
    } catch (ex) {
      err.className = 'error-box';
      err.textContent = ex.message;
    } finally {
      submit.disabled = false;
    }
  });

  // Painel do TESTE GRÁTIS (checkout/site): limite por IP configurável + zerar.
  const ftCount = h('b', {}, String(ft.count || 0));
  const ftMax = h('input', { class: 'input', type: 'number', min: '1', max: '50', value: String(ft.maxPerIp ?? 1), style: 'max-width:90px' });
  const ftWindow = h('input', { class: 'input', type: 'number', min: '0', max: '365', value: String(ft.windowDays ?? 30), style: 'max-width:90px' });
  const ftSave = h('button', { type: 'button', class: 'btn btn-sm btn-primary' }, 'Salvar limite');
  ftSave.addEventListener('click', async () => {
    ftSave.disabled = true;
    try { const r = await put('/free-trials/config', { maxPerIp: Number(ftMax.value), windowDays: Number(ftWindow.value) }); ftMax.value = String(r.maxPerIp); ftWindow.value = String(r.windowDays); ftSave.textContent = 'Salvo! ✓'; setTimeout(() => { ftSave.textContent = 'Salvar limite'; ftSave.disabled = false; }, 1500); }
    catch (ex) { window.alert(ex.message); ftSave.disabled = false; }
  });
  const ftBtn = h('button', { type: 'button', class: 'btn btn-sm' }, 'Zerar (liberar IPs)');
  ftBtn.addEventListener('click', async () => {
    if (!window.confirm('Liberar o teste grátis para TODOS os IPs novamente?')) return;
    ftBtn.disabled = true;
    try { await post('/free-trials/reset', {}); ftCount.textContent = '0'; ftBtn.textContent = 'Liberado! ✓'; setTimeout(() => { ftBtn.textContent = 'Zerar (liberar IPs)'; ftBtn.disabled = false; }, 1600); }
    catch (ex) { window.alert(ex.message); ftBtn.disabled = false; }
  });
  const ftPanel = h('section', { class: 'panel' },
    h('div', { class: 'panel-head' }, h('h2', {}, 'Teste grátis (site/checkout)')),
    h('p', { class: 'muted', style: 'margin:0 0 12px' }, 'Testes grátis já liberados: ', ftCount, '. Limite: por conexão (IP), por e-mail e por WhatsApp — também em aba anônima ou outro navegador.'),
    h('p', { class: 'muted', style: 'margin:0 0 12px' }, 'Seu IP visto pelo sistema agora: ', h('b', {}, ft.yourIp || '—'), ft.ipSource ? ` (via ${ft.ipSource})` : '', '. Abra o site no celular pelo 4G e compare: os IPs devem ser diferentes.'),
    h('div', { class: 'two-col', style: 'gap:12px' },
      h('div', { class: 'field' }, h('label', {}, 'Testes grátis por IP'), ftMax),
      h('div', { class: 'field' }, h('label', {}, 'A cada quantos dias (0 = sempre)'), ftWindow)),
    h('div', { style: 'display:flex;gap:10px;flex-wrap:wrap;margin-top:6px' }, ftSave, ftBtn),
    h('p', { class: 'hint', style: 'margin-top:8px' }, 'Ex.: 1 teste a cada 30 dias. Para testar o sistema à vontade, aumente o número ou use "Zerar".'));

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Contas de teste')),
    h('div', { class: 'grid grid-main' },
      form,
      ftPanel,
      h('section', { class: 'panel' },
        h('div', { class: 'panel-head' }, h('h2', {}, 'Testes recentes'), h('span', { class: 'spacer' }),
          h('a', { class: 'btn btn-sm', href: '#/clientes?view=trial' }, 'Ver todos')),
        list.items.length
          ? h('div', { class: 'rows' }, list.items.map((c) => h('a', { class: 'row', href: `#/clientes/${c.id}` },
            h('div', { class: 'who' },
              h('strong', {}, displayName(c)),
              h('span', {}, c.username),
              h('span', { class: 'muted', style: 'font-size:.78rem' }, `Criado: ${c.createdAt ? fmtDateTime(c.createdAt) : '—'} · Acaba: ${c.expDate ? fmtDateTime(c.expDate) : '—'}`)),
            h('div', { style: 'text-align:right' },
              pill(c.situation),
              h('div', { class: 'muted', style: 'font-size:.82rem;margin-top:4px;font-weight:600' }, remainingShort(c.expDate))))))
          : empty('Nenhum teste ativo.'))));
}
