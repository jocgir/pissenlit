import { test } from 'node:test';
test('broken on purpose', () => {
  throw new Error('rehearsal');
});
