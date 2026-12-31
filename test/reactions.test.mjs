// Reactions to a shared dream and to its messages (server/reactions.ts): who reacts, who sees whose, one per person, what is
// news and for whom, and what becomes of them when access is lost, the discussion closed, or the dream erased. Made-up people.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { startApp } from './server.mjs';
import { LIMITS } from '../shared/dream.ts';
import { MORE, QUICK } from '../shared/reactions.ts';

let app;
const JULES = 't-jules',
  FANNY = 't-fan',
  LEA = 't-lea',
  MAX = 't-max';
before(async () => {
  app = await startApp(
    ['jules', 'fan', 'lea', 'max'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fan','PG','Fanny','fan@exemple.test',NULL,0,1,0,$NOW),
      ('m-lea','PG','Léa','lea@exemple.test',NULL,0,1,0,$NOW), ('m-max','PG','Max','max@exemple.test',NULL,0,1,0,$NOW);`,
  );
});
after(() => app?.stop());
beforeEach(() => app.sql('DB', 'DELETE FROM dream_sends; DELETE FROM dream_reaction_sends'));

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
const some = (...ids) => ({ audience: 'some', shares: ids.map(id => ({ kind: 'member', id })) });
const plant = async (title, more = some('m-fan', 'm-lea')) =>
  (await ok('POST', '/dreams', { title, category: 'joy', since: { kind: 'unknown', at: null }, ...more }, JULES)).id;
const talk = (id, who) => ok('GET', `/dreams/${id}/talk`, null, who);
const ask = async (id, on, emoji, who) => {
  const { me, name } = await talk(id, who);
  return ['PUT', `/dreams/${id}/reactions`, { on, emoji, me, name }, who];
};
const react = async (id, on, emoji, who) => ok(...(await ask(id, on, emoji, who)));
const noReact = async (status, code, id, on, emoji, who) => no(status, code, ...(await ask(id, on, emoji, who)));
/** Gives the message's id. */
const say = async (id, text, who) => {
  const { me, name } = await talk(id, who);
  return (await ok('POST', `/dreams/${id}/talk`, { text, me, name }, who)).messages.at(-1).id;
};
const said = l => (l ?? []).map(r => `${r.emoji} ${r.name}${r.mine ? ' (me)' : ''}`);
const on = (t, m) => said(t.messages.find(x => x.id === m).reactions);
const rows = id => app.sql('DB', `SELECT account, emoji, message_id FROM dream_reactions WHERE dream_id='${id}' ORDER BY pos`);
const own = async id => (await ok('GET', '/list', null, JULES)).dreams.find(d => d.id === id);
const seen = async (id, who) => {
  for (const l of await ok('GET', '/shared', null, who)) {
    const d = (await ok('GET', '/shared/' + l.id, null, who)).dreams.find(x => x.id === id);
    if (d) return { ...d, listUnread: l.unread };
  }
};
const markSeen = (id, ids, who) => ok('PUT', `/dreams/${id}/reactions/read`, { seen: ids }, who);

test('to a dream: whoever sees it, once each; never its owner, nor anyone else', async () => {
  const id = await plant('Les aurores');
  await react(id, null, '❤️', FANNY);
  const t = await react(id, null, '🙋', LEA);
  assert.deepEqual(said(t.reactions), ['❤️ Fanny', '🙋 Léa (me)']);
  assert.deepEqual(said((await talk(id, JULES)).reactions), ['❤️ Fanny', '🙋 Léa']);
  // Another one takes its place, and the same again changes nothing.
  await react(id, null, '😍', FANNY);
  assert.deepEqual(said((await react(id, null, '😍', FANNY)).reactions), ['😍 Fanny (me)', '🙋 Léa']);
  assert.deepEqual(said((await react(id, null, null, FANNY)).reactions), ['🙋 Léa']);
  await noReact(400, 'dream.bad', id, null, '❤️', JULES);
  for (const [who, status, code] of [
    [MAX, 404, 'dream.notFound'],
    [null, 401, 'account.loginRequired'],
  ]) {
    await no(status, code, 'PUT', `/dreams/${id}/reactions`, { on: null, emoji: '❤️', me: 'x', name: 'Max' }, who);
    await no(status, code, 'PUT', `/dreams/${id}/reactions/read`, { seen: [] }, who);
    await no(status, code, 'DELETE', `/dreams/${id}/reactions/x`, null, who);
  }
  assert.equal(rows(id).length, 1);
  // Nothing of an account, nor of who only looks.
  assert.ok(!/acc-/.test(JSON.stringify(await talk(id, FANNY))));
  assert.deepEqual(Object.keys(t.reactions[0]).sort(), ['emoji', 'id', 'mine', 'name']);
});

test('to a message: everyone in the discussion, the owner included, and only a message of that dream', async () => {
  const id = await plant('Des messages'),
    other = await plant('Ailleurs'),
    m = await say(id, 'On y va?', FANNY),
    far = await say(other, 'Ailleurs', FANNY);
  await react(id, m, '👏', JULES);
  await react(id, m, '👏', FANNY);
  const t = await react(id, m, '😂', LEA);
  assert.deepEqual(on(t, m), ['👏 Jules', '👏 Fanny', '😂 Léa (me)']);
  assert.deepEqual(t.reactions, []);
  await noReact(404, 'react.gone', id, far, '❤️', LEA);
  await noReact(404, 'react.gone', id, 'nope', '❤️', LEA);
  // Through a dream one sees, nothing reaches a message of one that is not.
  const hers = await plant('Pour Max', some('m-max'));
  await noReact(404, 'react.gone', hers, m, '❤️', MAX);
  assert.equal(rows(id).length, 3);
  // Erased, it takes them along.
  await ok('DELETE', `/dreams/${id}/talk/${m}`, null, FANNY);
  assert.deepEqual(rows(id), []);
});

test('only the emojis of the app, signed as the page said', async () => {
  const id = await plant('Rien d’autre');
  for (const x of ['💩', '❤️❤️', '<b>', '', 12, undefined, ['❤️'], { a: 1 }]) await noReact(400, 'dream.bad', id, null, x, FANNY);
  for (const x of [undefined, 12, ['x']]) await noReact(400, 'dream.bad', id, x, '❤️', FANNY);
  const [method, path, b] = await ask(id, null, '❤️', FANNY);
  await no(409, 'talk.otherName', method, path, b, LEA);
  await no(409, 'talk.otherName', method, path, { ...b, emoji: null }, LEA);
  await no(409, 'talk.otherName', method, path, { ...b, name: 'Léa' }, FANNY);
  assert.deepEqual(rows(id), []);
  assert.equal(new Set([...QUICK, ...MORE]).size, QUICK.length + MORE.length);
  for (const x of [...QUICK, ...MORE])
    await react(id, null, x, x.length % 2 ? FANNY : LEA).then(() => app.sql('DB', 'DELETE FROM dream_reaction_sends'));
  assert.equal(rows(id).length, 2);
});

test('each takes away their own; the owner, any on their own dream', async () => {
  const id = await plant('Retirer'),
    other = await plant('Autre');
  await react(id, null, '❤️', FANNY);
  const l = (await react(id, null, '👏', LEA)).reactions,
    [f, lea] = l.map(r => r.id);
  await ok('DELETE', `/dreams/${id}/reactions/${f}`, null, LEA);
  await ok('DELETE', `/dreams/${other}/reactions/${f}`, null, JULES);
  assert.equal(rows(id).length, 2);
  await ok('DELETE', `/dreams/${id}/reactions/${lea}`, null, LEA);
  assert.deepEqual((await ok('DELETE', `/dreams/${id}/reactions/${f}`, null, JULES)).reactions, []);
});

test('a closed discussion: its messages take no new one, nor another in its place; the dream still does', async () => {
  const id = await plant('Fermée'),
    m = await say(id, 'Avant', FANNY);
  await react(id, m, '❤️', LEA);
  await ok('PUT', `/dreams/${id}/talk`, { closed: true }, JULES);
  for (const who of [JULES, FANNY, LEA]) await noReact(409, 'talk.closed', id, m, '😂', who);
  assert.deepEqual(on(await talk(id, FANNY), m), ['❤️ Léa']);
  assert.deepEqual(said((await react(id, null, '😮', FANNY)).reactions), ['😮 Fanny (me)']);
  // One's own still goes, as a message does.
  assert.deepEqual(on(await react(id, m, null, LEA), m), []);
});

test('whoever loses access sees and does nothing more; what they left stays, for the owner alone once private', async () => {
  const id = await plant('Accès'),
    m = await say(id, 'Un mot', JULES);
  await react(id, null, '❤️', FANNY);
  await react(id, m, '😍', FANNY);
  const was = await ask(id, null, '👏', FANNY),
    r = (await talk(id, FANNY)).reactions[0].id;
  await ok('PUT', '/dreams/' + id, some('m-lea'), JULES);
  const shut = async () => {
    await no(404, 'dream.notFound', 'GET', `/dreams/${id}/talk`, null, FANNY);
    await no(404, 'dream.notFound', ...was);
    await no(404, 'dream.notFound', was[0], was[1], { ...was[2], emoji: null }, FANNY);
    await no(404, 'dream.notFound', 'DELETE', `/dreams/${id}/reactions/${r}`, null, FANNY);
    await no(404, 'dream.notFound', 'PUT', `/dreams/${id}/reactions/read`, { seen: [r] }, FANNY);
  };
  await shut();
  assert.deepEqual(said((await talk(id, LEA)).reactions), ['❤️ Fanny']);
  await ok('PUT', '/dreams/' + id, { audience: 'private' }, JULES);
  await shut();
  const t = await talk(id, JULES);
  assert.deepEqual([said(t.reactions), on(t, m)], [['❤️ Fanny'], ['😍 Fanny']]);
  await noReact(409, 'react.notShared', id, m, '❤️', JULES);
  // Shared again, it is as it was.
  await ok('PUT', '/dreams/' + id, some('m-fan'), JULES);
  assert.deepEqual(said((await react(id, null, '👏', FANNY)).reactions), ['👏 Fanny (me)']);
  // In the bin, nobody; brought back, whole.
  await ok('DELETE', '/dreams/' + id, null, JULES);
  await shut();
  await no(404, 'dream.notFound', 'GET', `/dreams/${id}/talk`, null, JULES);
  await ok('POST', `/dreams/${id}/restore`, {}, JULES);
  assert.equal((await talk(id, FANNY)).reactions.length, 1);
});

test('its owner does not react once everyone it was shared with has left', async () => {
  const id = await plant('Tous partis', some('m-max')),
    m = await say(id, 'Un mot', MAX);
  app.sql('PL', "UPDATE members SET active=0 WHERE id='m-max'");
  await noReact(409, 'react.notShared', id, m, '❤️', JULES);
  app.sql('PL', "UPDATE members SET active=1 WHERE id='m-max'");
  assert.deepEqual(on(await react(id, m, '❤️', JULES), m), ['❤️ Jules (me)']);
});

test('never by the secret link', async () => {
  const id = await plant('Par le lien', { audience: 'list' });
  await ok('PUT', '/list', { shares: [{ kind: 'member', id: 'm-fan' }] }, JULES);
  const { link } = await ok('PUT', '/list/link', { on: true }, JULES);
  await react(id, null, '❤️', FANNY);
  const l = await ok('GET', '/link/' + link);
  assert.ok(l.dreams.some(d => d.id === id));
  assert.ok(!/Fanny|❤️|reaction|unread/.test(JSON.stringify(l)));
  await ok('PUT', '/list', { shares: [] }, JULES);
  await ok('PUT', '/list/link', { on: false }, JULES);
});

test('news: for the owner on their dream, for its author on a message, until seen or taken away', async () => {
  const id = await plant('Du nouveau');
  const m = await say(id, 'De Léa', LEA);
  await ok('PUT', `/dreams/${id}/talk/read`, { last: m }, JULES);
  await ok('PUT', `/dreams/${id}/talk/read`, { last: m }, FANNY);
  assert.equal((await own(id)).unread, undefined);
  // On Léa's message: hers alone; on the dream: Jules's alone.
  const r1 = (await react(id, m, '👏', FANNY)).messages[0].reactions[0].id;
  assert.equal((await own(id)).unread, undefined);
  assert.equal((await seen(id, FANNY)).unread, undefined, 'one’s own is no news');
  const l = await seen(id, LEA);
  assert.deepEqual([l.unread, l.listUnread], [true, true]);
  assert.equal((await talk(id, LEA)).messages[0].reactions[0].news, true);
  assert.equal((await talk(id, JULES)).messages[0].reactions[0].news, undefined);
  const r2 = (await react(id, null, '❤️', FANNY)).reactions[0].id;
  assert.equal((await own(id)).unread, true);
  assert.equal((await talk(id, JULES)).reactions[0].news, true);
  // Those of another dream mark nothing here.
  await markSeen(await plant('Autre'), [r1, r2], JULES);
  assert.equal((await own(id)).unread, true);
  await markSeen(id, [r2], JULES);
  assert.equal((await own(id)).unread, undefined);
  // Another emoji in its place is no news; taken away and given anew, it is.
  await react(id, null, '😍', FANNY);
  assert.equal((await own(id)).unread, undefined);
  await react(id, null, null, FANNY);
  await react(id, null, '❤️', FANNY);
  assert.equal((await own(id)).unread, true);
  await react(id, null, null, FANNY);
  assert.equal((await own(id)).unread, undefined, 'taken away, its news goes too');
  await react(id, m, null, FANNY);
  assert.equal((await seen(id, LEA)).unread, undefined);
  // One's own message, one's own reaction.
  await react(id, m, '😂', LEA);
  assert.equal((await seen(id, LEA)).unread, undefined);
  for (const b of [{}, { seen: 'x' }, { seen: [1] }]) await no(400, 'dream.bad', 'PUT', `/dreams/${id}/reactions/read`, b, JULES);
});

test('into a locked category: not erased while a reaction is there that its owner did not accept to lose', async () => {
  const id = await plant('Vers le jardin');
  const erase = async more => {
    const d = await own(id);
    return api(
      'POST',
      `/dreams/${id}/erase`,
      { updated: d.own.updated, notes: [], photos: [], talk: d.own.talk?.last ?? null, ...more },
      JULES,
    );
  };
  await react(id, null, '❤️', FANNY);
  const first = (await own(id)).own.talk;
  assert.deepEqual([first.count, first.last, first.reactions.count], [0, null, 1]);
  // A page from before, which knows of no reaction.
  assert.equal((await erase({})).body.code, 'dream.changed');
  const m = await say(id, 'Un mot', FANNY);
  await react(id, m, '👏', JULES);
  assert.equal((await erase({ reactions: first.reactions.last })).status, 409);
  assert.equal(rows(id).length, 2);
  const { reactions } = (await own(id)).own.talk;
  assert.equal(reactions.count, 2);
  await markSeen(id, [first.reactions.last], JULES);
  assert.equal((await erase({ reactions: reactions.last })).status, 200);
  assert.deepEqual(rows(id), []);
  assert.deepEqual(app.sql('DB', `SELECT account FROM dream_reaction_reads WHERE dream_id='${id}'`), []);
});

test('thirty days in the bin, they go with the dream', async () => {
  const id = await plant('Corbeille');
  await react(id, null, '❤️', FANNY);
  await ok('DELETE', '/dreams/' + id, null, JULES);
  await ok('GET', '/list', null, JULES);
  assert.equal(rows(id).length, 1);
  app.sql('DB', `UPDATE dreams SET deleted='2020-01-01T00:00:00.000Z' WHERE id='${id}'`);
  await ok('GET', '/list', null, JULES);
  assert.deepEqual(rows(id), []);
});

test('so many in a minute and in a day, those taken away included; taking away is always possible', async () => {
  const id = await plant('Vite');
  for (let i = 0; i < LIMITS.reactionsMinute; i++) {
    await react(id, null, QUICK[i % 2], FANNY);
    if (i % 3 === 0) await react(id, null, null, FANNY);
  }
  await noReact(429, 'react.tooFast', id, null, '😮', FANNY);
  await react(id, null, null, FANNY);
  await react(id, null, '❤️', LEA);
  const hour = new Date(Date.now() - 3_600_000).toISOString();
  app.sql('DB', `UPDATE dream_reaction_sends SET at='${hour}'`);
  await react(id, null, '❤️', FANNY);
  app.sql(
    'DB',
    `INSERT INTO dream_reaction_sends (account,at) WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM k WHERE i<${LIMITS.reactionsDay}) SELECT 'acc-fan', '${hour}' FROM k`,
  );
  await noReact(429, 'react.tooFast', id, null, '😮', FANNY);
  // Nothing of it is kept after a day.
  app.sql('DB', "UPDATE dream_reaction_sends SET at='2020-01-01T00:00:00.000Z'");
  await ok('GET', '/list', null, JULES);
  assert.deepEqual(app.sql('DB', 'SELECT account FROM dream_reaction_sends'), []);
});

test('the migration only adds, and the code from before still erases', () => {
  const db = new DatabaseSync(':memory:'),
    files = readdirSync('migrations').sort(),
    run = f => db.exec(readFileSync('migrations/' + f, 'utf8'));
  for (const f of files) if (f < '0018') run(f);
  const tables = () =>
    db
      .prepare('SELECT name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY name')
      .all()
      .map(x => ({ ...x }));
  const was = tables();
  run(files.find(f => f.startsWith('0018')));
  const now = tables();
  assert.deepEqual(
    now.filter(x => !/^dream_reaction/.test(x.name)),
    was,
  );
  db.exec(`INSERT INTO dreams (id,owner,title,category,since_kind,created,updated) VALUES ('a','acc','Rêve','joy','year','2020','2020');
    INSERT INTO dream_messages (id,dream_id,author,name,text,created) VALUES ('m','a','x','X','x','2020'), ('n','a','x','X','x','2020');
    INSERT INTO dream_reactions (id,dream_id,message_id,account,name,emoji,created) VALUES
      ('1','a',NULL,'x','X','❤️','2020'), ('2','a','m','x','X','❤️','2020'), ('3','a','n','x','X','❤️','2020');
    INSERT INTO dream_reaction_reads VALUES ('a','acc',1)`);
  const left = t => db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
  db.exec("DELETE FROM dream_messages WHERE id='m'");
  assert.equal(left('dream_reactions'), 2);
  db.exec("DELETE FROM dreams WHERE id='a'");
  assert.deepEqual([left('dream_reactions'), left('dream_reaction_reads')], [0, 0]);
});
