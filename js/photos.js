// Картинки к целям. Сама картинка лежит отдельно от записей: в общих данных только короткая запись {type:'photo', goalId},
// поэтому обычная синхронизация остаётся быстрой. Файлы уходят в тот же приватный репозиторий, в папку photos.
import { ofType, live } from './model.js';
import { byId, save, remove, newId, deviceGet, deviceSet } from './db.js';
import { sync, sendFile, fetchFile, onSynced } from './sync.js';

export const MAX_PHOTOS = 12;
const SIDE = 1400;
const urls = new Map(); // id -> { url, sent }
const later = new Map(); // id -> когда снова спросить GitHub
const key = (id) => `photo:${id}`;
const path = (id) => `photos/${id}.jpg`;
let redraw = () => {};

export const goalPhotos = (goalId) => ofType(byId, 'photo').filter((p) => p.goalId === goalId).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
export const photoUrl = (id) => urls.get(id)?.url || '';
export const waiting = () => [...urls.values()].filter((x) => x.sent !== sync.repo).length;

const toUrl = (b64) => URL.createObjectURL(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/jpeg' }));
async function keep(id, b64, sent) {
  await deviceSet(key(id), { b64, sent });
  if (!urls.has(id)) urls.set(id, { url: toUrl(b64), sent });
}

// Большое фото с телефона уменьшаем: на экране разницы не видно, а место и трафик экономятся.
async function shrink(file) {
  const img = await createImageBitmap(file);
  const k = Math.min(1, SIDE / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k));
  c.height = Math.max(1, Math.round(img.height * k));
  const x = c.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, c.width, c.height);
  x.drawImage(img, 0, 0, c.width, c.height);
  img.close();
  // GitHub отдаёт файлы до 1 МБ одним запросом, поэтому держимся заметно ниже.
  let b64 = '';
  for (const q of [0.82, 0.7, 0.55]) {
    [, b64] = c.toDataURL('image/jpeg', q).split(',');
    if (b64.length < 900000) break;
  }
  return b64;
}

export async function addPhotos(goalId, files) {
  const have = goalPhotos(goalId);
  const free = MAX_PHOTOS - have.length;
  const recs = [];
  let bad = 0;
  for (const file of files.slice(0, free)) {
    try {
      const b64 = await shrink(file);
      const id = newId();
      await keep(id, b64, '');
      recs.push({ id, type: 'photo', goalId, order: Date.now() + recs.length });
    } catch { bad++; }
  }
  if (recs.length) await save(...recs);
  return { added: recs.length, bad, over: Math.max(0, files.length - free) };
}

// Приводит картинки на устройстве в соответствие с записями: лишние убирает, недостающие достаёт.
let busy = null;
export function refresh() {
  busy ||= work().catch(() => {}).finally(() => { busy = null; });
  return busy;
}
async function work() {
  let changed = false;
  for (const id of [...urls.keys()]) {
    if (byId.get(id)?.deleted) {
      URL.revokeObjectURL(urls.get(id).url);
      urls.delete(id);
      await deviceSet(key(id), null);
    }
  }
  for (const p of ofType(byId, 'photo')) {
    if (urls.has(p.id)) continue;
    const saved = await deviceGet(key(p.id));
    if (saved) { urls.set(p.id, { url: toUrl(saved.b64), sent: saved.sent }); changed = true; }
  }
  if (changed) redraw();
  if (!sync.connected || sync.offline) return;
  for (const p of ofType(byId, 'photo')) {
    const have = urls.get(p.id);
    if (have?.sent === sync.repo || (later.get(p.id) || 0) > Date.now()) continue;
    later.set(p.id, Date.now() + (have ? 30000 : 8000)); // не вышло: повторим чуть позже
    if (have) {
      const saved = await deviceGet(key(p.id));
      if (!saved || !(await sendFile(path(p.id), saved.b64))) continue;
      have.sent = sync.repo;
      await deviceSet(key(p.id), { ...saved, sent: sync.repo });
    } else {
      const b64 = await fetchFile(path(p.id));
      if (!b64 || !live(byId, p.id)) continue;
      await keep(p.id, b64, sync.repo);
      redraw();
    }
    later.delete(p.id);
  }
}
export function startPhotos(render) {
  redraw = render;
  onSynced(refresh);
  return refresh();
}

/* ---------- копия данных ---------- */
export async function exportPhotos() {
  const out = {};
  for (const p of ofType(byId, 'photo')) {
    const saved = await deviceGet(key(p.id));
    if (saved) out[p.id] = saved.b64;
  }
  return out;
}
export async function importPhotos(photos) {
  for (const [id, b64] of Object.entries(photos || {})) {
    if (live(byId, id)?.type === 'photo' && !urls.has(id) && typeof b64 === 'string' && /^\/9j\/[\w+/]+=*$/.test(b64)) await keep(id, b64, '');
  }
  redraw();
}
export const dropPhoto = (id) => remove(id);
