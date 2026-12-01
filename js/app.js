// Korab Site Walk - screens and taps.
import * as db from './db.js';
import { AREA_PRESETS, FIXTURE_PRESETS, LAMP_TYPES, HOURS_OPTIONS, BUILDING_TYPES, fixturePreset } from './presets.js';
import { summarize, detailRows, hoursLabel } from './summary.js';
import { visitToCSV, fileBaseName, shareOrDownload } from './export.js';
import { visitToXlsx } from './xlsx.js';
import { visitToPdf } from './pdf.js';
import * as sync from './sync.js';

const app = document.getElementById('app');
const sheet = document.getElementById('sheet');
const toastEl = document.getElementById('toast');

let current = null;        // the visit on screen
let currentAreaId = null;  // the area on screen
const openDetails = new Set();
let photoURLs = [];

// ---------- helpers ----------
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
const fmtDate = iso => { if (!iso) return ''; const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' }); };
const currentArea = () => current?.areas.find(a => a.id === currentAreaId);
const buzz = () => navigator.vibrate?.(8);

let toastTimer;
function toast(msg, ms = 2600) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}

// ---------- saving (never lose data: every change goes straight to the phone's storage) ----------
let chain = Promise.resolve();
let pendingVisit = null, saveTimer = null;

function saveNow(v = current) {
  clearTimeout(saveTimer);
  pendingVisit = null;
  v.updatedAt = Date.now();
  chain = chain.then(() => db.putVisit(v)).then(() => sync.scheduleSync()).catch(err => {
    console.error(err);
    toast('Could not save on this phone: ' + err.message, 6000);
  });
  return chain;
}
function saveSoon() {
  pendingVisit = current;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => saveNow(pendingVisit), 400);
}
const flush = () => (pendingVisit ? saveNow(pendingVisit) : chain);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
window.addEventListener('pagehide', () => flush());

// ---------- shared pieces ----------
function header(title, back) {
  return `<header class="top">
    ${back ? `<a class="icon-btn" href="${back}" aria-label="Back">&#8249;</a>` : '<span class="logo">&#9889;</span>'}
    <h1>${esc(title)}</h1>
    <button class="sync-pill" data-action="sync-pill" data-sync aria-label="Google Drive sync status"></button>
    <button class="icon-btn" data-action="theme" aria-label="Switch dark / light">&#9680;</button>
  </header>`;
}

function syncBadge(v, m) {
  if (!sync.isDirty(v, m)) return '<span class="badge ok">Synced</span>';
  return '<span class="badge warn">Not synced</span>';
}

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
function noteField(field, value, placeholder = 'Type a note, or tap the mic to talk') {
  return `<div class="note">
    <textarea data-field="${field}" rows="3" placeholder="${esc(placeholder)}">${esc(value)}</textarea>
    ${SR ? `<button class="icon-btn mic" data-action="mic" data-target="${field}" aria-label="Voice to text">&#127908;</button>` : ''}
  </div>`;
}

function counterCtl(label, value, key) {
  return `<div class="counter" data-key="${key}">
    <div class="counter-label">${esc(label)}</div>
    <div class="counter-ctl">
      <button class="cbtn" data-action="dec" aria-label="Minus one">&minus;</button>
      <input class="count" type="number" inputmode="numeric" min="0" value="${Number(value) || 0}" data-count="${key}" aria-label="${esc(label)} count">
      <button class="cbtn plus" data-action="inc" aria-label="Plus one">+</button>
    </div>
  </div>`;
}

// The little status button in the top bar.
function updateNet() {
  const st = sync.state;
  const n = st.pending;
  const offline = !navigator.onLine;
  let text, cls;
  if (!st.account) { text = offline ? 'Offline' : 'Drive off'; cls = 'off'; }
  else if (offline) { text = n ? `Offline · ${n} to sync` : 'Offline'; cls = n ? 'warn' : 'off'; }
  else if (st.status === 'syncing') { text = 'Syncing...'; cls = 'busy'; }
  else if (st.status === 'error') { text = 'Sync problem'; cls = 'bad'; }
  else if (n && st.status === 'needs-signin') { text = `Tap to sync (${n})`; cls = 'warn'; }
  else if (n) { text = `${n} not synced`; cls = 'warn'; }
  else { text = 'Synced ✓'; cls = 'ok'; }
  for (const el of document.querySelectorAll('[data-sync]')) { el.textContent = text; el.className = `sync-pill ${cls}`; }
}
window.addEventListener('online', updateNet);
window.addEventListener('offline', updateNet);
sync.onChange(() => {
  updateNet();
  if (location.hash === '#/sync') renderSyncScreen();
});

// ---------- router ----------
async function route() {
  closeSheet();
  stopMic();
  photoURLs.forEach(URL.revokeObjectURL);
  photoURLs = [];
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  try {
    if (!parts.length) await renderHome();
    else if (parts[0] === 'new') renderVisitForm(null);
    else if (parts[0] === 'sync') renderSyncScreen();
    else if (parts[0] === 'visit') {
      const v = await db.getVisit(parts[1]);
      if (!v) { location.replace('#/'); return; }
      current = v;
      if (parts[2] === 'edit') renderVisitForm(v);
      else if (parts[2] === 'summary') renderSummary(v);
      else if (parts[2] === 'area') {
        const a = v.areas.find(x => x.id === parts[3]);
        if (!a) { location.replace(`#/visit/${v.id}`); return; }
        renderArea(v, a);
      } else renderVisit(v, await db.getMeta(v.id));
    } else location.replace('#/');
  } catch (e) {
    console.error(e);
    app.innerHTML = `${header('Something went wrong', '#/')}<main class="page"><p>${esc(e.message)}</p></main>`;
  }
  updateNet();
}
window.addEventListener('hashchange', async () => { await flush(); route(); window.scrollTo(0, 0); });

