// Builds a branded one-or-more page PDF summary in the phone, no add-ons needed.
// Uses the PDF's built-in Helvetica font, Letter size.
import { summarize, detailRows } from './summary.js';
import { COMPANY } from './config.js';

const W = 612, H = 792, M = 40, BOTTOM = 56;
const AMBER = '1 0.702 0', INK = '0.07 0.09 0.11', GREY = '0.42 0.46 0.5', LINE = '0.82 0.85 0.88', FILL = '0.94 0.95 0.96';

// Approximate Helvetica character widths (per 1pt of font size) for line wrapping.
function charW(ch, bold) {
  let w;
  if (' ijl.,:;!|\'`'.includes(ch)) w = 0.28;
  else if ('ftrI()[]-'.includes(ch)) w = 0.35;
  else if ('mwMW'.includes(ch)) w = 0.85;
  else if (/[A-Z]/.test(ch)) w = 0.68;
  else if (/[0-9]/.test(ch)) w = 0.56;
  else w = 0.53;
  return bold ? w * 1.06 : w;
}
const textW = (s, size, bold) => [...s].reduce((n, c) => n + charW(c, bold), 0) * size;

// PDF text: only Latin-1 characters; swap common typographic ones.
function clean(s) {
  return String(s ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-')
    .replace(/…/g, '...').replace(/[\r\n\t]+/g, ' ').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
}
const pdfStr = s => clean(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

function wrap(s, width, size, bold) {
  const words = clean(s).split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const tryLine = line ? `${line} ${word}` : word;
    if (textW(tryLine, size, bold) <= width || !line) line = tryLine;
    else { lines.push(line); line = word; }
  }
  lines.push(line);
  // hard-split anything still too wide (very long words)
  return lines.flatMap(l => {
    if (textW(l, size, bold) <= width) return [l];
    const out = []; let cur = '';
    for (const ch of l) { if (textW(cur + ch, size, bold) > width && cur) { out.push(cur); cur = ch; } else cur += ch; }
    return [...out, cur];
  });
}

class Doc {
  constructor() { this.pages = []; this.addPage(); }
  addPage() { this.ops = []; this.pages.push(this.ops); this.y = H - M; }
  text(x, y, s, { size = 10, bold = false, color = INK, align = 'left', width = 0 } = {}) {
    let tx = x;
    if (align === 'right') tx = x + width - textW(clean(s), size, bold);
    this.ops.push(`BT ${color} rg /${bold ? 'F2' : 'F1'} ${size} Tf ${tx.toFixed(2)} ${y.toFixed(2)} Td (${pdfStr(s)}) Tj ET`);
  }
  rect(x, y, w, h, color) { this.ops.push(`${color} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`); }
  line(x1, y1, x2, y2, color = LINE, width = 0.6) { this.ops.push(`${color} RG ${width} w ${x1} ${y1.toFixed(2)} m ${x2} ${y2.toFixed(2)} l S`); }
  need(h) { if (this.y - h < BOTTOM) { this.addPage(); return true; } return false; }

  heading(s) {
    this.need(40);
    this.y -= 22;
    this.text(M, this.y, s, { size: 13, bold: true });
    this.y -= 8;
  }

  // cols: [{ label, w, align }]; rows: arrays of strings/numbers; bold: row indexes
  table(cols, rows, { bold = [] } = {}) {
    const size = 9, lh = 11.5, pad = 5;
    const drawHeader = () => {
      const h = lh + pad * 2;
      this.rect(M, this.y - h, W - 2 * M, h, FILL);
      let x = M;
      for (const c of cols) { this.text(x + 4, this.y - pad - 8.5, c.label, { size, bold: true, align: c.align, width: c.w - 8 }); x += c.w; }
      this.y -= h;
    };
    drawHeader();
    rows.forEach((r, ri) => {
      const isBold = bold.includes(ri);
      const cells = r.map((v, ci) => wrap(v === '' || v == null ? '' : String(v), cols[ci].w - 8, size, isBold));
      const h = Math.max(...cells.map(c => c.length)) * lh + pad * 2;
      if (this.need(h)) drawHeader();
      let x = M;
      cells.forEach((lines, ci) => {
        lines.forEach((l, li) => this.text(x + 4, this.y - pad - 8.5 - li * lh, l, { size, bold: isBold, align: cols[ci].align, width: cols[ci].w - 8 }));
        x += cols[ci].w;
      });
      this.y -= h;
      this.line(M, this.y, W - M, this.y);
    });
  }

  build() {
    const total = this.pages.length;
    const objs = [];
    objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
    const kids = [];
    this.pages.forEach((ops, i) => {
      // footer on every page
      const foot = [];
      foot.push(`${LINE} RG 0.6 w ${M} 40 m ${W - M} 40 l S`);
      foot.push(`BT ${GREY} rg /F1 8 Tf ${M} 28 Td (${pdfStr(`${COMPANY.name}  |  ${COMPANY.phone}  |  ${COMPANY.email}`)}) Tj ET`);
      const pg = `Page ${i + 1} of ${total}`;
      foot.push(`BT ${GREY} rg /F1 8 Tf ${(W - M - textW(pg, 8)).toFixed(2)} 28 Td (${pg}) Tj ET`);
      const stream = [...ops, ...foot].join('\n');
      const pageNo = 5 + i * 2, contentNo = pageNo + 1;
      kids.push(`${pageNo} 0 R`);
      objs[pageNo] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentNo} 0 R >>`;
      objs[contentNo] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
    });
    objs[2] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${total} >>`;
    let out = '%PDF-1.4\n%\xE2\xE3\xCF\xD3\n';
    const offsets = [];
    for (let i = 1; i < objs.length; i++) { offsets[i] = out.length; out += `${i} 0 obj\n${objs[i]}\nendobj\n`; }
    const xref = out.length;
    out += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offsets.slice(1).map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
    out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xFF;
    return bytes;
  }
}

const fmtDate = iso => { if (!iso) return ''; const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-CA', { year: 'numeric', month: 'long', day: 'numeric' }); };

export function visitToPdf(v) {
  const s = summarize(v);
  const doc = new Doc();

  // Header band
  doc.rect(0, H - 8, W, 8, AMBER);
  doc.text(M, H - 50, COMPANY.name, { size: 22, bold: true });
  doc.text(W - M - 200, H - 40, COMPANY.phone, { size: 10, align: 'right', width: 200 });
  doc.text(W - M - 200, H - 54, COMPANY.email, { size: 10, align: 'right', width: 200 });
  doc.text(M, H - 70, 'Lighting inventory - site walk summary', { size: 11, color: GREY });
  doc.line(M, H - 82, W - M, H - 82, AMBER, 1.5);
  doc.y = H - 108;

  // Visit details
  doc.text(M, doc.y, v.building || 'Untitled building', { size: 16, bold: true });
  doc.y -= 18;
  const details = [
    v.address, [v.type, fmtDate(v.date)].filter(Boolean).join('  |  '), v.contact ? `Contact: ${v.contact}` : '',
  ].filter(Boolean);
  for (const d of details) { doc.text(M, doc.y, d, { size: 10.5, color: GREY }); doc.y -= 14; }

  // Totals tiles
  doc.y -= 6;
  const tiles = [[s.totals.fixtures, 'Light fixtures'], [s.totals.emergency, 'Emergency lights'], [s.totals.exitTotal, `Exit signs (${s.totals.exitLed} already LED)`]];
  const tw = (W - 2 * M - 20) / 3;
  tiles.forEach(([n, label], i) => {
    const x = M + i * (tw + 10);
    doc.rect(x, doc.y - 52, tw, 52, FILL);
    doc.rect(x, doc.y - 52, 4, 52, AMBER);
    doc.text(x + 14, doc.y - 26, String(n), { size: 20, bold: true });
    doc.text(x + 14, doc.y - 42, label, { size: 9, color: GREY });
  });
  doc.y -= 60;

  if (v.note) {
    doc.heading('Visit notes');
    for (const l of wrap(v.note, W - 2 * M, 10)) { doc.need(14); doc.y -= 13; doc.text(M, doc.y, l, { size: 10 }); }
  }

  doc.heading('Inventory by area');
  doc.table(
    [{ label: 'Area', w: 120 }, { label: 'Light fixtures', w: 70, align: 'right' }, { label: 'Fixture type', w: 192 },
      { label: 'Emergency', w: 65, align: 'right' }, { label: 'Exit signs', w: 85, align: 'right' }],
    [...s.byArea.map(a => [a.name, a.fixtures, a.types.map(t => `${t.count} x ${t.label}`).join(', ') || '-', a.emergency,
      a.exitLed ? `${a.exitTotal} (${a.exitLed} LED)` : a.exitTotal]),
    ['Total', s.totals.fixtures, '', s.totals.emergency, s.totals.exitTotal]],
    { bold: [s.byArea.length] },
  );

  doc.heading('Inventory by type');
  doc.table(
    [{ label: 'Type', w: 400 }, { label: 'Quantity', w: 132, align: 'right' }],
    [...s.byType.map(t => [t.label, t.count]), ['Total light fixtures', s.totals.fixtures], ...s.extras.map(t => [t.label, t.count])],
    { bold: [s.byType.length] },
  );

  const det = detailRows(v);
  if (det.some(r => r.lampType || r.lamps != null || r.watts != null || r.hours)) {
    doc.heading('Fixture details');
    doc.table(
      [{ label: 'Area', w: 100 }, { label: 'Fixture type', w: 140 }, { label: 'Qty', w: 35, align: 'right' }, { label: 'Lamp', w: 55 },
        { label: 'Lamps', w: 45, align: 'right' }, { label: 'W / lamp', w: 52, align: 'right' }, { label: 'Hours', w: 105 }],
      det.map(r => [r.area, r.type, r.count, r.lampType, r.lamps ?? '', r.watts ?? '', r.hours]),
    );
  }

  const notes = v.areas.filter(a => a.note && a.note.trim());
  if (notes.length) {
    doc.heading('Area notes');
    doc.table([{ label: 'Area', w: 130 }, { label: 'Note', w: 402 }], notes.map(a => [a.name, a.note]));
  }

  return new Blob([doc.build()], { type: 'application/pdf' });
}
