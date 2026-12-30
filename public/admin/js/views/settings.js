// Configurações divididas em 3 telas: Portal do cliente, Aplicativo Wapp TV e
// Sistema (API + senha do painel). Cada tela salva só os seus campos (o backend
// atualiza apenas o que recebe).
import { isAndroid, waBusiness, setWaBusiness } from '../wa.js';
import { tvPanel } from './tv-app.js';
import { h, icon, toast, copyText, fmtDate, fmtDateTime } from '../ui.js';
import { get, put, post } from '../api.js';

const field = (id, label, el, hint) => { el.id = id; return h('div', { class: 'field' }, h('label', { for: id }, label), el, hint ? h('span', { class: 'hint' }, hint) : null); };

// Caixa de diagnóstico do login no servidor (usa o valor atual do campo "server").
function buildDiag(server) {
  const diagUser = h('input', { class: 'input', placeholder: 'usuário de um cliente', autocomplete: 'off' });
  const diagPass = h('input', { class: 'input', placeholder: 'senha desse cliente', autocomplete: 'off' });
  const diagResult = h('div', {});
  const diagBtn = h('button', { class: 'btn', type: 'button' }, icon('signal', 18), 'Testar login no servidor');
  diagBtn.onclick = async () => {
    diagResult.replaceChildren(h('p', { class: 'muted' }, 'Testando a partir do servidor…'));
    try {
      const r = await post('/diagnose-server', { server_url: server.value.trim(), username: diagUser.value.trim(), password: diagPass.value });
      let msg, kind;
      if (r.ok) { msg = '✅ O servidor aceitou o login (auth = 1). O login do cliente deve funcionar com este endereço.'; kind = 'ok'; }
      else if (r.network) { msg = `❌ O servidor de streaming não respondeu ao painel. Detalhe: ${r.error}. Isso costuma ser bloqueio ao endereço do Render.`; kind = 'err'; }
      else if (r.isJson && (r.auth === 0 || r.auth === '0')) { msg = '⚠️ O servidor respondeu, mas recusou este usuário/senha (auth = 0). Confira as credenciais do cliente.'; kind = 'err'; }
      else { msg = `⚠️ O servidor respondeu algo que não é o login padrão (status ${r.status}). Trecho recebido: "${(r.snippet || '').slice(0, 160)}". Isso costuma ser uma página de bloqueio ao Render.`; kind = 'err'; }
      let apiMsg = null;
      if (r.api) {
        if (r.api.matches) apiMsg = h('div', { class: 'note-box', style: 'margin-top:8px' }, '✅ Pela API do fornecedor o login TAMBÉM funciona (a API entrega a senha e ela confere).');
        else if (!r.api.found) apiMsg = h('div', { class: 'error-box', style: 'margin-top:8px' }, '⚠️ Pela API: este usuário não foi encontrado na lista do fornecedor.');
        else if (!r.api.hasPassword) apiMsg = h('div', { class: 'error-box', style: 'margin-top:8px' }, '⚠️ Pela API: o usuário existe, mas o fornecedor NÃO entrega a senha.');
        else apiMsg = h('div', { class: 'error-box', style: 'margin-top:8px' }, '⚠️ Pela API: o usuário existe e tem senha, mas ela NÃO confere com a digitada no teste.');
      }
      diagResult.replaceChildren(h('div', { class: kind === 'ok' ? 'note-box' : 'error-box' }, msg), apiMsg);
    } catch (ex) { diagResult.replaceChildren(h('div', { class: 'error-box' }, ex.message)); }
  };
  return h('div', { class: 'panel panel-pad form-grid', style: 'margin-top:12px' },
    h('p', { class: 'muted' }, 'Problema no login do cliente? Teste aqui, com usuário e senha de um cliente real, se o seu servidor aceita o login a partir deste painel.'),
    h('div', { class: 'form-grid two' },
      h('div', { class: 'field' }, h('label', {}, 'Usuário (teste)'), diagUser),
      h('div', { class: 'field' }, h('label', {}, 'Senha (teste)'), diagPass)),
    h('div', {}, diagBtn),
    diagResult);
}