// ---------- screen: visit list ----------
async function renderHome() {
  current = null;
  const visits = (await db.getAllVisits()).sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.updatedAt - a.updatedAt);
  const metas = new Map((await db.getAllMeta()).map(m => [m.visitId, m]));
  app.innerHTML = `${header('Korab Site Walk')}
  <main class="page">
    ${visits.length ? '<h2>Site visits</h2>' : '<div class="empty">No site visits yet.<br>Tap <b>+ New site visit</b> to start.</div>'}
    <ul class="list">${visits.map(v => {
      const s = summarize(v);
      return `<li><a class="row" href="#/visit/${v.id}">
        <div class="row-main">
          <div class="row-title">${esc(v.building || 'Untitled building')}</div>
          <div class="row-sub">${esc(fmtDate(v.date))} &middot; ${esc(v.type || '')}${v.address ? ' &middot; ' + esc(v.address) : ''}</div>
          <div class="row-sub">${v.areas.length} area${v.areas.length === 1 ? '' : 's'} &middot; ${s.totals.fixtures} fixtures &middot; ${s.totals.emergency} emergency &middot; ${s.totals.exitTotal} exit</div>
        </div>${syncBadge(v, metas.get(v.id))}</a></li>`;
    }).join('')}</ul>
    <h2>Google Drive</h2>
    <a class="row" href="#/sync"><div class="row-main">
      <div class="row-title">${sync.state.account ? 'Google Drive sync' : 'Sign in to sync to Google Drive'}</div>
      <div class="row-sub">${sync.state.account ? esc(sync.state.account) : 'Each visit becomes a Google Sheet, with a photos folder'}</div>
    </div><span class="chev">&#8250;</span></a>
    <p class="muted small center">Everything is saved on this phone first, even with no signal.</p>
  </main>
  <footer class="bar"><a class="btn primary" href="#/new">+ New site visit</a></footer>`;
}

// ---------- screen: new / edit visit ----------
function newVisit(d) {
  return { id: uid(), building: '', address: '', type: 'Strata', contact: '', date: todayISO(), note: '', areas: [],
    createdAt: Date.now(), updatedAt: Date.now(), ...d };
}

function renderVisitForm(v) {
  const isNew = !v;
  const d = v || newVisit({});
  app.innerHTML = `${header(isNew ? 'New site visit' : 'Edit visit details', isNew ? '#/' : `#/visit/${d.id}`)}
  <main class="page"><form id="visit-form" class="form" autocomplete="off">
    <label>Building name<input name="building" required value="${esc(d.building)}" placeholder="e.g. Harbourview Towers"></label>
    <label>Address<input name="address" value="${esc(d.address)}" placeholder="Street, city"></label>
    <fieldset class="seg"><legend>Building type</legend>
      ${BUILDING_TYPES.map(t => `<label><input type="radio" name="type" value="${t}"${d.type === t ? ' checked' : ''}><span>${t}</span></label>`).join('')}
    </fieldset>
    <label>Contact name<input name="contact" value="${esc(d.contact)}" placeholder="Strata manager, owner, caretaker..."></label>
    <label>Date<input type="date" name="date" value="${esc(d.date)}"></label>
    <button class="btn primary" type="submit">${isNew ? 'Start visit' : 'Save'}</button>
  </form></main>`;
  const form = document.getElementById('visit-form');
  if (isNew) form.building.focus();
  form.onsubmit = async e => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(form));
    const fields = { building: f.building.trim(), address: f.address.trim(), type: f.type || 'Strata', contact: f.contact.trim(), date: f.date || todayISO() };
    if (isNew) { current = newVisit(fields); } else Object.assign(current, fields);
    await saveNow(current);
    location.replace(`#/visit/${current.id}`);
  };
}

