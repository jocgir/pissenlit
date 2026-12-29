// Categories of one's own on the page, in a Chrome without a window: drafts, a slow connection, and refusals that are seen.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cdp, page, skip, sleep, startChrome, stopChrome } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from '../scripts/build-ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';

let app;
async function api(method, path, body) {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { 'content-type': 'application/json', cookie: 'pl_session=t-jules' },
    body: body && JSON.stringify(body),
  });
  return r.json();
}
before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(['jules'], '');
  await api('GET', '/list');
  await startChrome(app.base, 't-jules');
});
after(async () => {
  await stopChrome();
  app?.stop();
});
/** Opens a page, asked for again when the local server drops a request of it. */
async function open(hash, ready) {
  for (let tries = 3; tries; tries--) {
    await cdp('Page.navigate', { url: 'about:blank' });
    await cdp('Page.navigate', { url: app.base + '/' + hash });
    for (let i = 0; i < 80; i++) {
      if (await page(`return location.href !== 'about:blank' && !!window.tap && !!q('${ready}')`).catch(() => false)) return;
      await sleep(50);
    }
  }
  assert.fail(`${hash} did not open`);
}
const make = async name => (await api('POST', '/categories', { name, drawing: 'fjord' })).id;
const find = async id => (await api('GET', '/list')).dreams.find(d => d.id === id);

test("a draft from before keeps the dream in my category; the app's, chosen today, takes it out", { skip }, async () => {
  const c = await make('Voile'),
    { id } = await api('POST', '/dreams', { title: 'Au large', category: c, since: UNKNOWN });
  await open('#', 'main');
  await page(`localStorage.setItem('pissenlit-draft:${id}', JSON.stringify({ category: 'travel', why: 'Pour le vent' }))`);
  await open('#edit=' + id, '#why');
  assert.deepEqual(await page("return [q('#category').value, q('#why').value]"), [c, 'Pour le vent']);
  await page("q('#dreamForm .btn').click(); await until(() => location.hash.startsWith('#d='))");
  assert.deepEqual([(await find(id)).custom?.id, (await find(id)).why], [c, 'Pour le vent']);
  await open('#edit=' + id, '#why');
  await page(
    "q('#category').value = 'travel'; q('#category').dispatchEvent(new Event('input', { bubbles: true })); q('#dreamForm .btn').click(); await until(() => location.hash.startsWith('#d='))",
  );
  assert.equal((await find(id)).custom, null);
});

test('on a slow connection, an order asked for stays while another category is made', { skip }, async () => {
  const c = await make('Lente');
  await open('#settings', '.cats li');
  await page(`hold('/api/list'); q('[data-do=up][data-id="${c}"]').click(); await asked('/api/list');
    await tap('#newCat'); q('#catName').value = 'Neuve'; q('dialog .btn').click(); await wait(400); free('/api/list');
    await until(() => [...document.querySelectorAll('.cats b')].some(b => b.textContent === 'Neuve'))`);
  const screen = await page("return [...document.querySelectorAll('[data-do=edit]')].map(b => b.dataset.id)");
  assert.deepEqual(
    screen,
    (await api('GET', '/list')).categories.map(x => x.id),
  );
  assert.equal(screen.at(-3), c, 'one up, then the new one last');
});

test('an arrow pressed while the list is read again is not undone', { skip }, async () => {
  const c = await make('Pressée');
  await open('#settings', '.cats li');
  await page(`await tap('#newCat'); q('#catName').value = 'Autre'; hold('/api/list'); q('dialog .btn').click(); await asked('/api/list');
    q('[data-do=up][data-id="${c}"]').click(); await wait(100); free('/api/list');
    await until(() => [...document.querySelectorAll('.cats b')].some(b => b.textContent === 'Autre'))`);
  const screen = await page("return [...document.querySelectorAll('[data-do=edit]')].map(b => b.dataset.id)");
  assert.deepEqual(
    screen,
    (await api('GET', '/list')).categories.map(x => x.id),
  );
  assert.equal(screen.at(-3), c);
});

test('a refusal is said in the dialog, which stays', { skip }, async () => {
  await open('#settings', '.cats li');
  await page("await tap('#newCat'); q('#catName').value = '   '; q('dialog .btn').click(); await until(() => q('dialog [role=alert]'))");
  assert.deepEqual(await page("return [q('dialog').open, q('#catName').value]"), [true, '   ']);
});
