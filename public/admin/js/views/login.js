import { h, icon } from '../ui.js';
import { post } from '../api.js';

export function renderLogin({ onSuccess }) {
  const err = h('div', { class: 'hidden', role: 'alert' });
  const user = h('input', { class: 'input', id: 'user', name: 'username', autocomplete: 'username', required: true });
  const pass = h('input', { class: 'input', id: 'pass', name: 'password', type: 'password', autocomplete: 'current-password', required: true });
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Entrar');
  const form = h('form', {},
    h('div', { class: 'field' }, h('label', { for: 'user' }, 'Usuário'), user),
    h('div', { class: 'field' }, h('label', { for: 'pass' }, 'Senha'), pass),
    err, btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    btn.disabled = true;
    err.className = 'hidden';
    try {
      await post('/auth/login', { username: user.value.trim(), password: pass.value });
      onSuccess();
    } catch (ex) {
      err.className = 'error-box';
      err.textContent = ex.message;
      pass.value = '';
      pass.focus();
    } finally {
      btn.disabled = false;
    }
  });
  setTimeout(() => user.focus(), 20);
  return h('div', { class: 'login-wrap' },
    h('div', { class: 'login panel panel-pad' },
      h('div', { class: 'brand' }, h('span', { class: 'brand-mark' }, icon('signal', 18)), 'Painel administrativo'),
      h('h1', {}, 'Entrar'),
      h('p', { class: 'muted' }, 'Acesso restrito ao administrador.'),
      h('div', { class: 'form-grid' }, form)));
}

// Primeiro acesso: nenhum administrador existe ainda. Cria o primeiro aqui mesmo.
export function renderSetup({ onSuccess }) {
  const err = h('div', { class: 'hidden', role: 'alert' });
  const user = h('input', { class: 'input', id: 's-user', autocomplete: 'username', required: true, value: 'admin' });
  const pass = h('input', { class: 'input', id: 's-pass', type: 'password', autocomplete: 'new-password', required: true, minlength: 10 });
  const conf = h('input', { class: 'input', id: 's-conf', type: 'password', autocomplete: 'new-password', required: true });
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Criar administrador');
  const form = h('form', {},
    h('div', { class: 'field' }, h('label', { for: 's-user' }, 'Usuário'), user),
    h('div', { class: 'field' }, h('label', { for: 's-pass' }, 'Senha'), pass, h('span', { class: 'hint' }, 'Mínimo de 10 caracteres.')),
    h('div', { class: 'field' }, h('label', { for: 's-conf' }, 'Repita a senha'), conf),
    err, btn);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (pass.value !== conf.value) { err.className = 'error-box'; err.textContent = 'As senhas não conferem.'; return; }
    btn.disabled = true;
    err.className = 'hidden';
    try {
      await post('/auth/setup', { username: user.value.trim(), password: pass.value });
      onSuccess();
    } catch (ex) {
      err.className = 'error-box';
      err.textContent = ex.message;
    } finally { btn.disabled = false; }
  });
  setTimeout(() => pass.focus(), 20);
  return h('div', { class: 'login-wrap' },
    h('div', { class: 'login panel panel-pad' },
      h('div', { class: 'brand' }, h('span', { class: 'brand-mark' }, icon('signal', 18)), 'Painel administrativo'),
      h('h1', {}, 'Primeiro acesso'),
      h('p', { class: 'muted' }, 'Crie o administrador do painel. Esta tela só aparece uma vez.'),
      h('div', { class: 'form-grid' }, form)));
}
