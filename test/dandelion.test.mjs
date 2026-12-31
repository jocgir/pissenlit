// The dandelion, in a Chrome without a window: a dream come true and to do again has two seeds, one flown and one grown back, on a
// computer, in the small flower of a phone and the large one it opens, in a list shared with someone, and with the garden open, then closed.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import './keys.mjs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { nothingOf } from './nothing.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';
const year = y => ({ kind: 'year', at: String(y), about: null });
let app, site;
async function send(method, path, body, token) {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { cookie: 'pl_session=t-jules', ...(token ? { [TOKEN_HEADER]: token } : {}) },
    body,
  });
  assert.ok(r.ok, `${method} ${path}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
const wire = {
    call: async (m, p, b, t) => JSON.parse(Buffer.from(await send(m, p, b === undefined ? undefined : JSON.stringify(b), t)).toString()),
    bytes: (p, b, t) => send(b ? 'PUT' : 'GET', p, b, t),
  },
  { call } = wire;
const size = (width, height) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: width < 700 });
const shot = async name => {
  if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
};
const dream = async (title, at, more = {}, again = false) => {
  const d = await call('POST', '/dreams', { title, category: 'joy', since: year(at), audience: 'list', ...more });
  if (again) await call('PUT', '/dreams/' + d.id, { again: true });
  return d.id;
};
const done = on => ({ status: 'done', doneOn: on });
/** What the flower `at` has: [the names of those that wait, of those flown, of those grown back]. */
const seeds = at =>
  page(
    `const l = c => [...document.querySelectorAll('${at} a.seed' + c)].map(a => a.getAttribute('aria-label')); return [l(':not(.gone, .back)'), l('.gone'), l('.back')]`,
  );
const said = () => page("return q('.hero h1 + p').textContent.trim()");
let kayak;

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(['jules'], '');
  site = app.base.replace('127.0.0.1', 'localhost');
  await call('GET', '/list');
  for (let i = 0; i < 9; i++) await dream(`Rêve ${i + 1}`, 2001 + i);
  await dream('Voir la mer', 2010, done('2024-07-01'));
  await dream('Dormir dehors', 2011, done('~2021'));
  kayak = await dream('Descendre une rivière en kayak', 2012, done('2023-06'), true);
  await startChrome(site, 't-jules');
  await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
});
after(async () => {
  await stopChrome();
  app?.stop();
});

test('on a computer: one seed flown and one grown back, each with its name, and the line says it', { skip }, async () => {
  await size(1100, 800);
  await visit(site + '/', '.tile');
  const [waiting, gone, back] = await seeds('.hero > svg');
  assert.equal(waiting.length, 9);
  assert.deepEqual(gone, ['Voir la mer', 'Descendre une rivière en kayak, réalisé', 'Dormir dehors'], 'the latest first');
  assert.deepEqual(back, ['Descendre une rivière en kayak, à refaire']);
  assert.equal(await said(), '10 graines attendent le vent. 3 se sont envolées, dont 1 a repoussé.');
  const r =
    await page(`const of = c => q('.hero > svg a.seed' + c), wide = c => of(c).querySelector('path').getBBox && of(c).querySelector('g').getScreenCTM().a ** 2 + of(c).querySelector('g').getScreenCTM().b ** 2;
    of('.back').dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    return { tip: q('#tip').textContent, same: of('.back').getAttribute('href') === of('.gone[aria-label*=kayak]').getAttribute('href'), gold: getComputedStyle(of('.back')).color === getComputedStyle(of('.gone')).color, white: getComputedStyle(of(':not(.gone, .back)')).color, smaller: Math.sqrt(wide('.back') / wide(':not(.gone, .back)')) }`);
  assert.equal(r.tip, 'Descendre une rivière en kayak, à refaire');
  assert.ok(r.same && r.gold);
  assert.equal(r.white, 'rgb(255, 255, 255)');
  assert.ok(r.smaller < 0.8, `smaller: ${r.smaller}`);
  await shot('seed-computer');
});

test('on a phone: in the small flower, and in the large one, where each is large enough for a finger', { skip }, async () => {
  await size(375, 667);
  await visit(site + '/?phone', '.small-flower');
  assert.deepEqual(
    await page("return ['', '.gone', '.back'].map(c => document.querySelectorAll('.small-flower .seed' + c).length)"),
    [13, 3, 1],
  );
  assert.equal(await page('return document.documentElement.scrollWidth'), 375);
  await shot('seed-phone');
  await page("q('.small-flower').click(); await until(() => q('.flower[open] a.seed'))");
  assert.deepEqual((await seeds('.flower'))[2], ['Descendre une rivière en kayak, à refaire']);
  const sizes = await page(
    "return [...document.querySelectorAll('.flower a.seed circle:first-child')].map(c => Math.round(c.getBoundingClientRect().width))",
  );
  assert.ok(Math.min(...sizes) >= 44, `large enough for a finger: ${Math.min(...sizes)}`);
  await shot('seed-phone-large');
  await page(
    "q('.flower a.back').dispatchEvent(new MouseEvent('click', { bubbles: true })); await until(() => location.hash.startsWith('#d='))",
  );
  assert.equal(await page('return location.hash'), '#d=' + kayak);
});

test('in a shared list, the same; no longer wished for, only the flown one stays', { skip }, async () => {
  await size(1100, 800);
  const { link } = await call('PUT', '/list/link', { on: true });
  await visit(`${site}/?link#s=${link}`, '.tile');
  assert.deepEqual((await seeds('.hero > svg'))[2], ['Descendre une rivière en kayak, à refaire']);
  assert.match(await said(), /3 se sont envolées, dont 1 a repoussé\.$/);
  await call('PUT', '/dreams/' + kayak, { again: false });
  await visit(`${site}/?after#s=${link}`, '.tile');
  assert.deepEqual(await seeds('.hero > svg').then(([w, g, b]) => [w.length, g[1], b]), [9, 'Descendre une rivière en kayak', []]);
  assert.equal(await said(), '9 graines attendent le vent. 3 se sont envolées.');
  await call('PUT', '/dreams/' + kayak, { again: true });
});

