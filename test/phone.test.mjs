// The home page on a phone, in a Chrome without a window: the first tiles are seen without scrolling, the small dandelion
// opens large, and the search is a magnifier until it is used. A computer keeps its large dandelion.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cdp, page, skip, sleep, startChrome, stopChrome } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from '../scripts/build-ui.mjs';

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
  for (let i = 0; i < 14; i++)
    await api('POST', '/dreams', {
      title: `Rêve ${i}`,
      category: ['travel', 'adventure', 'nature'][i % 3],
      since: { kind: 'year', at: String(2000 + i) },
    });
  await startChrome(app.base, 't-jules');
});
after(async () => {
  await stopChrome();
  app?.stop();
});
/** Opens the home page at this size and in this language, asked for again when the local server drops a request of it. */
async function home(width, height, lang = 'fr') {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
  await cdp('Network.setCookie', { name: 'lang', value: lang, url: app.base });
  for (let tries = 3; tries; tries--) {
    await cdp('Page.navigate', { url: 'about:blank' });
    await cdp('Page.navigate', { url: app.base + '/' });
    for (let i = 0; i < 80; i++) {
      if (await page("return location.href !== 'about:blank' && !!window.tap && !!q('.tile') && !!q('.small-flower')").catch(() => false))
        return;
      await sleep(50);
    }
  }
  assert.fail('the page did not open');
}
const key = async (k, code) => {
  for (const type of ['keyDown', 'keyUp'])
    await cdp('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: code, ...(k === 'Enter' ? { text: '\r' } : {}) });
};

test('the first tiles are seen without scrolling, whatever the language, and nothing is wider than the screen', { skip }, async () => {
  for (const [w, h] of [
    [375, 667],
    [390, 844],
  ])
    for (const lang of ['fr', 'de', 'ru']) {
      await home(w, h, lang);
      const [photo, over, bar] = await page(
        "return [q('.tile .ph').getBoundingClientRect().bottom, document.documentElement.scrollWidth - innerWidth, q('.bar').offsetHeight]",
      );
      assert.ok(photo < h, `${lang} ${w}: the first photo ends at ${photo}`);
      assert.equal(over, 0, `${lang} ${w}`);
      assert.ok(bar < 70, `${lang} ${w}: search and filters on one row`);
    }
});

test('the small dandelion opens large, by the keyboard too, and a seed opens its dream', { skip }, async () => {
  await home(375, 667);
  await page("q('.small-flower').focus()");
  await key('Enter', 13);
  await page("await until(() => q('.flower[open]'))");
  const sizes = await page(
    "return [...document.querySelectorAll('.flower a.seed circle:first-child')].map(c => Math.round(c.getBoundingClientRect().width))",
  );
  assert.equal(sizes.length, 14);
  assert.ok(Math.min(...sizes) >= 44, `large enough for a finger: ${Math.min(...sizes)}`);
  await key('Escape', 27);
  await page("await until(() => !q('.flower'))");
  assert.equal(await page('return document.activeElement.className'), 'small-flower', 'the focus comes back');
  await page(
    "q('.small-flower').click(); (await until(() => q('.flower a.seed'))).dispatchEvent(new MouseEvent('click', { bubbles: true }))",
  );
  await page("await until(() => location.hash.startsWith('#d=') && !q('.flower'))");
});

test('the search: a magnifier, large once used, and as long as it holds words', { skip }, async () => {
  await home(375, 667);
  const width = () => page("return q('#q').offsetWidth");
  assert.ok((await width()) <= 48);
  await page("q('#q').focus()");
  assert.ok((await width()) > 300);
  await page("type('#q', 'Rêve 3'); q('#q').blur()");
  assert.ok((await width()) > 300);
  await page("type('#q', ''); q('#q').blur()");
  assert.ok((await width()) <= 48);
});

test('on a computer, the large dandelion and its seeds stay', { skip }, async () => {
  await home(1200, 800);
  assert.deepEqual(await page("return [q('.hero > svg').clientWidth > 400, q('.small-flower').offsetWidth, q('#q').offsetWidth > 200]"), [
    true,
    0,
    true,
  ]);
});