// ---------- Portal do cliente ----------
export async function renderPortalConfig() {
  const { settings: s, portalCount: pc } = await get('/settings');
  const company = h('input', { class: 'input', value: s.company_name, maxlength: 80, required: true });
  const wa = h('input', { class: 'input', value: s.support_whatsapp, inputmode: 'tel', placeholder: '+5585999999999' });
  const hours = h('input', { class: 'input', value: s.support_hours, maxlength: 120 });
  const msg = h('textarea', { class: 'input', maxlength: 300 }); msg.value = s.whatsapp_message;
  const allowPwd = h('input', { type: 'checkbox', id: 'allow-pwd' }); allowPwd.checked = Boolean(s.allow_client_password_change);
  const allowPkg = h('input', { type: 'checkbox', id: 'allow-pkg' }); allowPkg.checked = Boolean(s.allow_client_package_change);
  const onlyCk = h('input', { type: 'checkbox', id: 'only-ck' }); onlyCk.checked = Boolean(s.portal_checkout_only);
  const blockedUsers = h('textarea', { class: 'input', maxlength: 4000, rows: '3', placeholder: 'teste_google\noutro_usuario' });
  blockedUsers.value = (s.portal_blocked_usernames || []).join('\n');
  const blockBefore = h('input', { class: 'input', type: 'date', id: 's-block-before', value: s.portal_block_created_before || '' });
  const allowedUsers = h('textarea', { class: 'input', id: 's-allowed-users', maxlength: 20000, rows: '4', placeholder: 'cliente_antigo1\ncliente_antigo2' });
  allowedUsers.value = (s.portal_allowed_usernames || []).join('\n');

  const faqList = h('div', { class: 'form-grid' });
  const addFaq = (q = '', a = '') => {
    const qi = h('input', { class: 'input', value: q, maxlength: 200, placeholder: 'Pergunta', 'aria-label': 'Pergunta' });
    const ai = h('textarea', { class: 'input', maxlength: 2000, placeholder: 'Resposta', 'aria-label': 'Resposta' }); ai.value = a;
    const item = h('div', { class: 'panel panel-pad form-grid' }, qi, ai,
      h('div', {}, h('button', { type: 'button', class: 'btn btn-ghost btn-sm btn-danger', onclick: () => item.remove() }, icon('trash', 16), 'Remover')));
    item._get = () => ({ q: qi.value.trim(), a: ai.value.trim() });
    faqList.append(item);
  };
  (s.faq || []).forEach((x) => addFaq(x.q, x.a));

  const save = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Salvar');
  const form = h('form', { class: 'panel' },
    h('div', { class: 'form-section' }, h('h3', {}, 'Empresa e atendimento'),
      h('div', { class: 'form-grid two' },
        field('s-company', 'Nome da empresa', company, 'Aparece no topo da área do cliente.'),
        field('s-wa', 'WhatsApp do suporte (com DDI)', wa, 'Usado nos botões de WhatsApp do portal e do app.'),
        field('s-hours', 'Horário de atendimento', hours),
        h('div', { class: 'full' }, field('s-msg', 'Mensagem inicial no WhatsApp', msg)))),
    h('div', { class: 'form-section' }, h('h3', {}, 'Permissões do cliente'),
      h('label', { class: 'check', for: 'allow-pwd' }, allowPwd, 'Permitir que o cliente troque a própria senha'),
      h('p', { class: 'muted' }, 'É a mesma senha usada nos aplicativos. O cliente sempre pode alterar nome, e-mail e WhatsApp.'),
      h('label', { class: 'check', for: 'allow-pkg' }, allowPkg, 'Permitir que o cliente troque o próprio pacote'),
      h('p', { class: 'muted' }, 'O cliente escolhe o pacote pelo nome e o sistema muda IPTV e P2P de uma vez. Use com cuidado: a troca vale na hora.'),
      h('label', { class: 'check', for: 'only-ck' }, onlyCk, 'Só entra no portal quem ativou a conta pelo checkout'),
      h('p', { class: 'muted' }, `Teste, compra ou renovação pelo site. As outras contas veem "Solicite um novo acesso" e o botão do suporte; o aplicativo continua normal.${pc ? ` Hoje: ${pc.ok} pelo checkout ou liberada(s), ${pc.no} de fora.` : ''}`),
      h('div', { class: 'field', style: 'margin-top:14px' },
        h('label', {}, 'Contas somente-app (sem acesso ao portal)'),
        blockedUsers,
        h('span', { class: 'hint' }, 'Um usuário por linha. Essas contas funcionam no aplicativo normalmente, mas NÃO entram no portal do cliente. Útil para a conta de teste da Play Store.')),
      h('div', { class: 'field', style: 'margin-top:14px' },
        h('label', { for: 's-block-before' }, 'Bloquear no portal contas criadas antes de'),
        blockBefore,
        h('span', { class: 'hint' }, 'Só vale com a opção do checkout desligada. Quem ativou pelo checkout entra sempre. Deixe vazio para não bloquear ninguém.')),
      h('div', { class: 'field', style: 'margin-top:14px' },
        h('label', { for: 's-allowed-users' }, 'Exceções: podem acessar o portal mesmo assim'),
        allowedUsers,
        h('span', { class: 'hint' }, 'Um usuário por linha. Estes clientes entram no portal mesmo sem ter ativado pelo checkout.'))),
    h('div', { class: 'form-section' }, h('h3', {}, 'Perguntas frequentes'), faqList,
      h('button', { type: 'button', class: 'btn btn-sm', onclick: () => addFaq() }, icon('plus', 16), 'Adicionar pergunta')),
    h('div', { class: 'form-actions' }, save));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); save.disabled = true;
    try {
      await put('/settings', {
        company_name: company.value.trim(), support_whatsapp: wa.value.trim(), support_hours: hours.value.trim(),
        whatsapp_message: msg.value.trim(), allow_client_password_change: allowPwd.checked, allow_client_package_change: allowPkg.checked,
        portal_checkout_only: onlyCk.checked, portal_blocked_usernames: blockedUsers.value,
        portal_block_created_before: blockBefore.value,
        portal_allowed_usernames: allowedUsers.value,
        faq: [...faqList.children].map((x) => x._get()).filter((x) => x.q && x.a),
      });
      toast('Portal do cliente salvo.');
    } catch (ex) { toast(ex.message, 'err'); } finally { save.disabled = false; }
  });

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Portal do cliente')),
    h('p', { class: 'muted' }, 'Configura a área do cliente (login na web). Os aplicativos recomendados e as logos ficam em "Apps do portal".'),
    form);
}

