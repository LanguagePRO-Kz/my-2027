// Подъём за год: одно число из всех целей. Главные цели весят больше всего.
import * as M from './model.js';

export const WEIGHTS = { main: 75, other: 15, daily: 10 };
const FROM = '2026-12-28'; // последняя неделя перед 2027 тоже в зачёт
const TO = '2027-12-31';
// Ежедневная часть закрывается полностью, если в среднем сделано 70%: на отдых и болезни есть запас.
const ENOUGH = 0.7;

const memo = new WeakMap(); // год дней считаем заново, только если записи изменились
export function dailyShare(byId, today) {
  let mark = 0;
  byId.forEach((r) => { mark += r.updatedAt || 0; });
  const key = `${today} ${byId.size} ${mark}`;
  if (memo.get(byId)?.key !== key) memo.set(byId, { key, value: countDays(byId, today) });
  return memo.get(byId).value;
}
function countDays(byId, today) {
  const last = today < TO ? today : TO;
  let sum = 0;
  for (let d = FROM; d <= last; d = M.addDays(d, 1)) { const p = M.dayProgress(byId, d); if (p.total) sum += p.done / p.total; }
  return Math.min(1, sum / ((M.daysBetween(FROM, TO) + 1) * ENOUGH));
}

export function climbYear(byId, today) {
  const goals = M.sortGoals(M.ofType(byId, 'goal').filter((g) => g.status !== 'archived'));
  const part = (g) => ({ id: g.id, title: g.title, share: g.status === 'done' ? 1 : M.goalProgress(byId, g, today).share });
  const main = goals.filter((g) => g.main).map(part);
  const other = goals.filter((g) => !g.main).map(part);
  const mean = (a) => a.reduce((s, x) => s + x.share, 0) / a.length;
  const groups = [
    main.length && { key: 'main', w: WEIGHTS.main, share: mean(main), items: main },
    other.length && { key: 'other', w: WEIGHTS.other, share: mean(other), items: other },
    { key: 'daily', w: WEIGHTS.daily, share: dailyShare(byId, today), items: [] },
  ].filter(Boolean);
  // Если какой-то части нет, её вес делят остальные.
  const all = groups.reduce((s, g) => s + g.w, 0);
  groups.forEach((g) => { g.w /= all; });
  const share = groups.reduce((s, g) => s + g.w * g.share, 0);
  return { share: share > 1 - 1e-9 ? 1 : share, groups };
}

export const climbId = (day) => `climb:${day}`;
// Сколько прибавилось за сегодня и по месяцам. Утренняя высота каждого дня лежит в записи climb.
export function climbGains(byId, share, today) {
  const list = M.ofType(byId, 'climb').filter((r) => r.day <= today).sort((a, b) => a.day.localeCompare(b.day));
  const now = list.find((r) => r.day === today);
  const firsts = list.filter((r, i) => !i || r.day.slice(0, 7) !== list[i - 1].day.slice(0, 7));
  return { today: now ? share - now.p : 0, months: firsts.map((r, i) => ({ month: r.day.slice(0, 7), gain: (firsts[i + 1]?.p ?? share) - r.p })) };
}
// Два знака, чтобы было видно и маленький шаг. 100% только на самой вершине.
export const percent2 = (x) => `${(Math.floor(Math.abs(x) * 10000 + 1e-6) / 100).toFixed(2).replace('.', ',')}%`;
