import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { version } from '../scripts/stamp.mjs';

test('версия в sw.js свежая (иначе запусти npm run stamp)', () => {
  assert.ok(readFileSync('sw.js', 'utf8').includes(`'${version()}'`));
});

test('подсказка о токене не показывает сам токен', async () => {
  globalThis.self ??= {}; // без BroadcastChannel, иначе тест не завершится
  const { tokenHint } = await import('../js/sync.js');
  const good = `github_pat_${'a'.repeat(82)}`;
  assert.match(tokenHint(good + good), /дважды/);
  assert.match(tokenHint(good.slice(0, 60)), /не целиком: вставлено знаков 60/);
  assert.match(tokenHint(`${good} x`), /лишние/);
  assert.match(tokenHint(good), /По длине он верный/);
  [good + good, good.slice(0, 60), good].forEach((k) => assert.ok(!tokenHint(k).includes('aaa')));
});
