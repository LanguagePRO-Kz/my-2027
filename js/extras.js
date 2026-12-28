// Темы и дополнительные модули: вода, сон, фокус, колесо жизни. Модули выключены, пока их не включат.
import * as M from './model.js';
import { byId, save, newId } from './db.js';

export const THEMES = { red: ['Красная', '#0b0607'], blue: ['Синяя', '#060910'], emerald: ['Изумрудная', '#050b09'] };
export const MODULES = { water: ['Вода', 'стаканы за день'], sleep: ['Сон', 'сколько спал и среднее за неделю'], focus: ['Фокус', 'таймер на одно дело'], wheel: ['Колесо жизни', 'оценка восьми сфер раз в месяц, живёт в «Обзоре»'] };
export const AREAS = ['Здоровье', 'Семья', 'Друзья', 'Дело', 'Деньги', 'Развитие', 'Отдых', 'Душа'];
const KEY = 'my2027-focus';

export function sleepMinutes(r) {
  if (!r?.from || !r?.to) return null;
  return (M.mins(r.to) - M.mins(r.from) + 1440) % 1440;
}
export function sleepAverage(db, today) {
  const list = [0, 1, 2, 3, 4, 5, 6].map((i) => sleepMinutes(M.live(db, `sleep:${M.addDays(today, -i)}`))).filter((x) => x);
  return list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null;
}

