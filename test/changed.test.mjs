// « npm run test:changed »: the tests that a change touches.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { touched } from './changed.mjs';

const files = {
  'test/a.test.mjs': "import { x } from './help.mjs';",
  'test/b.test.ts': "import {\n  y,\n} from '../shared/y.ts';\nimport 'node:test';",
  'test/c.test.mjs': '',
  'test/help.mjs': "import './round.mjs';",
  'test/round.mjs': "import './help.mjs';\nexport { z } from '../shared/z.ts';",
  'shared/y.ts': "import type { Z } from './z.ts';",
  'shared/z.ts': '',
};
const of = (...changed) => touched(['test/a.test.mjs', 'test/b.test.ts', 'test/c.test.mjs'], changed, f => files[f] ?? null);

test('those changed, and those that import what changed, however far', () => {
  assert.deepEqual(of('test/c.test.mjs'), ['test/c.test.mjs']);
  assert.deepEqual(of('test/help.mjs'), ['test/a.test.mjs']);
  assert.deepEqual(of('shared/z.ts'), ['test/a.test.mjs', 'test/b.test.ts']);
  assert.deepEqual(of('README.md'), []);
});
