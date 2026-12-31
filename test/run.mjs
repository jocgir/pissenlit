// All the tests (« npm test »), one part of them on one of several machines (npm test -- --part=2/6), or only those that import
// what changed since `main` (npm run test:changed).
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { availableParallelism, loadavg } from 'node:os';
import { changes, touched } from './changed.mjs';
import { part } from './parts.mjs';

const here = new URL('.', import.meta.url);
let files = readdirSync(here).filter(f => /\.test\.(ts|mjs)$/.test(f));
const asked = process.argv.slice(2);
if (asked.join() === '--changed') {
  const changed = changes();
  files = touched(
    files.map(f => `test/${f}`),
    changed,
  ).map(f => f.slice('test/'.length));
  if (changed.some(f => /^(server|functions|migrations|src|public|locales)\//.test(f)))
    console.log('The page or the server changed too: the tests that go through them all are left to the CI.');
  if (!files.length) {
    console.log('No test imports what changed.');
    process.exit(0);
  }
} else if (asked.length) {
  const [, n, of] = asked.join(' ').match(/^--part=(\d+)\/(\d+)$/) ?? [];
  if (!of) throw new Error(`Not understood: ${asked.join(' ')}`);
  files = part(files, JSON.parse(readFileSync(new URL('times.json', here), 'utf8')), Number(n), Number(of));
}
// Without a file, node would look for tests by itself, everywhere.
if (!files.length) throw new Error('No test to run');
// Each file may start a browser and a server: fewer at once on a machine that is already busy with something else.
const free = availableParallelism() - loadavg()[0],
  atOnce = process.env.CI ? 4 : Math.max(1, Math.min(4, Math.floor(free / 2)));
const { status } = spawnSync(
  process.execPath,
  [
    '--test',
    '--test-global-setup=test/setup.mjs',
    `--test-concurrency=${atOnce}`,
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