// Chave liga/desliga. `onChange(novoValor)` salva; se falhar, a chave volta.
function switchBtn(label, on, onChange) {
  const b = h('button', { class: 'app-switch', type: 'button', role: 'switch', 'aria-label': label });
  const set = (v) => { b.setAttribute('aria-checked', String(v)); b.dataset.on = v ? '1' : ''; };
  set(on);
  b.onclick = async () => {
    const v = !b.dataset.on;
    b.disabled = true; set(v);
    try { await onChange(v); } catch (ex) { set(!v); toast(ex.message, 'err'); } finally { b.disabled = false; }
  };
  return { el: b, set, isOn: () => Boolean(b.dataset.on) };
}
const switchRow = (title, hint, sw) => h('div', { class: 'switch-row' },
  h('div', {}, h('strong', {}, title), hint ? h('span', { class: 'hint' }, hint) : null), sw.el);

// Botões que podem ser escondidos do app. Cada chave salva na hora.
const APP_BUTTONS = [
  ['login_create', 'Criar conta', 'Tela inicial (login)'],
  ['login_renew', 'Renovar conta', 'Tela inicial (login)'],
  ['renew', 'Renovar / Assinar', 'Configurações do app'],
  ['password', 'Alterar senha no portal', 'Configurações do app'],
  ['site', 'Nosso site', 'Configurações do app'],
  ['support', 'Suporte (WhatsApp)', 'Configurações do app'],
];
function appButtonsPanel(saved = {}) {
  const sws = {};
  const allBtn = h('button', { class: 'btn', type: 'button' });
  const refresh = () => { allBtn.textContent = Object.values(sws).some((s) => s.isOn()) ? 'Desativar todos' : 'Ativar todos'; };
  const rows = APP_BUTTONS.map(([key, title, where]) => {
    sws[key] = switchBtn(title, saved[key] !== false, async (v) => {
      await put('/settings', { app_buttons: { [key]: v } });
      refresh(); toast(`"${title}" ${v ? 'ativado' : 'desativado'} no app.`);
    });
    return switchRow(title, where, sws[key]);
  });
  allBtn.onclick = async () => {
    const v = !Object.values(sws).some((s) => s.isOn());
    allBtn.disabled = true;
    try {
      await put('/settings', { app_buttons: Object.fromEntries(APP_BUTTONS.map(([k]) => [k, v])) });
      Object.values(sws).forEach((s) => s.set(v));
      refresh(); toast(v ? 'Todos os botões ativados.' : 'Todos os botões desativados.');
    } catch (ex) { toast(ex.message, 'err'); } finally { allBtn.disabled = false; }
  };
  refresh();
  return h('div', { class: 'panel panel-pad' }, h('h3', {}, 'Ativar e desativar botões do app'),
    h('p', { class: 'muted' }, 'Desativado, o botão some do aplicativo. Salva na hora e vale quando o cliente abrir ou voltar para o app (versão 1.9.26 ou mais nova). O botão "Renovar" dos avisos de acesso vencido continua aparecendo.'),
    rows, h('div', { class: 'btn-row', style: 'margin-top:12px' }, allBtn));
}

