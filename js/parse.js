// Быстрый ввод: разбор русской строки в дело, привычку, деньги или цель. Без ИИ и интернета.
import { addDays, dayKey, toDate } from './model.js';

const MONTHS = ['январ', 'феврал', 'март', 'апрел', 'ма[йя]', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр'];
const WEEKDAYS = ['воскресень[ею]', 'понедельник[у]?', 'вторник[у]?', 'сред[уеы]', 'четверг[у]?', 'пятниц[уые]', 'суббот[уые]'];
const L = '(?<![\\p{L}\\d])';
const R = '(?![\\p{L}\\d])';
const re = (s) => new RegExp(L + s + R, 'iu');

const valid = (y, m, d) => {
  const key = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return m >= 1 && m <= 12 && d >= 1 && dayKey(toDate(key)) === key ? key : null;
};
function nearest(m, d, y, today) {
  if (y) return valid(y < 100 ? 2000 + y : y, m, d);
  const year = Number(today.slice(0, 4));
  const key = valid(year, m, d);
  return key && key >= today ? key : valid(year + 1, m, d);
}

function takeDate(text, today) {
  const cut = (m) => text.replace(m[0], ' ');
  let m;
  const words = [['послезавтра', 2], ['завтра', 1], ['сегодня', 0]];
  for (const [w, n] of words) if ((m = text.match(re(`(?:(?:до|на)\\s+)?${w}`)))) return [cut(m), addDays(today, n)];
  if ((m = text.match(re('через\\s+(?:(\\d{1,3})\\s+)?(день|дня|дней|недел[юиь]|месяц(?:а|ев)?)')))) {
    const n = Number(m[1] || 1);
    if (m[2].toLowerCase().startsWith('месяц')) {
      const d = toDate(today);
      const day = d.getDate();
      d.setDate(1);
      d.setMonth(d.getMonth() + n);
      d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
      return [cut(m), dayKey(d)];
    }
    return [cut(m), addDays(today, /^нед/i.test(m[2]) ? n * 7 : n)];
  }
  for (let i = 0; i < 12; i++) {
    m = text.match(re(`(?:(?:до|к|на)\\s+)?(\\d{1,2})(?:-?го)?\\s+${MONTHS[i]}\\p{L}*(?:\\s+(20\\d\\d)(?:\\s*(?:года|г\\.?))?)?`));
    if (m) {
      const key = nearest(i + 1, Number(m[1]), Number(m[2]) || 0, today);
      if (key) return [cut(m), key];
    }
  }
  if ((m = text.match(re('(?:(?:до|к|на)\\s+)?(\\d{1,2})\\.(\\d{2})(?:\\.(\\d{4}|\\d{2}))?')))) {
    const key = nearest(Number(m[2]), Number(m[1]), Number(m[3]) || 0, today);
    if (key) return [cut(m), key];
  }
  for (let i = 0; i < 7; i++) {
    m = text.match(re(`(?:в|во|до|к|на)\\s+(?:эт[уо]т?\\s+|следующ\\p{L}+\\s+)?${WEEKDAYS[i]}`));
    if (m) {
      const diff = (i - toDate(today).getDay() + 7) % 7 || 7;
      return [cut(m), addDays(today, diff)];
    }
  }
  return [text, null];
}

function takeTime(text) {
  let m = text.match(re('(?:в\\s+|к\\s+)?([01]?\\d|2[0-3]):([0-5]\\d)'));
  if (m) return [text.replace(m[0], ' '), `${m[1].padStart(2, '0')}:${m[2]}`];
  m = text.match(re('в\\s+([01]?\\d|2[0-3])\\s*(?:час(?:а|ов)?\\s*)?(утра|дня|вечера|ночи)'))
    || text.match(re('в\\s+([01]?\\d|2[0-3])(?:\\s*час(?:а|ов)?)?(?!\\s*(?:\\p{L}|\\d))'))
    || text.match(re('в\\s+([01]?\\d|2[0-3])\\s*час(?:а|ов)?'));
  if (!m) return [text, null];
  let h = Number(m[1]);
  const part = (m[2] || '').toLowerCase();
  if ((part === 'дня' || part === 'вечера') && h < 12) h += 12;
  if (part === 'ночи' && h === 12) h = 0;
  return [text.replace(m[0], ' '), `${String(h).padStart(2, '0')}:00`];
}

const NUMBER = '(\\d{1,3}(?:[ \\u00a0]\\d{3})+|\\d+)(?:[.,](\\d+))?\\s*(?:(млн|миллион\\p{L}*|тыс\\p{L}*|к|k)(?!\\p{L})\\.?)?';
export function readNumber(m) {
  const base = Number(m[1].replace(/\D/g, '') + (m[2] ? `.${m[2]}` : ''));
  const unit = (m[3] || '').toLowerCase();
  return Math.round(base * (/^(млн|милл)/.test(unit) ? 1e6 : /^(тыс|к$|k$)/.test(unit) ? 1e3 : 1) * 100) / 100;
}

const tidy = (s) => {
  const t = s.replace(/\s+/g, ' ').replace(/^[\s,.;:–-]+|[\s,;:–-]+$/g, '');
  return t.charAt(0).toUpperCase() + t.slice(1);
};

export function parseLine(raw, today) {
  const line = raw.trim();
  if (!line) return null;
  let m;

  if ((m = line.match(/^(?:новая\s+)?цель\s*[:–-]\s*(.+)$/iu))) {
    const [rest, due] = takeDate(m[1], today);
    const item = { kind: 'goal', title: tidy(rest), due };
    const n = rest.match(new RegExp(`${L}${NUMBER}\\s*(\\p{L}+|₸|%)?`, 'iu'));
    if (n) { item.target = readNumber(n); item.unit = n[4] || ''; }
    return item;
  }

  if ((m = line.match(/^(потратил[аи]?|трата|расход|заплатил[аи]?|получил[аи]?|заработал[аи]?|доход|пришло)(?![\p{L}])[\s:]*(.*)$/iu))) {
    const [rest, date] = takeDate(m[2], today);
    const n = rest.match(new RegExp(`${L}${NUMBER}(?![\\p{L}\\d])\\s*(?:₸|тг|тенге)?`, 'iu'));
    if (n) {
      const income = /^(получ|зараб|доход|приш)/i.test(m[1]);
      const title = tidy(rest.replace(n[0], ' ').replace(/^\s*на\s+/iu, ''));
      return { kind: income ? 'income' : 'expense', amount: readNumber(n), title: title || (income ? 'Доход' : 'Расход'), due: date && date <= today ? date : today };
    }
  }

  if ((m = line.match(/^событие\s*[:–-]\s*(.+)$/iu))) {
    const [noDate, day] = takeDate(m[1], today);
    const [rest, time] = takeTime(noDate);
    return { kind: 'event', title: tidy(rest) || tidy(m[1]), due: day || today, time };
  }
  for (let i = 0; i < 7; i++) {
    if ((m = line.match(re(`(?:кажд(?:ый|ую|ое)|по)\\s+(?:${WEEKDAYS[i]}|${['воскресеньям', 'понедельникам', 'вторникам', 'средам', 'четвергам', 'пятницам', 'субботам'][i]})`)))) {
      const [rest, time] = takeTime(line.replace(m[0], ' '));
      return { kind: 'task', title: tidy(rest) || tidy(line), due: addDays(today, (i - toDate(today).getDay() + 7) % 7), time, repeat: 'week' };
    }
  }
  if ((m = line.match(re('каждый месяц|ежемесячно')))) {
    const [noDate, day] = takeDate(line.replace(m[0], ' '), today);
    const [rest, time] = takeTime(noDate);
    return { kind: 'task', title: tidy(rest) || tidy(line), due: day || today, time, repeat: 'month' };
  }

  const weekly = line.match(re('(\\d|раз|два раза|три раза)(?:\\s+раза?)?\\s+в\\s+неделю'));
  const daily = line.match(re('(?:каждый день|ежедневно|каждое утро|каждый вечер|каждую ночь)'));
  if (weekly || daily) {
    const words = { раз: 1, 'два раза': 2, 'три раза': 3 };
    const per = weekly ? Math.min(7, Math.max(1, Number(weekly[1]) || words[weekly[1].toLowerCase()])) : 0;
    const text = line.replace((weekly || daily)[0], ' ');
    const [rest, time] = takeTime(text);
    return { kind: 'habit', title: tidy(rest) || tidy(line), perWeek: per === 7 ? 0 : per, time };
  }

  const [noDate, due] = takeDate(line, today);
  const [rest, time] = takeTime(noDate);
  return { kind: 'task', title: tidy(rest) || tidy(line), due: due || (time ? today : null), time };
}

export const parseLines = (text, today) => text.split('\n').map((l) => parseLine(l, today)).filter(Boolean);
