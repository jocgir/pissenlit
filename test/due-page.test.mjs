// « For when? »: the server, a page from before, and the form and the lists in a Chrome without a window.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { aboutDue, seasonDue } from '../shared/dream.ts';

let app;
async function ask(method, path, body, who = 'jules') {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { 'content-type': 'application/json', ...(who ? { cookie: `pl_session=t-${who}` } : {}) },
    body: body && JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
}
const api = async (...x) => (await ask(...x)).body;
const UNKNOWN = { kind: 'unknown', at: null };
const make = (title, more) => api('POST', '/dreams', { title, category: 'joy', since: UNKNOWN, ...more });
const find = async id => (await api('GET', '/list')).dreams.find(d => d.id === id);
before(async () => {
  if (!skip) await buildUi();
  app = await startApp(['jules'], '');
  await api('GET', '/list');
  if (skip) return;
  await startChrome(app.base, 't-jules');
  await cdp('Emulation.setTimezoneOverride', { timezoneId: 'America/Toronto' });
});
after(async () => {
  if (!skip) await stopChrome();
  app?.stop();
});

test('kept beside the words, which stay as they were typed; refused when it makes no sense', async () => {
  const d = await make('Voir la mer', { due: 'avant 50 ans, un été', dueOn: { kind: 'year', at: '2031' } });
  assert.deepEqual([d.due, d.dueOn], ['avant 50 ans, un été', { kind: 'year', at: '2031' }]);
  for (const dueOn of [{ kind: 'year', at: 'soon' }, { kind: 'age', at: '2031' }, 'demain'])
    assert.equal((await ask('PUT', '/dreams/' + d.id, { dueOn })).status, 400);
  assert.deepEqual((await find(d.id)).dueOn, { kind: 'year', at: '2031' });
  // From before: words alone, and nothing guessed from them.
  app.sql('DB', `UPDATE dreams SET due='été 2030', due_kind=NULL, due_at=NULL WHERE id='${d.id}'`);
  const old = await find(d.id);
  assert.deepEqual([old.due, old.dueOn], ['été 2030', null]);
  assert.equal((await api('PUT', '/dreams/' + d.id, { dueOn: null, due: null })).due, null);
});

test('a page from before, which knows the words only, erases nothing', async () => {
  const dueOn = { kind: 'summer', at: '2028-06' },
    d = await make('Traverser le lac', { due: 'à la nage', dueOn });
  // All that such a page may send of a dream.
  const after = await api('PUT', '/dreams/' + d.id, {
    title: 'Traverser le grand lac',
    category: 'joy',
    since: UNKNOWN,
    why: null,
    url: null,
    status: 'planned',
    due: null,
    audience: 'list',
    shares: [],
  });
  assert.deepEqual([after.title, after.due, after.dueOn], ['Traverser le grand lac', null, dueOn]);
  // Whoever has the secret link reads it too.
  const { link } = await api('PUT', '/list/link', { on: true }),
    seen = (await api('GET', '/link/' + link, undefined, null)).dreams.find(x => x.id === d.id);
  assert.deepEqual(seen.dueOn, dueOn);
});

const save = () => page("q('#dreamForm .btn:not([type=button])').click(); await until(() => location.hash.startsWith('#d='))");
const today = () => page("return new Date().toLocaleDateString('sv')");
const say = () => page("return q('#wSay').textContent");
const choose = k => page(`q('#w-${k}').click()`);