// Download do Android pelo site, enquanto o app não está na Play Store.
function apkPanel(on) {
  const sw = switchBtn('Botão "Baixar para Android"', on, async (v) => {
    await put('/settings', { apk_download: v });
    toast(`Download pelo site ${v ? 'ativado' : 'desativado'}.`);
  });
  return h('div', { class: 'panel panel-pad' }, h('h3', {}, 'Baixar o app pelo site (Android)'),
    switchRow('Botão "Baixar para Android"', 'Aparece depois da compra ou do teste, no site (Como baixar → Celular) e no portal (Apps & TV). Desligue quando o app sair na Play Store.', sw),
    h('div', { class: 'btn-row', style: 'margin-top:12px' }, h('a', { class: 'btn', href: '/baixar/', target: '_blank', rel: 'noopener' }, 'Ver a página')));
}

// Conta ADM de teste: entra no app e vê só o catálogo fictício.
function demoPanel(acc) {
  const user = h('input', { class: 'input', value: acc.username, maxlength: 40, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', required: true });
  const pass = h('input', { class: 'input', value: acc.password, maxlength: 40, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', required: true });
  const sw = switchBtn('Conta ADM de teste', acc.enabled, async (v) => {
    await put('/demo-account', { enabled: v }); toast(v ? 'Conta de teste ativada.' : 'Conta de teste desativada.');
  });
  const save = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Salvar usuário e senha');
  const copy = h('button', { class: 'btn', type: 'button', onclick: () => copyText(`Usuário: ${user.value.trim()}\nSenha: ${pass.value.trim()}`) }, 'Copiar');
  const form = h('form', { class: 'panel panel-pad' }, h('h3', {}, 'Conta ADM de teste do app'),
    h('p', { class: 'muted' }, 'Entre no aplicativo com este usuário e senha para ver 5 filmes, 5 séries e 5 canais fictícios. Todos abrem no player com o vídeo "Conteúdo fora do ar".'),
    switchRow('Permitir o login desta conta', null, sw),
    h('div', { class: 'form-grid two', style: 'margin-top:12px' }, field('d-user', 'Usuário', user), field('d-pass', 'Senha', pass)),
    h('div', { class: 'btn-row', style: 'margin-top:12px' }, save, copy));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); save.disabled = true;
    try { await put('/demo-account', { username: user.value.trim(), password: pass.value.trim() }); toast('Conta de teste salva.'); }
    catch (ex) { toast(ex.message, 'err'); } finally { save.disabled = false; }
  });
  return form;
}

// ---------- Aplicativo Wapp TV (app do celular) ----------
export async function renderAppConfig() {
  const [{ settings: s }, demo, tv] = await Promise.all([get('/settings'), get('/demo-account'), get('/tv-report')]);
  const server = h('input', { class: 'input', type: 'url', value: s.server_url || '', maxlength: 500, placeholder: 'http://seu-servidor:8080/get.php?username=USUARIO&password=SENHA&type=m3u_plus' });
  const serverBackup = h('input', { class: 'input', type: 'url', value: s.server_url_backup || '', maxlength: 500, placeholder: 'http://servidor-reserva:8080' });
  const swapBtn = h('button', { class: 'btn', type: 'button', onclick: async () => {
    if (!server.value.trim() && !serverBackup.value.trim()) return toast('Preencha os dois endereços antes de trocar.', 'err');
    swapBtn.disabled = true;
    try {
      await put('/settings', { server_url: serverBackup.value.trim(), server_url_backup: server.value.trim() });
      const a = server.value; server.value = serverBackup.value; serverBackup.value = a;
      toast('Pronto! O reserva virou o principal. Todos os apps já usam o novo.');
    } catch (ex) { toast(ex.message, 'err'); } finally { swapBtn.disabled = false; }
  } }, icon('refresh', 18), 'Trocar: usar o reserva como principal');
  const createUrl = h('input', { class: 'input', type: 'url', value: s.renew_url || '', maxlength: 500, placeholder: 'https://seusite.com.br/assinar' });
  const renewText = h('input', { class: 'input', maxlength: 30, value: s.app_renew_button_text || '', placeholder: 'Renovar / Assinar' });
  const renewUrl2 = h('input', { class: 'input', type: 'url', value: s.renovar_url || '', maxlength: 500, placeholder: 'https://seusite.com.br/renovar' });
  const portalLink = h('input', { class: 'input', type: 'url', value: s.site_url || '', maxlength: 500, placeholder: 'https://seupainel.com.br/area-cliente/' });
  const siteApp = h('input', { class: 'input', type: 'url', value: s.app_site_url || '', maxlength: 500, placeholder: 'https://seusite.com.br' });
  const playUrl = h('input', { class: 'input', type: 'url', value: s.playstore_url || '', maxlength: 500, placeholder: 'https://play.google.com/store/apps/...' });
  const appleUrl = h('input', { class: 'input', type: 'url', value: s.appstore_url || '', maxlength: 500, placeholder: 'https://apps.apple.com/...' });
  const cfgUrl = `${location.origin}/app-config.json`;

  const save = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Salvar');
  const form = h('form', { class: 'panel' },
    h('div', { class: 'form-section' }, h('h3', {}, 'Servidor de acesso'),
      field('s-server', 'Endereço do servidor (principal)', server, 'O app usa este endereço. Trocar aqui atualiza todos os apps na hora, sem reinstalar.'),
      field('s-server-bk', 'Servidor reserva (backup)', serverBackup, 'Guarde aqui um servidor de reserva. Se o principal cair, clique no botão abaixo e o reserva vira o principal na hora.'),
      h('div', { class: 'btn-row' }, swapBtn),
      buildDiag(server)),
    h('div', { class: 'form-section' }, h('h3', {}, 'Botões e links do app'),
      h('p', { class: 'muted' }, 'Lidos pelo app ao abrir, pelo endereço ', h('code', {}, cfgUrl), '. Trocar aqui atualiza todos os apps na hora, sem republicar na loja. O nome "Wapp TV" é fixo no app.'),
      h('div', { class: 'form-grid two' },
        field('s-createurl', 'Botão "Criar conta / Assinar" (novo cliente)', createUrl, 'Abre quando o cliente toca em "Criar conta". Use o link da sua página de assinatura.'),
        field('s-renewtext', 'Texto do botão "Renovar / Assinar" (cliente já logado no app)', renewText, 'O que aparece escrito no botão dentro do app (tela inicial, Configurações e aviso de vencimento). Vazio = "Renovar / Assinar". Até 30 caracteres. Vale na próxima vez que o cliente abrir o app.'),
        field('s-renewurl', 'Botão "Renovar conta" (cliente atual)', renewUrl2, 'Abre quando o cliente toca em "Renovar". Destino DIFERENTE do "Assinar". Se deixar vazio, usa o link de Assinar.'),
        field('s-portal', 'Link da área do cliente (portal)', portalLink, 'Usado no botão "Alterar senha no portal" e nas mensagens.'),
        field('s-siteapp', 'Botão "Nosso site"', siteApp, 'Abre nas Configurações do app, em "Nosso site".'),
        field('s-play', 'Link do app na Google Play', playUrl, 'Usado nos botões "Baixar na Play Store" (no checkout e na tela de acesso). Vazio = mostra "ainda não disponível".'),
        field('s-apple', 'Link do app na App Store (Apple)', appleUrl, 'Usado nos botões "Baixar na App Store". Vazio = mostra "ainda não disponível".')),
      h('p', { class: 'muted' }, 'O botão "Ajuda" do app usa o WhatsApp do suporte (configurado em "Portal do cliente").')),
    h('div', { class: 'form-actions' }, save));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); save.disabled = true;
    try {
      await put('/settings', {
        server_url: server.value.trim(), server_url_backup: serverBackup.value.trim(),
        renew_url: createUrl.value.trim(), renovar_url: renewUrl2.value.trim(), site_url: portalLink.value.trim(), app_site_url: siteApp.value.trim(),
        playstore_url: playUrl.value.trim(), appstore_url: appleUrl.value.trim(),
        app_renew_button_text: renewText.value.trim(),
      });
      toast('Aplicativo Wapp TV salvo.');
    } catch (ex) { toast(ex.message, 'err'); } finally { save.disabled = false; }
  });

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Aplicativo Wapp TV')),
    h('p', { class: 'muted' }, 'Configurações lidas pelo aplicativo de celular/TV.'),
    h('div', { class: 'stack' }, tvPanel(tv, { switchBtn, switchRow }), apkPanel(s.apk_download !== false), appButtonsPanel(s.app_buttons), demoPanel(demo), form));
}

