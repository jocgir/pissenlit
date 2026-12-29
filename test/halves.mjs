// A long file in two halves, side by side when all the tests run: it takes its `test` here instead of from node:test, and
// <file>-2.test.mjs imports it again for the other half. Every other test goes to each, so that they stay even as some are
// added. Run alone, the file runs all of its tests.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { test as real } from 'node:test';

const main = process.argv[1],
  second = main.endsWith('-2.test.mjs'),
  all = !process.env.PISSENLIT_TEST_READY && !second;
// Without it, half of the tests would be left out without a word.
if (!second) assert.ok(existsSync(main.replace(/\.test\.mjs$/, '-2.test.mjs')), 'the file of the second half');
let n = 0;
export const test = (...how) => {
  if (all || (n++ % 2 === 1) === second) real(...how);
};
