import { h, icon, toast } from '../ui.js';
import { get, put, post } from '../api.js';

const GATEWAYS = [
  ['none', 'Nenhum (checkout em esboço)'],
  ['mercadopago', 'Mercado Pago'],
  ['asaas', 'Asaas'],
  ['outro', 'Outro gateway'],
];

export async function renderCheckoutConfig() {
  const d = await get('/settings');
  const s = d.settings;
  const mp = d.mp || {};
  const asaas = d.asaas || {};
  // Seleção POR TIPO de pagamento: um gateway para o cartão, outro para o Pix.
  const cardGw = h('select', { class: 'input' }, GATEWAYS.filter(([v]) => v !== 'none').map(([v, l]) => h('option', { value: v }, l)));
  cardGw.value = s.payment_gateway_card || 'mercadopago';
  const pixGw = h('select', { class: 'input' }, GATEWAYS.filter(([v]) => v !== 'none').map(([v, l]) => h('option', { value: v }, l)));
  pixGw.value = s.payment_gateway_pix || 'mercadopago';
  const save = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    save.disabled = true;
    try { await put('/settings', { payment_gateway_card: cardGw.value, payment_gateway_pix: pixGw.value }); toast('Checkout salvo.'); }
    catch (e) { toast(e.message, 'err'); } finally { save.disabled = false; }
  } }, icon('check', 18), 'Salvar');

  // ----- Asaas (chave guardada com segurança no servidor) -----
  const asMode = h('select', { class: 'input' }, h('option', { value: 'sandbox' }, 'Sandbox (teste)'), h('option', { value: 'prod' }, 'Produção (cobrança real)'));
  asMode.value = asaas.mode || 'sandbox';
  const asKey = h('input', { class: 'input', type: 'password', value: '', maxlength: 500, autocomplete: 'off', spellcheck: 'false',
    placeholder: asaas.has_api_key ? '•••• já configurada (deixe em branco para manter)' : '$aact_... (API key secreta do Asaas)' });
  const asStatus = h('span', { class: `pill ${asaas.has_api_key ? 'active' : ''}` }, asaas.has_api_key ? 'API key configurada' : 'API key pendente');
  const asTestResult = h('div', {});
  const testAsaas = h('button', { class: 'btn', type: 'button', onclick: async () => {
    testAsaas.disabled = true;
    asTestResult.replaceChildren(h('p', { class: 'muted' }, 'Testando a conexão com o Asaas…'));
    try {
      const r = await post('/settings/asaas/test', {});
      if (!r.ok) { asTestResult.replaceChildren(h('div', { class: 'error-box' }, `❌ A chave não funcionou: ${r.error || 'erro desconhecido'}. Confira se colou a API key certa e salvou, e se o Modo (Sandbox/Produção) bate com a chave.`)); return; }
      const conta = r.account ? ` · conta: ${r.account}` : '';
      asTestResult.replaceChildren(h('div', { class: 'note-box' }, `✅ Conexão OK!${conta} Tudo certo para o Pix Automático.`));
    } catch (e) { asTestResult.replaceChildren(h('div', { class: 'error-box' }, e.message)); } finally { testAsaas.disabled = false; }
  } }, icon('signal', 18), 'Testar conexão');
  const saveAsaas = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    saveAsaas.disabled = true;
    try {
      const body = { mode: asMode.value };
      if (asKey.value.trim()) body.api_key = asKey.value.trim();
      const r = await put('/settings/asaas', body);
      asKey.value = '';
      const na = r.asaas || {};
      asStatus.className = `pill ${na.has_api_key ? 'active' : ''}`;
      asStatus.textContent = na.has_api_key ? 'API key configurada' : 'API key pendente';
      asKey.placeholder = na.has_api_key ? '•••• já configurada (deixe em branco para manter)' : '$aact_... (API key secreta do Asaas)';
      toast('Asaas salvo com segurança.');
    } catch (e) { toast(e.message, 'err'); } finally { saveAsaas.disabled = false; }
  } }, icon('check', 18), 'Salvar chave');

  // ----- Mensagem de boas-vindas (ao assinar) — fica aqui no Checkout, pois é
  // disparada no momento da compra. -----
  const wcOn = h('input', { type: 'checkbox', id: 'wc-on' }); wcOn.checked = Boolean(s.welcome_enabled);
  const wcWa = h('input', { type: 'checkbox', id: 'wc-wa' }); wcWa.checked = (s.welcome_channels || []).includes('whatsapp');
  const wcMail = h('input', { type: 'checkbox', id: 'wc-mail' }); wcMail.checked = (s.welcome_channels || []).includes('email');
  const wcMsg = h('textarea', { class: 'input', maxlength: 1000, rows: '7' }); wcMsg.value = s.welcome_message || '';
  const saveWelcome = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    saveWelcome.disabled = true;
    try {
      await put('/settings', {
        welcome_enabled: wcOn.checked, welcome_message: wcMsg.value.trim(),
        welcome_channels: [wcWa.checked ? 'whatsapp' : null, wcMail.checked ? 'email' : null].filter(Boolean),
      });
      toast('Mensagem de boas-vindas salva.');
    } catch (e) { toast(e.message, 'err'); } finally { saveWelcome.disabled = false; }
  } }, icon('check', 18), 'Salvar mensagem');

  // ----- Mercado Pago (chaves guardadas com segurança no servidor) -----
  const mpMode = h('select', { class: 'input' }, h('option', { value: 'test' }, 'Teste (sem dinheiro de verdade)'), h('option', { value: 'prod' }, 'Produção (cobrança real)'));
  mpMode.value = mp.mode || 'test';
  const mpPub = h('input', { class: 'input', value: mp.public_key || '', maxlength: 200, placeholder: 'TEST-xxxxxxxx-xxxx-...' , autocomplete: 'off', spellcheck: 'false' });
  const mpTok = h('input', { class: 'input', type: 'password', value: '', maxlength: 500, autocomplete: 'off', spellcheck: 'false',
    placeholder: mp.has_access_token ? '•••• já configurado (deixe em branco para manter)' : 'APP_USR-... ou TEST-... (secreto)' });
  const mpStatus = h('span', { class: `pill ${mp.has_access_token ? 'active' : ''}` }, mp.has_access_token ? 'Access Token configurado' : 'Access Token pendente');
  const mpTestResult = h('div', {});
  const saveMp = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
    saveMp.disabled = true;
    try {
      const body = { mode: mpMode.value, public_key: mpPub.value.trim() };
      if (mpTok.value.trim()) body.access_token = mpTok.value.trim();
      const r = await put('/settings/mp', body);
      mpTok.value = '';
      const nm = r.mp || {};
      mpStatus.className = `pill ${nm.has_access_token ? 'active' : ''}`;
      mpStatus.textContent = nm.has_access_token ? 'Access Token configurado' : 'Access Token pendente';
      mpTok.placeholder = nm.has_access_token ? '•••• já configurado (deixe em branco para manter)' : 'APP_USR-... ou TEST-... (secreto)';
      toast('Mercado Pago salvo com segurança.');
    } catch (e) { toast(e.message, 'err'); } finally { saveMp.disabled = false; }
  } }, icon('check', 18), 'Salvar chaves');
  const testMp = h('button', { class: 'btn', type: 'button', onclick: async () => {
    testMp.disabled = true;
    mpTestResult.replaceChildren(h('p', { class: 'muted' }, 'Testando a conexão com o Mercado Pago…'));
    try {
      const r = await post('/settings/mp/test', {});
      if (!r.ok) { mpTestResult.replaceChildren(h('div', { class: 'error-box' }, `❌ A chave não funcionou: ${r.error || 'erro desconhecido'}. Confira se colou o Access Token certo e salvou.`)); return; }
      const tipo = r.tokenMode === 'prod' ? 'PRODUÇÃO (cobrança real)' : r.tokenMode === 'test' ? 'TESTE' : 'desconhecido';
      const conta = r.account ? ` · conta: ${r.account}` : '';
      if (r.mismatch) {
        const certo = r.tokenMode === 'prod' ? 'Produção' : 'Teste';
        mpTestResult.replaceChildren(h('div', { class: 'error-box' },
          `⚠️ Atenção: o Access Token guardado é de ${tipo}, mas o Modo está em "${r.savedMode === 'prod' ? 'Produção' : 'Teste'}". É isso que causa o erro "Unauthorized use of live credentials". `,
          h('strong', {}, `Solução: mude o Modo para "${certo}" OU cole o Access Token do ambiente certo (apague o campo e cole de novo).`)));
      } else {
        mpTestResult.replaceChildren(h('div', { class: 'note-box' }, `✅ Conexão OK! Token de ${tipo}${conta}. ${r.methods} formas de pagamento disponíveis. Tudo certo para seguir.`));
      }
    } catch (e) { mpTestResult.replaceChildren(h('div', { class: 'error-box' }, e.message)); } finally { testMp.disabled = false; }
  } }, icon('signal', 18), 'Testar conexão');

  return h('div', {},
    h('div', { class: 'page-head' }, h('h1', {}, 'Checkout')),
    h('div', { class: 'note-box' },
      h('strong', {}, 'Como funciona: '),
      'a tela que o cliente vê (layout) é sempre a mesma. Aqui você escolhe qual "motor de pagamento" cobra o cartão e o Pix. Trocar aqui ', h('strong', {}, 'não muda nada'), ' para o cliente.'),
    h('section', { class: 'panel panel-pad form-grid' },
      h('div', { class: 'page-head' }, h('h3', {}, 'Mercado Pago'), h('div', { class: 'spacer' }), mpStatus),
      h('p', { class: 'muted' }, 'Cole aqui as chaves do Mercado Pago. O Access Token é guardado criptografado no servidor e nunca volta para a tela, nunca vai para o navegador do cliente e nunca para o GitHub. Comece pelo modo "Teste" para validar sem dinheiro de verdade.'),
      h('div', { class: 'form-grid two' },
        h('div', { class: 'field' }, h('label', {}, 'Modo'), mpMode, h('span', { class: 'hint' }, 'Use as credenciais de TESTE com o modo Teste; as de PRODUÇÃO com o modo Produção.')),
        h('div', { class: 'field' }, h('label', {}, 'Public Key'), mpPub, h('span', { class: 'hint' }, 'Pública — usada na telinha do cartão.'))),
      h('div', { class: 'field' }, h('label', {}, 'Access Token (secreto)'), mpTok, h('span', { class: 'hint' }, 'Depois de salvo não aparece mais. Para trocar, cole um novo; para manter, deixe em branco.')),
      h('div', { class: 'btn-row' }, saveMp, testMp),
      mpTestResult),
    h('section', { class: 'panel panel-pad form-grid' },
      h('div', { class: 'page-head' }, h('h3', {}, 'Asaas'), h('div', { class: 'spacer' }), asStatus),
      h('p', { class: 'muted' }, 'Cole aqui a API key do Asaas (usada para o Pix Automático). É guardada criptografada no servidor e nunca volta para a tela. Comece pelo Sandbox para testar sem dinheiro de verdade.'),
      h('div', { class: 'form-grid two' },
        h('div', { class: 'field' }, h('label', {}, 'Modo'), asMode, h('span', { class: 'hint' }, 'Sandbox para testes; Produção para cobrança real.')),
        h('div', { class: 'field' }, h('label', {}, 'API key (secreta)'), asKey, h('span', { class: 'hint' }, 'Depois de salva não aparece mais. Para trocar, cole uma nova; para manter, deixe em branco.'))),
      h('div', { class: 'btn-row' }, saveAsaas, testAsaas),
      asTestResult),
    h('section', { class: 'panel panel-pad form-grid' },
      h('h3', {}, 'Gateway por tipo de pagamento'),
      h('p', { class: 'muted' }, 'Escolha qual "motor" cobra cada forma de pagamento. Você pode trocar a qualquer momento — o cliente não vê diferença.'),
      h('div', { class: 'form-grid two' },
        h('div', { class: 'field' }, h('label', {}, '💳 Cartão'), cardGw, h('span', { class: 'hint' }, 'Quem processa o cartão (e a renovação automática no cartão).')),
        h('div', { class: 'field' }, h('label', {}, '📱 Pix'), pixGw, h('span', { class: 'hint' }, 'Quem processa o Pix (o Pix Automático recorrente só existe no Asaas).'))),
      h('div', {}, save)),
    h('section', { class: 'panel panel-pad form-grid' },
      h('h3', {}, 'Mensagem de boas-vindas (ao assinar)'),
      h('label', { class: 'check', for: 'wc-on' }, wcOn, 'Enviar uma mensagem de boas-vindas quando o cliente assinar'),
      h('p', { class: 'muted' }, 'É a mensagem com os dados de acesso enviada logo após a compra. O envio automático entra quando você ligar o e-mail e/ou o WhatsApp. Variáveis: {nome} {usuario} {senha} {plano} {ativacao} {portal} {renovar}. (A {senha} só existe aqui, na mensagem da compra.)'),
      h('div', { class: 'field' }, h('label', { for: 'wc-msg' }, 'Mensagem'), (wcMsg.id = 'wc-msg', wcMsg)),
      h('div', { class: 'btn-row' },
        h('label', { class: 'check', for: 'wc-wa' }, wcWa, 'Enviar por WhatsApp'),
        h('label', { class: 'check', for: 'wc-mail' }, wcMail, 'Enviar por e-mail')),
      h('div', {}, saveWelcome)),
    h('section', { class: 'panel panel-pad form-grid' },
      h('h3', {}, 'Próximo passo'),
      h('p', { class: 'muted' }, 'A estrutura ja esta pronta. Quando voce tiver a conta do gateway (ex.: Mercado Pago), me envie as chaves (Access Token / Public Key) e eu ligo a cobranca e a liberacao automatica do acesso, sem mexer no layout. Da para plugar qualquer gateway, nao so Mercado Pago e Asaas.')));
}
