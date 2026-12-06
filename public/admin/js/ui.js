// Utilitários de interface. Todo texto vindo da API/banco entra via textContent
// (nunca innerHTML), o que impede injeção de HTML/script.
import { icon } from './icons.js';

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === undefined || c === null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export { icon };

// ---------- Formatação ----------
const TZ = 'America/Sao_Paulo';
export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { timeZone: TZ }) : '—');
export const fmtDateTime = (iso) =>
  iso ? new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z').toLocaleString('pt-BR', { timeZone: TZ, dateStyle: 'short', timeStyle: 'short' }) : '—';
export const fmtMoney = (cents) => (Number(cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const fmtInt = (n) => Number(n || 0).toLocaleString('pt-BR');
export const METHODS = { pix: 'Pix', dinheiro: 'Dinheiro', cartao: 'Cartão', transferencia: 'Transferência', boleto: 'Boleto', outro: 'Outro' };

export function displayName(c) {
  return c.profile?.name || c.username || `#${c.id}`;
}

// ---------- Componentes ----------
export function pill(situation) {
  return h('span', { class: `pill ${situation?.code || ''}` }, situation?.label || '—');
}

// Medidor de validade: cheio = 30+ dias; esvazia até o vencimento.
export function meter(c, { big = false } = {}) {
  const d = c.daysLeft;
  const code = c.situation?.code;
  const cls = ['meter', big ? 'big' : ''];
  if (code === 'trial' || code === 'trial_expired') cls.push(d !== null && d <= 0 ? 'bad' : 'trial');
  else if (d === null || d <= 0 || code === 'blocked') cls.push('bad');
  else if (d <= 7) cls.push('warn');
  const pct = d === null ? 0 : Math.max(0, Math.min(100, (d / 30) * 100));
  const fill = h('span', { class: 'meter-fill' });
  fill.style.width = `${pct}%`;
  const text = d === null ? 'sem data' : d > 1 ? `${d} dias` : d === 1 ? '1 dia' : d === 0 ? 'vence hoje' : `venceu há ${Math.abs(d)} d`;
  return h('div', { class: cls.join(' '), title: `Vencimento: ${fmtDate(c.expDate)}` },
    h('div', { class: 'meter-label' }, h('strong', { class: 'num' }, text), h('span', { class: 'num' }, fmtDate(c.expDate))),
    h('div', { class: 'meter-track' }, fill));
}

export function spinner() {
  return h('div', { class: 'loading' }, h('div', { class: 'spinner', role: 'status', 'aria-label': 'Carregando' }));
}

export function empty(text, action) {
  return h('div', { class: 'empty' }, h('p', {}, text), action || null);
}

export function errorBox(msg) {
  return h('div', { class: 'error-box', role: 'alert' }, msg);
}

// ---------- Toast ----------
let toastRoot;
export function toast(message, kind = 'ok') {
  if (!toastRoot) {
    toastRoot = h('div', { class: 'toasts', 'aria-live': 'polite' });
    document.body.append(toastRoot);
  }
  const t = h('div', { class: `toast ${kind}` }, message);
  toastRoot.append(t);
  setTimeout(() => t.remove(), kind === 'err' ? 7000 : 4000);
}

// ---------- Modal ----------
export function modal(title, body, { onClose } = {}) {
  const prevFocus = document.activeElement;
  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
    prevFocus?.focus?.();
    onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  const box = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'modal-head' }, h('h2', {}, title),
      h('button', { class: 'btn btn-ghost icon-btn', 'aria-label': 'Fechar', onclick: close }, icon('close'))),
    h('div', { class: 'modal-body' }, body));
  const backdrop = h('div', { class: 'modal-backdrop', onclick: (e) => { if (e.target === backdrop) close(); } }, box);
  document.body.append(backdrop);
  document.addEventListener('keydown', onKey);
  setTimeout(() => box.querySelector('input, select, textarea, button.btn-primary')?.focus(), 30);
  return { close, box };
}

