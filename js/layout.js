// «Сегодня» без пустот: раскладывает карточки по колонкам так, чтобы низ был ровным, а важное оставалось сверху.
const GAP = 12;
const columns = (width) => (width >= 1060 ? 3 : width >= 700 ? 2 : 1);
let last = null; // { n, keys, at }: прежняя раскладка, чтобы карточки не прыгали от каждой галочки

const tall = (at, h, n) => {
  const sum = Array(n).fill(0);
  h.forEach((x, i) => { sum[at[i]] += x + GAP; });
  return Math.max(...sum);
};
// Перебор с отсечением: карточек около десяти, это доли миллисекунды.
export function balance(h, n) {
  let best = Infinity;
  let answer = h.map(() => 0);
  const sum = Array(n).fill(0);
  const at = [];
  const step = (i, early) => {
    const top = Math.max(...sum);
    if (top + early >= best) return;
    if (i === h.length) { best = top + early; answer = [...at]; return; }
    // Пустые колонки одинаковы, поэтому пробуем только первую из них.
    for (let c = 0; c < n; c++) {
      at[i] = c;
      sum[c] += h[i] + GAP;
      step(i + 1, early + (sum[c] - h[i] - GAP) * 0.06 * (1 - i / h.length));
      sum[c] -= h[i] + GAP;
      if (!sum[c]) break;
    }
  };
  step(0, 0);
  return answer;
}
export function placeCards(deck) {
  if (!deck) return;
  // Карточки помнят свой порядок, чтобы при повороте экрана разложиться заново.
  const cards = [...deck.querySelectorAll('.card')];
  cards.forEach((c, i) => { c.dataset.n ??= i; });
  cards.sort((a, b) => a.dataset.n - b.dataset.n);
  const n = columns(deck.clientWidth);
  if (deck.children.length === n && deck.firstElementChild.classList.contains('col') && n === 1) return;
  deck.style.setProperty('--cols', n);
  const h = cards.map((c) => c.offsetHeight);
  const keys = cards.map((c) => c.querySelector('h2')?.textContent).join('|');
  let at = balance(h, n);
  if (last && last.n === n && last.keys === keys && tall(last.at, h, n) <= tall(at, h, n) + 60) at = last.at;
  last = { n, keys, at };
  const cols = Array.from({ length: n }, () => Object.assign(document.createElement('div'), { className: 'col' }));
  const el = document.activeElement;
  cards.forEach((c, i) => cols[at[i]].append(c));
  deck.replaceChildren(...cols);
  if (el !== document.activeElement && deck.contains(el)) el.focus({ preventScroll: true });
}
