// Чистые расчёты: даты, проценты, приоритеты, серии. Без экрана и без хранилища.
import { fromMoney } from './finance.js';

export const COLUMNS = [
  { id: 'idea', title: 'Идеи' },
  { id: 'week', title: 'На неделе' },
  { id: 'doing', title: 'В работе' },
  { id: 'done', title: 'Готово' },
];
export const PRIORITIES = { high: 'Высокая', mid: 'Средняя', low: 'Низкая' };
export const WIP_LIMIT = 3;
export const MAX_MAIN_GOALS = 3;
export const MOVES_LIMIT = 3;

const PRIORITY_RANK = { high: 0, mid: 1, low: 2 };
const DAY = 86400000;
const MONTH_DAYS = 30.44;

/* ---------- даты: строки ГГГГ-ММ-ДД в местном времени ---------- */
export function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function toDate(key) {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d, 12);
}
export function addDays(key, n) {
  const d = toDate(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
}
export function daysBetween(a, b) {
  return Math.round((toDate(b) - toDate(a)) / DAY);
}
export function weekStart(key) {
  return addDays(key, -((toDate(key).getDay() + 6) % 7));
}

const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const pct = (x) => {
  const p = Math.round(clamp01(x) * 100);
  // 100% только когда сделано действительно всё
  return p === 100 && x < 1 ? 99 : p;
};

/* ---------- доступ к данным ---------- */
// byId: Map id -> запись. Удалённые записи остаются с пометкой deleted.
export const ofType = (byId, type) => [...byId.values()].filter((r) => r.type === type && !r.deleted);
export function live(byId, id) {
  const r = id && byId.get(id);
  return r && !r.deleted ? r : null;
}

export const markId = (kind, id, day) => `${kind}:${id}:${day}`;

/* ---------- повторы: у дел (от срока) и событий (от даты) ---------- */
export const REPEATS = { day: 'каждый день', work: 'по будням', week: 'каждую неделю', month: 'каждый месяц', year: 'каждый год' };
const REPEAT_SPAN = { day: 1, work: 4, week: 7, month: 32, year: 367 };
const firstDay = (x) => x.due || x.date || (x.createdAt ? dayKey(new Date(x.createdAt)) : '2026-01-01');

export function occursOn(x, day) {
  const from = firstDay(x);
  if (!x.repeat) return (x.due || x.date) === day;
  if (day < from || (x.until && day > x.until) || x.skips?.includes(day)) return false;
  const d = toDate(day);
  const a = toDate(from);
  const lastOfMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  const sameDate = d.getDate() === Math.min(a.getDate(), lastOfMonth); // 31-е в коротком месяце это последний день
  switch (x.repeat) {
    case 'work': return d.getDay() > 0 && d.getDay() < 6;
    case 'week': return d.getDay() === a.getDay();
    case 'month': return sameDate;
    case 'year': return d.getMonth() === a.getMonth() && sameDate;
    default: return true;
  }
}
// Какой повтор сейчас «на руках»: сегодняшний или последний прошедший.
export function currentOcc(x, today) {
  for (let i = 0; i < REPEAT_SPAN[x.repeat] || 0; i++) {
    const d = addDays(today, -i);
    if (occursOn(x, d)) return d;
  }
  return null;
}
export const occOf = (byId, t, day) => (day ? live(byId, markId('occ', t.id, day)) : null);
export const isDoneOn = (byId, t, day) => (t.repeat ? !!occOf(byId, t, day)?.done : t.status === 'done');

// Повторяющаяся задача закрывается отдельно на каждый раз.
export function isDone(byId, task, today) {
  if (task.repeat) return isDoneOn(byId, task, currentOcc(task, today));
  return task.status === 'done';
}
export function columnOf(byId, task, today) {
  if (!task.repeat) return task.status;
  return isDone(byId, task, today) ? 'done' : task.status === 'done' ? 'week' : task.status;
}
export function isOverdue(byId, task, today) {
  if (task.repeat) {
    // Пропущенный ежедневный повтор не копится: завтра будет новый.
    if (task.repeat === 'day' || task.repeat === 'work') return false;
    const day = currentOcc(task, today);
    const occ = occOf(byId, task, day);
    return !!day && day < today && !occ?.done && !occ?.skip;
  }
  return task.status !== 'done' && !!task.due && task.due < today;
}

export const lateSince = (t, today) => (t.repeat ? currentOcc(t, today) : t.due);

// Задачи целей из архива нигде не мешаются.
export function activeTasks(byId) {
  return ofType(byId, 'task').filter((t) => live(byId, t.goalId)?.status !== 'archived');
}

export function sortTasks(list) {
  return [...list].sort((a, b) =>
    (a.time || '99').localeCompare(b.time || '99')
    || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
    || (a.order ?? 0) - (b.order ?? 0));
}

export function todayTasks(byId, today) {
  return sortTasks(activeTasks(byId).filter((t) => {
    if (t.repeat) return occursOn(t, today) || occOf(byId, t, currentOcc(t, today))?.doneAt === today;
    if (t.status === 'done') return t.doneAt === today;
    return t.due === today;
  }));
}
export function overdueTasks(byId, today) {
  return activeTasks(byId).filter((t) => isOverdue(byId, t, today))
    .sort((a, b) => lateSince(a, today).localeCompare(lateSince(b, today)) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
}

/* ---------- привычки ---------- */
export const habitDone = (byId, habit, day) => !!live(byId, markId('mark', habit.id, day))?.done;

export function weekCount(byId, habit, day) {
  const start = weekStart(day);
  let n = 0;
  for (let i = 0; i < 7; i++) if (habitDone(byId, habit, addDays(start, i))) n++;
  return n;
}
// Ежедневная: дни подряд. «N раз в неделю»: недели подряд. Незакрытый текущий период серию не рвёт.
export function streak(byId, habit, today) {
  let n = 0;
  if (habit.perWeek) {
    let w = weekStart(today);
    if (weekCount(byId, habit, w) >= habit.perWeek) n++;
    for (w = addDays(w, -7); weekCount(byId, habit, w) >= habit.perWeek; w = addDays(w, -7)) n++;
    return n;
  }
  let d = today;
  if (!habitDone(byId, habit, d)) d = addDays(d, -1);
  for (; habitDone(byId, habit, d); d = addDays(d, -1)) n++;
  return n;
}
// Недельная привычка попадает в процент дня, только если её сделали: в день отдыха она не штрафует.
export function habitsForDay(byId, day) {
  return ofType(byId, 'habit').filter((h) => live(byId, h.goalId)?.status !== 'archived')
    .filter((h) => !h.perWeek || habitDone(byId, h, day));
}

export function dayProgress(byId, today) {
  const tasks = todayTasks(byId, today);
  const habits = habitsForDay(byId, today);
  const total = tasks.length + habits.length;
  const done = tasks.filter((t) => isDone(byId, t, today)).length
    + habits.filter((h) => habitDone(byId, h, today)).length;
  return { total, done, percent: total ? pct(done / total) : 0 };
}

/* ---------- доска ---------- */
export function boardStats(byId, tasks, today) {
  const total = tasks.length;
  const done = tasks.filter((t) => isDone(byId, t, today)).length;
  return {
    total, done, left: total - done,
    overdue: tasks.filter((t) => isOverdue(byId, t, today)).length,
    percent: total ? pct(done / total) : 0,
  };
}
export const doingCount = (byId, today, exceptId) =>
  activeTasks(byId).filter((t) => t.id !== exceptId && columnOf(byId, t, today) === 'doing').length;

/* ---------- цели ---------- */
export function goalTasks(byId, goalId) {
  return ofType(byId, 'task').filter((t) => t.goalId === goalId)
    .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (a.order ?? 0) - (b.order ?? 0));
}
export function goalMetrics(byId, goalId) {
  return ofType(byId, 'metric').filter((m) => m.goalId === goalId).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}
export function metricValue(byId, m, today = dayKey()) {
  // Показатель может сам брать цифру из раздела «Деньги».
  if (m.src) return fromMoney(byId, m.src, today) ?? m.current;
  if (!m.habitId) return m.current;
  // Счётчик растёт сам от отметок привычки.
  return m.start + ofType(byId, 'mark').filter((r) => r.habitId === m.habitId && r.done).length;
}
const hasTarget = (m) => m.target !== null && m.target !== undefined && m.target !== m.start;

export function metricProgress(byId, m, goal, today) {
  const value = metricValue(byId, m, today);
  if (!hasTarget(m)) return { value, counted: false };
  const span = m.target - m.start;
  const share = clamp01((value - m.start) / span);
  const left = share >= 1 ? 0 : Math.abs(m.target - value);
  let expected = null;
  let perMonth = null;
  // У показателя бывает свой срок: рассрочку платят уже после того, как машина куплена.
  const due = m.due || goal.due;
  const begin = m.startDate || goal.startDate;
  if (due) {
    const from = begin && begin < due ? begin : addDays(due, -1);
    expected = clamp01(daysBetween(from, today) / Math.max(1, daysBetween(from, due)));
    const daysLeft = daysBetween(today > from ? today : from, due);
    // Доход за месяц не копится, делить его по месяцам нет смысла.
    if (left && daysLeft >= MONTH_DAYS && m.src !== 'income') perMonth = left / (daysLeft / MONTH_DAYS);
  }
  return { value, counted: true, share, left, expected, perMonth };
}

// Важный шаг весит вдвое. Разбитый на подзадачи шаг растёт с каждой галочкой, последняя доля даётся за сам шаг.
const stepWeight = (t) => (t.priority === 'high' ? 2 : 1);
const stepShare = (t) => {
  const ch = t.checklist || [];
  return t.status === 'done' ? 1 : ch.filter((c) => c.done).length / (ch.length + 1);
};

export function goalProgress(byId, goal, today) {
  // Ежедневные задачи не заканчиваются, поэтому в процент цели не входят.
  const steps = goalTasks(byId, goal.id).filter((t) => !t.repeat);
  const doneSteps = steps.filter((t) => t.status === 'done').length;
  const metrics = goalMetrics(byId, goal.id).map((m) => ({ metric: m, ...metricProgress(byId, m, goal, today) }));
  const counted = metrics.filter((m) => m.counted);

  const parts = [];
  const plan = [];
  if (steps.length) {
    const all = steps.reduce((s, t) => s + stepWeight(t), 0);
    parts.push(steps.reduce((s, t) => s + stepWeight(t) * stepShare(t), 0) / all);
    plan.push(steps.filter((t) => t.due && t.due < today).reduce((s, t) => s + stepWeight(t), 0) / all);
  }
  if (counted.length) {
    const avg = (f) => counted.reduce((s, m) => s + f(m), 0) / counted.length;
    parts.push(avg((m) => m.share));
    plan.push(avg((m) => m.expected ?? 0));
  }
  // Цель с числом (подписчики, книги, вес) измеряется числом: дошёл до него, и цель закрыта полностью.
  // Шаги дают до 10% от остатка пути. Когда показатель из «Денег», шаги и деньги весят поровну: важна и сама сделка.
  const byNumber = parts.length === 2 && !counted.some((m) => m.metric.src);
  const mean = (a) => (byNumber ? a[1] + (1 - a[1]) * 0.1 * a[0] : a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const share = mean(parts);
  const expected = mean(plan);
  // Сделка закрыта, остались платежи: цель не просрочена, пока не вышел их срок.
  const end = steps.length && doneSteps === steps.length ? metrics.reduce((d, x) => (d && x.metric.due > d ? x.metric.due : d), goal.due) : goal.due;
  const overdueSteps = steps.filter((t) => t.status !== 'done' && t.due && t.due < today).length;
  const dated = !!goal.due || steps.some((t) => t.due);

  let pace = null;
  if (goal.status === 'done') pace = 'done';
  else if (parts.length && dated) {
    if (end && end < today && share < 1) pace = 'late';
    else pace = share + 0.02 >= expected ? 'ok' : 'late';
  }
  return {
    percent: pct(share), share, expected, behind: Math.max(0, Math.round((expected - share) * 100)),
    pace, steps, doneSteps, stepsLeft: steps.length - doneSteps, overdueSteps, metrics,
    empty: !parts.length,
    daysLeft: end ? daysBetween(today, end) : null,
  };
}

export function sortGoals(list) {
  return [...list].sort((a, b) => (b.main ? 1 : 0) - (a.main ? 1 : 0) || (a.order ?? 0) - (b.order ?? 0));
}

/* ---------- топ-3 ---------- */
const plural = (n, a, b, c) => {
  const m = Math.abs(n) % 100; const k = m % 10;
  return m > 10 && m < 20 ? c : k === 1 ? a : k > 1 && k < 5 ? b : c;
};
export { plural };

export function whyTop(byId, t, today) {
  const goal = live(byId, t.goalId);
  const why = [];
  if (isOverdue(byId, t, today)) {
    const n = daysBetween(lateSince(t, today), today);
    why.push(`просрочено на ${n} ${plural(n, 'день', 'дня', 'дней')}`);
  } else if (t.due === today || t.repeat) why.push(t.repeat ? `повторяется ${REPEATS[t.repeat]}` : 'срок сегодня');
  if (t.priority === 'high') why.push('высокая важность');
  if (goal?.main) why.push('двигает главную цель');
  if (!why.length && t.due) {
    const n = daysBetween(today, t.due);
    why.push(`ближайший срок, через ${n} ${plural(n, 'день', 'дня', 'дней')}`);
  } else if (why.length === 1 && goal?.main && t.due > today) {
    const n = daysBetween(today, t.due);
    why.push(`срок через ${n} ${plural(n, 'день', 'дня', 'дней')}`);
  }
  return why.join(', ') || 'следующая по очереди';
}

// Порядок: просроченное, срок сегодня, важность, связь с главной целью, затем ближайший срок.
export function rankTasks(byId, today) {
  const key = (t) => [
    isOverdue(byId, t, today) ? 0 : 1,
    t.due === today || t.repeat ? 0 : 1,
    PRIORITY_RANK[t.priority] ?? 1,
    live(byId, t.goalId)?.main ? 0 : 1,
  ];
  const soon = addDays(today, 7);
  return activeTasks(byId)
    .filter((t) => !isDone(byId, t, today))
    .filter((t) => !t.repeat || occursOn(t, today) || isOverdue(byId, t, today))
    .filter((t) => live(byId, t.goalId)?.status !== 'done')
    // Идея без близкого срока это ещё не обещание.
    .filter((t) => t.status !== 'idea' || t.repeat || (t.due && t.due <= soon))
    .map((t) => ({ t, k: key(t) }))
    .sort((a, b) => {
      for (let i = 0; i < a.k.length; i++) if (a.k[i] !== b.k[i]) return a.k[i] - b.k[i];
      return (a.t.due || '9999').localeCompare(b.t.due || '9999')
        || (a.t.time || '99').localeCompare(b.t.time || '99')
        || (a.t.order ?? 0) - (b.t.order ?? 0);
    })
    .map((x) => x.t);
}

export function topThree(byId, today) {
  const day = live(byId, `day:${today}`) || {};
  // pins: три места, пустое место заполняет планер.
  const pins = [0, 1, 2].map((i) => live(byId, day.pins?.[i]));
  const skip = new Set([...(day.skips || []), ...pins.filter(Boolean).map((t) => t.id)]);
  const auto = rankTasks(byId, today).filter((t) => !skip.has(t.id));
  return pins.map((p, slot) => {
    const task = p || auto.shift();
    if (!task) return null;
    const why = !p ? whyTop(byId, task, today) : isDone(byId, task, today) ? 'сделано' : 'закреплено тобой';
    return { task, slot, pinned: !!p, why };
  }).filter(Boolean);
}

/* ---------- календарь и обзор ---------- */
export function monthStart(key) { return `${key.slice(0, 7)}-01`; }
export function monthEnd(key) {
  const d = toDate(monthStart(key));
  return dayKey(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12));
}
export function addMonths(key, n) {
  const d = toDate(monthStart(key));
  return dayKey(new Date(d.getFullYear(), d.getMonth() + n, 1, 12));
}
export const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
// Полночь в конце дня записываем как 23:59: времени 24:00 в полях не бывает.
export const hhmm = (m) => (m >= 1440 ? '23:59' : `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`);
// Сколько места занимает запись. Без конца: событие час, дело полчаса.
export function slotOf(x) {
  const from = mins(x.time);
  const end = x.end && mins(x.end) > from ? (x.end === '23:59' ? 1440 : mins(x.end)) : from + (x.type === 'task' ? 30 : 60);
  return { from, to: Math.min(1440, end) };
}
// Записи, которые пересекаются по времени, встают рядом.
export function layoutDay(items) {
  const list = items.map((i) => ({ ...i })).sort((a, b) => a.from - b.from || b.to - a.to);
  let group = [];
  let edge = -1;
  const close = () => { const cols = Math.max(0, ...group.map((i) => i.col)) + 1; group.forEach((i) => { i.cols = cols; }); };
  list.forEach((i) => {
    const bottom = Math.max(i.to, i.from + 25); // короткая запись всё равно занимает строку
    if (i.from >= edge) { close(); group = []; }
    const busy = new Set(group.filter((g) => g.bottom > i.from).map((g) => g.col));
    i.col = 0;
    while (busy.has(i.col)) i.col++;
    i.bottom = bottom;
    group.push(i);
    edge = Math.max(group.length > 1 ? edge : -1, bottom);
  });
  close();
  return list;
}
export function eventsOn(byId, day) {
  return ofType(byId, 'event').filter((e) => occursOn(e, day)).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
}
export const tasksOn = (byId, day) => sortTasks(activeTasks(byId).filter((t) => occursOn(t, day) && !occOf(byId, t, day)?.skip));
export const goalsDue = (byId, day) => ofType(byId, 'goal').filter((g) => g.status === 'active' && g.due === day);

export const periodKey = (kind, day) => (kind === 'w' ? `w:${weekStart(day)}` : `m:${day.slice(0, 7)}`);
export const focusOf = (byId, period) => ofType(byId, 'focus').filter((f) => f.period === period).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

// Разовые дела берём за весь период, повторы и привычки только за прошедшие дни: будущее не портит процент.
export function periodProgress(byId, from, to, today) {
  let total = 0;
  let done = 0;
  const inside = (d) => !!d && d >= from && d <= to;
  const end = to < today ? to : today;
  const each = (start, fn) => { for (let d = start > from ? start : from; d <= end; d = addDays(d, 1)) fn(d); };
  const list = [];
  activeTasks(byId).forEach((t) => {
    if (!t.repeat) {
      const ok = t.status === 'done';
      if (!inside(t.due) && !(ok && inside(t.doneAt))) return;
      total++;
      if (ok) { done++; list.push(t); }
      return;
    }
    each(firstDay(t), (d) => {
      const occ = occOf(byId, t, d);
      if (!occursOn(t, d) || occ?.skip) return;
      total++;
      if (occ?.done) done++;
    });
  });
  const habits = ofType(byId, 'habit').filter((h) => live(byId, h.goalId)?.status !== 'archived').map((h) => {
    const start = firstDay(h);
    let n = 0;
    let need = 0;
    if (!h.perWeek) each('0', (d) => { const ok = habitDone(byId, h, d); if (ok) n++; if (ok || d >= start) need++; });
    else {
      // Неделя относится к тому месяцу, где её воскресенье. Текущая неделя ещё не штрафует.
      for (let w = weekStart(from); w <= end; w = addDays(w, 7)) {
        const sunday = addDays(w, 6);
        if (!inside(sunday)) continue;
        const c = Math.min(h.perWeek, weekCount(byId, h, w));
        n += c;
        need += sunday < today && sunday >= start ? h.perWeek : c;
      }
    }
    total += need;
    done += n;
    return { habit: h, done: n, need };
  });
  const len = daysBetween(from, to) + 1;
  const passed = Math.min(len, Math.max(0, daysBetween(from, today) + 1));
  return { total, done, percent: total ? pct(done / total) : 0, passed: Math.round((passed / len) * 100), list, habits };
}
export const weekProgress = (byId, day, today) => periodProgress(byId, weekStart(day), addDays(weekStart(day), 6), today);
export const monthProgress = (byId, day, today) => periodProgress(byId, monthStart(day), monthEnd(day), today);

// Год это среднее по целям. Завершённая тобой цель считается за 100%.
export function yearProgress(byId, today) {
  const goals = ofType(byId, 'goal').filter((g) => g.status !== 'archived');
  const passed = Math.min(365, Math.max(0, daysBetween('2027-01-01', today) + 1));
  return { goals: goals.length, done: goals.filter((g) => g.status === 'done').length, passed: Math.round((passed / 365) * 100) };
}

export function lateGoals(byId, today) {
  return sortGoals(ofType(byId, 'goal').filter((g) => g.status === 'active'))
    .map((goal) => ({ goal, q: goalProgress(byId, goal, today) })).filter((x) => x.q.pace === 'late');
}

export function deadlines(byId, today, n = 14) {
  const out = [];
  const often = (x) => x.repeat === 'day' || x.repeat === 'work';
  for (let i = 0; i < n; i++) {
    const day = addDays(today, i);
    const items = [
      ...goalsDue(byId, day).map((x) => ({ kind: 'goal', x })),
      ...eventsOn(byId, day).filter((x) => !often(x)).map((x) => ({ kind: 'event', x })),
      ...tasksOn(byId, day).filter((x) => !often(x) && !isDoneOn(byId, x, day)).map((x) => ({ kind: 'task', x })),
    ];
    if (items.length) out.push({ day, items });
  }
  return out;
}

export function weekSummary(byId, today) {
  const from = weekStart(today);
  const now = weekProgress(byId, today, today);
  const prev = weekProgress(byId, addDays(from, -7), today);
  const steps = new Map();
  now.list.forEach((t) => { const g = live(byId, t.goalId); if (g) steps.set(g, (steps.get(g) || 0) + 1); });
  return {
    now, prev,
    goals: [...steps].map(([goal, n]) => ({ goal, n })),
    quiet: ofType(byId, 'goal').filter((g) => g.status === 'active' && g.main && !steps.has(g)),
    left: activeTasks(byId).filter((t) => !t.repeat && t.status !== 'done' && t.due && t.due <= today),
  };
}

/* ---------- копия данных и объединение ---------- */

// Побеждает более поздняя правка каждой записи. Удаление тоже правка.
export function newer(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  if (!!a.deleted !== !!b.deleted) return a.deleted ? a : b;
  // Одинаковое время: выбор не должен зависеть от устройства.
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
}

export function readBackup(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('Это не файл JSON или он повреждён.'); }
  if (data?.app !== 'my2027' || !Array.isArray(data.records)) throw new Error('Это не копия планера «Мой 2027».');
  if (data.version > 1) throw new Error('Копия сделана в более новой версии планера. Обнови страницу.');
  const isDay = (v) => v == null || /^\d{4}-\d{2}-\d{2}$/.test(v);
  data.records.forEach((r, i) => {
    const ok = r && typeof r.id === 'string' && /^[\w:.-]{1,120}$/.test(r.id) && typeof r.type === 'string' && /^[a-z]{1,20}$/.test(r.type) // незнакомый тип из новой версии сохраняем как есть
      && Number.isFinite(r.updatedAt) && isDay(r.due) && isDay(r.doneAt) && isDay(r.startDate) && isDay(r.date) && isDay(r.until) && (!r.repeat || !!REPEATS[r.repeat])
      && (r.type !== 'task' || r.deleted || (typeof r.title === 'string' && COLUMNS.some((c) => c.id === r.status) && PRIORITIES[r.priority]))
      && (!['goal', 'habit', 'metric', 'event', 'focus'].includes(r.type) || r.deleted || typeof r.title === 'string');
    if (!ok) throw new Error(`Запись № ${i + 1} в файле повреждена. Ничего не загружено.`);
  });
  return data.records;
}
