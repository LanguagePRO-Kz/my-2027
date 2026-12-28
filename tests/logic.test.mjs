import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';
import { parseLine } from '../js/parse.js';

const T = '2027-03-10'; // среда
const store = (...rs) => new Map(rs.map((r) => [r.id, { updatedAt: 1, ...r }]));
const task = (id, o = {}) => ({ id, type: 'task', title: id, status: 'week', priority: 'mid', ...o });

test('быстрый ввод: примеры', () => {
  assert.deepEqual(parseLine('позвонить маме завтра в 18:00', T), { kind: 'task', title: 'Позвонить маме', due: '2027-03-11', time: '18:00' });
  assert.deepEqual(parseLine('каждый день читать 10 страниц', T), { kind: 'habit', title: 'Читать 10 страниц', perWeek: 0, time: null });
  assert.deepEqual(parseLine('потратил 5000 обед', T), { kind: 'expense', title: 'Обед', amount: 5000, due: T });
  assert.deepEqual(parseLine('цель: пробежать 10 км до 1 июня', T), { kind: 'goal', title: 'Пробежать 10 км', due: '2027-06-01', target: 10, unit: 'км' });
});
test('быстрый ввод: суммы, даты, время', () => {
  assert.equal(parseLine('потратил 5 тыс такси', T).amount, 5000);
  assert.equal(parseLine('потратил 12 500 продукты', T).amount, 12500);
  assert.equal(parseLine('получил 1,2 млн за проект', T).amount, 1200000);
  assert.equal(parseLine('получил 20 тыс за работу', T).title, 'За работу');
  assert.equal(parseLine('потратил 5000 на обед', T).title, 'Обед');
  assert.equal(parseLine('получил 300к', T).kind, 'income');
  assert.equal(parseLine('потратил 5000 кофе', T).title, 'Кофе');
  assert.equal(parseLine('сдать отчёт в пятницу', T).due, '2027-03-12');
  assert.equal(parseLine('встреча в среду', T).due, '2027-03-17');
  assert.equal(parseLine('оплатить налог 5 января', T).due, '2028-01-05');
  assert.equal(parseLine('оплатить налог 15.04', T).due, '2027-04-15');
  assert.equal(parseLine('купить билеты через 2 недели', T).due, '2027-03-24');
  assert.equal(parseLine('встреча в 7 вечера', T).time, '19:00');
  assert.equal(parseLine('встреча в 7 вечера', T).due, T);
  assert.equal(parseLine('зал 3 раза в неделю', T).perWeek, 3);
  assert.equal(parseLine('купить 3 яблока', T).title, 'Купить 3 яблока');
  assert.equal(parseLine('купить 3 яблока', T).due, null);
  assert.equal(parseLine('купить хлеб 31 февраля', T).due, null);
  assert.equal(parseLine('   ', T), null);
});
test('топ-3: просрочено, сегодня, важность, главная цель; закрепление', () => {
  const db = store(
    { id: 'g', type: 'goal', title: 'g', main: true, status: 'active' },
    task('main', { goalId: 'g', due: '2027-03-15' }), task('high', { priority: 'high' }),
    task('today', { due: T, priority: 'low' }), task('late', { due: '2027-03-08', priority: 'low' }),
    task('idea', { status: 'idea', priority: 'high' }),
  );
  assert.deepEqual(M.rankTasks(db, T).map((t) => t.id), ['late', 'today', 'high', 'main']);
  assert.match(M.topThree(db, T)[0].why, /просрочено на 2 дня/);
  db.set(`day:${T}`, { id: `day:${T}`, type: 'day', pins: ['main'], skips: ['late'] });
  assert.deepEqual(M.topThree(db, T).map((x) => x.task.id), ['main', 'today', 'high']);
  db.set(`day:${T}`, { id: `day:${T}`, type: 'day', pins: [null, null, 'main'] });
  assert.deepEqual(M.topThree(db, T).map((x) => x.task.id), ['late', 'today', 'main']);
});
test('процент цели: шаги, показатели, счётчик без плана', () => {
  const g = { id: 'g', type: 'goal', title: 'g', status: 'active', startDate: '2027-01-01', due: '2027-12-31' };
  const db = store(g,
    task('a', { goalId: 'g', status: 'done', doneAt: T }), task('b', { goalId: 'g' }),
    task('r', { goalId: 'g', repeat: 'day' }),
    { id: 'm', type: 'metric', goalId: 'g', title: 'm', start: 0, current: 25, target: 100 },
    { id: 'n', type: 'metric', goalId: 'g', title: 'n', start: 0, current: 900, target: null });
  const p = M.goalProgress(db, g, T);
  assert.equal(p.percent, 29); // 25% по числу и ещё 10% остатка пути за половину шагов: 25 + 75 * 0,1 * 0,5
  assert.equal(p.pace, 'ok');
  assert.equal(p.metrics[0].left, 75);
  assert.ok(Math.abs(p.metrics[0].perMonth - 75 / (296 / 30.44)) < 0.01);
  db.get('m').current = 0; db.get('a').status = 'week';
  assert.equal(M.goalProgress(db, g, T).pace, 'late');
});
test('показатель вниз и показатель от привычки', () => {
  const g = { id: 'g', status: 'active' };
  assert.equal(M.metricProgress(new Map(), { start: 90, current: 85, target: 80 }, g, T).share, 0.5);
  const db = store({ id: 'mark:h:1', type: 'mark', habitId: 'h', done: true }, { id: 'mark:h:2', type: 'mark', habitId: 'h', done: false });
  assert.equal(M.metricValue(db, { habitId: 'h', start: 0 }), 1);
});
test('ежедневная задача: закрыта сегодня, открыта завтра, не просрочена', () => {
  const t = task('r', { repeat: 'day', due: '2027-03-01' });
  const db = store(t, { id: `occ:r:${T}`, type: 'occ', done: true });
  assert.equal(M.columnOf(db, t, T), 'done');
  assert.equal(M.columnOf(db, t, '2027-03-11'), 'week');
  assert.equal(M.isOverdue(db, t, T), false);
  assert.equal(M.dayProgress(db, T).percent, 100);
  assert.equal(M.dayProgress(db, '2027-03-11').percent, 0);
});
test('серии привычек', () => {
  const h = { id: 'h', type: 'habit' };
  const mark = (d) => ({ id: `mark:h:${d}`, type: 'mark', habitId: 'h', done: true });
  const db = store(h, mark('2027-03-08'), mark('2027-03-09'));
  assert.equal(M.streak(db, h, T), 2);
  assert.equal(M.streak(db, h, '2027-03-11'), 0);
  const w = { ...h, perWeek: 2 };
  assert.equal(M.streak(db, w, '2027-03-17'), 1);
});
test('объединение: поздняя правка и удаление побеждают', () => {
  const a = { id: 'x', updatedAt: 5 }; const b = { id: 'x', updatedAt: 7, deleted: true };
  assert.equal(M.newer(a, b), b);
  assert.equal(M.newer(b, a), b);
  assert.throws(() => M.readBackup('{"app":"other"}'));
  assert.throws(() => M.readBackup('{"app":"my2027","version":1,"records":[{"id":"<b>","type":"task","updatedAt":1}]}'));
});
test('100% только когда сделано всё', () => {
  assert.equal(M.pct(0.999), 99);
  assert.equal(M.pct(1), 100);
});
test('повторы: неделя, месяц, будни, год', () => {
  const w = task('w', { repeat: 'week', due: '2027-03-01' });
  assert.deepEqual(['2027-03-08', '2027-03-09', '2027-02-22'].map((d) => M.occursOn(w, d)), [true, false, false]);
  const m = task('m', { repeat: 'month', due: '2027-01-31' });
  assert.deepEqual(['2027-02-28', '2027-03-31', '2027-03-30', '2027-04-30'].map((d) => M.occursOn(m, d)), [true, true, false, true]);
  assert.equal(M.occursOn({ repeat: 'work', date: '2027-03-01' }, '2027-03-13'), false);
  assert.equal(M.occursOn({ repeat: 'year', date: '2026-05-11' }, '2027-05-11'), true);
  assert.equal(M.occursOn({ repeat: 'day', date: '2027-03-01', until: '2027-03-05' }, '2027-03-06'), false);
  assert.equal(M.occursOn({ repeat: 'day', date: '2027-03-01', skips: ['2027-03-03'] }, '2027-03-03'), false);
});
test('недельный повтор: просрочен, пока не закрыт или не пропущен', () => {
  const w = task('w', { repeat: 'week', due: '2027-03-01' });
  const db = store(w);
  assert.equal(M.isOverdue(db, w, T), true); // понедельник 8-го не закрыт
  assert.match(M.whyTop(db, w, T), /на 2 дня/);
  db.set('occ:w:2027-03-08', { id: 'occ:w:2027-03-08', type: 'occ', skip: true });
  assert.equal(M.isOverdue(db, w, T), false);
  db.set('occ:w:2027-03-08', { id: 'occ:w:2027-03-08', type: 'occ', done: true, doneAt: T });
  assert.equal(M.isDone(db, w, T), true);
  assert.equal(M.todayTasks(db, T).length, 1);
  assert.equal(M.isDone(db, w, '2027-03-15'), false);
});
test('процент недели: дела всей недели, привычки за прошедшие дни', () => {
  const at = new Date(2027, 2, 8, 9).getTime();
  const mark = (h, d) => ({ id: `mark:${h}:${d}`, type: 'mark', habitId: h, done: true });
  const db = store(task('a', { due: '2027-03-14' }), task('b', { due: '2027-03-09', status: 'done', doneAt: '2027-03-09' }),
    task('old', { due: '2027-03-01' }), task('r', { repeat: 'day', due: '2027-03-09' }),
    { id: `occ:r:${T}`, type: 'occ', done: true },
    { id: 'h', type: 'habit', title: 'h', perWeek: 0, createdAt: at }, mark('h', '2027-03-08'),
    { id: 'z', type: 'habit', title: 'z', perWeek: 2, createdAt: at }, mark('z', '2027-03-09'));
  const p = M.weekProgress(db, T, T);
  // дела 1/2, повтор 1/2, ежедневная привычка 1/3, недельная 1/1
  assert.deepEqual([p.done, p.total, p.percent, p.passed], [4, 8, 50, 43]);
  // после недели недельная привычка требует своё: 1 из 2
  assert.equal(M.weekProgress(db, T, '2027-03-20').habits[1].need, 2);
});
test('год, дедлайны, итог недели', () => {
  const g = { id: 'g', type: 'goal', title: 'g', status: 'active', main: true, due: '2027-03-20', startDate: '2027-01-01' };
  const db = store(g, { id: 'g2', type: 'goal', title: 'g2', status: 'done' }, { id: 'g3', type: 'goal', title: 'g3', status: 'archived' },
    task('s1', { goalId: 'g', status: 'done', doneAt: T, due: T }), task('s2', { goalId: 'g', due: '2027-03-12' }),
    { id: 'e', type: 'event', title: 'e', date: '2027-03-01', repeat: 'week', time: '10:00' }, task('far', { due: '2027-03-24' }));
  assert.equal(M.yearProgress(db, T).goals, 2);
  assert.deepEqual(M.deadlines(db, T).map((x) => x.day), ['2027-03-12', '2027-03-15', '2027-03-20', '2027-03-22']);
  const s = M.weekSummary(db, '2027-03-14');
  assert.deepEqual([s.goals[0].n, s.quiet.length, s.left.map((t) => t.id)], [1, 0, ['s2']]);
});
test('быстрый ввод: события и повторы', () => {
  assert.deepEqual(parseLine('событие: приём у врача 12 марта в 15:00', T), { kind: 'event', title: 'Приём у врача', due: '2027-03-12', time: '15:00' });
  const a = parseLine('каждую пятницу отчёт в 17:00', T);
  assert.deepEqual([a.kind, a.repeat, a.due, a.title, a.time], ['task', 'week', '2027-03-12', 'Отчёт', '17:00']);
  assert.equal(parseLine('каждую среду созвон', T).due, T);
  assert.equal(parseLine('каждый месяц проверить жим', T).repeat, 'month');
  assert.equal(parseLine('каждый день читать', T).kind, 'habit');
});
test('незнакомый тип записи не ломает загрузку', () => {
  assert.equal(M.readBackup('{"app":"my2027","version":1,"records":[{"id":"n1","type":"future","updatedAt":1}]}').length, 1);
});
test('сетка по часам: место записи и пересечения', () => {
  assert.deepEqual(M.slotOf({ type: 'event', time: '10:00' }), { from: 600, to: 660 });
  assert.deepEqual(M.slotOf({ type: 'task', time: '23:45' }), { from: 1425, to: 1440 });
  assert.deepEqual(M.slotOf({ type: 'event', time: '22:00', end: '23:59' }).to, 1440);
  assert.deepEqual([M.hhmm(545), M.hhmm(1440)], ['09:05', '23:59']);
  const l = M.layoutDay([{ n: 'a', from: 600, to: 720 }, { n: 'b', from: 630, to: 660 }, { n: 'c', from: 660, to: 700 }, { n: 'd', from: 720, to: 780 }]);
  assert.deepEqual(l.map((i) => [i.n, i.col, i.cols]), [['a', 0, 2], ['b', 1, 2], ['c', 1, 2], ['d', 0, 1]]);
});
