// Экран: рисует разделы и обрабатывает нажатия.
import * as M from './model.js';
import { byId, init, save, remove, merge, backup, saveState, onChange, onGone, newId } from './db.js';
import { parseLines, parseLine } from './parse.js';
import { hero, climb } from './hero.js';
import { climbYear, climbGains, climbId, percent2, WEIGHTS } from './climb.js';
import { makeCalendar } from './calendar.js';
import { makeMoney } from './money.js';
import { fromMoney } from './finance.js';
import { makeExtras } from './extras.js';
import { makeRamazan } from './ramazan.js';
import { goalPhotos, photoUrl, addPhotos, dropPhoto, startPhotos, refresh as refreshPhotos, exportPhotos, importPhotos, waiting, MAX_PHOTOS } from './photos.js';
import { placeCards } from './layout.js';
import { sync, startSync, connect, disconnect, syncNow } from './sync.js';

const $ = (s, el = document) => el.querySelector(s);
const main = $('#main');
const dlg = $('#dlg');
const ask = $('#ask');
let today = M.dayKey();

const ui = { version: 'без офлайн-режима', quick: null, addDaily: false, lane: 'week', boardGoal: '', goalView: 'active', open: new Set() };

/* ---------- мелкие помощники ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const get = (id) => M.live(byId, id);
const nf = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const fmt = (n) => nf.format(n);
const money = (n) => `${fmt(n)} ₸`;
const fmtDate = (key, opt) => M.toDate(key).toLocaleDateString('ru-RU', opt
  || { day: 'numeric', month: 'long', ...(key.slice(0, 4) !== today.slice(0, 4) && { year: 'numeric' }) }).replace(' г.', '');
const days = (n) => `${fmt(n)} ${M.plural(n, 'день', 'дня', 'дней')}`;
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const num = (v) => {
  const s = String(v ?? '').replace(/[\s\u00a0]/g, '').replace(',', '.');
  return s !== '' && Number.isFinite(Number(s)) ? Number(s) : null;
};
const when = (t) => {
  if (t.repeat) return M.REPEATS[t.repeat];
  if (!t.due) return '';
  return t.due === today ? 'сегодня' : t.due === M.addDays(today, 1) ? 'завтра' : fmtDate(t.due);
};
const options = (list, value) => list.map(([v, t]) => `<option value="${esc(v)}"${v === (value ?? '') ? ' selected' : ''}>${esc(t)}</option>`).join('');
const openGoals = () => M.sortGoals(M.ofType(byId, 'goal').filter((g) => g.status === 'active'));
const goalOptions = (value) => {
  const list = openGoals();
  const cur = get(value);
  if (cur && !list.includes(cur)) list.push(cur);
  return options([['', 'Без цели'], ...list.map((g) => [g.id, g.title])], value);
};
const ring = (p, text = `${p}%`) => {
  const c = 2 * Math.PI * 44;
  return `<span class="ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="44"/>${
    p ? `<circle class="v" cx="50" cy="50" r="44" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - p / 100)}"/>` : ''}</svg><b class="num">${text}</b></span>`;
};

let toastTimer;
function toast(text) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

// Вопрос с вариантами. Закрыл без выбора = null.
function choose(title, text, buttons) {
  return new Promise((ok) => {
    ask.innerHTML = `<h2 id="ask-title">${esc(title)}</h2>${text ? `<p style="margin-bottom:16px">${esc(text)}</p>` : ''}<div class="choices">${
      buttons.map(([v, t, cls]) => `<button class="btn ${cls || ''}" data-v="${esc(v)}">${esc(t)}</button>`).join('')}</div>`;
    // Отвечаем сразу по нажатию: событие close приходит позже и может задеть следующее окно.
    let answered = false;
    const answer = (v) => { if (!answered) { answered = true; ok(v); } };
    ask.onclick = (e) => {
      const b = e.target.closest('[data-v]');
      if (b) { ask.close(); answer(b.dataset.v); }
    };
    ask.oncancel = () => answer(null);
    if (ask.open) ask.close();
    ask.showModal();
  });
}
const sure = async (title, text, yes) => (await choose(title, text, [['yes', yes, 'main'], ['no', 'Отмена']])) === 'yes';

/* ---------- действия с задачами: одни и те же во всех разделах ---------- */
async function toggleTask(id, on) {
  const t = get(id);
  if (!t) return;
  // Повтор отмечается за свой день: тот, что в календаре, или последний наступивший.
  const day = t.repeat ? on || M.currentOcc(t, today) || t.due || today : null;
  const done = !M.isDoneOn(byId, t, day);
  if (t.repeat) {
    await save({ id: M.markId('occ', id, day), type: 'occ', taskId: id, day, done, doneAt: done ? today : null });
  } else if (done) {
    await save({ id, status: 'done', prev: t.status, doneAt: today });
  } else {
    await save({ id, status: t.prev && t.prev !== 'done' ? t.prev : 'week', doneAt: null });
  }
}

async function wipOk(id) {
  const n = M.doingCount(byId, today, id);
  if (n < M.WIP_LIMIT) return true;
  return sure(`В работе уже ${n} ${M.plural(n, 'задача', 'задачи', 'задач')}`,
    'Лучше сначала закончить одну из них. Всё равно взять ещё одну?', 'Взять в работу');
}

async function moveTask(id, column, order) {
  const t = get(id);
  if (!t) return;
  const from = M.columnOf(byId, t, today);
  if (column === 'doing' && from !== 'doing' && !(await wipOk(id))) return;
  if (order !== undefined) await save({ id, order });
  if (from === column) return;
  if (column === 'done') { await toggleTask(id); return; }
  if (from === 'done') await toggleTask(id);
  await save({ id, status: column });
}

// Перенос на более поздний день считается. После третьего раза планер спрашивает, что делать.
const countMove = (t, due) => ((!t.repeat && t.due && due && due > t.due) ? (t.moves || 0) + 1 : t.moves || 0);

async function postpone(id, due, extra = {}) {
  const t = get(id);
  if (!t) return;
  const moves = countMove(t, due);
  await save({ ...extra, id, due, moves });
  if (moves > (t.moves || 0)) await offerSplit(id);
}
async function offerSplit(id) {
  const t = get(id);
  if (!t || (t.moves || 0) < M.MOVES_LIMIT || t.status === 'done') return;
  const v = await choose(`Перенесено ${t.moves} ${M.plural(t.moves, 'раз', 'раза', 'раз')}: «${t.title}»`,
    'Похоже, задача слишком большая или сейчас не нужна.', [
      ['split', 'Разбить на маленькие', 'main'], ['later', 'Отложить в «Идеи» без срока'], ['del', 'Удалить'], ['keep', 'Оставить как есть']]);
  if (v === 'later') await save({ id, status: 'idea', due: null, time: null, moves: 0 });
  if (v === 'del') await remove(id);
  if (v === 'split') splitDialog(t);
}
function splitDialog(t) {
  openDialog(`<h2 id="dlg-title">Разбить задачу</h2><div class="form">
    <p>«${esc(t.title)}» заменят новые задачи с той же целью и важностью.</p>
    <label class="f">По одной на строку<textarea name="lines" rows="5" required placeholder="Первый маленький шаг&#10;Второй шаг"></textarea></label>
    ${foot('Разбить')}</div>`, async (f) => {
    const items = parseLines(f.get('lines'), today);
    if (items.length < 2) { toast('Напиши хотя бы две задачи'); return false; }
    await save(...items.map((x, i) => ({
      id: newId(), type: 'task', title: x.title, status: 'week', priority: t.priority, goalId: t.goalId || null,
      due: x.due || null, time: x.time || null, checklist: [], note: '', moves: 0, repeat: null, order: (t.order || 0) + i / 100,
    })));
    await remove(t.id);
    return true;
  });
}

const freshTask = (o) => ({
  id: newId(), type: 'task', title: '', status: 'week', priority: 'mid', goalId: null, due: null, time: null,
  checklist: [], note: '', moves: 0, repeat: null, order: Date.now(), ...o,
});

/* ---------- окна ---------- */
let onSubmit = null;
function openDialog(html, submit) {
  dlg.innerHTML = `<form method="dialog" id="dlg-form">${html}</form>`;
  onSubmit = submit;
  dlg.className = '';
  if (!dlg.open) dlg.showModal();
  dlg.scrollTop = 0;
}
const foot = (yes, left = '') => `<div class="foot">${left}<button type="button" class="btn" data-act="closeDlg">Отмена</button><button class="btn main">${yes}</button></div>`;

const checkRow = (c = {}) => `<div class="sub" data-check="${esc(c.id || newId())}"><input type="checkbox" aria-label="Готово"${c.done ? ' checked' : ''}>
  <input type="text" aria-label="Пункт" value="${esc(c.text)}" placeholder="Пункт"><button type="button" class="btn slim plain" data-act="dropRow" aria-label="Убрать пункт">✕</button></div>`;

