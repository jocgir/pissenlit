// The reactions of a locked category (src/ui/garden/), against the app on throwaway databases: encrypted as messages are, so that
// the server cannot tell one from the other; one for each person on each thing; the end of an access, a move and a copy, stopped
// on the way and done again; and a page that does not know them. Made-up people.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import './keys.mjs';
import { startApp } from './server.mjs';
import { LIMITS, UNKNOWN } from '../shared/dream.ts';
import { GARDEN, TOKEN_HEADER } from '../shared/garden.ts';
import { newCode, newId, random, unb64, unsealJson, useDataKey, b64 } from '../src/ui/garden/crypto.ts';
import { openAll, openSaid, sealSaid, standing } from '../src/ui/garden/said.ts';
import { acceptInvite, createGarden, openMine, openTheirs, readGardens } from '../src/ui/garden/vault.ts';
import { makeBackup, openBackupWith, restoreAll } from '../src/ui/garden/backup.ts';
import { Ring } from '../src/ui/garden/ring.ts';

const PASS = 'quatre canards sous la pluie',
  THEIRS = 'la rivière est douce en juin';
let app, first;
const traffic = [];
/** What would tell of a reaction: long enough not to be spelled by chance in what is encrypted. */
const TELLING = ['❤️', '{"text":"🎉', '{"text":"🌙', '"on":"', 'Avec une luge'];
/** None of these words is there, in clear or only put in base64: the one place that looks, called as `nothingOf` (nothing.mjs) is. */
function nothing(words, where) {
  for (const x of [where].flat()) {
    const text = Buffer.from(x).toString('latin1'),
      opened = [...text.matchAll(/[\w+/=-]{8,}/g)].map(([run]) => Buffer.from(run, 'base64').toString('latin1'));
    for (const w of words)
      for (const t of [text, ...opened]) assert.ok(!t.includes(Buffer.from(w).toString('latin1')), `« ${w} » is readable`);
  }
}
/** What each request goes through first; `afterwards`: once it is done, before its answer is given. */
let hook = null,
  afterwards = null;
const wire = who => {
  const send = async (method, path, body, token) => {
    await hook?.(method, path);
    const headers = { cookie: `pl_session=t-${who}`, ...(token ? { [TOKEN_HEADER]: token } : {}) },
      r = await fetch(app.base + '/api' + path, { method, headers, body }),
      bytes = new Uint8Array(await r.arrayBuffer());
    // What its owner reads of a readable dream to move it is in clear.
    if (path.startsWith('/garden') && !path.includes('/incoming')) traffic.push(Buffer.from(body ?? ''), Buffer.from(bytes));
    await afterwards?.(method, path);
    if (r.ok) return bytes;
    const e = JSON.parse(Buffer.from(bytes).toString());
    throw Object.assign(new Error(e.error), { code: e.code, status: r.status });
  };
  return {
    call: async (m, p, b, t) => JSON.parse(Buffer.from(await send(m, p, b === undefined ? undefined : JSON.stringify(b), t)).toString()),
    bytes: (p, b, t) => send(b ? 'PUT' : 'GET', p, b, t),
  };
};
const J = wire('jules'),
  F = wire('fanny'),
  M = wire('max'),
  none = { get: () => 0, set: () => {} };
const content = title => ({ title, text: '', since: UNKNOWN, status: 'someday', created: '2026-01-02T03:04:05.000Z' });
const refused = (code, p) => assert.rejects(p, e => e.code === code || assert.fail(`${e.code ?? e} instead of ${code}`));
const rows = (where = '1', what = '*') =>
  app.sql('DB', `SELECT ${what} FROM dream_garden_messages WHERE ${where} ORDER BY garden, gen, pos`);
/** What shows of an entry: its messages, then the reactions, each on what its message says. */
const shown = (g, e) => {
  const t = g.talkOf(e),
    on = new Map(t.messages.map(m => [m.id, m.text]));
  return [t.messages.map(m => m.text), t.reactions.map(r => [r.by, r.text, r.on ? on.get(r.on) : ''])];
};
const idOf = (g, e, text) => g.talkOf(e).messages.find(m => m.text === text).id;
const open = async (pass = PASS) => {
  const g = await openMine(J, none, (await readGardens(J)).mine, { passphrase: pass });
  await g.loadTalk();
  return g;
};
const theirs = async (w = F) => {
  const f = await openTheirs(w, none, (await readGardens(w)).others[0], THEIRS);
  await f.loadTalk();
  return f;
};
async function letIn(g, w, member) {
  app.sql('PL', `UPDATE partners SET partner_id='${member}' WHERE member_id='m-jules'`);
  const code = await g.invite({ member }, true),
    f = await acceptInvite(
      w,
      none,
      (await readGardens(w)).others.find(o => o.id === g.id),
      code,
      THEIRS,
    );
  await f.loadTalk();
  return f;
}
/** A readable dream, what is said there, and who reacts to what: null for the dream. */
async function readable(title, words, reactions) {
  const d = (await J.call('POST', '/dreams', { title, category: 'travel', since: UNKNOWN, audience: 'list' })).id;
  for (const [w, text] of words) {
    const { me, name } = await w.call('GET', `/dreams/${d}/talk`);
    await w.call('POST', `/dreams/${d}/talk`, { text, me, name });
  }
  for (const [w, emoji, on] of reactions) await reactThere(w, d, emoji, on);
  return d;
}
async function reactThere(w, d, emoji, on = null) {
  const { me, name, messages } = await w.call('GET', `/dreams/${d}/talk`);
  await w.call('PUT', `/dreams/${d}/reactions`, { on: on && messages.find(m => m.text === on).id, emoji, me, name });
}
/** As the page takes them from an entry (source.ts, moveBetween). */
const leavingOf = async (g, e) => {
  const { messages, reactions } = await g.leaving(e);
  return [...messages, ...reactions];
};
/** As the page brings them (source.ts, comingWith). */
const coming = v => [
  ...v.messages.map(m => ({ from: m.id, guest: m.guest, text: m.text, at: m.created })),
  ...v.reactions.all.map(r => ({
    from: r.id,
    guest: r.guest,
    text: r.emoji,
    at: r.created,
    on: r.on ?? '',
    state: `${r.created}/${r.emoji}`,
  })),
];

