// The discussions of a locked category: the page's own code (src/ui/garden/) against the app on throwaway databases, as its
// owner, its guest, one who no longer is, and strangers. Every request and answer is kept, and searched for anything in clear.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import './keys.mjs';
import { startApp } from './server.mjs';
import { LIMITS, UNKNOWN } from '../shared/dream.ts';
import { GARDEN, TOKEN_HEADER } from '../shared/garden.ts';
import { b64, newCode, newId, random, seal, sealJson, unb64, Unopened, useDataKey } from '../src/ui/garden/crypto.ts';
import { copyId, openSaid, sealSaid } from '../src/ui/garden/said.ts';
import { acceptInvite, createGarden, Damaged, openMine, openTheirs, readGardens, Unheard, Untold } from '../src/ui/garden/vault.ts';
import { makeBackup, NotBackup, openBackupWith, restoreAll, restoreBackup, whoReads } from '../src/ui/garden/backup.ts';
import { Ring } from '../src/ui/garden/ring.ts';

const PASS = 'quatre canards sous la pluie',
  THEIRS = 'la rivière est douce en juin',
  // Made up; none may be found anywhere in clear.
  WORDS = ['On prend le train de nuit ?', 'Avec le parapluie violet', 'Je garde les billets', 'Un mot de Max'];
let app;
const traffic = [];
/** What each request goes through first. `after`: once it is done, before its answer is given. */
let hook = null,
  afterwards = null;
async function send(who, method, path, body, token) {
  await hook?.(method, path, who);
  const headers = { cookie: `pl_session=t-${who}`, ...(token ? { [TOKEN_HEADER]: token } : {}) };
  const r = await fetch(app.base + '/api' + path, { method, headers, body });
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (path.startsWith('/garden')) traffic.push(Buffer.from(path), Buffer.from(body ?? ''), Buffer.from(bytes));
  await afterwards?.(method, path, who);
  if (r.ok) return bytes;
  const e = JSON.parse(Buffer.from(bytes).toString());
  throw Object.assign(new Error(e.error), { code: e.code, status: r.status });
}
/** `token`: the last one shown, to ask by hand for what the page never does. */
const wire = who => {
  const w = {
    token: undefined,
    call: async (method, path, body, token) => {
      if (token) w.token = token;
      return JSON.parse(
        Buffer.from(await send(who, method, path, body === undefined ? undefined : JSON.stringify(body), token)).toString(),
      );
    },
    bytes: (path, body, token) => send(who, body ? 'PUT' : 'GET', path, body, token),
  };
  return w;
};
const device = () => {
  const m = new Map();
  return { get: id => m.get(id) ?? 0, set: (id, r) => void m.set(id, r) };
};
const J = wire('jules'),
  F = wire('fanny'),
  M = wire('max'),
  S = wire('sam');
/** The data keys the pages use, taken as they come in: for what a guest could seal by hand. */
const keys = [],
  importKey = crypto.subtle.importKey.bind(crypto.subtle);
crypto.subtle.importKey = async (...a) => {
  const k = await importKey(...a);
  if (a[2] === 'AES-GCM' && a[1].length === 32) keys.push(k);
  return k;
};
/** A message that no page writes, from whoever is a guest there: `clear` as it is, without padding. */
async function byHand(w, g, entry, clear) {
  const [m] = (await w.call('GET', `/garden/${g.id}/messages`)).messages,
    mid = newId();
  let key;
  for (const k of keys)
    await openSaid(k, g.id, g.gen, m).then(
      () => (key = k),
      () => {},
    );
  assert.ok(key);
  const data = b64(await seal(key, ['message', g.id, g.gen, entry, mid, 'guest', g.gen, 0], clear));
  await w.call('POST', `/garden/${g.id}/messages`, { format: GARDEN.format, gen: g.gen, id: mid, entry, data }, w.token);
  return mid;
}
/** `{at, text}` in exactly 1 KB, filled with one byte. */
const packed = byte => {
  const clear = new Uint8Array(1024).fill(byte);
  clear.set(Buffer.from('{"at":"2026-01-02T03:04:05.000Z","text":"'));
  clear.set(Buffer.from('"}'), 1022);
  return clear;
};
const content = title => ({ title, text: '', since: UNKNOWN, status: 'someday', created: '2026-01-02T03:04:05.000Z' });
const refused = (code, p) => assert.rejects(p, e => e.code === code || assert.fail(`${e.code ?? e} instead of ${code}`));
const said = (g, e) => g.talkOf(e).messages.map(m => [m.by, m.text]);
const rows = (where = '1', what = '*') =>
  app.sql('DB', `SELECT ${what} FROM dream_garden_messages WHERE ${where} ORDER BY garden, gen, pos`);
const open = async () => {
  const g = await openMine(J, device(), (await readGardens(J)).mine, { passphrase: PASS });
  await g.loadTalk();
  return g;
};
const partner = member => app.sql('PL', `UPDATE partners SET partner_id='${member}' WHERE member_id='m-jules'`);
/** Someone of the group comes in, and has read the discussions. */
async function letIn(g, w, member, told = false) {
  partner(member);
  const code = await g.invite({ member }, told),
    v = (await readGardens(w)).others.find(o => o.id === g.id),
    f = await acceptInvite(w, device(), v, code, THEIRS);
  await f.loadTalk();
  return f;
}
/** What was said in this file does not count against the next test. */
beforeEach(() => app?.sql('DB', 'DELETE FROM dream_sends'));