function taskDialog(task, isNew) {
  const t = task;
  const col = isNew ? t.status : M.columnOf(byId, t, today);
  openDialog(`<h2 id="dlg-title">${isNew ? 'Новая задача' : 'Задача'}</h2><div class="form">
    <label class="f">Что сделать<input name="title" required maxlength="300" value="${esc(t.title)}"></label>
    <div class="two">
      <label class="f">Колонка<select name="status">${options(M.COLUMNS.map((c) => [c.id, c.title]), col)}</select></label>
      <label class="f">Важность<select name="priority">${options(Object.entries(M.PRIORITIES), t.priority)}</select></label>
      <label class="f">Срок<input type="date" name="due" value="${esc(t.due)}"></label>
      <label class="f">Время<input type="time" name="time" value="${esc(t.time)}"></label>
      <label class="f">Закончить в<input type="time" name="end" value="${esc(t.end)}"></label>
      <label class="f">Повтор<select name="repeat">${options([['', 'Один раз'], ...Object.entries(M.REPEATS).map(([k, v]) => [k, cap(v)])], t.repeat || '')}</select></label>
    </div>
    <label class="f">Цель<select name="goalId">${goalOptions(t.goalId)}</select></label>
    <fieldset><legend>Чек-лист</legend><div id="rows">${(t.checklist || []).map(checkRow).join('')}</div>
      <button type="button" class="btn slim" data-act="addCheck">+ Пункт</button></fieldset>
    <label class="f">Заметка<textarea name="note" rows="3">${esc(t.note)}</textarea></label>
    ${foot('Сохранить', isNew ? '' : `<button type="button" class="btn plain left" data-act="delTask" data-id="${esc(t.id)}">Удалить</button>`)}</div>`,
  async (f) => {
    const title = f.get('title').trim();
    if (!title) return false;
    const time = f.get('time') || null;
    const end = time ? f.get('end') || null : null;
    if (end && end <= time) { toast('Конец должен быть позже начала'); return false; }
    const column = f.get('status');
    if (column === 'doing' && (isNew || col !== 'doing') && !(await wipOk(t.id))) return false;
    const repeat = f.get('repeat') || null;
    // Повтору нужен первый день, иначе неясно, от чего считать недели и месяцы.
    const due = f.get('due') || (repeat ? t.due || today : null);
    const next = {
      ...(isNew ? t : {}), id: t.id, title, priority: f.get('priority'), due, time, end, repeat,
      goalId: f.get('goalId') || null, note: f.get('note').trim(), moves: isNew ? 0 : countMove(t, due),
      checklist: [...dlg.querySelectorAll('[data-check]')].map((r) => ({
        id: r.dataset.check, done: r.children[0].checked, text: r.children[1].value.trim(),
      })).filter((c) => c.text),
    };
    // Сначала поля, потом колонка: «Готово» должно пройти через ту же отметку, что и галочка.
    if (isNew) next.status = column === 'done' ? 'week' : column;
    else if (repeat && !t.repeat && t.status === 'done') { next.status = 'week'; next.doneAt = null; }
    await save(next);
    const now = get(t.id);
    if (!now) return true;
    const cur = M.columnOf(byId, now, today);
    if (cur !== column) {
      if (column === 'done' || cur === 'done') await toggleTask(t.id);
      if (column !== 'done') await save({ id: t.id, status: column });
    }
    if (!isNew && next.moves > (t.moves || 0)) setTimeout(() => offerSplit(t.id));
    return true;
  });
}

function habitDialog(h, isNew) {
  openDialog(`<h2 id="dlg-title">${isNew ? 'Новая привычка' : 'Привычка'}</h2><div class="form">
    <label class="f">Что делать<input name="title" required maxlength="200" value="${esc(h.title)}"></label>
    <label class="f">Как часто<select name="perWeek">${options([['0', 'Каждый день'], ...[1, 2, 3, 4, 5, 6].map((n) => [String(n), `${n} ${M.plural(n, 'раз', 'раза', 'раз')} в неделю`])], String(h.perWeek || 0))}</select></label>
    <label class="f">Цель<select name="goalId">${goalOptions(h.goalId)}</select></label>
    ${foot('Сохранить', isNew ? '' : `<button type="button" class="btn plain left" data-act="delHabit" data-id="${esc(h.id)}">Удалить</button>`)}</div>`,
  async (f) => {
    const title = f.get('title').trim();
    if (!title) return false;
    await save({ ...(isNew ? h : {}), id: h.id, title, perWeek: Number(f.get('perWeek')), goalId: f.get('goalId') || null });
    return true;
  });
}

const metricRow = (m = {}) => `<div class="mrow" data-metric="${esc(m.id || newId())}">
  <label class="f wide">Название<input data-k="title" value="${esc(m.title)}" placeholder="Например, подписчики"></label>
  <button type="button" class="btn slim plain" data-act="dropRow">Убрать</button>
  <label class="f">Было<input data-k="start" inputmode="decimal" value="${esc(m.start ?? 0)}"></label>
  <label class="f">Сейчас<input data-k="current" inputmode="decimal" ${m.habitId || m.src ? 'disabled title="Считается сам"' : ''} value="${esc(m.id ? M.metricValue(byId, m) : '')}"></label>
  <label class="f">Цель<input data-k="target" inputmode="decimal" value="${esc(m.target)}" placeholder="нет"></label>
  <label class="f">Единица<input data-k="unit" value="${esc(m.unit)}" placeholder="кг"></label>
  ${m.habitId ? '' : `<label class="f all">Откуда брать «Сейчас»<select data-k="src" data-act="metricSrc">${options(moneySources(), m.src || '')}</select></label>`}</div>`;
const moneySources = () => [['', 'Вписываю сам'], ['income', 'Деньги: лучший доход за месяц'], ['saved', 'Деньги: всего в накоплениях'],
  ...M.ofType(byId, 'pot').map((x) => [`pot:${x.id}`, `Накопление: ${x.title}`]),
  ...M.ofType(byId, 'debt').filter((x) => x.dir !== 'lent').map((x) => [`debt:${x.id}`, `Выплачено: ${x.title}`])];

function goalDialog(g, isNew) {
  const metrics = isNew ? [] : M.goalMetrics(byId, g.id);
  openDialog(`<h2 id="dlg-title">${isNew ? 'Новая цель' : 'Изменить цель'}</h2><div class="form">
    <label class="f">Чего хочешь достичь<input name="title" required maxlength="200" value="${esc(g.title)}"></label>
    <label class="f">Описание<textarea name="note" rows="3">${esc(g.note)}</textarea></label>
    <div class="two"><label class="f">Начало<input type="date" name="startDate" value="${esc(g.startDate)}"></label>
    <label class="f">Срок<input type="date" name="due" value="${esc(g.due)}"></label></div>
    <label class="check"><input type="checkbox" name="main"${g.main ? ' checked' : ''}>Главная цель (не больше трёх)</label>
    ${isNew ? '<label class="f">Первые шаги, по одному на строку<textarea name="steps" rows="4"></textarea></label>' : ''}
    <fieldset><legend>Числовые показатели, если нужны</legend>
      <p class="muted small" style="margin-bottom:8px">Без цифры в поле «Цель» это просто счётчик, на процент он не влияет.</p>
      <div id="rows">${metrics.map(metricRow).join('')}</div>
      <button type="button" class="btn slim" data-act="addMetric">+ Показатель</button></fieldset>
    ${foot('Сохранить')}</div>`, async (f) => {
    const title = f.get('title').trim();
    if (!title) return false;
    const isMain = !!f.get('main');
    const mains = openGoals().filter((x) => x.main && x.id !== g.id);
    if (isMain && !g.main && mains.length >= M.MAX_MAIN_GOALS) {
      toast('Главных целей уже три. Сначала сними отметку с одной из них.');
      return false;
    }
    const startDate = f.get('startDate') || null;
    const due = f.get('due') || null;
    if (startDate && due && startDate >= due) { toast('Срок должен быть позже начала'); return false; }
    const rows = [...dlg.querySelectorAll('[data-metric]')].map((r, i) => {
      const v = (k) => r.querySelector(`[data-k=${k}]`)?.value.trim() || '';
      const old = get(r.dataset.metric);
      const start = num(v('start')) ?? 0;
      return { id: r.dataset.metric, type: 'metric', goalId: g.id, order: i, title: v('title') || 'Показатель', unit: v('unit'), start,
        src: v('src') || null, current: old?.habitId ? old.current : num(v('current')) ?? start, target: num(v('target')), rawTarget: v('target') };
    });
    if (rows.some((r) => r.rawTarget && r.target === null)) { toast('В поле «Цель» нужно число'); return false; }
    rows.forEach((r) => delete r.rawTarget);
    const same = (r) => { const o = get(r.id); return o && Object.keys(r).every((k) => (o[k] ?? null) === (r[k] ?? null)); };
    const steps = isNew ? parseLines(f.get('steps') || '', today).map((x, i) => freshTask({
      title: x.title, due: x.due || null, time: x.time || null, goalId: g.id, status: 'idea', order: Date.now() + i })) : [];
    await save({ ...(isNew ? g : {}), id: g.id, title, note: f.get('note').trim(), startDate, due, main: isMain },
      ...rows.filter((r) => !same(r)), ...steps);
    const gone = metrics.filter((m) => !rows.some((r) => r.id === m.id)).map((m) => m.id);
    if (gone.length) await remove(...gone);
    if (isNew) { ui.open.add(g.id); ui.goalView = 'active'; render(); }
    return true;
  });
}
const freshGoal = (o) => ({ id: newId(), type: 'goal', title: '', note: '', status: 'active', main: false, startDate: today, due: null, order: Date.now(), ...o });

