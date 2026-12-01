// Google sign-in and Drive sync.
// Rules: the phone's copy is the master. Sync only ever writes TO Google Drive and never
// deletes anything on the phone, so a failed sync can't lose data - it just tries again later.
import * as db from './db.js';
import { GOOGLE_CLIENT_ID, GOOGLE_SCOPES, DRIVE_ROOT_FOLDER } from './config.js';
import { workbookTabs, fileBaseName, TAB_NAMES } from './export.js';

const DRIVE = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const FOLDER = 'application/vnd.google-apps.folder';

export const state = {
  status: 'idle',            // signed-out | offline | needs-signin | syncing | pending | synced | error
  message: '',
  account: localStorage.getItem('gAccount') || '',
  lastSync: Number(localStorage.getItem('gLastSync')) || 0,
  pending: 0,
};
const listeners = new Set();
export const onChange = fn => listeners.add(fn);
function set(patch) { Object.assign(state, patch); listeners.forEach(fn => fn(state)); }

export const folderUrl = id => `https://drive.google.com/drive/folders/${id}`;
export const sheetUrl = id => `https://docs.google.com/spreadsheets/d/${id}/edit`;
export const rootFolderId = () => localStorage.getItem('gRootId');

// ---------- sign-in (Google Identity Services, token in the browser, no password stored) ----------
let token = null;
try {
  const t = JSON.parse(localStorage.getItem('gToken') || 'null');
  if (t && t.exp > Date.now()) token = t;
} catch { /* ignore */ }
export const tokenValid = () => !!token && token.exp > Date.now() + 60_000;

class AuthError extends Error {}

let gisPromise = null;
function loadGis() {
  gisPromise ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = resolve;
    s.onerror = () => { gisPromise = null; s.remove(); reject(new Error('Could not reach Google. Check your signal and try again.')); };
    document.head.appendChild(s);
  });
  return gisPromise;
}

// Must be called straight from a tap (Google opens a sign-in window).
export async function signIn() {
  await loadGis();
  const resp = await new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: GOOGLE_SCOPES,
      login_hint: state.account || undefined,
      callback: r => (r.error ? reject(new Error(r.error_description || r.error)) : resolve(r)),
      error_callback: e => reject(new Error(e.type === 'popup_closed' ? 'The Google sign-in window was closed.'
        : e.type === 'popup_failed_to_open' ? 'The Google sign-in window was blocked. Allow pop-ups and try again.' : 'Google sign-in failed.')),
    });
    client.requestAccessToken({ prompt: state.account ? '' : 'select_account' });
  });
  if (!window.google.accounts.oauth2.hasGrantedAllScopes(resp, GOOGLE_SCOPES)) {
    throw new Error('Please tick the box that lets Korab Site Walk create files in your Google Drive.');
  }
  token = { value: resp.access_token, exp: Date.now() + Number(resp.expires_in) * 1000 };
  localStorage.setItem('gToken', JSON.stringify(token));
  const about = await api('GET', 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)');
  const email = about.user.emailAddress;
  if (state.account && state.account !== email) await forgetDriveLinks();
  localStorage.setItem('gAccount', email);
  set({ account: email, message: '' });
}

export function signOut() {
  if (token && window.google?.accounts?.oauth2) window.google.accounts.oauth2.revoke(token.value, () => {});
  token = null;
  for (const k of ['gToken', 'gAccount']) localStorage.removeItem(k);
  set({ account: '', status: 'signed-out', message: '' });
}

// Different Google account: its Drive has none of our files, so start fresh there.
async function forgetDriveLinks() {
  localStorage.removeItem('gRootId');
  for (const m of await db.getAllMeta()) {
    await db.updateMeta(m.visitId, x => ({ visitId: x.visitId }));
  }
  for (const p of await db.getAllPhotoMeta()) {
    if (p.driveId) await db.updatePhoto(p.id, x => { delete x.driveId; delete x.syncedNote; return x; });
  }
}