let id, first, second;
before(async () => {
  app = await startApp(
    ['jules', 'fanny', 'max', 'sam'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules'), ('AUTRE','Bureau',$NOW,NULL);
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW),
      ('m-max','PG','Max','max@exemple.test',NULL,0,1,0,$NOW), ('m-sam','AUTRE','Sam','sam@exemple.test',NULL,1,1,0,$NOW);
    INSERT INTO partners (member_id,partner_id) VALUES ('m-jules','m-fanny');`,
  );
  const g = await createGarden(J, device(), PASS, newCode());
  id = g.id;
  first = await g.save(null, 0, content('Un'), []);
  second = await g.save(null, 0, content('Deux'), []);
});
after(() => app?.stop());

test('without anyone else, nobody writes; then both do, each signed by their token, and each sees what is new', async () => {
  const g = await open();
  assert.equal(g.talkOf(first).shared, false);
  await refused('talk.notShared', g.say(first, WORDS[0]));
  const f = await letIn(g, F, 'm-fanny');
  await g.say(first, WORDS[0]);
  await f.loadTalk();
  assert.deepEqual(said(f, first), [['them', WORDS[0]]]);
  assert.equal(f.talkOf(first).unread, true);
  assert.equal(f.talkOf(second).unread, false);
  await f.readTalk(first, f.talkOf(first).last);
  assert.equal(f.talkOf(first).unread, false);
  await f.say(first, `  ${WORDS[1]} `);
  await g.loadTalk();
  assert.deepEqual(said(g, first), [
    ['me', WORDS[0]],
    ['them', WORDS[1]],
  ]);
  assert.deepEqual([g.talkOf(first).unread, g.talkOf(first).shared, g.talkOf(first).closed], [true, true, false]);
  await g.readTalk(first, g.talkOf(first).last);
  // On another device of each.
  const again = await open(),
    theirs = await openTheirs(F, device(), (await readGardens(F)).others[0], THEIRS);
  await theirs.loadTalk();
  assert.deepEqual([again.talkOf(first).unread, theirs.talkOf(first).unread], [false, false]);
  // Nothing but this is known of them.
  assert.deepEqual(rows('1', 'entry, guest, since, how, bytes'), [
    { entry: first, guest: 0, since: 1, how: 0, bytes: 1053 },
    { entry: first, guest: 1, since: 1, how: 0, bytes: 1053 },
  ]);
});

test('two devices read at the same time: the furthest is kept', async () => {
  const a = await open(),
    b = await open();
  a.close();
  const c = await open();
  await b.readTalk(second, 1);
  await c.readTalk(first, 7);
  const d = await open();
  await d.readTalk(second, 2);
  const kept = app.sql('DB', 'SELECT guest, length(data) n FROM dream_garden_reads ORDER BY guest');
  assert.deepEqual(kept, [
    { guest: 0, n: 1053 },
    { guest: 1, n: 1053 },
  ]);
  // Marks that no longer open lose nothing: all is new again.
  const was = app.sql('DB', 'SELECT hex(data) d FROM dream_garden_reads WHERE guest=0')[0].d;
  app.sql('DB', 'UPDATE dream_garden_reads SET data=(SELECT data FROM dream_garden_reads WHERE guest=1) WHERE guest=0');
  assert.equal((await open()).talkOf(first).unread, true);
  app.sql('DB', `UPDATE dream_garden_reads SET data=x'${was}' WHERE guest=0`);
});

test('an answer lost: the message is there once, even said again later', async () => {
  const g = await open(),
    n = rows().length;
  let lost = 2;
  afterwards = (m, p) => {
    if (p.endsWith('/messages') && m === 'POST' && lost-- > 0) throw new Error('no answer');
  };
  await g.say(second, WORDS[2]);
  assert.equal(rows().length, n + 1);
  // None of the tries has an answer; the same words are then sent as the same message.
  lost = 4;
  await assert.rejects(g.say(second, 'Deux fois'));
  afterwards = null;
  await g.say(second, 'Deux fois');
  assert.equal(rows().length, n + 2);
  assert.deepEqual(said(g, second), [
    ['me', WORDS[2]],
    ['me', 'Deux fois'],
  ]);
  // Said again on purpose, it is another one.
  await g.say(second, 'Deux fois');
  assert.equal(rows().length, n + 3);
});

test('each erases their own, the owner any; closed, nobody writes', async () => {
  const g = await open(),
    [v] = (await readGardens(F)).others,
    f = await openTheirs(F, device(), v, THEIRS);
  await f.loadTalk();
  const mine = f.talkOf(first).messages.find(m => m.by === 'them').id,
    n = rows().length;
  await f.eraseSaid([mine]);
  assert.equal(rows().length, n, 'not someone else’s');
  await f.loadTalk();
  assert.equal(f.talkOf(first).messages.length, 2);
  await f.say(first, 'À reprendre');
  await f.eraseSaid([f.talkOf(first).messages.at(-1).id]);
  await g.loadTalk();
  assert.equal(rows().length, n);
  // A place is never given twice.
  const last = app.sql('DB', `SELECT said FROM dream_gardens WHERE id='${id}'`)[0].said;
  await f.say(first, 'Encore');
  assert.equal(f.talkOf(first).last, last + 1);
  await g.loadTalk();
  await g.eraseSaid([g.talkOf(first).messages.at(-1).id]);
  await f.loadTalk();
  assert.equal(f.talkOf(first).messages.length, 2, 'what was erased goes from the other page');

  await g.closeTalk(first, true);
  await refused('talk.closed', g.say(first, 'Non'));
  await refused('talk.closed', f.say(first, 'Non'));
  await f.loadTalk();
  assert.equal(f.talkOf(first).closed, true);
  await assert.rejects(f.closeTalk(first, false), Unopened);
  // An entry saved again stays closed.
  const e = g.entries.get(first);
  await g.save(first, e.version, { ...e.content, text: 'Autrement' }, []);
  await g.loadTalk();
  assert.equal(g.talkOf(first).closed, true);
  await g.closeTalk(first, false);
});

test('a guest writes messages and nothing else; a session alone, or a stranger, does nothing', async () => {
  const [v] = (await readGardens(F)).others,
    f = await openTheirs(F, device(), v, THEIRS);
  await f.loadTalk();
  await f.readTalk(second, f.talkOf(second).last);
  const token = F.token,
    sealed = b64(await sealJson(await useDataKey(random(32)), ['message', id], {})),
    say = { format: GARDEN.format, gen: 1, id: newId(), entry: first, data: sealed },
    owners = [
      ['PUT', `/garden/${id}/entries/${first}/talk`, { closed: true }],
      ['POST', `/garden/${id}/messages/copies`, {}],
      ['PUT', `/garden/${id}/rotation/messages`, {}],
      ['GET', `/garden/${id}/incoming?dream=x`],
      ['POST', `/garden/${id}/changes`, {}],
    ],
    both = [
      ['POST', `/garden/${id}/messages`, say],
      ['POST', `/garden/${id}/messages/erase`, { ids: rows().map(m => m.id) }],
      ['PUT', `/garden/${id}/reads`, { was: null, data: sealed }],
    ],
    before = rows();
  for (const [m, p, b] of owners) await refused('garden.notFound', F.call(m, p, b, token));
  for (const [m, p, b] of [...owners, ...both]) {
    await refused('garden.locked', J.call(m, p, b));
    // The guest's token is not the owner's.
    await refused('garden.locked', J.call(m, p, b, token));
    for (const w of [M, S]) await refused('garden.notFound', w.call(m, p, b, token));
  }
  for (const [m, p, b] of both) await refused('garden.locked', F.call(m, p, b));
  for (const w of [M, S]) await refused('garden.notFound', w.call('GET', `/garden/${id}/messages`));
  assert.deepEqual(rows(), before);
  // Neither words in clear, nor another field, nor the author.
  for (const wrong of [
    { text: 'x' },
    { guest: 0 },
    { data: b64(Buffer.from('x'.repeat(1053))) },
    { data: b64(random(1000)) },
    { entry: 'x' },
  ])
    await refused('garden.bad', F.call('POST', `/garden/${id}/messages`, { ...say, id: newId(), ...wrong }, token));
  await refused('garden.oldPage', F.call('POST', `/garden/${id}/messages`, { ...say, format: GARDEN.format - 1 }, token));
  // An id there already is not taken over.
  await refused('garden.changed', F.call('POST', `/garden/${id}/messages`, { ...say, id: before[0].id }, token));
  assert.deepEqual(rows(), before);
});

test('of a deleted entry a guest gets nothing and nobody writes; brought back, its messages are there', async () => {
  const g = await open(),
    f = await openTheirs(F, device(), (await readGardens(F)).others[0], THEIRS),
    n = g.talkOf(second).messages.length;
  await f.loadTalk();
  assert.equal(f.talkOf(second).messages.length, n);
  await g.remove(second, g.entries.get(second).version);
  await f.loadTalk();
  assert.equal(f.talkOf(second).messages.length, 0);
  await refused('garden.changed', f.say(second, 'Non'));
  await refused('garden.changed', g.say(second, 'Non'));
  await g.loadTalk();
  assert.equal(g.talkOf(second).messages.length, n, 'they stay with it');
  await g.restore(second);
  await f.loadTalk();
  assert.equal(f.talkOf(second).messages.length, n);
});

test('its owner accepts to lose what they read, not what was said since', async () => {
  const g = await open(),
    f = await openTheirs(F, device(), (await readGardens(F)).others[0], THEIRS),
    { last } = g.talkOf(second),
    { version } = g.entries.get(second),
    { rev } = g;
  await f.say(second, 'Attends !');
  let tries = 0;
  hook = (m, p) => {
    if (p.endsWith('/changes')) tries++;
  };
  await refused('garden.talkNew', g.remove(second, version, last));
  hook = null;
  assert.equal(tries, 1, 'not tried again by itself');
  await g.load();
  assert.deepEqual([g.rev, g.entries.has(second)], [rev, true]);
  await g.loadTalk();
  await g.remove(second, version, g.talkOf(second).last);
  await g.restore(second);
});

test('moved, given to someone else, or taken from another data key, a message does not open', async () => {
  const key = await useDataKey(random(32)),
    m = { id: newId(), entry: first, pos: 1, guest: 0, since: 3, how: 0, created: '' },
    text = WORDS[0],
    at = new Date().toISOString(),
    sealed = { ...m, data: await sealSaid(key, id, 4, m, { text, at }) };
  assert.equal((await openSaid(key, id, 4, sealed)).text, text);
  for (const other of [{ id: newId() }, { entry: second }, { guest: 1 }, { since: 4 }, { how: 1 }, { data: b64(random(1053)) }])
    await assert.rejects(openSaid(key, id, 4, { ...sealed, ...other }), Unopened);
  await assert.rejects(openSaid(key, newId(), 4, sealed), Unopened);
  await assert.rejects(openSaid(key, id, 5, sealed), Unopened);
  // Whoever has the key may have put anything in it.
  for (const wrong of [
    null,
    'x',
    {},
    { text },
    { text: 1, at },
    { text, at: 'hier' },
    { text: ' ', at },
    { text: 'x'.repeat(LIMITS.message + 1), at },
  ]) {
    const data = b64(await sealJson(key, ['message', id, 4, first, m.id, 'owner', 3, 0], wrong));
    await assert.rejects(openSaid(key, id, 4, { ...m, data }), Unopened);
  }

  // The same, in the database: said, and given up only when asked.
  const [a, b] = rows(`entry='${first}'`, 'id, guest, entry'),
    swap = (what, back) => app.sql('DB', `UPDATE dream_garden_messages SET ${back ? back : what} WHERE id='${a.id}'`);
  for (const [what, back] of [
    ['guest=1-guest', 'guest=1-guest'],
    [`entry='${second}'`, `entry='${first}'`],
    ['since=since+1', 'since=since-1'],
    ['how=2', 'how=0'],
  ]) {
    swap(what);
    const g = await open();
    assert.deepEqual(g.mute, [a.id], what);
    assert.ok(![...g.talkOf(first).messages, ...g.talkOf(second).messages].some(x => x.id === a.id));
    swap('', back);
  }
  assert.ok(b);
  assert.deepEqual((await open()).mute, []);
});

test('a longest message goes through whatever is in it; limits are said', async () => {
  const g = await open();
  const hard = '\u0001'.repeat(LIMITS.message - 1) + 'é';
  await g.say(first, hard);
  assert.equal(g.talkOf(first).messages.at(-1).text, hard);
  assert.equal(rows(`length(data)>${GARDEN.messageBytes}`).length, 0);
  await refused('talk.tooLong', g.say(first, 'x'.repeat(LIMITS.message + 1)));
  await g.eraseSaid([g.talkOf(first).messages.at(-1).id]);
  // Fill, as rows that no page wrote.
  const fill = (n, bytes, guest = 0, gen = 1) =>
      app.sql(
        'DB',
        `WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c WHERE n<${n}) INSERT INTO dream_garden_messages
        SELECT '${id}', ${gen}, printf('plein%011d', n), '${first}', 0, ${guest}, 1, 0, '', ${bytes}, x'01' FROM c`,
      ),
    empty = () => app.sql('DB', "DELETE FROM dream_garden_messages WHERE id LIKE 'plein%'");
  fill(GARDEN.messages, 1);
  await refused('talk.full', g.say(first, 'Un de trop'));
  empty();
  fill(1, GARDEN.talkBytes);
  await refused('garden.talkFull', g.say(first, 'Plus de place'));
  empty();
  app.sql('DB', 'DELETE FROM dream_sends');
  for (let i = 0; i < GARDEN.sendsMinute; i++) await g.say(first, `Vite ${i}`);
  await refused('garden.talkFast', g.say(first, 'Trop vite'));
  await g.eraseSaid(
    g
      .talkOf(first)
      .messages.filter(m => m.text.startsWith('Vite'))
      .map(m => m.id),
  );
});

test('by pages, whatever their number', async () => {
  const g = await open(),
    asked = [],
    all = rows(`entry='${first}'`).length,
    text = i => `Page ${i}`;
  // Written by the page's own code, without waiting minutes for each ten.
  for (let i = 0; i < GARDEN.talkPage + 5; i++) {
    if (i % 9 === 0) app.sql('DB', 'DELETE FROM dream_sends');
    await g.say(first, text(i));
  }
  hook = (m, p) => {
    if (p.includes('/messages?')) asked.push(p.split('=')[1]);
  };
  const h = await open();
  hook = null;
  assert.equal(asked.length, 2);
  assert.deepEqual(
    said(h, first)
      .slice(all)
      .map(m => m[1]),
    Array.from({ length: GARDEN.talkPage + 5 }, (_, i) => text(i)),
  );
  await h.eraseSaid(
    h
      .talkOf(first)
      .messages.filter(m => m.text.startsWith('Page'))
      .map(m => m.id),
  );
});

test('the end of an access, stopped at every step and done again: nothing is lost, and nobody writes meanwhile', async () => {
  const f = await openTheirs(F, device(), (await readGardens(F)).others[0], THEIRS);
  let g = await open();
  await f.say(first, WORDS[1]);
  await g.loadTalk();
  const texts = x => [first, second].map(e => x.talkOf(e).messages.map(m => [m.id, m.pos, m.guest, m.since, m.text, m.at])),
    was = texts(g),
    { gen } = g;
  assert.ok(was.flat().length > 4);
  let steps = 0;
  for (let stop = 0; ; stop++) {
    let n = 0;
    hook = () => {
      if (n++ === stop) throw Object.assign(new Error('stop'), { code: 'stop' });
    };
    const e = await g.endAccess().catch(x => x);
    hook = null;
    if (!e) break;
    assert.equal(e.code, 'stop');
    steps++;
    g = await open();
    assert.deepEqual(texts(g), was, `stopped at ${stop}`);
    assert.deepEqual(g.mute, []);
    // Stopped once the new key was in use, before it was read back: it is done.
    if (g.gen > gen) break;
    if (stop) {
      await refused('talk.notShared', g.say(first, 'Non'));
      await assert.rejects(f.say(first, 'Non'), x => ['garden.notFound'].includes(x.code));
    }
  }
  assert.ok(steps > 6, `${steps} steps`);
  g = await open();
  assert.equal(g.gen, gen + 1);
  assert.deepEqual(texts(g), was);
  assert.deepEqual(rows('1', 'DISTINCT gen'), [{ gen: gen + 1 }]);
  assert.deepEqual(app.sql('DB', 'SELECT guest FROM dream_garden_reads'), [{ guest: 0 }], 'the guest’s marks go with them');
  // What my own marks say is still so.
  assert.equal(g.talkOf(second).shared, false);
  assert.ok(g.talkOf(first).messages.some(m => m.by === 'before'));
  assert.ok(!g.talkOf(first).messages.some(m => m.by === 'them'));
});

test('someone new is told of by their own words only, and comes once the owner knows what they will read', async () => {
  const g = await open();
  partner('m-max');
  await assert.rejects(g.invite({ member: 'm-max' }), Untold);
  // Messages that its page did not know of yet are read first; and the server refuses all the same, without a word of an old version.
  const fresh = await openMine(J, device(), (await readGardens(J)).mine, { passphrase: PASS });
  await assert.rejects(fresh.invite({ member: 'm-max' }), Untold);
  const ask = told => ({ member: 'm-max', gen: g.gen, invite: b64(random(77)), proof: b64(random(32)), token: b64(random(32)), ...told });
  await refused('garden.changed', J.call('POST', `/garden/${id}/guest`, ask({ told: false }), J.token));
  await refused('garden.oldPage', J.call('POST', `/garden/${id}/guest`, ask({}), J.token));
  const x = await letIn(g, M, 'm-max', true);
  await x.say(first, WORDS[3]);
  const by = g => g.talkOf(first).messages.map(m => m.by);
  assert.deepEqual([by(x).filter(b => b === 'me').length, by(x).at(-1)], [1, 'me']);
  assert.ok(by(x).includes('before') && by(x).includes('them'));
  await g.loadTalk();
  assert.equal(by(g).filter(b => b === 'them').length, 1);
  // Nor do they erase what the one before said.
  const old = x.talkOf(first).messages.find(m => m.by === 'before'),
    n = rows().length;
  await x.eraseSaid([old.id]);
  assert.equal(rows().length, n);
});

test('a message said as the access ends, another erased meanwhile, and a copy that is missing at the end', async () => {
  const g = await open(),
    x = await openTheirs(M, device(), (await readGardens(M)).others[0], THEIRS),
    elsewhere = await open();
  await g.say(second, 'À effacer');
  const gone = g.talkOf(second).messages.at(-1).id;
  let start = true,
    copied = 0,
    ends = 0;
  hook = async (m, p) => {
    if (m === 'POST' && p.endsWith('/rotation') && start) {
      start = false;
      await x.say(second, 'Juste avant');
    }
    // Between the copy and the end: one is erased on another device, then, at the next try, a copy disappears.
    if (p.endsWith('/finish') && ++ends === 1) await elsewhere.eraseSaid([gone]);
    if (p.endsWith('/finish') && ends === 2) app.sql('DB', `DELETE FROM dream_garden_messages WHERE gen=${g.gen + 1} AND pos=1`);
    if (p.endsWith('/rotation/messages')) copied++;
  };
  await g.endAccess();
  hook = null;
  // Erased under both keys at once, the first try is still whole.
  assert.equal(ends, 1);
  assert.ok(copied);
  const h = await open();
  assert.equal(h.talkOf(second).messages.at(-1).text, 'Juste avant');
  assert.ok(!h.talkOf(second).messages.some(m => m.id === gone));

  const y = await letIn(h, M, 'm-max', true);
  await y.say(second, 'Encore là');
  const n = rows().length;
  let once = true;
  ends = 0;
  hook = async (m, p) => {
    if (!p.endsWith('/finish')) return;
    ends++;
    if (once)
      app.sql('DB', `DELETE FROM dream_garden_messages WHERE gen=${h.gen + 1} AND pos=(SELECT MIN(pos) FROM dream_garden_messages)`);
    once = false;
  };
  await h.endAccess();
  hook = null;
  assert.equal(ends, 2, 'refused, then done again');
  assert.equal(rows().length, n);
  assert.deepEqual((await open()).mute, []);
});

test('closed while the key changes, it stays closed', async () => {
  const g = await open(),
    elsewhere = await open();
  await letIn(g, M, 'm-max', true);
  hook = async (m, p) => {
    if (p.endsWith('/finish')) await elsewhere.closeTalk(second, true);
  };
  await g.endAccess();
  hook = null;
  const h = await open();
  assert.equal(h.talkOf(second).closed, true);
  await h.closeTalk(second, false);
});

test('one that does not open stops the change of key; it goes only when its owner says so', async () => {
  const g = await open();
  await letIn(g, M, 'm-max', true);
  const n = rows().length,
    e = {
      format: GARDEN.format,
      gen: g.gen,
      id: newId(),
      entry: first,
      data: b64(await sealJson(await useDataKey(random(32)), ['message', id], {})),
    };
  await M.call('POST', `/garden/${id}/messages`, e, M.token);
  await assert.rejects(g.endAccess(), x => x instanceof Unheard && x.ids.length === 1 && x.ids[0] === e.id);
  const h = await open();
  assert.deepEqual([h.gen, h.mute, h.talkOf(first).mute], [g.gen, [e.id], [e.id]]);
  // Their access is over all the same.
  assert.deepEqual((await readGardens(M)).others, []);
  assert.equal(rows(`gen=${g.gen}`).length, n + 1);
  await h.eraseSaid(h.mute);
  await h.endAccess();
  assert.equal(rows().length, n);
  assert.deepEqual((await open()).mute, []);
});

test('a page from before changes neither the key nor anything of a discussion', async () => {
  const g = await open();
  await letIn(g, M, 'm-max', true);
  const was = rows(),
    old = {
      ...J,
      call: (m, p, b, t) => J.call(m, p, b && 'format' in b ? { ...b, format: b.format - 1 } : b, t),
    },
    stale = await openMine(old, device(), (await readGardens(J)).mine, { passphrase: PASS });
  await refused('garden.oldPage', stale.say(first, 'Non'));
  await refused('garden.oldPage', stale.endAccess());
  assert.deepEqual(rows(), was);
  // The access is over; a page of now goes on from there.
  await (await open()).endAccess();
  const now = await open();
  assert.equal(rows().length, was.length);
  assert.deepEqual(now.mute, []);
});

test('messages of a readable dream come with it, when all are its owner’s or its guest’s', async () => {
  const g = await open(),
    f = await letIn(g, F, 'm-fanny', true),
    dream = async title => (await J.call('POST', '/dreams', { title, category: 'travel', since: UNKNOWN, audience: 'list' })).id,
    talk = async (w, d, text) => {
      const { me, name } = await w.call('GET', `/dreams/${d}/talk`);
      await w.call('POST', `/dreams/${d}/talk`, { text, me, name });
    };
  await J.call('PUT', '/list', { shares: [{ kind: 'group', id: 'PG' }] });
  const ours = await dream('Avec Fanny'),
    others = await dream('Avec Max');
  await talk(J, ours, WORDS[0]);
  await talk(F, ours, WORDS[1]);
  await talk(M, others, WORDS[3]);
  const no = await g.incoming({ dream: others });
  assert.deepEqual([no.kept, no.count, no.messages], [false, 1, []]);
  const view = await g.incoming({ dream: ours });
  assert.deepEqual([view.kept, view.count, view.last, view.messages.map(m => m.guest)], [true, 2, view.messages[1].id, [0, 1]]);
  const all = view.messages.map(m => ({ from: m.id, guest: m.guest, text: m.text, at: m.created })),
    to = await g.save(null, 0, content('Venu'), []);
  // Without an answer, then again: once.
  let lost = 1;
  afterwards = (m, p) => {
    if (p.endsWith('/copies') && lost-- > 0) throw new Error('no answer');
  };
  await g.bringSaid(to, { dream: ours }, all);
  afterwards = null;
  await g.bringSaid(to, { dream: ours }, all);
  assert.deepEqual(rows(`entry='${to}'`, 'guest, since, how'), [
    { guest: 0, since: g.gen, how: 1 },
    { guest: 1, since: g.gen, how: 1 },
  ]);
  await f.loadTalk();
  assert.deepEqual(said(f, to), [
    ['them', WORDS[0]],
    ['me', WORDS[1]],
  ]);
  assert.deepEqual(
    f.talkOf(to).messages.map(m => m.at),
    all.map(m => m.at),
  );
  assert.equal(g.talkOf(to).unread, false, 'what I moved is not news to me');
  // Neither someone else's, nor given to the other person, nor one that is not there, nor over another.
  const evil = await g.save(null, 0, content('Non'), []);
  await refused('garden.changed', g.bringSaid(evil, { dream: others }, [{ from: no.last, guest: 1, text: WORDS[3], at: all[0].at }]));
  await refused('garden.changed', g.bringSaid(evil, { dream: ours }, [{ ...all[0], guest: 1 }]));
  await refused('garden.changed', g.bringSaid(evil, { dream: ours }, [{ ...all[0], from: 'AAAAAAAAAAAAAAAA' }]));
  assert.equal(rows(`entry='${evil}'`).length, 0);
  await assert.rejects(g.bringSaid(to, { dream: ours }, [{ ...all[0], text: 'Autre chose' }]), Damaged);
  // The id is the same for the same one, and needs the owner's token.
  const token = J.token;
  assert.equal(await copyId(token, id, to, ['dream', ours], all[0].from), rows(`entry='${to}'`)[0].id);
  assert.notEqual(await copyId(F.token, id, to, ['dream', ours], all[0].from), rows(`entry='${to}'`)[0].id);
});

test('from one locked category to another: only for the same two people', async () => {
  const g = await open(),
    r = await Ring.open(g),
    a = await r.add({ name: 'Ailleurs' }),
    [here] = [...g.entries.values()].filter(e => e.content.title === 'Venu').map(e => e.id);
  const to = await a.save(null, 0, content('Venu'), []),
    source = { garden: g.id, of: here };
  assert.deepEqual(await a.incoming(source), {
    count: 2,
    kept: false,
    last: g.talkOf(here).last,
    closed: false,
    touched: app.sql('DB', `SELECT updated FROM dream_garden_entries WHERE id='${here}'`)[0].updated,
    messages: [],
    reactions: null,
  });
  await refused('garden.changed', a.bringSaid(to, source, (await g.leaving(here)).messages));
  assert.equal(rows(`garden='${a.id}'`).length, 0, 'all of them, or none');
  await letIn(a, F, 'm-fanny');
  assert.equal((await a.incoming(source)).kept, true);
  await a.bringSaid(to, source, (await g.leaving(here)).messages);
  assert.deepEqual(said(a, to), said(g, here));
  assert.deepEqual(rows(`garden='${a.id}'`, 'how, since'), [
    { how: 1, since: 1 },
    { how: 1, since: 1 },
  ]);
  // Those of someone who had access before do not follow.
  assert.equal((await a.incoming({ garden: g.id, of: first })).kept, false);
  // Turned off, its messages stay with it, then are erased with it.
  await r.drop(a);
  assert.equal(rows(`garden='${a.id}'`).length, 2);
  app.sql('DB', `UPDATE dream_gardens SET deleted='2020-01-01T00:00:00.000Z' WHERE id='${a.id}'`);
  await readGardens(J);
  assert.equal(rows(`garden='${a.id}'`).length, 0);
});

test('from a backup: shown as copies, never as the present guest’s; what is still there is not doubled', async () => {
  const g = await open(),
    [here] = [...g.entries.values()].filter(e => e.content.title === 'Venu').map(e => e.id),
    { gen, messages, mute } = await g.sealedTalk(new Set([here]));
  assert.deepEqual([gen, messages.length, mute], [g.gen, 2, []]);
  const all = (await g.leaving(here)).messages,
    n = rows().length;
  await g.bringSaid(here, { backup: id }, all);
  assert.equal(rows().length, n);
  const to = await g.save(null, 0, content('Revenu'), []);
  await g.bringSaid(to, { backup: id }, all);
  await g.bringSaid(to, { backup: id }, all);
  assert.deepEqual(rows(`entry='${to}'`, 'guest, since, how'), [
    { guest: 0, since: 0, how: 2 },
    { guest: 1, since: 0, how: 2 },
  ]);
  assert.deepEqual(said(g, to), [
    ['me', WORDS[0]],
    ['before', WORDS[1]],
  ]);
  // More than one request takes.
  const many = Array.from({ length: 60 }, (_, i) => ({ from: newId(), guest: i % 2, text: `Copie ${i}`, at: all[0].at })),
    big = await g.save(null, 0, content('Beaucoup'), []);
  await g.bringSaid(big, { backup: id }, many);
  assert.deepEqual(
    g.talkOf(big).messages.map(m => m.text),
    many.map(m => m.text),
  );
});

test('an entry given up, or erased after 30 days, takes its messages; one left without its entry does not stop a change of key', async () => {
  const g = await open(),
    [big, back] = ['Beaucoup', 'Revenu'].map(t => [...g.entries.values()].find(e => e.content.title === t));
  app.sql('DB', `UPDATE dream_garden_entries SET data=x'01' WHERE id='${big.id}'`);
  const h = await open();
  assert.deepEqual(h.wrong.lost, [big.id]);
  await h.forget();
  assert.equal(rows(`entry='${big.id}'`).length, 0);
  await h.remove(back.id, back.version);
  app.sql('DB', `UPDATE dream_garden_entries SET deleted='2020-01-01T00:00:00.000Z' WHERE id='${back.id}'`);
  await readGardens(J);
  assert.equal(rows(`entry='${back.id}'`).length, 0);
  app.sql(
    'DB',
    `INSERT INTO dream_garden_messages SELECT garden, gen, 'orphelinAAAAAAAA', 'parti', 0, guest, since, how, created, bytes, data FROM dream_garden_messages LIMIT 1`,
  );
  const n = rows().length,
    k = await open();
  // Its index still says that the one erased by hand was deleted lately.
  await k.forget();
  await k.endAccess();
  assert.equal(rows().length, n - 1);
  assert.deepEqual((await open()).mute, []);
});

test('a message a guest sealed by hand never holds back the end of their access', async () => {
  const g = await open(),
    x = await letIn(g, M, 'm-max', true);
  await x.say(first, 'Encore là');
  // Longer once sealed again as a page does.
  const long = await byHand(M, g, first, packed(97));
  await g.loadTalk();
  assert.equal(g.talkOf(first).messages.at(-1).id, long);
  const was = rows(`id='${long}'`, 'bytes')[0].bytes;
  await g.endAccess();
  const [now] = rows(`id='${long}'`, 'bytes, length(data) n');
  assert.ok(now.bytes > was);
  assert.equal(now.bytes, now.n, 'counted as it is');
  assert.equal((await open()).talkOf(first).messages.at(-1).text, 'a'.repeat(981));
  // Not text: it does not open, and is named, so that it can be given up.
  const h = await open(),
    y = await letIn(h, M, 'm-max', true);
  await y.say(first, 'Encore là');
  const bad = await byHand(M, h, first, packed(0xff));
  await assert.rejects(h.endAccess(), e => e instanceof Unheard && e.ids.join() === bad);
  await h.eraseSaid([bad]);
  const { gen } = h;
  await h.endAccess();
  assert.equal((await open()).gen, gen + 1);
});

test('read while the key changes elsewhere: read again, never « nothing was said »', async () => {
  const g = await open(),
    n = rows().length;
  await letIn(g, M, 'm-max', true);
  const elsewhere = await open(),
    all = [];
  // Many readings around the very moment it changes.
  hook = (m, p) => {
    if (p.endsWith('/finish'))
      for (let i = 0; i < 60; i++)
        setTimeout(
          () => all.push(fetch(`${app.base}/api/garden/${id}/messages`, { headers: { cookie: 'pl_session=t-jules' } }).then(r => r.json())),
          i / 2,
        );
  };
  const { gen } = g;
  await g.endAccess();
  hook = null;
  await new Promise(r => setTimeout(r, 200));
  for (const p of await Promise.all(all)) assert.ok(p.code === 'garden.changed' || p.messages.length > 0, JSON.stringify(p).slice(0, 80));
  // A page that is told so reads the new key, for what it shows as for a backup.
  assert.equal(elsewhere.gen, gen);
  const kept = await elsewhere.sealedTalk(new Set([first, second]));
  assert.deepEqual([kept.gen, kept.messages.length, kept.mute], [gen + 1, rows(`entry IN ('${first}','${second}')`).length, []]);
  const late = await open();
  let once = true;
  hook = async (m, p) => {
    if (!once || !p.includes('/messages?')) return;
    once = false;
    await letIn(elsewhere, M, 'm-max', true);
    await elsewhere.endAccess();
  };
  await late.loadTalk();
  hook = null;
  assert.deepEqual([late.gen, late.talkCount], [gen + 2, n]);
});

test('of what leaves, all is of one moment, and says what does not open; what is said since stops the erasing', async () => {
  const g = await open(),
    x = await letIn(g, M, 'm-max', true),
    e = await g.save(null, 0, content('Partant'), []);
  await x.say(e, 'Encore là');
  const bad = await byHand(M, g, e, packed(0xff)),
    is = await g.leaving(e);
  assert.deepEqual([is.messages.map(m => m.text), is.mute, is.closed], [['Encore là'], [bad], false]);
  assert.equal(is.last, rows(`id='${bad}'`)[0].pos, 'what does not open counts too');
  await x.say(e, 'Attends !');
  await refused('garden.talkNew', g.remove(e, g.entries.get(e).version, is.last));
  const { last } = await g.leaving(e);
  await g.remove(e, g.entries.get(e).version, last);
  assert.equal(g.entries.has(e), false);
  await g.eraseSaid([bad]);
});

test('without an answer, then read: the same words said on purpose are another message', async () => {
  const g = await open(),
    n = rows().length;
  let lost = true;
  afterwards = (m, p) => {
    if (lost && m === 'POST' && p.endsWith('/messages')) throw new Error('no answer');
  };
  await assert.rejects(g.say(first, 'Deux fois'));
  lost = false;
  afterwards = null;
  await g.loadTalk();
  await g.say(first, 'Deux fois');
  assert.equal(rows().length, n + 2);
});

test('what an earlier guest said does not use up the present one’s', async () => {
  const g = await open(),
    [v] = (await readGardens(M)).others,
    x = await openTheirs(M, device(), v, THEIRS),
    fill = since =>
      app.sql(
        'DB',
        `WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c WHERE n<${GARDEN.messages}) INSERT INTO dream_garden_messages
        SELECT '${id}', ${g.gen}, printf('plein%011d', n), '${first}', 0, 1, ${since}, 0, '', 1, x'01' FROM c`,
      ),
    empty = () => app.sql('DB', "DELETE FROM dream_garden_messages WHERE id LIKE 'plein%'");
  fill(1);
  await x.say(first, 'Encore là');
  empty();
  fill(g.gen);
  await refused('talk.full', x.say(first, 'Encore là'));
  empty();
});

test('an access that is over is « before », even before the key has changed', async () => {
  const g = await open();
  assert.ok(g.talkOf(first).messages.some(m => m.by === 'them'));
  hook = (m, p) => {
    if (p.endsWith('/finish')) throw Object.assign(new Error('stop'), { code: 'stop' });
  };
  await assert.rejects(g.endAccess());
  hook = null;
  const h = await open();
  assert.equal(h.gen, g.gen);
  assert.ok(h.talkOf(first).messages.some(m => m.by === 'before'));
  assert.ok(!h.talkOf(first).messages.some(m => m.by === 'them'));
  await h.endAccess();
});

test('invited again before they came, the messages said of since are told of too', async () => {
  const g = await open();
  partner('m-max');
  await g.invite({ member: 'm-max' }, true);
  await assert.rejects(g.invite({ again: true }), Untold);
  const again = { again: true, gen: g.gen, invite: b64(random(77)), proof: b64(random(32)), token: b64(random(32)), told: false };
  await refused('garden.changed', J.call('POST', `/garden/${id}/guest`, again, J.token));
  await g.invite({ again: true }, true);
  await g.endAccess();
});

test('read marks do not add up without end, many messages are erased, and a page of long ones is cut', async () => {
  const g = await open(),
    e = await g.save(null, 0, content('Lu'), []);
  await g.readTalk(e, 1);
  await g.remove(e, g.entries.get(e).version, 0);
  let marks;
  const real = J.call;
  J.call = (m, p, b, t) => {
    if (p.endsWith('/reads')) marks = b;
    return real(m, p, b, t);
  };
  await g.readTalk(first, g.talkOf(first).last + 1);
  J.call = real;
  assert.ok(marks);
  const h = await open();
  // Its mark is gone: brought back, what is there would be new again.
  await h.restore(e, h.bin.get(e).version);
  partner('m-max');
  await letIn(h, M, 'm-max', true).then(x => x.say(e, 'Encore là'));
  await h.loadTalk();
  assert.equal(h.talkOf(e).unread, true);

  const sizes = [];
  J.call = (m, p, b, t) => {
    if (p.endsWith('/erase')) sizes.push(b.ids.length);
    return real(m, p, b, t);
  };
  await h.eraseSaid(Array.from({ length: 5001 }, newId));
  J.call = real;
  assert.deepEqual(sizes, [1000, 1000, 1000, 1000, 1000, 1]);

  app.sql(
    'DB',
    `WITH RECURSIVE c(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM c WHERE n<100) INSERT INTO dream_garden_messages
      SELECT '${id}', ${h.gen}, printf('plein%011d', n), '${first}', 90000+n, 0, 1, 0, '', 13000, zeroblob(13000) FROM c`,
  );
  const page = await J.call('GET', `/garden/${id}/messages?after=90000`);
  assert.deepEqual([page.messages.length, page.more], [30, true]);
  const k = await open();
  assert.equal(k.mute.length, 100, 'and the rest follows');
  await k.eraseSaid(k.mute);
  await k.endAccess();
});

/** The head of a copy: how long it is, then what it says. */
const headOf = async file => {
  const bytes = Buffer.from(await file.arrayBuffer()),
    at = bytes.indexOf('{');
  let depth = 0,
    end = at;
  do depth += bytes[end] === 0x7b ? 1 : bytes[end] === 0x7d ? -1 : 0;
  while (++end && depth);
  return { bytes, head: JSON.parse(bytes.subarray(at, end)), end };
};
test('a copy: with messages it says so by its format, and it all comes back once, as copies', async () => {
  const a = await createGarden(S, device(), PASS, newCode()),
    e = await a.save(null, 0, content('Seul'), []),
    silent = await a.save(null, 0, content('Sans un mot'), []),
    ring = await Ring.open(a),
    copy = async () => makeBackup(ring, (await readGardens(S)).mine),
    before = await copy();
  // Without any message it is the same as before, and any page reads it.
  const old = await headOf(before);
  assert.deepEqual([old.head.format, 'talk' in old.head], [1, false]);
  const words = [
    { from: newId(), guest: 0, text: 'Copie du début', at: '2026-01-02T03:04:05.000Z' },
    { from: newId(), guest: 1, text: 'Copie de la suite', at: '2026-01-03T03:04:05.000Z' },
  ];
  await a.bringSaid(e, { backup: 'AAAAAAAAAAAAAAAA' }, words);
  const file = await copy(),
    { bytes, head, end } = await headOf(file);
  assert.deepEqual([head.format, head.talk > 0], [2, true]);
  assert.ok(!bytes.includes('Copie du') && !bytes.includes('Sans un mot'));
  // Nothing of it is missing: nothing is added.
  const b = await openBackupWith(file, PASS);
  assert.deepEqual(
    b.talk.get(e).map(m => [m.guest, m.text]),
    words.map(m => [m.guest, m.text]),
  );
  assert.deepEqual(await restoreAll(ring, b), { added: 0, kept: 2, damaged: 0, unsaid: 0 });
  assert.equal(a.talkOf(e).messages.length, 2);
  // Erased since, they come back on the dream that is still there; and only once.
  await a.eraseSaid(a.talkOf(e).messages.map(m => m.id));
  assert.deepEqual(await restoreAll(ring, b, () => {}, false), { added: 0, kept: 2, damaged: 0, unsaid: 0 });
  assert.equal(a.talkOf(e).messages.length, 0, 'not when it is not wanted');
  for (let i = 0; i < 2; i++) await restoreAll(ring, b);
  assert.deepEqual(said(a, e), [
    ['me', words[0].text],
    ['before', words[1].text],
  ]);
  assert.equal(await whoReads(ring, b), '');
  // The dream gone for good, both come back; stopped before the messages, done again, still once.
  await a.remove(e, a.entries.get(e).version, null);
  app.sql('DB', `DELETE FROM dream_garden_messages WHERE entry='${e}'; DELETE FROM dream_garden_entries WHERE id='${e}'`);
  await a.load();
  await a.forget();
  hook = (m, p) => {
    if (p.endsWith('/copies')) throw Object.assign(new Error('stop'), { code: 'stop' });
  };
  await assert.rejects(restoreBackup(a, b));
  hook = null;
  assert.deepEqual(await restoreBackup(a, b), { added: 0, kept: 2, damaged: 0, unsaid: 0 });
  const back = [...a.entries.values()].filter(x => x.content.title === 'Seul');
  assert.equal(back.length, 1);
  assert.equal(a.talkOf(back[0].id).messages.length, 2);
  assert.equal(a.talkOf(silent).messages.length, 0);
  // A copy of before still opens.
  assert.deepEqual(await restoreAll(ring, await openBackupWith(before, PASS)), { added: 0, kept: 2, damaged: 0, unsaid: 0 });
  // One message changed in the file, or all of them unreadable: the rest is good, and it is said.
  const text = JSON.parse(bytes.subarray(bytes.length - head.talk)),
    swapped = text.map((m, i) => (i ? m : { ...m, guest: 1 - m.guest })),
    whole = Buffer.from(JSON.stringify(swapped));
  assert.equal(whole.length, head.talk);
  const bad = await openBackupWith(new Blob([bytes.subarray(0, bytes.length - head.talk), whole]), PASS);
  assert.deepEqual([bad.lost, [...bad.talk.values()].flat().length], [1, 1]);
  const none = await openBackupWith(new Blob([bytes.subarray(0, bytes.length - head.talk), Buffer.alloc(head.talk, 1)]), PASS);
  assert.deepEqual([none.lost, none.talk.size, none.entries.length], [1, 0, 2]);
  // Cut short, or of a format to come: not a copy that this page reads.
  await assert.rejects(openBackupWith(new Blob([bytes.subarray(0, -3)]), PASS), NotBackup);
  const later = Buffer.from(bytes);
  later[bytes.indexOf('"format":2') + 9] = 0x33;
  await assert.rejects(openBackupWith(new Blob([later]), PASS), NotBackup);
  assert.ok(end < bytes.length);
});

test('what is written for one person is never sent once someone else has the key', async () => {
  const g = await open();
  await g.endAccess();
  await letIn(g, F, 'm-fanny', true);
  const { gen } = g,
    elsewhere = await open();
  await elsewhere.endAccess();
  const m = await letIn(elsewhere, M, 'm-max', true);
  // Asked before this page knew, and once it does.
  await refused('garden.changed', g.say(first, 'Pour Fanny seulement', gen));
  await g.loadTalk();
  assert.notEqual(g.gen, gen);
  await refused('garden.changed', g.say(first, 'Pour Fanny seulement', gen));
  await m.loadTalk();
  assert.ok(!said(m, first).some(([, text]) => text === 'Pour Fanny seulement'));
  await g.say(first, 'Pour Max', g.gen);
  await g.endAccess();
});

const heard = (text, guest = 0, at = '2026-02-03T04:05:06.000Z') => ({ from: newId(), guest, text, at });
test('a move done again: exactly the messages brought, nothing written there is lost', async () => {
  const g = await open(),
    f = await letIn(g, F, 'm-fanny', true),
    d = (await J.call('POST', '/dreams', { title: 'Déplacé deux fois', category: 'joy', since: UNKNOWN, audience: 'list' })).id;
  await J.call('PUT', '/list', { shares: [{ kind: 'group', id: 'PG' }] });
  for (const [w, text] of [
    [J, 'Reste un'],
    [F, 'Regretté'],
    [J, 'Reste deux'],
  ]) {
    const { me, name } = await w.call('GET', `/dreams/${d}/talk`);
    await w.call('POST', `/dreams/${d}/talk`, { text, me, name });
  }
  const e = await g.save(null, 0, content('Déplacé deux fois'), []),
    bring = async () =>
      g.bringSaid(
        e,
        { dream: d },
        (await g.incoming({ dream: d })).messages.map(m => ({ from: m.id, guest: m.guest, text: m.text, at: m.created })),
      );
  await bring();
  await f.load();
  await f.say(e, 'Écrit ici depuis');
  // Stopped there, and she erases hers from the readable one.
  const hers = (await J.call('GET', `/dreams/${d}/talk`)).messages.find(m => m.text === 'Regretté').id;
  await F.call('DELETE', `/dreams/${d}/talk/${hers}`);
  await bring();
  assert.deepEqual(
    said(await open(), e).map(m => m[1]),
    ['Reste un', 'Reste deux', 'Écrit ici depuis'],
  );
  // Their loss accepted: none of them stays.
  await g.bringSaid(e, { dream: d }, []);
  assert.deepEqual(
    said(await open(), e).map(m => m[1]),
    ['Écrit ici depuis'],
  );
  assert.equal((await g.incoming({ dream: d })).closed, false);
  await J.call('PUT', `/dreams/${d}/talk`, { closed: true });
  assert.equal((await g.incoming({ dream: d })).closed, true);
  await J.call('DELETE', `/dreams/${d}`);
});

test('a copy of a copy: what is there already is not doubled; two that are the same stay two; more than there is room for is counted', async () => {
  const g = await open(),
    e = await g.save(null, 0, content('Copié en chaîne'), []),
    twice = [heard('Pareil'), heard('Pareil'), heard('Autre', 1)],
    texts = () => g.talkOf(e).messages.map(m => m.text);
  await g.bringSaid(e, { backup: newId() }, twice);
  assert.deepEqual(texts(), ['Pareil', 'Pareil', 'Autre']);
  // The same ones by another way: other ids, other origin.
  const again = twice.map(m => ({ ...m, from: newId() }));
  await g.bringSaid(e, { backup: newId() }, again);
  assert.equal(texts().length, 3);
  // One more of the same, by its author, words and moment; the same words by someone else, or at another moment, are not it.
  await g.bringSaid(e, { backup: newId() }, [
    ...again,
    heard('Pareil'),
    heard('Pareil', 1),
    heard('Pareil', 0, '2026-02-03T04:05:07.000Z'),
  ]);
  assert.equal(texts().length, 6);
  const b = many => ({
    origin: newId(),
    entries: [{ id: newId(), version: 1, content: { ...g.entries.get(e).content, title: 'Beaucoup trop' } }],
    get talk() {
      return new Map([[this.entries[0].id, many]]);
    },
    closed: new Set(),
    lost: 0,
    mark: () => 'm',
    photo: null,
  });
  const file = b(Array.from({ length: GARDEN.talkEntry + 20 }, (_, i) => heard(`Trop ${i}`, i % 2)));
  assert.deepEqual(await restoreBackup(g, file), { added: 1, kept: 0, damaged: 0, unsaid: 20 });
  assert.deepEqual(await restoreBackup(g, file), { added: 0, kept: 1, damaged: 0, unsaid: 20 });
});

test('a closed discussion comes back closed from a copy; opened again since where it still is, it stays open', async () => {
  const g = await open(),
    ring = await Ring.open(g),
    e = await g.save(null, 0, content('Fermé sans un mot'), []),
    f = await g.save(null, 0, content('Fermé avec un mot'), []);
  await g.bringSaid(f, { backup: newId() }, [heard('Dernier mot')]);
  await g.closeTalk(e, true);
  await g.closeTalk(f, true);
  const b = await openBackupWith(await makeBackup(ring, (await readGardens(J)).mine), PASS),
    a = await ring.add({ name: 'Remis' });
  await restoreBackup(a, b);
  await a.loadTalk();
  const closed = title => a.talkOf([...a.entries.values()].find(x => x.content.title === title).id).closed;
  assert.deepEqual([closed('Fermé sans un mot'), closed('Fermé avec un mot'), closed('Deux')], [true, true, false]);
  await g.closeTalk(e, false);
  await restoreBackup(g, b);
  await g.loadTalk();
  assert.equal(g.talkOf(e).closed, false);
  await ring.drop(a);
});

test('the messages of the bin are not among those that someone invited will read; and many dreams ask for one pass', async () => {
  const g = await open(),
    n = g.talkCount,
    e = await g.save(null, 0, content('Bientôt dans la corbeille'), []);
  await g.bringSaid(e, { backup: newId() }, [heard('Un'), heard('Deux')]);
  assert.equal(g.talkCount, n + 2);
  await g.remove(e, 1, null);
  assert.equal(g.talkCount, n);
  let passes = 0;
  const { values } = Map.prototype;
  Map.prototype.values = function () {
    if ([...values.call(this)][0]?.how !== undefined) passes++;
    return values.call(this);
  };
  try {
    for (let i = 0; i < 50; i++) g.talkOf(first);
  } finally {
    Map.prototype.values = values;
  }
  assert.ok(passes <= 2, `${passes} passes`);
});

test('someone invited by an address is never named as the one before them, whoever says that they are there', async () => {
  const g = await createGarden(M, device(), PASS, newCode()),
    openIt = async () => Ring.open(await openMine(M, device(), (await readGardens(M)).mine, { passphrase: PASS })),
    here = await openIt(),
    come = async (ring, name) => {
      const { root } = ring;
      await ring.changing(root, null, () => root.endAccess());
      await ring.call(root, name);
      const code = await root.invite({ email: 'sam@exemple.test' }, true);
      await acceptInvite(
        S,
        device(),
        (await readGardens(S, g.id)).others.find(o => o.id === g.id),
        code,
        THEIRS,
      );
    };
  await come(here, 'Anna');
  await here.read();
  assert.equal(here.who.get(g.id), 'Anna');
  await come(await openIt(), 'Bob');
  // What a page reads by itself, before the names.
  const v = await here.root.rings();
  assert.equal(here.nameOf(g.id, v.guest, v.gen), '?');
  here.setGuest(g.id, v.guest, v.gen);
  assert.equal(here.who.get(g.id), '');
  assert.deepEqual([here.sure(g.id), here.doubtful], [false, true], 'and another reading is asked for');
  await here.read();
  assert.deepEqual([here.who.get(g.id), here.sure(g.id)], ['Bob', true]);
  // An answer that comes late does not bring the one before back.
  here.setGuest(g.id, v.guest, v.gen - 1);
  assert.equal(here.knows(here.root) || here.root.gen < v.gen, true);
  assert.equal(here.who.get(g.id), 'Bob');
});

test('no word of a discussion ever went through the network of the garden or into its tables', () => {
  assert.ok(traffic.length > 300);
  const kept = ['messages', 'reads', 'entries'].flatMap(t =>
      app.sql('DB', `SELECT data FROM dream_garden_${t}`).map(r => Buffer.from(r.data)),
    ),
    // The readable discussion's words are in its own table only, and in what its owner reads to move them.
    clear = traffic.filter(t => !t.includes('"kept"'));
  for (const word of [...WORDS, 'Deux fois', 'Attends !', 'Juste avant', 'Encore là', 'Copie 1', 'Copie du', 'Page 1', PASS, THEIRS]) {
    assert.ok(!clear.some(t => t.includes(word)), `${word} on the network`);
    assert.ok(!kept.some(t => t.includes(word)), `${word} in the database`);
  }
  // The files too, but for those said in clear first.
  const files = readdirSync(app.dir, { recursive: true, withFileTypes: true })
    .filter(f => f.isFile())
    .map(f => readFileSync(join(f.parentPath, f.name)));
  assert.ok(
    files.some(f => f.includes(WORDS[0])),
    'the search does find words',
  );
  for (const word of [WORDS[2], 'Attends !', 'Juste avant', 'Encore là'])
    assert.ok(!files.some(f => f.includes(word)), `${word} in a file`);
  assert.ok(unb64(rows()[0] ? b64(rows()[0].data) : 'AQ').length);
});