/* ---------- Сегодня ---------- */
function taskMeta(t, inGoal = false) {
  const goal = inGoal ? null : get(t.goalId);
  const ch = t.checklist || [];
  const late = M.isOverdue(byId, t, today);
  const plain = route() === 'today' && !t.repeat && t.due === today; // на «Сегодня» слово «сегодня» лишнее
  return `<div class="meta">${t.time ? `<span class="num">${esc(t.time)}</span>` : ''}${
    when(t) && !plain ? `<span class="${late ? 'warn' : ''}">${late ? 'просрочено, ' : ''}${esc(when(t))}</span>` : ''}${
    t.priority === 'high' ? '<span class="p-high">важно</span>' : ''}${
    ch.length ? `<span>чек-лист ${ch.filter((c) => c.done).length} из ${ch.length}</span>` : ''}${
    (t.moves || 0) >= M.MOVES_LIMIT ? `<span class="warn">переносов: ${t.moves}</span>` : ''}${
    goal ? `<span>${esc(goal.title)}</span>` : ''}</div>`;
}
const doneFor = (t, day) => (day ? M.isDoneOn(byId, t, day) : M.isDone(byId, t, today));
const check = (t, day) => `<input type="checkbox" data-act="toggle" data-id="${esc(t.id)}" data-day="${day || ''}" aria-label="Готово: ${esc(t.title)}"${doneFor(t, day) ? ' checked' : ''}>`;
const taskItem = (t, tools = '', inGoal = false, day = null) => `<li class="item ${doneFor(t, day) ? 'done' : ''}"${day && !t.repeat ? ` draggable="true" data-task="${esc(t.id)}"` : ''}>${check(t, day)}<div class="body">
  <button class="link" data-act="openTask" data-id="${esc(t.id)}">${esc(t.title)}</button>${taskMeta(t, inGoal)}${tools}</div></li>`;

function quickRow(x, i) {
  const f = (k, label, type = 'text', attr = '') => `<label class="f">${label}<input type="${type}" data-q="${i}" data-k="${k}" value="${esc(x[k] ?? '')}" ${attr}></label>`;
  const goal = `<label class="f">Цель<select data-q="${i}" data-k="goalId">${goalOptions(x.goalId)}</select></label>`;
  const more = {
    task: `${f('due', 'Срок', 'date')}${f('time', 'Время', 'time')}<label class="f">Повтор<select data-q="${i}" data-k="repeat">${options([['', 'Один раз'], ...Object.entries(M.REPEATS).map(([k, v]) => [k, cap(v)])], x.repeat || '')}</select></label>${goal}`,
    habit: `<label class="f">Как часто<select data-q="${i}" data-k="perWeek">${options([['0', 'Каждый день'], ...[1, 2, 3, 4, 5, 6].map((n) => [String(n), `${n} в неделю`])], String(x.perWeek || 0))}</select></label>${goal}`,
    expense: `${f('amount', 'Сумма, ₸', 'text', 'inputmode="decimal"')}${f('due', 'День', 'date')}`,
    goal: `${f('due', 'Срок', 'date')}${f('target', 'Число, если есть', 'text', 'inputmode="decimal"')}${f('unit', 'Единица')}`,
  };
  more.income = more.expense;
  more.event = more.task;
  return `<div class="pv"><select data-q="${i}" data-k="kind" aria-label="Что это">${options([['task', 'Дело'], ['event', 'Событие'], ['habit', 'Привычка'], ['expense', 'Расход'], ['income', 'Доход'], ['goal', 'Цель']], x.kind)}</select>
    <input data-q="${i}" data-k="title" value="${esc(x.title)}" aria-label="Текст"><button class="btn slim plain" data-act="quickDrop" data-i="${i}" aria-label="Убрать строку">✕</button>
    <div class="more">${more[x.kind]}</div></div>`;
}
function quickCard() {
  return `<section class="card sec s5"><div class="head"><h2>Быстрый ввод</h2><span class="muted small">одна мысль на строку</span></div>
    ${ui.quick ? `<p>Вот как я понял. Поправь, если что-то не так.</p><div class="preview">${ui.quick.map(quickRow).join('')}</div>
      <div class="row" style="margin-top:12px"><button class="btn main" data-act="quickSave">Сохранить</button><button class="btn" data-act="quickBack">Назад к тексту</button></div>`
    : `<textarea id="quick" data-keep rows="2" aria-label="Мысли, по одной на строку" placeholder="позвонить маме завтра в 18:00&#10;потратил 5000 обед"></textarea>
      <div class="row" style="margin-top:10px"><button class="btn main" data-act="quickParse">Разложить</button></div>`}</section>`;
}
let quickText = '';

function viewToday() {
  const p = M.dayProgress(byId, today);
  const way = climbYear(byId, today);
  const gain = climbGains(byId, way.share, today).today;
  const top = M.topThree(byId, today);
  const late = M.overdueTasks(byId, today);
  const list = M.todayTasks(byId, today);
  const habits = M.ofType(byId, 'habit').filter((h) => get(h.goalId)?.status !== 'archived').sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  const goals = openGoals().filter((g) => g.main).slice(0, 3);
  const events = M.eventsOn(byId, today);
  const tx = M.ofType(byId, 'tx').filter((x) => x.date === today);
  const toNew = M.daysBetween(today, '2027-01-01');
  const left = M.daysBetween(today, '2027-12-31');
  const hour = new Date().getHours();
  const hi = hour < 5 ? 'Доброй ночи' : hour < 12 ? 'Доброе утро' : hour < 18 ? 'Добрый день' : 'Добрый вечер';
  const [n, label] = toNew > 0 ? [toNew, `${M.plural(toNew, 'день', 'дня', 'дней')} до 2027`]
    : left >= 0 ? [left, `${M.plural(left, 'день', 'дня', 'дней')} до конца 2027`] : [0, '2027 год завершён'];

  // Дело показываем один раз: что уже в топ-3, в списках ниже не повторяем.
  const inTop = new Set(top.map((x) => x.task.id));
  const late2 = late.filter((t) => !inTop.has(t.id));
  const list2 = list.filter((t) => !inTop.has(t.id));
  const topItem = (x, i) => `<li class="item top-item ${i === 0 ? 'first' : ''} ${M.isDone(byId, x.task, today) ? 'done' : ''}">${check(x.task)}<div class="body">
    <button class="link" data-act="openTask" data-id="${esc(x.task.id)}">${esc(x.task.title)}</button>
    <p class="meta"><span class="${M.isOverdue(byId, x.task, today) ? 'warn' : ''}">${i === 0 ? 'главное дело, ' : ''}${esc(x.why)}${x.task.time ? `, в ${esc(x.task.time)}` : ''}</span></p></div>
    <button class="dotsbtn" data-act="topMore" data-id="${esc(x.task.id)}" data-slot="${x.slot}" aria-label="Что сделать с делом: ${esc(x.task.title)}">⋯</button></li>`;

  const start = M.weekStart(today);
  const habitItem = (h) => {
    const done = M.habitDone(byId, h, today);
    const s = M.streak(byId, h, today);
    const word = h.perWeek ? M.plural(s, 'неделя', 'недели', 'недель') : M.plural(s, 'день', 'дня', 'дней');
    return `<li class="item"><input type="checkbox" data-act="mark" data-id="${esc(h.id)}" aria-label="Сделано сегодня: ${esc(h.title)}"${done ? ' checked' : ''}><div class="body">
      <button class="link" data-act="openHabit" data-id="${esc(h.id)}">${esc(h.title)}</button>
      ${s || h.perWeek ? `<div class="meta">${s ? `<span>${s} ${word} подряд</span>` : ''}${h.perWeek ? `<span>за неделю ${M.weekCount(byId, h, today)} из ${h.perWeek}</span>` : ''}</div>` : ''}</div>
      <div class="dots" aria-hidden="true">${[0, 1, 2, 3, 4, 5, 6].map((i) => { const d = M.addDays(start, i); return `<i class="${M.habitDone(byId, h, d) ? 'on' : ''} ${d === today ? 'now' : ''}"></i>`; }).join('')}</div></li>`;
  };

  return `<div class="todayv"><section class="hero">${hero(way.share)}<div class="hi"><h2>${hi}</h2><p>${cap(fmtDate(today, { weekday: 'long', day: 'numeric', month: 'long' }))}</p><p class="dayline">${p.total ? `Сегодня ${p.done} из ${p.total}` : 'Дел на сегодня нет'}</p></div>
      <div class="cnt"><b class="count num">${n}</b><span>${label}</span></div>
      <div class="dayring">${ring(way.share * 100, percent2(way.share))}<span class="small">${gain >= 0.00005 ? `<b class="gain">+${percent2(gain)}</b> сегодня` : 'весь путь'}</span></div>
      <button class="heroopen" data-act="climbInfo" aria-label="Путь к вершине ${percent2(way.share)}. Показать, из чего он складывается"></button></section>
  <div class="deck" id="deck">
    <section class="card sec s1"><div class="head"><h2>Топ-3 на сегодня</h2><span class="muted small">подбирает планер</span></div>
      ${top.length ? `<ul>${top.map(topItem).join('')}</ul>` : '<p class="empty">Добавь дело или возьми задачу с доски, и здесь появится, с чего начать.</p>'}</section>
    ${late2.length ? `<section class="card sec s0"><div class="head"><h2>${late2.length < late.length ? 'Ещё просрочено' : 'Просрочено'}</h2><span class="num">${late2.length}</span></div><ul>${late2.map((t) => taskItem(t, t.repeat ? `<div class="tools"><button class="btn slim" data-act="skipOcc" data-id="${esc(t.id)}">Пропустить этот раз</button></div>` : `<div class="tools">
      <button class="btn slim" data-act="toDay" data-n="0" data-id="${esc(t.id)}">На сегодня</button><button class="btn slim" data-act="toDay" data-n="1" data-id="${esc(t.id)}">На завтра</button></div>`)).join('')}</ul></section>` : ''}
    <section class="card sec s2"><div class="head"><h2>${list2.length < list.length ? 'Остальные дела' : 'Дела на сегодня'}</h2>${list.length ? `<span class="muted num">${list.filter((t) => M.isDone(byId, t, today)).length} из ${list.length}</span>` : ''}</div>
      ${events.length ? `<ul>${events.map((e) => calendar.eventItem(e, today)).join('')}</ul>` : ''}
      ${list2.length ? `<ul>${list2.map((t) => taskItem(t)).join('')}</ul>` : events.length ? '' : `<p class="empty">${list.length ? 'Всё на сегодня уже в топ-3.' : 'На сегодня ничего не записано.'}</p>`}
      <form class="add" data-form="addToday"><input id="add-today" data-keep name="title" maxlength="300" autocomplete="off" aria-label="Новое дело" placeholder="Добавить дело"><button class="btn main" aria-label="Добавить">+</button></form>
      <label class="check"><input type="checkbox" data-act="addDaily"${ui.addDaily ? ' checked' : ''}>Повторять каждый день</label></section>
    ${quickCard()}
    <section class="card sec s3"><div class="head"><h2>Привычки</h2><button class="btn slim" data-act="newHabit">+ Привычка</button></div>
      ${habits.length ? `<ul>${habits.map(habitItem).join('')}</ul>` : '<p class="empty">Начни с одной маленькой привычки.</p>'}</section>
    <section class="card sec s4"><div class="head"><h2>Главные цели</h2><a class="btn slim" style="color:inherit;text-decoration:none" href="#goals">Все цели</a></div>
      ${goals.length ? goals.map((g) => { const q = M.goalProgress(byId, g, today); return `<button class="goal-line" data-act="showGoal" data-id="${esc(g.id)}">${ring(q.percent)}<span><b>${esc(g.title)}</b><br><span class="small ${q.pace === 'late' ? 'warn' : 'muted'}">${esc(paceText(q))}</span></span>${goalThumb(g.id)}</button>`; }).join('')
    : '<p class="empty">Отметь до трёх целей как главные.</p>'}${extras.wheelLine()}</section>
    ${extras.todayCards()}
    ${tx.length ? `<section class="card sec s2"><div class="head"><h2>Деньги сегодня</h2><button class="btn slim" data-act="goMoney">Все</button></div><ul>${tx.map((x) => `<li class="item"><div class="body">${esc(x.title)}</div><b class="num">${x.kind === 'income' ? '+' : '−'}${money(x.amount)}</b><button class="btn slim plain" data-act="delTx" data-id="${esc(x.id)}" aria-label="Удалить запись">✕</button></li>`).join('')}</ul></section>` : ''}
  </div></div>`;
}

