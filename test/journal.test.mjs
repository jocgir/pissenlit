// The journal shared by choice: who reads which notes, by the server, whatever a page says or forgets to say.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './server.mjs';

let app;
const ids = {};
async function api(method, path, body, who = 'jules') {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: who ? { cookie: `pl_session=t-${who}` } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const ok = async (...a) => {
  const r = await api(...a);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const person = (id, journal) => ({ kind: 'member', id, journal }),
  group = journal => ({ kind: 'group', id: 'PG', journal });
const share = (...shares) => ok('PUT', '/list', { shares });
const note = async (dream, text, more) =>
  (await ok('POST', `/dreams/${ids[dream]}/notes`, { text, ...more })).own.notes.find(n => n.text === text);
/** The notes someone reads, by the title of the dream; null when they see no list. */
async function reads(who) {
  const [l] = await ok('GET', '/shared', null, who);
  if (!l) return null;
  return notesOf(await ok('GET', '/shared/' + l.id, null, who));
}
const notesOf = l => Object.fromEntries(l.dreams.filter(d => d.journal).map(d => [d.title, d.journal.map(n => n.text).sort()]));
const mine = async title => (await ok('GET', '/list')).dreams.find(d => d.title === title);

before(async () => {
  app = await startApp(
    ['jules', 'fan', 'lea'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fan','PG','Fanny','fan@exemple.test',NULL,0,1,0,$NOW),
      ('m-lea','PG','Léa','lea@exemple.test',NULL,0,1,0,$NOW);`,
  );
  await ok('GET', '/list');
  for (const [title, audience] of [
    ['Islande', 'list'],
    ['Phare', 'private'],
    ['Japon', 'some'],
  ])
    ids[title] = (await ok('POST', '/dreams', { title, category: 'travel', since: { kind: 'unknown', at: null }, audience })).id;
  for (const title of Object.keys(ids)) await note(title, 'avant ' + title);
});
after(() => app?.stop());

test('shared by nobody at first, nor by a page that says nothing of it', async () => {
  await share(person('m-fan'));
  assert.deepEqual(await reads('fan'), {});
  assert.equal((await ok('GET', '/list')).own.shares[0].journal, null);
  await share(person('m-fan', 'keep'));
  assert.deepEqual(await reads('fan'), {}, 'kept as it was: closed');
  await share(person('m-fan', 'tout'));
  assert.deepEqual(await reads('fan'), {}, 'a word it does not know');
});

test('from now on: not the notes from before, nor those kept for oneself; the other person reads nothing', async () => {
  await share(person('m-fan', 'new'), person('m-lea'));
  const kept = await note('Islande', 'après', { alone: false });
  await note('Islande', 'pour moi', { alone: true });
  await note('Islande', 'vieille page');
  assert.deepEqual(await reads('fan'), { Islande: ['après'] });
  assert.deepEqual(await reads('lea'), {});
  const seen = (await ok('GET', '/shared/' + (await ok('GET', '/shared', null, 'fan'))[0].id, null, 'fan')).dreams[0];
  assert.deepEqual(Object.keys(seen.journal[0]).sort(), ['created', 'id', 'text'], 'nothing says that others are kept');
  assert.equal('own' in seen, false);
  // Saved again with someone else, the day it started stays.
  await share(person('m-fan', 'keep'), person('m-lea', 'new'));
  assert.deepEqual(await reads('fan'), { Islande: ['après'] });
  assert.deepEqual(await reads('lea'), {});
  await ok('PUT', `/dreams/${ids.Islande}/notes/${kept.id}`, { alone: true });
  assert.deepEqual(await reads('fan'), {});
  await ok('PUT', `/dreams/${ids.Islande}/notes/${kept.id}`, { alone: false });
});

test('all of it: those from before too, never those kept for oneself, nor another dream’s', async () => {
  await share(person('m-fan', 'all'));
  assert.deepEqual(await reads('fan'), { Islande: ['après', 'avant Islande'] });
  // Made visible later, a dream brings its journal to those who read all of it.
  await ok('PUT', '/list/open', { ids: [ids.Phare] });
  assert.deepEqual(await reads('fan'), { Islande: ['après', 'avant Islande'], Phare: ['avant Phare'] });
  for (const change of [{ audience: 'private' }, { inbox: true, audience: 'list' }]) {
    await ok('PUT', `/dreams/${ids.Phare}`, change);
    assert.deepEqual(Object.keys(await reads('fan')), ['Islande']);
  }
  await ok('PUT', `/dreams/${ids.Phare}`, { inbox: false, audience: 'private' });
});

test('one dream for certain people: its own choice, not the list’s', async () => {
  await share(person('m-fan', 'all'));
  const japan = shares => ok('PUT', `/dreams/${ids.Japon}`, { shares });
  await japan([person('m-fan')]);
  assert.equal((await reads('fan')).Japon, undefined);
  await japan([person('m-fan', 'all'), person('m-lea')]);
  assert.deepEqual((await reads('fan')).Japon, ['avant Japon']);
  assert.deepEqual(await reads('lea'), {});
  // Changing something else leaves it as it is.
  await ok('PUT', `/dreams/${ids.Japon}`, { why: 'Le train' });
  assert.deepEqual((await reads('fan')).Japon, ['avant Japon']);
});

test('several shares that reach the same person: one that gives the journal is enough; ended, it is over at once', async () => {
  await share(group('all'), person('m-fan'));
  assert.deepEqual((await reads('fan')).Islande, ['après', 'avant Islande']);
  await share(group(), person('m-fan', 'all'));
  assert.deepEqual((await reads('fan')).Islande, ['après', 'avant Islande']);
  assert.equal((await reads('lea')).Islande, undefined);
  await share(group(), person('m-fan'));
  assert.equal((await reads('fan')).Islande, undefined);
});

test('« See as… » says the same; the secret link never gives it', async () => {
  await share(person('m-fan', 'all'), person('m-lea'));
  for (const [id, who] of [
    ['m-fan', 'fan'],
    ['m-lea', 'lea'],
  ])
    assert.deepEqual(notesOf(await ok('GET', '/list/as/' + id)), await reads(who));
  const { link } = await ok('PUT', '/list/link', { on: true });
  for (const path of ['/link/' + link, '/list/as/link']) assert.doesNotMatch(JSON.stringify(await ok('GET', path)), /avant|après|journal/);
});

test('only the owner says who reads a note; one that comes out of a locked category stays theirs', async () => {
  const n = (await mine('Islande')).own.notes[0];
  assert.equal((await api('PUT', `/dreams/${ids.Islande}/notes/${n.id}`, { alone: false }, 'fan')).status, 404);
  assert.equal((await api('PUT', `/dreams/${ids.Islande}/notes/${n.id}`, {})).status, 400);
  const out = await ok('POST', '/dreams', {
    title: 'Sorti',
    category: 'joy',
    since: { kind: 'unknown', at: null },
    audience: 'list',
    notes: [{ text: 'écrit sous clé', created: '2026-01-01T00:00:00.000Z' }],
  });
  assert.equal(out.own.notes[0].alone, true);
  assert.equal((await reads('fan')).Sorti, undefined);
});
