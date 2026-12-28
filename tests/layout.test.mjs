import test from 'node:test';
import assert from 'node:assert/strict';
import { balance } from '../js/layout.js';

test('карточки делятся по колонкам ровно, первая остаётся слева', () => {
  const h = [260, 170, 150, 330, 330, 190, 120];
  for (const n of [1, 2, 3]) {
    const at = balance(h, n);
    const sum = Array(n).fill(0);
    h.forEach((x, i) => { sum[at[i]] += x; });
    assert.equal(at[0], 0);
    assert.ok(Math.max(...sum) - h.reduce((a, b) => a + b) / n < 120, `${n}: ${sum}`);
  }
});