/* ---------- Доска ---------- */
function boardTasks() {
  return M.activeTasks(byId).filter((t) => !ui.boardGoal || (ui.boardGoal === 'none' ? !t.goalId : t.goalId === ui.boardGoal));
}
function viewBoard() {
  const tasks = boardTasks();
  const s = M.boardStats(byId, tasks, today);
  const inCol = (c) => tasks.filter((t) => M.columnOf(byId, t, today) === c)
    .sort((a, b) => (c === 'done' ? (b.doneAt || today).localeCompare(a.doneAt || today) : 0) || (a.order ?? 0) - (b.order ?? 0));
  const cardHtml = (t) => `<article class="tcard ${M.isDone(byId, t, today) ? 'done' : ''}" draggable="true" data-task="${esc(t.id)}">
    <button class="link" data-act="openTask" data-id="${esc(t.id)}">${esc(t.title)}</button>${taskMeta(t)}
    <button class="btn slim" data-act="pickColumn" data-id="${esc(t.id)}">Переместить</button></article>`;
  const cols = M.COLUMNS.map((c) => ({ ...c, list: inCol(c.id) }));
  return `<div class="page-head"><h1>Доска</h1><button class="btn main" data-act="newTask" data-col="${ui.lane === 'done' ? 'week' : ui.lane}">+ Задача</button></div>
  <section class="card stats">${ring(s.percent)}<div><b class="num">${s.done}</b>сделано</div><div><b class="num">${s.left}</b>осталось</div><div class="${s.overdue ? 'warn' : ''}"><b class="num">${s.overdue}</b>просрочено</div>
    <select id="board-goal" data-act="boardGoal" aria-label="Фильтр по цели">${options([['', 'Все цели'], ['none', 'Без цели'], ...openGoals().map((g) => [g.id, g.title])], ui.boardGoal)}</select></section>
  <div class="tabs">${cols.map((c) => `<button class="btn slim" data-act="lane" data-id="${c.id}" aria-pressed="${ui.lane === c.id}">${c.title} ${c.list.length}</button>`).join('')}</div>
  <div class="board">${cols.map((c) => `<section class="lane ${ui.lane === c.id ? 'show' : ''}" data-lane="${c.id}" aria-label="${c.title}"><div class="head"><h2>${c.title}</h2>
    <span class="num ${c.id === 'doing' && c.list.length > M.WIP_LIMIT ? 'warn' : 'muted'}">${c.list.length}${c.id === 'doing' ? ` из ${M.WIP_LIMIT}` : ''}</span></div>
    ${c.list.map(cardHtml).join('')}${c.id === 'done' ? '' : `<button class="btn slim plain" data-act="newTask" data-col="${c.id}">+ Добавить</button>`}</section>`).join('')}</div>`;
}