before(async () => {
  app = await startApp(
    ['jules', 'fanny', 'max'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW),
      ('m-max','PG','Max','max@exemple.test',NULL,0,1,0,$NOW);
    INSERT INTO partners (member_id,partner_id) VALUES ('m-jules','m-fanny');`,
  );
  await J.call('GET', '/list');
  await J.call('PUT', '/list', { shares: [{ kind: 'group', id: 'PG' }] });
  const g = await createGarden(J, none, PASS, newCode());
  first = await g.save(null, 0, content('Dormir dans un phare'), []);
});
after(() => app?.stop());
beforeEach(() => app?.sql('DB', 'DELETE FROM dream_sends; DELETE FROM dream_reaction_sends'));

test('what a reaction is on is bound to it; an odd one is a message, never one that does not open', async () => {
  const key = await useDataKey(random(32)),
    at = '2026-01-02T03:04:05.000Z',
    entry = newId(),
    on = newId(),
    bound = { id: newId(), entry, guest: 1, since: 1, how: 0 },
    m = { ...bound, pos: 1, created: at, data: '' },
    back = async (words, was = {}) => openSaid(key, 'g', 1, { ...m, ...was, data: await sealSaid(key, 'g', 1, bound, words) });
  assert.equal((await back({ text: '❤️', at, on })).on, on);
  assert.equal((await back({ text: '❤️', at, on: '' })).on, '');
  assert.equal('on' in (await back({ text: '❤️', at })), false, 'an emoji said is only that');
  for (const odd of [
    { text: 'Un mot', at, on },
    { text: '🦖', at, on },
    { text: '❤️', at, on: 'x' },
    { text: '❤️', at, on: 3 },
  ]) {
    const is = await back(odd);
    assert.deepEqual([is.text, 'on' in is], [odd.text, false]);
  }
  for (const other of [{ guest: 0 }, { id: newId() }, { entry: newId() }, { since: 2 }, { how: 1 }])
    await assert.rejects(back({ text: '❤️', at, on }, other));
  const data = unb64(await sealSaid(key, 'g', 1, bound, { text: '❤️', at, on }));
  data[40] ^= 1;
  assert.deepEqual((await openAll(key, 'g', 1, [{ ...m, data: b64(data) }])).mute, [m.id]);
  // As long as a short message.
  assert.equal(data.length, unb64(await sealSaid(key, 'g', 1, bound, { text: 'Oui', at })).length);
});

test('one for each person on each thing, the last; the others, and one on what is gone, are never shown', () => {
  const say = (mid, guest, on, since = 2, how = 0) => ({
      id: mid,
      guest,
      since,
      how,
      entry: 'e',
      text: mid,
      ...(on === undefined ? {} : { on }),
    }),
    all = standing(
      [
        say('m', 0),
        say('a', 1, 'm'),
        say('b', 0, 'm'),
        say('c', 1, 'm'),
        // Someone who had access before, twice; and the owner under an earlier key.
        say('d', 1, 'm', 1),
        say('e', 0, 'm', 1),
        // From a backup, nothing says that they are the same person.
        say('f', 1, 'm', 0, 2),
        say('g', 1, 'm', 0, 2),
        say('h', 1, ''),
        // The owner on their own dream, one on nothing, one on a reaction, one on a message that does not open.
        say('i', 0, ''),
        say('j', 1, 'gone'),
        say('k', 1, 'a'),
        say('l', 1, 'mute'),
      ],
      ['mute'],
    );
  assert.deepEqual(
    [all.messages, all.reactions].map(l => l.map(m => m.id)),
    [['m'], ['c', 'e', 'd', 'f', 'g', 'h']],
  );
  assert.deepEqual(all.spent.sort(), ['a', 'b', 'i', 'j', 'k']);
});

test('both react, each once; the server sees messages only; what is news, and for whom', async () => {
  const g = await open();
  await refused('talk.notShared', g.say(first, 'Seul'));
  const f = await letIn(g, F, 'm-fanny');
  await g.say(first, 'On y va en train ?');
  await f.loadTalk();
  const on = idOf(f, first, 'On y va en train ?');
  await refused('dream.bad', g.react(first, '', '❤️'));
  await refused('dream.bad', f.react(first, on, 'Bravo'));
  await refused('react.gone', f.react(first, newId(), '❤️'));
  await f.react(first, '', '🙋');
  await f.react(first, on, '❤️');
  await g.loadTalk();
  assert.deepEqual(shown(g, first), [
    ['On y va en train ?'],
    [
      ['them', '🙋', ''],
      ['them', '❤️', 'On y va en train ?'],
    ],
  ]);
  assert.deepEqual([g.talkOf(first).unread, g.talkCount, g.reactCount], [true, 1, 2]);
  await g.readTalk(first, g.talkOf(first).last);
  assert.equal(g.talkOf(first).unread, false);
  // The owner's own, on their own message, is not for her; on hers it is.
  await f.readTalk(first, f.talkOf(first).last);
  await g.react(first, on, '👏');
  await f.loadTalk();
  assert.equal(f.talkOf(first).unread, false);
  await f.say(first, 'Avec une lampe');
  await g.loadTalk();
  await g.react(first, idOf(g, first, 'Avec une lampe'), '😂');
  await f.loadTalk();
  assert.deepEqual(
    [
      f.talkOf(first).unread,
      f
        .talkOf(first)
        .reactions.filter(r => r.news)
        .map(r => r.text),
    ],
    [true, ['😂']],
    'for the one who wrote it',
  );
  // Another takes its place, and the one before is erased.
  const n = rows().length;
  await f.react(first, on, '🎉');
  assert.equal(rows().length, n);
  assert.deepEqual(
    shown(f, first)[1].filter(r => r[0] === 'me'),
    [
      ['me', '🙋', ''],
      ['me', '🎉', 'On y va en train ?'],
    ],
  );
  // Rows as those of any short message; and nothing readable in them.
  assert.deepEqual([...new Set(rows().map(r => r.bytes))].length, 1);
  assert.deepEqual(Object.keys(rows()[0]).sort(), 'bytes created data entry garden gen guest how id pos since'.split(' '));
});

test('stopped between the two, or on two devices: the last one counts, and nothing is left over the next time', async () => {
  const g = await open(),
    [f, tablet] = [await theirs(), await theirs()],
    on = idOf(g, first, 'On y va en train ?'),
    hers = x => shown(x, first)[1].filter(r => r[2] === 'On y va en train ?' && r[0] !== (x.owner ? 'me' : 'them'));
  hook = (m, p) => {
    if (p.endsWith('/erase')) throw Object.assign(new Error('stop'), { code: 'stop' });
  };
  await f.react(first, on, '🌙');
  hook = null;
  await g.loadTalk();
  assert.deepEqual(
    hers(g).map(r => r[1]),
    ['🌙'],
  );
  const n = rows().length;
  await tablet.react(first, on, '☀️');
  assert.equal(rows().length, n - 1);
  // Two at once, the one not knowing of the other.
  await Promise.all([f.react(first, on, '🍀'), tablet.react(first, on, '🌸')]);
  for (const x of [f, tablet, g]) await x.loadTalk();
  assert.equal(hers(g).length, 1);
  assert.deepEqual(
    [hers(f), hers(tablet)].map(l => l[0][1]),
    [hers(g)[0][1], hers(g)[0][1]],
  );
  // An answer lost: it is there once.
  let lost = 1;
  afterwards = (m, p) => {
    if (m === 'POST' && p.endsWith('/messages') && lost-- > 0) throw new Error('no answer');
  };
  await f.react(first, on, '🔥');
  afterwards = null;
  await g.loadTalk();
  assert.deepEqual(
    hers(g).map(r => r[1]),
    ['🔥'],
  );
  assert.equal(rows(`entry='${first}'`).length, 2 + 4);
  // Taken away: none of hers comes back.
  await f.unreact(f.talkOf(first).reactions.find(r => r.on === on && r.by === 'me'));
  await g.loadTalk();
  assert.deepEqual(hers(g), []);
});

test('each takes away their own, the owner any; a message erased takes what one may erase, the rest is never shown', async () => {
  const g = await open(),
    f = await theirs(),
    mine = idOf(g, first, 'On y va en train ?'),
    his = f.talkOf(first).reactions.find(r => r.by === 'them' && r.on === mine);
  await f.unreact(his);
  await g.loadTalk();
  assert.ok(
    g.talkOf(first).reactions.some(r => r.id === his.id),
    'not someone else’s',
  );
  await g.unreact(g.talkOf(first).reactions.find(r => r.on === ''));
  await f.loadTalk();
  assert.equal(
    f.talkOf(first).reactions.some(r => r.on === ''),
    false,
  );
  await f.react(first, mine, '👀');
  await g.loadTalk();
  await g.eraseSaid([mine]);
  assert.deepEqual(shown(await open(), first), [['Avec une lampe'], [['me', '😂', 'Avec une lampe']]]);
  // She erases hers: his reaction stays on nothing, and neither sees it, nor is it counted.
  await f.loadTalk();
  const lamp = idOf(f, first, 'Avec une lampe');
  await f.eraseSaid([lamp]);
  const now = await open();
  assert.deepEqual(shown(now, first), [[], []]);
  assert.equal(rows(`entry='${first}'`).length, 1);
  assert.deepEqual([now.talkCount, now.reactCount, now.hasTalk], [0, 0, true]);
  // It goes with its owner's page when the dream is about to leave.
  const left = await now.leaving(first);
  assert.deepEqual([left.messages, left.reactions, left.last], [[], [], 0]);
  assert.equal(rows(`entry='${first}'`).length, 0);
});

test('nobody reacts once the discussion is closed, nor under another key than the one it was asked under', async () => {
  const g = await open(),
    f = await theirs();
  await g.say(first, 'Encore une idée');
  await f.loadTalk();
  const on = idOf(f, first, 'Encore une idée');
  await g.closeTalk(first, true);
  await refused('talk.closed', f.react(first, on, '❤️'));
  await refused('talk.closed', f.react(first, '', '❤️'));
  await g.closeTalk(first, false);
  await refused('garden.changed', g.react(first, on, '❤️', g.gen - 1));
  await f.react(first, on, '❤️');
  await f.react(first, '', '🌟');
});

test('as many a minute and a day as messages and reactions together on a readable dream, and counted apart from them', async () => {
  assert.deepEqual([GARDEN.sendsMinute, GARDEN.sendsDay], [40, 700]);
  const g = await open(),
    f = await theirs(),
    e = await g.save(null, 0, content('Un rêve bavard'), []),
    d = await readable('Un rêve lisible', [], []),
    clear = () => app.sql('DB', 'DELETE FROM dream_sends; DELETE FROM dream_reaction_sends'),
    sends = () => app.sql('DB', 'SELECT account, COUNT(*) n FROM dream_sends GROUP BY account ORDER BY account').map(r => [r.account, r.n]),
    fill = (who, n, at) =>
      app.sql(
        'DB',
        `INSERT INTO dream_sends (account,at) WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM k WHERE i<${n}) SELECT '${who}', '${at}' FROM k`,
      ),
    write = async text => {
      const { me, name } = await F.call('GET', `/dreams/${d}/talk`);
      return F.call('POST', `/dreams/${d}/talk`, { text, me, name });
    };
  await f.load();
  clear();
  // Fifteen in a row, then a message; and more, up to the last one.
  for (let i = 0; i < 15; i++) await f.react(e, '', i % 2 ? '❤️' : '🎉');
  await f.say(e, 'Et un mot');
  for (let i = 16; i < GARDEN.sendsMinute; i++) await f.react(e, '', i % 2 ? '❤️' : '🎉');
  const was = shown(f, e);
  assert.deepEqual(was, [['Et un mot'], [['me', '❤️', '']]]);
  await refused('garden.talkFast', f.react(e, '', '🌙'));
  await refused('garden.talkFast', f.say(e, 'Un de trop'));
  await f.loadTalk();
  assert.deepEqual(shown(f, e), was, 'the one before stays');
  assert.deepEqual(sends(), [['garden:acc-fanny', GARDEN.sendsMinute]]);
  // Hers on a readable dream go on, and the owner's here; then the reverse.
  await write('Ici aussi');
  await reactThere(F, d, '❤️');
  await g.say(e, 'Pas moi');
  clear();
  for (let i = 0; i < LIMITS.messagesMinute; i++) await write(`Vite ${i}`);
  await refused('talk.tooFast', write('Trop vite'));
  await f.say(e, 'Ici, oui');
  // In a day, and not after.
  clear();
  const hour = new Date(Date.now() - 3_600_000).toISOString();
  fill('garden:acc-fanny', GARDEN.sendsDay - 1, hour);
  await f.say(e, 'Le dernier du jour');
  await refused('garden.talkDay', f.say(e, 'Un de trop'));
  await write('Ici, encore');
  app.sql('DB', "UPDATE dream_sends SET at='2020-01-01T00:00:00.000Z'");
  await f.say(e, 'Le lendemain');
  assert.deepEqual(sends(), [['garden:acc-fanny', 1]], 'kept for a day');
  await g.loadTalk();
  await g.remove(e, 1, g.talkOf(e).last);
});

test('the end of an access, stopped at every step: each reaction is still on what it was, and is someone’s from before', async () => {
  let g = await open();
  const { gen } = g,
    was = shown(g, first),
    all = rows().length;
  assert.equal(was[1].length, 2);
  for (let stop = 0; ; stop++) {
    let n = 0;
    hook = () => {
      if (n++ === stop) throw Object.assign(new Error('stop'), { code: 'stop' });
    };
    const e = await g.endAccess().catch(x => x);
    hook = null;
    g = await open();
    assert.deepEqual(
      shown(g, first)[1].map(r => r.slice(1)),
      was[1].map(r => r.slice(1)),
      `stopped at ${stop}`,
    );
    if (!e || g.gen > gen) break;
  }
  assert.equal(g.gen, gen + 1);
  assert.equal(rows().length, all);
  assert.deepEqual([...new Set(g.talkOf(first).reactions.map(r => r.by))], ['before']);
  // Someone new does not take the place of the one before.
  const m = await letIn(g, M, 'm-max');
  await m.react(first, '', '🌟');
  await g.loadTalk();
  assert.deepEqual(shown(g, first)[1], [
    ['before', '❤️', 'Encore une idée'],
    ['before', '🌟', ''],
    ['them', '🌟', ''],
  ]);
  assert.deepEqual(shown(m, first)[1].at(-1), ['me', '🌟', '']);
  await g.endAccess();
});

test('of a readable dream: they come when all are its owner’s or the guest’s, checked by the server, and once', async () => {
  const g = await open(),
    f = await letIn(g, F, 'm-fanny'),
    d = await readable(
      'Traverser un lac gelé',
      [
        [J, 'Avec une luge'],
        [F, 'Et un chien'],
      ],
      [
        [F, '🙋', null],
        [F, '❤️', 'Avec une luge'],
        [J, '😂', 'Et un chien'],
      ],
    ),
    to = await g.save(null, 0, content('Traverser un lac gelé'), []),
    view = await g.incoming({ dream: d });
  assert.deepEqual([view.kept, view.reactions.kept, view.reactions.count, view.reactions.last], [true, true, 3, view.reactions.all[2].id]);
  // Its answer lost, then again.
  let lost = 1;
  afterwards = (m, p) => {
    if (p.endsWith('/copies') && lost-- > 0) throw new Error('no answer');
  };
  await g.bringSaid(to, { dream: d }, coming(view));
  afterwards = null;
  await g.bringSaid(to, { dream: d }, coming(view));
  const want = [
    ['Avec une luge', 'Et un chien'],
    [
      ['them', '🙋', ''],
      ['them', '❤️', 'Avec une luge'],
      ['me', '😂', 'Et un chien'],
    ],
  ];
  assert.deepEqual(shown(g, to), want);
  assert.equal(rows(`entry='${to}'`).length, 5);
  // Another one chosen since a try that stopped, and one taken away.
  await reactThere(F, d, '🎉', 'Avec une luge');
  await reactThere(F, d, null, null);
  await g.bringSaid(to, { dream: d }, coming(await g.incoming({ dream: d })));
  assert.deepEqual(shown(g, to)[1].sort(), [
    ['me', '😂', 'Et un chien'],
    ['them', '🎉', 'Avec une luge'],
  ]);
  assert.equal(rows(`entry='${to}'`).length, 4);
  await f.load();
  await f.loadTalk();
  assert.deepEqual(shown(f, to)[1].sort(), [
    ['me', '🎉', 'Avec une luge'],
    ['them', '😂', 'Et un chien'],
  ]);
  // Sealed as the other person's, or of another dream: none of them goes.
  const evil = await g.save(null, 0, content('Non'), []),
    all = coming(view),
    r = all.find(x => x.text === '😂');
  await refused('garden.changed', g.bringSaid(evil, { dream: d }, [{ ...r, on: '', guest: 1 }]));
  await refused('garden.changed', g.bringSaid(evil, { dream: await readable('Un autre', [], []) }, [{ ...r, on: '' }]));
  assert.equal(rows(`entry='${evil}'`).length, 0);
  // Without what it is on, it does not come.
  await g.bringSaid(evil, { dream: d }, [r]);
  assert.equal(rows(`entry='${evil}'`).length, 0);
  // Someone else reacted, or wrote: none can.
  await reactThere(M, d, '👏');
  const with3 = await g.incoming({ dream: d });
  assert.deepEqual([with3.kept, with3.reactions.kept, with3.reactions.all, with3.reactions.count], [true, false, [], 3]);
  const theirWord = await g.incoming({ dream: await readable('Voir un volcan', [[M, 'De près']], [[F, '❤️', null]]) });
  assert.deepEqual([theirWord.kept, theirWord.reactions.kept], [false, false]);
});

test('the readable dream is not erased when another emoji was chosen since they were copied', async () => {
  const d = await readable('Planter un verger', [], [[F, '🌻', null]]),
    g = await open(),
    { reactions } = await g.incoming({ dream: d }),
    { own } = (await J.call('GET', '/list')).dreams.find(x => x.id === d),
    erase = reacted =>
      J.call('POST', `/dreams/${d}/erase`, {
        updated: own.updated,
        notes: [],
        photos: [],
        times: [],
        talk: null,
        reactions: reactions.last,
        reacted,
      });
  await new Promise(r => setTimeout(r, 5));
  await reactThere(F, d, '🍀');
  await refused('dream.changed', erase(reactions.all[0].created));
  await erase((await g.incoming({ dream: d })).reactions.all[0].created);
});

test('from one locked category to another, then from a copy: on the same messages, once, and what is there now stays', async () => {
  const g = await open(),
    ring = await Ring.open(g),
    a = await ring.add({ name: 'Ailleurs' });
  await letIn(a, F, 'm-fanny');
  const [from] = [...g.entries.values()].filter(e => e.content.title === 'Traverser un lac gelé').map(e => e.id),
    to = await a.save(null, 0, content('Traverser un lac gelé'), []),
    left = await g.leaving(from);
  assert.equal((await a.incoming({ garden: g.id, of: from })).kept, true);
  for (let i = 0; i < 2; i++) await a.bringSaid(to, { garden: g.id, of: from }, [...left.messages, ...left.reactions]);
  assert.deepEqual(shown(a, to), shown(g, from));
  assert.equal(rows(`entry='${to}'`).length, 4);
  await ring.drop(a);

  // One that no longer counts is not in the file.
  hook = (m, p) => {
    if (p.endsWith('/erase')) throw Object.assign(new Error('stop'), { code: 'stop' });
  };
  await g.react(from, idOf(g, from, 'Et un chien'), '💪');
  hook = null;
  const was = shown(g, from),
    file = await makeBackup(ring, (await readGardens(J)).mine),
    b = await openBackupWith(file, PASS);
  assert.deepEqual(
    b.talk.get(from).map(m => m.text),
    ['Avec une luge', 'Et un chien', '🎉', '💪'],
  );
  nothing(TELLING, Buffer.from(await file.arrayBuffer()));
  const n = rows(`entry='${from}'`).length;
  await restoreAll(ring, b);
  assert.equal(rows(`entry='${from}'`).length, n, 'nothing is missing');
  // Another chosen since stays; one taken away comes back, on the message that is still there; and all of it on one that is not.
  const f = await theirs();
  await f.react(from, idOf(f, from, 'Avec une luge'), '🌈');
  await g.loadTalk();
  await g.unreact(g.talkOf(from).reactions.find(r => r.by === 'me'));
  for (let i = 0; i < 2; i++) await restoreAll(ring, b);
  assert.deepEqual(shown(g, from)[1].sort(), [
    ['me', '💪', 'Et un chien'],
    ['them', '🌈', 'Avec une luge'],
  ]);
  await g.eraseSaid(g.talkOf(from).messages.map(m => m.id));
  assert.equal(rows(`entry='${from}'`).length, 0);
  // Stopped once the messages are there, before the reactions.
  let sent = 0;
  hook = (m, p) => {
    if (p.endsWith('/copies') && sent++) throw Object.assign(new Error('stop'), { code: 'stop' });
  };
  await assert.rejects(restoreAll(ring, b), e => e.code === 'stop');
  hook = null;
  for (let i = 0; i < 2; i++) await restoreAll(ring, b);
  assert.deepEqual(shown(g, from)[0], was[0]);
  assert.deepEqual(shown(g, from)[1].sort(), [
    ['before', '🎉', 'Avec une luge'],
    ['me', '💪', 'Et un chien'],
  ]);
  assert.equal(rows(`entry='${from}'`).length, 4);
});

test('a page of before sees them as messages, and can neither copy them nor change the key without what they are on', async () => {
  const g = await open(),
    [from] = [...g.entries.values()].filter(e => e.content.title === 'Traverser un lac gelé').map(e => e.id),
    before = rows(),
    old = { ...J, call: (m, p, b, t) => J.call(m, p, b && 'format' in b ? { ...b, format: 11 } : b, t) },
    stale = await openMine(old, none, (await readGardens(J)).mine, { passphrase: PASS });
  assert.equal(GARDEN.format, 12);
  await refused(
    'garden.oldPage',
    stale.bringSaid(from, { backup: newId() }, [{ from: newId(), guest: 0, text: '❤️', at: '2026-01-02T03:04:05.000Z' }]),
  );
  await refused('garden.oldPage', stale.say(from, 'Non'));
  await refused('garden.oldPage', stale.endAccess());
  assert.deepEqual(rows(), before);
  // What that page made of one: a message, whose words are the emoji.
  const key = await useDataKey(random(32)),
    bound = { id: newId(), entry: newId(), guest: 0, since: 1, how: 0 },
    data = await sealSaid(key, 'g', 1, bound, { text: '❤️', at: '2026-01-02T03:04:05.000Z', on: newId() }),
    { text, at } = await unsealJson(key, ['message', 'g', 1, bound.entry, bound.id, 'owner', 1, 0], unb64(data), true);
  assert.ok(text.trim() && at);
  await (await open()).endAccess();
  assert.deepEqual(
    shown(await open(), from)[1].map(r => r.slice(1)),
    shown(g, from)[1].map(r => r.slice(1)),
  );
});

const AT = '2026-01-02T03:04:05.000Z';
const at = e => rows(`entry='${e}'`);
/** Counts the requests to erase; `fail`: they are refused. */
const erasing = (fail = false) => {
  const asked = [];
  hook = (m, p) => {
    if (!p.endsWith('/erase')) return;
    asked.push(p);
    if (fail) throw Object.assign(new Error('stop'), { code: 'stop' });
  };
  return asked;
};
/** The page's own request, with what `odd` gives in what it encrypts, in `bytes` bytes. */
async function byHand(odd, ask, bytes = 1024) {
  const seal = crypto.subtle.encrypt.bind(crypto.subtle);
  crypto.subtle.encrypt = (a, k, x) => {
    const clear = JSON.parse(new TextDecoder().decode(x));
    if (!clear.at) return seal(a, k, x);
    const full = new Uint8Array(bytes).fill(32);
    full.set(new TextEncoder().encode(JSON.stringify({ ...clear, ...odd })));
    return seal(a, k, full);
  };
  await ask().finally(() => {
    crypto.subtle.encrypt = seal;
  });
}

test('those that no longer count are erased by a page of whoever may, once each; not by one that only looks', async () => {
  const g = await open(),
    f = await letIn(g, F, 'm-fanny'),
    e = await g.save(null, 0, content('Plein de rien'), []);
  await f.load();
  // Made to fill the owner's room with what never shows.
  for (let i = 0; i < 4; i++) await byHand({ on: newId() }, () => f.say(e, i % 2 ? '❤️' : '👏'), 13 * 1024);
  // And the owner's, on a message that its guest erases.
  await f.say(e, 'Un mot');
  await g.loadTalk();
  await g.react(e, idOf(g, e, 'Un mot'), '❤️');
  await f.eraseSaid([idOf(f, e, 'Un mot')]);
  assert.equal(at(e).length, 5);
  await g.loadTalk();
  assert.equal(at(e).length, 5, 'only read');
  // Refused, nothing is said, and it is not asked again and again.
  let asked = erasing(true);
  const h = await open();
  for (let i = 0; i < 3; i++) await h.loadTalk(true);
  await h.loadTalk();
  assert.equal(asked.length, 1);
  assert.equal(at(e).length, 5);
  // A guest's page: their own only.
  asked = erasing();
  await f.loadTalk(true);
  await f.loadTalk();
  assert.deepEqual([asked.length, at(e).map(r => r.guest)], [1, [0]]);
  await f.say(e, 'Un autre mot');
  await byHand({ on: newId() }, () => f.say(e, '❤️'));
  asked = erasing();
  const k = await open();
  await k.loadTalk(true);
  await k.loadTalk(true);
  hook = null;
  assert.deepEqual([asked.length, at(e).length, shown(k, e)], [1, 1, [['Un autre mot'], []]]);
});

test('before a change of key too; when they cannot be erased, they are carried', async () => {
  const g = await open(),
    e = [...g.entries.values()].find(x => x.content.title === 'Plein de rien').id;
  for (const fail of [true, false]) {
    const f = await (fail ? theirs() : letIn(g, F, 'm-fanny'));
    await byHand({ on: newId() }, () => f.say(e, '❤️'));
    const n = at(e).length;
    erasing(fail);
    await g.endAccess();
    hook = null;
    assert.equal(at(e).length, fail ? n : 1);
    await g.loadTalk();
    assert.deepEqual(shown(g, e), [['Un autre mot'], []]);
  }
});

test('a move or a restore under way on another device: whatever is read of it, no reaction is taken for one on nothing', async () => {
  const g = await open(),
    all = Array.from({ length: GARDEN.talkCopies + 5 }, (_, i) => ({ from: `m${i}`, guest: 0, text: `Mot ${i}`, at: AT })),
    reactions = all.map((m, i) => ({ from: `r${i}`, guest: 0, text: '❤️', at: AT, on: m.from }));
  await letIn(g, F, 'm-fanny');
  const from = await g.save(null, 0, content('Un départ'), []),
    there = await (await Ring.open(g)).add({ name: 'Une arrivée' });
  await letIn(there, F, 'm-fanny');
  await g.bringSaid(from, { backup: newId() }, [...all, ...reactions]);
  assert.equal(at(from).length, 2 * all.length);
  const others = await Ring.open(await open()),
    other = others.every.find(x => x.id === there.id),
    bring = {
      restore: (e, some) => there.bringSaid(e, { backup: newId() }, some),
      move: (e, some) => there.bringSaid(e, { garden: g.id, of: from }, some),
    };
  for (const [how, go] of Object.entries(bring)) {
    const e = await there.save(null, 0, content(how), []);
    let read = 0,
      erased = 0;
    afterwards = async (m, p) => {
      if (p.endsWith('/erase')) erased++;
      if (!p.endsWith('/copies')) return;
      read++;
      await other.load();
      await other.loadTalk(true);
    };
    await go(e, how === 'move' ? await leavingOf(g, from) : [...all, ...reactions]);
    afterwards = null;
    assert.ok(read >= 3, `${how}: ${read}`);
    assert.equal(erased, 0, how);
    assert.deepEqual([there.talkOf(e).messages.length, there.talkOf(e).reactions.length], [all.length, all.length], how);
    assert.equal(at(e).length, 2 * all.length, how);
  }
  await there.endAccess();
});

test('one on a message that does not open, or when a message is missing from what was read, is not erased', async () => {
  const g = await open(),
    f = await letIn(g, F, 'm-fanny'),
    e = await g.save(null, 0, content('À moitié lu'), []);
  await g.say(e, 'On y est');
  await f.load();
  await f.loadTalk();
  await f.react(e, idOf(f, e, 'On y est'), '❤️');
  const [m, r] = at(e);
  // A page of messages without one that the server says is there: its entry came back from the bin meanwhile.
  let less = true;
  const partly = {
      ...F,
      call: async (...x) => {
        const v = await F.call(...x);
        if (!less || !x[1].includes('/messages?')) return v;
        less = false;
        return { ...v, messages: v.messages.filter(y => y.id !== m.id) };
      },
    },
    asked = erasing(),
    p = await openTheirs(partly, none, (await readGardens(F)).others[0], THEIRS);
  await p.loadTalk(true);
  assert.deepEqual([less, p.talkOf(e).reactions, asked], [false, [], []]);
  await p.loadTalk(true);
  assert.deepEqual(shown(p, e), [['On y est'], [['me', '❤️', 'On y est']]]);
  // One that does not open.
  app.sql('DB', `UPDATE dream_garden_messages SET data=zeroblob(1053) WHERE id='${m.id}'`);
  const h = await open(),
    k = await theirs();
  for (const x of [h, k]) await x.loadTalk(true);
  hook = null;
  assert.deepEqual([h.talkOf(e).mute, asked], [[m.id], []]);
  assert.deepEqual(
    at(e).map(x => x.id),
    [m.id, r.id],
  );
  await h.eraseSaid([m.id]);
  await g.endAccess();
});

test('a reaction whose message could not be put back is counted as missing', async () => {
  const g = await open(),
    e = await g.save(null, 0, content('Deux mots'), []),
    ring = await Ring.open(g),
    all = [
      { from: 'a', guest: 0, text: 'Le premier', at: AT },
      { from: 'b', guest: 1, text: 'Le second', at: AT },
      { from: 'c', guest: 0, text: '🎉', at: AT, on: 'b' },
    ];
  await g.bringSaid(e, { backup: newId() }, all);
  const b = await openBackupWith(await makeBackup(ring, (await readGardens(J)).mine), PASS);
  assert.deepEqual(await g.unsaid(e, all), { messages: 0, reactions: 0 });
  await g.eraseSaid([idOf(g, e, 'Le second')]);
  assert.deepEqual(await g.unsaid(e, all), { messages: 1, reactions: 1 });
  hook = (m, p) => {
    if (p.endsWith('/copies')) throw Object.assign(new Error('full'), { code: 'garden.talkFull' });
  };
  const { unsaid, unreacted } = await restoreAll(ring, b);
  hook = null;
  assert.deepEqual([unsaid, unreacted], [1, 1]);
});

test('a move done again never puts the emoji it brought over one chosen there since', async () => {
  const g = await open();
  await letIn(g, F, 'm-fanny');
  const d = await readable('Fait à demi', [[J, 'Un mot']], [[F, '🎉', 'Un mot']]),
    e = await g.save(null, 0, content('Fait à demi'), []),
    again = async () => g.bringSaid(e, { dream: d }, coming(await g.incoming({ dream: d })));
  await again();
  const f = await theirs();
  await f.react(e, idOf(f, e, 'Un mot'), '🌈');
  await again();
  assert.deepEqual(shown(g, e), [['Un mot'], [['them', '🌈', 'Un mot']]]);
  assert.equal(at(e).length, 2);
  // Changed where it comes from too: what was chosen here stays.
  await reactThere(F, d, '🍀', 'Un mot');
  await again();
  assert.deepEqual(shown(g, e)[1], [['them', '🌈', 'Un mot']]);
  await g.endAccess();
});

test('one sealed by hand with anything in it neither hides a message nor holds back the end of an access', async () => {
  const g = await open(),
    f = await letIn(g, F, 'm-fanny'),
    e = await g.save(null, 0, content('Au bord de l’eau'), []);
  await f.load();
  await f.say(e, 'Un mot');
  // The page's own request, with other words in what it encrypts.
  const seal = crypto.subtle.encrypt.bind(crypto.subtle);
  for (const odd of [{ on: 'nulle part' }, { on: { a: 1 } }, { on: newId(), text: 'Pas un emoji' }]) {
    crypto.subtle.encrypt = (a, k, x) => {
      const clear = JSON.parse(new TextDecoder().decode(x));
      const text = new TextEncoder().encode(JSON.stringify({ ...clear, ...odd })),
        full = new Uint8Array(1024).fill(32);
      full.set(text);
      return seal(a, k, clear.at ? full : x);
    };
    await f.say(e, '❤️').finally(() => {
      crypto.subtle.encrypt = seal;
    });
  }
  await g.loadTalk();
  assert.deepEqual(shown(g, e), [['Un mot', '❤️', '❤️', 'Pas un emoji'], []]);
  assert.deepEqual(g.mute, []);
  await g.endAccess();
  assert.equal(shown(await open(), e)[0].length, 4);
});

test('no emoji, nor what it is on, went through the network of the garden, or is in its tables', () => {
  assert.ok(traffic.length > 200);
  nothing(TELLING, traffic);
  assert.ok(rows().length);
  nothing(
    TELLING,
    rows().flatMap(r => Object.values(r).map(v => (v instanceof Uint8Array ? v : String(v)))),
  );
  // It would be found: in clear, and in base64.
  const left = JSON.stringify({ text: '❤️', on: 'x' });
  for (const seen of [left, Buffer.from(left).toString('base64'), b64(Buffer.from(left))]) assert.throws(() => nothing(TELLING, seen));
});