test('chosen as « since when » is, saved, and read again', { skip }, async () => {
  const { id } = await make('Planter un verger', { due: 'quand on aura un terrain' }),
    edit = () => visit(app.base + '/#edit=' + id, '#wAgo'),
    is = async () => (await find(id)).dueOn;
  await edit();
  assert.equal(await page("return q('[name=when]:checked').id"), 'w-unknown');
  // Nothing typed: it says so, and does not go.
  await choose('about');
  assert.equal(await page("return q('#wAgo').value"), '');
  await page("q('#dreamForm .btn:not([type=button])').click(); await wait(400)");
  assert.equal(await page('return location.hash'), '#edit=' + id);
  await page("type('#wAgo', '1,5')");
  assert.match(await say(), /un an et demi|a year and a half/);
  await save();
  const kept = aboutDue(18, await today());
  assert.deepEqual(await is(), kept);
  assert.match(await page('return q("main").textContent'), /(un an et demi|a year and a half) · quand on aura un terrain/);
  // Something else changed: it stays as it was said that day.
  await edit();
  await page("type('#why', 'Des pommes')");
  await save();
  assert.deepEqual(await is(), kept);
  await edit();
  await choose('part');
  await page("q('#wPart').value = 'winter'; type('#wPartYear', '2030')");
  assert.match(await say(), /2030.*2031/);
  await save();
  assert.deepEqual(await is(), seasonDue('winter', '2030', false));
  await edit();
  await page("q('#wPart').value = '10'; type('#wPartYear', '2030')");
  await save();
  assert.deepEqual(await is(), { kind: 'month', at: '2030-10' });
  await edit();
  await choose('year');
  await page("q('#dreamForm .btn:not([type=button])').click(); await wait(400)");
  assert.equal(await page('return location.hash'), '#edit=' + id, 'a year is asked for');
  await page("type('#wYear', '2032')");
  await save();
  assert.deepEqual(await is(), { kind: 'year', at: '2032' });
  await edit();
  await choose('day');
  await page("type('#wDay', '2032-05-04')");
  await save();
  assert.deepEqual(await is(), { kind: 'day', at: '2032-05-04' });
  await edit();
  await choose('unknown');
  await save();
  const d = await find(id);
  assert.deepEqual([d.dueOn, d.due], [null, 'quand on aura un terrain']);
});

test('gone by: shown as it was, saved again as it is', { skip }, async () => {
  for (const dueOn of [
    { kind: 'year', at: '2020' },
    { kind: 'day', at: '2021-03-04' },
    { kind: 'summer', at: '2019-06' },
    { kind: 'about', at: '2020-05' },
  ]) {
    const { id } = await make('Passé', { dueOn });
    await visit(app.base + '/#edit=' + id, '#wAgo');
    await page("type('#why', 'Toujours')");
    await save();
    const d = await find(id);
    assert.deepEqual([d.why, d.dueOn], ['Toujours', dueOn]);
    assert.ok(!/retard|late|overdue/i.test(await page('return q("main").textContent')));
    await api('DELETE', '/dreams/' + id);
  }
});

test('a season chosen south of the equator, read on both sides', { skip }, async () => {
  const { id } = await make('Voir les pingouins', { dueOn: seasonDue('summer', '2029', true) });
  await visit(app.base + '/#d=' + id, 'h1');
  const north = await page('return q("main").textContent');
  assert.match(north, /2029–2030 \(.*2029.*2030\)/);
  await cdp('Emulation.setTimezoneOverride', { timezoneId: 'Australia/Sydney' });
  await visit(app.base + '/#d=' + id, 'h1');
  assert.doesNotMatch(await page('return q("main").textContent'), /2029–2030 \(/);
  await visit(app.base + '/#edit=' + id, '#wAgo');
  await page("type('#wPartYear', '2031')");
  await save();
  assert.deepEqual((await find(id)).dueOn, { kind: 'summer', at: '2031-12' });
  await cdp('Emulation.setTimezoneOverride', { timezoneId: 'America/Toronto' });
});

test('the lists, by the soonest deadline or from the oldest dream', { skip }, async () => {
  for (const [title, year, dueOn] of [
    ['Tri A', '2001', { kind: 'year', at: '2040' }],
    ['Tri B', '2002', null],
    ['Tri C', '2003', { kind: 'year', at: '2033' }],
  ])
    await api('POST', '/dreams', { title, category: 'food', since: { kind: 'year', at: year }, dueOn });
  const titles = "[...document.querySelectorAll('.list b')].map(b => b.textContent)";
  await visit(app.base + '/#c=food', '[data-order]');
  const r = await page(`const a = ${titles}; q('[data-order]').click(); const b = ${titles}, small = q('.list small').textContent;
    await go('', '#q'); type('#q', 'tri'); await until(() => ${titles}.length === 3); const c = ${titles};
    q('[data-order]').click(); return [a, b, c, ${titles}, small]`);
  assert.deepEqual(r.slice(0, 4), [
    ['Tri A', 'Tri B', 'Tri C'],
    ['Tri C', 'Tri A', 'Tri B'],
    ['Tri C', 'Tri A', 'Tri B'],
    ['Tri A', 'Tri B', 'Tri C'],
  ]);
  assert.match(r[4], /2033/);
});