/* ---------- Цели ---------- */
function paceText(q) {
  if (q.pace === 'done') return 'завершена';
  if (q.empty) return 'добавь шаги или показатель';
  const left = q.daysLeft === null ? '' : q.daysLeft < 0 ? `, срок прошёл ${days(-q.daysLeft)} назад` : `, осталось ${days(q.daysLeft)}`;
  if (q.pace === 'late') return `отстаю${q.behind ? ` на ${q.behind}%` : ''}${left}`;
  return (q.pace === 'ok' ? 'успеваю' : 'без срока') + left;
}
function metricHtml(x) {
  const m = x.metric;
  const u = m.unit ? ` ${esc(m.unit)}` : '';
  return `<div class="metric"><b>${esc(m.title)}</b>
    ${x.counted ? `<div class="bar"><i style="width:${x.share * 100}%"></i></div><p class="small muted">Было ${fmt(m.start)}, сейчас ${fmt(x.value)}, цель ${fmt(m.target)}${u}. ${
    x.left ? `Осталось ${fmt(x.left)}${u}${x.perMonth ? `, это ${fmt(x.perMonth >= 100 ? Math.ceil(x.perMonth) : Math.ceil(x.perMonth * 10) / 10)}${u} в месяц` : ''}.` : 'Готово.'}</p>`
    : `<p class="small muted">Сейчас ${fmt(x.value)}${u}</p>`}
    ${m.habitId ? '<p class="small muted">Растёт сам, когда отмечаешь привычку.</p>' : m.src ? '<p class="small muted">Считается сам из раздела «Деньги».</p>' : `<div class="row" style="margin-top:7px"><input id="m-${esc(m.id)}" data-act="metric" data-id="${esc(m.id)}" inputmode="decimal" value="${esc(m.current)}" aria-label="Сейчас: ${esc(m.title)}"><button class="btn slim" data-act="metricPlus" data-id="${esc(m.id)}">+1</button></div>`}</div>`;
}
const pic = (p, cls = '') => (photoUrl(p.id) ? `<img src="${photoUrl(p.id)}" alt="" decoding="sync"${cls && ` class="${cls}"`}>` : '<span class="picwait">загружается</span>');
const goalThumb = (id) => { const p = goalPhotos(id).find((x) => photoUrl(x.id)); return p ? pic(p, 'thumb') : ''; };
const picIcon = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5"/><circle cx="8.5" cy="10" r="1.5"/><path d="M4 17l5-4 3.5 2.5L16 11l4.5 5"/></svg>';
// Закрытая цель показывает до трёх картинок, открытая все.
function goalPics(g, open) {
  const list = goalPhotos(g.id);
  const id = esc(g.id);
  if (!list.length) return g.main || open ? `<button class="nopics" data-act="addPhoto" data-id="${id}">${picIcon}Добавить картинки</button>` : '';
  if (!g.main && !open) return '';
  const show = open ? list : list.slice(0, 3);
  return `<div class="pics ${open ? 'all' : `n${show.length}`}">${show.map((p, i) => `<button data-act="viewPhoto" data-id="${esc(p.id)}" aria-label="Картинка ${i + 1} из ${list.length}: ${esc(g.title)}">${pic(p)}${!open && i === 2 && list.length > 3 ? `<b>+${list.length - 3}</b>` : ''}</button>`).join('')}${
    open && list.length < MAX_PHOTOS ? `<button class="nopics" data-act="addPhoto" data-id="${id}">${picIcon}Добавить</button>` : ''}</div>`;
}
function photoDialog(id) {
  const p = get(id);
  const list = p ? goalPhotos(p.goalId) : [];
  const i = list.indexOf(p);
  if (i < 0) { dlg.close(); return; }
  const to = (n) => esc(list[(i + n + list.length) % list.length].id);
  openDialog(`<h2 id="dlg-title">${esc(get(p.goalId)?.title || 'Картинка')}</h2><div class="view">${pic(p)}
    ${list.length > 1 ? `<button type="button" class="icon prev" data-act="viewPhoto" data-id="${to(-1)}" aria-label="Предыдущая">‹</button><button type="button" class="icon next" data-act="viewPhoto" data-id="${to(1)}" aria-label="Следующая">›</button>` : ''}</div>
    <div class="foot"><button type="button" class="btn plain left" data-act="delPhoto" data-id="${esc(id)}">Удалить</button>${i ? `<button type="button" class="btn" data-act="firstPhoto" data-id="${esc(id)}">Сделать первой</button>` : ''}<button type="button" class="btn main" data-act="closeDlg">Закрыть</button></div>`, async () => true);
  dlg.className = 'photo';
}
let photoGoal = null;
function goalCard(g) {
  const q = M.goalProgress(byId, g, today);
  const open = ui.open.has(g.id);
  const next = q.steps.find((t) => t.status !== 'done');
  const habits = M.ofType(byId, 'habit').filter((h) => h.goalId === g.id);
  const daily = M.goalTasks(byId, g.id).filter((t) => t.repeat);
  // Общий итог, когда у нескольких показателей одна единица (например, подписчики в соцсетях).
  const units = new Set(q.metrics.map((x) => x.metric.unit));
  const total = g.showTotal && units.size === 1 && q.metrics.length > 1
    ? `<p><b>Общий итог: ${fmt(q.metrics.reduce((s, x) => s + x.value, 0))} ${esc([...units][0])}</b></p>` : '';
  const id = esc(g.id);
  return `<article class="card goal ${g.main ? 'main' : ''} ${open ? 'open' : ''}" id="goal-${id}">${goalPics(g, open)}
    <div class="goal-row"><button class="goal-top" data-act="openGoal" data-id="${id}" aria-expanded="${open}">${ring(q.percent)}<span>${g.main ? '<span class="small p-high">Главная</span>' : ''}<strong>${esc(g.title)}</strong>
      <span class="small ${q.pace === 'late' ? 'warn' : q.pace === 'ok' ? 'ok' : 'muted'}">${esc(paceText(q))}</span>
      ${!open && next ? `<br><span class="small muted">Дальше: ${esc(next.title)}</span>` : ''}</span></button>${open || g.main ? '' : goalPhotos(g.id).length ? `<button class="side" data-act="viewPhoto" data-id="${esc(goalPhotos(g.id)[0].id)}" aria-label="Картинки: ${esc(g.title)}">${pic(goalPhotos(g.id)[0])}${goalPhotos(g.id).length > 1 ? `<b>${goalPhotos(g.id).length}</b>` : ''}</button>` : `<button class="icon" data-act="addPhoto" data-id="${id}" aria-label="Добавить картинку: ${esc(g.title)}" title="Добавить картинку">${picIcon}</button>`}</div>
    ${open ? `<div class="inside">${g.note ? `<p style="white-space:pre-line">${esc(g.note)}</p>` : ''}
      <p class="muted">${[g.due ? `Срок ${fmtDate(g.due)}` : 'Срок не задан', q.steps.length ? `шагов осталось ${q.stepsLeft} из ${q.steps.length}` : '',
    q.overdueSteps ? `просрочено шагов: ${q.overdueSteps}` : ''].filter(Boolean).join(', ')}</p>
      <div><h3>Шаги</h3>${q.steps.length || daily.length ? `<ul>${[...q.steps, ...daily].map((t) => taskItem(t, '', true)).join('')}</ul>` : '<p class="empty">Разбей цель на шаги.</p>'}
        <form class="add" data-form="addStep" data-id="${id}"><input id="step-${id}" data-keep name="title" maxlength="300" autocomplete="off" aria-label="Новый шаг" placeholder="Новый шаг, можно со сроком: до 1 июня"><button class="btn main" aria-label="Добавить шаг">+</button></form></div>
      <div>${q.metrics.length ? `<h3>Показатели</h3>${total}${q.metrics.map(metricHtml).join('')}` : ''}
        ${habits.length ? `<h3 style="margin-top:12px">Привычки</h3><ul>${habits.map((h) => `<li class="item"><div class="body"><button class="link" data-act="openHabit" data-id="${esc(h.id)}">${esc(h.title)}</button><span class="small muted">${h.perWeek ? `${h.perWeek} в неделю` : 'каждый день'}</span></div></li>`).join('')}</ul>` : ''}</div>
      <div class="row"><button class="btn" data-act="editGoal" data-id="${id}">Изменить</button>
        ${g.status === 'active' ? `<button class="btn" data-act="finishGoal" data-id="${id}">Завершить</button><button class="btn plain" data-act="archiveGoal" data-id="${id}">В архив</button>`
    : `<button class="btn" data-act="reopenGoal" data-id="${id}">Вернуть в активные</button><button class="btn plain" data-act="delGoal" data-id="${id}">Удалить навсегда</button>`}</div></div>` : ''}</article>`;
}
function viewGoals() {
  const all = M.ofType(byId, 'goal');
  const by = (s) => all.filter((g) => g.status === s);
  const list = M.sortGoals(by(ui.goalView));
  const empty = { active: 'Целей пока нет. Добавь первую или загрузи файл с целями в настройках.', done: 'Завершённых целей пока нет.', archived: 'Архив пуст.' };
  return `<div class="page-head goals-head"><h1>Цели</h1><button class="btn main" data-act="newGoal">Добавить цель</button></div>
    <div class="row" style="margin-bottom:16px">${[['active', 'Активные'], ['done', 'Завершённые'], ['archived', 'Архив']].map(([v, t]) => `<button class="btn slim" data-act="goalView" data-id="${v}" aria-pressed="${ui.goalView === v}">${t} ${by(v).length}</button>`).join('')}</div>
    ${list.length ? [list.filter((g) => g.main), list.filter((g) => !g.main)].map((part, i) => (part.length ? `<div class="goals ${i ? '' : 'mains'}">${part.map(goalCard).join('')}</div>` : '')).join('') : `<p class="empty">${empty[ui.goalView]}</p>`}`;
}

/* ---------- Настройки ---------- */
function syncCard() {
  if (sync.connected) {
    const at = sync.at ? new Date(sync.at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) : 'ещё не было';
    return `<p style="margin:8px 0">Подключено к ${esc(sync.repo)}. Последняя синхронизация: ${esc(at)}.${waiting() ? ` Картинок ждёт отправки: ${waiting()}.` : ''}</p>
      ${sync.error ? `<p class="warn" style="margin-bottom:8px">${esc(sync.error)}</p>` : sync.offline ? '<p class="muted" style="margin-bottom:8px">Нет сети. Изменения сохранены здесь и уйдут, когда появится интернет.</p>' : ''}
      <div class="row"><button class="btn main" data-act="syncNow">Синхронизировать</button><button class="btn" data-act="syncOff">Отключить на этом устройстве</button></div>`;
  }
  return `<p style="margin:8px 0 14px">Токен хранится только на этом устройстве. Он не попадает в копию данных и на экран.</p>
    <form class="form" data-form="connect"><label class="f">Приватный репозиторий с данными<input id="sync-repo" data-keep name="repo" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="имя/репозиторий" value="${esc(sync.repo)}"></label>
    <label class="f">Токен GitHub<input id="sync-token" data-keep name="token" type="password" autocomplete="off" placeholder="github_pat_…"></label>
    <div class="row"><button class="btn main">Подключить</button></div></form>
    ${sync.error ? `<p class="warn" style="margin-top:12px">${esc(sync.error)}</p>` : ''}`;
}
function viewSettings() {
  const n = [...byId.values()].filter((r) => !r.deleted).length;
  return `<div class="page-head"><h1>Настройки</h1></div><div class="col" style="max-width:680px">${extras.settingsCards()}
    <section class="card"><h2>Копия данных</h2><p style="margin:8px 0 14px">Всё хранится на этом устройстве, записей: ${fmt(n)}. Скачай копию, чтобы не потерять данные. При загрузке записи объединяются: остаётся та, что изменена позже.</p>
      <div class="row"><button class="btn main" data-act="export">Скачать копию</button><button class="btn" data-act="import">Загрузить из файла</button></div>
      <input type="file" id="file" accept=".json,application/json" hidden></section>
    <section class="card"><h2>Синхронизация</h2>${syncCard()}</section><p class="muted small">Версия ${esc(ui.version)}</p></div>`;
}

