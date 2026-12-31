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
import { b64, newCode, newId, random, sealJson, unb64, Unopened, useDataKey } from '../src/ui/garden/crypto.ts';
import { copyId, openSaid, sealSaid } from '../src/ui/garden/said.ts';
import { acceptInvite, createGarden, Damaged, openMine, openTheirs, readGardens, Unheard } from '../src/ui/garden/vault.ts';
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
  for (let i = 0; i < LIMITS.messagesMinute; i++) await g.say(first, `Vite ${i}`);
  await refused('talk.tooFast', g.say(first, 'Trop vite'));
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
  await refused('garden.oldPage', g.invite({ member: 'm-max' }));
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
  assert.deepEqual(await a.incoming(source), { count: 2, kept: false, last: g.talkOf(here).last, messages: [] });
  await refused('garden.changed', a.bringSaid(to, source, g.heardOf(here)));
  assert.equal(rows(`garden='${a.id}'`).length, 0, 'all of them, or none');
  await letIn(a, F, 'm-fanny');
  assert.equal((await a.incoming(source)).kept, true);
  await a.bringSaid(to, source, g.heardOf(here));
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
  const all = g.heardOf(here),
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

test('no word of a discussion ever went through the network of the garden or into its tables', () => {
  assert.ok(traffic.length > 300);
  const kept = ['messages', 'reads', 'entries'].flatMap(t =>
      app.sql('DB', `SELECT data FROM dream_garden_${t}`).map(r => Buffer.from(r.data)),
    ),
    // The readable discussion's words are in its own table only, and in what its owner reads to move them.
    clear = traffic.filter(t => !t.includes('"kept"'));
  for (const word of [...WORDS, 'Deux fois', 'Attends !', 'Juste avant', 'Encore là', 'Copie 1', 'Page 1', PASS, THEIRS]) {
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
