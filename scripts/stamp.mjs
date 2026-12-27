// Ставит в sw.js версию по содержимому файлов, чтобы устройства получали обновления. Запуск: npm run stamp
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

export function version() {
  const sw = readFileSync('sw.js', 'utf8').replace(/const VERSION = '.*?'/, '');
  const files = [...sw.match(/FILES = \[([^]*?)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((f) => f !== './');
  const h = createHash('sha256').update(sw);
  files.forEach((f) => h.update(readFileSync(f)));
  return h.digest('hex').slice(0, 12);
}
if (process.argv[2] === 'write') {
  writeFileSync('sw.js', readFileSync('sw.js', 'utf8').replace(/const VERSION = '.*?'/, `const VERSION = '${version()}'`));
}