// ---------- screen: one visit ----------
function renderVisit(v, m) {
  const s = summarize(v);
  const links = [
    m?.sheetId ? `<a class="btn small" href="${sync.sheetUrl(m.sheetId)}" target="_blank" rel="noopener">Open Google Sheet</a>` : '',
    m?.photosFolderId ? `<a class="btn small" href="${sync.folderUrl(m.photosFolderId)}" target="_blank" rel="noopener">Photos in Drive</a>` : '',
  ].join('');
  app.innerHTML = `${header(v.building || 'Untitled building', '#/')}
  <main class="page">
    <section class="card info">
      <div class="row-title">${esc(v.address || 'No address entered')}</div>
      <div class="muted">${esc(v.type)} &middot; ${esc(fmtDate(v.date))}${v.contact ? ' &middot; Contact: ' + esc(v.contact) : ''}</div>
      <div class="info-actions">${syncBadge(v, m)}<a class="btn small" href="#/visit/${v.id}/edit">Edit details</a></div>
      ${links ? `<div class="info-links">${links}</div>` : ''}
    </section>
    <h2>Areas</h2>
    ${v.areas.length ? '' : '<div class="empty">No areas yet. Tap <b>+ Add area</b> below.</div>'}
    <ul class="list">${v.areas.map(a => {
      const as = s.byArea.find(x => x.id === a.id);
      return `<li><a class="row" href="#/visit/${v.id}/area/${a.id}">
        <div class="row-main"><div class="row-title">${esc(a.name)}</div>
        <div class="row-sub">${as.fixtures} fixtures &middot; ${as.emergency} emergency &middot; ${as.exitTotal} exit</div></div>
        <span class="chev">&#8250;</span></a></li>`;
    }).join('')}</ul>
    <h2>Visit notes</h2>
    ${noteField('visit-note', v.note)}
    <h2>More</h2>
    <div class="grid2">
      <button class="btn" data-action="export-menu">Export / share</button>
      <button class="btn" data-action="duplicate">Duplicate visit</button>
      <button class="btn danger" data-action="delete-visit">Delete visit</button>
    </div>
  </main>
  <footer class="bar"><a class="btn" href="#/visit/${v.id}/summary">Summary</a><button class="btn primary" data-action="add-area">+ Add area</button></footer>`;
}

function nextAreaName(base) {
  const re = new RegExp('^' + base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?: #(\\d+))?$', 'i');
  const matches = current.areas.filter(a => re.test(a.name));
  if (!matches.length) return base;
  let max = 0;
  for (const a of matches) {
    const m = a.name.match(re);
    if (m[1]) max = Math.max(max, Number(m[1]));
    else { a.name = `${base} #1`; max = Math.max(max, 1); }
  }
  return `${base} #${max + 1}`;
}

function addAreaSheet() {
  openSheet(`<h2>Add area</h2>
    <div class="chips">${AREA_PRESETS.map(p => `<button class="chip" data-action="pick-area" data-name="${esc(p)}">${esc(p)}</button>`).join('')}</div>
    <form id="custom-area" class="inline-form"><input name="name" placeholder="Or type a name, e.g. Pool room"><button class="btn primary" type="submit">Add</button></form>
    <p class="muted small">Adding the same area again numbers it: Staircase #1, Staircase #2...</p>`);
  sheet.querySelector('#custom-area').onsubmit = e => {
    e.preventDefault();
    const name = e.target.name.value.trim();
    if (name) createArea(name);
  };
}

async function createArea(base) {
  const a = { id: uid(), name: nextAreaName(base), note: '', fixtures: [], emergency: 0, exitLed: 0, exitOther: 0 };
  current.areas.push(a);
  await saveNow();
  closeSheet();
  location.hash = `#/visit/${current.id}/area/${a.id}`;
}

// ---------- screen: one area ----------
function detailSummary(f) {
  const bits = [f.lampType, f.lamps != null && f.watts != null ? `${f.lamps}&times;${f.watts}W` : f.watts != null ? `${f.watts}W` : f.lamps != null ? `${f.lamps} lamps` : '', hoursLabel(f)].filter(Boolean);
  return bits.length ? `<span class="muted"> &middot; ${bits.join(' &middot; ')}</span>` : '<span class="muted"> (lamp, watts, hours)</span>';
}

