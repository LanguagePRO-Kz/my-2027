// Разделы «Календарь» и «Обзор». Общие помощники экрана приходят из app.js.
import { climbYear } from './climb.js';
import * as M from './model.js';
import { byId, save, remove, newId } from './db.js';
import { payments } from './finance.js';

export function makeCalendar(h) {
  const { esc, ring, fmtDate, get, options, goalOptions, openDialog, foot, choose, sure, toast, days } = h;
  const narrow = () => innerWidth <= 800;
  const cal = { mode: null, day: null, scroll: null };
  const mode = () => cal.mode || (narrow() ? 'day' : 'week');
  const now = () => h.today();
  const at = () => cal.day || now();
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const unpaid = (d) => payments(byId, d, d).filter((p) => !p.tx);
  const sum = (n) => `${h.fmt(n)} ₸`;
  const long = (d) => cap(fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long' }));

  /* ---------- события ---------- */
  const freshEvent = (date) => ({ id: newId(), type: 'event', title: '', date, time: null, end: null, repeat: null, until: null, skips: [], note: '', goalId: null });
  function eventDialog(e, isNew, day, kind = 'event') {
    openDialog(`<h2 id="dlg-title">${isNew ? 'Новое событие' : 'Событие'}</h2><div class="form">
      <label class="f">Что будет<input name="title" required maxlength="300" autocomplete="off" value="${esc(e.title)}"></label>
      ${isNew ? `<fieldset class="kind"><legend>Что это</legend><label class="check"><input type="radio" name="kind" value="event"${kind === 'event' ? ' checked' : ''}>Событие</label><label class="check"><input type="radio" name="kind" value="task"${kind === 'task' ? ' checked' : ''}>Дело с галочкой</label></fieldset>` : ''}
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
      if (isNew && f.get('kind') === 'task') {
        await save(h.freshTask({ title, due: date, time, end, repeat, goalId: f.get('goalId') || null, note: f.get('note').trim() }));
        return true;
      }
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
      ...unpaid(day).map((p) => ({ t: '', html: `<li class="item"><i class="pin" aria-hidden="true"></i><div class="body"><button class="link" data-act="goMoney">${esc(p.pay.title)}</button><div class="meta"><span>${p.pay.kind === 'income' ? 'придёт' : 'платёж'} ${sum(p.amount)}</span></div></div></li>` })),
      ...M.eventsOn(byId, day).map((e) => ({ t: e.time || '', html: eventItem(e, day) })),
      ...M.tasksOn(byId, day).map((t) => ({ t: t.time || '99', html: h.taskItem(t, !t.repeat && t.status !== 'done' ? `<div class="tools mob"><button class="btn slim" data-act="reschedule" data-id="${esc(t.id)}">Перенести</button></div>` : '', false, day) })),
    ];
    return items.sort((a, b) => a.t.localeCompare(b.t)).map((x) => x.html).join('');
  }
  const addButtons = (day) => `<div class="row" style="margin-top:8px"><button class="btn slim" data-act="dayTask" data-day="${day}">+ Дело</button><button class="btn slim" data-act="dayEvent" data-day="${day}">+ Событие</button></div>`;

  /* ---------- сетка по часам ---------- */
  const STEP = 15;
  const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  const top = (m) => `calc(var(--hour) * ${(m / 60).toFixed(4)})`;
  const span = (a, b) => `${M.hhmm(a)}–${M.hhmm(b)}`;
  const tick = (t, d) => `<input type="checkbox" data-act="toggle" data-id="${esc(t.id)}" data-day="${d}" aria-label="Готово: ${esc(t.title)}"${M.isDoneOn(byId, t, d) ? ' checked' : ''}>`;

  function allDay(d) {
    const items = [
      ...M.goalsDue(byId, d).map((g) => `<div class="tchip g"><button data-act="showGoal" data-id="${esc(g.id)}">${esc(g.title)}</button></div>`),
      ...unpaid(d).map((p) => `<div class="tchip p"><button data-act="goMoney">${esc(p.pay.title)}, ${sum(p.amount)}</button></div>`),
      ...M.eventsOn(byId, d).filter((e) => !e.time).map((e) => `<div class="tchip e"${e.repeat ? '' : ` draggable="true" data-event="${esc(e.id)}"`}><button data-act="openEvent" data-id="${esc(e.id)}" data-day="${d}">${esc(e.title)}</button></div>`),
      ...M.tasksOn(byId, d).filter((t) => !t.time).map((t) => `<div class="tchip t ${M.isDoneOn(byId, t, d) ? 'done' : ''}"${t.repeat ? '' : ` draggable="true" data-task="${esc(t.id)}"`}>${tick(t, d)}<button data-act="openTask" data-id="${esc(t.id)}">${esc(t.title)}</button></div>`),
    ];
    const max = mode() === 'week' ? 3 : items.length;
    const rest = items.length - max;
    return items.slice(0, rest === 1 ? max + 1 : max).join('') + (rest > 1 ? `<button class="more" data-act="calDay" data-day="${d}">ещё ${rest}</button>` : '');
  }
  function blocks(d) {
    const list = M.layoutDay([
      ...M.eventsOn(byId, d).filter((e) => e.time).map((x) => ({ x, ...M.slotOf(x) })),
      ...M.tasksOn(byId, d).filter((t) => t.time).map((x) => ({ x, ...M.slotOf(x) })),
    ]);
    return list.map(({ x, from, to, col, cols }) => {
      const task = x.type === 'task';
      return `<div class="blk ${task ? 't' : 'e'} ${to - from < 50 ? 'short' : ''} ${task && M.isDoneOn(byId, x, d) ? 'done' : ''}" data-blk="${esc(x.id)}" data-on="${d}" style="top:${top(from)};height:${top(to - from)};left:${(col / cols) * 100}%;width:${100 / cols}%">
        <div class="in">${task ? tick(x, d) : ''}<button data-act="${task ? 'openTask' : 'openEvent'}" data-id="${esc(x.id)}" data-day="${d}"><b>${esc(x.title)}</b> <span class="num">${to - from < 50 ? M.hhmm(from) : span(from, to)}</span></button><i class="grip" aria-hidden="true"></i></div></div>`;
    }).join('');
  }
  function viewGrid() {
    const week = mode() === 'week';
    const start = M.weekStart(at());
    const all = [0, 1, 2, 3, 4, 5, 6].map((i) => M.addDays(start, i));
    const list = week ? all : [at()];
    const name = (d) => `<button data-act="calDay" data-day="${d}" class="${d === now() ? 'today' : ''} ${!week && d === at() ? 'sel' : ''}" aria-label="${long(d)}"><span>${fmtDate(d, { weekday: 'short' })}</span><b class="num">${Number(d.slice(8))}</b></button>`;
    const hours = Array.from({ length: 23 }, (_, i) => `<span class="num" style="top:${top((i + 1) * 60)}">${M.hhmm((i + 1) * 60)}</span>`).join('');
    return `${week ? '' : `<div class="strip">${all.map(name).join('')}</div>`}
      <section class="tgrid ${week ? 'wk' : 'dy'}" style="--n:${list.length}" aria-label="Расписание по часам" tabindex="0">
        <div class="tg-top">${week ? `<div class="tg-row names7"><i></i>${list.map(name).join('')}</div>` : ''}
          <div class="tg-row tg-all"><i class="small">весь день</i>${list.map((d) => `<div class="acell" data-day="${d}">${allDay(d)}</div>`).join('')}</div></div>
        <div class="tg-row tg-body"><i class="hours">${hours}</i>${list.map((d) => `<div class="tcol ${d === now() ? 'today' : ''}" data-day="${d}" data-grid>${blocks(d)}${d === now() ? `<i class="nowline" style="top:${top(nowMin())}"></i>` : ''}</div>`).join('')}</div>
      </section>
      <p class="small muted hint">${narrow() ? 'Коснись свободного времени, чтобы сделать запись.' : 'Нажми на свободное время или протяни мышкой, чтобы сделать запись. Записи можно перетаскивать, а за нижний край растягивать.'}</p>
      <div class="pair" style="margin-top:16px">${focusCard('w', start, 'Главное недели')}${progressCard(M.weekProgress(byId, start, now()), 'недели')}</div>`;
  }
  // Экран перерисован: возвращаем прокрутку туда, где она была.
  function after() {
    const g = document.querySelector('.tgrid');
    if (!g) return;
    if (cal.scroll === null) {
      const hour = g.querySelector('.tg-body').offsetHeight / 24;
      cal.scroll = Math.max(0, (g.querySelector('.nowline') ? Math.min(nowMin() / 60 - 1.5, 17) : 7) * hour);
    }
    g.scrollTop = cal.scroll;
    g.addEventListener('scroll', () => { cal.scroll = g.scrollTop; }, { passive: true });
  }
  setInterval(() => { const l = document.querySelector('.nowline'); if (l) l.style.top = top(nowMin()); }, 30000);

  const minuteAt = (col, y) => { const r = col.getBoundingClientRect(); return ((y - r.top) / r.height) * 1440; };
  const snap = (m, s = STEP) => Math.round(m / s) * s;
  const clamp = (m, a, b) => Math.min(b, Math.max(a, m));
  const slotAt = (col, y) => clamp(Math.floor(minuteAt(col, y) / 30) * 30, 0, 1410);

  // Новое место для записи. to === null: весь день.
  async function place(x, on, day, from, to) {
    const time = from === null ? null : M.hhmm(from);
    const end = from === null || to === null ? null : M.hhmm(to);
    if (day === on && time === (x.time || null) && end === (x.end || null)) return;
    if (x.type === 'task') {
      if (!x.repeat) await h.postpone(x.id, day, { time, end });
      else if (day !== on) toast('Повторяющееся дело на другой день так не перенести. Открой его и поменяй срок');
      else await save({ id: x.id, time, end });
      return;
    }
    if (!x.repeat) { await save({ id: x.id, date: day, time, end }); return; }
    const v = await choose('Это повторяющееся событие', x.title, [['one', `Изменить только ${fmtDate(on)}`], ['all', 'Изменить все повторы'], ['no', 'Отмена']]);
    if (v === 'one') await save({ id: x.id, skips: [...(x.skips || []), on] }, { ...freshEvent(day), title: x.title, note: x.note || '', goalId: x.goalId || null, time, end });
    if (v === 'all') {
      const n = x.repeat === 'day' || x.repeat === 'work' ? 0 : M.daysBetween(on, day);
      await save({ id: x.id, time, end, date: M.addDays(x.date, n), until: x.until ? M.addDays(x.until, n) : null, skips: (x.skips || []).map((d) => M.addDays(d, n)) });
    }
  }

  /* мышь: протянуть, перенести, растянуть. На телефоне касание открывает запись, а палец прокручивает. */
  let drag = null;
  let mute = false;
  function endDrag() {
    drag?.ghost?.remove();
    drag?.el?.classList.remove('drag');
    document.querySelectorAll('.acell.over').forEach((c) => c.classList.remove('over'));
    const was = drag?.on;
    drag = null;
    if (was) h.hold(false);
  }
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const col = e.target.closest?.('.tcol');
    if (!col || e.target.closest('input')) return;
    const el = e.target.closest('.blk');
    const x = el && get(el.dataset.blk);
    if (el && !x) return;
    const slot = x && M.slotOf(x);
    drag = { x, el, col, kind: !el ? 'new' : e.target.closest('.grip') ? 'size' : 'move', x0: e.clientX, y0: e.clientY,
      start: el ? minuteAt(col, e.clientY) - slot.from : slotAt(col, e.clientY), slot, on: false, day: col.dataset.day };
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!drag.on) {
      if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 5) return;
      drag.on = true;
      h.hold(true);
      drag.el?.classList.add('drag');
      drag.ghost = Object.assign(document.createElement('div'), { className: 'ghost num' });
    }
    const g = drag.col.closest('.tgrid');
    const box = g.getBoundingClientRect();
    const head = g.querySelector('.tg-top').offsetHeight;
    const cell = drag.kind === 'move' && document.elementFromPoint(e.clientX, e.clientY)?.closest('.acell');
    document.querySelectorAll('.acell.over').forEach((c) => c.classList.toggle('over', c === cell));
    drag.cell = cell || null;
    drag.ghost.hidden = !!cell;
    if (cell) { cell.classList.add('over'); return; }
    if (e.clientY > box.bottom - 30) g.scrollTop += 12;
    else if (e.clientY < box.top + head + 20) g.scrollTop -= 12;
    if (drag.kind === 'move') {
      drag.col = [...g.querySelectorAll('.tcol')].find((c) => { const r = c.getBoundingClientRect(); return e.clientX >= r.left && e.clientX < r.right; }) || drag.col;
      const len = drag.slot.to - drag.slot.from;
      drag.from = clamp(snap(minuteAt(drag.col, e.clientY) - drag.start), 0, 1440 - Math.max(len, STEP));
      drag.to = drag.from + len;
    } else {
      const m = clamp(snap(minuteAt(drag.col, e.clientY)), 0, 1440);
      const base = drag.kind === 'size' ? drag.slot.from : drag.start;
      drag.from = drag.kind === 'size' ? base : Math.min(base, m);
      drag.to = Math.max(base + STEP, m);
    }
    drag.ghost.style.top = top(drag.from);
    drag.ghost.style.height = top(drag.to - drag.from);
    drag.ghost.textContent = span(drag.from, drag.to);
    if (drag.ghost.parentNode !== drag.col) drag.col.append(drag.ghost);
  });
  document.addEventListener('pointerup', async () => {
    if (!drag?.on) { drag = null; return; }
    const { x, kind, col, cell, from, to, day } = drag;
    mute = true;
    setTimeout(() => { mute = false; });
    endDrag();
    if (kind === 'new') { eventDialog({ ...freshEvent(col.dataset.day), time: M.hhmm(from), end: M.hhmm(to) }, true); return; }
    if (cell) await place(x, day, cell.dataset.day, null, null);
    // Конец записываем, если он был или его только что растянули.
    else await place(x, day, col.dataset.day, from, kind === 'size' || x.end ? to : null);
  });
  document.addEventListener('pointercancel', endDrag);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag) endDrag(); });
  document.addEventListener('click', (e) => {
    if (mute) { e.stopPropagation(); e.preventDefault(); return; }
    const t = e.target;
    if (t.matches?.('.tcol')) { const m = slotAt(t, e.clientY); eventDialog({ ...freshEvent(t.dataset.day), time: M.hhmm(m), end: M.hhmm(m + 60) }, true); }
    else if (t.matches?.('.acell')) eventDialog(freshEvent(t.dataset.day), true);
  }, true);

  function viewMonth() {
    const first = M.monthStart(at());
    const last = M.monthEnd(at());
    const from = M.weekStart(first);
    const n = Math.ceil((M.daysBetween(from, last) + 1) / 7) * 7;
    const cell = (d) => {
      const tasks = M.tasksOn(byId, d);
      const all = [...M.goalsDue(byId, d).map((x) => ['g', x.title]), ...unpaid(d).map((p) => ['e', p.pay.title]), ...M.eventsOn(byId, d).map((x) => ['e', `${x.time ? `${x.time} ` : ''}${x.title}`]),
        ...tasks.map((t) => [M.isDoneOn(byId, t, d) ? 'x' : 't', t.title, t])];
      return `<div class="cell ${d < first || d > last ? 'out' : ''} ${d === now() ? 'today' : ''} ${d === at() ? 'sel' : ''}" data-day="${d}">
        <button data-act="pickDay" data-day="${d}" aria-label="${long(d)}, записей: ${all.length}" aria-pressed="${d === at()}"><b class="num">${Number(d.slice(8))}</b></button>
        ${all.slice(0, 3).map(([k, t, task]) => `<span class="chip ${k}"${task && !task.repeat ? ` draggable="true" data-task="${esc(task.id)}"` : ''}>${esc(t)}</span>`).join('')}${all.length > 3 ? `<span class="chip more">ещё ${all.length - 3}</span>` : ''}
        ${all.length ? `<span class="dotline" aria-hidden="true">${all.slice(0, 4).map(([k]) => `<i class="${k}"></i>`).join('')}</span>` : ''}</div>`;
    };
    const items = dayItems(at());
    return `<section class="card month"><div class="names">${['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].map((x) => `<span>${x}</span>`).join('')}</div>
      <div class="cells">${Array.from({ length: n }, (_, i) => cell(M.addDays(from, i))).join('')}</div></section>
      <div class="pair" style="margin-top:16px"><section class="card day" data-day="${at()}"><div class="head"><h2>${long(at())}</h2></div>${items ? `<ul>${items}</ul>` : '<p class="empty">На этот день ничего нет.</p>'}${addButtons(at())}<button class="btn slim" style="margin-top:8px" data-act="calDay" data-day="${at()}">Открыть по часам</button></section>
      <div class="col">${focusCard('m', first, 'Главное месяца')}${progressCard(M.monthProgress(byId, first, now()), 'месяца')}</div></div>`;
  }
  function viewCalendar() {
    const start = M.weekStart(at());
    const end = M.addDays(start, 6);
    const m = mode();
    const title = m === 'week'
      ? `${fmtDate(start, start.slice(5, 7) === end.slice(5, 7) ? { day: 'numeric' } : { day: 'numeric', month: 'long' })} – ${fmtDate(end, { day: 'numeric', month: 'long' })}`
      : m === 'day' ? long(at()) : cap(fmtDate(at(), { month: 'long', year: 'numeric' }));
    return `<div class="page-head cal-head"><h1>${title}</h1><div class="row">
        ${[['day', 'День'], ['week', 'Неделя'], ['month', 'Месяц']].map(([k, t]) => `<button class="btn slim" data-act="calMode" data-id="${k}" aria-pressed="${m === k}">${t}</button>`).join('')}
        <i class="calbreak"></i><button class="btn slim" data-act="calMove" data-n="-1" aria-label="Назад">←</button><button class="btn slim" data-act="calNow">Сейчас</button><button class="btn slim" data-act="calMove" data-n="1" aria-label="Вперёд">→</button>
        <button class="btn slim main" data-act="calAdd">+ Запись</button></div></div>
      ${m === 'month' ? viewMonth() : viewGrid()}`;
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
    const y = { ...M.yearProgress(byId, t), percent: M.pct(climbYear(byId, t).share) };
    const top = M.topThree(byId, t)[0]?.task;
    const focus = (kind) => M.focusOf(byId, M.periodKey(kind, t)).map((f) => (f.done ? `<s>${esc(f.title)}</s>` : esc(f.title))).join(', ') || 'Не выбрано';
    const card = (title, side, p, text, main, act) => `<section class="card"><div class="head"><h2>${title}</h2><span class="muted small">${side}</span></div>
      <div class="row" style="flex-wrap:nowrap;gap:14px"><span class="big">${ring(p)}</span><p><b>${text}</b><br><span class="small muted">Главное: ${main}</span></p></div>
      <button class="btn slim" style="margin-top:12px" ${act}>Открыть</button></section>`;
    const first = M.rankTasks(byId, t).slice(0, 5);
    const late = M.lateGoals(byId, t);
    const soon = M.deadlines(byId, t, 14);
    // Платежи из раздела «Деньги» встают в те же дни.
    payments(byId, t, M.addDays(t, 13)).filter((p) => !p.tx).forEach((p) => {
      let d = soon.find((x) => x.day === p.day);
      if (!d) { d = { day: p.day, items: [] }; soon.push(d); }
      d.items.push({ kind: 'pay', x: { id: p.pay.id, title: `${p.pay.title}, ${sum(p.amount)}` } });
    });
    soon.sort((a, b) => a.day.localeCompare(b.day));
    const row = { goal: ['showGoal', 'срок цели'], event: ['openEvent', 'событие'], task: ['openTask', ''], pay: ['goMoney', 'платёж'] };
    return `<div class="page-head"><h1>Обзор</h1></div>${summaryCard()}
      <div class="quad">${card('Сегодня', fmtDate(t), day.percent, day.total ? `${day.done} из ${day.total}` : 'Дел нет', top ? esc(top.title) : 'Не выбрано', 'data-act="go" data-id="today"')}
        ${card('Неделя', `прошло ${w.passed}%`, w.percent, w.total ? `${w.done} из ${w.total}` : 'Дел нет', focus('w'), 'data-act="goCal" data-id="week"')}
        ${card(cap(fmtDate(t, { month: 'long' })), `прошло ${m.passed}%`, m.percent, m.total ? `${m.done} из ${m.total}` : 'Дел нет', focus('m'), 'data-act="goCal" data-id="month"')}
        ${card('2027', t < '2027-01-01' ? `через ${days(M.daysBetween(t, '2027-01-01'))}` : `прошло ${y.passed}%`, y.percent, y.goals ? `Целей ${y.goals}, завершено ${y.done}` : 'Целей нет', M.sortGoals(M.ofType(byId, 'goal').filter((g) => g.main && g.status === 'active')).map((g) => esc(g.title)).join(', ') || 'Не выбрано', 'data-act="go" data-id="goals"')}</div>
      <div class="grid" style="margin-top:16px"><div class="col"><section class="card"><div class="head"><h2>Сделай сначала</h2><span class="muted small">по порядку</span></div>
        ${first.length ? `<ul>${first.map((x) => h.taskItem(x, `<p class="small muted">${esc(M.whyTop(byId, x, t))}</p>`, true)).join('')}</ul>` : '<p class="empty">Срочного нет. Возьми задачу из «Идей» на доске.</p>'}</section>
        ${late.length ? `<section class="card"><div class="head"><h2 class="warn">Цели отстают</h2></div>${late.map(({ goal, q }) => { const next = q.steps.find((s) => s.status !== 'done'); return `<button class="goal-line" data-act="showGoal" data-id="${esc(goal.id)}">${ring(q.percent)}<span><b>${esc(goal.title)}</b><br><span class="small muted">${next ? `дальше: ${esc(next.title)}` : 'обнови показатель'}</span></span></button>`; }).join('')}</section>` : ''}</div>
      <div class="col">${h.wheelCard()}<section class="card"><div class="head"><h2>Ближайшие 14 дней</h2></div>${soon.length ? soon.map(({ day: d, items }) => `<div class="soon"><b class="${d === t ? 'warn' : ''}">${d === t ? 'Сегодня' : cap(fmtDate(d, { weekday: 'short', day: 'numeric', month: 'long' }))}</b><ul>${items.map(({ kind, x }) => `<li><button class="link" data-act="${row[kind][0]}" data-id="${esc(x.id)}" data-day="${d}">${x.time ? `<span class="num">${esc(x.time)}</span> ` : ''}${esc(x.title)}${row[kind][1] ? ` <span class="muted small">${row[kind][1]}</span>` : ''}</button></li>`).join('')}</ul></div>`).join('') : '<p class="empty">Дедлайнов нет.</p>'}</section></div></div>`;
  }

  const open = (mode, day) => { cal.mode = mode; cal.day = day; location.hash = 'calendar'; h.render(); };
  return {
    viewCalendar, viewOverview, eventItem, freshEvent, after,
    // Дело без времени бросили на сетку: ставим на это время. На строку «весь день»: только день.
    drop: (x, cell, y) => {
      if ('grid' in cell.dataset) return place(x, x.date || x.due, cell.dataset.day, slotAt(cell, y), null);
      return x.type === 'event' ? save({ id: x.id, date: cell.dataset.day }) : h.postpone(x.id, cell.dataset.day);
    },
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
      calNow: () => { cal.day = null; cal.scroll = null; h.render(); },
      calMove: (el) => { const n = Number(el.dataset.n); const m = mode(); cal.day = m === 'month' ? M.addMonths(at(), n) : M.addDays(at(), m === 'week' ? n * 7 : n); h.render(); },
      pickDay: (el) => { cal.day = el.dataset.day; h.render(); document.querySelector(`.cell[data-day="${cal.day}"] button`)?.focus({ preventScroll: true }); },
      calDay: (el) => { cal.mode = 'day'; cal.day = el.dataset.day; h.render(); },
      calAdd: () => {
        const day = mode() === 'week' && M.weekStart(at()) === M.weekStart(now()) ? now() : at();
        const m = Math.min(22, new Date().getHours() + 1) * 60;
        eventDialog({ ...freshEvent(day), time: M.hhmm(m), end: M.hhmm(m + 60) }, true);
      },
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