// ---------- Sistema: conexão com a API + senha do painel ----------
// Qual WhatsApp os botões do painel abrem neste celular (ver wa.js).
const waPanel = () => h('div', { class: 'panel panel-pad' }, h('h3', {}, 'WhatsApp dos botões'),
  switchRow('Abrir no WhatsApp Business', isAndroid ? 'Vale para todos os botões de WhatsApp do painel, neste celular. Desligado: abre o WhatsApp normal.' : 'Funciona só no celular Android. Neste aparelho, abre o WhatsApp que estiver em uso.',
    switchBtn('Abrir no WhatsApp Business', waBusiness(), async (v) => { setWaBusiness(v); toast(v ? 'Os botões agora abrem o WhatsApp Business.' : 'Os botões agora abrem o WhatsApp normal.'); })));

export async function renderSettings() {
  const { api: apiCfg } = await get('/settings');

  const cur = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true });
  const next = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', minlength: 10, required: true });
  const conf = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', required: true });
  const pwBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Alterar senha');
  const pwForm = h('form', { class: 'panel' },
    h('div', { class: 'form-section' }, h('h3', {}, 'Senha do painel'),
      h('div', { class: 'form-grid' }, field('p-cur', 'Senha atual', cur), field('p-new', 'Nova senha', next, 'Mínimo de 10 caracteres.'), field('p-conf', 'Repita a nova senha', conf))),
    h('div', { class: 'form-actions' }, pwBtn));
  pwForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (next.value !== conf.value) return toast('As senhas novas não conferem.', 'err');
    pwBtn.disabled = true;
    try { await post('/auth/password', { current: cur.value, next: next.value }); pwForm.reset(); toast('Senha alterada.'); }
    catch (ex) { toast(ex.message, 'err'); } finally { pwBtn.disabled = false; }
  });

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Configurações do sistema')),
    h('div', { class: 'grid grid-main' }, h('div', { class: 'form-grid' }, waPanel(), backupPanel(await get('/backup')), apiPanel(apiCfg)), h('div', {}, pwForm)));
}

