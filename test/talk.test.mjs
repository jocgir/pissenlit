// The discussion of a shared dream (server/talk.ts): who reads it and writes in it, and what becomes of it when the dream is
// closed, private again, in the bin, brought back, erased, done, or gone into a locked category. Made-up people.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './server.mjs';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { LIMITS } from '../shared/dream.ts';

let app;
const JULES = 't-jules',
  FANNY = 't-fan',
  LEA = 't-lea',
  MAX = 't-max',
  SAM = 't-sam';
before(async () => {
  // Jules, Fanny, Léa and Max are in the Tremblay group; Sam is in none.
  app = await startApp(
    ['jules', 'fan', 'lea', 'max', 'sam'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fan','PG','Fanny','fan@exemple.test',NULL,0,1,0,$NOW),
      ('m-lea','PG','Léa','lea@exemple.test',NULL,0,1,0,$NOW), ('m-max','PG','Max','max@exemple.test',NULL,0,1,0,$NOW);`,
  );
});
after(() => app?.stop());
// So many messages in a minute: each test starts anew.
beforeEach(() => app.sql('DB', 'DELETE FROM dream_sends'));

async function api(method, path, body, who) {
  const headers = { 'content-type': 'application/json', 'accept-language': 'fr', ...(who ? { cookie: `pl_session=${who}` } : {}) };
  const r = await fetch(app.base + '/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const ok = async (...args) => {
  const r = await api(...args);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const no = async (status, code, ...args) => {
  const r = await api(...args);
  assert.equal(r.status, status, JSON.stringify(r.body));
  assert.equal(r.body.code, code);
};
const person = id => ({ kind: 'member', id });
const some = (...ids) => ({ audience: 'some', shares: ids.map(person) });
const plant = async (title, more = some('m-fan', 'm-lea'), who = JULES) =>
  (await ok('POST', '/dreams', { title, category: 'joy', since: { kind: 'unknown', at: null }, ...more }, who)).id;
const talk = (id, who) => ok('GET', `/dreams/${id}/talk`, null, who);
/** What the page sends with a message: who it was opened by, and the name it said. */
const signed = async (id, who) => {
  const { me, name } = await talk(id, who);
  return { me, name };
};
const say = async (id, text, who) => ok('POST', `/dreams/${id}/talk`, { text, ...(await signed(id, who)) }, who);
const noSay = async (status, code, id, text, who) =>
  no(status, code, 'POST', `/dreams/${id}/talk`, { text, ...(await signed(id, who)) }, who);
const texts = t => t.messages.map(m => m.text);
const kept = id => app.sql('DB', `SELECT text FROM dream_messages WHERE dream_id='${id}' ORDER BY pos`).map(m => m.text);
const reads = id => app.sql('DB', `SELECT account FROM dream_reads WHERE dream_id='${id}'`).length;
const own = async id => (await ok('GET', '/list', null, JULES)).dreams.find(d => d.id === id);
/** The dream as someone else gets it, or undefined. */
const seen = async (id, who) => {
  for (const l of await ok('GET', '/shared', null, who)) {
    const d = (await ok('GET', '/shared/' + l.id, null, who)).dreams.find(x => x.id === id);
    if (d) return { ...d, listUnread: l.unread };
  }
};
/** Every way to reach a discussion is closed, and says no more than for a dream that does not exist. */
async function shut(id, who, status = 404, code = 'dream.notFound') {
  const m = app.sql('DB', `SELECT id FROM dream_messages WHERE dream_id='${id}'`)[0]?.id ?? 'x';
  const before = kept(id);
  await no(status, code, 'GET', `/dreams/${id}/talk`, null, who);
  await no(status, code, 'POST', `/dreams/${id}/talk`, { text: 'Coucou' }, who);
  await no(status, code, 'PUT', `/dreams/${id}/talk`, { closed: true }, who);
  await no(status, code, 'PUT', `/dreams/${id}/talk/read`, { last: m }, who);
  await no(status, code, 'DELETE', `/dreams/${id}/talk/${m}`, null, who);
  assert.deepEqual(kept(id), before);
}
const erase = async (id, talk) => {
  const d = await own(id);
  return api('POST', `/dreams/${id}/erase`, { updated: d.own.updated, notes: d.own.notes.map(n => n.id), photos: [], ...talk }, JULES);
};

test('those who see a shared dream talk about it; nobody else, and nobody learns who sees it', async () => {
  const id = await plant('Les aurores');
  await say(id, ' Moi aussi! ', FANNY);
  const t = await say(id, 'On y va?', JULES);
  assert.deepEqual(texts(t), ['Moi aussi!', 'On y va?']);
  assert.deepEqual(
    t.messages.map(m => [m.name, m.mine]),
    [
      ['Fanny', false],
      ['Jules', true],
    ],
  );
  // Léa sees the dream and has said nothing: nobody is told of her.
  for (const who of [JULES, FANNY]) assert.ok(!/Léa|m-lea|acc-/.test(JSON.stringify(await talk(id, who))));
  const l = await talk(id, LEA);
  assert.deepEqual(Object.keys(l).sort(), ['closed', 'me', 'messages', 'name', 'reactions', 'shared']);
  assert.deepEqual(Object.keys(l.messages[0]).sort(), ['created', 'id', 'mine', 'name', 'text']);
  assert.ok(!('own' in (await seen(id, FANNY))), 'nor the count that its owner gets');
  for (const who of [MAX, SAM]) await shut(id, who);
  await shut(id, null, 401, 'account.loginRequired');
  await shut('nope', FANNY);
});

test('never by the secret link, even for a dream it shows', async () => {
  const id = await plant('Par le lien', { audience: 'list' });
  const { link } = await ok('PUT', '/list/link', { on: true }, JULES);
  // Nobody signed in sees it: there is nobody to talk to, and its owner does not write alone.
  await noSay(409, 'talk.notShared', id, 'Seul', JULES);
  await ok('PUT', '/list', { shares: [person('m-fan')] }, JULES);
  await say(id, 'Un mot de Fanny', FANNY);
  const l = await ok('GET', '/link/' + link);
  assert.ok(l.dreams.some(d => d.id === id));
  assert.ok(!/Fanny|unread|talk/.test(JSON.stringify(l)));
  assert.equal((await api('GET', `/link/${link}/dreams/${id}/talk`)).status, 404);
  await shut(id, null, 401, 'account.loginRequired');
  // Whoever has the link and an account does not see the dream for that.
  await shut(id, SAM);
  await ok('PUT', '/list', { shares: [] }, JULES);
  await shut(id, FANNY);
});

test('not on a dream that is private or to sort', async () => {
  for (const more of [{ audience: 'private' }, { ...some('m-fan'), inbox: true }, { audience: 'some', shares: [] }]) {
    const id = await plant('À moi', more);
    const t = await talk(id, JULES);
    assert.deepEqual([t.messages, t.shared, t.closed], [[], false, false]);
    await noSay(409, 'talk.notShared', id, 'Seul', JULES);
    await shut(id, FANNY);
  }
});

test('words only, kept as they are; too long, empty or not text, they are refused', async () => {
  const id = await plant('Du texte');
  const html = '<img src=x onerror="alert(1)"> & \'<b>gras</b>\'';
  assert.deepEqual(texts(await say(id, html, FANNY)), [html]);
  for (const text of ['  ', null, 12, { a: 1 }, ['x']]) await noSay(400, 'dream.bad', id, text, FANNY);
  await noSay(400, 'talk.tooLong', id, 'x'.repeat(LIMITS.message + 1), FANNY);
  await say(id, 'x'.repeat(LIMITS.message), FANNY);
  assert.equal(kept(id).length, 2);
});

test('each erases their own messages; the owner, any one, on their own dream only', async () => {
  const id = await plant('Effacer'),
    other = await plant('Autre rêve');
  const f = (await say(id, 'De Fanny', FANNY)).messages[0].id;
  await say(id, 'De Léa', LEA);
  const j = (await say(id, 'De Jules', JULES)).messages[2].id;
  // Not one's own, or through another dream: nothing goes.
  assert.equal((await ok('DELETE', `/dreams/${id}/talk/${f}`, null, LEA)).messages.length, 3);
  assert.equal((await ok('DELETE', `/dreams/${id}/talk/${j}`, null, FANNY)).messages.length, 3);
  await ok('DELETE', `/dreams/${other}/talk/${f}`, null, JULES);
  const hers = await plant('De Léa', some('m-jules', 'm-fan'), LEA);
  await ok('DELETE', `/dreams/${hers}/talk/${f}`, null, LEA);
  assert.deepEqual(kept(id), ['De Fanny', 'De Léa', 'De Jules']);
  assert.deepEqual(texts(await ok('DELETE', `/dreams/${id}/talk/${f}`, null, FANNY)), ['De Léa', 'De Jules']);
  const l = (await talk(id, JULES)).messages[0].id;
  assert.deepEqual(texts(await ok('DELETE', `/dreams/${id}/talk/${l}`, null, JULES)), ['De Jules']);
});

test('its owner alone closes the discussion: read, no longer written, and one still erases one’s own', async () => {
  const id = await plant('Fermée');
  const f = (await say(id, 'Avant', FANNY)).messages[0].id;
  await no(404, 'dream.notFound', 'PUT', `/dreams/${id}/talk`, { closed: true }, FANNY);
  await no(400, 'dream.bad', 'PUT', `/dreams/${id}/talk`, {}, JULES);
  assert.equal((await ok('PUT', `/dreams/${id}/talk`, { closed: true }, JULES)).closed, true);
  for (const who of [FANNY, JULES]) await noSay(409, 'talk.closed', id, 'Après', who);
  assert.deepEqual(texts(await talk(id, LEA)), ['Avant']);
  assert.equal((await ok('DELETE', `/dreams/${id}/talk/${f}`, null, FANNY)).messages.length, 0);
  await ok('PUT', `/dreams/${id}/talk`, { closed: false }, JULES);
  await say(id, 'Rouverte', FANNY);
});

test('a message not read marks the dream and its list, for each person, until it is read', async () => {
  const id = await plant('Non lu'),
    quiet = await plant('Rien de neuf');
  assert.equal((await own(id)).unread, undefined);
  const first = (await say(id, 'Un', FANNY)).messages[0].id;
  assert.equal((await own(id)).unread, true);
  assert.equal((await own(quiet)).unread, undefined);
  const l = await seen(id, LEA);
  assert.deepEqual([l.unread, l.listUnread], [true, true]);
  assert.equal((await seen(id, FANNY)).unread, undefined, 'one’s own is no news');
  const read = (last, who) => ok('PUT', `/dreams/${id}/talk/read`, { last }, who);
  const last = (await say(id, 'Deux', FANNY)).messages[1].id;
  await read(first, JULES);
  assert.equal((await own(id)).unread, true, 'only up to the one seen');
  await read(last, JULES);
  await read(first, JULES);
  assert.equal((await own(id)).unread, undefined, 'and it never goes back');
  assert.equal((await seen(id, LEA)).unread, true);
  // The last one erased, the next does not take its place among those read.
  await ok('DELETE', `/dreams/${id}/talk/${last}`, null, FANNY);
  await say(id, 'Trois', FANNY);
  assert.equal((await own(id)).unread, true);
  await no(400, 'dream.bad', 'PUT', `/dreams/${id}/talk/read`, {}, JULES);
});

test('whoever loses access reads nothing more; private again, the messages stay for the owner alone', async () => {
  const id = await plant('Accès');
  await say(id, 'Un secret de Fanny', FANNY);
  await ok('PUT', '/dreams/' + id, some('m-lea'), JULES);
  await shut(id, FANNY);
  assert.equal(await seen(id, FANNY), undefined);
  assert.deepEqual(texts(await talk(id, LEA)), ['Un secret de Fanny']);
  // Out of the group, at once.
  app.sql('PL', "UPDATE members SET active=0 WHERE id='m-lea'");
  await shut(id, LEA);
  app.sql('PL', "UPDATE members SET active=1 WHERE id='m-lea'");
  await ok('PUT', '/dreams/' + id, { audience: 'private' }, JULES);
  await shut(id, LEA);
  const t = await talk(id, JULES);
  assert.deepEqual([texts(t), t.shared], [['Un secret de Fanny'], false]);
  await noSay(409, 'talk.notShared', id, 'Seul', JULES);
  await ok('PUT', '/dreams/' + id, some('m-fan'), JULES);
  assert.deepEqual(texts(await talk(id, FANNY)), ['Un secret de Fanny']);
});

test('done, the discussion goes on', async () => {
  const id = await plant('Accompli');
  await say(id, 'Bientôt', FANNY);
  await ok('PUT', '/dreams/' + id, { status: 'done', doneOn: '2026-05-01' }, JULES);
  assert.deepEqual(texts(await say(id, 'Bravo!', LEA)), ['Bientôt', 'Bravo!']);
});

test('in the bin, nobody reads it; brought back, it is whole; erased for good, nothing of it is left', async () => {
  const id = await plant('Corbeille');
  const m = (await say(id, 'Gardé', FANNY)).messages[0].id;
  await ok('PUT', `/dreams/${id}/talk/read`, { last: m }, JULES);
  await ok('DELETE', '/dreams/' + id, null, JULES);
  for (const who of [JULES, FANNY]) await shut(id, who);
  assert.ok(!(await ok('GET', '/shared', null, FANNY)).some(l => l.count > 0 && l.unread && l.name === 'Corbeille'));
  await ok('POST', `/dreams/${id}/restore`, {}, JULES);
  assert.deepEqual(texts(await talk(id, FANNY)), ['Gardé']);
  assert.equal((await own(id)).unread, undefined, 'and what was read still is');
  await ok('DELETE', '/dreams/' + id, null, JULES);
  await ok('GET', '/list', null, JULES);
  assert.deepEqual(kept(id), ['Gardé'], 'for thirty days');
  app.sql('DB', `UPDATE dreams SET deleted='2020-01-01T00:00:00.000Z' WHERE id='${id}'`);
  await ok('GET', '/list', null, JULES);
  assert.deepEqual([kept(id), reads(id)], [[], 0]);
});

test('into a locked category: not erased while a message is there that its owner did not accept to lose', async () => {
  const id = await plant('Vers le jardin');
  await say(id, 'Un', FANNY);
  const { count, last } = (await own(id)).own.talk;
  assert.equal(count, 1);
  // A page from before, which knows of no discussion; then one that names a message of another dream.
  const other = await plant('Ailleurs');
  const wrong = (await say(other, 'Ailleurs', FANNY)).messages[0].id;
  for (const talk of [{}, { talk: null }, { talk: wrong }, { talk: ['x'] }]) assert.equal((await erase(id, talk)).status, 409);
  // Said while the dream was being encrypted.
  await say(id, 'Deux', LEA);
  assert.equal((await erase(id, { talk: last })).body.code, 'dream.changed');
  assert.deepEqual(kept(id), ['Un', 'Deux']);
  assert.deepEqual(texts(await talk(id, FANNY)), ['Un', 'Deux'], 'and nothing else of it has changed');
  assert.equal((await erase(id, { talk: (await own(id)).own.talk.last })).status, 200);
  assert.deepEqual([kept(id), reads(id)], [[], 0]);
  await shut(id, FANNY);
  // Without a discussion, as before.
  assert.equal((await erase(await plant('Sans un mot'), {})).status, 200);
});

test('so many messages in a minute and in a day, those erased included, and so many in a discussion', async () => {
  const id = await plant('Vite', some('m-max')),
    two = await plant('Vite aussi', some('m-max'));
  for (let i = 0; i < LIMITS.messagesMinute; i++) {
    const at = i % 2 ? id : two,
      m = (await say(at, `n° ${i}`, MAX)).messages.at(-1).id;
    await ok('DELETE', `/dreams/${at}/talk/${m}`, null, MAX);
  }
  await noSay(429, 'talk.tooFast', id, 'Encore', MAX);
  await say(id, 'Un autre peut', JULES);
  const hour = new Date(Date.now() - 3_600_000).toISOString();
  app.sql('DB', `UPDATE dream_sends SET at='${hour}'`);
  await say(id, 'Plus tard', MAX);
  const rows = `WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM k WHERE i<${LIMITS.messages}) SELECT`;
  app.sql('DB', `INSERT INTO dream_sends (account,at) ${rows} 'acc-max', '${hour}' FROM k LIMIT ${LIMITS.messagesDay}`);
  await noSay(429, 'talk.tooFast', id, 'Encore', MAX);
  // Two days later, nothing of it is kept.
  app.sql('DB', "UPDATE dream_sends SET at='2020-01-01T00:00:00.000Z'");
  await say(id, 'Un autre jour', MAX);
  assert.equal(app.sql('DB', 'SELECT account FROM dream_sends').length, 1);
  // Nor when nobody writes any more: opening any list clears it.
  app.sql('DB', "UPDATE dream_sends SET at='2020-01-01T00:00:00.000Z'");
  await ok('GET', '/list', undefined, JULES);
  assert.equal(app.sql('DB', 'SELECT account FROM dream_sends').length, 0);
  app.sql(
    'DB',
    `INSERT INTO dream_messages (id,dream_id,author,name,text,created) ${rows} 'k' || i, '${id}', 'x', 'X', 'x', '2020' FROM k`,
  );
  await noSay(400, 'talk.full', id, 'Trop', JULES);
});

test('signed as the page said, or not at all: another account since, or another name', async () => {
  const id = await plant('Signé'),
    was = await signed(id, FANNY),
    post = (body, who) => ['POST', `/dreams/${id}/talk`, { text: 'Bonjour', ...body }, who];
  assert.equal(was.name, 'Fanny');
  assert.notEqual(was.me, (await signed(id, LEA)).me);
  assert.notEqual(was.me, (await signed(await plant('Signé ailleurs'), FANNY)).me, 'nor does it follow someone from dream to dream');
  await no(409, 'talk.otherName', ...post(was, LEA));
  await no(409, 'talk.otherName', ...post({ ...was, name: 'Léa' }, LEA));
  await no(409, 'talk.otherName', ...post({}, FANNY));
  app.sql('PL', "UPDATE members SET name='Fanny T.' WHERE id='m-fan'");
  await no(409, 'talk.otherName', ...post(was, FANNY));
  app.sql('PL', "UPDATE members SET name='Fanny' WHERE id='m-fan'");
  assert.deepEqual(kept(id), []);
  await ok(...post(was, FANNY));
});

test('its owner is alone once everyone it was shared with has left', async () => {
  const id = await plant('Tous partis', some('m-lea'));
  await say(id, 'Un mot', LEA);
  app.sql('PL', "UPDATE members SET active=0 WHERE id='m-lea'");
  assert.equal((await talk(id, JULES)).shared, false);
  await noSay(409, 'talk.notShared', id, 'Seul', JULES);
  app.sql('PL', "UPDATE members SET active=1 WHERE id='m-lea'");
  assert.equal((await talk(id, JULES)).shared, true);
});

test('the migration only adds: what was there is as it was, and the code from before still writes and erases', () => {
  const db = new DatabaseSync(':memory:'),
    files = readdirSync('migrations').sort(),
    mine = files.find(f => f.startsWith('0010')),
    run = f => db.exec(readFileSync('migrations/' + f, 'utf8'));
  // It needs none of those that came just before it.
  for (const f of files) if (f < '0009') run(f);
  const add = id =>
    db.exec(`INSERT INTO dreams (id,owner,title,category,since_kind,created,updated) VALUES ('${id}','acc','Rêve ${id}','joy','year','2020','2020');
      INSERT INTO dream_notes (id,dream_id,text,created) VALUES ('n${id}','${id}','Une note','2020')`);
  add('a');
  const all = () => ['dreams', 'dream_notes', 'dream_shares', 'dream_lists'].map(t => db.prepare(`SELECT * FROM ${t}`).all());
  const was = all();
  run(mine);
  const now = all();
  now[0] = now[0].map(({ talk_closed, ...d }) => {
    assert.equal(talk_closed, 0);
    return d;
  });
  assert.deepEqual(JSON.parse(JSON.stringify(now)), JSON.parse(JSON.stringify(was)));
  add('b');
  db.exec(`INSERT INTO dream_messages (id,dream_id,author,name,text,created) VALUES ('m','b','x','X','x','2020');
    INSERT INTO dream_reads VALUES ('b','x',1); DELETE FROM dreams WHERE id='b'`);
  for (const t of ['dream_messages', 'dream_reads']) assert.equal(db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n, 0);
});

test('the discussion and the shared journal each go by their own rule', async () => {
  const id = await plant('Deux règles', { audience: 'some', shares: [{ ...person('m-fan'), journal: { notes: [] } }, person('m-lea')] });
  const { link } = await ok('PUT', '/list/link', { on: true }, JULES);
  await ok('POST', `/dreams/${id}/notes`, { text: 'Note ouverte', readers: ['m-fan'] }, JULES);
  await ok('POST', `/dreams/${id}/notes`, { text: 'Note à moi', alone: true }, JULES);
  await say(id, 'Un message', JULES);
  // Both see the dream and talk about it; only Fanny reads the note opened to her, and neither the one kept.
  for (const [who, notes] of [
    [FANNY, ['Note ouverte']],
    [LEA, undefined],
  ]) {
    const d = await seen(id, who);
    assert.deepEqual([d.journal?.map(x => x.text), d.unread, d.listUnread], [notes, true, true]);
    assert.deepEqual(texts(await talk(id, who)), ['Un message']);
    assert.ok(!/Note/.test(JSON.stringify(await talk(id, who))), 'no note in the discussion');
    assert.ok(!/Un message/.test(JSON.stringify(d)), 'no message with the dream');
  }
  assert.equal(await seen(id, MAX), undefined);
  await shut(id, MAX);
  // Closing the discussion leaves the journal as it was.
  await ok('PUT', `/dreams/${id}/talk`, { closed: true }, JULES);
  assert.deepEqual(
    (await seen(id, FANNY)).journal.map(x => x.text),
    ['Note ouverte'],
  );
  await ok('PUT', `/dreams/${id}/talk`, { closed: false }, JULES);
  // The secret link gives neither, even of a dream it shows.
  await ok('PUT', '/list', { shares: [{ ...person('m-fan'), journal: { notes: [] } }] }, JULES);
  await ok('PUT', `/dreams/${id}`, { audience: 'list' }, JULES);
  await ok('POST', `/dreams/${id}/notes`, { text: 'Note de la liste', readers: ['m-fan'] }, JULES);
  const by = (await ok('GET', '/link/' + link)).dreams.find(d => d.id === id);
  assert.ok(by && !('journal' in by) && !('unread' in by) && !('own' in by));
  // Léa has lost the dream, and with it both; private again, nobody has either.
  assert.equal(await seen(id, LEA), undefined);
  await shut(id, LEA);
  assert.deepEqual(
    (await seen(id, FANNY)).journal.map(x => x.text),
    ['Note de la liste'],
  );
  await ok('PUT', `/dreams/${id}`, { audience: 'private' }, JULES);
  assert.equal(await seen(id, FANNY), undefined);
  await shut(id, FANNY);
  assert.equal((await own(id)).own.notes.length, 3);
  // Erased for good, nothing of either stays.
  assert.equal((await erase(id, { talk: (await own(id)).own.talk.last })).status, 200);
  assert.deepEqual([kept(id).length, app.sql('DB', `SELECT id FROM dream_notes WHERE dream_id='${id}'`).length], [0, 0]);
  await ok('PUT', '/list', { shares: [] }, JULES);
  await ok('PUT', '/list/link', { on: false }, JULES);
});
