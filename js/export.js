// CSV export (opens in Excel / Google Sheets).
import { summarize, detailRows } from './summary.js';

const cell = x => {
  const s = x == null ? '' : String(x);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
const line = arr => arr.map(cell).join(',');

export function visitToCSV(v) {
  const s = summarize(v);
  const out = [
    line(['Korab Electric - Site Walk']),
    line(['Building', v.building]), line(['Address', v.address]), line(['Type', v.type]),
    line(['Contact', v.contact]), line(['Date', v.date]), line(['Visit notes', v.note]),
    '',
    line(['INVENTORY BY AREA']),
    line(['Area', 'Light fixtures', 'Fixture type', 'Emergency lights', 'Exit signs', 'Exit signs already LED', 'Area notes']),
    ...s.byArea.map(a => {
      const area = v.areas.find(x => x.id === a.id);
      return line([a.name, a.fixtures, a.types.map(t => `${t.count} x ${t.label}`).join('; '), a.emergency, a.exitTotal, a.exitLed, area?.note]);
    }),
    line(['TOTAL', s.totals.fixtures, '', s.totals.emergency, s.totals.exitTotal, s.totals.exitLed]),
    '',
    line(['INVENTORY BY TYPE']),
    line(['Type', 'Quantity']),
    ...s.byType.map(t => line([t.label, t.count])),
    line(['Total light fixtures', s.totals.fixtures]),
    ...s.extras.map(t => line([t.label, t.count])),
    '',
    line(['DETAILS']),
    line(['Area', 'Fixture type', 'Quantity', 'Lamp type', 'Lamps per fixture', 'Watts per lamp', 'Watts per fixture', 'Hours', 'Hours per year']),
    ...detailRows(v).map(r => line([r.area, r.type, r.count, r.lampType, r.lamps, r.watts, r.wattsPerFixture, r.hours, r.hoursPerYear])),
  ];
  return '﻿' + out.join('\r\n');
}

export function fileBaseName(v) {
  return `Site Walk - ${v.building || 'Untitled'} - ${v.date || ''}`.replace(/[\\/:*?"<>|]+/g, ' ').trim();
}

// Share sheet on phones (save to Drive, email, etc.), download on computers.
export async function shareOrDownload(blob, filename) {
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
