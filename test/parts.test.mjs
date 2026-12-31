// The tests shared out over several machines: none is left out, none runs twice.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { part } from './parts.mjs';

const files = readdirSync(new URL('.', import.meta.url)).filter(f => /\.test\.(ts|mjs)$/.test(f)),
  times = JSON.parse(readFileSync(new URL('times.json', import.meta.url), 'utf8'));

test('every file is in one part and only one, whatever is known of its time', () => {
  assert.ok(files.length > 70);
  for (const known of [times, {}, { ...times, 'gone.test.mjs': 500, [files[0]]: 0 }])
    for (const of of [1, 2, 3, 6, 7, files.length + 3]) {
      const all = Array.from({ length: of }, (_, i) => part(files, known, i + 1, of)).flat();
      assert.deepEqual(all.sort(), [...files].sort(), `${of} parts`);
    }
});
test('each machine finds the same parts, in whatever order it reads the files', () => {
  assert.deepEqual(part([...files].reverse(), times, 2, 6), part(files, times, 2, 6));
});
test('a part that does not exist is an error, not an empty success', () => {
  for (const [n, of] of [
    [0, 6],
    [7, 6],
    [1.5, 6],
    [Number.NaN, 6],
  ])
    assert.throws(() => part(files, times, n, of));
});
