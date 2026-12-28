import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/model.js';
import * as F from '../js/finance.js';
import { climbYear, climbGains, dailyShare, percent2 } from '../js/climb.js';

const T = '2027-03-10';
const store = (...r) => new Map(r.map((x) => [x.id, x]));
const goal = (id, o = {}) => ({ id, type: 'goal', title: id, status: 'active', main: true, startDate: '2027-01-01', due: '2027-12-31', ...o });
const step = (id, goalId, o = {}) => ({ id, type: 'task', title: id, status: 'idea', priority: 'mid', goalId, due: null, checklist: [], ...o });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} не ${b}`);
const part = (db, k) => climbYear(db, T).groups.find((g) => g.key === k);

test('веса: главные 75, остальные 15, дни 10', () => {
  const db = store(goal('a', { status: 'done' }), goal('b'), goal('c'), goal('o', { main: false, status: 'done' }));
  near(climbYear(db, T).share, 0.75 / 3 + 0.15);
});
test('подписчики поднимают гору', () => {
  const m = { id: 'm', type: 'metric', goalId: 'c', title: 'п', start: 0, current: 10000, target: 100000 };
  const db = store(goal('a'), goal('b'), goal('c'), m, goal('o', { main: false }));
  const at = (n) => { db.set('m', { ...m, current: n }); return climbYear(db, T).share; };
  near(at(10000), 0.025); near(at(50000), 0.125); near(at(100000), 0.25);
});
test('100 тысяч подписчиков закрывают цель целиком, шаги немного добавляют', () => {
  const g = goal('c');
  const q = (n, status) => M.goalProgress(store(g, { id: 'm', type: 'metric', goalId: 'c', title: 'п', start: 0, current: n, target: 100000 }, step('1', 'c', { status })), g, T).share;
  near(q(0, 'idea'), 0); near(q(0, 'done'), 0.1); near(q(50000, 'idea'), 0.5); near(q(50000, 'done'), 0.55); near(q(100000, 'idea'), 1);
});
test('машина: сделка и деньги поровну, потраченный взнос не откатывает', () => {
  const g = goal('a');
  const tx = (id, kind, amount, date) => ({ id, type: 'tx', title: id, kind, amount, date, potId: 'p' });
  const db = store(g, step('1', 'a'), { id: 'p', type: 'pot', title: 'p', start: 0, target: 300 }, { id: 'm', type: 'metric', goalId: 'a', title: 'взнос', start: 0, current: 0, target: 300, src: 'pot:p' });
  const at = () => M.goalProgress(db, g, T).share;
  near(at(), 0);
  db.set('x', tx('x', 'expense', 300, '2027-02-01')); near(at(), 0.5);
  db.set('y', tx('y', 'income', 300, '2027-03-01')); near(at(), 0.5);
  assert.equal(F.potSaved(db, db.get('p'), T), 0);
  db.get('1').status = 'done'; near(at(), 1);
});
test('рассрочка со своим сроком: платёж в месяц верный, купленная машина не просрочена', () => {
  const g = goal('a', { due: '2027-03-31' });
  const db = store(g, step('1', 'a', { due: '2027-03-31' }), { id: 'm', type: 'metric', goalId: 'a', title: 'р', start: 0, current: 0, target: 9000, startDate: '2027-04-01', due: '2027-12-31' });
  const q = M.goalProgress(db, g, T);
  assert.equal(Math.round(q.metrics[0].perMonth / 100), 10);
  assert.equal(q.metrics[0].expected, 0);
  assert.equal(M.goalProgress(db, g, '2027-04-10').pace, 'late');
  db.get('1').status = 'done'; db.get('m').current = 1000;
  assert.equal(M.goalProgress(db, g, '2027-04-10').pace, 'ok');
  assert.ok(M.goalProgress(db, g, '2027-04-10').daysLeft > 200);
});
test('важный шаг за два, чек-лист двигает понемногу', () => {
  const g = goal('a');
  const q = (...s) => M.goalProgress(store(g, ...s), g, T).share;
  near(q(step('1', 'a', { status: 'done', priority: 'high' }), step('2', 'a')), 2 / 3);
  near(q(step('1', 'a', { checklist: [{ done: true }, { done: true }, { done: false }] })), 0.5);
  near(q(step('1', 'a', { checklist: [{ done: true }] })), 0.5);
});
test('деньги: доход, накопления, рассрочка', () => {
  const tx = (id, o) => ({ id, type: 'tx', title: id, kind: 'income', amount: 0, date: '2027-02-05', ...o });
  const db = store({ id: 'p', type: 'pot', title: 'p', start: 1000, target: 9000 }, { id: 'd', type: 'debt', title: 'd', dir: 'own', total: 2400 },
    { id: 'pay', type: 'pay', title: 'pay', kind: 'expense', amount: 100, date: '2027-01-15', repeat: 'month', debtId: 'd' },
    tx('i1', { amount: 500 }), tx('i2', { amount: 300 }), tx('i3', { amount: 700, date: '2027-03-01' }), tx('i4', { amount: 9999, date: '2027-04-01' }),
    tx('s', { kind: 'expense', amount: 250, potId: 'p' }), tx(F.paidId('pay', '2027-01-15'), { kind: 'expense', amount: 100, debtId: 'd', payId: 'pay', date: '2027-01-15' }));
  assert.deepEqual(['income', 'saved', 'pot:p', 'debt:d', 'pot:нет'].map((s) => F.fromMoney(db, s, T)), [800, 1250, 1250, 100, null]);
  assert.equal(F.yearDebt(db, 'd'), 1200); // 24 платежа, в 2027 год попадают 12
  assert.equal(M.metricValue(db, { src: 'debt:d', current: 5 }, T), 100);
  assert.equal(M.metricValue(db, { src: 'debt:нет', current: 5 }, T), 5);
});
test('дни: шаг виден, запас есть, выше 100% не растёт', () => {
  const h = { id: 'h', type: 'habit', title: 'h', perWeek: 0 };
  const db = store(h);
  assert.equal(dailyShare(db, T), 0);
  db.set('x', { id: M.markId('mark', 'h', T), type: 'mark', habitId: 'h', day: T, done: true });
  db.set(M.markId('mark', 'h', T), db.get('x')); db.delete('x');
  near(dailyShare(db, T), 1 / (369 * 0.7));
  for (let d = '2026-12-28'; d <= '2027-12-31'; d = M.addDays(d, 1)) db.set(M.markId('mark', 'h', d), { id: M.markId('mark', 'h', d), type: 'mark', habitId: 'h', day: d, done: true });
  assert.equal(dailyShare(db, '2027-12-31'), 1);
  assert.equal(climbYear(db, '2027-12-31').share, 1);
});
test('прибавка за день и месяц, вид процента', () => {
  const c = (day, p) => ({ id: `climb:${day}`, type: 'climb', day, p });
  const g = climbGains(store(c('2027-02-01', 0.1), c('2027-02-20', 0.12), c('2027-03-01', 0.15), c(T, 0.2)), 0.21, T);
  near(g.today, 0.01); near(g.months[0].gain, 0.05); near(g.months[1].gain, 0.06);
  assert.deepEqual([0, 0.00039, 0.12345, 0.99999, 1].map(percent2), ['0,00%', '0,03%', '12,34%', '99,99%', '100,00%']);
});
