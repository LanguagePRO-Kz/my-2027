import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';
import { plan, snapshot, history, TOOL } from '../js/agent.js';

const T = '2027-03-10';
let n = 0;
const id = () => `new${++n}`;
const store = (...r) => new Map(r.map((x) => [x.id, x]));
const task = (i, o = {}) => ({ id: i, type: 'task', title: i, status: 'week', priority: 'mid', goalId: null, due: null, time: null, checklist: [], note: '', moves: 0, repeat: null, order: 1, ...o });
const run = (db, ...a) => plan(db, a, T, id);

test('новые записи: событие, трата, цель с шагами', () => {
  const p = run(store(), { act: 'add_event', title: 'Встреча', date: '2027-03-12', time: '15:00' }, { act: 'add_money', kind: 'expense', amount: 12000, title: 'Продукты', cat: 'Еда' },
    { act: 'add_task', title: 'Шаг', goalId: 'g', date: T }, { act: 'add_goal', title: 'Цель', ref: 'g' });
  const by = (t) => p.recs.find((r) => r.type === t);
  assert.deepEqual([by('event').date, by('event').time, by('tx').amount, by('tx').date], ['2027-03-12', '15:00', 12000, T]);
  assert.equal(by('task').goalId, by('goal').id);
  assert.equal(p.labels.length, 4);
  // записи проходят ту же проверку, что и файл данных
  const text = JSON.stringify({ app: 'my2027', version: 1, records: p.recs.map((r) => ({ ...r, updatedAt: 1 })) });
  assert.equal(M.readBackup(text).length, 4);
});
test('изменения: перенос хранит длину, считает переносы, две правки складываются', () => {
  const db = store(task('t', { due: T, time: '10:00', end: '11:30' }));
  const p = run(db, { act: 'edit', id: 't', date: '2027-03-12', time: '18:00' }, { act: 'edit', id: 't', priority: 'high' });
  assert.deepEqual(p.recs, [{ id: 't', due: '2027-03-12', time: '18:00', end: '19:30', moves: 1, priority: 'high' }]);
});
test('отметки: дело, повтор, привычка', () => {
  const db = store(task('t'), task('r', { repeat: 'week', due: '2027-03-01' }), { id: 'h', type: 'habit', title: 'h', perWeek: 0 });
  const p = run(db, { act: 'done', id: 't' }, { act: 'done', id: 'r' }, { act: 'done', id: 'h' });
  p.recs.forEach((r) => db.set(r.id, { ...db.get(r.id), ...r }));
  assert.equal(db.get('t').status, 'done');
  assert.equal(M.isDone(db, db.get('r'), T), true);
  assert.equal(M.habitDone(db, db.get('h'), T), true);
});
test('ошибки останавливают всё', () => {
  const db = store(task('t', { due: T }), { id: 'g', type: 'goal', title: 'g', status: 'active' }, { id: 'm', type: 'metric', title: 'm', habitId: 'h', start: 0 });
  for (const a of [{ act: 'edit', id: 'нет', title: 'x' }, { act: 'add_event', title: 'x' }, { act: 'add_event', title: 'x', date: '2027-02-30' }, { act: 'add_event', title: 'x', date: T, time: '25:00' },
    { act: 'add_event', title: 'x', date: T, time: '15:00', end: '14:00' }, { act: 'add_money', kind: 'expense', amount: -5 }, { act: 'add_task', title: 'x', goalId: 'нет' }, { act: 'delete', id: 'g' },
    { act: 'edit', id: 't', amount: 5 }, { act: 'edit', id: 'm', current: 5 }, { act: 'взломать' }, null, { act: 'edit', id: 't' }]) assert.throws(() => run(db, { act: 'done', id: 't' }, a), Error, JSON.stringify(a));
  assert.throws(() => plan(db, 'x', T, id));
});
test('удаление только отдельным списком', () => {
  const p = run(store(task('t')), { act: 'delete', id: 't' });
  assert.deepEqual([p.recs, p.removed, p.labels], [[], ['t'], ['Удалить: дело «t»']]);
});
test('снимок: видно главное, служебного нет', () => {
  const db = store(task('t', { due: '2027-03-08', goalId: 'g' }), { id: 'g', type: 'goal', title: 'Дом', main: true, status: 'active', due: '2027-12-01' }, { id: 'x', type: 'tx', kind: 'expense', amount: 500, title: 'Кофе', date: T, cat: 'Еда' }, { id: 'setting:money', type: 'setting', offset: 1000 });
  const s = snapshot(db, T);
  for (const w of ['Дом, главная', 'ПРОСРОЧЕНО', 'Остаток 500', 'Еда 500', '[t]']) assert.ok(s.includes(w), w);
  assert.doesNotThrow(() => snapshot(store(), T));
});
test('история: начинается с пользователя, без ошибок и с исходом', () => {
  const h = history([{ role: 'assistant', text: 'a' }, { role: 'user', text: 'сбой', error: true }, { role: 'assistant', text: 'e', error: true }, { role: 'user', text: 'q' }, { role: 'assistant', text: 'ok', labels: ['Дело: x'], state: 'no' }]);
  assert.equal(h.length, 2);
  assert.match(h[1].content, /отказался/);
  assert.equal(TOOL.name, 'propose_changes');
});
