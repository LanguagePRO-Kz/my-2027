import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../js/finance.js';

const T = '2027-03-10';
const store = (...r) => new Map(r.map((x) => [x.id, x]));
let k = 0;
const tx = (kind, amount, date = T, o = {}) => ({ id: `x${k++}`, type: 'tx', kind, amount, date, title: 't', ...o });

test('суммы: пробелы, тысячи, миллионы', () => {
  assert.deepEqual(['15 000', '1,5 млн', '200 тыс', '15.000', '1.500.000 ₸', '12,5', '0', 'abc', ''].map(F.readMoney), [15000, 1.5e6, 200000, 15000, 1.5e6, 12.5, 0, null, null]);
});
test('остаток, накопления и месяц не путаются', () => {
  const db = store({ id: 'setting:money', type: 'setting', offset: 1000 }, tx('income', 500), tx('expense', 200, T, { cat: 'Еда' }), tx('expense', 50, '2027-03-20'),
    { id: 'p', type: 'pot', start: 10, target: 610, due: '2027-06-10' }, tx('expense', 300, T, { potId: 'p' }), tx('income', 100, T, { potId: 'p' }),
    { id: 'd', type: 'debt', dir: 'owe', total: 900 }, tx('income', 900, T, { debtId: 'd', open: true }), tx('expense', 400, T, { debtId: 'd' }),
    { id: 'l', type: 'debt', dir: 'lent', total: 70 }, tx('expense', 70, T, { debtId: 'l', open: true }), tx('income', 30, T, { debtId: 'l' }));
  assert.equal(F.balance(db, T), 1000 + 500 - 200 - 300 + 100 + 900 - 400 - 70 + 30);
  assert.equal(F.potSaved(db, db.get('p'), T), 210);
  assert.deepEqual([F.debtLeft(db, db.get('d')), F.debtLeft(db, db.get('l'))], [500, 40]);
  const s = F.monthStats(db, T, T);
  assert.deepEqual([s.income, s.expense, s.saved, s.cats[1]], [500, 600, 200, ['Еда', 200]]);
  const p = F.potPlan(db, db.get('p'), T);
  assert.deepEqual([p.rest, p.percent, p.perMonth], [400, 34, 100]);
});
test('платежи: оплаченный не считается второй раз, пропуск и конец учтены', () => {
  const pay = { id: 'r', type: 'pay', kind: 'expense', title: 'r', amount: 100, date: '2027-02-05', repeat: 'month', skips: [] };
  const db = store(pay, tx('expense', 120, '2027-03-05', { id: 'paid:r:2027-03-05', payId: 'r' }));
  assert.deepEqual(F.monthPayments(db, T).map((p) => [p.day, !!p.tx, p.amount]), [['2027-02-05', false, 100], ['2027-03-05', true, 120]]);
  pay.skips = ['2027-02-05'];
  assert.equal(F.monthPayments(db, T).length, 1);
  assert.equal(F.payments(db, '2027-04-01', '2027-06-30').length, 3);
  pay.until = '2027-04-30';
  assert.equal(F.payments(db, '2027-04-01', '2027-06-30').length, 1);
});
test('платёж по долгу останавливается, когда долг закрыт', () => {
  const db = store({ id: 'd', type: 'debt', dir: 'owe', total: 250 }, { id: 'r', type: 'pay', kind: 'expense', title: 'r', amount: 100, date: '2027-03-15', repeat: 'month', debtId: 'd' });
  assert.deepEqual(F.payments(db, T, '2027-12-31').map((p) => p.amount), [100, 100, 50]);
});
test('прогноз до конца месяца', () => {
  const db = store({ id: 'setting:money', type: 'setting', offset: 1000, daily: 10 },
    { id: 'a', type: 'pay', kind: 'expense', title: 'a', amount: 1200, date: '2027-03-15', repeat: 'month' },
    { id: 'b', type: 'pay', kind: 'income', title: 'b', amount: 2000, date: '2027-03-25', repeat: 'month' },
    { id: 'd', type: 'debt', dir: 'owe', total: 100, due: '2027-03-30' }, { id: 'e', type: 'debt', dir: 'owe', total: 999, due: '2027-04-30' }, tx('expense', 40, '2027-03-28'));
  const f = F.forecast(db, T);
  assert.deepEqual([f.total, f.income, f.expense, f.left, f.usualSum], [1000 + 2000 - 1200 - 100 - 40 - 210, 2000, 1340, 21, 210]);
  assert.deepEqual(f.low, { day: '2027-03-15', sum: 1000 - 50 - 1200 });
});
test('обычные траты: среднее только после недели записей', () => {
  const few = store(tx('expense', 70, '2027-03-08'));
  assert.equal(F.usualPerDay(few, T).perDay, null);
  const db = store(tx('expense', 700, '2027-03-01'), tx('expense', 300), tx('expense', 9999, T, { payId: 'r' }));
  assert.equal(F.usualPerDay(db, T).perDay, 100);
});
test('рассрочка', () => {
  assert.deepEqual(F.instalment({ price: 15e6, down: 0, months: 12, markup: 0 }).monthly, 1250000);
  assert.deepEqual(F.instalment({ price: 1000000, down: 200000, months: 10, markup: 15 }), { rest: 800000, total: 920000, months: 10, monthly: 92000, over: 120000, full: 1120000 });
  assert.equal(F.instalment({ price: 100, down: 100, months: 3 }), null);
});