function fixtureCard(f) {
  const p = fixturePreset(f.typeKey);
  return `<div class="card fixture" data-fx="${f.id}">
    ${counterCtl(f.label, f.count, 'fx:' + f.id)}
    <details${openDetails.has(f.id) ? ' open' : ''} data-details="${f.id}">
      <summary>Details${detailSummary(f)}</summary>
      <div class="fields">
        <label class="wide">Name<input value="${esc(f.label)}" data-field="fx:${f.id}:label"></label>
        <label>Lamp type<select data-field="fx:${f.id}:lampType"><option value="">&mdash;</option>
          ${LAMP_TYPES.map(t => `<option${t === f.lampType ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        <label>Hours<select data-field="fx:${f.id}:hours"><option value="">&mdash;</option>
          ${HOURS_OPTIONS.map(h => `<option value="${h.value}"${h.value === f.hours ? ' selected' : ''}>${h.label}</option>`).join('')}</select></label>
        <label>Watts per lamp<input type="number" inputmode="decimal" min="0" step="any" placeholder="${p?.typicalW ? 'e.g. ' + p.typicalW : ''}" value="${f.watts ?? ''}" data-field="fx:${f.id}:watts"></label>
        <label>Lamps per fixture<input type="number" inputmode="numeric" min="0" value="${f.lamps ?? ''}" data-field="fx:${f.id}:lamps"></label>
        <label class="custom-hours wide"${f.hours === 'custom' ? '' : ' hidden'}>Hours per day<input type="number" inputmode="decimal" min="0" max="24" step="any" value="${f.hoursPerDay ?? ''}" data-field="fx:${f.id}:hoursPerDay"></label>
        <button class="btn danger small wide" data-action="remove-fixture">Remove this fixture type</button>
      </div>
    </details>
  </div>`;
}

function renderArea(v, a) {
  currentAreaId = a.id;
  app.innerHTML = `${header(a.name, `#/visit/${v.id}`)}
  <main class="page">
    <div class="area-tools"><span class="muted">${esc(v.building)}</span><button class="btn small" data-action="rename-area">Rename</button></div>
    <h2>Light fixtures</h2>
    <div id="fixtures">${a.fixtures.map(fixtureCard).join('') || '<div class="empty">No fixtures yet. Tap <b>+ Fixture</b> below.</div>'}</div>
    <h2>Emergency &amp; exit</h2>
    <div class="card">${counterCtl('Emergency lights', a.emergency, 'emergency')}</div>
    <div class="card">${counterCtl('Exit signs - already LED', a.exitLed, 'exitLed')}</div>
    <div class="card">${counterCtl('Exit signs - not LED', a.exitOther, 'exitOther')}</div>
    <h2>Photos</h2>
    <div class="photos" id="photos"></div>
    <div class="grid2">
      <label class="btn">&#128247; Take photo<input type="file" accept="image/*" capture="environment" data-photo-input hidden></label>
      <label class="btn">&#128444; From gallery<input type="file" accept="image/*" multiple data-photo-input hidden></label>
    </div>
    <h2>Area notes</h2>
    ${noteField('area-note', a.note)}
    <button class="btn danger" data-action="delete-area">Delete this area</button>
  </main>
  <footer class="bar"><a class="btn" href="#/visit/${v.id}">&#8249; Areas</a><button class="btn primary" data-action="add-fixture">+ Fixture</button></footer>`;
  loadPhotos(a);
}

function addFixtureSheet() {
  openSheet(`<h2>Add fixture type</h2>
    <div class="chips">${FIXTURE_PRESETS.map(p => `<button class="chip" data-action="pick-fixture" data-key="${p.key}">${esc(p.label)}</button>`).join('')}</div>
    <p class="muted small">To record a second version of the same type (e.g. pot lights CFL and LED), use <b>Other</b> or rename it under Details.</p>`);
}

function addFixture(key) {
  const a = currentArea();
  const p = fixturePreset(key);
  let label = p.label;
  if (key === 'other') {
    label = (prompt('Fixture type name (e.g. Linear LED wrap, Jelly jar):') || '').trim();
    if (!label) return;
  } else {
    const existing = a.fixtures.find(f => f.typeKey === key && f.label === p.label);
    if (existing) { closeSheet(); focusFixture(existing.id); toast('Already in this area - use + to count it.'); return; }
  }
  const f = { id: uid(), typeKey: key, label, count: 0, lampType: p.lampType || '', lamps: p.lamps ?? null, watts: null, hours: '', hoursPerDay: null };
  a.fixtures.push(f);
  saveNow();
  closeSheet();
  document.getElementById('fixtures').innerHTML = a.fixtures.map(fixtureCard).join('');
  focusFixture(f.id);
}

function focusFixture(id) {
  const el = app.querySelector(`[data-fx="${id}"]`);
  if (!el) return;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1200);
}

