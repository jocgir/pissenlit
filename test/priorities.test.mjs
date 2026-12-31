// One's priorities and how likely a dream is, on the server: where a dream goes, two devices at once, and nothing of either for
// anyone else, nor in the order of what they see.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './server.mjs';

let app;
before(async () => {
  app = await startApp(
    ['jules', 'fan', 'lea', 'paul'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('G','Famille',$NOW,'acc-jules');
     INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','G','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fan','G','Fanny','fan@exemple.test',NULL,0,1,0,$NOW);`,
  );
});
after(() => app?.stop());

async function api(who, method, path, body) {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { 'content-type': 'application/json', 'accept-language': 'fr', ...(who && { cookie: `pl_session=t-${who}` }) },
    body: body && JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
}
async function ok(...a) {
  const r = await api(...a);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
}
async function no(status, code, ...a) {
  const r = await api(...a);
  assert.deepEqual([r.status, r.body.code], [status, code]);
}
const ids = {};
const plant = async (title, category = 'travel', more = {}) => {
  ids[title] = (
    await ok('jules', 'POST', '/dreams', { title, category, since: { kind: 'year', at: '2001' }, audience: 'list', ...more })
  ).id;
};
const change = (title, b) => ok('jules', 'PUT', '/dreams/' + ids[title], b);
const place = (title, where, beside) => ok('jules', 'PUT', `/dreams/${ids[title]}/place`, { [where]: ids[beside] });
/** The titles of a category, by my priorities, those that came true included. */
const order = async (category = 'travel') =>
  (await ok('jules', 'GET', '/list')).dreams
    .filter(d => (d.custom?.id ?? d.category) === category && !d.own.inbox)
    .sort((a, b) => (a.own.rank < b.own.rank ? -1 : 1))
    .map(d => d.title)
    .join(' ');

test('where one puts them; a new one, one moved, sorted or brought back goes at the end', async () => {
  for (const t of ['A', 'B', 'C', 'D']) await plant(t);
  assert.equal(await order(), 'A B C D', 'as they were added');
  await place('C', 'before', 'A');
  await place('A', 'after', 'B');
  assert.equal(await order(), 'C B A D');
  await plant('E');
  // Made on a day long gone, as one that comes out of the garden.
  await plant('Old', 'travel', { created: '2020-01-01T00:00:00.000Z' });
  assert.equal(await order(), 'C B A D E Old');
  await change('C', { category: 'food' });
  await change('C', { category: 'travel' });
  await ok('jules', 'DELETE', '/dreams/' + ids.B);
  await ok('jules', 'POST', `/dreams/${ids.B}/restore`);
  assert.equal(await order(), 'A D E Old C B');
  await plant('Found', 'travel', { inbox: true });
  await place('A', 'after', 'B');
  await change('Found', { inbox: false });
  assert.equal(await order(), 'D E Old C B A Found');
  // Saved with the same category, it does not move.
  await change('D', { category: 'travel', title: 'D' });
  assert.equal(await order(), 'D E Old C B A Found');
});

test('two devices, and one that came true: nothing is lost, and it finds its place again', async () => {
  // Both read the same list; one adds a dream, the other puts one first.
  await plant('Meanwhile');
  await place('A', 'before', 'D');
  assert.equal(await order(), 'A D E Old C B Found Meanwhile');
  await change('E', { status: 'done', doneOn: '2025-01-01' });
  await place('Old', 'after', 'D');
  await place('B', 'before', 'A');
  await change('E', { again: true });
  assert.equal(await order(), 'B A D Old E C Found Meanwhile', 'still after the one it followed');
  // Beside one that left meanwhile: refused, and nothing moves.
  await change('C', { category: 'food' });
  await no(409, 'dream.changed', 'jules', 'PUT', `/dreams/${ids.B}/place`, { after: ids.C });
  await no(400, 'dream.bad', 'jules', 'PUT', `/dreams/${ids.B}/place`, {});
  await no(404, 'dream.notFound', 'fan', 'PUT', `/dreams/${ids.B}/place`, { after: ids.A });
  assert.equal(await order(), 'B A D Old E Found Meanwhile');
});

test('a category that goes away: its dreams come after the others, in their order', async () => {
  const c = await ok('jules', 'POST', '/categories', { name: 'Îles', drawing: 'fjord' });
  for (const t of ['X', 'Y', 'Z']) await plant(t, c.id);
  await place('Z', 'before', 'X');
  assert.equal(await order(c.id), 'Z X Y');
  await ok('jules', 'POST', `/categories/${c.id}/remove`, { to: 'food' });
  assert.equal(await order('food'), 'C Z X Y');
});

test('how likely: a level and its theme, or nothing', async () => {
  const near = { level: 2, theme: 'plain' };
  assert.deepEqual((await change('A', { odds: near })).own.odds, near);
  assert.deepEqual((await change('A', { title: 'A' })).own.odds, near, 'a page that does not know it leaves it');
  assert.deepEqual((await change('A', { odds: { level: 2, theme: 'weather', more: 1 } })).own.odds, { level: 2, theme: 'weather' });
  assert.equal((await change('A', { odds: null })).own.odds, null);
  for (const odds of [
    '50%',
    2,
    { level: 2 },
    { theme: 'plain' },
    { level: 0, theme: 'plain' },
    { level: 6, theme: 'plain' },
    { level: '2', theme: 'plain' },
    { level: 2, theme: 'x' },
  ])
    await no(400, 'dream.bad', 'jules', 'PUT', '/dreams/' + ids.A, { odds });
});

test('the theme the others start with: kept with my list, and no answer changes', async () => {
  const theme = async () => (await ok('jules', 'GET', '/list')).own.oddsTheme;
  assert.equal(await theme(), 'plain');
  await change('A', { odds: { level: 3, theme: 'plain' } });
  await ok('jules', 'PUT', '/list', { oddsTheme: 'needs' });
  assert.equal(await theme(), 'needs');
  await no(400, 'dream.bad', 'jules', 'PUT', '/list', { oddsTheme: 'x' });
  await ok('jules', 'PUT', '/list', { follow: true });
  assert.equal(await theme(), 'needs', 'what is not said stays');
  assert.deepEqual((await change('A', { title: 'A' })).own.odds, { level: 3, theme: 'plain' });
});

test('nobody else gets either, nor an order that tells: a list shared, « See as… », the secret link, a guest invited by an address', async () => {
  // Léa accepts; Paul is asked, and has not answered yet.
  const [lea, paul] = [
    await ok('jules', 'POST', '/guests', { email: 'lea@exemple.test' }),
    await ok('jules', 'POST', '/guests', { email: 'paul@exemple.test' }),
  ];
  await ok('jules', 'PUT', '/list', {
    shares: [
      { kind: 'member', id: 'm-fan' },
      { kind: 'guest', id: lea.id },
      { kind: 'guest', id: paul.id },
    ],
  });
  await ok('lea', 'POST', '/invitations/' + lea.id);
  await no(404, 'list.notFound', 'paul', 'GET', '/shared/' + (await ok('lea', 'GET', '/shared'))[0].id);
  const { link } = await ok('jules', 'PUT', '/list/link', { on: true }),
    [{ id }] = await ok('fan', 'GET', '/shared'),
    seen = async () =>
      JSON.stringify([
        await ok('fan', 'GET', '/shared/' + id),
        await ok('jules', 'GET', '/list/as/m-fan'),
        await ok('jules', 'GET', '/list/as/link'),
        await ok(null, 'GET', '/link/' + link),
        await ok('lea', 'GET', '/shared'),
        await ok('lea', 'GET', '/shared/' + id),
        await ok('lea', 'GET', `/dreams/${ids.A}/talk`),
        await ok('jules', 'GET', '/list/as/' + lea.id),
        await ok('paul', 'GET', '/shared'),
        await ok('paul', 'GET', '/invitations'),
      ]),
    was = await seen(),
    before = await order();
  assert.match(was, /"title":"Meanwhile"/);
  assert.equal((await ok('lea', 'GET', '/shared/' + id)).dreams.length, (await ok('fan', 'GET', '/shared/' + id)).dreams.length);
  assert.equal((await ok('paul', 'GET', '/invitations')).invitations.length, 1);
  // Every dream with a word, and the whole category turned round.
  for (const [i, t] of ['A', 'B', 'D', 'Old', 'Found', 'Meanwhile'].entries())
    await change(t, { odds: { level: (i % 5) + 1, theme: ['plain', 'dandelion', 'weather', 'needs'][i % 4] } });
  const all = before.split(' ');
  for (const t of all.slice(1)) await place(t, 'before', (await order()).split(' ')[0]);
  await ok('jules', 'PUT', '/list', { oddsTheme: 'dandelion' });
  assert.equal(await order(), all.reverse().join(' '));
  assert.equal(await seen(), was, 'to the letter');
  assert.doesNotMatch(was, /odds|rank|level|theme|"own"|dandelion/);
});

test('« Who sees what » and priorities: neither undoes the other', async () => {
  const { dreams } = await ok('jules', 'GET', '/list'),
    a = dreams.find(d => d.title === 'A'),
    was = await order();
  // Put elsewhere since the page was read: still the same dream for whom it is shared with.
  await place(
    'A',
    'after',
    was.split(' ').findLast(t => t !== 'A'),
  );
  const put = await order();
  const { done } = await ok('jules', 'PUT', '/list/audience', {
    sets: [{ audience: 'private', dreams: [{ id: a.id, updated: a.own.updated }] }],
  });
  assert.deepEqual([done, await order()], [[a.id], put]);
  const now = (await ok('jules', 'GET', '/list')).dreams.find(d => d.title === 'A').own;
  assert.deepEqual([now.audience, now.odds], ['private', a.own.odds]);
  assert.ok(now.odds.level && now.odds.theme);
});

test('shown to those who see the dream, only once its owner says so: the level and its words, never by the secret link', async () => {
  const [{ id }] = await ok('fan', 'GET', '/shared'),
    { link } = (await ok('jules', 'GET', '/list')).own,
    mine = async t => (await ok('jules', 'GET', '/list')).dreams.find(d => d.title === t).own,
    from = async (who, path, t) => (await ok(who, 'GET', path)).dreams.find(d => d.title === t),
    // A guest who accepted, a member, and « See as… » that member: the very same thing.
    seen = async t => {
      const all = await Promise.all([from('fan', '/shared/' + id, t), from('lea', '/shared/' + id, t), from('jules', '/list/as/m-fan', t)]);
      assert.deepEqual(all[2], all[0]);
      assert.deepEqual(all[1].odds, all[0].odds);
      for (const path of ['/list/as/link', '/link/' + link])
        assert.doesNotMatch(JSON.stringify(await ok('jules', 'GET', path)), /odds|theme/);
      return all[0];
    };
  await change('B', { odds: { level: 4, theme: 'needs' } });
  const off = await seen('B'),
    other = await seen('D');
  assert.ok(!('odds' in off));
  assert.equal((await change('B', { oddsShown: true })).own.oddsShown, true);
  assert.deepEqual(await seen('B'), { ...off, odds: { level: 4, theme: 'needs' } }, 'that, and nothing else');
  assert.deepEqual(await seen('D'), other, 'for that dream only');
  // Another theme, another level: still what its owner reads.
  await change('B', { odds: { level: 4, theme: 'weather' } });
  assert.deepEqual((await seen('B')).odds, { level: 4, theme: 'weather' });
  // Come true, there is nothing to say, unless it is to do again.
  await change('B', { status: 'done', doneOn: '2025-01-01' });
  assert.ok(!('odds' in (await seen('B'))));
  await change('B', { again: true });
  assert.ok((await seen('B')).odds);
  await change('B', { status: 'someday' });
  // Taken back: at once, and to the letter.
  await change('B', { oddsShown: false });
  assert.ok(!('odds' in (await seen('B'))));
  // No answer: nothing to show, and the next one is not shown by itself.
  await change('B', { oddsShown: true });
  assert.equal((await change('B', { odds: null })).own.oddsShown, false);
  assert.equal((await change('B', { oddsShown: true })).own.oddsShown, false);
  assert.equal((await change('B', { odds: null, oddsShown: true })).own.oddsShown, false);
  await change('B', { odds: { level: 1, theme: 'plain' } });
  assert.equal((await mine('B')).oddsShown, false);
  assert.ok(!('odds' in (await seen('B'))));
  // A new one is off at first, whatever is sent.
  await plant('New', 'travel', { odds: { level: 1, theme: 'plain' }, oddsShown: true });
  assert.equal((await mine('New')).oddsShown, false);
  await no(404, 'dream.notFound', 'fan', 'PUT', '/dreams/' + ids.B, { oddsShown: true });
  // Private again: gone with the dream.
  await change('B', { oddsShown: true, audience: 'private' });
  assert.equal(await from('fan', '/shared/' + id, 'B'), undefined);
});

test('« Show my priorities », per share of the list: positions among the dreams seen, in each category, and nothing of the others', async () => {
  const c = await ok('jules', 'POST', '/categories', { name: 'Ordre', drawing: 'fjord' }),
    [{ id }] = await ok('fan', 'GET', '/shared'),
    { shares } = (await ok('jules', 'GET', '/list')).own,
    asked = more => shares.map(({ kind, id }) => ({ kind, id, ...(id === 'm-fan' ? more : {}) })),
    save = more => ok('jules', 'PUT', '/list', { shares: asked(more) }),
    places = l => Object.fromEntries(l.dreams.filter(d => d.custom?.id === c.id).map(d => [d.title, d.place]));
  for (const t of ['P1', 'P2', 'P3', 'P4']) await plant(t, c.id);
  await place('P4', 'before', 'P1');
  await change('P1', { audience: 'private' });
  await change('P2', { status: 'done', doneOn: '2025-01-01' });
  const none = { P2: undefined, P3: undefined, P4: undefined },
    seen = () => ok('fan', 'GET', '/shared/' + id);
  assert.deepEqual(places(await seen()), none, 'off at the start');
  await save({ ranks: true });
  // P1, that she does not see, leaves no gap; P2 came true.
  assert.deepEqual(places(await seen()), { P2: undefined, P3: 2, P4: 1 });
  assert.deepEqual(await ok('jules', 'GET', '/list/as/m-fan'), { ...(await seen()) }, 'and « See as… » says the same');
  assert.doesNotMatch(JSON.stringify(await seen()), /rank/);
  // One shared with her by itself is among them; and it counts in its own category only.
  await change('P1', { audience: 'some', shares: [{ kind: 'member', id: 'm-fan' }] });
  assert.deepEqual(places(await seen()), { P1: 2, P2: undefined, P3: 3, P4: 1 });
  // Each share has its own, and the secret link none.
  for (const l of [await ok('lea', 'GET', '/shared/' + id), await ok('jules', 'GET', '/list/as/link')])
    assert.ok(l.dreams.length && l.dreams.every(d => !('place' in d)));
  // A page from before, or one that is late, says nothing of it: it stays.
  await save({});
  assert.equal(places(await seen()).P4, 1);
  assert.equal((await ok('jules', 'GET', '/list')).own.shares.find(s => s.id === 'm-fan').ranks, true);
  await no(400, 'share.bad', 'jules', 'PUT', '/list', { shares: asked({ ranks: 'yes' }) });
  await save({ ranks: false });
  assert.deepEqual(places(await seen()), { P1: undefined, ...none });
  // Taken out of the shares and put back: off again.
  await save({ ranks: true });
  await ok('jules', 'PUT', '/list', { shares: asked({}).filter(s => s.id !== 'm-fan') });
  await save({});
  assert.deepEqual(places(await seen()), { P1: undefined, ...none });
});
