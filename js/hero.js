// Своя иллюстрация: ночной горный хребет и тропа из 52 огней, по одному на неделю 2027 года.
import { daysBetween } from './model.js';

const ridge = (seed, base, amp, step) => {
  let d = `M0 300 L0 ${base}`;
  for (let x = 0; x <= 1000; x += step) {
    const y = base - amp * (0.55 * Math.sin(x / 131 + seed) + 0.3 * Math.sin(x / 53 + seed * 2.3) + 0.15 * Math.sin(x / 19 + seed * 4.1));
    d += ` L${x} ${y.toFixed(1)}`;
  }
  return `${d} L1000 300 Z`;
};

// Тропа поднимается к вершине зигзагом, витки сужаются.
const PEAK = [690, 52];
function trail(t) {
  const y = 286 - (286 - PEAK[1] - 6) * t;
  const width = 175 * (1 - t) ** 1.15 + 3;
  return [PEAK[0] - 12 * (1 - t) + width * Math.sin(t * Math.PI * 5 + 2.6) * 0.72, y];
}

export function hero(today) {
  const day = daysBetween('2027-01-01', today);
  const week = day < 0 ? -1 : Math.min(51, Math.floor(day / 7));
  const pts = Array.from({ length: 52 }, (_, i) => trail(i / 51));
  const stars = Array.from({ length: 46 }, (_, i) => {
    const x = (i * 377.3) % 1000; const y = (i * 61.7) % 135;
    return `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${0.6 + (i % 3) * 0.35}" opacity="${0.2 + (i % 5) * 0.1}"/>`;
  }).join('');
  const lights = pts.map(([x, y], i) => {
    const r = (3.3 - i * 0.03).toFixed(2);
    const cls = i < week ? 'past' : i === week ? 'now' : 'next';
    return `<circle class="${cls}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${i === week ? 5 : r}"/>`;
  }).join('');
  return `<svg class="hero-art" viewBox="0 0 1000 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
<defs>
<radialGradient id="glow" cx=".69" cy=".2" r=".5"><stop offset="0" class="g0"/><stop offset="1" class="g1"/></radialGradient>
<linearGradient id="face" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="f0"/><stop offset="1" class="f1"/></linearGradient>
</defs>
<rect width="1000" height="300" fill="url(#glow)"/>
<g class="stars">${stars}</g>
<path class="r1" d="${ridge(1.2, 176, 44, 10)}"/>
<path d="M395 300 L470 232 L505 214 L548 158 L580 146 L622 92 L650 82 L690 44 L716 74 L744 88 L778 142 L812 160 L850 212 L900 240 L960 300Z" fill="url(#face)"/>
<path class="snow" d="M690 44 L716 74 L744 88 L722 92 L712 108 L698 90 L684 112 L672 92 L650 100 L640 90 L650 82Z"/>
<path class="r2" d="${ridge(4.4, 272, 13, 10)}"/>
<g class="lights">${lights}</g>
</svg>`;
}
