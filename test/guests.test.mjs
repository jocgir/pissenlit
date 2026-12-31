// Someone outside my groups, invited by an address: what waits, who may accept, what they then see and nothing else, how each
// ends it, and every refusal. Run: npm test
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './server.mjs';
import { LIMITS, UNKNOWN } from '../shared/dream.ts';

let app;
const LEA = 'lea@exemple.test',
  FANNY = { kind: 'member', id: 'm-fanny' };
before(async () => {
  // Léa and Paul are in no group; Fanny is in Jules's; Sam has a group of his own.
  app = await startApp(
    ['jules', 'fanny', 'lea', 'paul', 'sam'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules'), ('XX','Ailleurs',$NOW,'acc-sam');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW),
      ('x-sam','XX','Sam','sam@exemple.test',NULL,1,1,0,$NOW);
    INSERT INTO account_emails (email,account_id,confirmed) VALUES ('jules.bis@exemple.test','acc-jules',$NOW);`,
  );
});
after(() => app?.stop());
const move = (email, to) => app.sql('PL', `UPDATE account_emails SET account_id='acc-${to}' WHERE email='${email}'`);
beforeEach(() => {
  app.sql(
    'DB',
    'PRAGMA foreign_keys=ON; DELETE FROM dreams; DELETE FROM dream_shares; DELETE FROM dream_guests; UPDATE dream_lists SET link=NULL',
  );
  app.sql('PL', 'DELETE FROM throttle');
  for (const w of ['lea', 'paul']) move(`${w}@exemple.test`, w);
});

async function api(who, method, path, body) {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { 'accept-language': 'fr', ...(who ? { cookie: `pl_session=t-${who}` } : {}) },
    body: body && JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
}
const ok = async (...a) => {
  const r = await api(...a);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const no = async (status, code, ...a) => {
  const r = await api(...a);
  assert.deepEqual([r.status, r.body.code], [status, code]);
};
const invite = (email = LEA, who = 'jules') => ok(who, 'POST', '/guests', { email });
const guest = (g, more = {}) => ({ kind: 'guest', id: g.id, ...more });
const plant = (more = {}, who = 'jules') => ok(who, 'POST', '/dreams', { title: 'Rêve', category: 'joy', since: UNKNOWN, ...more });
const waiting = async who => (await ok(who, 'GET', '/invitations')).invitations;
const accept = async who => {
  const [i] = await waiting(who);
  await ok(who, 'POST', '/invitations/' + i.id);
};
const sees = async who => {
  const l = (await ok(who, 'GET', '/shared')).find(x => x.name === 'Jules' || x.name === 'jules');
  return l ? (await ok(who, 'GET', '/shared/' + l.id)).dreams.map(d => d.id) : [];
};
/** My list shared with Léa, who accepted; and a dream that follows it. */
const together = async () => {
  const g = await invite();
  await ok('jules', 'PUT', '/list', { shares: [guest(g)] });
  const d = await plant({ audience: 'list' });
  await accept('lea');
  return { g, d };
};
const kept = () => JSON.stringify(app.sql('DB', 'SELECT * FROM dream_guests'));

test('invited, they accept, and see what is shared with them and nothing else; no group is joined', async () => {
  const g = await invite('  LEA@Exemple.test ');
  assert.deepEqual([g.name, /^guest:/.test(g.id), g.waiting > new Date().toISOString()], [LEA, true, true]);
  assert.deepEqual(await waiting('lea'), [], 'nothing is shared with them yet');
  await ok('jules', 'PUT', '/list', { shares: [guest(g)] });
  const a = await plant({ audience: 'list' }),
    b = await plant({ audience: 'private' }),
    c = await plant({ audience: 'some', shares: [FANNY] });
  // The address waits: nothing opens, by the list, a dream, its discussion or its photos.
  const list = app.sql('DB', "SELECT id FROM dream_lists WHERE owner='acc-jules'")[0].id;
  assert.deepEqual(await sees('lea'), []);
  await no(404, 'list.notFound', 'lea', 'GET', '/shared/' + list);
  await no(404, 'dream.notFound', 'lea', 'GET', `/dreams/${a.id}/talk`);
  const v = await ok('lea', 'GET', '/invitations');
  assert.deepEqual([v.me, v.invitations], ['lea', [{ id: g.id, name: 'Jules', email: LEA }]]);
  await accept('lea');
  assert.deepEqual(await sees('lea'), [a.id]);
  for (const d of [b, c]) await no(404, 'dream.notFound', 'lea', 'GET', `/dreams/${d.id}/talk`);
  assert.deepEqual(await ok('lea', 'GET', '/share-options'), []);
  assert.deepEqual((await ok('lea', 'GET', '/session')).groups, []);
  // Whoever shares, by the name they go by; the address is erased.
  const { shares } = (await ok('jules', 'GET', '/list')).own;
  assert.deepEqual(shares, [{ kind: 'guest', id: g.id, name: 'lea', group: '', journal: false, ranks: false }]);
  assert.ok(!kept().includes(LEA));
  // Neither changes anything of it.
  await no(404, 'dream.notFound', 'lea', 'PUT', '/dreams/' + a.id, { title: 'À moi' });
  await no(404, 'dream.notFound', 'lea', 'DELETE', '/dreams/' + a.id);
});

test('one dream only; its discussion, and its journal only if it is chosen', async () => {
  const g = await invite(),
    a = await plant({ audience: 'some', shares: [guest(g)] }),
    b = await plant({ audience: 'some', shares: [guest(g, { journal: { notes: [] } })] });
  await plant({ audience: 'list' });
  await accept('lea');
  for (const d of [a, b]) await ok('jules', 'POST', `/dreams/${d.id}/notes`, { text: 'Une note', readers: [g.id] });
  const [{ id, guest: places }] = await ok('lea', 'GET', '/shared'),
    { dreams } = await ok('lea', 'GET', '/shared/' + id);
  assert.deepEqual(places, [g.id]);
  assert.deepEqual(
    dreams.map(d => [d.id, d.journal?.length]).sort(),
    [
      [a.id, undefined],
      [b.id, 1],
    ].sort(),
  );
  const t = await ok('lea', 'GET', `/dreams/${a.id}/talk`);
  await ok('lea', 'POST', `/dreams/${a.id}/talk`, { text: 'Beau rêve', me: t.me, name: t.name });
  assert.equal((await ok('jules', 'GET', '/list')).dreams.find(d => d.id === a.id).unread, true);
  const mine = await ok('jules', 'GET', `/dreams/${a.id}/talk`);
  assert.deepEqual(
    mine.messages.map(m => [m.name, m.text]),
    [['lea', 'Beau rêve']],
  );
  assert.ok(!JSON.stringify(mine).includes(LEA));
});

test('nothing says whether an address has an account', async () => {
  const known = await invite(LEA),
    member = await invite('fanny@exemple.test'),
    nobody = await invite('personne@exemple.test');
  const shape = ({ id, name, waiting, ...rest }) => [Object.keys(rest), id.length, typeof name, waiting.slice(0, 10)];
  assert.deepEqual(shape(known), shape(nobody));
  assert.deepEqual(shape(member), shape(nobody));
  for (const g of [known, member, nobody])
    assert.deepEqual(await ok('jules', 'GET', '/list/as/' + encodeURIComponent(g.id)), { name: 'Jules', dreams: [], categories: [] });
  await ok('jules', 'PUT', '/list', { shares: [guest(known), guest(nobody)] });
  await plant({ audience: 'list' });
  await plant({ audience: 'some', shares: [FANNY] });
  // « See as… » says the same of all: what they would see.
  const as = async g => (await ok('jules', 'GET', '/list/as/' + encodeURIComponent(g.id))).dreams.length;
  assert.deepEqual([await as(known), await as(nobody), await as(member)], [1, 1, 0]);
});

test('refused to invite: not an address, one of mine, too many in a day, too many that wait, too many in all', async () => {
  for (const email of [undefined, '', 'lea', 'lea@', 5, null]) await no(400, 'account.emailInvalid', 'jules', 'POST', '/guests', { email });
  for (const email of ['jules@exemple.test', 'JULES.bis@exemple.test'])
    await no(400, 'garden.ownAddress', 'jules', 'POST', '/guests', { email });
  await no(401, 'account.loginRequired', null, 'POST', '/guests', { email: LEA });
  assert.equal(kept(), '[]');
  // Again, the same one: longer, not one more.
  const g = await invite();
  app.sql('DB', "UPDATE dream_guests SET expires='2999-01-01T00:00:00.000Z'");
  assert.equal((await invite()).id, g.id);
  for (let i = 2; i < LIMITS.guestInvites; i++) await invite(`p${i}@exemple.test`);
  await no(429, 'garden.tooManyInvites', 'jules', 'POST', '/guests', { email: 'x@exemple.test' });
  await invite(LEA, 'sam');
  app.sql('PL', 'DELETE FROM throttle');
  await invite('p100@exemple.test');
  await no(400, 'guest.tooMany', 'jules', 'POST', '/guests', { email: 'p101@exemple.test' });
  assert.equal((await invite()).id, g.id, 'one that waits already may be asked again');
  app.sql('DB', "UPDATE dream_guests SET account=id, email=NULL, expires=NULL WHERE owner='acc-jules'");
  const more = LIMITS.guests - LIMITS.guestsWaiting;
  app.sql(
    'DB',
    `INSERT INTO dream_guests (id,owner,account,created) VALUES ${Array.from({ length: more }, (_, i) => `('guest:z${i}','acc-jules','z${i}','2026')`)}`,
  );
  await no(400, 'guest.tooMany', 'jules', 'POST', '/guests', { email: 'p102@exemple.test' });
});

test('refused to accept: another account, an address no longer confirmed, my own invitation, one that is over, a second time', async () => {
  const g = await invite(),
    at = '/invitations/' + encodeURIComponent(g.id);
  await ok('jules', 'PUT', '/list', { shares: [guest(g)] });
  for (const w of ['paul', 'fanny', 'sam', 'jules']) {
    assert.deepEqual(await waiting(w), []);
    await no(404, 'guest.notFound', w, 'POST', at);
  }
  await no(401, 'account.loginRequired', null, 'POST', at);
  await no(404, 'guest.notFound', 'lea', 'POST', '/invitations/guest:autre');
  app.sql('PL', `DELETE FROM account_emails WHERE email='${LEA}'`);
  await no(404, 'guest.notFound', 'lea', 'POST', at);
  // The address became mine since.
  app.sql('PL', `INSERT INTO account_emails (email,account_id,confirmed) VALUES ('${LEA}','acc-jules','2026')`);
  assert.deepEqual(await waiting('jules'), []);
  await no(404, 'guest.notFound', 'jules', 'POST', at);
  move(LEA, 'lea');
  app.sql('DB', "UPDATE dream_guests SET expires='2020-01-01T00:00:00.000Z'");
  assert.deepEqual(await waiting('lea'), []);
  await no(404, 'guest.notFound', 'lea', 'POST', at);
  assert.deepEqual((await ok('jules', 'GET', '/list')).own.shares, []);
  await no(404, 'share.bad', 'jules', 'GET', '/list/as/' + encodeURIComponent(g.id));
  // Over, nothing of it is kept, the address least of all.
  assert.deepEqual(await ok('jules', 'GET', '/guests'), []);
  assert.deepEqual([kept(), app.sql('DB', 'SELECT * FROM dream_shares')], ['[]', []]);
  const { d } = await together();
  const again = app.sql('DB', 'SELECT id FROM dream_guests')[0].id;
  move(LEA, 'paul');
  await no(404, 'guest.notFound', 'paul', 'POST', '/invitations/' + encodeURIComponent(again));
  await no(404, 'guest.notFound', 'lea', 'POST', '/invitations/' + encodeURIComponent(again));
  assert.deepEqual([await sees('lea'), await sees('paul')], [[d.id], []], 'the access stays with the account');
});

test('before it is accepted, the invitation goes with the address', async () => {
  const g = await invite();
  await ok('jules', 'PUT', '/list', { shares: [guest(g)] });
  const d = await plant({ audience: 'list' });
  move(LEA, 'paul');
  assert.deepEqual(await waiting('lea'), []);
  await accept('paul');
  assert.deepEqual([await sees('paul'), await sees('lea')], [[d.id], []]);
});

test('ended: by one share, everywhere at once, refused, or left; by nobody else', async () => {
  const { g, d } = await together(),
    at = '/guests/' + encodeURIComponent(g.id),
    own = await plant({ audience: 'some', shares: [guest(g, { journal: { notes: [] } })] });
  await ok('jules', 'POST', `/dreams/${own.id}/notes`, { text: 'Lu', readers: [g.id] });
  await ok('jules', 'PUT', '/list', { shares: [] });
  assert.deepEqual(await sees('lea'), [own.id]);
  await no(404, 'dream.notFound', 'lea', 'GET', `/dreams/${d.id}/talk`);
  for (const w of ['fanny', 'sam', 'paul']) await no(404, 'guest.notFound', w, 'DELETE', at);
  await no(401, 'account.loginRequired', null, 'DELETE', at);
  assert.deepEqual(await sees('lea'), [own.id]);
  await ok('jules', 'DELETE', at);
  assert.deepEqual(await sees('lea'), []);
  await no(404, 'dream.notFound', 'lea', 'GET', `/dreams/${own.id}/talk`);
  assert.deepEqual(
    [kept(), app.sql('DB', 'SELECT * FROM dream_shares'), app.sql('DB', 'SELECT * FROM dream_note_readers')],
    ['[]', [], []],
  );
  await no(404, 'guest.notFound', 'jules', 'DELETE', at);
  // Left by the guest.
  const again = (await together()).g;
  await ok('lea', 'DELETE', '/guests/' + encodeURIComponent(again.id));
  assert.deepEqual([await sees('lea'), (await ok('jules', 'GET', '/list')).own.shares], [[], []]);
  // Refused: not asked again, and whoever invited them is told nothing, since only an account can refuse.
  const third = await invite();
  await ok('jules', 'PUT', '/list', { shares: [guest(third)] });
  await no(404, 'guest.notFound', 'paul', 'DELETE', '/guests/' + encodeURIComponent(third.id));
  await ok('lea', 'DELETE', '/guests/' + encodeURIComponent(third.id));
  assert.deepEqual(await waiting('lea'), []);
  assert.deepEqual(await ok('jules', 'GET', '/guests'), [third]);
  await no(404, 'guest.notFound', 'lea', 'POST', '/invitations/' + encodeURIComponent(third.id));
  await no(404, 'guest.notFound', 'lea', 'DELETE', '/guests/' + encodeURIComponent(third.id));
  assert.deepEqual([(await invite()).id, await waiting('lea')], [third.id, []]);
});

test('invited twice, they are one guest: ending it ends all, and the journal opens no wider', async () => {
  const { g, d } = await together(),
    other = await plant({ audience: 'private' }),
    note = await ok('jules', 'POST', `/dreams/${d.id}/notes`, { text: 'À moi seul' });
  assert.ok(note);
  const twice = await invite();
  await ok('jules', 'PUT', '/list', { shares: [guest(g), guest(twice, { journal: { notes: [] } })] });
  await ok('jules', 'PUT', '/dreams/' + other.id, { audience: 'some', shares: [guest(twice)] });
  await accept('lea');
  assert.deepEqual(
    (await ok('jules', 'GET', '/guests')).map(x => x.id),
    [g.id],
  );
  assert.deepEqual((await sees('lea')).sort(), [d.id, other.id].sort());
  assert.ok(!(await ok('jules', 'GET', '/list')).own.shares[0].journal);
  await ok('jules', 'DELETE', '/guests/' + encodeURIComponent(g.id));
  assert.deepEqual([await sees('lea'), kept(), app.sql('DB', 'SELECT * FROM dream_shares')], [[], '[]', []]);
});

test('a photo is theirs to see while the dream is, and no longer after', async () => {
  const { g, d } = await together(),
    png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), c =>
      c.charCodeAt(0),
    ),
    r = await fetch(`${app.base}/api/dreams/${d.id}/photo/dream`, {
      method: 'PUT',
      headers: { cookie: 'pl_session=t-jules', 'content-type': 'image/png' },
      body: png,
    }),
    { url } = (await r.json()).photos[0],
    status = async () => (await fetch(app.base + url, { headers: { cookie: 'pl_session=t-lea' } })).status;
  assert.equal(await status(), 200);
  await ok('jules', 'DELETE', '/guests/' + encodeURIComponent(g.id));
  assert.equal(await status(), 404);
});

test('become one guest, a page read before still names both: nothing is lost by it, and ending ends all', async () => {
  const { g, d } = await together(),
    own = await plant({ audience: 'private' }),
    twice = await invite();
  await ok('jules', 'PUT', '/dreams/' + own.id, { audience: 'some', shares: [guest(twice)] });
  await accept('lea');
  const listed = async () => (await ok('jules', 'GET', '/list')).own.shares.map(s => s.id);
  await ok('jules', 'PUT', '/list', { shares: [guest(twice), FANNY] });
  assert.deepEqual((await listed()).sort(), [g.id, 'm-fanny'].sort());
  await ok('jules', 'PUT', '/list', { shares: [guest(twice), guest(g)] });
  assert.deepEqual(await listed(), [g.id]);
  await ok('jules', 'PUT', '/dreams/' + own.id, { audience: 'some', shares: [guest(twice)] });
  assert.deepEqual((await sees('lea')).sort(), [d.id, own.id].sort());
  await no(404, 'guest.notFound', 'sam', 'DELETE', '/guests/' + encodeURIComponent(twice.id));
  await ok('jules', 'DELETE', '/guests/' + encodeURIComponent(twice.id));
  assert.deepEqual([await sees('lea'), kept(), app.sql('DB', 'SELECT * FROM dream_shares')], [[], '[]', []]);
});

test('become one guest, a page read before opens no more of the journal, and closes none', async () => {
  const { g } = await together(),
    d = await plant(),
    twice = await invite(),
    both = [guest(g, { journal: { notes: [] } }), guest(twice, { journal: { notes: [] } })];
  await ok('jules', 'PUT', '/dreams/' + d.id, { audience: 'some', shares: both });
  await ok('jules', 'POST', `/dreams/${d.id}/notes`, { text: 'À la première', readers: [g.id] });
  await accept('lea');
  const reads = () => app.sql('DB', 'SELECT target FROM dream_note_readers').map(r => r.target);
  assert.deepEqual(reads(), [g.id]);
  // Said of the second place, which read nothing: not taken for the first.
  await no(409, 'share.changed', 'jules', 'PUT', '/dreams/' + d.id, { audience: 'some', shares: [guest(twice, { journal: 'keep' })] });
  await no(409, 'share.changed', 'jules', 'PUT', '/list', { shares: [guest(twice, { journal: 'keep' })] });
  await ok('jules', 'PUT', '/dreams/' + d.id, {
    audience: 'some',
    shares: [guest(g, { journal: 'keep' }), guest(twice, { journal: 'keep' })],
  });
  assert.deepEqual(reads(), [g.id]);
  // A note for the second place is for whoever it became.
  await ok('jules', 'POST', `/dreams/${d.id}/notes`, { text: 'À la seconde', readers: [twice.id, g.id] });
  assert.deepEqual(reads(), [g.id, g.id]);
  const own = (await ok('jules', 'GET', '/list')).dreams.find(x => x.id === d.id).own,
    note = own.notes[0].id;
  await ok('jules', 'PUT', `/dreams/${d.id}/notes/${note}`, { alone: false, readers: [twice.id] });
  assert.deepEqual(reads(), [g.id, g.id]);
  // Of the journal closed from that page, nothing is left.
  await ok('jules', 'PUT', '/dreams/' + d.id, { audience: 'some', shares: [guest(twice)] });
  assert.deepEqual(reads(), []);
  // In several dreams at once: refused, the page reads again.
  const { updated } = (await ok('jules', 'GET', '/list')).dreams.find(x => x.id === d.id).own;
  await no(409, 'share.changed', 'jules', 'PUT', '/list/audience', {
    sets: [{ audience: 'some', shares: [guest(twice)], dreams: [{ id: d.id, updated }] }],
  });
  // Accepted once.
  await no(404, 'guest.notFound', 'lea', 'POST', '/invitations/' + encodeURIComponent(twice.id));
});

test('refused by one account, an address that is now of another still asks that one', async () => {
  const g = await invite();
  await ok('jules', 'PUT', '/list', { shares: [guest(g)] });
  await ok('lea', 'DELETE', '/guests/' + encodeURIComponent(g.id));
  move(LEA, 'paul');
  assert.equal((await waiting('paul')).length, 1);
  await accept('paul');
  assert.equal((await ok('jules', 'GET', '/guests'))[0].name, 'paul');
});

test('with nothing to see for now, they can still leave', async () => {
  const { g } = await together(),
    quiet = async () => (await ok('lea', 'GET', '/invitations')).quiet;
  assert.deepEqual(await quiet(), []);
  await ok('jules', 'PUT', '/list', { shares: [] });
  assert.deepEqual(
    (await quiet()).map(l => [l.count, l.guest]),
    [[0, [g.id]]],
  );
  await ok('lea', 'DELETE', '/guests/' + encodeURIComponent(g.id));
  assert.deepEqual([await quiet(), kept()], [[], '[]']);
});

test('over, an invitation is erased, and the address invited again starts from nothing', async () => {
  const over = () => app.sql('DB', "UPDATE dream_guests SET expires='2020-01-01T00:00:00.000Z'");
  for (const [who, path] of [
    ['jules', '/list'],
    ['paul', '/invitations'],
  ]) {
    await invite();
    over();
    await ok(who, 'GET', path);
    assert.equal(kept(), '[]', path);
  }
  const g = await invite();
  await ok('jules', 'PUT', '/list', { shares: [guest(g, { journal: { notes: [] } })] });
  await plant({ audience: 'list' });
  over();
  assert.notEqual((await invite()).id, g.id);
  assert.deepEqual([app.sql('DB', 'SELECT * FROM dream_shares'), await waiting('lea')], [[], []]);
});

test('the name is the one they accepted with; « See as… » shows what they see; nothing without an account', async () => {
  const { g, d } = await together();
  app.sql('PL', "UPDATE account_emails SET email='surnom@exemple.test' WHERE email='lea@exemple.test'");
  try {
    await sees('lea');
    assert.deepEqual(await ok('jules', 'GET', '/guests'), [{ id: g.id, name: 'lea' }]);
  } finally {
    app.sql('PL', "UPDATE account_emails SET email='lea@exemple.test' WHERE email='surnom@exemple.test'");
  }
  await plant({ audience: 'private' });
  const as = await ok('jules', 'GET', '/list/as/' + encodeURIComponent(g.id));
  assert.deepEqual(
    as.dreams.map(x => x.id),
    [d.id],
  );
  for (const path of ['/guests', '/invitations']) await no(401, 'account.loginRequired', null, 'GET', path);
});

test('a guest is only of whoever invited them, and a guest is no member', async () => {
  const g = await invite(LEA, 'sam');
  await ok('sam', 'PUT', '/list', { shares: [guest(g)] });
  await accept('lea');
  assert.deepEqual(await ok('jules', 'GET', '/guests'), []);
  await no(404, 'share.bad', 'jules', 'GET', '/list/as/' + encodeURIComponent(g.id));
  // Not mine: never given, whatever it is said to be.
  for (const kind of ['guest', 'member']) {
    await ok('jules', 'PUT', '/list', { shares: [{ kind, id: g.id }] });
    assert.deepEqual(app.sql('DB', "SELECT * FROM dream_shares WHERE owner='acc-jules'"), [], kind);
  }
  for (const kind of ['group', 'family']) {
    const r = await api('jules', 'PUT', '/list', { shares: [{ kind, id: g.id }] });
    assert.ok(r.status === 403 || (r.status === 200 && !app.sql('DB', "SELECT * FROM dream_shares WHERE owner='acc-jules'").length), kind);
  }
  await plant({ audience: 'list' });
  assert.deepEqual(
    (await ok('lea', 'GET', '/shared')).map(l => l.name),
    [],
  );
  // In several dreams at once too.
  const d = await plant();
  await no(409, 'share.changed', 'jules', 'PUT', '/list/audience', {
    sets: [{ audience: 'some', shares: [guest(g)], dreams: [{ id: d.id, updated: d.own.updated }] }],
  });
});

test('« Who sees what » knows them: given, taken away, and put back with their journal', async () => {
  const g = await invite(),
    d = await plant(),
    now = async () => (await ok('jules', 'GET', '/list')).dreams.find(x => x.id === d.id).own,
    set = async (audience, shares) =>
      ok('jules', 'PUT', '/list/audience', { sets: [{ audience, shares, dreams: [{ id: d.id, updated: (await now()).updated }] }] });
  await set('some', [guest(g, { journal: { notes: [] } })]);
  await accept('lea');
  assert.deepEqual(await sees('lea'), [d.id]);
  const { was } = await set('private');
  assert.deepEqual(was[d.id], [guest(g, { journal: { notes: [] } })]);
  assert.deepEqual(await sees('lea'), []);
  await set('some', was[d.id]);
  assert.deepEqual([await sees('lea'), (await now()).shares.map(s => [s.kind, s.journal])], [[d.id], [['guest', true]]]);
});

test('the migration only adds: what was there is as it was, and the code from before gives a guest nothing', () => {
  const db = new DatabaseSync(':memory:'),
    files = readdirSync('migrations').sort(),
    run = f => db.exec(readFileSync('migrations/' + f, 'utf8'));
  for (const f of files) if (f < '0015') run(f);
  db.exec(`INSERT INTO dream_shares (owner,kind,target,group_id) VALUES ('acc','member','m','g');
    INSERT INTO dreams (id,owner,title,category,since_kind,created,updated) VALUES ('a','acc','Rêve','joy','year','2020','2020')`);
  const all = () => JSON.stringify(['dreams', 'dream_shares'].map(t => db.prepare(`SELECT * FROM ${t}`).all())),
    was = all();
  run(files.find(f => f.startsWith('0015')));
  assert.equal(all(), was);
  for (const bad of [
    "'x','o','e',NULL,'2020'",
    "'guest:x','o','e','a',NULL",
    "'guest:x','o',NULL,NULL,NULL",
    "'guest:x','o','e',NULL,NULL",
  ])
    assert.throws(() => db.exec(`INSERT INTO dream_guests (id,owner,email,account,expires,created) VALUES (${bad},'2020')`), /CHECK/);
});