// Cópia de segurança: o dono baixa quando quiser.
function backupPanel(st) {
  const pw = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', required: true });
  const btn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Baixar cópia de segurança');
  const last = h('p', { class: st.last ? 'muted' : 'note-box' }, st.last ? `Última cópia baixada: ${fmtDateTime(st.last)}.` : 'Você ainda não baixou nenhuma cópia.');
  const form = h('form', { class: 'panel' },
    h('div', { class: 'form-section' }, h('h3', {}, 'Cópia de segurança'),
      h('p', { class: 'muted' }, 'Clientes, pedidos, comissões, cupons e ajustes em um arquivo só, protegido pela sua senha. Guarde fora deste celular, como no Google Drive.'), last,
      field('b-pw', 'Senha do painel', pw, 'Anote esta senha: só com ela dá para abrir a cópia depois, mesmo que você troque a senha do painel.'),
      st.daily.length ? h('p', { class: 'muted' }, `Cópias diárias guardadas no servidor: ${st.daily.length} (a última de ${fmtDate(st.daily[0])}).`) : null),
    h('div', { class: 'form-actions' }, btn));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); btn.disabled = true; btn.textContent = 'Preparando…';
    try {
      const r = await post('/backup', { password: pw.value });
      const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0))], { type: 'application/octet-stream' }));
      const a = h('a', { href: url, download: r.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
      form.reset(); last.className = 'muted'; last.textContent = 'Cópia baixada agora. Guarde o arquivo em um lugar seguro.'; toast('Cópia baixada.');
    } catch (ex) { toast(ex.message, 'err'); } finally { btn.disabled = false; btn.textContent = 'Baixar cópia de segurança'; }
  });
  return form;
}