function setCount(key, value, input) {
  const n = Math.max(0, Math.floor(Number(value) || 0));
  const a = currentArea();
  if (key.startsWith('fx:')) {
    const f = a.fixtures.find(x => x.id === key.slice(3));
    if (f) f.count = n;
  } else a[key] = n;
  if (input && Number(input.value) !== n) input.value = n;
  saveNow();
}

// ---------- photos ----------
async function loadPhotos(a) {
  const el = document.getElementById('photos');
  if (!el) return;
  const photos = (await db.getPhotosForArea(a.id)).sort((x, y) => x.createdAt - y.createdAt);
  photoURLs.forEach(URL.revokeObjectURL);
  photoURLs = [];
  el.innerHTML = photos.map(p => {
    const url = URL.createObjectURL(p.blob);
    photoURLs.push(url);
    return `<button class="thumb" data-action="open-photo" data-id="${p.id}"><img src="${url}" alt="">${p.note ? '<span class="thumb-note">&#9998;</span>' : ''}</button>`;
  }).join('');
}

function shrinkImage(file, max = 1600, quality = 0.8) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => (b ? resolve(b) : reject(new Error('Could not read photo'))), 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read photo')); };
    img.src = url;
  });
}

async function addPhotos(files) {
  const a = currentArea();
  for (const file of files) {
    try {
      const blob = await shrinkImage(file);
      await db.putPhoto({ id: uid(), visitId: current.id, areaId: a.id, blob, note: '', createdAt: Date.now(), synced: false });
    } catch (e) { toast(e.message); }
  }
  await saveNow();
  loadPhotos(a);
  toast(files.length > 1 ? `${files.length} photos saved` : 'Photo saved');
}

async function openPhoto(id) {
  const p = await db.getPhoto(id);
  if (!p) return;
  const url = URL.createObjectURL(p.blob);
  photoURLs.push(url);
  openSheet(`<img class="photo-big" src="${url}" alt="">
    ${noteField('photo-note:' + p.id, p.note, 'Note for this photo (optional)')}
    <div class="grid2"><button class="btn danger" data-action="delete-photo" data-id="${p.id}">Delete photo</button><button class="btn primary" data-action="close-sheet">Done</button></div>`);
}

// ---------- summary ----------
function renderSummary(v) {
  const s = summarize(v);
  const details = detailRows(v);
  app.innerHTML = `${header('Summary', `#/visit/${v.id}`)}
  <main class="page">
    <section class="card info">
      <div class="row-title">${esc(v.building || 'Untitled building')}</div>
      <div class="muted">${esc(v.address)}${v.address ? ' &middot; ' : ''}${esc(v.type)} &middot; ${esc(fmtDate(v.date))}</div>
    </section>
    <div class="stats">
      <div class="stat"><b>${s.totals.fixtures}</b><span>Light fixtures</span></div>
      <div class="stat"><b>${s.totals.emergency}</b><span>Emergency lights</span></div>
      <div class="stat"><b>${s.totals.exitTotal}</b><span>Exit signs</span></div>
    </div>
    <h2>Inventory by area</h2>
    <div class="table-wrap"><table class="wide">
      <thead><tr><th>Area</th><th class="num">Light fixtures</th><th>Fixture type</th><th class="num">Emergency lights</th><th class="num">Exit signs</th></tr></thead>
      <tbody>${s.byArea.map(a => `<tr><td>${esc(a.name)}</td><td class="num">${a.fixtures}</td>
        <td>${a.types.map(t => `${t.count} &times; ${esc(t.label)}`).join('<br>') || '&mdash;'}</td>
        <td class="num">${a.emergency}</td><td class="num">${a.exitTotal}${a.exitLed ? `<br><span class="muted small">${a.exitLed} LED</span>` : ''}</td></tr>`).join('')
        || '<tr><td colspan="5" class="muted">No areas yet</td></tr>'}</tbody>
      <tfoot><tr><th>Total</th><th class="num">${s.totals.fixtures}</th><th></th><th class="num">${s.totals.emergency}</th><th class="num">${s.totals.exitTotal}</th></tr></tfoot>
    </table></div>
    <h2>Inventory by type</h2>
    <div class="table-wrap"><table>
      <thead><tr><th>Type</th><th class="num">Quantity</th></tr></thead>
      <tbody>${s.byType.map(t => `<tr><td>${esc(t.label)}</td><td class="num">${t.count}</td></tr>`).join('')}
        <tr class="subtotal"><th>Total light fixtures</th><th class="num">${s.totals.fixtures}</th></tr>
        ${s.extras.map(t => `<tr><td>${esc(t.label)}</td><td class="num">${t.count}</td></tr>`).join('')}</tbody>
    </table></div>
    <h2>Details</h2>
    <div class="table-wrap"><table class="wide">
      <thead><tr><th>Area</th><th>Fixture type</th><th class="num">Qty</th><th>Lamp</th><th class="num">Lamps</th><th class="num">W / lamp</th><th>Hours</th></tr></thead>
      <tbody>${details.map(r => `<tr><td>${esc(r.area)}</td><td>${esc(r.type)}</td><td class="num">${r.count}</td><td>${esc(r.lampType)}</td>
        <td class="num">${r.lamps ?? ''}</td><td class="num">${r.watts ?? ''}</td><td>${esc(r.hours)}</td></tr>`).join('')
        || '<tr><td colspan="7" class="muted">No fixtures counted yet</td></tr>'}</tbody>
    </table></div>
  </main>
  <footer class="bar"><a class="btn" href="#/visit/${v.id}">&#8249; Visit</a><button class="btn primary" data-action="export-menu">Export / share</button></footer>`;
}

