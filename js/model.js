// Чистые расчёты: даты, проценты, приоритеты, серии. Без экрана и без хранилища.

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

// Ежедневная задача закрывается отдельно на каждый день.
export function isDone(byId, task, today) {
  if (task.repeat) return !!live(byId, markId('occ', task.id, today))?.done;
  return task.status === 'done';
}
export function columnOf(byId, task, today) {
  if (!task.repeat) return task.status;
  return isDone(byId, task, today) ? 'done' : task.status === 'done' ? 'week' : task.status;
}
export function isOverdue(byId, task, today) {
  return !task.repeat && task.status !== 'done' && !!task.due && task.due < today;
}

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
    if (t.repeat) return !t.due || t.due <= today;
    if (t.status === 'done') return t.doneAt === today;
    return t.due === today;
  }));
}
export function overdueTasks(byId, today) {
  return activeTasks(byId).filter((t) => isOverdue(byId, t, today))
    .sort((a, b) => a.due.localeCompare(b.due) || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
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
export function metricValue(byId, m) {
  if (!m.habitId) return m.current;
  // Счётчик растёт сам от отметок привычки.
  return m.start + ofType(byId, 'mark').filter((r) => r.habitId === m.habitId && r.done).length;
}
const hasTarget = (m) => m.target !== null && m.target !== undefined && m.target !== m.start;

export function metricProgress(byId, m, goal, today) {
  const value = metricValue(byId, m);
  if (!hasTarget(m)) return { value, counted: false };
  const span = m.target - m.start;
  const share = clamp01((value - m.start) / span);
  const left = share >= 1 ? 0 : Math.abs(m.target - value);
  let expected = null;
  let perMonth = null;
  if (goal.due) {
    const from = goal.startDate && goal.startDate < goal.due ? goal.startDate : addDays(goal.due, -1);
    expected = clamp01(daysBetween(from, today) / Math.max(1, daysBetween(from, goal.due)));
    const daysLeft = daysBetween(today > from ? today : from, goal.due);
    if (left && daysLeft >= MONTH_DAYS) perMonth = left / (daysLeft / MONTH_DAYS);
  }
  return { value, counted: true, share, left, expected, perMonth };
}

export function goalProgress(byId, goal, today) {
  // Ежедневные задачи не заканчиваются, поэтому в процент цели не входят.
  const steps = goalTasks(byId, goal.id).filter((t) => !t.repeat);
  const doneSteps = steps.filter((t) => t.status === 'done').length;
  const metrics = goalMetrics(byId, goal.id).map((m) => ({ metric: m, ...metricProgress(byId, m, goal, today) }));
  const counted = metrics.filter((m) => m.counted);

  const parts = [];
  const plan = [];
  if (steps.length) {
    parts.push(doneSteps / steps.length);
    plan.push(steps.filter((t) => t.due && t.due < today).length / steps.length);
  }
  if (counted.length) {
    const avg = (f) => counted.reduce((s, m) => s + f(m), 0) / counted.length;
    parts.push(avg((m) => m.share));
    plan.push(avg((m) => m.expected ?? 0));
  }
  const mean = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0);
  const share = mean(parts);
  const expected = mean(plan);
  const overdueSteps = steps.filter((t) => t.status !== 'done' && t.due && t.due < today).length;
  const dated = !!goal.due || steps.some((t) => t.due);

  let pace = null;
  if (goal.status === 'done') pace = 'done';
  else if (parts.length && dated) {
    if (goal.due && goal.due < today && share < 1) pace = 'late';
    else pace = share + 0.02 >= expected ? 'ok' : 'late';
  }
  return {
    percent: pct(share), share, expected, behind: Math.max(0, Math.round((expected - share) * 100)),
    pace, steps, doneSteps, stepsLeft: steps.length - doneSteps, overdueSteps, metrics,
    empty: !parts.length,
    daysLeft: goal.due ? daysBetween(today, goal.due) : null,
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
    const n = daysBetween(t.due, today);
    why.push(`просрочено на ${n} ${plural(n, 'день', 'дня', 'дней')}`);
  } else if (t.due === today || t.repeat) why.push(t.repeat ? 'повторяется каждый день' : 'срок сегодня');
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
    .filter((t) => !t.repeat || !t.due || t.due <= today)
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

/* ---------- копия данных и объединение ---------- */
export const TYPES = ['task', 'goal', 'metric', 'habit', 'mark', 'occ', 'day', 'tx', 'setting'];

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
    const ok = r && typeof r.id === 'string' && /^[\w:.-]{1,120}$/.test(r.id) && TYPES.includes(r.type)
      && Number.isFinite(r.updatedAt) && isDay(r.due) && isDay(r.doneAt) && isDay(r.startDate)
      && (r.type !== 'task' || r.deleted || (typeof r.title === 'string' && COLUMNS.some((c) => c.id === r.status) && PRIORITIES[r.priority]))
      && (!['goal', 'habit', 'metric'].includes(r.type) || r.deleted || typeof r.title === 'string');
    if (!ok) throw new Error(`Запись № ${i + 1} в файле повреждена. Ничего не загружено.`);
  });
  return data.records;
}