/* ---------- отрисовка ---------- */
const ICONS = {
  today: '<path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/><circle cx="12" cy="12" r="4"/>',
  board: '<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="10" rx="1.5"/><rect x="17" y="4" width="4" height="13" rx="1.5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  money: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17v3M4 7.5V17a2.5 2.5 0 0 0 2.5 2.5H20V8H6"/><circle cx="16" cy="13.7" r="1.2"/>',
  ramazan: '<path d="M4 12a8 7 0 1 1 4 6l-4 2 1.2-4A7 7 0 0 1 4 12z"/>',
  overview: '<path d="M4 20V11M10 20V4M16 20v-7M21 20H3"/>',
  goals: '<path d="M3 20l6.5-12 4 7 2.5-4 5 9z"/><path d="M9.5 8V3l4 1.6-4 1.6"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
};
const kit = {
  cap, fmt, esc, ring, fmtDate, get, options, goalOptions, openDialog, foot, choose, sure, toast, days, taskItem, taskDialog, freshTask, postpone,
  today: () => today, render: () => render(),
  hold: (on) => { dragId = on ? 'grid' : null; if (!on && renderLater) render(); }, closeDialog: () => dlg.close(),
};
const extras = makeExtras(kit);
const moneyView = makeMoney(kit);
const ramazan = makeRamazan(kit);
const calendar = makeCalendar({ ...kit, wheelCard: extras.wheelCard });
const VIEWS = {
  today: ['Сегодня', viewToday], board: ['Доска', viewBoard], calendar: ['Календарь', calendar.viewCalendar],
  money: ['Деньги', moneyView.viewMoney], goals: ['Цели', viewGoals], overview: ['Обзор', calendar.viewOverview], ramazan: ['Рамазан', ramazan.view], settings: ['Настройки', viewSettings],
};
const route = () => (VIEWS[location.hash.slice(1)] ? location.hash.slice(1) : 'today');

