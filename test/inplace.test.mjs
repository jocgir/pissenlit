// What the server does of a change said with what was read (`was`): only what is still so is changed, without a browser.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './server.mjs';

let app, id, note;
const ask = async (method, path, body, who = 't-jules') => {
  const r = await fetch(app.base + '/api' + path, { method, headers: { cookie: `pl_session=${who}` }, body: body && JSON.stringify(body) });
  return [r.status, await r.json()];
};
const ok = async (...x) => {
  const [status, body] = await ask(...x);
  assert.equal(status, 200, JSON.stringify(body));
  return body;
};
const put = (body, who) => ask('PUT', '/dreams/' + id, body, who);
before(async () => {
  app = await startApp(['jules', 'fanny'], '');
  await ok('GET', '/list');
  id = (await ok('POST', '/dreams', { title: 'Un', category: 'travel', since: { kind: 'unknown' } })).id;
  note = (await ok('POST', `/dreams/${id}/notes`, { text: 'Note' })).own.notes[0].id;
});
after(() => app?.stop());

test('a field is changed only if it says what was read, or already what is asked', async () => {
  assert.equal((await put({ title: 'Deux', was: { title: 'Un' } }))[0], 200);
  assert.equal((await put({ title: 'Trois', was: { title: 'Un' } }))[0], 409);
  assert.equal((await put({ title: 'Deux', was: { title: 'Un' } }))[0], 200, 'sent twice');
  assert.equal((await put({ why: 'Parce que', was: { why: null } }))[0], 200, 'another field was changed since');
  assert.equal((await put({ category: 'joy', was: { category: 'garden' } }))[0], 409);
  assert.equal((await put({ category: 'joy', was: { category: 'travel' } }))[0], 200);
  // How likely it is and whether it is shown go together: neither is saved over what another device made of the other.
  const plain = level => ({ level, theme: 'plain' });
  assert.equal((await put({ odds: plain(2), oddsShown: false, was: { odds: null, oddsShown: false } }))[0], 200);
  assert.equal((await put({ oddsShown: true }))[0], 200);
  assert.equal((await put({ odds: plain(4), oddsShown: false, was: { odds: plain(2), oddsShown: false } }))[0], 409);
  assert.equal((await put({ odds: plain(4), oddsShown: false, was: { odds: plain(2), oddsShown: true } }))[0], 200);
  assert.equal((await put({ title: 'x', was: 'y' }))[0], 400);
  const d = (await ok('GET', '/list')).dreams.find(x => x.id === id);
  assert.deepEqual([d.title, d.why, d.category], ['Deux', 'Parce que', 'joy']);
});

test('two at the same time: one of them, never half of each', async () => {
  const all = await Promise.all(['A', 'B', 'C'].map(title => put({ title, was: { title: 'Deux' } })));
  assert.equal(all.filter(([s]) => s === 200).length, 1);
  assert.equal(all.filter(([s]) => s === 409).length, 2);
});

test('a note too, and only by the one whose dream it is', async () => {
  const at = `/dreams/${id}/notes/${note}`;
  assert.equal((await ask('PUT', at, { text: 'Revue', was: 'Note' }))[1].own.notes[0].text, 'Revue');
  assert.equal((await ask('PUT', at, { text: 'Encore', was: 'Note' }))[0], 409);
  assert.equal((await ask('PUT', at, { text: 'Encore' }))[0], 400);
  assert.equal((await ask('PUT', at, { text: '  ', was: 'Revue' }))[0], 400);
  assert.equal((await ask('PUT', at, { text: 'Encore', was: 'Revue' }, 't-fanny'))[0], 404);
});

test('one of the times it came true', async () => {
  const d = (await put({ status: 'done', doneOn: '2020', memory: 'Vent' }))[1],
    at = `/dreams/${id}/times/${d.times[0].id}`;
  assert.equal((await ask('PUT', at, { memory: 'Pluie', was: { memory: 'Vent' } }))[1].times[0].memory, 'Pluie');
  assert.equal((await ask('PUT', at, { memory: 'Neige', was: { memory: 'Vent' } }))[0], 409);
  assert.equal((await ask('PUT', at, { thanks: 'x', was: 'on' }))[0], 400);
  assert.equal((await ask('PUT', at, { thanks: 'Noa', was: { thanks: null } }))[1].times[0].thanks, 'Noa');
});
