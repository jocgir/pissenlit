// A dream that came true more than once, on the server: what was there becomes the first time, a page from before never touches
// the others, whoever sees the dream sees each of them, and nothing is left of one that is removed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from './chrome.mjs';
import { startApp } from './server.mjs';
import { LIMITS, UNKNOWN } from '../shared/dream.ts';
import { clean } from '../src/ui/garden/content.ts';

let app;
async function call(method, path, body, who = 'jules') {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { ...(who ? { cookie: 'pl_session=t-' + who } : {}), 'content-type': 'application/json' },
    body: body instanceof Uint8Array ? body : body && JSON.stringify(body),
  });
  return {
    status: r.status,
    body: r.headers.get('content-type')?.includes('json') ? await r.json() : new Uint8Array(await r.arrayBuffer()),
  };
}
const ok = async (...x) => {
  const r = await call(...x);
  assert.equal(r.status, 200, JSON.stringify([x.slice(0, 2), r.body]));
  return r.body;
};
const no = async (status, code, ...x) => {
  const r = await call(...x);
  assert.deepEqual([r.status, r.body.code], [status, code], x.slice(0, 2).join(' '));
};
const count = (table, id) => app.sql('DB', `SELECT COUNT(*) n FROM ${table} WHERE dream_id='${id}'`)[0].n;
const said = d => d.times.map(t => [t.on, t.memory, t.photos.length]);
const plant = (title, more = {}) =>
  ok('POST', '/dreams', {
    title,
    category: 'joy',
    since: { kind: 'year', at: '2010' },
    status: 'done',
    doneOn: '2020-05-04',
    memory: 'un',
    ...more,
  });
const photo = (id, time, who) => ['PUT', `/dreams/${id}/photo/memory${time ? '?time=' + time : ''}`, new Uint8Array(PNG), who];

