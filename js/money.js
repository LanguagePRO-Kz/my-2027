// Раздел «Деньги». Расчёты лежат в finance.js.
import * as M from './model.js';
import * as F from './finance.js';
import { byId, save, remove, newId } from './db.js';

export function makeMoney(h) {
  const { esc, ring, fmt, fmtDate, get, options, openDialog, foot, choose, sure, toast, cap } = h;
  const now = () => h.today();
  const st = { month: null, kind: 'expense', all: false, calc: { price: '', down: '', months: '12', markup: '0' } };
  const kzt = (n) => `${n < 0 ? '−' : ''}${fmt(Math.abs(Math.round(n)))} ₸`;
  const plus = (x) => `${x.kind === 'income' ? '+' : '−'}${kzt(Number(x.amount) || 0)}`;
  const catOptions = (v) => options([['', 'Без категории'], ...F.CATS.map((c) => [c, c])], v || '');
  const sumField = (name, label, v = '', req = true) => `<label class="f">${label}<input name="${name}" inputmode="decimal" autocomplete="off"${req ? ' required' : ''} value="${esc(v === '' || v == null ? '' : fmt(v))}"></label>`;
  // Сумма из поля. Ошибку показываем сразу, окно не закрываем.
  const readSum = (f, name, { empty = false, zero = false } = {}) => {
    const raw = String(f.get(name) || '').trim();
    if (!raw && empty) return null;
    const n = F.readMoney(raw);
    if (n === null || (!zero && n <= 0)) { toast('Напиши сумму цифрами, например 15 000 или 1,5 млн'); return undefined; }
    return n;
  };
  const del = (act, id) => `<button type="button" class="btn plain left" data-act="${act}" data-id="${esc(id)}">Удалить</button>`;

  /* ---------- окна ---------- */
  function txDialog(x, isNew) {
    const linked = x.potId || x.debtId || x.payId;
    openDialog(`<h2 id="dlg-title">${isNew ? 'Новая запись' : 'Запись'}</h2><div class="form">
      ${sumField('amount', 'Сумма, ₸', x.amount)}<label class="f">За что<input name="title" required maxlength="200" value="${esc(x.title)}"></label>
      <div class="two">${linked ? '' : `<label class="f">Что это<select name="kind">${options([['expense', 'Расход'], ['income', 'Доход']], x.kind)}</select></label>`}
      <label class="f">Дата<input type="date" name="date" required value="${esc(x.date)}"></label>
      <label class="f">Категория<select name="cat">${catOptions(x.cat)}</select></label></div>
      ${foot('Сохранить', isNew ? '' : del('delMoney', x.id))}</div>`, async (f) => {
      const amount = readSum(f, 'amount');
      if (amount === undefined || !f.get('title').trim()) return false;
      await save({ ...(isNew ? x : {}), id: x.id, amount, title: f.get('title').trim(), date: f.get('date'), cat: f.get('cat') || null, ...(!linked && { kind: f.get('kind') }) });
      return true;
    });
  }
  function payDialog(p, isNew) {
    openDialog(`<h2 id="dlg-title">${isNew ? 'Регулярный платёж' : 'Платёж'}</h2><div class="form">
      <label class="f">Название<input name="title" required maxlength="200" value="${esc(p.title)}" placeholder="Аренда, интернет, зарплата"></label>
      <div class="two">${sumField('amount', 'Сумма, ₸', p.amount)}
      ${p.debtId ? '' : `<label class="f">Что это<select name="kind">${options([['expense', 'Расход'], ['income', 'Доход']], p.kind)}</select></label>`}
      <label class="f">Ближайший платёж<input type="date" name="date" required value="${esc(p.date)}"></label>
      <label class="f">Повтор<select name="repeat">${options([['month', 'Каждый месяц'], ['week', 'Каждую неделю'], ['year', 'Каждый год']], p.repeat)}</select></label>
      <label class="f">Последний, если известен<input type="date" name="until" value="${esc(p.until)}"></label>
      <label class="f">Категория<select name="cat">${catOptions(p.cat)}</select></label></div>
      ${foot('Сохранить', isNew ? '' : del('delPay', p.id))}</div>`, async (f) => {
      const amount = readSum(f, 'amount');
      if (amount === undefined || !f.get('title').trim()) return false;
      const until = f.get('until') || null;
      if (until && until < f.get('date')) { toast('Последний платёж раньше первого'); return false; }
      await save({ ...(isNew ? p : {}), id: p.id, amount, title: f.get('title').trim(), date: f.get('date'), repeat: f.get('repeat'), until, cat: f.get('cat') || null, ...(!p.debtId && { kind: f.get('kind') }) });
      return true;
    });
  }
  const freshPay = (o = {}) => ({ id: newId(), type: 'pay', title: '', kind: 'expense', amount: null, date: now(), repeat: 'month', until: null, skips: [], cat: null, debtId: null, ...o });
  function debtDialog(d, isNew) {
    openDialog(`<h2 id="dlg-title">${isNew ? 'Новый долг' : 'Долг'}</h2><div class="form">
      ${isNew ? `<label class="f">Кто кому должен<select name="dir">${options([['owe', 'Я должен'], ['lent', 'Мне должны']], d.dir)}</select></label>` : ''}
      <label class="f">Кому, от кого или за что<input name="title" required maxlength="200" value="${esc(d.title)}"></label>
      <div class="two">${sumField('total', 'Вся сумма, ₸', d.total)}<label class="f">Вернуть до<input type="date" name="due" value="${esc(d.due)}"></label>
      ${isNew ? `${sumField('monthly', 'Платёж в месяц, если есть', d.monthly, false)}<label class="f">Первый платёж<input type="date" name="first" value="${esc(d.first || now())}"></label>` : ''}</div>
      ${isNew ? '<label class="check"><input type="checkbox" name="cash">Деньги передали сегодня: изменить остаток</label>' : ''}
      <label class="f">Заметка<textarea name="note" rows="2">${esc(d.note)}</textarea></label>
      ${foot('Сохранить', isNew ? '' : del('delDebt', d.id))}</div>`, async (f) => {
      const title = f.get('title').trim();
      const total = readSum(f, 'total');
      const monthly = isNew ? readSum(f, 'monthly', { empty: true }) : null;
      if (total === undefined || monthly === undefined || !title) return false;
      const dir = isNew ? f.get('dir') : d.dir;
      const recs = [{ ...(isNew ? { type: 'debt', date: now() } : {}), id: d.id, dir, title, total, due: f.get('due') || null, note: f.get('note').trim() }];
      const kind = dir === 'owe' ? 'expense' : 'income';
      if (monthly) recs.push(freshPay({ title, kind, amount: monthly, date: f.get('first') || now(), debtId: d.id }));
      if (isNew && f.get('cash')) recs.push({ id: newId(), type: 'tx', kind: dir === 'owe' ? 'income' : 'expense', title: `${dir === 'owe' ? 'Взято в долг' : 'Дано в долг'}: ${title}`, amount: total, date: now(), debtId: d.id, open: true });
      await save(...recs);
      return true;
    });
  }
  function potDialog(p, isNew) {
    openDialog(`<h2 id="dlg-title">${isNew ? 'Новое накопление' : 'Накопление'}</h2><div class="form">
      <label class="f">На что<input name="title" required maxlength="200" value="${esc(p.title)}"></label>
      <div class="two">${sumField('target', 'Сколько нужно, ₸', p.target)}<label class="f">К какому дню<input type="date" name="due" value="${esc(p.due)}"></label>
      ${isNew ? sumField('start', 'Уже отложено, ₸', '', false) : ''}</div>${isNew ? '<p class="small muted">«Уже отложено» не вычитается из остатка.</p>' : ''}
      ${foot('Сохранить', isNew ? '' : del('delPot', p.id))}</div>`, async (f) => {
      const target = readSum(f, 'target');
      const start = isNew ? readSum(f, 'start', { empty: true, zero: true }) : null;
      if (target === undefined || start === undefined || !f.get('title').trim()) return false;
      await save({ ...(isNew ? { type: 'pot', start: start || 0, order: Date.now() } : {}), id: p.id, title: f.get('title').trim(), target, due: f.get('due') || null });
      return true;
    });
  }
  // Одна сумма: отложить, взять обратно, внести по долгу.
  function sumDialog(title, text, value, yes, done) {
    openDialog(`<h2 id="dlg-title">${esc(title)}</h2><div class="form">${text ? `<p class="muted">${esc(text)}</p>` : ''}${sumField('amount', 'Сумма, ₸', value)}${foot(yes)}</div>`, async (f) => {
      const n = readSum(f, 'amount');
      return n === undefined ? false : done(n);
    });
  }
  const move = (o) => save({ id: newId(), type: 'tx', date: now(), cat: null, ...o });

  /* ---------- экран ---------- */
  function balanceCard() {
    const free = F.balance(byId, now());
    const pots = F.potsTotal(byId, now());
    const s = F.monthStats(byId, now(), now());
    return `<section class="card money-top"><div class="head"><h2>Остаток сейчас</h2><button class="btn slim" data-act="setBalance">Исправить</button></div>
      <p class="sum num ${free < 0 ? 'warn' : ''}">${kzt(free)}</p>${pots ? `<p class="muted">и отложено ${kzt(pots)}</p>` : ''}
      <div class="three"><p><span class="small muted">Доходы за месяц</span><b class="num ok">${kzt(s.income)}</b></p><p><span class="small muted">Расходы за месяц</span><b class="num">${kzt(s.expense)}</b></p><p><span class="small muted">Разница</span><b class="num ${s.income < s.expense ? 'warn' : ''}">${kzt(s.income - s.expense)}</b></p></div></section>`;
  }
  function forecastCard() {
    const f = F.forecast(byId, now());
    const line = (t, v) => `<p class="line"><span>${t}</span><b class="num">${v}</b></p>`;
    return `<section class="card"><div class="head"><h2>Прогноз на ${fmtDate(f.end)}</h2><button class="btn slim" data-act="setDaily">Траты в день</button></div>
      <p class="sum num ${f.total < 0 ? 'warn' : ''}">${kzt(f.total)}</p>
      ${f.low ? `<p class="warn">Денег может не хватить: ${fmtDate(f.low.day)} остаток станет ${kzt(f.low.sum)}.</p>` : ''}
      <div class="lines">${line('Сейчас', kzt(f.now))}${line('Ещё придёт по плану', f.income ? `+${kzt(f.income)}` : kzt(0))}${line('Ещё уйдёт по плану', f.expense ? `−${kzt(f.expense)}` : kzt(0))}
      ${f.usual.perDay === null ? '<p class="small muted">Обычные траты пока не учтены: нужна неделя записей. Можно указать самому кнопкой «Траты в день».</p>'
    : line(`Обычные траты: ${kzt(f.usual.perDay)} в день${f.usual.own ? '' : ', в среднем'}`, f.usualSum ? `−${kzt(f.usualSum)}` : kzt(0))}</div></section>`;
  }
  const addCard = () => `<section class="card"><div class="row" style="margin-bottom:12px"><button class="btn slim" data-act="txKind" data-id="expense" aria-pressed="${st.kind === 'expense'}">Расход</button><button class="btn slim" data-act="txKind" data-id="income" aria-pressed="${st.kind === 'income'}">Доход</button></div>
      <form class="txadd" data-form="addTx"><input id="tx-sum" data-keep name="amount" inputmode="decimal" autocomplete="off" aria-label="Сумма" placeholder="Сумма, ₸"><input id="tx-title" data-keep name="title" maxlength="200" autocomplete="off" aria-label="За что" placeholder="${st.kind === 'expense' ? 'За что' : 'От кого'}">
      <select id="tx-cat" data-keep name="cat" aria-label="Категория">${catOptions('')}</select><button class="btn main">Записать</button></form></section>`;
  function payCard() {
    const list = F.monthPayments(byId, now());
    const all = M.ofType(byId, 'pay');
    const shown = new Set(list.map((p) => p.pay.id));
    const rest = all.filter((p) => !shown.has(p.id) && (!p.until || p.until >= now()) && (!p.debtId || (get(p.debtId) && F.debtLeft(byId, get(p.debtId)) > 0)));
    return `<section class="card"><div class="head"><h2>Регулярные платежи</h2><button class="btn slim" data-act="newPay">+ Платёж</button></div>
      ${list.length ? `<ul>${list.map((p) => { const late = !p.tx && p.day < now(); return `<li class="item ${p.tx ? 'done' : ''}"><input type="checkbox" data-act="paid" data-id="${esc(p.pay.id)}" data-day="${p.day}" aria-label="${p.pay.kind === 'income' ? 'Получено' : 'Оплачено'}: ${esc(p.pay.title)}"${p.tx ? ' checked' : ''}>
        <div class="body"><button class="link" data-act="openPay" data-id="${esc(p.pay.id)}">${esc(p.pay.title)}</button><div class="meta"><span class="${late ? 'warn' : ''}">${late ? 'не отмечено, ' : ''}${fmtDate(p.day)}</span>${late ? `<button class="more" data-act="skipPay" data-id="${esc(p.pay.id)}" data-day="${p.day}">пропустить</button>` : ''}</div></div>
        <b class="num nowrap">${p.pay.kind === 'income' ? '+' : '−'}${kzt(p.amount)}</b></li>`; }).join('')}</ul>` : `<p class="empty">${all.length ? 'В этом месяце платежей нет.' : 'Добавь аренду, связь, подписки или зарплату: они попадут в прогноз.'}</p>`}
      ${rest.length ? `<p class="small muted" style="margin-top:8px">Позже: ${rest.map((p) => `<button class="more" data-act="openPay" data-id="${esc(p.id)}">${esc(p.title)}</button>`).join(', ')}</p>` : ''}</section>`;
  }
  function potCard() {
    const list = M.ofType(byId, 'pot').sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    return `<section class="card"><div class="head"><h2>Накопления</h2><button class="btn slim" data-act="newPot">+ Накопление</button></div>
      ${list.length ? `<ul>${list.map((p) => { const q = F.potPlan(byId, p, now()); return `<li class="item">${ring(q.percent)}<div class="body"><button class="link" data-act="openPot" data-id="${esc(p.id)}">${esc(p.title)}</button>
        <div class="meta"><span>${kzt(q.saved)} из ${kzt(q.target)}</span>${p.due ? `<span>до ${fmtDate(p.due)}</span>` : ''}</div>${q.perMonth ? `<p class="small">Откладывать по ${kzt(q.perMonth)} в месяц</p>` : q.rest ? '' : '<p class="small ok">Накоплено</p>'}
        <div class="tools"><button class="btn slim" data-act="potIn" data-id="${esc(p.id)}">Отложить</button>${q.saved > 0 ? `<button class="btn slim" data-act="potOut" data-id="${esc(p.id)}">Взять</button>` : ''}</div></div></li>`; }).join('')}</ul>` : '<p class="empty">Заведи копилку, и планер посчитает, сколько откладывать в месяц.</p>'}</section>`;
  }
  function debtCard() {
    const list = M.ofType(byId, 'debt').map((d) => ({ d, left: F.debtLeft(byId, d) })).sort((a, b) => (a.left === 0) - (b.left === 0) || (a.d.due || '9').localeCompare(b.d.due || '9'));
    const total = (dir) => list.filter((x) => (x.d.dir === 'lent') === (dir === 'lent')).reduce((s, x) => s + x.left, 0);
    const pay = (d) => M.ofType(byId, 'pay').find((p) => p.debtId === d.id);
    return `<section class="card"><div class="head"><h2>Долги</h2><button class="btn slim" data-act="newDebt">+ Долг</button></div>
      ${list.length ? `<p class="muted small">Я должен ${kzt(total('owe'))}${total('lent') ? `, мне должны ${kzt(total('lent'))}` : ''}</p><ul>${list.map(({ d, left }) => { const p = pay(d); const n = p && Number(p.amount) ? Math.ceil(left / p.amount) : 0; return `<li class="item ${left ? '' : 'done'}"><div class="body"><button class="link" data-act="openDebt" data-id="${esc(d.id)}">${esc(d.title)}</button>
        <div class="meta"><span>${d.dir === 'lent' ? 'мне должны' : 'я должен'}</span><span>${left ? `осталось ${kzt(left)} из ${kzt(d.total)}` : 'закрыт'}</span>${left && d.due ? `<span class="${d.due < now() ? 'warn' : ''}">до ${fmtDate(d.due)}</span>` : ''}${left && n ? `<span>ещё ${n} ${M.plural(n, 'платёж', 'платежа', 'платежей')}</span>` : ''}</div>
        ${left ? `<div class="tools"><button class="btn slim" data-act="debtPay" data-id="${esc(d.id)}">${d.dir === 'lent' ? 'Мне вернули' : 'Внести'}</button></div>` : ''}</div></li>`; }).join('')}</ul>` : '<p class="empty">Долгов нет.</p>'}</section>`;
  }
  const calcRead = () => { const c = st.calc; const n = (v) => (String(v).trim() ? F.readMoney(v) : 0); return { price: n(c.price), down: n(c.down), months: n(c.months), markup: n(c.markup) }; };
  function calcResult() {
    const v = calcRead();
    if (!String(st.calc.price).trim()) return '<p class="muted">Впиши цену, и здесь появится платёж.</p>';
    const r = Object.values(v).some((x) => x === null) ? null : F.instalment(v);
    if (!r) return '<p class="warn">Проверь числа: взнос должен быть меньше цены, а срок не меньше одного месяца.</p>';
    return `<p class="muted small">Платёж в месяц</p><p class="sum num">${kzt(r.monthly)}</p>
      <div class="lines"><p class="line"><span>Сумма в рассрочку с наценкой</span><b class="num">${kzt(r.total)}</b></p><p class="line"><span>Переплата</span><b class="num">${kzt(r.over)}</b></p><p class="line"><span>Всего вместе со взносом</span><b class="num">${kzt(r.full)}</b></p></div>
      <button class="btn slim" style="margin-top:12px" data-act="calcSave">Записать как долг</button>`;
  }
  const calcCard = () => `<section class="card"><h2>Калькулятор рассрочки</h2><div class="two" style="margin:12px 0">${[['price', 'Цена, ₸'], ['down', 'Взнос, ₸'], ['months', 'Срок, месяцев'], ['markup', 'Наценка, %']].map(([k, t]) => `<label class="f">${t}<input id="calc-${k}" data-calc="${k}" inputmode="decimal" autocomplete="off" value="${esc(st.calc[k])}"></label>`).join('')}</div>
      <div id="calc-out">${calcResult()}</div><p class="small muted" style="margin-top:10px">Наценка на весь срок, от суммы после взноса. Перед покупкой сверь платёж с договором.</p></section>`;
  function historyCard() {
    const month = st.month || M.monthStart(now());
    const s = F.monthStats(byId, month, now());
    const max = s.cats[0]?.[1] || 1;
    const list = st.all ? s.list : s.list.slice(0, 15);
    let last = '';
    return `<section class="card"><div class="head"><h2>${cap(fmtDate(month, { month: 'long', year: 'numeric' }))}</h2><div class="row"><button class="btn slim" data-act="moneyMonth" data-n="-1" aria-label="Предыдущий месяц">←</button><button class="btn slim" data-act="moneyMonth" data-n="1" aria-label="Следующий месяц">→</button></div></div>
      <p class="muted">Пришло ${kzt(s.income)}, потрачено ${kzt(s.expense)}${s.saved ? `, ${s.saved > 0 ? 'отложено' : 'взято из накоплений'} ${kzt(Math.abs(s.saved))}` : ''}</p>
      ${s.cats.length ? `<div class="bars">${s.cats.map(([c, v]) => `<div><p class="line"><span>${esc(c)}</span><b class="num">${kzt(v)}</b></p><i style="width:${Math.max(2, (v / max) * 100)}%"></i></div>`).join('')}</div>` : ''}
      ${s.list.length ? `<ul class="txs">${list.map((x) => { const d = x.date !== last ? `<li class="txday small muted">${fmtDate(x.date)}${x.date > now() ? ', в плане' : ''}</li>` : ''; last = x.date; return `${d}<li><button class="tx" data-act="openTx" data-id="${esc(x.id)}"><span>${esc(x.title)}${x.cat ? ` <span class="small muted">${esc(x.cat)}</span>` : ''}</span><b class="num nowrap ${x.kind === 'income' ? 'ok' : ''}">${plus(x)}</b></button></li>`; }).join('')}</ul>${s.list.length > list.length ? `<button class="btn slim" data-act="moneyAll">Показать все ${s.list.length}</button>` : ''}` : '<p class="empty">Записей нет.</p>'}</section>`;
  }
  const viewMoney = () => `<div class="page-head"><h1>Деньги</h1></div>
    <div class="grid"><div class="col">${balanceCard()}${addCard()}${historyCard()}</div><div class="col">${forecastCard()}${payCard()}${potCard()}${debtCard()}${calcCard()}</div></div>`;

  document.addEventListener('input', (e) => {
    const k = e.target.dataset?.calc;
    if (!k) return;
    st.calc[k] = e.target.value;
    document.getElementById('calc-out').innerHTML = calcResult();
  });

  return {
    viewMoney, kzt,
    forms: {
      addTx: async (f) => {
        const amount = readSum(new FormData(f), 'amount');
        if (amount === undefined) return;
        const title = f.title.value.trim() || f.cat.value || (st.kind === 'income' ? 'Доход' : 'Расход');
        const cat = f.cat.value || null;
        f.amount.value = ''; f.title.value = ''; f.cat.value = '';
        await move({ kind: st.kind, title, amount, cat });
      },
    },
    changes: {
      paid: async (el) => {
        const { id, day } = el.dataset;
        if (!el.checked) { await remove(F.paidId(id, day)); return; }
        const p = F.payments(byId, day, day).find((x) => x.pay.id === id && !x.tx);
        if (!p) return;
        await save({ id: F.paidId(id, day), type: 'tx', kind: p.pay.kind, title: p.pay.title, amount: p.amount, date: now(), cat: p.pay.cat || null, payId: id, debtId: p.pay.debtId || null });
        toast(`${p.pay.kind === 'income' ? 'Получено' : 'Оплачено'}: ${kzt(p.amount)}. Сумму можно поправить в записях`);
      },
    },
    actions: {
      goMoney: () => { location.hash = 'money'; },
      txKind: (el) => { st.kind = el.dataset.id; h.render(); },
      openTx: (el) => { const x = get(el.dataset.id); if (x) txDialog(x, false); },
      delMoney: async (el) => { if (await sure('Удалить запись?', 'Остаток пересчитается.', 'Удалить')) { h.closeDialog(); await remove(el.dataset.id); } },
      setBalance: () => {
        const cur = F.balance(byId, now());
        openDialog(`<h2 id="dlg-title">Сколько денег сейчас</h2><div class="form"><p class="muted">Сложи наличные и карты без накоплений. Дальше планер считает сам по записям.</p>
          <label class="f">Остаток, ₸<input name="amount" inputmode="decimal" required value="${esc(cur ? fmt(cur) : '')}"></label>${foot('Сохранить')}</div>`, async (f) => {
          const raw = f.get('amount').trim();
          const minus = /^[-−]/.test(raw);
          const n = F.readMoney(raw.replace(/^[-−]\s*/, ''));
          if (n === null) { toast('Напиши сумму цифрами, например 150 000'); return false; }
          await save({ id: 'setting:money', type: 'setting', offset: (minus ? -n : n) - F.movesSum(byId, now()) });
          return true;
        });
      },
      setDaily: () => {
        const own = get('setting:money')?.daily;
        openDialog(`<h2 id="dlg-title">Обычные траты в день</h2><div class="form"><p class="muted">Еда, проезд и мелочи, без регулярных платежей. Оставь пустым, и планер возьмёт среднее по твоим записям за 30 дней.</p>${sumField('amount', 'В день, ₸', own ?? '', false)}${foot('Сохранить')}</div>`, async (f) => {
          const n = readSum(f, 'amount', { empty: true, zero: true });
          if (n === undefined) return false;
          await save({ id: 'setting:money', type: 'setting', daily: n });
          return true;
        });
      },
      newPay: () => payDialog(freshPay(), true),
      openPay: (el) => { const p = get(el.dataset.id); if (p) payDialog(p, false); },
      skipPay: (el) => { const p = get(el.dataset.id); return save({ id: p.id, skips: [...(p.skips || []), el.dataset.day] }); },
      delPay: async (el) => { if (await sure('Удалить платёж?', 'Уже записанные оплаты останутся в истории.', 'Удалить')) { h.closeDialog(); await remove(el.dataset.id); } },
      newDebt: () => debtDialog({ id: newId(), dir: 'owe', title: '', total: null }, true),
      openDebt: (el) => { const d = get(el.dataset.id); if (d) debtDialog(d, false); },
      debtPay: (el) => {
        const d = get(el.dataset.id);
        const left = F.debtLeft(byId, d);
        const p = M.ofType(byId, 'pay').find((x) => x.debtId === d.id);
        sumDialog(d.dir === 'lent' ? 'Мне вернули' : 'Внести по долгу', `${d.title}, осталось ${kzt(left)}${p ? '. Плановый платёж лучше отмечать галочкой в «Регулярных платежах»' : ''}`, p ? Math.min(left, p.amount) : left, 'Записать', async (n) => {
          if (n > left) { toast(`Осталось только ${kzt(left)}`); return false; }
          await move({ kind: d.dir === 'lent' ? 'income' : 'expense', title: `Долг: ${d.title}`, amount: n, debtId: d.id });
          return true;
        });
      },
      delDebt: async (el) => {
        if (!(await sure('Удалить долг?', 'Его регулярный платёж тоже удалится. Уже внесённые суммы останутся в истории.', 'Удалить'))) return;
        h.closeDialog();
        await remove(el.dataset.id, ...M.ofType(byId, 'pay').filter((p) => p.debtId === el.dataset.id).map((p) => p.id));
      },
      newPot: () => potDialog({ id: newId(), title: '', target: null }, true),
      openPot: (el) => { const p = get(el.dataset.id); if (p) potDialog(p, false); },
      potIn: (el) => { const p = get(el.dataset.id); sumDialog('Отложить', `${p.title}. Сумма уйдёт из остатка в накопление.`, F.potPlan(byId, p, now()).perMonth || '', 'Отложить', async (n) => { await move({ kind: 'expense', title: `Отложено: ${p.title}`, amount: n, potId: p.id }); return true; }); },
      potOut: (el) => {
        const p = get(el.dataset.id);
        const saved = F.potSaved(byId, p, now());
        sumDialog('Взять из накопления', `${p.title}, отложено ${kzt(saved)}. Сумма вернётся в остаток.`, '', 'Взять', async (n) => {
          if (n > saved) { toast(`Отложено только ${kzt(saved)}`); return false; }
          await move({ kind: 'income', title: `Из накопления: ${p.title}`, amount: n, potId: p.id });
          return true;
        });
      },
      delPot: async (el) => {
        const p = get(el.dataset.id);
        const saved = F.potSaved(byId, p, now());
        const v = await choose('Удалить накопление?', saved > 0 ? `В нём ${kzt(saved)}.` : p.title, saved > 0 ? [['back', 'Вернуть деньги в остаток и удалить', 'main'], ['spent', 'Деньги уже потрачены, удалить'], ['no', 'Отмена']] : [['spent', 'Удалить', 'main'], ['no', 'Отмена']]);
        if (v !== 'back' && v !== 'spent') return;
        h.closeDialog();
        if (v === 'back') await move({ kind: 'income', title: `Из накопления: ${p.title}`, amount: saved, potId: p.id });
        await remove(p.id);
      },
      calcSave: () => {
        const r = F.instalment(calcRead());
        if (r) debtDialog({ id: newId(), dir: 'owe', title: '', total: r.total, monthly: r.monthly, first: M.addDays(now(), 30), note: `Рассрочка на ${r.months} мес., переплата ${kzt(r.over)}` }, true);
      },
      moneyMonth: (el) => { st.month = M.addMonths(st.month || M.monthStart(now()), Number(el.dataset.n)); st.all = false; h.render(); },
      moneyAll: () => { st.all = true; h.render(); },
    },
  };
}