function renderStatus() {
  const s = $('#save');
  const state = saveState.status === 'error' || sync.error ? 'error' : saveState.status === 'saving' ? 'saving'
    : sync.busy ? 'sync' : sync.connected && sync.dirty ? 'wait' : 'saved';
  s.className = `save ${state}`;
  s.textContent = { saved: 'сохранено', saving: 'сохраняю', sync: 'синхронизация', wait: sync.offline ? 'ждёт сети' : 'отправляю', error: 'ошибка' }[state];
  s.title = saveState.error || sync.error;
  const ago = sync.at ? Date.now() - sync.at : null;
  $('#fresh').textContent = !sync.connected ? '' : sync.offline ? 'нет сети' : ago === null ? '' : ago < 20000 ? 'обновлено только что'
    : `обновлено в ${new Date(sync.at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
  $('#refresh').classList.toggle('spin', sync.busy);
}
// Запоминаем высоту на утро, чтобы показать прибавку за день и за месяц. До первой сверки с GitHub не пишем: данные могли ещё не прийти.
function markMorning() {
  if (get(climbId(today)) || (sync.connected && !sync.at) || !M.ofType(byId, 'goal').length) return;
  save({ id: climbId(today), type: 'climb', day: today, p: climbYear(byId, today).share });
}
let renderLater = false;
let dragId = null;
function render() {
  const r = route();
  if (dragId) { renderLater = true; return; } // не выдёргиваем карточку из-под мыши
  renderLater = false;
  extras.applyTheme();
  $('#gear').toggleAttribute('aria-current', r === 'settings');
  $('#ram').toggleAttribute('aria-current', r === 'ramazan');
  $('#ram').classList.toggle('soon', !ramazan.ready());
  $('#nav').innerHTML = Object.entries(VIEWS).filter(([k]) => k !== 'settings').map(([k, [t]]) => `<a href="#${k}" class="nav-${k}"${k === r ? ' aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>${t}${k === 'ramazan' && !ramazan.ready() ? ' <small>скоро</small>' : ''}</a>`).join('');
  const el = document.activeElement;
  const focus = main.contains(el) && el.id ? { id: el.id, a: el.selectionStart, b: el.selectionEnd } : null;
  // Недописанный текст не пропадает, когда экран обновляется.
  const drafts = [...main.querySelectorAll('[data-keep]')].map((x) => [x.id, x.value]);
  main.innerHTML = VIEWS[r][1]();
  if (r === 'today') { placeCards($('#deck')); climb(); markMorning(); }
  if (r === 'calendar') calendar.after();
  if (r === 'ramazan') ramazan.after();
  drafts.forEach(([id, v]) => { const x = document.getElementById(id); if (x) x.value = v; });
  if (r === 'today' && !ui.quick && quickText && $('#quick') && !$('#quick').value) $('#quick').value = quickText;
  if (focus) {
    const x = document.getElementById(focus.id);
    x?.focus({ preventScroll: true });
    if (x && focus.a != null) try { x.setSelectionRange(focus.a, focus.b); } catch { /* поле без выделения */ }
  }
  renderStatus();
  if (saveState.status === 'error') toast(`Не удалось сохранить: ${saveState.error}`);
}

/* ---------- нажатия ---------- */
const dayRec = () => get(`day:${today}`) || {};
const saveDay = (o) => save({ id: `day:${today}`, type: 'day', ...o });
const pinsNow = () => [0, 1, 2].map((i) => dayRec().pins?.[i] || null);

const actions = {
  closeDlg: () => dlg.close(),
  dropRow: (el) => el.closest('[data-check], [data-metric]').remove(),
  addCheck: () => { $('#rows', dlg).insertAdjacentHTML('beforeend', checkRow()); $('#rows > :last-child input[type=text]', dlg).focus(); },
  addMetric: () => { $('#rows', dlg).insertAdjacentHTML('beforeend', metricRow()); $('#rows > :last-child input', dlg).focus(); },

  openTask: (el) => { const t = get(el.dataset.id); if (t) taskDialog(t, false); },
  newTask: (el) => taskDialog(freshTask({ status: el.dataset.col, goalId: get(ui.boardGoal) ? ui.boardGoal : null }), true),
  delTask: async (el) => { if (await sure('Удалить задачу?', 'Вернуть её будет нельзя.', 'Удалить')) { dlg.close(); await remove(el.dataset.id); } },
  skipOcc: (el) => { const t = get(el.dataset.id); const day = M.currentOcc(t, today); return save({ id: M.markId('occ', t.id, day), type: 'occ', taskId: t.id, day, done: false, skip: true }); },
  toDay: (el) => postpone(el.dataset.id, M.addDays(today, Number(el.dataset.n))),

  topMore: async (el) => {
    const x = M.topThree(byId, today).find((y) => y.task.id === el.dataset.id);
    if (!x) return;
    const t = x.task;
    const late = M.isOverdue(byId, t, today);
    const pick = await choose(t.title, '', [...(x.slot ? [['topMain', 'Сделать главным делом дня']] : []), ['topPin', x.pinned ? 'Открепить' : 'Закрепить в топ-3'], ['topSwap', 'Заменить другим делом'],
      ...(t.repeat ? (late ? [['skipOcc', 'Пропустить этот раз']] : []) : [...(late ? [['0', 'Перенести на сегодня']] : []), ['1', 'Перенести на завтра']])]);
    if (!pick) return;
    const data = { id: t.id, slot: x.slot, n: pick };
    await (actions[pick] || actions.toDay)({ dataset: data });
  },
  topPin: (el) => {
    const pins = pinsNow();
    const slot = Number(el.dataset.slot);
    pins[slot] = pins[slot] === el.dataset.id ? null : el.dataset.id;
    return saveDay({ pins });
  },
  topMain: (el) => {
    const pins = pinsNow().map((p) => (p === el.dataset.id ? null : p));
    if (pins[0]) { const free = pins.indexOf(null); if (free > 0) pins[free] = pins[0]; }
    pins[0] = el.dataset.id;
    return saveDay({ pins });
  },
  topSwap: async (el) => {
    const shown = M.topThree(byId, today).map((x) => x.task.id);
    const ranked = M.rankTasks(byId, today);
    const rest = M.activeTasks(byId).filter((t) => !M.isDone(byId, t, today) && !ranked.includes(t))
      .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
    const list = [...ranked, ...rest].filter((t) => !shown.includes(t.id)).slice(0, 12);
    if (!list.length) { toast('Других открытых задач пока нет'); return; }
    const id = await choose('На что заменить?', '', list.map((t) => [t.id, `${t.title}${when(t) ? `, ${when(t)}` : ''}`]));
    if (!id) return;
    const pins = pinsNow();
    pins[Number(el.dataset.slot)] = id;
    await saveDay({ pins, skips: [...new Set([...(dayRec().skips || []), el.dataset.id])].filter((x) => x !== id) });
  },

  newHabit: () => habitDialog({ id: newId(), type: 'habit', title: '', perWeek: 0, goalId: null, order: Date.now() }, true),
  openHabit: (el) => { const h = get(el.dataset.id); if (h) habitDialog(h, false); },
  delHabit: async (el) => {
    if (await sure('Удалить привычку?', 'Серия и отметки пропадут из планера.', 'Удалить')) { dlg.close(); await remove(el.dataset.id); }
  },

  quickParse: () => {
    quickText = $('#quick').value;
    const items = parseLines(quickText, today);
    if (!items.length) { toast('Напиши хотя бы одну строку'); return; }
    ui.quick = items;
    render();
  },
  quickBack: () => { ui.quick = null; render(); $('#quick').focus(); },
  quickDrop: (el) => { ui.quick.splice(Number(el.dataset.i), 1); if (!ui.quick.length) ui.quick = null; render(); },
  quickSave: quickSave,
  delTx: async (el) => { if (await sure('Удалить запись?', '', 'Удалить')) await remove(el.dataset.id); },

  lane: (el) => { ui.lane = el.dataset.id; render(); },
  pickColumn: async (el) => {
    const t = get(el.dataset.id);
    const cur = M.columnOf(byId, t, today);
    const to = await choose('Куда переместить?', t.title, M.COLUMNS.filter((c) => c.id !== cur).map((c) => [c.id, c.title]));
    if (to) await moveTask(t.id, to);
  },

  showGoal: (el) => {
    ui.goalView = 'active';
    ui.open.add(el.dataset.id);
    location.hash = 'goals';
    setTimeout(() => document.getElementById(`goal-${el.dataset.id}`)?.scrollIntoView({ block: 'start' }), 60);
  },
  openGoal: (el) => { const { id } = el.dataset; if (!ui.open.delete(id)) ui.open.add(id); render(); $(`[data-act=openGoal][data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true }); },
  goalView: (el) => { ui.goalView = el.dataset.id; render(); },
  newGoal: () => goalDialog(freshGoal(), true),
  editGoal: (el) => goalDialog(get(el.dataset.id), false),
  finishGoal: async (el) => {
    const g = get(el.dataset.id);
    const q = M.goalProgress(byId, g, today);
    const text = q.percent < 100 ? `Сейчас ${q.percent}%. Незакрытые шаги останутся на доске.` : 'Все шаги и показатели выполнены.';
    if (await sure('Завершить цель?', text, 'Завершить')) { await save({ id: g.id, status: 'done', finishedAt: today }); toast('Цель завершена. Поздравляю!'); }
  },
  archiveGoal: async (el) => {
    if (await sure('Убрать цель в архив?', 'Её задачи и привычки скроются из остальных разделов. Вернуть можно в любой момент.', 'В архив')) await save({ id: el.dataset.id, status: 'archived' });
  },
  reopenGoal: async (el) => {
    const g = get(el.dataset.id);
    const full = g.main && openGoals().filter((x) => x.main).length >= M.MAX_MAIN_GOALS;
    await save({ id: g.id, status: 'active', main: g.main && !full });
    if (full) toast('Главных целей уже три, поэтому эта вернулась обычной');
  },
  delGoal: async (el) => {
    const { id } = el.dataset;
    if (!(await sure('Удалить цель навсегда?', 'Задачи и привычки останутся, но без цели. Вернуть цель будет нельзя.', 'Удалить'))) return;
    const linked = [...byId.values()].filter((r) => !r.deleted && r.goalId === id && !['metric', 'photo'].includes(r.type));
    await save(...linked.map((r) => ({ id: r.id, goalId: null })));
    await remove(id, ...M.goalMetrics(byId, id).map((m) => m.id), ...goalPhotos(id).map((p) => p.id));
  },
  addPhoto: (el) => { photoGoal = el.dataset.id; $('#photo-file').click(); },
  viewPhoto: (el) => photoDialog(el.dataset.id),
  firstPhoto: async (el) => {
    const p = get(el.dataset.id);
    await save({ id: p.id, order: (goalPhotos(p.goalId)[0].order ?? 0) - 1 });
    photoDialog(p.id);
  },
  delPhoto: async (el) => { if (await sure('Удалить картинку?', 'Она пропадёт на всех устройствах.', 'Удалить')) { dlg.close(); await dropPhoto(el.dataset.id); refreshPhotos(); } },
  climbInfo: () => {
    const way = climbYear(byId, today);
    const months = climbGains(byId, way.share, today).months.reverse();
    const row = (t, share, w) => `<div><div class="line"><span>${esc(t)}</span><b class="num">${percent2(share)}</b></div><i style="width:${Math.max(share * 100, 0.6)}%"></i><p class="small muted">даёт горе ${percent2(share * w)} из ${percent2(w)}</p></div>`;
    const names = { main: 'Главные цели', other: 'Остальные цели', daily: 'Ежедневные дела и привычки' };
    openDialog(`<h2 id="dlg-title">Путь к вершине: ${percent2(way.share)}</h2>
      <p class="muted">Вершина это выполненные цели. Рассрочка идёт в зачёт целиком, даже если платежи заканчиваются позже 2027 года. Главные цели весят ${WEIGHTS.main}%, остальные ${WEIGHTS.other}%, ежедневные дела ${WEIGHTS.daily}%.</p>
      ${way.groups.map((g) => (g.key === 'main' ? `<h3 class="wayh">${names.main}</h3><div class="bars">${g.items.map((x) => row(x.title, x.share, g.w / g.items.length)).join('')}</div>`
    : `${g.key === 'other' || way.groups.length === 1 ? '<h3 class="wayh">Остальное</h3>' : ''}<div class="bars">${row(names[g.key], g.share, g.w)}</div>`)).join('')}
      ${months.length ? `<h3 class="wayh">По месяцам</h3><div class="lines">${months.map((x) => `<div class="line"><span>${cap(fmtDate(`${x.month}-01`, { month: 'long', year: 'numeric' }))}</span><b class="num">${x.gain < 0 ? '−' : '+'}${percent2(x.gain)}</b></div>`).join('')}</div>` : ''}
      <p class="small muted" style="margin-top:14px">Гора растёт, когда закрываешь шаги целей и пункты их чек-листов, когда меняются показатели и когда отмечаешь дела дня. Если у цели есть своё число, например подписчики, процент идёт по нему, а шаги немного добавляют. Важный шаг считается за два. Новый шаг может немного опустить процент: работы стало больше.</p>
      <div class="foot"><button type="button" class="btn main" data-act="closeDlg">Понятно</button></div>`, async () => true);
  },
  metricPlus: (el) => { const m = get(el.dataset.id); return save({ id: m.id, current: Math.round((m.current + 1) * 100) / 100 }); },

  export: async () => {
    const photos = await exportPhotos();
    const text = Object.keys(photos).length ? backup().replace(/\]\}\n$/, `],"photos":${JSON.stringify(photos)}}\n`) : backup();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = `planer-copy-${today}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  import: () => $('#file').click(),
  syncNow: async () => { await syncNow(); if (!sync.error) toast(sync.offline ? 'Нет сети, отправлю позже' : 'Синхронизировано'); },
  syncOff: async () => {
    if (await sure('Отключить синхронизацию?', 'Токен удалится с этого устройства. Все записи останутся и здесь, и на GitHub.', 'Отключить')) await disconnect();
  },
};

// Галочки и поля: срабатывают на change, а не на click.
const changes = {
  metricSrc: (el) => {
    const row = el.closest('[data-metric]');
    const f = (k) => row.querySelector(`[data-k=${k}]`);
    f('current').disabled = !!el.value;
    if (!el.value) return;
    f('current').value = fromMoney(byId, el.value, today) ?? '';
    if (!f('unit').value) f('unit').value = '₸';
    if (!f('title').value) f('title').value = el.selectedOptions[0].textContent.replace('Деньги: ', '');
    if (el.value.startsWith('debt:') && !f('target').value) f('target').value = get(el.value.slice(5))?.total || '';
  },
  toggle: (el) => toggleTask(el.dataset.id, el.dataset.day),
  mark: (el) => save({ id: M.markId('mark', el.dataset.id, today), type: 'mark', habitId: el.dataset.id, day: today, done: el.checked }),
  addDaily: (el) => { ui.addDaily = el.checked; },
  boardGoal: (el) => { ui.boardGoal = el.value; render(); },
  metric: (el) => {
    const v = num(el.value);
    if (v === null) { toast('Здесь нужно число'); render(); return undefined; }
    return save({ id: el.dataset.id, current: v });
  },
};

async function quickSave() {
  const bad = ui.quick.find((x) => !x.title?.trim() || (['expense', 'income'].includes(x.kind) && !(num(x.amount) > 0)));
  if (bad) { toast(bad.title?.trim() ? 'Укажи сумму больше нуля' : 'У каждой строки нужен текст'); return; }
  const base = Date.now();
  const recs = ui.quick.flatMap((x, i) => {
    const title = x.title.trim();
    const order = base + i;
    if (x.kind === 'task') return [freshTask({ title, due: x.due || null, time: x.time || null, repeat: x.repeat || null, goalId: x.goalId || null, order })];
    if (x.kind === 'event') return [{ ...calendar.freshEvent(x.due || today), title, time: x.time || null, repeat: x.repeat || null, goalId: x.goalId || null }];
    if (x.kind === 'habit') return [{ id: newId(), type: 'habit', title, perWeek: Number(x.perWeek) || 0, goalId: x.goalId || null, order }];
    if (x.kind === 'goal') {
      const g = freshGoal({ title, due: x.due || null, order });
      const target = num(x.target);
      return target ? [g, { id: newId(), type: 'metric', goalId: g.id, title: 'Прогресс', unit: x.unit || '', start: 0, current: 0, target, order: 0 }] : [g];
    }
    return [{ id: newId(), type: 'tx', kind: x.kind, title, amount: num(x.amount), date: x.due || today }];
  });
  const n = ui.quick.length;
  ui.quick = null;
  quickText = '';
  await save(...recs);
  if (saveState.status === 'saved') toast(`Сохранено: ${n}`);
}

const forms = {
  connect: async (f) => {
    const btn = f.querySelector('.btn');
    btn.disabled = true;
    const ok = await connect(f.repo.value, f.token.value);
    if (ok) toast('Синхронизация включена');
    // Неудачный токен убираем, иначе следующий вставится за ним вплотную.
    else if ($('#sync-token')) { $('#sync-token').value = ''; $('#sync-token').focus(); }
  },
  addToday: async (f) => {
    const x = parseLine(f.title.value, today);
    if (!x) return;
    // Здесь всегда дело, даже если строка похожа на привычку.
    const title = x.kind === 'task' ? x.title : f.title.value.trim();
    const due = x.kind === 'task' && x.due ? x.due : today;
    f.title.value = '';
    const repeat = ui.addDaily ? 'day' : x.repeat || null;
    ui.addDaily = false;
    await save(freshTask({ title, due, time: x.kind === 'task' ? x.time : null, repeat }));
    if (due > today) toast(`Записал на ${fmtDate(due)}`);
  },
  addStep: async (f) => {
    const x = parseLine(f.title.value, today);
    if (!x) return;
    const plain = x.kind === 'task';
    const title = plain ? x.title : f.title.value.trim();
    f.title.value = '';
    await save(freshTask({ title, due: plain ? x.due : null, time: plain ? x.time : null, repeat: (plain && x.repeat) || null, goalId: f.dataset.id, status: 'idea' }));
  },
};

Object.assign(actions, calendar.actions, moneyView.actions, extras.actions, ramazan.actions, {
  refresh: async () => {
    if (!sync.connected) { toast('Сначала подключи синхронизацию в настройках'); location.hash = 'settings'; return; }
    swReg?.update().catch(() => {});
    await syncNow();
    if (!sync.error) toast(sync.offline ? 'Нет сети. Изменения сохранены и уйдут позже' : 'Обновлено, всё свежее');
  },
  reload: () => location.reload(),
});
Object.assign(changes, calendar.changes, moneyView.changes, extras.changes);
Object.assign(forms, calendar.forms, moneyView.forms, extras.forms, ramazan.forms);

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el && actions[el.dataset.act]) actions[el.dataset.act](el);
});
document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.id === 'photo-file') {
    const files = [...el.files];
    const goalId = photoGoal;
    el.value = '';
    if (!files.length || !get(goalId)) return;
    toast('Добавляю…');
    const r = await addPhotos(goalId, files);
    refreshPhotos();
    toast(r.bad ? `Не удалось открыть: ${r.bad}. Попробуй другой файл, лучше JPG или PNG` : r.over ? `У цели может быть до ${MAX_PHOTOS} картинок, лишние не добавил` : `Добавлено: ${r.added}`);
    return;
  }
  if (el.id === 'file') { await importFile(el.files[0]); el.value = ''; return; }
  if (el.dataset.q !== undefined && el.dataset.k === 'kind') {
    const x = ui.quick[Number(el.dataset.q)];
    // «Каждый день» остаётся, если привычку превратили в дело.
    if (x.kind === 'habit' && el.value === 'task' && !Number(x.perWeek)) x.repeat = 'day';
    if (el.value === 'event') x.due = x.due || today;
    if (el.value === 'expense' || el.value === 'income') x.due = x.due || today;
    x.kind = el.value;
    render();
    return;
  }
  changes[el.dataset.act]?.(el);
});
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.id === 'quick') quickText = el.value;
  if (el.dataset.q !== undefined && el.dataset.k !== 'kind') ui.quick[Number(el.dataset.q)][el.dataset.k] = el.value;
});
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  if (f.id === 'dlg-form') {
    if (f.dataset.busy) return;
    f.dataset.busy = '1';
    const ok = await onSubmit(new FormData(f));
    delete f.dataset.busy;
    if (ok && dlg.contains(f)) dlg.close();
    return;
  }
  forms[f.dataset.form]?.(f);
});