// ---------- talking to Google ----------
async function api(method, url, body, contentType) {
  if (!tokenValid()) throw new AuthError('Google sign-in has expired.');
  const opts = { method, headers: { Authorization: `Bearer ${token.value}` } };
  if (body !== undefined) {
    if (contentType) { opts.body = body; opts.headers['Content-Type'] = contentType; }
    else { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
  }
  const r = await fetch(url, opts);
  if (r.status === 401) {
    token = null;
    localStorage.removeItem('gToken');
    throw new AuthError('Google sign-in has expired.');
  }
  const text = await r.text();
  let json = {};
  try { json = text ? JSON.parse(text) : {}; } catch { /* not JSON */ }
  if (!r.ok) {
    const e = new Error(json.error?.message || `Google returned error ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return json;
}

// Returns the file if it still exists (and isn't in the bin), otherwise null.
async function existing(id) {
  if (!id) return null;
  try {
    const f = await api('GET', `${DRIVE}/${id}?fields=id,name,trashed`);
    return f.trashed ? null : f;
  } catch (e) {
    if (e.status === 404) return null;
    throw e;
  }
}

async function ensureRoot() {
  const saved = await existing(rootFolderId());
  if (saved) return saved.id;
  const q = encodeURIComponent(`name='${DRIVE_ROOT_FOLDER}' and mimeType='${FOLDER}' and trashed=false`);
  const found = await api('GET', `${DRIVE}?q=${q}&fields=files(id)&spaces=drive`);
  const id = found.files[0]?.id || (await api('POST', `${DRIVE}?fields=id`, { name: DRIVE_ROOT_FOLDER, mimeType: FOLDER })).id;
  localStorage.setItem('gRootId', id);
  return id;
}

// A file we keep (sheet or photos folder): reuse it, rename it if the visit was renamed, or create it.
async function ensureFile(id, name, mimeType, parent) {
  const f = await existing(id);
  if (f) {
    if (f.name !== name) await api('PATCH', `${DRIVE}/${f.id}`, { name });
    return f.id;
  }
  return (await api('POST', `${DRIVE}?fields=id`, { name, mimeType, parents: [parent] })).id;
}

// ---------- one visit ----------
export function isDirty(v, m) {
  return !m || !m.syncedUpdatedAt || v.updatedAt > m.syncedUpdatedAt || (m.pendingDeletes?.length || 0) > 0;
}

const stamp = t => new Date(t).toISOString().slice(0, 19).replace('T', ' ').replace(/:/g, '-');

async function syncVisit(v, rootId) {
  const startedVersion = v.updatedAt;
  let meta = (await db.getMeta(v.id)) || { visitId: v.id };
  const name = fileBaseName(v);

  const sheetId = await ensureFile(meta.sheetId, name, 'application/vnd.google-apps.spreadsheet', rootId);
  if (sheetId !== meta.sheetId) meta = await db.updateMeta(v.id, m => ({ ...m, sheetId }));

  // Photos: upload new ones, update changed notes.
  const photos = (await db.getPhotosForVisit(v.id)).sort((a, b) => a.createdAt - b.createdAt);
  let folderId = meta.photosFolderId || null;
  if (photos.length) {
    folderId = await ensureFile(folderId, `${name} - Photos`, FOLDER, rootId);
    if (folderId !== meta.photosFolderId) meta = await db.updateMeta(v.id, m => ({ ...m, photosFolderId: folderId }));
    const folderChanged = folderId !== meta.uploadedToFolder;
    for (const p of photos) {
      const note = p.note || '';
      if (!p.driveId || folderChanged) {
        const area = v.areas.find(a => a.id === p.areaId);
        const info = { name: `${area?.name || 'Area'} - ${stamp(p.createdAt)}.jpg`, parents: [folderId], description: note };
        const boundary = 'ksw' + Math.random().toString(36).slice(2);
        const body = new Blob([
          `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(info)}\r\n`,
          `--${boundary}\r\nContent-Type: ${p.blob.type || 'image/jpeg'}\r\n\r\n`, p.blob, `\r\n--${boundary}--`,
        ]);
        const r = await api('POST', `${UPLOAD}?uploadType=multipart&fields=id`, body, `multipart/related; boundary=${boundary}`);
        const kept = await db.updatePhoto(p.id, x => ({ ...x, driveId: r.id, syncedNote: note }));
        // deleted on the phone while uploading: remove the Drive copy too
        if (!kept) await db.updateMeta(v.id, m => ({ ...m, pendingDeletes: [...(m.pendingDeletes || []), r.id] }));
      } else if (note !== (p.syncedNote || '')) {
        await api('PATCH', `${DRIVE}/${p.driveId}`, { description: note });
        await db.updatePhoto(p.id, x => ({ ...x, syncedNote: note }));
      }
    }
    if (folderChanged) meta = await db.updateMeta(v.id, m => ({ ...m, uploadedToFolder: folderId }));
  }

  // Photos deleted on the phone go to the Drive bin (recoverable there for 30 days).
  for (const id of meta.pendingDeletes || []) {
    try { await api('PATCH', `${DRIVE}/${id}`, { trashed: true }); }
    catch (e) { if (e.status !== 404 && e.status !== 403) throw e; }
    await db.updateMeta(v.id, m => ({ ...m, pendingDeletes: (m.pendingDeletes || []).filter(x => x !== id) }));
  }

  await writeSheet(sheetId, v, folderId, photos.length);
  await db.updateMeta(v.id, m => ({ ...m, syncedUpdatedAt: startedVersion, syncedAt: Date.now() }));
}

async function writeSheet(id, v, folderId, photoCount) {
  const extra = [];
  if (folderId) extra.push(['Photos', `${photoCount} - ${folderUrl(folderId)}`]);
  extra.push(['Last synced', new Date().toLocaleString('en-CA')]);
  const tabs = workbookTabs(v, extra);

  // Make sure the three tabs exist (first sync renames the default "Sheet1").
  let props = (await api('GET', `${SHEETS}/${id}?fields=sheets.properties(sheetId,title)`)).sheets.map(s => s.properties);
  const add = [];
  TAB_NAMES.forEach((title, i) => {
    if (props.some(p => p.title === title)) return;
    const spare = i === 0 && props.length === 1 && !TAB_NAMES.includes(props[0].title);
    add.push(spare ? { updateSheetProperties: { properties: { sheetId: props[0].sheetId, title }, fields: 'title' } }
      : { addSheet: { properties: { title, index: i } } });
  });
  if (add.length) {
    await api('POST', `${SHEETS}/${id}:batchUpdate`, { requests: add });
    props = (await api('GET', `${SHEETS}/${id}?fields=sheets.properties(sheetId,title)`)).sheets.map(s => s.properties);
  }

  const q = t => `'${t}'`;
  await api('POST', `${SHEETS}/${id}/values:batchClear`, { ranges: TAB_NAMES.map(q) });
  await api('POST', `${SHEETS}/${id}/values:batchUpdate`, {
    valueInputOption: 'RAW',
    data: tabs.map(t => ({ range: `${q(t.title)}!A1`, values: t.rows })),
  });

  const fmt = [];
  for (const t of tabs) {
    const sheetId = props.find(p => p.title === t.title).sheetId;
    const bold = (r0, r1, c0, c1, on) => fmt.push({ repeatCell: {
      range: { sheetId, startRowIndex: r0, endRowIndex: r1, ...(c0 != null ? { startColumnIndex: c0, endColumnIndex: c1 } : {}) },
      cell: { userEnteredFormat: { textFormat: { bold: on } } }, fields: 'userEnteredFormat.textFormat.bold' } });
    bold(0, 1000, null, null, false);
    t.bold.forEach(r => bold(r, r + 1, null, null, true));
    if (t.boldFirstCol) bold(t.boldFirstCol[0], t.boldFirstCol[1], 0, 1, true);
    fmt.push({ autoResizeDimensions: { dimensions: { sheetId, dimension: 'COLUMNS', startIndex: 0, endIndex: 9 } } });
  }
  await api('POST', `${SHEETS}/${id}:batchUpdate`, { requests: fmt });
}

// ---------- all visits ----------
let running = false, runAgain = false;

export async function refreshPending() {
  const metas = new Map((await db.getAllMeta()).map(m => [m.visitId, m]));
  const visits = await db.getAllVisits();
  set({ pending: visits.filter(v => isDirty(v, metas.get(v.id))).length });
}

export async function syncAll({ fromTap = false } = {}) {
  if (running) { runAgain = true; return; }
  await refreshPending();
  if (!state.account) { set({ status: 'signed-out' }); return; }
  if (!navigator.onLine) { set({ status: 'offline' }); return; }
  if (!tokenValid()) {
    if (!fromTap) { set({ status: state.pending ? 'needs-signin' : 'synced' }); return; }
    try { await signIn(); }
    catch (e) { set({ status: 'error', message: e.message }); return; }
  }
  if (!state.pending) { set({ status: 'synced', message: '' }); return; }

  running = true;
  set({ status: 'syncing', message: '' });
  try {
    const rootId = await ensureRoot();
    const metas = new Map((await db.getAllMeta()).map(m => [m.visitId, m]));
    for (const v of await db.getAllVisits()) {
      if (!isDirty(v, metas.get(v.id))) continue;
      set({ message: `Syncing ${v.building || 'visit'}...` });
      await syncVisit(v, rootId);
    }
    localStorage.setItem('gLastSync', String(Date.now()));
    set({ lastSync: Date.now(), message: '' });
  } catch (e) {
    console.error(e);
    running = false;
    runAgain = false;
    await refreshPending();
    if (e instanceof AuthError) set({ status: 'needs-signin', message: e.message });
    else set({ status: navigator.onLine ? 'error' : 'offline', message: navigator.onLine ? e.message : '' });
    return;
  }
  running = false;
  await refreshPending();
  set({ status: state.pending ? 'pending' : 'synced' });
  if (runAgain || state.pending) { runAgain = false; if (state.pending) scheduleSync(); }
}

// Called after every change: sync a few seconds later if we can do it without a tap.
let timer = null;
export function scheduleSync(delay = 4000) {
  clearTimeout(timer);
  timer = setTimeout(() => syncAll(), delay);
}

window.addEventListener('online', () => syncAll());
window.addEventListener('offline', () => set({ status: state.account ? 'offline' : 'signed-out' }));
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncAll(); });
