// « Since when, about… » in the form, in a Chrome without a window: fractions, units, what is kept, and what is refused.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cdp, page, skip, sleep, startChrome, stopChrome } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from '../scripts/build-ui.mjs';
import { aboutSince } from '../shared/dream.ts';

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
const find = async id => (await api('GET', '/list')).dreams.find(d => d.id === id);
const type = (ago, unit) =>
  page(`q('#s-about').checked = true; q('#sAgo').value = '${ago}'; q('#sUnit').value = '${unit}';
    q('#sUnit').dispatchEvent(new Event('input', { bubbles: true })); return [q('#sSay').textContent, q('#sAgo').validationMessage]`);
const save = () => page("q('#dreamForm .btn').click(); await until(() => location.hash.startsWith('#d='))");
const today = () => page("return new Date().toLocaleDateString('sv')");
const shown = () => page("return [q('#sAgo').value, q('#sUnit').value]");

test('a year and a half, typed with a comma, is kept and read again as typed', { skip }, async () => {
  const { id } = await api('POST', '/dreams', { title: 'Une demie', category: 'joy', since: { kind: 'about', at: '2016' } });
  await open('#edit=' + id, '#sAgo');
  const [say, bad] = await type('1,5', 'years');
  assert.equal(bad, '');
  assert.match(say, /un an et demi|a year and a half/);
  await save();
  assert.deepEqual((await find(id)).since, aboutSince(18, await today()));
  assert.match(await page("await until(() => q('.since')); return q('.since').textContent"), /un an et demi|a year and a half/);
  await open('#edit=' + id, '#sAgo');
  const [ago, unit] = await shown();
  assert.match(ago, /^1[.,]5$/);
  assert.equal(unit, 'years');
  await type('8', 'months');
  await save();
  assert.deepEqual((await find(id)).since, aboutSince(8, await today()));
  await open('#edit=' + id, '#sAgo');
  assert.deepEqual(await shown(), ['8', 'months']);
});

test('nothing, zero, or too long: said, and not saved', { skip }, async () => {
  const since = { kind: 'about', at: '2016' },
    { id } = await api('POST', '/dreams', { title: 'Trop', category: 'joy', since });
  await open('#edit=' + id, '#sAgo');
  for (const [ago, unit] of [
    ['', 'years'],
    ['0', 'months'],
    ['-3', 'years'],
    ['121', 'years'],
    ['abc', 'months'],
  ]) {
    const [say, bad] = await type(ago, unit);
    assert.ok(bad, ago);
    assert.equal(say, bad, 'read under the field too');
  }
  await page("q('#dreamForm .btn').click(); await wait(400)");
  assert.equal(await page('return location.hash'), '#edit=' + id);
  assert.deepEqual((await find(id)).since, since);
  // Another choice: the field out of sight stops nothing.
  await page("q('#s-childhood').click()");
  await save();
  assert.equal((await find(id)).since.kind, 'childhood');
});

test('an older dream keeps its year alone when something else changes', { skip }, async () => {
  const since = { kind: 'about', at: '2016' },
    { id } = await api('POST', '/dreams', { title: 'Ancien', category: 'joy', since });
  await open('#edit=' + id, '#sAgo');
  await page("q('#why').value = 'Pour voir'; q('#why').dispatchEvent(new Event('input', { bubbles: true }))");
  await save();
  const d = await find(id);
  assert.deepEqual([d.why, d.since], ['Pour voir', since]);
});
