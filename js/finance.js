// Расчёты раздела «Деньги». Только формулы, без экрана.
import { ofType, live, addDays, daysBetween, monthStart, monthEnd, occursOn } from './model.js';

export const CATS = ['Еда', 'Дом', 'Транспорт', 'Здоровье', 'Одежда', 'Учёба', 'Работа и бизнес', 'Семья', 'Отдых', 'Подписки', 'Другое'];
const val = (x) => Number(x?.amount) || 0;
const signed = (x) => (x.kind === 'income' ? val(x) : -val(x));
export const paidId = (payId, day) => `paid:${payId}:${day}`;
const settings = (byId) => live(byId, 'setting:money') || {};

// «15 000», «1,5 млн», «200 тыс» и «15.000» понимаем одинаково хорошо.
export function readMoney(v) {
  const m = String(v ?? '').trim().toLowerCase().match(/^([\d\s\u00a0.,]+)\s*(тыс\.?|тысяч[аи]?|к|k|млн\.?|миллион(?:а|ов)?)?\s*(₸|тг|тенге)?$/);
  if (!m) return null;
  let s = m[1].replace(/[\s\u00a0]/g, '');
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
  const n = Number(s.replace(',', '.'));
  if (!s || !Number.isFinite(n)) return null;
  return Math.round(n * (!m[2] ? 1 : /^(тыс|к|k)/.test(m[2]) ? 1e3 : 1e6) * 100) / 100;
}

/* ---------- остаток ---------- */
export const movesSum = (byId, today) => ofType(byId, 'tx').filter((x) => x.date <= today).reduce((s, x) => s + signed(x), 0);
export const balance = (byId, today) => (Number(settings(byId).offset) || 0) + movesSum(byId, today);
export const potSaved = (byId, pot, today) => (Number(pot.start) || 0)
  - ofType(byId, 'tx').filter((x) => x.potId === pot.id && x.date <= today).reduce((s, x) => s + signed(x), 0);
export const potsTotal = (byId, today) => ofType(byId, 'pot').reduce((s, p) => s + potSaved(byId, p, today), 0);
export const debtLeft = (byId, d) => Math.max(0, (Number(d.total) || 0) - ofType(byId, 'tx')
  .filter((x) => x.debtId === d.id && !x.open && x.kind === (d.dir === 'lent' ? 'income' : 'expense')).reduce((s, x) => s + val(x), 0));

// Доход и трата «по-настоящему»: переводы в накопления, взятые в долг и возвращённые деньги ими не считаются.
export const isFlow = (x) => !x.potId && !x.open && !(x.debtId && x.kind === 'income');

export function monthStats(byId, day, today) {
  const from = monthStart(day);
  const to = monthEnd(day);
  const list = ofType(byId, 'tx').filter((x) => x.date >= from && x.date <= to)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || 0) - (a.createdAt || 0));
  const real = list.filter((x) => isFlow(x) && x.date <= today);
  const sum = (kind) => real.filter((x) => x.kind === kind).reduce((s, x) => s + val(x), 0);
  const cats = new Map();
  real.filter((x) => x.kind === 'expense').forEach((x) => { const c = x.cat || (x.debtId ? 'Долги' : 'Без категории'); cats.set(c, (cats.get(c) || 0) + val(x)); });
  const saved = -list.filter((x) => x.potId && x.date <= today).reduce((s, x) => s + signed(x), 0);
  return { list, income: sum('income'), expense: sum('expense'), saved, cats: [...cats].sort((a, b) => b[1] - a[1]) };
}

/* ---------- регулярные платежи ---------- */
export function payments(byId, from, to) {
  const out = [];
  ofType(byId, 'pay').forEach((pay) => {
    const debt = pay.debtId ? live(byId, pay.debtId) : null;
    if (pay.debtId && !debt) return;
    let left = debt ? debtLeft(byId, debt) : Infinity;
    for (let d = pay.date > from ? pay.date : from; d <= to; d = addDays(d, 1)) {
      if (!occursOn(pay, d)) continue;
      const tx = live(byId, paidId(pay.id, d));
      if (tx) { out.push({ pay, day: d, tx, amount: val(tx) }); continue; }
      const amount = Math.min(val(pay), left);
      if (amount <= 0) continue;
      left -= amount;
      out.push({ pay, day: d, tx: null, amount });
    }
  });
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.pay.title.localeCompare(b.pay.title));
}
// Месяц целиком и то, что не оплачено за последние два.
export const monthPayments = (byId, today) => payments(byId, addDays(today, -62), monthEnd(today))
  .filter((p) => p.day >= monthStart(today) || !p.tx);