/* ---------- перетаскивание мышью ---------- */
document.addEventListener('dragstart', (e) => {
  const c = e.target.closest?.('[data-task], [data-event]');
  if (!c) return;
  dragId = c.dataset.task || c.dataset.event;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', dragId);
  setTimeout(() => c.classList.add('drag'));
});
const clearDrag = () => document.querySelectorAll('.over, .before, .drag').forEach((x) => x.classList.remove('over', 'before', 'drag'));
const cardBelow = (lane, y) => [...lane.querySelectorAll('[data-task]')]
  .find((c) => c.dataset.task !== dragId && y < c.getBoundingClientRect().top + c.offsetHeight / 2);
document.addEventListener('dragover', (e) => {
  const cell = dragId && e.target.closest?.('[data-day]:not(input):not(button)');
  if (cell) {
    e.preventDefault();
    document.querySelectorAll('.over').forEach((x) => x.classList.remove('over'));
    cell.classList.add('over');
    return;
  }
  const lane = dragId && e.target.closest?.('[data-lane]');
  if (!lane) return;
  e.preventDefault();
  document.querySelectorAll('.over, .before').forEach((x) => x.classList.remove('over', 'before'));
  lane.classList.add('over');
  cardBelow(lane, e.clientY)?.classList.add('before');
});
document.addEventListener('drop', async (e) => {
  const cell = dragId && e.target.closest?.('[data-day]:not(input):not(button)');
  if (cell) {
    e.preventDefault();
    const x = get(dragId);
    clearDrag();
    dragId = null;
    if (renderLater) render();
    if (x && ('grid' in cell.dataset || (x.date || x.due) !== cell.dataset.day)) await calendar.drop(x, cell, e.clientY);
    return;
  }
  const lane = dragId && e.target.closest?.('[data-lane]');
  if (!lane) return;
  e.preventDefault();
  const id = dragId;
  const cards = [...lane.querySelectorAll('[data-task]')].filter((c) => c.dataset.task !== id);
  const below = cardBelow(lane, e.clientY);
  const i = below ? cards.indexOf(below) : cards.length;
  const ord = (c) => (c ? get(c.dataset.task).order ?? 0 : null);
  const a = ord(cards[i - 1]);
  const b = ord(cards[i]);
  const order = a === null && b === null ? undefined : a === null ? b - 1 : b === null ? a + 1 : (a + b) / 2;
  clearDrag();
  dragId = null;
  await moveTask(id, lane.dataset.lane, order);
});
document.addEventListener('dragend', () => { dragId = null; clearDrag(); if (renderLater) render(); });

/* ---------- копия данных ---------- */
async function importFile(file) {
  if (!file) return;
  try {
    const text = await file.text();
    const records = M.readBackup(text);
    const gone = records.filter((r) => r.deleted && get(r.id)).length;
    const c = (type) => records.filter((r) => r.type === type && !r.deleted).length;
    if (!(await sure('Загрузить данные?', `В файле целей: ${c('goal')}, задач: ${c('task')}, привычек: ${c('habit')}.${gone ? ` Удалит записей: ${gone}.` : ''} Более новые записи на этом устройстве останутся.`, 'Загрузить'))) return;
    const n = await merge(records);
    await importPhotos(JSON.parse(text).photos);
    refreshPhotos();
    if (saveState.status !== 'error') toast(n ? `Загружено записей: ${n}` : 'Всё из этого файла уже есть');
  } catch (e) {
    await choose('Не получилось загрузить', e.message, [['ok', 'Понятно', 'main']]);
  }
}

/* ---------- работа без сети и обновления ---------- */
let swReg = null;
async function startOffline() {
  if (!('serviceWorker' in navigator)) return;
  const had = !!navigator.serviceWorker.controller;
  const version = async () => (await caches.keys()).find((k) => k.startsWith('my2027-'))?.slice(7);
  try {
    if (had) ui.version = await version() || ui.version;
    // Новая версия скачалась сама. Перезагружаем только по кнопке, чтобы не потерять недописанное.
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) $('#update').hidden = false; });
    swReg = await navigator.serviceWorker.register('sw.js');
    document.addEventListener('visibilitychange', () => { if (!document.hidden) swReg.update().catch(() => {}); });
    setInterval(() => swReg.update().catch(() => {}), 1800000);
    await navigator.serviceWorker.ready;
    if (!had) ui.version = await version() || ui.version;
  } catch { /* браузер не разрешил офлайн-режим, планер работает и без него */ }
  if (route() === 'settings') render();
}

/* ---------- запуск ---------- */
const checkDay = () => { const d = M.dayKey(); if (d !== today) { today = d; render(); } };
window.addEventListener('hashchange', () => { render(); scrollTo(0, 0); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); });
setInterval(checkDay, 30000);
// Подложка под закреплённой шапкой нужна, только когда под неё что-то заезжает.
const onScroll = () => document.documentElement.classList.toggle('scrolled', scrollY > 6);
addEventListener('scroll', onScroll, { passive: true });
onScroll();

try {
  await init();
  onChange(render);
  onGone(() => toast('Эту запись уже удалили на другом устройстве'));
  await ramazan.load();
  await startSync(render);
  startPhotos(render);
  render();
  let wide = innerWidth;
  addEventListener('resize', () => { if (innerWidth !== wide) { wide = innerWidth; placeCards($('#deck')); } });
  document.fonts?.ready.then(() => placeCards($('#deck')));
  setInterval(renderStatus, 5000);
  startOffline();
} catch (e) {
  main.innerHTML = `<section class="card"><h2>Не удалось открыть хранилище</h2><p>${esc(e?.message)}</p><p>Проверь, что браузер не в режиме инкогнито, и обнови страницу.</p></section>`;
}