// Conexão com a API do fornecedor.
function apiPanel(c) {
  const base = h('input', { class: 'input', type: 'url', value: c.base_url || '', placeholder: 'https://mcapi.knewcms.com:2087', maxlength: 300 });
  const mode = h('select', { class: 'input' },
    h('option', { value: 'api_key_header' }, 'API Key no cabeçalho x-api-key (recomendada)'),
    h('option', { value: 'api_key_bearer' }, 'API Key como Authorization: Bearer'),
    h('option', { value: 'jwt' }, 'Usuário e senha (token JWT)'));
  mode.value = c.auth_mode || 'api_key_header';
  const key = h('input', { class: 'input', type: 'password', autocomplete: 'off', placeholder: c.has_api_key ? `Salva: ${c.api_key_masked} — digite só para trocar` : 'wz_...' });
  const user = h('input', { class: 'input', value: c.username || '', autocomplete: 'off', maxlength: 120 });
  const pass = h('input', { class: 'input', type: 'password', autocomplete: 'new-password', placeholder: c.has_password ? 'Salva — digite só para trocar' : '' });
  const jwtBox = h('div', { class: 'form-grid two' }, field('a-user', 'Usuário da API', user), field('a-pass', 'Senha da API', pass));
  const keyBox = h('div', {}, field('a-key', 'API Key', key, 'Gere uma chave nova no painel do fornecedor. Ela fica guardada só no servidor.'));
  const sync = () => { jwtBox.hidden = mode.value !== 'jwt'; keyBox.hidden = mode.value === 'jwt'; };
  mode.addEventListener('change', sync); sync();
  const status = h('p', { class: c.configured ? 'muted' : 'note-box' }, c.configured ? 'Conexão configurada.' : 'A conexão com a API ainda não está configurada.');
  const save = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Salvar conexão');
  const test = h('button', { class: 'btn', type: 'button' }, 'Testar conexão');
  const result = h('div', { class: 'hidden', role: 'status' });
  const form = h('form', { class: 'panel' },
    h('div', { class: 'form-section' }, h('h3', {}, 'Conexão com a API do fornecedor'), status,
      h('div', { class: 'form-grid' },
        field('a-base', 'URL base da API', base),
        field('a-mode', 'Forma de autenticação', mode, 'A chave no cabeçalho x-api-key funciona em todos os endpoints. Deixe nesta opção; só troque se o teste pedir.'),
        keyBox, jwtBox),
      result),
    h('div', { class: 'form-actions' }, test, save));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); save.disabled = true;
    try {
      const body = { base_url: base.value.trim(), auth_mode: mode.value, username: user.value.trim() };
      if (key.value.trim()) body.api_key = key.value.trim();
      if (pass.value) body.password = pass.value;
      const r = await put('/settings/api', body);
      key.value = ''; pass.value = '';
      key.placeholder = r.api.has_api_key ? `Salva: ${r.api.api_key_masked} — digite só para trocar` : 'wz_...';
      status.className = r.api.configured ? 'muted' : 'note-box';
      status.textContent = r.api.configured ? 'Conexão configurada.' : 'A conexão com a API ainda não está configurada.';
      toast('Conexão salva. Clique em "Testar conexão".');
    } catch (ex) { toast(ex.message, 'err'); } finally { save.disabled = false; }
  });
  test.addEventListener('click', async () => {
    test.disabled = true; result.className = 'muted'; result.textContent = 'Testando…';
    try {
      const r = await post('/settings/api/test');
      result.className = r.ok ? 'note-box' : 'error-box';
      result.textContent = r.ok ? `${r.message} (${r.lines} cliente(s) na primeira página, ${r.ms} ms)` : r.message;
    } catch (ex) { result.className = 'error-box'; result.textContent = ex.message; } finally { test.disabled = false; }
  });
  return form;
}
