// Gerador de PDF minimalista, sem dependências externas (a rede é restrita).
// Fonte Helvetica (uma das 14 fontes padrão do PDF, não precisa embutir).
// Fontes padrão do PDF usam WinAnsiEncoding (1 byte por caractere). Por isso o
// arquivo é gravado em latin1 e o texto é normalizado para esse conjunto.
const esc = (s) => String(s)
  .replace(/[    ]/g, ' ') // espaços especiais -> espaço comum
  .replace(/[^\x00-\xFF]/g, '?')                // fora do Latin-1 -> ?
  .replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

export function createPdf() {
  const PW = 595, PH = 842, M = 48, BOTTOM = 56;
  const pages = [];
  let ops = [];
  let y = PH - M;
  const flush = () => { pages.push(ops.join('')); ops = []; y = PH - M; };
  const room = (hh) => { if (y - hh < BOTTOM) flush(); };
  const line = (s, { size = 11, font = 'F1', color = '0 0 0', indent = 0, gap = 15 } = {}) => {
    room(gap);
    ops.push(`${color} rg\nBT /${font} ${size} Tf ${M + indent} ${y} Td (${esc(s)}) Tj ET\n`);
    y -= gap;
  };

  const api = {
    title(s) { line(s, { size: 19, font: 'F2', gap: 28 }); },
    h(s) { line(s, { size: 13, font: 'F2', gap: 22 }); },
    text(s) { line(s, { size: 11, gap: 15 }); },
    muted(s) { line(s, { size: 10, color: '0.45 0.45 0.45', gap: 14 }); },
    kv(label, value) {
      room(17);
      ops.push(`0.4 0.4 0.4 rg\nBT /F1 11 Tf ${M} ${y} Td (${esc(label)}) Tj ET\n`);
      ops.push(`0 0 0 rg\nBT /F2 11 Tf ${M + 250} ${y} Td (${esc(value)}) Tj ET\n`);
      y -= 17;
    },
    spacer(n = 10) { y -= n; if (y < BOTTOM) flush(); },
    rule() { room(12); ops.push(`0.82 0.82 0.82 RG 0.8 w ${M} ${y + 5} m ${PW - M} ${y + 5} l S\n`); y -= 12; },
    build() {
      flush();
      const N = pages.length || 1;
      if (!pages.length) pages.push('');
      const pageNums = pages.map((_, i) => 5 + i * 2);
      const objs = [];
      objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
      objs[2] = `<< /Type /Pages /Kids [${pageNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${N} /MediaBox [0 0 ${PW} ${PH}] >>`;
      objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
      objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
      pages.forEach((content, i) => {
        const pageNum = 5 + i * 2, contentNum = 6 + i * 2;
        objs[pageNum] = `<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNum} 0 R >>`;
        objs[contentNum] = `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`;
      });
      let out = '%PDF-1.4\n';
      const offsets = [];
      for (let n = 1; n < objs.length; n++) {
        if (objs[n] === undefined) continue;
        offsets[n] = Buffer.byteLength(out, 'latin1');
        out += `${n} 0 obj\n${objs[n]}\nendobj\n`;
      }
      const xrefPos = Buffer.byteLength(out, 'latin1');
      const count = objs.length; // inclui o slot 0
      out += `xref\n0 ${count}\n0000000000 65535 f \n`;
      for (let n = 1; n < count; n++) {
        const off = offsets[n] ?? 0;
        out += `${String(off).padStart(10, '0')} 00000 n \n`;
      }
      out += `trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF`;
      return Buffer.from(out, 'latin1');
    },
  };
  return api;
}
