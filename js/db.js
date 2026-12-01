// Everything is stored on the phone in IndexedDB.
// "visits" holds one record per site visit (areas and fixtures inside it).
// "photos" holds each photo separately so visits stay small and fast.
// "meta" holds Google Drive sync bookkeeping per visit (sheet id, last synced version),
// kept apart from the visit so the screens and the sync never overwrite each other.

const DB_NAME = 'korab-site-walk';
const DB_VERSION = 2;
let dbPromise;

function open() {
  dbPromise ||= new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('visits')) d.createObjectStore('visits', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('photos')) {
        const s = d.createObjectStore('photos', { keyPath: 'id' });
        s.createIndex('visitId', 'visitId');
        s.createIndex('areaId', 'areaId');
      }
      if (!d.objectStoreNames.contains('meta')) d.createObjectStore('meta', { keyPath: 'visitId' });
    };
    r.onblocked = () => alert('Please close other open copies of Korab Site Walk, then reopen it.');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbPromise;
}

const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = t => new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error); });

async function store(name, mode = 'readonly') {
  const d = await open();
  const t = d.transaction(name, mode);
  return { t, s: t.objectStore(name) };
}

export async function getAllVisits() { const { s } = await store('visits'); return req(s.getAll()); }
export async function getVisit(id) { const { s } = await store('visits'); return req(s.get(id)); }
export async function putVisit(v) { const { t, s } = await store('visits', 'readwrite'); s.put(v); return done(t); }

function deleteByIndex(t, indexName, key) {
  const s = t.objectStore('photos');
  s.index(indexName).openKeyCursor(IDBKeyRange.only(key)).onsuccess = e => {
    const c = e.target.result;
    if (c) { s.delete(c.primaryKey); c.continue(); }
  };
}

export async function deleteVisit(id) {
  const d = await open();
  const t = d.transaction(['visits', 'photos', 'meta'], 'readwrite');
  t.objectStore('visits').delete(id);
  t.objectStore('meta').delete(id);
  deleteByIndex(t, 'visitId', id);
  return done(t);
}

export async function getPhoto(id) { const { s } = await store('photos'); return req(s.get(id)); }
export async function putPhoto(p) { const { t, s } = await store('photos', 'readwrite'); s.put(p); return done(t); }
export async function deletePhoto(id) { const { t, s } = await store('photos', 'readwrite'); s.delete(id); return done(t); }
export async function getPhotosForArea(areaId) { const { s } = await store('photos'); return req(s.index('areaId').getAll(areaId)); }
export async function getPhotosForVisit(visitId) { const { s } = await store('photos'); return req(s.index('visitId').getAll(visitId)); }
// Read-change-write in one step, so two parts of the app can't overwrite each other.
async function update(storeName, key, fn, makeNew) {
  const { t, s } = await store(storeName, 'readwrite');
  const cur = await req(s.get(key));
  const base = cur || (makeNew ? makeNew() : null);
  let next = null;
  if (base) { next = fn(base) || base; s.put(next); }
  await done(t);
  return next;
}
export const updatePhoto = (id, fn) => update('photos', id, fn);
export const updateMeta = (visitId, fn) => update('meta', visitId, fn, () => ({ visitId }));
export async function getMeta(visitId) { const { s } = await store('meta'); return req(s.get(visitId)); }
export async function getAllMeta() { const { s } = await store('meta'); return req(s.getAll()); }
export async function getAllPhotoMeta() {
  // every photo without its picture data (for clearing Drive links)
  const { s } = await store('photos');
  const all = await req(s.getAll());
  return all.map(({ blob, ...rest }) => rest);
}

export async function deletePhotosForArea(areaId) {
  const { t } = await store('photos', 'readwrite');
  deleteByIndex(t, 'areaId', areaId);
  return done(t);
}
