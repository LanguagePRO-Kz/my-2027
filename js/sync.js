// Синхронизация с приватным репозиторием через GitHub API. Токен живёт только в хранилище этого устройства.
import { readBackup, newer } from './model.js';
import { byId, merge, serialize, deviceGet, deviceSet, onLocalChange } from './db.js';

const API = 'https://api.github.com';
const FILE = 'data.json';

export const sync = { connected: false, repo: '', busy: false, offline: false, dirty: false, error: '', at: null };
let token = '';
let checked = false; // репозиторий проверен: существует и приватный
let edits = 0;
let notify = () => {};
let timer;

class SyncError extends Error {}

const toBase64 = (text) => {
  const bytes = new TextEncoder().encode(text);
  let s = '';
  for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(s);
};
const fromBase64 = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)));

// Подсказка о частых ошибках копирования. Сам токен в текст не попадает.
export function tokenHint(key) {
  if (key.split('github_pat_').length > 2) return 'Похоже, он вставлен дважды. Очисти поле и вставь один раз.';
  if (/[^\w]/.test(key)) return 'В нём есть лишние знаки или пробелы. Скопируй его кнопкой копирования на GitHub.';
  if (key.length !== 93) return `Похоже, он скопирован не целиком: вставлено знаков ${key.length}, обычно их 93.`;
  return 'По длине он верный, значит, его удалили или перевыпустили. Создай новый на GitHub.';
}

async function call(path, opt = {}) {
  let res;
  try {
    res = await fetch(`${API}/repos/${sync.repo}${path}`, {
      ...opt, cache: 'no-store', signal: AbortSignal.timeout(25000),
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28' },
    });
  } catch { throw Object.assign(new Error('offline'), { offline: true }); }
  if (res.status >= 500) throw Object.assign(new Error('offline'), { offline: true });
  if (res.status === 401) throw new SyncError(sync.connected
    ? 'GitHub больше не принимает токен: он истёк или удалён. Отключи синхронизацию и введи новый.'
    : `GitHub не узнал этот токен. ${tokenHint(token)}`);
  if (res.status === 429 || (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0')) throw new SyncError('GitHub просит подождать. Попробую снова сам.');
  if (res.status === 403) throw new SyncError('У токена нет права на запись. Нужно право Contents: Read and write.');
  return res;
}

async function checkRepo() {
  const res = await call('');
  if (!res.ok) throw new SyncError('Репозиторий не найден или у токена нет к нему доступа.');
  if ((await res.json()).private !== true) throw new SyncError('Этот репозиторий публичный. Личные данные отправляю только в приватный.');
  checked = true;
}

async function download() {
  const res = await call(`/contents/${FILE}`);
  if (res.status === 404) return { sha: null, records: [] };
  if (!res.ok) throw new SyncError(`GitHub ответил ошибкой ${res.status}.`);
  let file = await res.json();
  const { sha } = file;
  if (!file.content) { // файл больше 1 МБ приходит отдельным запросом
    const blob = await call(`/git/blobs/${sha}`);
    if (!blob.ok) throw new SyncError(`GitHub ответил ошибкой ${blob.status}.`);
    file = await blob.json();
  }
  try {
    return { sha, records: readBackup(fromBase64(file.content)) };
  } catch (e) {
    // Повреждённый файл не перезаписываем: в нём могут быть данные с другого устройства.
    throw new SyncError(`Файл данных на GitHub повреждён. ${e.message}`);
  }
}

async function exchange() {
  if (!checked) await checkRepo();
  for (let attempt = 0; attempt < 5; attempt++) {
    const { sha, records } = await download();
    await merge(records, false);
    const seen = edits;
    const remote = new Map(records.map((r) => [r.id, r]));
    const ahead = [...byId.values()].some((r) => {
      const other = remote.get(r.id);
      return newer(other, r) === r && JSON.stringify(other) !== JSON.stringify(r);
    });
    if (!ahead) return seen;
    const text = serialize(byId.values());
    readBackup(text); // испорченный файл не отправляем никогда
    const res = await call(`/contents/${FILE}`, {
      method: 'PUT',
      body: JSON.stringify({ message: 'Обновление планера', content: toBase64(text), ...(sha && { sha }) }),
    });
    if (res.ok) return seen;
    // Другое устройство успело раньше: скачиваем свежее и объединяем снова.
    if (res.status !== 409 && res.status !== 422) throw new SyncError(res.status === 404 ? 'У токена нет права на запись. Нужно право Contents: Read and write.' : `GitHub ответил ошибкой ${res.status}.`);
    await new Promise((r) => { setTimeout(r, 300 + Math.random() * 900); });
  }
  throw new SyncError('Другое устройство сейчас тоже сохраняет. Попробую ещё раз сам.');
}

let running = null;
let again = false;
export function syncNow() {
  if (!sync.connected) return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    do {
      again = false;
      sync.busy = true;
      notify();
      try {
        const seen = await exchange();
        sync.offline = false;
        sync.error = '';
        sync.at = Date.now();
        await deviceSet('syncedAt', sync.at);
        if (seen === edits) { sync.dirty = false; await deviceSet('dirty', null); } else again = true;
      } catch (e) {
        again = false;
        sync.offline = !!e.offline;
        sync.error = e.offline ? '' : e instanceof SyncError ? e.message : `Не удалось синхронизировать: ${e.message}`;
        schedule(60000);
      }
      sync.busy = false;
    } while (again && sync.connected);
    running = null;
    notify();
  })();
  return running;
}
function schedule(ms) {
  clearTimeout(timer);
  timer = setTimeout(syncNow, ms);
}

export async function connect(repo, secret) {
  const name = repo.trim().replace(/^https:\/\/github\.com\//i, '').replace(/(\.git)?\/?$/, '');
  const key = secret.trim();
  sync.repo = name;
  sync.error = '';
  if (!/^[\w.-]+\/[\w.-]+$/.test(name)) sync.error = 'Укажи репозиторий в виде имя/репозиторий.';
  else if (!key.startsWith('github_pat_')) sync.error = 'Нужен токен вида github_pat_… (fine-grained). Обычные токены дают слишком много прав.';
  if (sync.error) { notify(); return false; }
  token = key;
  checked = false;
  try {
    await checkRepo();
  } catch (e) {
    token = '';
    sync.error = e.offline ? 'Нет связи с GitHub. Проверь интернет и попробуй снова.' : e.message;
    notify();
    return false;
  }
  await deviceSet('sync', { repo: name, token: key });
  sync.connected = true;
  sync.dirty = true;
  await syncNow();
  return !sync.error;
}
export async function disconnect() {
  clearTimeout(timer);
  await running;
  await deviceSet('sync', null);
  token = '';
  Object.assign(sync, { connected: false, error: '', offline: false });
  notify();
}

export async function startSync(render) {
  notify = render;
  const saved = await deviceGet('sync');
  sync.dirty = !!(await deviceGet('dirty'));
  sync.at = (await deviceGet('syncedAt')) || null;
  if (saved) { sync.repo = saved.repo; token = saved.token; sync.connected = true; }
  onLocalChange(() => {
    edits++;
    sync.dirty = true;
    if (sync.connected) schedule(2000);
    notify();
  });
  addEventListener('online', syncNow);
  addEventListener('offline', () => { sync.offline = true; notify(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden || sync.dirty) syncNow(); });
  syncNow();
}
