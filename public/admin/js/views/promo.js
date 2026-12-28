// Botão "Enviar promoção": cria o link pessoal com o preço escolhido e abre o WhatsApp com a mensagem.
import { h, icon, modal, spinner, errorBox, fmtMoney, fmtDate, copyText, toast, waHref } from '../ui.js';
import { get, post } from '../api.js';

const START = {
  vencido: 'Vi que você não renovou sua Wapp TV. Volte a assistir por {preco}! 📺',
  teste: 'Vi que você fez o teste da Wapp TV e ainda não assinou. Assine por {preco}! 📺',
  parou: 'Vi que você não terminou sua assinatura da Wapp TV. Liberei por {preco} para você! 📺',
  ativo: 'Tenho uma promoção para você: renove sua Wapp TV por {preco}! 📺',
};
const cents = (s) => Math.round((parseFloat(String(s).replace(/[^\d.,]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')) || 0) * 100);

/** who = { lineId } (tem acesso) ou { visitor } (veio do funil). */
export async function openPromo(who) {
  const box = h('div', { class: 'form-grid' }, spinner()); const m = modal('Enviar promoção', box);
  let d; try { d = await get(`/promo?${new URLSearchParams(who)}`); } catch (e) { box.replaceChildren(errorBox(e.message)); return; }
  const first = d.name.trim().split(/\s+/)[0] || '';
  const f = (label, el, hint) => h('div', { class: 'field' }, h('label', {}, label), el, hint ? h('span', { class: 'hint' }, hint) : null);
  const plan = h('select', { class: 'input' }, d.plans.map((p) => h('option', { value: p.id }, `${p.name} (normal ${fmtMoney(p.cents)})`)));
  const price = h('input', { class: 'input', inputmode: 'decimal', placeholder: 'Ex.: 9,90', required: true });
  const days = h('select', { class: 'input' }, [[1, 'Até amanhã'], [2, '2 dias'], [3, '3 dias'], [7, '7 dias']].map(([v, l]) => h('option', { value: v }, l))); days.value = '3';
  const text = h('textarea', { class: 'input', rows: '7', maxlength: 1000, style: 'font-family:inherit;line-height:1.5' });
  text.value = `Olá${first ? `, ${first}` : ''}! ${START[d.kind]}\n\nToque no link para pagar com Pix ou cartão:\n{link}\n\nVale até {validade}.`;
  const err = h('div', { class: 'error-box', hidden: true });
  const last = d.last ? h('div', { class: 'note-box' }, `Última promoção: ${d.last.plan} por ${fmtMoney(d.last.cents)}, em ${fmtDate(d.last.at)}. ${d.last.paid ? 'Pagou ✅' : d.last.opened ? 'Abriu o link e não pagou.' : 'Ainda não abriu o link.'}`) : null;
  const go = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Criar link');
  const form = h('form', { class: 'form-grid' }, last, f('Plano', plan), f('Preço da promoção (R$)', price, 'Vale só para este pagamento. As próximas renovações têm o preço normal.'), f('Vale por', days),
    f('Mensagem', text, 'O sistema troca {preco}, {validade} e {link}.'), d.refCommission ? h('p', { class: 'hint' }, `Atenção: esta pessoa veio por indicação. Quem indicou recebe a comissão normal (${fmtMoney(d.refCommission)} no plano de 1 mês).`) : null, err,
    h('div', { class: 'form-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => m.close() }, 'Cancelar'), go));
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); err.hidden = true;
    const c = cents(price.value);
    if (!text.value.includes('{link}')) { err.textContent = 'Deixe {link} na mensagem: é ele que abre o pagamento.'; err.hidden = false; return; }
    go.disabled = true;
    try {
      const r = await post('/promo', { ...who, planId: Number(plan.value), cents: c, days: Number(days.value) });
      const msg = text.value.replaceAll('{preco}', fmtMoney(c)).replaceAll('{validade}', fmtDate(r.until)).replaceAll('{link}', r.url);
      const wa = waHref(d.phone);
      box.replaceChildren(h('p', { style: 'margin:0' }, h('strong', {}, 'Link pronto. '), 'Confira e envie:'),
        h('div', { class: 'note-box', style: 'white-space:pre-wrap;overflow-wrap:anywhere' }, msg),
        wa ? h('a', { class: 'btn btn-primary btn-block', href: `${wa}?text=${encodeURIComponent(msg)}`, target: '_blank', rel: 'noopener noreferrer' }, icon('whatsapp', 18), 'Enviar pelo WhatsApp') : h('p', { class: 'error-box' }, 'Esta pessoa não tem WhatsApp salvo. Copie a mensagem e envie por onde preferir.'),
        h('button', { class: 'btn btn-block', type: 'button', onclick: () => copyText(msg) }, icon('copy', 18), 'Copiar mensagem'));
    } catch (ex) { err.textContent = ex.message; err.hidden = false; } finally { go.disabled = false; }
  });
  box.replaceChildren(form); price.focus();
}
