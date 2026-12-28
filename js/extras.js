// Темы и дополнительные модули: вода, сон, фокус, колесо баланса. Колесо включено сразу, остальное включают в настройках.
import * as M from './model.js';
import { byId, save, newId } from './db.js';

export const THEMES = { light: ['Светлая', '#f4f6fd'], red: ['Красная', '#0b0607'], blue: ['Синяя', '#060910'], emerald: ['Изумрудная', '#050b09'] };
export const MODULES = { water: ['Вода', 'стаканы за день'], sleep: ['Сон', 'сколько спал и среднее за неделю'], focus: ['Фокус', 'таймер на одно дело'], wheel: ['Колесо баланса', 'восемь сфер от 0 до 10, стоит в «Обзоре»'] };
export const AREAS = ['Здоровье', 'Семья', 'Окружение', 'Дело', 'Деньги', 'Развитие', 'Отдых', 'Душа'];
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
  const on = (k) => get(`setting:mod-${k}`)?.on ?? k === 'wheel';
  const hm = (m) => `${Math.floor(m / 60)} ч${m % 60 ? ` ${m % 60} мин` : ''}`;

  function applyTheme() {
    const t = THEMES[get('setting:look')?.value] ? get('setting:look').value : 'light';
    if (document.documentElement.dataset.theme !== t) document.documentElement.dataset.theme = t;
    document.querySelector('meta[name=theme-color]').content = THEMES[t][1];
    try { localStorage.setItem('my2027-look', t); } catch { /* хранилище закрыто */ }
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
    return `<section class="card sec s2"><div class="head"><h2>Вода</h2><span class="muted num">${n} из ${goal}</span></div><div class="glasses" aria-hidden="true">${Array.from({ length: Math.max(goal, n) }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div>
      <div class="row"><button class="btn slim main" data-act="water" data-n="1">+ Стакан</button><button class="btn slim" data-act="water" data-n="-1"${n ? '' : ' disabled'}>Убрать</button><button class="btn slim plain" data-act="waterGoal">Норма</button></div></section>`;
  }
  function sleepCard() {
    const r = get(`sleep:${now()}`);
    const m = sleepMinutes(r);
    const avg = sleepAverage(byId, now());
    return `<section class="card sec s4"><div class="head"><h2>Сон</h2><span class="muted small">${avg ? `в среднем ${hm(avg)}` : 'прошлая ночь'}</span></div>${m ? `<p class="sum num">${hm(m)}</p>` : ''}
      <form class="sleepf" data-form="sleep"><label class="f">Лёг<input id="sleep-from" data-keep type="time" name="from" required value="${esc(r?.from)}"></label><label class="f">Встал<input id="sleep-to" data-keep type="time" name="to" required value="${esc(r?.to)}"></label><button class="btn">Записать</button></form></section>`;
  }

  /* ---------- фокус ---------- */
  const timer = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };
  const clock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  function focusCard() {
    const t = timer();
    const total = M.ofType(byId, 'session').filter((s) => s.day === now()).reduce((a, s) => a + (s.min || 0), 0);
    const head = `<div class="head"><h2>Фокус</h2><span class="muted small">${total ? `сегодня ${total} мин` : 'одно дело за раз'}</span></div>`;
    if (t) return `<section class="card sec s1">${head}<p class="muted">${esc(get(t.taskId)?.title || 'Работаю')}</p><p class="sum num" id="focus-left">${clock(t.end - Date.now())}</p><button class="btn slim" data-act="focusStop">Остановить</button></section>`;
    const tasks = M.rankTasks(byId, now()).slice(0, 12);
    return `<section class="card sec s1">${head}<label class="f">Дело<select id="focus-task" data-keep>${options([['', 'Без дела'], ...tasks.map((x) => [x.id, x.title])], tasks[0]?.id || '')}</select></label>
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

  /* ---------- колесо баланса ---------- */
  // Середина (230,170). Ноль стоит на расстоянии HUB, каждая единица отодвигает край на STEP.
  const HUB = 44; const STEP = 8.6; const W = 460; const H = 340;
  const WC = ['#3d5af1', '#d9488f', '#8b4fe0', '#d9701a', '#1a9a5e', '#1290ae', '#b98a0a', '#b04fc9'];
  const wheelId = () => `wheel:${now().slice(0, 7)}`;
  const angle = (i) => (i / AREAS.length) * 2 * Math.PI - Math.PI / 2;
  const at = (a, r) => [W / 2 + r * Math.cos(a), H / 2 + r * Math.sin(a)];
  const far = (v) => HUB + (v || 0) * STEP;
  const half = Math.PI / AREAS.length;
  const p2 = (a, r) => at(a, r).map((x) => x.toFixed(1)).join(' ');
  const slice = (i, v) => { const a = angle(i); const r = far(v); return `M${p2(a - half, HUB)}L${p2(a - half, r)}A${r} ${r} 0 0 1 ${p2(a + half, r)}L${p2(a + half, HUB)}A${HUB} ${HUB} 0 0 0 ${p2(a - half, HUB)}Z`; };
  const arc = (i, v) => { const a = angle(i); const r = far(v); return `M${p2(a - half, r)}A${r} ${r} 0 0 1 ${p2(a + half, r)}`; };
  const rated = (v) => v.filter((x) => x != null);
  const mean = (v) => { const l = rated(v); return l.length ? (l.reduce((a, b) => a + b, 0) / l.length).toFixed(1).replace('.', ',') : '–'; };
  const wheelNow = () => AREAS.map((_, i) => get(wheelId())?.v?.[i] ?? null);
  const weak = (v) => { const l = rated(v); return l.length ? AREAS[v.indexOf(Math.min(...l))] : ''; };
  const place = (i, v) => { const [x, y] = at(angle(i), far(v)); return `left:${(x / W * 100).toFixed(2)}%;top:${(y / H * 100).toFixed(2)}%`; };

  function wheelCard() {
    if (!on('wheel')) return '';
    const v = wheelNow();
    const prev = get(`wheel:${M.addMonths(now(), -1).slice(0, 7)}`)?.v;
    const n = rated(v).length;
    return `<section class="card sec s4" id="wheel"><div class="head"><h2>Колесо баланса</h2><span class="muted small">${fmtDate(now(), { month: 'long' })}</span></div>
      <p class="small muted">${n ? `Слабее всего: <b>${weak(v)}</b>. ` : ''}Тяни кружок от середины к краю или впиши число от 0 до 10.${prev ? ' Пунктир: прошлый месяц.' : ''}</p>
      <div class="bwheel"><svg viewBox="0 0 ${W} ${H}" aria-hidden="true">${[2, 4, 6, 8, 10].map((r) => `<circle class="net" cx="${W / 2}" cy="${H / 2}" r="${far(r)}"/>`).join('')}
        ${AREAS.map((_, i) => `<path class="net" d="M${p2(angle(i) + half, HUB)}L${p2(angle(i) + half, far(10))}"/>`).join('')}
        ${AREAS.map((_, i) => `<path class="part" data-i="${i}" fill="${WC[i]}" d="${slice(i, v[i])}"/>`).join('')}
        ${prev ? AREAS.map((_, i) => (prev[i] == null ? '' : `<path class="was" d="${arc(i, prev[i])}"/>`)).join('') : ''}
        <circle class="hub" cx="${W / 2}" cy="${H / 2}" r="${HUB - 14}"/><text class="mean" x="${W / 2}" y="${H / 2 + 8}" text-anchor="middle">${mean(v)}</text>
        ${AREAS.map((a, i) => { const [x, y] = at(angle(i), 154); return `<text x="${x.toFixed(0)}" y="${(y + 5).toFixed(0)}" text-anchor="${Math.abs(x - W / 2) < 9 ? 'middle' : x > W / 2 ? 'start' : 'end'}">${a}</text>`; }).join('')}</svg>
        ${AREAS.map((a, i) => `<span class="knob num" data-i="${i}" style="--k:${WC[i]};${place(i, v[i])}" aria-hidden="true">${v[i] ?? ''}</span>`).join('')}</div>
      <div class="rates">${AREAS.map((a, i) => `<label><i style="background:${WC[i]}" aria-hidden="true"></i><span>${a}</span><input id="rate-${i}" class="num" type="number" inputmode="numeric" min="0" max="10" step="1" data-act="rate" data-i="${i}" value="${v[i] ?? ''}" placeholder="–"></label>`).join('')}</div></section>`;
  }
  // Короткая строка для «Сегодня», ведёт к колесу.
  function wheelLine() {
    if (!on('wheel')) return '';
    const v = wheelNow();
    const n = rated(v).length;
    return `<button class="goal-line" data-act="goWheel"><svg class="mini" viewBox="${W / 2 - 132} ${H / 2 - 132} 264 264" aria-hidden="true"><circle class="net" cx="${W / 2}" cy="${H / 2}" r="${far(10)}"/>${AREAS.map((_, i) => `<path fill="${WC[i]}" d="${slice(i, v[i])}"/>`).join('')}</svg><span><b>Колесо баланса</b><br><span class="small muted">${n ? `в среднем ${mean(v)}, слабее всего: ${weak(v)}` : 'оцени восемь сфер'}</span></span></button>`;
  }
  const saveRate = (i, n) => { const v = wheelNow(); v[i] = n; return save({ id: wheelId(), type: 'wheel', month: now().slice(0, 7), v }); };

  let drag = null;
  const point = (e, box) => { const r = box.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * W - W / 2, (e.clientY - r.top) / r.height * H - H / 2]; };
  const clamp = (n) => Math.max(0, Math.min(10, Math.round(n)));
  const rateAt = (e) => { const [x, y] = point(e, drag.box); const a = angle(drag.i); return clamp((x * Math.cos(a) + y * Math.sin(a) - HUB) / STEP); };
  function paint(n) {
    drag.n = n;
    const v = wheelNow(); v[drag.i] = n;
    const q = (s) => drag.box.querySelector(s);
    q(`.part[data-i="${drag.i}"]`).setAttribute('d', slice(drag.i, n));
    const k = q(`.knob[data-i="${drag.i}"]`);
    k.textContent = n;
    k.style.cssText = `--k:${WC[drag.i]};${place(drag.i, n)}`;
    q('.mean').textContent = mean(v);
    document.getElementById(`rate-${drag.i}`).value = n;
  }
  document.addEventListener('pointerdown', (e) => {
    const box = e.target.closest?.('.bwheel');
    if (!box || drag || !e.isPrimary || e.button) return;
    const [x, y] = point(e, box);
    const d = Math.hypot(x, y);
    if (d < HUB - 16 || d > far(10) + 14) return;
    const i = Math.round((Math.atan2(y, x) + Math.PI / 2) / (2 * half) + AREAS.length) % AREAS.length;
    // Пальцем тянем только за кружок, чтобы страница листалась. Касание сектора ставит оценку.
    const tap = e.pointerType !== 'mouse' && !e.target.closest('.knob');
    drag = { box, i, tap, x: e.clientX, y: e.clientY, n: null };
    h.hold(true);
    if (!tap) { e.preventDefault(); box.classList.add('on'); paint(rateAt(e)); }
  });
  document.addEventListener('pointermove', (e) => { if (drag && !drag.tap && e.isPrimary) paint(rateAt(e)); });
  const drop = async (e) => {
    if (!drag || !e.isPrimary) return;
    if (drag.tap && e.type === 'pointerup' && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 9) paint(rateAt(e));
    const { i, n, box } = drag;
    drag = null;
    box.classList.remove('on');
    h.hold(false);
    if (n === null) return;
    if (e.type === 'pointerup') await saveRate(i, n); else h.render();
  };
  document.addEventListener('pointerup', drop);
  document.addEventListener('pointercancel', drop);

  return {
    applyTheme, settingsCards, wheelCard, wheelLine,
    todayCards: () => `${on('focus') ? focusCard() : ''}${on('water') ? waterCard() : ''}${on('sleep') ? sleepCard() : ''}`,
    forms: {
      sleep: async (f) => {
        if (f.from.value === f.to.value) { toast('Время совпадает, проверь ещё раз'); return; }
        await save({ id: `sleep:${now()}`, type: 'sleep', day: now(), from: f.from.value, to: f.to.value });
        toast('Записано');
      },
    },
    changes: {
      rate: (el) => {
        if (el.value === '') { toast('Впиши число от 0 до 10'); h.render(); return null; }
        return saveRate(Number(el.dataset.i), clamp(Number(el.value)));
      },
      module: (el) => save({ id: `setting:mod-${el.dataset.id}`, type: 'setting', on: el.checked }),
    },
    actions: {
      theme: (el) => save({ id: 'setting:look', type: 'setting', value: el.dataset.id }),
      water: (el) => save({ id: `water:${now()}`, type: 'water', day: now(), n: Math.max(0, (get(`water:${now()}`)?.n || 0) + Number(el.dataset.n)) }),
      waterGoal: () => openDialog(`<h2 id="dlg-title">Сколько стаканов в день</h2><div class="form"><label class="f">Стаканов<input type="number" name="n" min="1" max="20" required value="${get('setting:mod-water')?.goal || 8}"></label>${foot('Сохранить')}</div>`,
        async (f) => { await save({ id: 'setting:mod-water', type: 'setting', goal: Number(f.get('n')) }); return true; }),
      focusStart: (el) => {
        const min = Number(el.dataset.n);
        localStorage.setItem(KEY, JSON.stringify({ id: newId(), min, end: Date.now() + min * 60000, taskId: document.getElementById('focus-task').value || null }));
        h.render();
      },
      focusStop: () => { localStorage.removeItem(KEY); h.render(); toast('Остановлено, это время не записано'); },
      goWheel: () => { location.hash = 'overview'; setTimeout(() => document.getElementById('wheel')?.scrollIntoView({ block: 'start' }), 60); },
    },
  };
}
