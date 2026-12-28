// Гора и тропа к вершине. Насколько выполнен день, настолько пройдена тропа: 100% это флаг наверху.
const ridge = (seed, base, amp) => {
  let d = 'M-2400 330';
  for (let x = -2400; x <= 2400; x += 12) {
    const y = base - amp * (0.55 * Math.sin(x / 131 + seed) + 0.3 * Math.sin(x / 53 + seed * 2.3) + 0.15 * Math.sin(x / 19 + seed * 4.1));
    d += `L${x} ${y.toFixed(1)}`;
  }
  return `${d}L2400 330Z`;
};

// Тропа поднимается зигзагом, витки сужаются к вершине.
const PEAK = [690, 44];
const trail = (t) => {
  const width = 175 * (1 - t) ** 1.15;
  return [PEAK[0] - 12 * (1 - t) + width * Math.sin(t * Math.PI * 5 + 2.6) * 0.72, 284 - (284 - PEAK[1]) * t];
};
const xy = (t) => trail(t).map((v) => v.toFixed(1)).join(' ');
const line = (to) => `M${xy(0)}${Array.from({ length: Math.ceil(to * 90) }, (_, i) => `L${xy(Math.min(to, (i + 1) / 90))}`).join('')}`;
const LIGHTS = Array.from({ length: 21 }, (_, i) => i / 20); // огонёк на каждые 5%
const BACK = ridge(1.2, 190, 40);
const FRONT = ridge(4.4, 274, 12);

let shown = 0; // где путник сейчас на экране, от 0 до 1
let goal = 0;
let frame = 0;

export function hero(percent) {
  goal = percent / 100;
  return `<svg class="hero-art" viewBox="395 14 565 286" aria-hidden="true">
<defs><linearGradient id="face" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="f0"/><stop offset="1" class="f1"/></linearGradient></defs>
<path class="r1" d="${BACK}"/>
<path d="M395 300L470 232L505 214L548 158L580 146L622 92L650 82L690 44L716 74L744 88L778 142L812 160L850 212L900 240L960 300Z" fill="url(#face)"/>
<path class="snow" d="M690 44L716 74L744 88L722 92L712 108L698 90L684 112L672 92L650 100L640 90L650 82Z"/>
<path class="r2" d="${FRONT}"/>
<path class="way" d="${line(1)}"/><path class="gone" d="${line(shown)}"/>
<g class="lights">${LIGHTS.map((t) => { const [x, y] = trail(t); return `<circle data-t="${t}" class="${t <= shown ? 'past' : ''}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(5 - t * 2).toFixed(1)}"/>`; }).join('')}</g>
<path class="flag ${shown >= 1 ? 'on' : ''}" d="M690 44V17L713 25L690 33"/>
<circle class="me" cx="${trail(shown)[0].toFixed(1)}" cy="${trail(shown)[1].toFixed(1)}" r="8"/>
</svg>`;
}

// Путник доходит до нового процента, а не прыгает.
export function climb() {
  cancelAnimationFrame(frame);
  const from = shown;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ms = 500 + 900 * Math.abs(goal - from);
  let begin = 0;
  const step = (now) => {
    begin ||= now;
    const k = still ? 1 : Math.min(1, (now - begin) / ms);
    shown = from + (goal - from) * (1 - (1 - k) ** 3);
    const art = document.querySelector('.hero-art');
    if (!art) { shown = goal; return; }
    const [x, y] = trail(shown);
    art.querySelector('.gone').setAttribute('d', line(shown));
    art.querySelector('.me').setAttribute('cx', x);
    art.querySelector('.me').setAttribute('cy', y);
    art.querySelectorAll('.lights circle').forEach((c) => c.classList.toggle('past', Number(c.dataset.t) <= shown + 0.001));
    art.querySelector('.flag').classList.toggle('on', shown >= 1);
    if (k < 1) frame = requestAnimationFrame(step);
  };
  if (from !== goal) frame = requestAnimationFrame(step);
}
