// « Who sees what », through the API: the visibility of several dreams at once, who then sees them, what was changed elsewhere
// left alone, and all of it put back as it was, the journal included. Run: npm test
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './server.mjs';
import { LIMITS, UNKNOWN } from '../shared/dream.ts';

let app;
before(async () => {
  // Jules's group: the Tremblays (Fanny, Léa and Max). Sam's is another one.
  app = await startApp(
    ['jules', 'fanny', 'lea', 'sam'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules'), ('XX','Ailleurs',$NOW,'acc-sam');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW),
      ('m-lea','PG','Léa','lea@exemple.test',NULL,0,1,0,$NOW), ('m-max','PG','Max',NULL,NULL,0,1,0,$NOW),
      ('x-sam','XX','Sam','sam@exemple.test',NULL,1,1,0,$NOW);
    INSERT INTO families (id,group_id,name,pos) VALUES ('f-gagnon','PG','Les Gagnon',1);
    INSERT INTO member_families (member_id,family_id) VALUES ('m-lea','f-gagnon');`,
  );
  await ok('PUT', '/list', { shares: [FANNY] });
});
after(() => app?.stop());

async function api(method, path, body, who = 'jules') {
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
const FANNY = { kind: 'member', id: 'm-fanny' },
  LEA = { kind: 'member', id: 'm-lea' },
  GAGNON = { kind: 'family', id: 'f-gagnon' },
  AT = '/list/audience',
  TOLD = { shares: ['m-fanny'], link: false };
let n = 0;
const plant = async (more = {}) => ok('POST', '/dreams', { title: `Rêve ${++n}`, category: 'joy', since: UNKNOWN, ...more });
const mine = async id => (await ok('GET', '/list')).dreams.find(d => d.id === id);
const asRead = d => ({ id: d.id, updated: d.own.updated });
/** One visibility for these dreams, as they are now. */
const change = async (audience, ids, shares, list = TOLD) => {
  const { dreams } = await ok('GET', '/list');
  return { sets: [{ audience, shares, dreams: ids.map(id => asRead(dreams.find(d => d.id === id))) }], list };
};
const sees = async who => {
  const l = (await ok('GET', '/shared', null, who)).find(x => x.name === 'Jules');
  return l ? (await ok('GET', '/shared/' + l.id, null, who)).dreams.map(d => d.id) : [];
};
const both = async id => [(await sees('fanny')).includes(id), (await sees('lea')).includes(id)];

test('several at once, to each visibility, and only those asked for', async () => {
  const [a, b, c] = [await plant(), await plant({ audience: 'list' }), await plant()];
  const r = await ok('PUT', AT, await change('list', [a.id, b.id]));
  assert.deepEqual(r.done.sort(), [a.id, b.id].sort());
  assert.equal((await mine(a.id)).own.updated, r.updated);
  assert.deepEqual(
    [await both(a.id), await both(b.id), await both(c.id)],
    [
      [true, false],
      [true, false],
      [false, false],
    ],
  );
  await ok('PUT', AT, await change('some', [a.id, c.id], [GAGNON]));
  assert.deepEqual(
    [await both(a.id), await both(c.id)],
    [
      [false, true],
      [false, true],
    ],
  );
  assert.deepEqual(
    (await mine(a.id)).own.shares.map(s => [s.name, s.journal]),
    [['Les Gagnon', false]],
  );
  await ok('PUT', AT, await change('private', [a.id, b.id, c.id]));
  assert.deepEqual([await sees('fanny'), await sees('lea')], [[], []]);
  assert.deepEqual((await mine(a.id)).own.shares, [], 'as when it is done dream by dream');
});

test('made private: the discussion is closed to the others at once, and its messages are kept', async () => {
  const d = await plant({ audience: 'some', shares: [FANNY] }),
    talk = `/dreams/${d.id}/talk`,
    t = await ok('GET', talk, null, 'fanny');
  await ok('POST', talk, { text: 'Moi aussi', me: t.me, name: t.name }, 'fanny');
  await ok('PUT', AT, await change('private', [d.id]));
  await no(404, 'dream.notFound', 'GET', talk, null, 'fanny');
  const left = await ok('GET', talk);
  assert.deepEqual([left.shared, left.messages.map(m => m.text)], [false, ['Moi aussi']]);
});

test('changed elsewhere, in the bin, to sort, or not mine: left alone, and the page is told', async () => {
  const [a, b, c, d, e] = [await plant(), await plant(), await plant(), await plant(), await plant()],
    asked = await change('list', [a.id, b.id, c.id, d.id, e.id]);
  await ok('PUT', '/dreams/' + b.id, { audience: 'some', shares: [LEA] });
  await ok('DELETE', '/dreams/' + c.id);
  await ok('PUT', '/dreams/' + d.id, { inbox: true });
  // Even one that says it was read since.
  asked.sets[0].dreams[3].updated = (await mine(d.id)).own.updated;
  app.sql('DB', `UPDATE dreams SET owner='acc-sam' WHERE id='${e.id}'`);
  assert.deepEqual((await ok('PUT', AT, asked)).done, [a.id]);
  const kept = await mine(b.id);
  assert.deepEqual([kept.own.audience, kept.own.shares.map(s => s.id)], ['some', ['m-lea']]);
  assert.equal((await mine(d.id)).own.audience, 'private');
  assert.deepEqual((await ok('PUT', AT, asked)).done, [], 'nor twice');
  // Someone else's session changes none of mine.
  assert.deepEqual((await ok('PUT', AT, await change('private', [a.id]), 'fanny')).done, []);
  assert.equal((await mine(a.id)).own.audience, 'list');
});

test('only with whom one may share, all of it or nothing', async () => {
  const [a, b] = [await plant({ audience: 'some', shares: [LEA] }), await plant()],
    still = async () => {
      assert.deepEqual(
        [await mine(a.id), await mine(b.id)].map(d => [d.own.audience, d.own.shares.map(s => s.id)]),
        [
          ['some', ['m-lea']],
          ['private', []],
        ],
      );
    };
  const asked = async shares => change('some', [a.id, b.id], shares);
  await no(403, 'share.notMine', 'PUT', AT, await asked([FANNY, { kind: 'member', id: 'x-sam' }]));
  await no(403, 'share.notMine', 'PUT', AT, await asked([FANNY, { kind: 'group', id: 'XX' }]));
  await no(409, 'share.changed', 'PUT', AT, await asked([FANNY, { kind: 'member', id: 'gone' }]));
  await no(400, 'share.bad', 'PUT', AT, await asked([{ kind: 'account', id: 'acc-sam' }]));
  await no(400, 'share.bad', 'PUT', AT, await asked('all'));
  // One set right and another not: neither.
  const two = await change('private', [a.id]);
  two.sets.push((await change('some', [b.id], [{ kind: 'group', id: 'XX' }])).sets[0]);
  await no(403, 'share.notMine', 'PUT', AT, two);
  await still();
  for (const sets of [
    null,
    [null],
    [{ audience: 'all', dreams: [] }],
    [{ audience: 'private' }],
    [{ audience: 'private', dreams: [{ id: a.id }] }],
    [{ audience: 'private', dreams: [asRead(a), asRead(a)] }],
  ])
    await no(400, 'dream.bad', 'PUT', AT, { sets });
  await no(401, 'account.loginRequired', 'PUT', AT, { sets: [] }, null);
  await still();
});

test('like my list: refused when it is shared with someone the page did not name', async () => {
  const d = await plant();
  await no(400, 'dream.bad', 'PUT', AT, await change('list', [d.id], undefined, null));
  await no(409, 'share.changed', 'PUT', AT, await change('list', [d.id], undefined, { shares: [], link: false }));
  await ok('PUT', '/list/link', { on: true });
  await no(409, 'share.changed', 'PUT', AT, await change('list', [d.id]));
  assert.equal((await mine(d.id)).own.audience, 'private');
  await ok('PUT', AT, await change('list', [d.id], undefined, { ...TOLD, link: true }));
  await ok('PUT', '/list/link', { on: false });
  // Fewer than it said, or a share that reaches nobody any more: nobody unexpected.
  app.sql('DB', "INSERT INTO dream_shares (owner,dream_id,kind,target,group_id) VALUES ('acc-jules','','member','gone','PG')");
  await ok('PUT', AT, await change('private', [d.id]));
  assert.deepEqual((await ok('PUT', AT, await change('list', [d.id], undefined, { shares: ['m-fanny', 'm-lea'], link: true }))).done, [
    d.id,
  ]);
});

test('undone: each as it was, with its people and the notes each of them read; a note kept since stays so', async () => {
  const a = await plant({ audience: 'some', shares: [FANNY, { ...LEA, journal: { notes: [] } }] }),
    b = await plant({ audience: 'list' }),
    c = await plant();
  const note = async (text, readers) =>
    (await ok('POST', `/dreams/${a.id}/notes`, { text, readers })).own.notes.find(x => x.text === text).id;
  const [read, , since] = [await note('Lu', ['m-lea']), await note('Pas ouvert', []), await note('Gardé depuis', ['m-lea'])];
  const journal = async () => {
    const [{ id }] = await ok('GET', '/shared', null, 'lea');
    return (await ok('GET', '/shared/' + id, null, 'lea')).dreams.find(d => d.id === a.id)?.journal?.map(x => x.text);
  };
  assert.deepEqual(await journal(), ['Gardé depuis', 'Lu']);
  // Fanny and Léa again: the journal stays as it is for whoever had it, and opens to nobody.
  await ok('PUT', AT, await change('some', [a.id], [{ ...FANNY, journal: 'keep' }, { ...LEA, journal: 'keep' }, GAGNON]));
  assert.deepEqual(await journal(), ['Gardé depuis', 'Lu']);
  assert.deepEqual(
    (await mine(a.id)).own.shares.map(s => [s.id, s.journal]),
    [
      ['f-gagnon', false],
      ['m-fanny', false],
      ['m-lea', true],
    ],
  );
  await ok('PUT', AT, await change('private', [a.id, b.id, c.id]));
  assert.equal(app.sql('DB', `SELECT * FROM dream_note_readers WHERE scope='${a.id}'`).length, 0);
  await ok('PUT', `/dreams/${a.id}/notes/${since}`, { alone: true });
  const back = async id => (await change('list', [id])).sets[0].dreams;
  const undo = {
    sets: [
      { audience: 'some', shares: [FANNY, { ...LEA, journal: { notes: [read, since] } }], dreams: await back(a.id) },
      { audience: 'list', dreams: await back(b.id) },
      { audience: 'private', dreams: await back(c.id) },
    ],
    list: TOLD,
  };
  await ok('PUT', '/dreams/' + c.id, { title: 'Un autre titre' });
  assert.deepEqual((await ok('PUT', AT, undo)).done.sort(), [a.id, b.id].sort());
  assert.deepEqual(
    [await both(a.id), await both(b.id)],
    [
      [true, true],
      [true, false],
    ],
  );
  assert.deepEqual(await journal(), ['Lu']);
  // A note of another dream is never opened by it.
  const other = (await ok('POST', `/dreams/${c.id}/notes`, { text: 'Ailleurs' })).own.notes[0].id;
  await ok('PUT', AT, await change('some', [a.id], [{ ...LEA, journal: { notes: [other] } }]));
  assert.equal(await journal(), undefined);
});

test('from the list to some: whoever read the journal goes on with the same notes; nobody else starts to', async () => {
  await ok('PUT', '/list', { shares: [{ ...FANNY, journal: { notes: [] } }, LEA] });
  const told = { shares: ['m-fanny', 'm-lea'], link: false },
    d = await plant({ audience: 'list' }),
    note = (text, readers) => ok('POST', `/dreams/${d.id}/notes`, { text, readers }),
    read = async who => {
      const { id } = (await ok('GET', '/shared', null, who)).find(x => x.name === 'Jules');
      return (await ok('GET', '/shared/' + id, null, who)).dreams.find(x => x.id === d.id)?.journal?.map(x => x.text);
    };
  await note('Pour Fanny', ['m-fanny']);
  await note('Pour moi', []);
  const keep = x => ({ ...x, journal: 'keep' }),
    r = await ok('PUT', AT, await change('some', [d.id], [keep(FANNY), keep(LEA)], told));
  assert.deepEqual([r.was, await read('fanny'), await read('lea')], [{}, ['Pour Fanny'], undefined]);
  // The whole group: more people than her, so not the journal.
  const g = await ok('PUT', AT, await change('some', [d.id], [keep({ kind: 'group', id: 'PG' })], told));
  assert.equal(await read('fanny'), undefined);
  assert.deepEqual(
    g.was[d.id].map(x => [x.id, x.journal?.notes.length]).sort(),
    [
      ['m-fanny', 1],
      ['m-lea', undefined],
    ],
    'as it was, to come back to',
  );
  // From private, « as it is » gives nothing.
  await ok('PUT', AT, await change('private', [d.id], undefined, told));
  await ok('PUT', AT, await change('some', [d.id], [keep(FANNY)], told));
  assert.equal(await read('fanny'), undefined);
  await ok('PUT', '/list', { shares: [FANNY] });
});

test('a whole list at once', async () => {
  const at = new Date().toISOString(),
    { dreams } = await ok('GET', '/list'),
    more = LIMITS.dreams - dreams.length;
  app.sql(
    'DB',
    `INSERT INTO dreams (id,owner,title,category,since_kind,audience,created,updated) VALUES ${Array.from({ length: more }, (_, i) => `('un-long-id-${i}','acc-jules','Rêve','joy','year','private','${at}','${at}')`).join()}`,
  );
  const all = (await ok('GET', '/list')).dreams.filter(d => !d.own.inbox).map(d => d.id);
  assert.equal((await ok('PUT', AT, await change('some', all, [FANNY, LEA, GAGNON]))).done.length, all.length);
  assert.equal((await sees('lea')).length, all.length);
  await no(400, 'dream.bad', 'PUT', AT, {
    sets: [{ audience: 'private', dreams: Array.from({ length: LIMITS.dreams + 1 }, (_, i) => ({ id: `d${i}`, updated: at })) }],
  });
  assert.equal((await ok('PUT', AT, await change('private', all))).done.length, all.length);
  assert.deepEqual(await sees('lea'), []);
});