before(async () => {
  app = await startApp(
    ['jules', 'fanny', 'sam'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW);`,
  );
  await ok('GET', '/list');
});
after(() => app?.stop());

test('what came true before is its first time, as it was; others come beside it, the latest first', async () => {
  const { id } = await plant('Voir la mer', { thanks: 'Noa' });
  await ok(...photo(id));
  let d = (await ok('GET', '/list')).dreams.find(x => x.id === id);
  assert.deepEqual([d.first, d.times.length, d.times[0].thanks, said(d)], ['first', 1, 'Noa', [['2020-05-04', 'un', 1]]]);
  d = await ok('POST', `/dreams/${id}/times`, { on: '2024-08', memory: 'deux' });
  d = await ok('POST', `/dreams/${id}/times`, { on: '~2015', memory: 'avant', thanks: '' });
  assert.deepEqual(said(d), [
    ['2024-08', 'deux', 0],
    ['2020-05-04', 'un', 1],
    ['~2015', 'avant', 0],
  ]);
  // What a page from before reads: the first time, nothing else.
  assert.deepEqual([d.doneOn, d.memory, d.memoryPhotos.length], ['2020-05-04', 'un', 1]);
  const [two, , past] = d.times;
  d = await ok(...photo(id, two.id));
  assert.deepEqual(
    said(d).map(x => x[2]),
    [1, 1, 0],
  );
  d = await ok('PUT', `/dreams/${id}/times/${two.id}`, { on: '2024-08-17' });
  assert.deepEqual(said(d)[0], ['2024-08-17', 'deux', 1]);
  d = await ok('PUT', `/dreams/${id}/times/first`, { on: '2020-05' });
  assert.deepEqual([said(d)[1], d.doneOn], [['2020-05', 'un', 1], '2020-05-01'], 'a page from before only knows days');
  d = await ok('DELETE', `/dreams/${id}/times/${two.id}`);
  assert.deepEqual([said(d).map(x => x[1]), count('dream_images', id)], [['un', 'avant'], 1]);
  await no(409, 'dream.changed', 'PUT', `/dreams/${id}/times/${two.id}`, { memory: 'trop tard' });
  await no(409, 'dream.changed', 'DELETE', `/dreams/${id}/times/${two.id}`);
  await no(409, 'dream.changed', ...photo(id, two.id));
  assert.equal(count('dream_images', id), 1, 'no photo without its time');
  assert.ok(past.id);
});

test('a page from before changes the first time only; once another took its place, it is refused', async () => {
  const { id } = await plant('Dormir dehors');
  await ok(...photo(id));
  let d = await ok('POST', `/dreams/${id}/times`, { on: '2022', memory: 'deux' });
  const two = d.times[0].id;
  await ok(...photo(id, two));
  await ok(...photo(id, two));
  d = await ok('PUT', '/dreams/' + id, { memory: 'un, corrigé', doneOn: '2020-05-05' });
  assert.deepEqual(said(d), [
    ['2022', 'deux', 2],
    ['2020-05-05', 'un, corrigé', 1],
  ]);
  // « Not yet » would take all of them back, and it knows one.
  await no(409, 'dream.changed', 'PUT', '/dreams/' + id, { status: 'ongoing', title: 'non' });
  assert.equal(app.sql('DB', `SELECT title FROM dreams WHERE id='${id}'`)[0].title, 'Dormir dehors');
  // It does not say what it leaves out: it erases nothing.
  const as = { updated: d.own.updated, notes: [], photos: d.times.flatMap(t => t.photos.map(p => p.id)) };
  await no(409, 'dream.changed', 'POST', `/dreams/${id}/erase`, as);
  await no(409, 'dream.changed', 'POST', `/dreams/${id}/erase`, { ...as, times: ['autre'] });

  d = await ok('DELETE', `/dreams/${id}/times/first`);
  assert.deepEqual([d.first, said(d), d.memory, d.memoryPhotos.length], [two, [['2022', 'deux', 2]], 'deux', 2]);
  assert.deepEqual([count('dream_times', id), count('dream_images', id)], [0, 2]);
  await no(400, 'dream.bad', 'DELETE', `/dreams/${id}/times/${two}`);
  await no(409, 'dream.changed', 'PUT', '/dreams/' + id, { memory: 'celui de la première' });
  await no(409, 'dream.changed', ...photo(id));
  await ok('PUT', '/dreams/' + id, { title: 'Dormir dehors, encore' });
  d = await ok('PUT', '/dreams/' + id, { memory: 'deux, corrigé', first: two });
  assert.deepEqual(said(d), [['2022', 'deux, corrigé', 2]]);
  await no(409, 'dream.changed', 'POST', `/dreams/${id}/erase`, { ...as, updated: d.own.updated, photos: [] });
  await ok('POST', `/dreams/${id}/erase`, { updated: d.own.updated, notes: [], photos: d.memoryPhotos.map(p => p.id), times: [] });
  assert.equal(count('dream_images', id), 0);
});

test('the first time is removed on one device while another saves it: nothing is written over the one in its place', async () => {
  for (let i = 0; i < 8; i++) {
    const { id } = await plant('En même temps'),
      two = (await ok('POST', `/dreams/${id}/times`, { on: '2022', memory: 'deux' })).times[0].id;
    const [, saved] = await Promise.all([
      call('DELETE', `/dreams/${id}/times/first`),
      call('PUT', '/dreams/' + id, { memory: 'un, corrigé', title: 'Corrigé' }),
    ]);
    assert.ok([200, 409].includes(saved.status));
    const d = (await ok('GET', '/list')).dreams.find(x => x.id === id);
    assert.deepEqual([d.first, said(d)], [two, [['2022', 'deux', 0]]]);
    assert.equal(d.title, saved.status === 200 ? 'Corrigé' : 'En même temps', 'all of it, or nothing');
  }
});

test('asked twice with the same id, as after a lost answer: it is there once', async () => {
  const { id } = await plant('Deux fois'),
    other = await plant('Un autre'),
    t = { id: 'abcdefghijklmnop', on: '2022', memory: 'deux' };
  await ok('POST', `/dreams/${id}/times`, t);
  let d = await ok('POST', `/dreams/${id}/times`, { ...t, memory: 'deux, corrigé' });
  assert.deepEqual(said(d), [
    ['2022', 'deux, corrigé', 0],
    ['2020-05-04', 'un', 0],
  ]);
  await no(409, 'dream.changed', 'POST', `/dreams/${other.id}/times`, { ...t, memory: 'volé' });
  await ok('DELETE', `/dreams/${id}/times/first`);
  d = await ok('POST', `/dreams/${id}/times`, t);
  assert.deepEqual(said(d), [['2022', 'deux', 0]]);
  for (const bad of ['first', '', 'a b c d e f g h', 12]) await no(400, 'dream.bad', 'POST', `/dreams/${id}/times`, { ...t, id: bad });
  const { id: soon } = await ok('POST', '/dreams', { title: 'Bientôt', category: 'joy', since: { kind: 'unknown' } });
  await no(409, 'dream.changed', 'POST', `/dreams/${soon}/times`, { on: '2023' });
});

test('a photo from before there could be several goes with its time, and does not come back', async () => {
  const { id } = await plant('Un vieux souvenir');
  app.sql('DB', `INSERT INTO dream_photos (dream_id, kind, type, data) VALUES ('${id}','memory','image/png',x'${PNG.toString('hex')}')`);
  let d = await ok('POST', `/dreams/${id}/times`, { on: '2023' });
  const two = d.times[0].id;
  await ok(...photo(id, two));
  assert.deepEqual(
    said(d).map(x => x[2]),
    [0, 1],
  );
  d = await ok('DELETE', `/dreams/${id}/times/first`);
  assert.deepEqual([d.times.length, d.times[0].photos.length], [1, 1]);
  assert.deepEqual([count('dream_photos', id), count('dream_images', id)], [0, 1]);
});

test('whoever sees the dream sees each time and its photos; nobody else does, and only its owner changes them', async () => {
  const { id } = await plant('Partagé', { audience: 'list' }),
    apart = await plant('Gardé pour moi');
  let d = await ok('POST', `/dreams/${id}/times`, { on: '2024', memory: 'deux' });
  const two = d.times[0].id;
  await ok(...photo(id, two));
  await ok('POST', `/dreams/${apart.id}/times`, { on: '2024', memory: 'secret' });
  d = await ok(...photo(apart.id));
  const hidden = d.times.at(-1).photos[0].url;
  await ok('PUT', '/list', { shares: [{ kind: 'member', id: 'm-fanny' }] });
  const { link } = await ok('PUT', '/list/link', { on: true }),
    [{ id: at }] = await ok('GET', '/shared', null, 'fanny');
  for (const [path, who] of [
    ['/shared/' + at, 'fanny'],
    ['/link/' + link, null],
    ['/list/as/m-fanny', 'jules'],
    ['/list/as/link', 'jules'],
  ]) {
    const l = await ok('GET', path, null, who);
    assert.deepEqual(
      l.dreams.filter(x => x.title === 'Partagé').map(said),
      [
        [
          ['2024', 'deux', 1],
          ['2020-05-04', 'un', 0],
        ],
      ],
      path,
    );
    assert.ok(!JSON.stringify(l).includes('secret'), path);
    const { url } = l.dreams.find(x => x.id === id).times[0].photos[0];
    assert.equal((await fetch(app.base + url, { headers: who ? { cookie: 'pl_session=t-' + who } : {} })).status, 200, path);
  }
  assert.equal((await fetch(app.base + hidden, { headers: { cookie: 'pl_session=t-fanny' } })).status, 404);
  for (const who of ['fanny', 'sam']) {
    await no(404, 'dream.notFound', 'POST', `/dreams/${id}/times`, { on: '2025' }, who);
    await no(404, 'dream.notFound', 'PUT', `/dreams/${id}/times/${two}`, { memory: 'non' }, who);
    await no(404, 'dream.notFound', 'DELETE', `/dreams/${id}/times/${two}`, null, who);
    await no(404, 'dream.notFound', ...photo(id, two, who));
  }
  await no(401, 'account.loginRequired', 'POST', `/dreams/${id}/times`, { on: '2025' }, null);
  // The time of one dream is not reached through another.
  await no(409, 'dream.changed', 'PUT', `/dreams/${apart.id}/times/${two}`, { memory: 'non' });
  await no(409, 'dream.changed', ...photo(apart.id, two));
  await ok('PUT', '/dreams/' + id, { audience: 'private' });
  assert.ok(!JSON.stringify(await ok('GET', '/link/' + link, null, null)).includes('deux'));
});

test('as many photos for each time, and so many times; what makes no sense is refused', async () => {
  const { id } = await plant('Souvent');
  let d = await ok('POST', `/dreams/${id}/times`, { on: '2024' });
  const two = d.times[0].id;
  for (let i = 0; i < LIMITS.photos; i++) d = await ok(...photo(id, two));
  await no(400, 'photo.tooMany', ...photo(id, two));
  d = await ok(...photo(id));
  assert.deepEqual(
    said(d).map(x => x[2]),
    [LIMITS.photos, 1],
  );
  const order = d.times[0].photos.map(p => p.id).reverse(),
    first = d.times[1].photos;
  d = await ok('PUT', `/dreams/${id}/photos`, { order });
  assert.deepEqual([d.times[0].photos.map(p => p.id), d.times[1].photos], [order, first]);
  for (const on of [undefined, null, '', '2024-13', '~2024-08-17', '1850', '2024-02-30', 2024])
    await no(400, 'dream.bad', 'POST', `/dreams/${id}/times`, { on });
  await no(400, 'dream.bad', 'PUT', `/dreams/${id}/times/${two}`, { on: null });
  for (let i = 2; i < LIMITS.times; i++) await ok('POST', `/dreams/${id}/times`, { on: '2019' });
  await no(400, 'dream.tooManyTimes', 'POST', `/dreams/${id}/times`, { on: '2019' });
  await ok('DELETE', '/dreams/' + id);
  assert.equal((await ok('POST', `/dreams/${id}/restore`)).times.length, LIMITS.times, 'back from the bin, whole');
  await ok('DELETE', '/dreams/' + id);
  app.sql('DB', `UPDATE dreams SET deleted='2020-01-01T00:00:00.000Z' WHERE id='${id}'`);
  await ok('GET', '/list');
  assert.deepEqual([count('dream_times', id), count('dream_images', id)], [0, 0]);
});

test('a new dream may come with all its times, as one out of a locked category does', async () => {
  const times = [
    { on: '~2021-03', thanks: 'Max', memory: 'deux' },
    { on: '2022', memory: null },
  ];
  const d = await plant('Sorti', { times });
  assert.deepEqual(said(d), [
    ['2022', null, 0],
    ['~2021-03', 'deux', 0],
    ['2020-05-04', 'un', 0],
  ]);
  // Not done, as one taken back could be: it may still change, and be done again.
  const { id } = await plant('Repris', { times, status: 'ongoing' });
  assert.equal((await ok('PUT', '/dreams/' + id, { status: 'planned' })).status, 'planned');
  assert.equal((await ok('PUT', '/dreams/' + id, { status: 'done', doneOn: '2020' })).times.length, 3);
  await no(400, 'dream.bad', 'POST', '/dreams', { title: 'x', category: 'joy', since: { kind: 'unknown' }, times });
  await no(400, 'dream.bad', 'POST', '/dreams', {
    title: 'x',
    category: 'joy',
    since: { kind: 'unknown' },
    status: 'done',
    doneOn: '2020',
    times: [{}],
  });
});

test('a day with a mistyped year, from before the form refused it, is kept, in a locked category too', async () => {
  const { id } = await plant('Mal tapé');
  app.sql('DB', `UPDATE dreams SET done_on='0202-05-04' WHERE id='${id}'`);
  const d = await ok('POST', `/dreams/${id}/times`, { on: '2024' });
  assert.deepEqual(said(d)[1], ['0202-05-04', 'un', 0]);
  assert.equal(clean({ title: 'x', since: UNKNOWN, status: 'done', doneOn: '0202-05-04' }).doneOn, '0202-05-04');
});