// Formulário em modal: fields = [{name,label,type,options,required,hint,value,min,max}]
export function formModal(title, fields, { submitLabel = 'Salvar', danger = false, note, onSubmit }) {
  const err = h('div', { class: 'hidden' });
  const inputs = {};
  const form = h('form', { class: 'form-grid' });
  if (note) form.append(note instanceof Node ? note : h('div', { class: 'note-box' }, note));
  form.append(err);
  for (const f of fields) {
    if (f.type === 'section') { form.append(h('h3', {}, f.label)); continue; }
    let input;
    if (f.type === 'select') {
      input = h('select', { class: 'input', name: f.name, id: `f-${f.name}`, required: f.required },
        f.placeholder !== undefined ? h('option', { value: '' }, f.placeholder) : null,
        f.options.map((o) => (o.group
          ? h('optgroup', { label: o.group }, o.items.map((i) => h('option', { value: i.value, disabled: i.disabled }, i.label)))
          : h('option', { value: o.value, disabled: o.disabled }, o.label))));
      if (f.value !== undefined) input.value = String(f.value);
    } else if (f.type === 'textarea') {
      input = h('textarea', { class: 'input', name: f.name, id: `f-${f.name}`, required: f.required, maxlength: f.max });
      input.value = f.value ?? '';
    } else if (f.type === 'checkbox') {
      input = h('input', { type: 'checkbox', name: f.name, id: `f-${f.name}` });
      input.checked = Boolean(f.value);
      inputs[f.name] = input;
      form.append(h('label', { class: 'check', for: `f-${f.name}` }, input, f.label));
      continue;
    } else {
      input = h('input', { class: 'input', type: f.type || 'text', name: f.name, id: `f-${f.name}`, required: f.required, min: f.min, max: f.max, step: f.step, placeholder: f.placeholder, autocomplete: f.autocomplete || 'off', inputmode: f.inputmode });
      if (f.value !== undefined && f.value !== null) input.value = f.value;
    }
    inputs[f.name] = input;
    form.append(h('div', { class: 'field' }, h('label', { for: `f-${f.name}` }, f.label), input, f.hint ? h('span', { class: 'hint' }, f.hint) : null));
  }
  const submit = h('button', { class: `btn ${danger ? 'btn-danger-solid' : 'btn-primary'}`, type: 'submit' }, submitLabel);
  form.append(h('div', { class: 'form-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => m.close() }, 'Cancelar'), submit));
  const m = modal(title, form);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const values = {};
    for (const [k, el] of Object.entries(inputs)) values[k] = el.type === 'checkbox' ? el.checked : el.value.trim();
    submit.disabled = true;
    err.className = 'hidden';
    try {
      await onSubmit(values, m);
    } catch (ex) {
      err.className = 'error-box';
      err.textContent = ex.message;
    } finally {
      submit.disabled = false;
    }
  });
  return { ...m, inputs };
}

export function confirmModal(title, message, { confirmLabel = 'Confirmar', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const yes = h('button', { class: `btn ${danger ? 'btn-danger-solid' : 'btn-primary'}` }, confirmLabel);
    const no = h('button', { class: 'btn' }, 'Cancelar');
    const m = modal(title, h('div', { class: 'form-grid' }, h('p', {}, message), h('div', { class: 'form-actions' }, no, yes)), {
      onClose: () => { if (!done) resolve(false); },
    });
    yes.onclick = () => { done = true; m.close(); resolve(true); };
    no.onclick = () => m.close();
  });
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copiado.');
  } catch {
    toast('Não foi possível copiar. Selecione e copie manualmente.', 'err');
  }
}

export function debounce(fn, ms = 350) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

// ---------- Menu suspenso (botão de 3 pontinhos) ----------
// items: array de { label, icon, onClick, danger } ou o literal 'sep' para divisória.
// Fecha ao clicar fora, no Esc ou ao escolher uma opção.
let openMenu = null;
function closeMenu() { if (openMenu) { openMenu.remove(); openMenu = null; document.removeEventListener('keydown', onMenuKey, true); } }
function onMenuKey(e) { if (e.key === 'Escape') closeMenu(); }
document.addEventListener('click', (e) => { if (openMenu && !openMenu.contains(e.target) && !e.target.closest('.kebab')) closeMenu(); }, true);
window.addEventListener('resize', closeMenu);
window.addEventListener('hashchange', closeMenu);

export function actionMenu(items, { label = 'Ações', ico = 'more', text = null } = {}) {
  const btn = text
    ? h('button', { class: 'btn kebab kebab-text', type: 'button', 'aria-label': label, 'aria-haspopup': 'menu' }, icon(ico, 18), h('span', {}, text))
    : h('button', { class: 'btn btn-ghost kebab', type: 'button', 'aria-label': label, 'aria-haspopup': 'menu' }, icon(ico, 20));
  btn.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    if (openMenu) { const wasMine = openMenu.dataset.owner === btn.id; closeMenu(); if (wasMine) return; }
    const menu = h('div', { class: 'menu', role: 'menu' },
      items.filter(Boolean).map((it) => it === 'sep'
        ? h('div', { class: 'menu-sep' })
        : h('button', { class: `menu-item ${it.danger ? 'danger' : ''}`, type: 'button', role: 'menuitem',
            onclick: (ev) => { ev.preventDefault(); ev.stopPropagation(); closeMenu(); it.onClick(); } },
          it.icon ? icon(it.icon, 18) : null, h('span', {}, it.label))));
    btn.id = btn.id || `kb${Math.random().toString(36).slice(2, 8)}`;
    menu.dataset.owner = btn.id;
    document.body.append(menu);
    // posiciona abaixo e alinhado à direita do botão, sem sair da tela
    const r = btn.getBoundingClientRect();
    const mw = menu.offsetWidth, mh = menu.offsetHeight;
    let left = Math.min(r.right - mw, window.innerWidth - mw - 8);
    left = Math.max(8, left);
    let top = r.bottom + 6;
    if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 6);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
    openMenu = menu;
    document.addEventListener('keydown', onMenuKey, true);
  });
  return btn;
}
