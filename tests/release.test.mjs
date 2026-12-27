import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { version } from '../scripts/stamp.mjs';

test('версия в sw.js свежая (иначе запусти npm run stamp)', () => {
  assert.ok(readFileSync('sw.js', 'utf8').includes(`'${version()}'`));
});
