// Turns a visit into the totals shown on the Summary screen and in exports.
import { HOURS_OPTIONS } from './presets.js';

const n = x => Math.max(0, Math.floor(Number(x) || 0));

export function summarize(v) {
  const totals = { fixtures: 0, emergency: 0, exitLed: 0, exitOther: 0, exitTotal: 0 };
  const typeMap = new Map();
  const byArea = v.areas.map(a => {
    const types = new Map();
    let fixtures = 0;
    for (const f of a.fixtures) {
      const c = n(f.count);
      if (!c) continue;
      const label = (f.label || 'Fixture').trim();
      fixtures += c;
      types.set(label, (types.get(label) || 0) + c);
      typeMap.set(label, (typeMap.get(label) || 0) + c);
    }
    const emergency = n(a.emergency), exitLed = n(a.exitLed), exitOther = n(a.exitOther);
    totals.fixtures += fixtures;
    totals.emergency += emergency;
    totals.exitLed += exitLed;
    totals.exitOther += exitOther;
    return {
      id: a.id, name: a.name, fixtures, emergency, exitLed, exitOther, exitTotal: exitLed + exitOther,
      types: [...types].map(([label, count]) => ({ label, count })),
    };
  });
  totals.exitTotal = totals.exitLed + totals.exitOther;
  const byType = [...typeMap].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count);
  const extras = [
    { label: 'Emergency lights', count: totals.emergency },
    { label: 'Exit signs (already LED)', count: totals.exitLed },
    { label: 'Exit signs (not LED)', count: totals.exitOther },
  ];
  return { byArea, byType, extras, totals };
}

export function hoursLabel(f) {
  if (f.hours === 'custom') return f.hoursPerDay != null ? `${f.hoursPerDay} h/day` : 'Custom';
  return HOURS_OPTIONS.find(h => h.value === f.hours)?.label || '';
}

// Ready for the later savings estimate: hours per year, or null if unknown.
export function annualHours(f) {
  if (f.hours === 'custom') return f.hoursPerDay != null ? f.hoursPerDay * 365 : null;
  return HOURS_OPTIONS.find(h => h.value === f.hours)?.hoursPerYear ?? null;
}

// One row per fixture line with a count above zero (the "Details" sheet).
export function detailRows(v) {
  const rows = [];
  for (const a of v.areas) for (const f of a.fixtures) {
    const count = n(f.count);
    if (!count) continue;
    const watts = f.watts ?? null, lamps = f.lamps ?? null;
    rows.push({
      area: a.name, type: (f.label || 'Fixture').trim(), count,
      lampType: f.lampType || '', lamps, watts,
      wattsPerFixture: watts != null && lamps != null ? watts * lamps : null,
      hours: hoursLabel(f), hoursPerYear: annualHours(f),
    });
  }
  return rows;
}
