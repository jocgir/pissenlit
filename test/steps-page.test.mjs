// A dream's steps put in order by their handle, with a finger, and saved whatever another device did to them meanwhile; what the
// rest of a line still does; a refusal; the keyboard; a locked dream; and who else reads them.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import './keys.mjs';
import { cdp, page, skip, sleep, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { carry, center, middle, moved, touch } from './touch.mjs';
import { buildUi } from './ui.mjs';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { stepsInOrder } from '../shared/dream.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';
let app, site, id;
const ask = (method, path, body, token, who = 't-jules') =>
  fetch(app.base + '/api' + path, { method, headers: { cookie: `pl_session=${who}`, ...(token ? { [TOKEN_HEADER]: token } : {}) }, body });
async function send(...x) {
  const r = await ask(...x);
  assert.ok(r.ok, `${x[0]} ${x[1]}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
const wire = {
  call: async (m, p, b, t) => JSON.parse(Buffer.from(await send(m, p, b === undefined ? undefined : JSON.stringify(b), t)).toString()),
  bytes: (p, b, t) => send(b ? 'PUT' : 'GET', p, b, t),
};
const call = wire.call;
const step = (text, done = false) => ({ text, done });
const FOUR = [step('Choisir'), step('Appeler', true), step('Réserver'), step('Partir')];

before(async () => {
  await buildUi();
  app = await startApp(['jules', 'fanny'], '');
  site = app.base.replace('127.0.0.1', 'localhost');
  await call('GET', '/list');
  id = (await call('POST', '/dreams', { title: 'Un phare', category: 'travel', since: { kind: 'unknown' }, audience: 'list' })).id;
  await call('POST', '/dreams', { title: 'Une dune', category: 'travel', since: { kind: 'unknown' } });
  if (skip) return;
  const g = await createGarden(wire, { get: () => 0, set: () => {} }, PASS, newCode());
  await g.save(null, 0, { title: 'Secret', text: '', status: 'someday', steps: FOUR, created: '2026-01-02T03:04:05.000Z' }, []);
  await startChrome(site, 't-jules');
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
  await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
});
after(async () => {
  await stopChrome();
  app?.stop();
});
beforeEach(() => call('PUT', '/dreams/' + id, { steps: FOUR }));
const saved = async () => (await call('GET', '/list')).dreams.find(d => d.id === id).steps;
const shown = () =>
  page(
    "return [...document.querySelectorAll('.steps li')].map(l => ({ text: l.querySelector('.chk span').textContent, done: l.querySelector('input').checked }))",
  );
const line = i => `document.querySelectorAll('.steps li')[${i}]`;
const grip = i => `${line(i)}.querySelector('[data-grip]')`;
/** Above or below, in the column of the handles. */
async function carryTo(from, to) {
  const y = (await middle(line(to))).y;
  return carry(grip(from), a => ({ x: a.x, y }));
}
async function open() {
  await visit(`${site}/?${Math.random()}#d=${id}`, '.steps li');
  await center(line(1));
}

test('the steps there are now, in the order asked for: none comes back, none is lost, each keeps its tick', () => {
  const [a, b, c] = [step('a'), step('b', true), step('c')];
  assert.deepEqual(stepsInOrder([a, b, c], [c, a, b]), [c, a, b]);
  assert.deepEqual(stepsInOrder([a, c], [c, b, a]), [c, a], 'one removed elsewhere');
  assert.deepEqual(stepsInOrder([a, step('new'), b], [b, a]), [b, a, step('new')], 'one added elsewhere');
  assert.deepEqual(stepsInOrder([step('a', true), b], [b, a]), [b, step('a', true)], 'one ticked elsewhere');
  assert.deepEqual(
    stepsInOrder([step('x'), step('x', true)], [step('x', true), step('x')]),
    [step('x', true), step('x')],
    'the same words',
  );
});

test('the server puts in order what it has, for the owner only', async () => {
  const put = (order, who) => ask('PUT', `/dreams/${id}/steps`, JSON.stringify({ order }), undefined, who);
  await call('PUT', '/dreams/' + id, { steps: [FOUR[0], FOUR[2], step('Neuve', true)] });
  const r = await put([FOUR[2], FOUR[1], FOUR[0]]);
  assert.deepEqual((await r.json()).steps, [FOUR[2], FOUR[0], step('Neuve', true)]);
  assert.deepEqual(await saved(), [FOUR[2], FOUR[0], step('Neuve', true)]);
  assert.equal((await put([], 't-fanny')).status, 404);
  assert.equal((await put('x')).status, 400);
});

test('a finger takes a step by its handle; a tick keeps its step; ticking and removing go on', { skip }, async () => {
  await open();
  await carryTo(3, 0);
  await touch('touchEnd');
  const want = moved(FOUR, 3, 0);
  assert.deepEqual(await shown(), want, 'at once');
  await page('await settled()');
  assert.deepEqual(await saved(), want);
  await page(`${line(0)}.querySelector('input').click(); await settled()`);
  want[0] = step('Partir', true);
  assert.deepEqual([await shown(), await saved()], [want, want], 'the tick is on the step seen there');
  await page(
    `${line(1)}.querySelector('[data-unstep]').click(); await until(() => document.querySelectorAll('.steps li').length === 3); await settled()`,
  );
  assert.deepEqual(await saved(), [want[0], want[2], want[3]]);
});

test('ticked and moved at once on a slow connection: both are kept', { skip }, async () => {
  await open();
  await page(`hold('/dreams/'); ${line(0)}.querySelector('input').click(); await asked('/dreams/')`);
  await carryTo(0, 2);
  await touch('touchEnd');
  await page("free('/dreams/'); await settled()");
  const want = moved([step('Choisir', true), ...FOUR.slice(1)], 0, 2);
  assert.deepEqual([await shown(), await saved()], [want, want]);
});

test('from an older page: what another device removed stays away, what it added is there, what is typed stays', { skip }, async () => {
  await open();
  await page("type('#addStep input', 'en cours')");
  await call('PUT', '/dreams/' + id, { steps: [FOUR[0], FOUR[1], FOUR[3], step('Neuve')] });
  await center(line(1));
  await carryTo(3, 0);
  await touch('touchEnd');
  await page('await settled()');
  const want = [FOUR[3], FOUR[0], FOUR[1], step('Neuve')];
  assert.deepEqual([await saved(), await shown()], [want, want]);
  assert.equal(await page("return q('#addStep input').value"), 'en cours');
});

test('refused: the former order comes back, and it is said', { skip }, async () => {
  await open();
  await page(
    "const f = window.fetch; window.fetch = (u, o) => String(u).endsWith('/steps') ? wait(300).then(() => { throw new TypeError('x'); }) : f(u, o)",
  );
  await carryTo(0, 2);
  await touch('touchEnd');
  await page("await until(() => q('#toast').matches('.on.bad'))");
  assert.deepEqual([await shown(), await saved()], [FOUR, FOUR]);
  await page(`${line(1)}.querySelector('input').click(); await settled()`);
  assert.equal((await saved())[1].done, false, 'each line is still its own step');
});

test('the rest of a line: held, it is not picked up, and its text can be selected; the page scrolls; the handle does not lead to the next dream', {
  skip,
}, async () => {
  await open();
  assert.deepEqual(
    await page(`return [getComputedStyle(${line(0)}.querySelector('.chk span')).userSelect, getComputedStyle(${grip(0)}).userSelect]`),
    ['auto', 'none'],
  );
  await touch('touchStart', await middle(`${line(0)}.querySelector('.chk span')`));
  await sleep(400);
  assert.equal(await page("return document.querySelectorAll('[data-held]').length"), 0);
  await touch('touchEnd');
  await open();
  const y = await page('return scrollY');
  await carry(grip(2), a => ({ x: a.x, y: a.y - 150 }), false);
  await touch('touchEnd');
  await sleep(200);
  assert.ok((await page('return scrollY')) > y + 60, 'the page scrolled');
  await center(line(1));
  await carry(grip(1), a => ({ x: a.x + 160, y: a.y }), false);
  await touch('touchEnd');
  await sleep(300);
  assert.equal(await page("return q('h1').textContent"), 'Un phare');
  assert.deepEqual(
    (await saved()).map(s => s.text),
    FOUR.map(s => s.text),
  );
});

test('the keyboard: the focus follows the step', { skip }, async () => {
  await open();
  const r = await page(
    `const b = ${line(1)}.querySelector('[data-do=up]'); b.focus(); b.click(); await settled(); const f = document.activeElement; return [f.dataset.do, f.closest('li').querySelector('.chk span').textContent, f.getAttribute('aria-label')]`,
  );
  assert.deepEqual(r, ['down', 'Appeler', 'Descendre : Appeler']);
  assert.deepEqual(await saved(), moved(FOUR, 1, 0));
});

test('someone else reads them in that order, without a handle; nor is there one for a single step', { skip }, async () => {
  await call('PUT', `/dreams/${id}/steps`, { order: moved(FOUR, 3, 0) });
  const { link } = await call('PUT', '/list/link', { on: true });
  await visit(`${site}/?${Math.random()}#s=${link}&d=${id}`, '.steps li');
  assert.deepEqual([await shown(), await page("return document.querySelectorAll('[data-grip], .moves').length")], [moved(FOUR, 3, 0), 0]);
  await call('PUT', '/dreams/' + id, { steps: [FOUR[0]] });
  await visit(`${site}/?${Math.random()}#d=${id}`, '.steps li');
  assert.equal(await page("return document.querySelectorAll('.steps [data-grip], .steps .moves').length"), 0);
});

test('a locked dream too: encrypted, and read again in that order', { skip }, async () => {
  const enter = `q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); (await until(() => entry('Secret'))).click(); await until(() => q('.steps li'))`;
  await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
  await page(enter);
  await center(line(1));
  await carryTo(3, 0);
  await touch('touchEnd');
  await page('await settled()');
  assert.deepEqual(await shown(), moved(FOUR, 3, 0));
  await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
  await page(enter);
  assert.deepEqual(await shown(), moved(FOUR, 3, 0));
});
