// Categories of one's own (server/categories.ts): making, naming, ordering and removing them without losing a dream, what
// someone else is told of them, and a list that changes hands.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startApp } from './server.mjs';

let app;
before(async () => {
  app = await startApp(
    ['jules', 'fan', 'noe'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('G','Famille',$NOW,'acc-jules');
     INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','G','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fan','G','Fanny','fan@exemple.test',NULL,0,1,0,$NOW);`,
  );
});
after(() => app?.stop());

const APP = 15;
const UNKNOWN = { kind: 'unknown', at: null };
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
const list = who => ok(who, 'GET', '/list');
const make = (who, name, drawing = 'fjord') => ok(who, 'POST', '/categories', { name, drawing });
const plant = (who, title, category, more = {}) => ok(who, 'POST', '/dreams', { title, category, since: UNKNOWN, ...more });
const inIt = (l, id) => l.dreams.filter(d => d.custom?.id === id).map(d => d.title);
const find = (l, id) => l.categories.find(c => c.id === id);
const rows = sql => app.sql('DB', sql);

let boat;
test('making one: a name, a drawing, and dreams in it', async () => {
  await list('jules');
  await no(401, 'account.loginRequired', null, 'POST', '/categories', { name: 'X', drawing: 'fjord' });
  await no(400, 'category.nameRequired', 'jules', 'POST', '/categories', { name: '  ', drawing: 'fjord' });
  await no(400, 'dream.bad', 'jules', 'POST', '/categories', { name: 'X', drawing: 'nope' });
  boat = (await make('jules', '  Voile <b> ')).id;
  const d = await plant('jules', 'Traverser', boat);
  assert.deepEqual([d.category, d.custom], ['travel', { id: boat, drawing: 'fjord' }], 'a page left open still knows its category');
  const l = await list('jules');
  assert.equal(l.categories.length, APP + 1);
  assert.deepEqual(l.categories.at(-1), { id: boat, name: 'Voile <b>', drawing: 'fjord', count: 1 });
  // Out and back in; and another change leaves it where it is.
  const p = '/dreams/' + d.id;
  assert.equal((await ok('jules', 'PUT', p, { category: 'joy' })).custom, null);
  assert.equal((await ok('jules', 'PUT', p, { category: boat })).custom.id, boat);
  assert.equal((await ok('jules', 'PUT', p, { title: 'Traverser la mer' })).custom.id, boat);
});

test("nobody uses, changes or removes someone else's", async () => {
  await list('fan');
  await no(404, 'category.notFound', 'fan', 'POST', '/dreams', { title: 'X', category: boat, since: UNKNOWN });
  await no(404, 'category.notFound', 'fan', 'PUT', '/categories/' + boat, { name: 'X', drawing: 'tent' });
  await no(404, 'category.notFound', 'fan', 'POST', `/categories/${boat}/remove`, { to: 'joy' });
  const mine = (await make('fan', 'À moi')).id;
  await plant('fan', 'Le mien', mine);
  await no(404, 'category.notFound', 'fan', 'POST', `/categories/${mine}/remove`, { to: boat });
  assert.deepEqual(inIt(await list('fan'), mine), ['Le mien']);
  assert.equal(find(await list('jules'), boat).name, 'Voile <b>');
});

test("naming: mine, and the app's for this list only, with a way back", async () => {
  await ok('jules', 'PUT', '/categories/' + boat, { name: 'Voile', drawing: 'tent' });
  let l = await list('jules');
  assert.deepEqual([find(l, boat).name, find(l, boat).drawing], ['Voile', 'tent']);
  assert.equal(l.dreams[0].category, 'family', 'the one it goes by follows its drawing');
  await ok('jules', 'PUT', '/categories/travel', { name: 'Partir' });
  await ok('jules', 'PUT', '/categories/food', { name: "L'assiette « $.x »" });
  l = await list('jules');
  assert.deepEqual([find(l, 'travel').name, find(l, 'food').name, find(l, 'joy').name], ['Partir', "L'assiette « $.x »", null]);
  assert.equal(find(await list('fan'), 'travel').name, null);
  await ok('jules', 'PUT', '/categories/travel', { name: null });
  assert.equal(find(await list('jules'), 'travel').name, null);
  assert.equal(find(await list('jules'), 'food').name, "L'assiette « $.x »");
  await no(400, 'category.nameRequired', 'jules', 'PUT', '/categories/food', { name: '  ' });
  await no(404, 'category.notFound', 'jules', 'PUT', '/categories/nope', { name: 'X', drawing: 'tent' });
});

test('the order: what is asked for, then the rest', async () => {
  await ok('jules', 'PUT', '/list', { order: [boat, 'joy', 'joy', 'nope', 7, 'travel'] });
  const ids = (await list('jules')).categories.map(c => c.id);
  assert.deepEqual(ids.slice(0, 5), [boat, 'joy', 'travel', 'adventure', 'nature']);
  assert.equal(ids.length, APP + 1);
  const late = (await make('jules', 'Tard')).id;
  assert.equal((await list('jules')).categories.at(-1).id, late);
  await ok('jules', 'POST', `/categories/${late}/remove`, {});
  await ok('jules', 'PUT', '/list', { hidden: ['career'] });
  assert.deepEqual(
    (await list('jules')).categories.map(c => c.id),
    ids,
    'hiding one leaves the order',
  );
});

test('someone else is told only of a category that holds a dream they see', async () => {
  const secret = (await make('jules', 'Nom à taire', 'whale')).id,
    d = await plant('jules', 'Privé', secret);
  await plant('jules', 'À trier', secret, { inbox: true, audience: 'list' });
  const gone = await plant('jules', 'Jeté', secret, { audience: 'list' });
  await ok('jules', 'DELETE', '/dreams/' + gone.id);
  await ok('jules', 'PUT', '/categories/dare', { name: 'Autre nom à taire' });
  await plant('jules', 'Privé aussi', 'dare');
  await ok('jules', 'PUT', '/list', { shares: [{ kind: 'group', id: 'G' }] });
  const { link } = await ok('jules', 'PUT', '/list/link', { on: true });
  await ok('jules', 'PUT', '/dreams/' + (await list('jules')).dreams.find(x => x.custom?.id === boat).id, { audience: 'list' });
  const { id } = (await ok('fan', 'GET', '/shared'))[0];
  const views = async () => [
    await ok('fan', 'GET', '/shared/' + id),
    await ok(null, 'GET', '/link/' + link),
    await ok('jules', 'GET', '/list/as/link'),
    await ok('jules', 'GET', '/list/as/m-fan'),
  ];
  for (const l of await views()) {
    assert.deepEqual(l.categories, [{ id: boat, name: 'Voile', drawing: 'tent' }], 'and not how many dreams it holds');
    assert.ok(!/taire|whale|count/.test(JSON.stringify(l)) && !JSON.stringify(l).includes(secret));
  }
  assert.ok(!JSON.stringify(await ok('fan', 'GET', '/shared')).includes('taire'));
  // Kept for one person: that person is told, the link is not.
  await ok('jules', 'PUT', '/dreams/' + d.id, { audience: 'some', shares: [{ kind: 'member', id: 'm-fan' }] });
  const [fan, byLink, asLink, asFan] = await views();
  for (const l of [fan, asFan])
    assert.deepEqual(
      l.categories.map(c => c.name),
      ['Voile', 'Nom à taire'],
    );
  for (const l of [byLink, asLink])
    assert.deepEqual(
      l.categories.map(c => c.name),
      ['Voile'],
    );
});

test('someone else is given only the photos of the dreams they see', async () => {
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  const l = await list('jules'),
    { link } = l.own,
    mine = l.dreams.filter(d => !d.own.inbox);
  for (const d of mine)
    for (const kind of ['dream', 'dream', 'memory']) {
      const r = await fetch(`${app.base}/api/dreams/${d.id}/photo/${kind}`, {
        method: 'PUT',
        headers: { 'content-type': 'image/png', cookie: 'pl_session=t-jules' },
        body: PNG,
      });
      assert.equal(r.status, 200);
    }
  const ids = x => [...x.photos, ...x.memoryPhotos].map(p => p.id),
    all = new Map((await list('jules')).dreams.map(d => [d.id, ids(d)])),
    { id } = (await ok('fan', 'GET', '/shared'))[0];
  for (const [who, path] of [
    ['fan', '/shared/' + id],
    [null, '/link/' + link],
    ['jules', '/list/as/link'],
    ['jules', '/list/as/m-fan'],
  ]) {
    const seen = await ok(who, 'GET', path),
      text = JSON.stringify(seen),
      shown = new Set(seen.dreams.map(d => d.id));
    assert.ok(shown.size && shown.size < mine.length, path);
    for (const [d, photos] of all) for (const p of photos) assert.equal(text.includes(p), shown.has(d), `${path}: ${p}`);
  }
});

test('removing one moves its dreams first: those to sort and in the bin too', async () => {
  const secret = (await list('jules')).categories.find(c => c.name === 'Nom à taire'),
    at = `/categories/${secret.id}/remove`,
    all = () => rows("SELECT id, title, audience, inbox, deleted FROM dreams WHERE owner='acc-jules' ORDER BY id"),
    before = all();
  assert.equal(secret.count, 3);
  await no(409, 'category.notEmpty', 'jules', 'POST', at, {});
  await no(404, 'category.notFound', 'jules', 'POST', at, { to: 'nope' });
  await no(400, 'dream.bad', 'jules', 'POST', at, { to: secret.id });
  assert.equal((await list('jules')).categories.find(c => c.id === secret.id).count, 3, 'a refusal changes nothing');
  await ok('jules', 'POST', at, { to: boat });
  const l = await list('jules');
  assert.equal(find(l, secret.id), undefined);
  assert.equal(find(l, boat).count, 4);
  await ok('jules', 'POST', `/categories/${boat}/remove`, { to: 'legacy' });
  assert.deepEqual(all(), before, 'not one dream less, nor changed otherwise');
  assert.equal(rows("SELECT COUNT(*) n FROM dreams WHERE owner='acc-jules' AND category='legacy' AND custom IS NULL")[0].n, 4);
  const bin = (await ok('jules', 'GET', '/bin'))[0];
  assert.equal((await ok('jules', 'POST', `/dreams/${bin.id}/restore`, {})).category, 'legacy');
  for (const id of ['travel', 'joy']) await no(404, 'category.notFound', 'jules', 'POST', `/categories/${id}/remove`, { to: 'dare' });
});

test("a page from before sends the app's category with the rest: the dream stays in mine", async () => {
  const c = (await make('noe', 'Voile', 'fjord')).id,
    p = '/dreams/' + (await plant('noe', 'Trouvé', c, { inbox: true })).id;
  assert.equal((await ok('noe', 'PUT', p, { inbox: false, category: 'travel' })).custom.id, c);
  assert.equal((await ok('noe', 'PUT', p, { category: 'travel', custom: null })).custom, null, "today's page says it means it");
  await ok('noe', 'PUT', p, { category: c });
  assert.equal((await ok('noe', 'PUT', p, { category: 'food' })).category, 'food', 'another one is a choice');
  await ok('noe', 'DELETE', p);
  await ok('noe', 'POST', `/categories/${c}/remove`, {});
});

test('a dream put in a category as another device removes it: both, or a refusal, never lost on the way', async () => {
  for (let i = 0; i < 25; i++) {
    const [a, b] = [(await make('noe', 'A', 'fjord')).id, (await make('noe', 'B', 'tent')).id];
    const [held, free] = [await plant('noe', 'Dedans', a), await plant('noe', 'Dehors', 'joy')];
    const r = await Promise.all([
      api('noe', 'POST', `/categories/${a}/remove`, { to: b }),
      api('noe', 'POST', `/categories/${b}/remove`, { to: 'legacy' }),
      api('noe', 'PUT', '/dreams/' + free.id, { title: 'Changé', category: b }),
      api('noe', 'POST', '/dreams', { title: 'Neuf', category: b, since: UNKNOWN }),
    ]);
    const at = Object.fromEntries(
      rows("SELECT id, title, category, custom FROM dreams WHERE owner='acc-noe' AND deleted IS NULL").map(d => [d.id, d]),
    );
    const left = new Set(rows("SELECT id FROM dream_categories WHERE owner='acc-noe'").map(c => c.id));
    for (const d of Object.values(at)) assert.ok(!d.custom || left.has(d.custom), 'no dream in one that is gone');
    if (r[0].status === 200 && r[1].status === 200) assert.equal(at[held.id].category, 'legacy');
    if (r[2].status !== 200)
      assert.deepEqual([at[free.id].title, at[free.id].category], ['Dehors', 'joy'], 'refused, nothing of it is written');
    for (const id of Object.keys(at)) await ok('noe', 'DELETE', '/dreams/' + id);
    for (const id of left) await ok('noe', 'POST', `/categories/${id}/remove`, { to: 'joy' });
  }
});

test('one that is gone all the same leaves its dreams in sight', async () => {
  const c = (await make('noe', 'Éphémère', 'balloon')).id,
    d = await plant('noe', 'Voler', c, { audience: 'list' });
  rows(`DELETE FROM dream_categories WHERE id='${c}'`);
  const l = await list('noe');
  assert.deepEqual(
    l.dreams.map(x => [x.id, x.category, x.custom]),
    [[d.id, 'adventure', null]],
  );
  const { link } = await ok('noe', 'PUT', '/list/link', { on: true });
  assert.deepEqual(
    (await ok(null, 'GET', '/link/' + link)).categories.map(x => x.id),
    ['adventure'],
  );
  await ok('noe', 'DELETE', '/dreams/' + d.id);
});

test('twenty at most, even asked for at once', async () => {
  const made = await Promise.all(
    Array.from({ length: 24 }, (_, i) => api('noe', 'POST', '/categories', { name: 'C' + i, drawing: 'tree' })),
  );
  assert.equal(made.filter(r => r.status === 200).length, 20);
  for (const r of made.filter(r => r.status !== 200)) assert.equal(r.body.code, 'category.tooMany');
});

test('a list that changes hands keeps its categories, and those of whoever receives it', async () => {
  // Noé has twenty, an order and a name of his; Jules gives him his list: the owner changes, on both tables.
  const kept = (await make('jules', 'Voile', 'fjord')).id;
  await plant('jules', 'Le cap Horn', kept);
  await ok('noe', 'PUT', '/list', { order: ['legacy', 'joy'] });
  await ok('noe', 'PUT', '/categories/food', { name: 'Table de Noé' });
  const [from, to] = [await list('jules'), await list('noe')];
  for (const t of ['dreams', 'dream_shares', 'dream_categories']) rows(`UPDATE ${t} SET owner='acc-noe' WHERE owner='acc-jules'`);
  const l = await list('noe');
  assert.deepEqual(l.dreams.map(d => d.id).sort(), [...from.dreams, ...to.dreams].map(d => d.id).sort());
  assert.deepEqual(inIt(l, kept), ['Le cap Horn']);
  assert.equal(l.categories.length, APP + 21, 'more than twenty: none is lost');
  assert.deepEqual(
    l.categories.slice(0, 2).map(c => c.id),
    ['legacy', 'joy'],
  );
  assert.equal(find(l, 'food').name, 'Table de Noé');
  await no(400, 'category.tooMany', 'noe', 'POST', '/categories', { name: 'X', drawing: 'tree' });
  await ok('noe', 'PUT', '/categories/' + kept, { name: 'Voile encore', drawing: 'fjord' });
  // To someone without a list yet, its row goes too: the names and the order with it.
  for (const t of ['dreams', 'dream_shares', 'dream_categories', 'dream_lists'])
    rows(`UPDATE ${t} SET owner='acc-new' WHERE owner='acc-noe'`);
  assert.deepEqual(rows("SELECT names, json_extract(category_order,'$[0]') first FROM dream_lists WHERE owner='acc-new'"), [
    { names: '{"food":"Table de Noé"}', first: 'legacy' },
  ]);
});