// ---------- Google Drive screen ----------
function renderSyncScreen() {
  const st = sync.state;
  const ago = t => (t ? new Date(t).toLocaleString('en-CA', { dateStyle: 'medium', timeStyle: 'short' }) : 'never');
  const statusText = !st.account ? 'Not signed in'
    : !navigator.onLine ? 'Offline - will sync when you have signal'
    : st.status === 'syncing' ? (st.message || 'Syncing...')
    : st.status === 'error' ? 'Last sync did not finish'
    : st.pending && st.status === 'needs-signin' ? 'Google sign-in has expired - tap Sync now'
    : st.pending ? `${st.pending} visit${st.pending === 1 ? '' : 's'} waiting to sync`
    : 'Everything is synced';
  const root = sync.rootFolderId();
  app.innerHTML = `${header('Google Drive', '#/')}
  <main class="page">
    <section class="card">
      ${st.account ? `<div class="muted small">Signed in as</div><div class="row-title">${esc(st.account)}</div>` : `<div class="row-title">Sync your visits to Google Drive</div>
        <p class="muted">Each visit becomes a Google Sheet (Inventory by area, Inventory by type, Details) in a folder called <b>Korab Site Walks</b>, with a folder of that visit's photos.</p>`}
      <p><b>Status:</b> ${esc(statusText)}<br><span class="muted small">Last sync: ${esc(ago(st.lastSync))}</span></p>
      ${st.status === 'error' && st.message ? `<p class="error-box">${esc(st.message)}</p>` : ''}
      ${st.account
        ? `<div class="grid2"><button class="btn primary" data-action="sync-now">Sync now</button>${root ? `<a class="btn" href="${sync.folderUrl(root)}" target="_blank" rel="noopener">Open Drive folder</a>` : ''}</div>`
        : '<button class="btn primary" data-action="sign-in">Sign in with Google</button>'}
    </section>
    <h2>How it works</h2>
    <ul class="help">
      <li>Everything is saved on this phone first. Sync only copies it to Drive - a failed sync never loses anything.</li>
      <li>It syncs by itself a few seconds after changes, and when your signal comes back.</li>
      <li>Google asks you to sign in again about every hour of use; if the top button says <b>Tap to sync</b>, tap it.</li>
      <li>The app can only see the files it creates in your Drive, nothing else.</li>
      <li>Deleting a visit on the phone keeps its copy in Drive.</li>
    </ul>
    ${st.account ? '<button class="btn danger" data-action="sign-out">Sign out of Google</button>' : ''}
  </main>`;
  updateNet();
}

function exportMenu() {
  openSheet(`<h2>Export / share</h2>
    <div class="stack">
      <button class="btn primary" data-action="export-pdf">PDF summary (Korab Electric)</button>
      <button class="btn" data-action="export-xlsx">Excel spreadsheet (.xlsx)</button>
      <button class="btn" data-action="export-csv">CSV file</button>
    </div>
    <p class="muted small">On a phone this opens the share menu, so you can save to Drive, email or text it.</p>`);
}

async function exportFile(kind) {
  await flush();
  const base = fileBaseName(current);
  try {
    if (kind === 'pdf') await shareOrDownload(visitToPdf(current), base + '.pdf');
    else if (kind === 'xlsx') await shareOrDownload(visitToXlsx(current), base + '.xlsx');
    else await shareOrDownload(new Blob([visitToCSV(current)], { type: 'text/csv' }), base + '.csv');
  } catch (e) { toast('Export failed: ' + e.message, 5000); }
  closeSheet();
}

// ---------- sheet (pop-up panel) ----------
function openSheet(html) {
  sheet.innerHTML = `<div class="sheet-panel" role="dialog" aria-modal="true"><button class="icon-btn sheet-close" data-action="close-sheet" aria-label="Close">&times;</button>${html}</div>`;
  sheet.hidden = false;
  document.body.classList.add('noscroll');
}
function closeSheet() {
  stopMic();
  sheet.hidden = true;
  sheet.innerHTML = '';
  document.body.classList.remove('noscroll');
}

// ---------- voice to text ----------
let rec = null, recBtn = null;
function stopMic() { if (rec) { rec.onend = null; rec.stop(); rec = null; recBtn?.classList.remove('on'); } }
function startMic(btn) {
  if (rec) { const same = recBtn === btn; stopMic(); if (same) return; }
  const ta = btn.parentElement.querySelector('textarea');
  rec = new SR();
  recBtn = btn;
  rec.lang = 'en-CA';
  rec.continuous = true;
  rec.interimResults = false;
  rec.onresult = e => {
    let t = '';
    for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) t += e.results[i][0].transcript;
    if (t.trim()) { ta.value = (ta.value.trim() ? ta.value.trim() + ' ' : '') + t.trim(); onField(ta); }
  };
  rec.onerror = e => toast(e.error === 'network' ? 'Voice typing needs a signal - please type instead.' : e.error === 'not-allowed' ? 'Microphone permission is off.' : 'Voice typing stopped.');
  rec.onend = () => { btn.classList.remove('on'); rec = null; };
  btn.classList.add('on');
  rec.start();
  toast('Listening... tap the mic again to stop.');
}

// ---------- field edits ----------
async function onField(el) {
  const f = el.dataset.field;
  if (f.startsWith('photo-note:')) {
    await db.updatePhoto(f.slice(11), x => ({ ...x, note: el.value }));
    saveSoon();
    return;
  }
  const a = currentArea();
  if (f === 'visit-note') current.note = el.value;
  else if (f === 'area-note') a.note = el.value;
  else if (f.startsWith('fx:')) {
    const [, id, prop] = f.split(':');
    const fx = a.fixtures.find(x => x.id === id);
    if (!fx) return;
    if (['watts', 'lamps', 'hoursPerDay'].includes(prop)) fx[prop] = el.value === '' ? null : Math.max(0, Number(el.value));
    else fx[prop] = el.value;
    const card = el.closest('.fixture');
    if (prop === 'hours') card.querySelector('.custom-hours').hidden = el.value !== 'custom';
    if (prop === 'label') card.querySelector('.counter-label').textContent = el.value;
    card.querySelector('summary').innerHTML = 'Details' + detailSummary(fx);
  }
  saveSoon();
}

// ---------- taps ----------
const actions = {
  theme() {
    const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    localStorage.setItem('theme', next);
    document.querySelector('meta[name="theme-color"]').content = next === 'light' ? '#ffffff' : '#0b0f14';
  },
  inc(el) { const input = el.parentElement.querySelector('.count'); buzz(); setCount(input.dataset.count, Number(input.value) + 1, input); },
  dec(el) { const input = el.parentElement.querySelector('.count'); buzz(); setCount(input.dataset.count, Number(input.value) - 1, input); },
  'add-area': addAreaSheet,
  'pick-area': el => createArea(el.dataset.name),
  'add-fixture': addFixtureSheet,
  'pick-fixture': el => addFixture(el.dataset.key),
  'remove-fixture'(el) {
    const a = currentArea();
    const id = el.closest('.fixture').dataset.fx;
    const f = a.fixtures.find(x => x.id === id);
    if (!confirm(`Remove "${f.label}" (${f.count} counted) from this area?`)) return;
    a.fixtures = a.fixtures.filter(x => x.id !== id);
    saveNow();
    document.getElementById('fixtures').innerHTML = a.fixtures.map(fixtureCard).join('') || '<div class="empty">No fixtures yet. Tap <b>+ Fixture</b> below.</div>';
  },
  async 'rename-area'() {
    const a = currentArea();
    const name = (prompt('Area name:', a.name) || '').trim();
    if (!name || name === a.name) return;
    a.name = name;
    await saveNow();
    renderArea(current, a);
  },
  async 'delete-area'() {
    const a = currentArea();
    if (!confirm(`Delete "${a.name}" with all its counts and photos? This cannot be undone.`)) return;
    const driveIds = (await db.getPhotosForArea(a.id)).map(p => p.driveId).filter(Boolean);
    if (driveIds.length) await db.updateMeta(current.id, m => ({ ...m, pendingDeletes: [...(m.pendingDeletes || []), ...driveIds] }));
    await db.deletePhotosForArea(a.id);
    current.areas = current.areas.filter(x => x.id !== a.id);
    await saveNow();
    location.replace(`#/visit/${current.id}`);
  },
  async 'delete-visit'() {
    const m = await db.getMeta(current.id);
    const kept = m?.sheetId ? '\n\nIts copy in Google Drive is kept.' : '';
    if (!confirm(`Delete the visit "${current.building}" with all its areas and photos from this phone? This cannot be undone.${kept}`)) return;
    clearTimeout(saveTimer);
    pendingVisit = null;
    await chain;
    await db.deleteVisit(current.id);
    location.replace('#/');
  },
  async duplicate() {
    const idMap = new Map();
    const copy = structuredClone(current);
    copy.id = uid();
    copy.building = `${current.building} (copy)`;
    copy.date = todayISO();
    copy.createdAt = Date.now();
    delete copy.sync;
    for (const a of copy.areas) {
      const newId = uid();
      idMap.set(a.id, newId);
      a.id = newId;
      for (const f of a.fixtures) f.id = uid();
    }
    await saveNow(copy);
    for (const { driveId, syncedNote, ...p } of await db.getPhotosForVisit(current.id)) {
      await db.putPhoto({ ...p, id: uid(), visitId: copy.id, areaId: idMap.get(p.areaId) });
    }
    toast('Visit duplicated');
    location.hash = `#/visit/${copy.id}`;
  },
  'export-menu': exportMenu,
  'export-pdf': () => exportFile('pdf'),
  'export-xlsx': () => exportFile('xlsx'),
  'export-csv': () => exportFile('csv'),
  'sync-pill'() {
    const st = sync.state;
    if (!st.account || st.status === 'error' || !navigator.onLine || !st.pending) location.hash = '#/sync';
    else sync.syncAll({ fromTap: true });
  },
  async 'sign-in'() {
    try { await sync.signIn(); toast('Signed in - syncing now'); sync.syncAll(); }
    catch (e) { toast(e.message, 6000); }
  },
  'sync-now': () => sync.syncAll({ fromTap: true }),
  'sign-out'() {
    if (!confirm('Sign out of Google? Your visits stay on this phone; they just stop syncing until you sign in again.')) return;
    sync.signOut();
  },
  mic: startMic,
  'open-photo': el => openPhoto(el.dataset.id),
  async 'delete-photo'(el) {
    if (!confirm('Delete this photo?')) return;
    const p = await db.getPhoto(el.dataset.id);
    if (p?.driveId) await db.updateMeta(current.id, m => ({ ...m, pendingDeletes: [...(m.pendingDeletes || []), p.driveId] }));
    await db.deletePhoto(el.dataset.id);
    await saveNow();
    closeSheet();
    loadPhotos(currentArea());
  },
  'close-sheet': closeSheet,
};

function onClick(e) {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const fn = actions[el.dataset.action];
  if (fn) { e.preventDefault(); fn(el, e); }
}
for (const root of [app, sheet]) {
  root.addEventListener('click', onClick);
  root.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.field) onField(t);
    else if (t.dataset.count && t.value !== '') setCount(t.dataset.count, t.value);
  });
  root.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.count) setCount(t.dataset.count, t.value, t);
    else if (t.hasAttribute('data-photo-input') && t.files.length) { addPhotos([...t.files]); t.value = ''; }
    else if (t.dataset.field) flush();
  });
}
sheet.addEventListener('click', e => { if (e.target === sheet) closeSheet(); });
app.addEventListener('toggle', e => {
  const id = e.target.dataset?.details;
  if (id) e.target.open ? openDetails.add(id) : openDetails.delete(id);
}, true);
app.addEventListener('focusin', e => { if (e.target.classList.contains('count')) e.target.select(); });

// ---------- start ----------
navigator.storage?.persist?.();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(e => console.warn('Offline mode not available:', e));
route().then(() => sync.syncAll());
