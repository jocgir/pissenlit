// All the tests (« npm test »), or one part of them on one of several machines: npm test -- --part=2/6
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { part } from './parts.mjs';

const here = new URL('.', import.meta.url);
let files = readdirSync(here).filter(f => /\.test\.(ts|mjs)$/.test(f));
const asked = process.argv.slice(2);
if (asked.length) {
  const [, n, of] = asked.join(' ').match(/^--part=(\d+)\/(\d+)$/) ?? [];
  if (!of) throw new Error(`Not understood: ${asked.join(' ')}`);
  files = part(files, JSON.parse(readFileSync(new URL('times.json', here), 'utf8')), Number(n), Number(of));
}
// Without a file, node would look for tests by itself, everywhere.
if (!files.length) throw new Error('No test to run');
const { status } = spawnSync(
  process.execPath,
  [
    '--test',
    '--test-global-setup=test/setup.mjs',
    '--test-concurrency=4',
    '--test-timeout=300000',
    '--test-reporter=spec',
    '--test-reporter-destination=stdout',
    '--test-reporter=./test/file-times.mjs',
    '--test-reporter-destination=stdout',
    ...files.sort().map(f => `test/${f}`),
  ],
  { cwd: new URL('..', here), stdio: 'inherit' },
);
process.exit(status ?? 1);
