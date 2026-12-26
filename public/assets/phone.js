// Mesma regra de server/util.js (parsePhone); mude as duas juntas.
const DDDS = new Set('11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99'.split(' '));
export function parsePhone(v) {
  const raw = String(v ?? '').trim();
  let d = raw.replace(/\D/g, '');
  if (!d) return { error: 'Informe seu WhatsApp com DDD, ex.: (85) 99999-1234.' };
  const fake = (n) => /^(\d)\1+$/.test(n) || '01234567890'.includes(n) || '09876543210'.includes(n);
  const bad = { error: 'Este número de WhatsApp não é válido. Digite o número verdadeiro, com DDD.' };
  if (raw.startsWith('+') && !d.startsWith('55')) return d.length >= 9 && d.length <= 15 && !d.startsWith('0') && !fake(d.slice(-7)) ? { phone: `+${d}` } : bad; // outro país
  if (/^0+$/.test(d)) return bad;
  d = d.replace(/^0+/, '');
  if (d.startsWith('55') && d.length >= 12) d = d.slice(2).replace(/^0+/, '');
  if (d.length < 10) return { error: 'Número incompleto. Digite o DDD e o número, ex.: (85) 99999-1234.' };
  if (d.length > 11) return { error: 'Número com dígitos a mais. Digite só o DDD e o número, ex.: (85) 99999-1234.' };
  if (!DDDS.has(d.slice(0, 2))) return { error: 'DDD inválido. Digite o DDD e o número, ex.: (85) 99999-1234.' };
  if (d.length === 10 && /[6-9]/.test(d[2])) return { error: 'Falta o 9 na frente do número. Ex.: (85) 99999-1234.' };
  if (d.length === 11 ? d[2] !== '9' : !/[2-5]/.test(d[2])) return bad;
  if (fake(d.slice(-8))) return bad;
  return { phone: `+55${d}` };
}

/** Máscara (85) 99999-1234 enquanto digita. Número de outro país (+...) fica como está. */
export function maskPhone(input) {
  input.addEventListener('input', () => {
    if (input.value.trim().startsWith('+') || input.selectionStart !== input.value.length) return;
    let d = input.value.replace(/\D/g, '');
    if (d.startsWith('55') && d.length > 11) d = d.slice(2);
    d = d.slice(0, 11);
    const cut = d.length > 10 ? 7 : 6;
    input.value = d.length < 3 ? d : `(${d.slice(0, 2)}) ${d.length > cut ? `${d.slice(2, cut)}-${d.slice(cut)}` : d.slice(2)}`;
  });
}