test('a locked category: its two seeds while it is open, and nothing of them once it closes', { skip }, async () => {
  const g = await createGarden(wire, { get: () => 0, set: () => {} }, PASS, newCode());
  await g.save(
    null,
    0,
    {
      title: 'Secret',
      text: '',
      since: year(2003),
      status: 'done',
      doneOn: '2025-01-02',
      again: true,
      created: '2026-01-02T03:04:05.000Z',
    },
    [],
  );
  await visit(site + '/?garden#c=garden', '#gPass');
  await page(
    `q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('[data-shut]')); await go('', '.tiles')`,
  );
  const [, gone, back] = await seeds('.hero > svg');
  assert.equal(gone[0], 'Secret, réalisé', 'the latest');
  assert.deepEqual(back, ['Secret, à refaire', 'Descendre une rivière en kayak, à refaire']);
  assert.match(await said(), /^11 graines .* 4 se sont envolées, dont 2 ont repoussé\.$/);
  await page("q('[data-shut]').click(); await until(() => !q('[data-shut]') && q('.tiles'))");
  nothingOf('Secret', await page('return document.body.innerHTML'));
  assert.equal(await said(), '10 graines attendent le vent. 3 se sont envolées, dont 1 a repoussé.');
});

test('of many come true, the nine latest have flown on the drawing: one to do again by its last time', { skip }, async () => {
  for (let i = 0; i < 9; i++) await dream(`Ancien ${i}`, 1980 + i, done(`${1990 + i}-05-04`));
  await visit(site + '/?many', '.tile');
  assert.ok((await seeds('.hero > svg'))[1].every(n => !/Ancien [012]/.test(n)));
  const old = (await call('GET', '/list')).dreams.find(d => d.title === 'Ancien 0').id;
  await call('POST', `/dreams/${old}/times`, { on: '2026-02-03' });
  await call('PUT', '/dreams/' + old, { again: true });
  await visit(site + '/?latest', '.tile');
  const [, gone] = await seeds('.hero > svg');
  assert.deepEqual([gone.length, gone[0]], [9, 'Ancien 0, réalisé']);
  assert.match(await said(), /12 se sont envolées, dont 2 ont repoussé\.$/);
});

test('of many that wait, the oldest are drawn, and every one grown back', { skip }, async () => {
  for (let i = 0; i < 60; i++) await dream(`Vieux ${i}`, 1950 + (i % 20));
  await visit(site + '/?full', '.tile');
  const [waiting, , back] = await seeds('.hero > svg');
  assert.equal(waiting.length + back.length, 60);
  assert.deepEqual(back, ['Ancien 0, à refaire', 'Descendre une rivière en kayak, à refaire']);
});
