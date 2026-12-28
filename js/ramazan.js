// Вкладка «Рамазан»: чат с ассистентом. Ключ живёт только на этом устройстве.
import { byId, save, remove, newId, deviceGet, deviceSet } from './db.js';
import { SYSTEM, TOOL, snapshot, plan, history } from './agent.js';

const URL = 'https://api.anthropic.com/v1';
const MODEL = 'claude-sonnet-5-6';
const CHIPS = [['План недели', 'Составь план недели и предложи, что записать.'], ['Обзор целей', 'Сделай обзор целей: что сделано, что стоит и почему, что убрать.'], ['Куда ушли деньги', 'Разбери мои расходы за этот месяц и скажи, что можно улучшить.'], ['С чего начать', 'Что мне сделать сегодня в первую очередь и почему?']];

export function makeRamazan(h) {
  const { esc, toast, sure } = h;
  const st = { key: '', chat: [], busy: false, listening: false, draft: '' };
  let rec = null;
  let abort = null;

  const load = async () => {
    st.key = (await deviceGet('aiKey')) || '';
    st.chat = (await deviceGet('aiChat')) || [];
  };
  const keep = () => { st.chat = st.chat.slice(-80); return deviceSet('aiChat', st.chat); };
  const onPage = () => location.hash === '#ramazan';
  const show = () => { h.render(); if (onPage()) requestAnimationFrame(() => scrollTo(0, document.body.scrollHeight)); };

  async function call(path, body, key = st.key) {
    let res;
    abort = new AbortController();
    const timer = setTimeout(() => abort?.abort(), 120000);
    try {
      res = await fetch(URL + path, {
        method: body ? 'POST' : 'GET', signal: abort.signal, cache: 'no-store',
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true', ...(body && { 'content-type': 'application/json' }) },
        ...(body && { body: JSON.stringify(body) }),
      });
    } catch {
      throw new Error(navigator.onLine === false ? 'Нет сети. Остальной планер работает, а мне нужен интернет.' : 'Не получилось связаться с Claude. Проверь интернет и попробуй ещё раз.');
    } finally { clearTimeout(timer); abort = null; }
    const data = await res.json().catch(() => null);
    if (res.ok && data) return data;
    const text = data?.error?.message || '';
    if (res.status === 401) throw new Error('Claude не принял ключ. Проверь его в настройках ассистента.');
    if (/credit balance/i.test(text)) throw new Error('На счёте Claude API закончились деньги или ещё не подключены кредиты из подписки.');
    if (/usage limit|spend/i.test(text)) throw new Error('Достигнут месячный лимит расходов, который ты поставил в Claude Console.');
    if (res.status === 403) throw new Error('У этого ключа нет доступа к модели. Проверь права ключа в Claude Console.');
    if (res.status === 429) throw new Error('Слишком много вопросов подряд. Подожди минуту и повтори.');
    if (res.status >= 500) throw new Error('Claude сейчас перегружен. Попробуй через пару минут.');
    throw new Error(`Claude ответил ошибкой ${res.status}. ${text.slice(0, 200)}`);
  }

  // Один вопрос. Второй и третий круг нужны, только если предложение не прошло проверку.
  async function answer(question, past) {
    const today = h.today();
    const now = new Date();
    const messages = [...past, { role: 'user', content: `Сейчас ${now.toLocaleDateString('ru-RU', { weekday: 'long' })}, ${today}, ${now.toTimeString().slice(0, 5)}.\n\n${question}` }];
    const system = [{ type: 'text', text: SYSTEM }, { type: 'text', text: `# Данные планера на ${today}\n${snapshot(byId, today)}`, cache_control: { type: 'ephemeral' } }];
    for (let turn = 0; turn < 3; turn++) {
      const r = await call('/messages', { model: MODEL, max_tokens: 16000, output_config: { effort: 'medium' }, system, tools: [TOOL], messages });
      const text = (r.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
      if (r.stop_reason === 'refusal') throw new Error('На это я ответить не могу. Спроси по-другому.');
      if (r.stop_reason === 'max_tokens') throw new Error('Ответ получился слишком длинным. Спроси про что-то одно.');
      if (r.stop_reason !== 'tool_use') {
        if (!text) throw new Error('Пришёл пустой ответ. Попробуй ещё раз.');
        return { text };
      }
      const uses = r.content.filter((b) => b.type === 'tool_use');
      const actions = uses.flatMap((u) => (Array.isArray(u.input?.actions) ? u.input.actions : []));
      try {
        const p = plan(byId, actions, today, newId);
        return { text: [text, ...uses.map((u) => u.input.comment)].filter(Boolean).join('\n') || 'Предлагаю так:', actions, labels: p.labels, removes: p.removed.length, state: 'wait', day: today };
      } catch (e) {
        messages.push({ role: 'assistant', content: r.content }, { role: 'user', content: uses.map((u) => ({ type: 'tool_result', tool_use_id: u.id, is_error: true, content: `${e.message}. Исправь и вызови ещё раз.` })) });
      }
    }
    throw new Error('Не смог правильно составить запись. Скажи чуть подробнее.');
  }

  async function ask(question) {
    const q = question.trim();
    if (!q || st.busy || !st.key) return;
    stopMic();
    const past = history(st.chat);
    st.chat.push({ role: 'user', text: q });
    st.busy = true;
    st.draft = '';
    const box = document.getElementById('ram-text');
    if (box) box.value = '';
    show();
    try { st.chat.push({ role: 'assistant', ...(await answer(q, past)) }); } catch (e) {
      // Неотвеченный вопрос в историю не идёт, но остаётся на экране.
      st.chat.at(-1).error = true;
      st.chat.push({ role: 'assistant', text: e.message, error: true });
    }
    st.busy = false;
    await keep();
    show();
  }

  /* ---------- микрофон ---------- */
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  const micLook = () => {
    const b = document.getElementById('ram-mic');
    b?.classList.toggle('on', st.listening);
    b?.setAttribute('aria-pressed', st.listening);
  };
  function stopMic() { const r = rec; rec = null; r?.stop(); st.listening = false; micLook(); }
  function keyboardMic() { document.getElementById('ram-text')?.focus(); toast('Здесь диктуй через микрофон на клавиатуре'); }
  function startMic() {
    if (!Speech) { keyboardMic(); return; }
    const before = document.getElementById('ram-text')?.value.trim() || '';
    const r = new Speech();
    rec = r;
    r.lang = 'ru-RU';
    r.interimResults = true;
    r.continuous = true;
    r.onresult = (e) => {
      if (rec !== r) return;
      const said = [...e.results].map((x) => x[0].transcript.trim()).join(' ');
      st.draft = [before, said].filter(Boolean).join(' ');
      const box = document.getElementById('ram-text');
      if (box) box.value = st.draft;
    };
    r.onerror = (e) => {
      if (rec !== r) return;
      rec = null; st.listening = false; micLook();
      if (e.error === 'not-allowed') toast('Разреши микрофон для этого сайта в браузере');
      else if (e.error === 'no-speech') toast('Ничего не услышал, попробуй ещё раз');
      else if (e.error !== 'aborted') keyboardMic();
    };
    r.onend = () => { if (rec === r) { rec = null; st.listening = false; micLook(); } };
    try { r.start(); st.listening = true; micLook(); } catch { rec = null; keyboardMic(); }
  }

  /* ---------- экран ---------- */
  const bubble = (m, i) => `<div class="msg ${m.role === 'user' ? 'me' : ''} ${m.error && m.role !== 'user' ? 'fail' : ''}"><p>${esc(m.text)}</p>${m.labels ? `<ul class="plan">${m.labels.map((l) => `<li class="${l.startsWith('Удалить:') ? 'warn' : ''}">${esc(l)}</li>`).join('')}</ul>
      ${m.state === 'wait' ? `<div class="row"><button class="btn slim main" data-act="ramYes" data-i="${i}">Записать</button><button class="btn slim" data-act="ramNo" data-i="${i}">Отмена</button></div>` : `<p class="small ${m.state === 'done' ? 'ok' : 'muted'}">${m.state === 'done' ? 'Записано' : 'Не записано'}</p>`}` : ''}</div>`;
  const composer = (off) => `<form class="ramf" data-form="ramAsk"><textarea id="ram-text" data-keep name="text" rows="2" maxlength="4000" aria-label="Сообщение Рамазану" placeholder="Назначь встречу в пятницу в 15:00"${off ? ' disabled' : ''}>${esc(st.draft)}</textarea>
      <button type="button" id="ram-mic" class="icon" data-act="ramMic" aria-label="Говорить" aria-pressed="${st.listening}"${off ? ' disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg></button>
      <button class="btn main"${off || st.busy ? ' disabled' : ''}>Отправить</button></form>`;
  const keyForm = () => `<form data-form="ramKey" class="form"><label class="f">Ключ Claude API<input type="password" name="key" required autocomplete="off" spellcheck="false" placeholder="sk-ant-…"></label><button class="btn main">Подключить</button></form>
      <p class="small muted">Ключ хранится только на этом устройстве. Он не попадает в копию данных и в синхронизацию. Вопросы и записи планера отправляются в Claude (компания Anthropic).</p>`;
  function viewSoon() {
    return `<div class="page-head"><h1>Рамазан</h1><span class="soonmark">Скоро</span></div><div class="ram">
      <section class="card"><h2>Твой ассистент уже здесь</h2><p style="margin:8px 0">Осталось подключить Claude. После этого можно писать или говорить:</p>
        <ul class="plan"><li>«Назначь встречу в пятницу в 15:00»</li><li>«Потратил 12 000 на продукты»</li><li>«Составь план недели»</li><li>«Какие цели у меня стоят и почему?»</li></ul>
        <p class="muted">Он видит цели, дела, календарь и деньги. Записывает только после твоего «Записать».</p>${composer(true)}</section>
      <section class="card"><details><summary>Как подключить</summary><ol class="steps">
        <li>Оформи подписку Claude Max.</li><li>Через 7 дней открой claude.ai в браузере: Settings, Billing, раздел API credits. Привяжи там Claude Console.</li>
        <li>В Claude Console поставь месячный лимит расходов и создай отдельный ключ для планера.</li><li>Вставь ключ сюда на каждом устройстве.</li></ol>${keyForm()}</details></section></div>`;
  }
  function view() {
    if (!st.key) return viewSoon();
    const sunday = new Date().getDay() === 0;
    const chips = sunday ? [CHIPS[1], CHIPS[0], ...CHIPS.slice(2)] : CHIPS;
    return `<div class="page-head"><h1>Рамазан</h1><div class="row">${st.chat.length ? '<button class="btn slim" data-act="ramClear">Очистить чат</button>' : ''}<button class="btn slim plain" data-act="ramOff">Отключить</button></div></div><div class="ram">
      <div class="msgs" role="log" aria-live="polite">${st.chat.length ? st.chat.map(bubble).join('') : '<div class="msg"><p>Привет! Скажи, что записать, или спроси совета. Я вижу твой планер.</p></div>'}${st.busy ? '<div class="msg wait"><p>Думаю…</p></div>' : ''}</div>
      <div class="ramdock"><div class="chips">${chips.map(([t], i) => `<button class="btn slim" data-act="ramChip" data-id="${CHIPS.indexOf(chips[i])}"${st.busy ? ' disabled' : ''}>${t}</button>`).join('')}</div>${composer(false)}</div></div>`;
  }
  document.addEventListener('input', (e) => { if (e.target.id === 'ram-text') st.draft = e.target.value; });
  document.addEventListener('keydown', (e) => {
    // На компьютере Enter отправляет, Shift+Enter переносит строку.
    if (e.target.id === 'ram-text' && e.key === 'Enter' && !e.shiftKey && !e.isComposing && innerWidth > 800) { e.preventDefault(); ask(e.target.value); }
  });
  addEventListener('hashchange', () => { if (!onPage()) stopMic(); });

  return {
    load, view, ready: () => !!st.key,
    after: () => { micLook(); },
    forms: {
      ramAsk: (f) => ask(f.text.value),
      ramKey: async (f) => {
        const key = f.key.value.trim();
        if (!/^sk-ant-[\w-]{20,}$/.test(key) || key.startsWith('sk-ant-admin')) { toast('Это не похоже на ключ Claude API. Он начинается с sk-ant-'); return; }
        const btn = f.querySelector('.btn');
        btn.disabled = true;
        try {
          await call(`/models/${MODEL}`, null, key); // бесплатная проверка
          await deviceSet('aiKey', key);
          st.key = key;
          h.render();
          toast('Рамазан подключён');
        } catch (e) { btn.disabled = false; toast(e.message); }
      },
    },
    actions: {
      ramMic: () => (st.listening ? stopMic() : startMic()),
      ramChip: (el) => ask(CHIPS[Number(el.dataset.id)][1]),
      ramYes: async (el) => {
        const m = st.chat[Number(el.dataset.i)];
        if (m?.state !== 'wait') return;
        if (m.removes && !(await sure('Удалить выбранное?', m.labels.filter((l) => l.startsWith('Удалить:')).join('\n'), 'Удалить и записать'))) return;
        if (m.state !== 'wait') return;
        let p;
        // Планер мог измениться, пока карточка ждала: проверяем ещё раз. Даты уже записаны числами.
        try { p = plan(byId, m.actions, h.today(), newId); } catch (e) { toast(`Записать не получилось: ${e.message}`); return; }
        m.state = 'done';
        if (p.recs.length) await save(...p.recs);
        if (p.removed.length) await remove(...p.removed);
        await keep();
        h.render();
        toast('Записано');
      },
      ramNo: async (el) => { const m = st.chat[Number(el.dataset.i)]; if (m?.state === 'wait') { m.state = 'no'; await keep(); h.render(); } },
      ramClear: async () => { if (!st.busy && await sure('Очистить чат?', 'Записи в планере останутся.', 'Очистить')) { st.chat = []; await deviceSet('aiChat', null); h.render(); } },
      ramOff: async () => { if (await sure('Отключить Рамазана?', 'Ключ удалится с этого устройства. Чат и записи останутся.', 'Отключить')) { abort?.abort(); await deviceSet('aiKey', null); st.key = ''; h.render(); } },
    },
  };
}
