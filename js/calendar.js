// Разделы «Календарь» и «Обзор». Общие помощники экрана приходят из app.js.
import * as M from './model.js';
import { byId, save, remove, newId } from './db.js';

export function makeCalendar(h) {
  const { esc, ring, fmtDate, get, options, goalOptions, openDialog, foot, choose, sure, toast, days } = h;
  const cal = { mode: 'week', day: null };
  const now = () => h.today();
  const at = () => cal.day || now();
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const long = (d) => cap(fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' }));

  /* ---------- события ---------- */
  const freshEvent = (date) => ({ id: newId(), type: 'event', title: '', date, time: null, end: null, repeat: null, until: null, skips: [], note: '', goalId: null });
  function eventDialog(e, isNew, day) {
    openDialog(`<h2 id="dlg-title">${isNew ? 'Новое событие' : 'Событие'}</h2><div class="form">
      <label class="f">Что будет<input name="title" required maxlength="300" value="${esc(e.title)}"></label>
      <div class="two"><label class="f">Дата<input type="date" name="date" required value="${esc(e.date)}"></label>
      <label class="f">Повтор<select name="repeat">${options([['', 'Один раз'], ...Object.entries(M.REPEATS).map(([k, v]) => [k, cap(v)])], e.repeat || '')}</select></label>
      <label class="f">Начало<input type="time" name="time" value="${esc(e.time)}"></label>
      <label class="f">Конец<input type="time" name="end" value="${esc(e.end)}"></label></div>
      <label class="f">Повторять до, если нужно<input type="date" name="until" value="${esc(e.until)}"></label>
      <label class="f">Цель<select name="goalId">${goalOptions(e.goalId)}</select></label>
      <label class="f">Заметка<textarea name="note" rows="2">${esc(e.note)}</textarea></label>
      ${foot('Сохранить', isNew ? '' : `<button type="button" class="btn plain left" data-act="delEvent" data-id="${esc(e.id)}" data-day="${esc(day || '')}">Удалить</button>`)}</div>`,
    async (f) => {
      const title = f.get('title').trim();
      const date = f.get('date');
      if (!title || !date) return false;
      const time = f.get('time') || null;
      const end = f.get('end') || null;
      if (end && (!time || end <= time)) { toast('Конец должен быть позже начала'); return false; }
      const repeat = f.get('repeat') || null;
      const until = repeat ? f.get('until') || null : null;
      if (until && until < date) { toast('Повтор не может закончиться раньше начала'); return false; }
      await save({ ...(isNew ? e : {}), id: e.id, title, date, time, end, repeat, until, goalId: f.get('goalId') || null, note: f.get('note').trim() });
      return true;
    });
  }
  const eventItem = (e, day) => `<li class="item event" ${e.repeat ? '' : `draggable="true" data-event="${esc(e.id)}"`}><i class="pin" aria-hidden="true"></i><div class="body">
    <button class="link" data-act="openEvent" data-id="${esc(e.id)}" data-day="${day}">${esc(e.title)}</button>
    <div class="meta">${e.time ? `<span class="num">${esc(e.time)}${e.end ? `–${esc(e.end)}` : ''}</span>` : '<span>весь день</span>'}${e.repeat ? `<span>${M.REPEATS[e.repeat]}</span>` : ''}</div></div></li>`;

  /* ---------- главное недели и месяца ---------- */
  function focusCard(kind, day, title) {
    const period = M.periodKey(kind, day);
    const list = M.focusOf(byId, period);
    return `<section class="card"><div class="head"><h2>${title}</h2><span class="muted small">до трёх</span></div>
      ${list.length ? `<ul>${list.map((f) => `<li class="item ${f.done ? 'done' : ''}"><input type="checkbox" data-act="focusDone" data-id="${esc(f.id)}" aria-label="Готово: ${esc(f.title)}"${f.done ? ' checked' : ''}>
        <div class="body"><button class="link" data-act="focusEdit" data-id="${esc(f.id)}">${esc(f.title)}</button></div></li>`).join('')}</ul>` : ''}
      ${list.length < 3 ? `<form class="add" data-form="focusAdd" data-period="${period}"><input id="focus-${kind}" data-keep name="title" maxlength="200" autocomplete="off" aria-label="${title}" placeholder="${kind === 'w' ? 'Что важнее всего на этой неделе?' : 'Что важнее всего в этом месяце?'}"><button class="btn main" aria-label="Добавить">+</button></form>` : ''}</section>`;
  }
  const progressCard = (p, word) => `<section class="card"><div class="head"><h2>Как идёт</h2><span class="muted small">прошло ${p.passed}% ${word}</span></div>
    <div class="row" style="flex-wrap:nowrap;gap:16px"><span class="big">${ring(p.percent)}</span><p>${p.total ? `Сделано ${p.done} из ${p.total}` : 'Здесь пока нет дел'}<br><span class="small muted">Разовые дела за весь период, повторы и привычки за прошедшие дни.</span></p></div></section>`;

  /* ---------- неделя и месяц ---------- */
  function dayItems(day) {
    const items = [
      ...M.goalsDue(byId, day).map((g) => ({ t: '', html: `<li class="item"><i class="pin goalpin" aria-hidden="true"></i><div class="body"><button class="link" data-act="showGoal" data-id="${esc(g.id)}">${esc(g.title)}</button><div class="meta"><span>срок цели</span></div></div></li>` })),
      ...M.eventsOn(byId, day).map((e) => ({ t: e.time || '', html: eventItem(e, day) })),
      ...M.tasksOn(byId, day).map((t) => ({ t: t.time || '99', html: h.taskItem(t, !t.repeat && t.status !== 'done' ? `<div class="tools mob"><button class="btn slim" data-act="reschedule" data-id="${esc(t.id)}">Перенести</button></div>` : '', false, day) })),
    ];
    return items.sort((a, b) => a.t.localeCompare(b.t)).map((x) => x.html).join('');
  }
  const addButtons = (day) => `<div class="row" style="margin-top:8px"><button class="btn slim" data-act="dayTask" data-day="${day}">+ Дело</button><button class="btn slim" data-act="dayEvent" data-day="${day}">+ Событие</button></div>`;

  function viewWeek() {
    const start = M.weekStart(at());
    const list = [0, 1, 2, 3, 4, 5, 6].map((i) => M.addDays(start, i));
    return `<div class="pair">${focusCard('w', start, 'Главное недели')}${progressCard(M.weekProgress(byId, start, now()), 'недели')}</div>
      <div class="week">${list.map((d) => `<section class="card day ${d === now() ? 'today' : ''}" data-day="${d}"><div class="head"><h2>${cap(fmtDate(d, { weekday: 'long' }))}</h2><span class="${d === now() ? 'warn' : 'muted'}">${d === now() ? 'сегодня' : fmtDate(d, { day: 'numeric', month: 'short' })}</span></div>
        <ul>${dayItems(d)}</ul>${addButtons(d)}</section>`).join('')}</div>`;
  }
  function viewMonth() {
    const first = M.monthStart(at());
    const last = M.monthEnd(at());
    const from = M.weekStart(first);
    const n = Math.ceil((M.daysBetween(from, last) + 1) / 7) * 7;
    const cell = (d) => {
      const tasks = M.tasksOn(byId, d);
      const all = [...M.goalsDue(byId, d).map((x) => ['g', x.title]), ...M.eventsOn(byId, d).map((x) => ['e', `${x.time ? `${x.time} ` : ''}${x.title}`]),
        ...tasks.map((t) => [M.isDoneOn(byId, t, d) ? 'x' : 't', t.title, t])];
      return `<div class="cell ${d < first || d > last ? 'out' : ''} ${d === now() ? 'today' : ''} ${d === at() ? 'sel' : ''}" data-day="${d}">
        <button data-act="pickDay" data-day="${d}" aria-label="${long(d)}, записей: ${all.length}" aria-pressed="${d === at()}"><b class="num">${Number(d.slice(8))}</b></button>
        ${all.slice(0, 3).map(([k, t, task]) => `<span class="chip ${k}"${task && !task.repeat ? ` draggable="true" data-task="${esc(task.id)}"` : ''}>${esc(t)}</span>`).join('')}${all.length > 3 ? `<span class="chip more">ещё ${all.length - 3}</span>` : ''}
        ${all.length ? `<span class="dotline" aria-hidden="true">${all.slice(0, 4).map(([k]) => `<i class="${k}"></i>`).join('')}</span>` : ''}</div>`;
    };
    const items = dayItems(at());
    return `<section class="card month"><div class="names">${['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].map((x) => `<span>${x}</span>`).join('')}</div>
      <div class="cells">${Array.from({ length: n }, (_, i) => cell(M.addDays(from, i))).join('')}</div></section>
      <div class="pair" style="margin-top:16px"><section class="card day" data-day="${at()}"><div class="head"><h2>${long(at())}</h2></div>${items ? `<ul>${items}</ul>` : '<p class="empty">На этот день ничего нет.</p>'}${addButtons(at())}</section>
      <div class="col">${focusCard('m', first, 'Главное месяца')}${progressCard(M.monthProgress(byId, first, now()), 'месяца')}</div></div>`;
  }
  function viewCalendar() {
    const start = M.weekStart(at());
    const end = M.addDays(start, 6);
    const title = cal.mode === 'week'
      ? `${fmtDate(start, start.slice(5, 7) === end.slice(5, 7) ? { day: 'numeric' } : { day: 'numeric', month: 'long' })} – ${fmtDate(end, { day: 'numeric', month: 'long' })}`
      : cap(fmtDate(at(), { month: 'long', year: 'numeric' }));
    return `<div class="page-head"><h1>${title}</h1><div class="row">
        <button class="btn slim" data-act="calMode" data-id="week" aria-pressed="${cal.mode === 'week'}">Неделя</button><button class="btn slim" data-act="calMode" data-id="month" aria-pressed="${cal.mode === 'month'}">Месяц</button>
        <button class="btn slim" data-act="calMove" data-n="-1" aria-label="Назад">←</button><button class="btn slim" data-act="calNow">Сейчас</button><button class="btn slim" data-act="calMove" data-n="1" aria-label="Вперёд">→</button></div></div>
      ${cal.mode === 'week' ? viewWeek() : viewMonth()}`;
  }

  /* ---------- Обзор ---------- */
  function summaryCard() {
    if (M.toDate(now()).getDay() !== 0) return '';
    const s = M.weekSummary(byId, now());
    const diff = s.now.percent - s.prev.percent;
    const habits = s.now.habits.filter((x) => x.need);
    return `<section class="card summary"><div class="head"><h2>Итог недели</h2><span class="muted small">по воскресеньям</span></div>
      <div class="row" style="flex-wrap:nowrap;gap:16px"><span class="big">${ring(s.now.percent)}</span><p><b>Сделано ${s.now.done} из ${s.now.total}.</b> ${s.prev.total ? (diff === 0 ? 'Столько же, сколько на прошлой неделе.' : `Это на ${Math.abs(diff)} п. п. ${diff > 0 ? 'больше' : 'меньше'}, чем на прошлой.`) : ''}</p></div>
      <div class="facts">${s.goals.length ? `<p><b>Сдвинулись цели:</b> ${s.goals.map((x) => `${esc(x.goal.title)} (${x.n} ${M.plural(x.n, 'шаг', 'шага', 'шагов')})`).join(', ')}.</p>` : ''}
        ${s.quiet.length ? `<p><b>Без движения главные:</b> ${s.quiet.map((g) => esc(g.title)).join(', ')}.</p>` : ''}
        ${habits.length ? `<p><b>Привычки:</b> ${habits.map((x) => `${esc(x.habit.title)} ${x.done} из ${x.need}`).join(', ')}.</p>` : ''}
        <p>${s.left.length ? `<b>Осталось незакрытым:</b> ${s.left.slice(0, 5).map((t) => esc(t.title)).join(', ')}${s.left.length > 5 ? ` и ещё ${s.left.length - 5}` : ''}.` : 'Незакрытых дел не осталось.'}</p></div>
      <button class="btn slim" data-act="nextWeek">Выбрать главное следующей недели</button></section>`;
  }
  function viewOverview() {
    const t = now();
    const day = M.dayProgress(byId, t);
    const w = M.weekProgress(byId, t, t);
    const m = M.monthProgress(byId, t, t);
    const y = M.yearProgress(byId, t);
    const top = M.topThree(byId, t)[0]?.task;
    const focus = (kind) => M.focusOf(byId, M.periodKey(kind, t)).map((f) => (f.done ? `<s>${esc(f.title)}</s>` : esc(f.title))).join(', ') || 'Не выбрано';
    const card = (title, side, p, text, main, act) => `<section class="card"><div class="head"><h2>${title}</h2><span class="muted small">${side}</span></div>
      <div class="row" style="flex-wrap:nowrap;gap:14px"><span class="big">${ring(p)}</span><p><b>${text}</b><br><span class="small muted">Главное: ${main}</span></p></div>
      <button class="btn slim" style="margin-top:12px" ${act}>Открыть</button></section>`;
    const first = M.rankTasks(byId, t).slice(0, 5);
    const late = M.lateGoals(byId, t);
    const soon = M.deadlines(byId, t, 14);
    const row = { goal: ['showGoal', 'срок цели'], event: ['openEvent', 'событие'], task: ['openTask', ''] };
    return `<div class="page-head"><h1>Обзор</h1></div>${summaryCard()}
      <div class="quad">${card('Сегодня', fmtDate(t), day.percent, day.total ? `${day.done} из ${day.total}` : 'Дел нет', top ? esc(top.title) : 'Не выбрано', 'data-act="go" data-id="today"')}
        ${card('Неделя', `прошло ${w.passed}%`, w.percent, w.total ? `${w.done} из ${w.total}` : 'Дел нет', focus('w'), 'data-act="goCal" data-id="week"')}
        ${card(cap(fmtDate(t, { month: 'long' })), `прошло ${m.passed}%`, m.percent, m.total ? `${m.done} из ${m.total}` : 'Дел нет', focus('m'), 'data-act="goCal" data-id="month"')}
        ${card('2027', t < '2027-01-01' ? `через ${days(M.daysBetween(t, '2027-01-01'))}` : `прошло ${y.passed}%`, y.percent, y.goals ? `Целей ${y.goals}, завершено ${y.done}` : 'Целей нет', M.sortGoals(M.ofType(byId, 'goal').filter((g) => g.main && g.status === 'active')).map((g) => esc(g.title)).join(', ') || 'Не выбрано', 'data-act="go" data-id="goals"')}</div>
      <div class="grid" style="margin-top:16px"><div class="col"><section class="card"><div class="head"><h2>Сделай сначала</h2><span class="muted small">по порядку</span></div>
        ${first.length ? `<ul>${first.map((x) => h.taskItem(x, `<p class="small muted">${esc(M.whyTop(byId, x, t))}</p>`, true)).join('')}</ul>` : '<p class="empty">Срочного нет. Возьми задачу из «Идей» на доске.</p>'}</section>
        ${late.length ? `<section class="card"><div class="head"><h2 class="warn">Цели отстают</h2></div>${late.map(({ goal, q }) => { const next = q.steps.find((s) => s.status !== 'done'); return `<button class="goal-line" data-act="showGoal" data-id="${esc(goal.id)}">${ring(q.percent)}<span><b>${esc(goal.title)}</b><br><span class="small muted">${next ? `дальше: ${esc(next.title)}` : 'обнови показатель'}</span></span></button>`; }).join('')}</section>` : ''}</div>
      <section class="card"><div class="head"><h2>Ближайшие 14 дней</h2></div>${soon.length ? soon.map(({ day: d, items }) => `<div class="soon"><b class="${d === t ? 'warn' : ''}">${d === t ? 'Сегодня' : cap(fmtDate(d, { weekday: 'short', day: 'numeric', month: 'long' }))}</b><ul>${items.map(({ kind, x }) => `<li><button class="link" data-act="${row[kind][0]}" data-id="${esc(x.id)}" data-day="${d}">${x.time ? `<span class="num">${esc(x.time)}</span> ` : ''}${esc(x.title)}${row[kind][1] ? ` <span class="muted small">${row[kind][1]}</span>` : ''}</button></li>`).join('')}</ul></div>`).join('') : '<p class="empty">Дедлайнов нет.</p>'}</section></div>`;
  }

  const open = (mode, day) => { cal.mode = mode; cal.day = day; location.hash = 'calendar'; h.render(); };
  return {
    viewCalendar, viewOverview, eventItem, freshEvent,
    forms: {
      focusAdd: async (f) => {
        const title = f.title.value.trim();
        if (!title) return;
        f.title.value = '';
        await save({ id: newId(), type: 'focus', period: f.dataset.period, title, done: false, order: Date.now() });
      },
    },
    changes: { focusDone: (el) => save({ id: el.dataset.id, done: el.checked }) },
    actions: {
      calMode: (el) => { cal.mode = el.dataset.id; h.render(); },
      calNow: () => { cal.day = null; h.render(); },
      calMove: (el) => { const n = Number(el.dataset.n); cal.day = cal.mode === 'week' ? M.addDays(at(), n * 7) : M.addMonths(at(), n); h.render(); },
      pickDay: (el) => { cal.day = el.dataset.day; h.render(); document.querySelector(`.cell[data-day="${cal.day}"] button`)?.focus({ preventScroll: true }); },
      dayTask: (el) => h.taskDialog(h.freshTask({ due: el.dataset.day }), true),
      dayEvent: (el) => eventDialog(freshEvent(el.dataset.day), true),
      openEvent: (el) => { const e = get(el.dataset.id); if (e) eventDialog(e, false, el.dataset.day); },
      delEvent: async (el) => {
        const e = get(el.dataset.id);
        const { day } = el.dataset;
        if (e?.repeat && day) {
          const v = await choose('Удалить повторяющееся событие?', e.title, [['one', `Только ${fmtDate(day)}`], ['all', 'Все повторы'], ['no', 'Отмена']]);
          if (v === 'one') { h.closeDialog(); await save({ id: e.id, skips: [...(e.skips || []), day] }); }
          if (v === 'all') { h.closeDialog(); await remove(e.id); }
        } else if (await sure('Удалить событие?', 'Вернуть его будет нельзя.', 'Удалить')) { h.closeDialog(); await remove(el.dataset.id); }
      },
      reschedule: async (el) => {
        const t = get(el.dataset.id);
        const base = now();
        const monday = M.addDays(M.weekStart(base), 7);
        const list = [[base, 'Сегодня'], [M.addDays(base, 1), 'Завтра'], [M.addDays(base, 2), 'Послезавтра'], [monday, 'В следующий понедельник']]
          .filter(([d], i, a) => d !== t.due && a.findIndex((x) => x[0] === d) === i);
        const v = await choose('На какой день перенести?', t.title, [...list.map(([d, n]) => [d, `${n}, ${fmtDate(d)}`]), ['other', 'Другая дата']]);
        if (v === 'other') h.taskDialog(t, false);
        else if (v) await h.postpone(t.id, v);
      },
      focusEdit: (el) => {
        const f = get(el.dataset.id);
        openDialog(`<h2 id="dlg-title">Главное</h2><div class="form"><label class="f">Текст<input name="title" required maxlength="200" value="${esc(f.title)}"></label>${foot('Сохранить', `<button type="button" class="btn plain left" data-act="focusDel" data-id="${esc(f.id)}">Удалить</button>`)}</div>`,
          async (d) => { const title = d.get('title').trim(); if (!title) return false; await save({ id: f.id, title }); return true; });
      },
      focusDel: async (el) => { h.closeDialog(); await remove(el.dataset.id); },
      go: (el) => { location.hash = el.dataset.id; },
      goCal: (el) => open(el.dataset.id, null),
      nextWeek: () => open('week', M.addDays(M.weekStart(now()), 7)),
    },
  };
}
