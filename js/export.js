// The tables every export shares (CSV, Excel, Google Sheets, PDF), plus CSV and file sharing.
import { summarize, detailRows } from './summary.js';
import { COMPANY } from './config.js';

export const TAB_NAMES = ['Inventory by area', 'Inventory by type', 'Details'];

// Returns the three tabs as rows of cells, with which rows should be bold.
// `extraInfo` adds lines under the visit details (e.g. the Drive photos link).
export function workbookTabs(v, extraInfo = []) {
  const s = summarize(v);
  const info = [
    ['Building', v.building], ['Address', v.address], ['Building type', v.type],
    ['Contact', v.contact], ['Date', v.date], ['Visit notes', v.note], ...extraInfo,
  ];
  const areaHeader = ['Area', 'Light fixtures', 'Fixture type', 'Emergency lights', 'Exit signs', 'Exit signs already LED', 'Area notes'];
  const areaRows = s.byArea.map(a => {
    const area = v.areas.find(x => x.id === a.id);
    return [a.name, a.fixtures, a.types.map(t => `${t.count} x ${t.label}`).join('; '), a.emergency, a.exitTotal, a.exitLed, area?.note || ''];
  });
  const tab1 = [[`${COMPANY.name} - Site Walk`], ...info, [], areaHeader, ...areaRows,
    ['TOTAL', s.totals.fixtures, '', s.totals.emergency, s.totals.exitTotal, s.totals.exitLed, '']];
  const headerAt = 1 + info.length + 1;

  const tab2 = [['Type', 'Quantity'], ...s.byType.map(t => [t.label, t.count]), ['Total light fixtures', s.totals.fixtures],
    [], ['Emergency and exit', 'Quantity'], ...s.extras.map(t => [t.label, t.count])];
  const totalAt = s.byType.length + 1;

  const tab3 = [['Area', 'Fixture type', 'Quantity', 'Lamp type', 'Lamps per fixture', 'Watts per lamp', 'Watts per fixture', 'Hours', 'Hours per year'],
    ...detailRows(v).map(r => [r.area, r.type, r.count, r.lampType, r.lamps, r.watts, r.wattsPerFixture, r.hours, r.hoursPerYear])];

  return [
    { title: TAB_NAMES[0], rows: tab1, bold: [0, headerAt, tab1.length - 1], boldFirstCol: [1, 1 + info.length] },
    { title: TAB_NAMES[1], rows: tab2, bold: [0, totalAt, totalAt + 2] },
    { title: TAB_NAMES[2], rows: tab3, bold: [0] },
  ].map(t => ({ ...t, rows: t.rows.map(r => r.map(c => (c == null ? '' : c))) }));
}

const cell = x => {
  const s = x == null ? '' : String(x);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function visitToCSV(v) {
  const [t1, t2, t3] = workbookTabs(v);
  const lines = [
    ...t1.rows, [], ['INVENTORY BY TYPE'], ...t2.rows, [], ['DETAILS'], ...t3.rows,
  ].map(r => r.map(cell).join(','));
  return '﻿' + lines.join('\r\n');
}

export function fileBaseName(v) {
  return `Site Walk - ${v.building || 'Untitled'} - ${v.date || ''}`.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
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
