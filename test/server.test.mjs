// The tests' own server: a test may write in its database at any moment, and what the app does meanwhile waits for it.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './server.mjs';

let app;
before(async () => {
  app = await startApp(['jules'], '');
});
after(() => app?.stop());

test('the app writes while a test holds the database: it waits, and is not refused', async () => {
  app.sql('DB', 'BEGIN IMMEDIATE');
  const answer = fetch(app.base + '/api/dreams', {
    method: 'POST',
    headers: { cookie: 'pl_session=t-jules' },
    body: JSON.stringify({ title: 'Voir la mer', category: 'travel', since: { kind: 'year', at: '2020', about: null } }),
  });
  assert.equal(await Promise.race([answer.then(() => 'answered'), new Promise(r => setTimeout(r, 400, 'waits'))]), 'waits');
  app.sql('DB', 'COMMIT');
  assert.equal((await answer).status, 200);
  assert.deepEqual(app.sql('DB', 'SELECT title FROM dreams'), [{ title: 'Voir la mer' }]);
});