export function makeExtras(h) {
  const { esc, get, options, openDialog, foot, toast, fmtDate } = h;
  const now = () => h.today();
  const on = (k) => !!get(`setting:mod-${k}`)?.on;
  const hm = (m) => `${Math.floor(m / 60)} ч${m % 60 ? ` ${m % 60} мин` : ''}`;

  function applyTheme() {
    const t = THEMES[get('setting:theme')?.value] ? get('setting:theme').value : 'red';
    if (document.documentElement.dataset.theme !== t) document.documentElement.dataset.theme = t;
    document.querySelector('meta[name=theme-color]').content = THEMES[t][1];
    try { localStorage.setItem('my2027-theme', t); } catch { /* хранилище закрыто */ }
    return t;
  }
  const settingsCards = () => {
    const cur = applyTheme();
    return `<section class="card"><h2>Тема</h2><div class="row" style="margin-top:12px">${Object.entries(THEMES).map(([k, [t]]) => `<button class="btn" data-act="theme" data-id="${k}" aria-pressed="${k === cur}"><i class="swatch ${k}" aria-hidden="true"></i>${t}</button>`).join('')}</div></section>
      <section class="card"><h2>Дополнительные модули</h2>${Object.entries(MODULES).map(([k, [t, d]]) => `<label class="check"><input type="checkbox" data-act="module" data-id="${k}"${on(k) ? ' checked' : ''}><span>${t} <span class="small muted">${d}</span></span></label>`).join('')}</section>`;
  };

  /* ---------- вода и сон ---------- */
  function waterCard() {
    const n = get(`water:${now()}`)?.n || 0;
    const goal = get('setting:mod-water')?.goal || 8;
    return `<section class="card"><div class="head"><h2>Вода</h2><span class="muted num">${n} из ${goal}</span></div><div class="glasses" aria-hidden="true">${Array.from({ length: Math.max(goal, n) }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div>
      <div class="row"><button class="btn slim main" data-act="water" data-n="1">+ Стакан</button><button class="btn slim" data-act="water" data-n="-1"${n ? '' : ' disabled'}>Убрать</button><button class="btn slim plain" data-act="waterGoal">Норма</button></div></section>`;
  }
  function sleepCard() {
    const r = get(`sleep:${now()}`);
    const m = sleepMinutes(r);
    const avg = sleepAverage(byId, now());
    return `<section class="card"><div class="head"><h2>Сон</h2><span class="muted small">${avg ? `в среднем ${hm(avg)}` : 'прошлая ночь'}</span></div>${m ? `<p class="sum num">${hm(m)}</p>` : ''}
      <form class="sleepf" data-form="sleep"><label class="f">Лёг<input id="sleep-from" data-keep type="time" name="from" required value="${esc(r?.from)}"></label><label class="f">Встал<input id="sleep-to" data-keep type="time" name="to" required value="${esc(r?.to)}"></label><button class="btn">Записать</button></form></section>`;
  }

  /* ---------- фокус ---------- */
  const timer = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function focusCard() {
    const t = timer();
    const total = M.ofType(byId, 'session').filter((s) => s.day === now()).reduce((a, s) => a + (s.min || 0), 0);
    const head = `<div class="head"><h2>Фокус</h2><span class="muted small">${total ? `сегодня ${total} мин` : 'одно дело за раз'}</span></div>`;
    if (t) return `<section class="card">${head}<p class="muted">${esc(get(t.taskId)?.title || 'Работаю')}</p><p class="sum num" id="focus-left">${clock(t.end - Date.now())}</p><button class="btn slim" data-act="focusStop">Остановить</button></section>`;
    const tasks = M.rankTasks(byId, now()).slice(0, 12);
    return `<section class="card">${head}<label class="f">Дело<select id="focus-task" data-keep>${options([['', 'Без дела'], ...tasks.map((x) => [x.id, x.title])], tasks[0]?.id || '')}</select></label>
      <div class="row" style="margin-top:12px">${[15, 25, 50].map((n) => `<button class="btn slim ${n === 25 ? 'main' : ''}" data-act="focusStart" data-n="${n}">${n} минут</button>`).join('')}</div></section>`;
  }
  let finishing = false;
  async function tick() {
    const t = timer();
    if (!t || finishing) return;
    if (t.end > Date.now()) { const el = document.getElementById('focus-left'); if (el) el.textContent = clock(t.end - Date.now()); return; }
    finishing = true;
    localStorage.removeItem(KEY);
    // Время окончания, а не время, когда вернулись к планеру.
    await save({ id: t.id, type: 'session', day: M.dayKey(new Date(t.end)), min: t.min, taskId: t.taskId || null });
    finishing = false;
    toast(`Готово, ${t.min} минут. Отдохни пять минут`);
  }
  setInterval(() => { if (on('focus')) tick(); }, 1000);

  /* ---------- колесо жизни ---------- */
  function wheelCard() {
    if (!on('wheel')) return '';
    const month = now().slice(0, 7);
    const cur = get(`wheel:${month}`)?.v;
    const prev = get(`wheel:${M.addMonths(now(), -1).slice(0, 7)}`)?.v;
    const pt = (i, r) => { const a = (i / AREAS.length) * 2 * Math.PI - Math.PI / 2; return [150 + r * Math.cos(a), 130 + r * Math.sin(a)]; };
    const shape = (v) => AREAS.map((_, i) => pt(i, (v[i] || 0) * 9).map((x) => x.toFixed(1)).join(',')).join(' ');
    const low = cur && AREAS[cur.indexOf(Math.min(...cur))];
    return `<section class="card"><div class="head"><h2>Колесо жизни</h2><button class="btn slim" data-act="wheel">${cur ? 'Изменить' : 'Оценить'}</button></div>
      ${cur || prev ? `<svg class="wheel" viewBox="0 0 300 262" role="img" aria-label="${AREAS.map((a, i) => `${a} ${(cur || prev)[i]}`).join(', ')}">${[3, 6, 10].map((r) => `<polygon class="net" points="${AREAS.map((_, i) => pt(i, r * 9).join(',')).join(' ')}"/>`).join('')}${prev ? `<polygon class="was" points="${shape(prev)}"/>` : ''}${cur ? `<polygon class="is" points="${shape(cur)}"/>` : ''}
        ${AREAS.map((a, i) => { const [x, y] = pt(i, 106); return `<text x="${x.toFixed(0)}" y="${(y + 4).toFixed(0)}" text-anchor="${Math.abs(x - 150) < 9 ? 'middle' : x > 150 ? 'start' : 'end'}">${a}</text>`; }).join('')}</svg>
        <p class="small muted">${cur ? `Слабее всего сейчас: ${low}.` : `Оценки за ${fmtDate(month + '-01', { month: 'long' })} ещё нет.`}${prev ? ' Пунктир: прошлый месяц.' : ''}</p>` : '<p class="empty">Раз в месяц оцени восемь сфер от 1 до 10. Станет видно, где провал.</p>'}</section>`;
  }

  return {
    applyTheme, settingsCards, wheelCard,
    todayCards: () => `${on('focus') ? focusCard() : ''}${on('water') ? waterCard() : ''}${on('sleep') ? sleepCard() : ''}`,
    forms: {
      sleep: async (f) => {
        if (f.from.value === f.to.value) { toast('Время совпадает, проверь ещё раз'); return; }
        await save({ id: `sleep:${now()}`, type: 'sleep', day: now(), from: f.from.value, to: f.to.value });
        toast('Записано');
      },
    },
    changes: { module: (el) => save({ id: `setting:mod-${el.dataset.id}`, type: 'setting', on: el.checked }) },
    actions: {
      theme: (el) => save({ id: 'setting:theme', type: 'setting', value: el.dataset.id }),
      water: (el) => save({ id: `water:${now()}`, type: 'water', day: now(), n: Math.max(0, (get(`water:${now()}`)?.n || 0) + Number(el.dataset.n)) }),
      waterGoal: () => openDialog(`<h2 id="dlg-title">Сколько стаканов в день</h2><div class="form"><label class="f">Стаканов<input type="number" name="n" min="1" max="20" required value="${get('setting:mod-water')?.goal || 8}"></label>${foot('Сохранить')}</div>`,
        async (f) => { await save({ id: 'setting:mod-water', type: 'setting', goal: Number(f.get('n')) }); return true; }),
      focusStart: (el) => {
        const min = Number(el.dataset.n);
        localStorage.setItem(KEY, JSON.stringify({ id: newId(), min, end: Date.now() + min * 60000, taskId: document.getElementById('focus-task').value || null }));
        h.render();
      },
      focusStop: () => { localStorage.removeItem(KEY); h.render(); toast('Остановлено, это время не записано'); },
      wheel: () => {
        const id = `wheel:${now().slice(0, 7)}`;
        const v = get(id)?.v || get(`wheel:${M.addMonths(now(), -1).slice(0, 7)}`)?.v || AREAS.map(() => 5);
        openDialog(`<h2 id="dlg-title">Колесо жизни</h2><div class="form"><p class="muted">Насколько ты доволен каждой сферой сейчас, от 1 до 10.</p>${AREAS.map((a, i) => `<label class="slide"><span>${a}</span><input type="range" name="a${i}" min="1" max="10" value="${v[i]}"><output class="num">${v[i]}</output></label>`).join('')}${foot('Сохранить')}</div>`,
          async (f) => { await save({ id, type: 'wheel', month: now().slice(0, 7), v: AREAS.map((_, i) => Number(f.get(`a${i}`))) }); return true; });
      },
    },
  };
}
document.addEventListener('input', (e) => { if (e.target.type === 'range') e.target.nextElementSibling.textContent = e.target.value; });
