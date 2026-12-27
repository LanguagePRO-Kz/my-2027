// Хранение на устройстве: IndexedDB. Каждая запись лежит отдельно, со своим временем изменения.
import { newer } from './model.js';

const DB_NAME = 'my2027';
let db;
export const byId = new Map();
const listeners = new Set();
const channel = 'BroadcastChannel' in self ? new BroadcastChannel('my2027') : null;

export const saveState = { status: 'saved', error: '' };
export const onChange = (fn) => listeners.add(fn);
const emit = () => listeners.forEach((fn) => fn());

export const newId = () => (crypto.randomUUID ? crypto.randomUUID()
  : [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''));

function open() {
  return new Promise((ok, fail) => {
    const rq = indexedDB.open(DB_NAME, 1);
    rq.onupgradeneeded = () => {
      rq.result.createObjectStore('records', { keyPath: 'id' });
      // Настройки только этого устройства. В копию данных не попадают.
      rq.result.createObjectStore('device');
    };
    rq.onsuccess = () => ok(rq.result);
    rq.onerror = () => fail(rq.error);
    rq.onblocked = () => fail(new Error('Закрой другие вкладки планера и обнови страницу.'));
  });
}
function loadAll() {
  return new Promise((ok, fail) => {
    const rq = db.transaction('records').objectStore('records').getAll();
    rq.onsuccess = () => {
      byId.clear();
      rq.result.forEach((r) => byId.set(r.id, r));
      ok();
    };
    rq.onerror = () => fail(rq.error);
  });
}
function write(records, local) {
  return new Promise((ok, fail) => {
    const tx = db.transaction(['records', 'device'], 'readwrite');
    records.forEach((r) => tx.objectStore('records').put(r));
    // Пометка «есть неотправленное» пишется вместе с данными и переживает перезагрузку.
    if (local) tx.objectStore('device').put(true, 'dirty');
    tx.oncomplete = ok;
    tx.onerror = tx.onabort = () => fail(tx.error);
  });
}

export function deviceGet(key) {
  return new Promise((ok, fail) => {
    const rq = db.transaction('device').objectStore('device').get(key);
    rq.onsuccess = () => ok(rq.result);
    rq.onerror = () => fail(rq.error);
  });
}
export function deviceSet(key, value) {
  return new Promise((ok, fail) => {
    const tx = db.transaction('device', 'readwrite');
    if (value === null) tx.objectStore('device').delete(key); else tx.objectStore('device').put(value, key);
    tx.oncomplete = ok;
    tx.onerror = tx.onabort = () => fail(tx.error);
  });
}
// Вызывается после каждой правки, сделанной на этом устройстве.
let localHook = () => {};
export const onLocalChange = (fn) => { localHook = fn; };

export async function init() {
  db = await open();
  db.onversionchange = () => db.close();
  await loadAll();
  navigator.storage?.persist?.().catch(() => {});
  if (channel) channel.onmessage = async () => { await loadAll(); emit(); };
}

async function commit(records, local = true) {
  records.forEach((r) => byId.set(r.id, r));
  saveState.status = 'saving';
  emit();
  try {
    await write(records, local);
    saveState.status = 'saved';
    saveState.error = '';
    channel?.postMessage('changed');
  } catch (e) {
    saveState.status = 'error';
    saveState.error = e?.message || 'Не удалось сохранить';
  }
  emit();
  if (local && saveState.status === 'saved') localHook();
}

// Время новой правки всегда больше прежнего, даже если часы устройства отстали.
const stamp = (id) => Math.max(Date.now(), (byId.get(id)?.updatedAt || 0) + 1);

let goneHook = () => {};
export const onGone = (fn) => { goneHook = fn; };
export function save(...records) {
  // Частичная правка записи, которой уже нет (её удалили на другом устройстве), не воскрешает её обрывок.
  const ok = records.filter((r) => r.type || (byId.has(r.id) && !byId.get(r.id).deleted));
  if (ok.length < records.length) goneHook();
  if (!ok.length) return Promise.resolve();
  return commit(ok.map((r) => {
    const id = r.id || newId();
    return { createdAt: Date.now(), ...byId.get(id), ...r, id, deleted: false, updatedAt: stamp(id) };
  }));
}
// От удалённой записи остаётся короткая метка, чтобы удаление дошло до других устройств.
export function remove(...ids) {
  return commit(ids.filter((id) => byId.has(id))
    .map((id) => ({ id, type: byId.get(id).type, deleted: true, updatedAt: stamp(id) })));
}
// local = false: записи пришли с GitHub, отправлять их обратно не нужно.
export async function merge(records, local = true) {
  const changed = records.filter((r) => newer(byId.get(r.id), r) === r && JSON.stringify(byId.get(r.id)) !== JSON.stringify(r));
  if (changed.length) await commit(changed, local);
  return changed.length;
}
// Одна запись на строку: в истории GitHub видно, что именно поменялось.
export function serialize(records) {
  const lines = [...records].sort((a, b) => (a.id < b.id ? -1 : 1)).map((r) => JSON.stringify(r));
  return `{"app":"my2027","version":1,"records":[\n${lines.join(',\n')}\n]}\n`;
}
export const backup = () => serialize(byId.values());