/* ---------- прогноз до конца месяца ---------- */
export function usualPerDay(byId, today) {
  const own = settings(byId).daily;
  if (own != null) return { perDay: Number(own) || 0, own: true };
  const list = ofType(byId, 'tx').filter((x) => x.kind === 'expense' && isFlow(x) && !x.payId && !x.debtId && x.date <= today);
  const first = list.reduce((m, x) => (x.date < m ? x.date : m), today);
  const span = Math.min(30, daysBetween(first, today) + 1);
  if (span < 7) return { perDay: null, own: false };
  const from = addDays(today, 1 - span);
  return { perDay: Math.round(list.filter((x) => x.date >= from).reduce((s, x) => s + val(x), 0) / span), own: false };
}
export function forecast(byId, today) {
  const end = monthEnd(today);
  const now = balance(byId, today);
  const usual = usualPerDay(byId, today);
  const left = daysBetween(today, end);
  const plan = [];
  monthPayments(byId, today).filter((p) => !p.tx).forEach((p) => plan.push({ day: p.day < today ? today : p.day, sum: p.pay.kind === 'income' ? p.amount : -p.amount }));
  ofType(byId, 'tx').filter((x) => x.date > today && x.date <= end).forEach((x) => plan.push({ day: x.date, sum: signed(x) }));
  // Долг со сроком в этом месяце, для которого не заведён регулярный платёж.
  const linked = new Set(ofType(byId, 'pay').map((p) => p.debtId));
  ofType(byId, 'debt').filter((d) => d.dir !== 'lent' && d.due && d.due <= end && !linked.has(d.id)).forEach((d) => {
    const sum = debtLeft(byId, d);
    if (sum) plan.push({ day: d.due < today ? today : d.due, sum: -sum });
  });
  const income = plan.filter((p) => p.sum > 0).reduce((s, p) => s + p.sum, 0);
  const expense = -plan.filter((p) => p.sum < 0).reduce((s, p) => s + p.sum, 0);
  let cur = now;
  let low = null;
  for (let d = today; d <= end; d = addDays(d, 1)) {
    cur += plan.filter((p) => p.day === d).reduce((s, p) => s + p.sum, 0) - (d > today ? usual.perDay || 0 : 0);
    if (cur < 0 && !low) low = { day: d, sum: cur };
  }
  return { end, now, income, expense, left, usual, usualSum: (usual.perDay || 0) * left, total: cur, low };
}

/* ---------- накопления и рассрочка ---------- */
export function potPlan(byId, pot, today) {
  const saved = potSaved(byId, pot, today);
  const target = Number(pot.target) || 0;
  const rest = Math.max(0, target - saved);
  const months = pot.due ? Math.max(1, Math.ceil(daysBetween(today, pot.due) / 30.44)) : null;
  return { saved, target, rest, percent: target ? Math.max(0, Math.min(100, rest > 0 ? Math.min(99, Math.round((saved / target) * 100)) : 100)) : 0, perMonth: rest && months ? Math.ceil(rest / months) : null };
}
// Наценка считается от суммы, которая остаётся после взноса.
export function instalment({ price, down = 0, months, markup = 0 }) {
  if (!(price > 0) || !(months >= 1) || down < 0 || markup < 0 || down >= price) return null;
  const n = Math.round(months);
  const rest = price - down;
  const total = Math.round(rest * (1 + markup / 100));
  return { rest, total, months: n, monthly: Math.ceil(total / n), over: total - rest, full: down + total };
}

/* ---------- показатели целей ---------- */
// Самая большая сумма, которая лежала в накоплениях. Отдал её на взнос, и цель назад не откатилась.
function potPeak(byId, pots, today) {
  const ids = new Set(pots.map((p) => p.id));
  const days = new Map();
  ofType(byId, 'tx').filter((x) => ids.has(x.potId) && x.date <= today).forEach((x) => days.set(x.date, (days.get(x.date) || 0) - signed(x)));
  let sum = pots.reduce((s, p) => s + (Number(p.start) || 0), 0);
  let top = sum;
  [...days].sort((a, b) => a[0].localeCompare(b[0])).forEach(([, v]) => { sum += v; top = Math.max(top, sum); });
  return top;
}
// saved: всё в накоплениях, income: лучший месячный доход, pot:id копилка, debt:id выплачено по долгу или рассрочке.
export function fromMoney(byId, src, today) {
  const [kind, id] = [src.split(':')[0], src.slice(src.indexOf(':') + 1)];
  if (kind === 'saved') return potPeak(byId, ofType(byId, 'pot'), today);
  if (kind === 'income') {
    const months = new Map();
    ofType(byId, 'tx').filter((x) => x.kind === 'income' && isFlow(x) && x.date <= today).forEach((x) => months.set(x.date.slice(0, 7), (months.get(x.date.slice(0, 7)) || 0) + val(x)));
    return Math.max(0, ...months.values());
  }
  const x = live(byId, id);
  if (!x) return null;
  return kind === 'pot' ? potPeak(byId, [x], today) : (Number(x.total) || 0) - debtLeft(byId, x);
}
// Сколько по рассрочке выйдет до конца 2027 года: платежи после него к этой горе не относятся.
export function yearDebt(byId, debtId) {
  const d = live(byId, debtId);
  if (!d) return null;
  const paid = (Number(d.total) || 0) - debtLeft(byId, d);
  return Math.round(paid + payments(byId, '2026-12-01', '2027-12-31').filter((p) => p.pay.debtId === debtId && !p.tx).reduce((s, p) => s + p.amount, 0));
}
