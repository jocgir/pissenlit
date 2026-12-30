// A GIF copied from a site and pasted: the browser gives a still picture and an address; the original is asked for there, and
// kept if it moves. With the button and the keyboard alike; never by itself in a locked category.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import './keys.mjs';
import { cdp, page, PNG, skip, sleep, startChrome, stopChrome, visit } from './chrome.mjs';
import { gif } from './gifs.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';
const at = 'https://images.exemple.com';
let app, site, dream;
/** What the made-up site was asked for, and what holds its answers. */
const asked = [];
let free = null;
const SITE = {
  '/anime.gif': gif(),
  '/une-image.gif': gif({ frames: 1 }),
  '/lourd.gif': gif({ frames: 501 }),
  '/vignette.gif': PNG,
  '/photo.png': PNG,
  '/lent.gif': gif(),
};
async function send(method, path, body, token) {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { cookie: 'pl_session=t-jules', ...(token ? { [TOKEN_HEADER]: token } : {}) },
    body,
  });
  assert.ok(r.ok, `${method} ${path}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
const call = async (m, p, b, t) => JSON.parse(Buffer.from(await send(m, p, b === undefined ? undefined : JSON.stringify(b), t)).toString());
const find = async (id = dream.id) => (await call('GET', '/list')).dreams.find(d => d.id === id);
/** Whether each photo of a dream moves. */
const moves = async (id, kind = 'photos') => (await find(id))[kind].map(p => p.url.endsWith('?gif'));

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(['jules'], '', async q => {
    const { pathname } = new URL(q.url);
    asked.push(pathname);
    if (pathname === '/lent.gif') await new Promise(ok => (free = ok));
    return new Response(SITE[pathname] ?? null, { status: SITE[pathname] ? 200 : 404 });
  });
  site = app.base.replace('127.0.0.1', 'localhost');
  await call('GET', '/list');
  await createGarden({ call, bytes: (p, b, t) => send(b ? 'PUT' : 'GET', p, b, t) }, { get: () => 0, set: () => {} }, PASS, newCode());
  await startChrome(site, 't-jules');
  await cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `{ window.copied = []; window.asks = []; window.yes = false; window.confirm = t => { asks.push(t); return yes; };
      const png = Uint8Array.from(atob('${PNG.toString('base64')}'), c => c.charCodeAt(0));
      window.still = () => new File([png], 'image.png', { type: 'image/png' });
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: async () =>
        copied.map(x => ({ types: Object.keys(x), getType: async t => new Blob([x[t] === 'picture' ? png : x[t]], { type: t }) })) } }); }`,
  });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
});
after(async () => {
  await stopChrome();
  free?.();
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  asked.length = 0;
  await cdp('Storage.clearDataForOrigin', { origin: site, storageTypes: 'local_storage' });
  await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
  dream = await call('POST', '/dreams', { title: 'Un rêve', category: 'travel', since: UNKNOWN });
});
/** The button, with a still picture copied from there. */
const tap = (src, on = '') =>
  `window.copied = [{ 'image/png': 'picture', 'text/html': '<img src="${src}">' }]; q('#toast').textContent = ''; q('${on} [data-paste]').click();`;
/** The keyboard, on the page: a picture or not, and its address. */
const keys = (src, picture = true, type = 'text/html') =>
  `{ const d = new DataTransfer(); d.setData('${type}', ${JSON.stringify(type === 'text/html' ? `<img src="${src}">` : src)}); ${picture ? 'd.items.add(still());' : ''}
    document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }`;
const SHOWN = "await until(() => q('#big img')?.src.includes('/photos/')); await settled();";

test('the original is kept when it moves, with the button and the keyboard', { skip }, async () => {
  await visit(`${site}/#d=${dream.id}`, '[data-paste]');
  await page(`${tap(at + '/anime.gif')} ${SHOWN}`);
  assert.deepEqual(await moves(), [true]);
  await page(`${keys(at + '/anime.gif')} await until(() => document.querySelectorAll('[data-show]').length === 2); await settled()`);
  assert.deepEqual(await moves(), [true, true]);
  assert.deepEqual(asked, ['/anime.gif', '/anime.gif']);
});

test('otherwise the picture pasted is, and why is said when it may have moved', { skip }, async () => {
  await visit(`${site}/#new`, '[data-paste]');
  let n = 0;
  for (const [path, said] of [
    ['/une-image.gif', null],
    ['/photo.png', null],
    ['/vignette.gif', /propre site/],
    ['/absent.gif', /propre site/],
  ]) {
    n++;
    const r = await page(
      `${tap(at + path)} await until(() => q('#file').files.length === ${n}); return [q('#toast').textContent, [...q('#file').files].at(-1).type]`,
    );
    assert.equal(r[1], 'image/png', path);
    if (said) assert.match(r[0], said, path);
    else assert.doesNotMatch(r[0], /propre site|trop lourde|original/, path);
  }
});

test('too heavy: kept, to be made lighter as it is sent; where the browser cannot, the picture pasted, and why', { skip }, async () => {
  await visit(`${site}/#new`, '[data-paste]');
  const last = n =>
    `await until(() => q('#file').files.length === ${n}); return [q('#toast').textContent, [...q('#file').files].at(-1).type]`;
  const able = await page(`${tap(at + '/lourd.gif')} ${last(1)}`);
  assert.equal(able[1], 'image/gif');
  assert.doesNotMatch(able[0], /trop lourde/);
  const not = await page(`window.VideoEncoder = undefined; ${tap(at + '/lourd.gif')} ${last(2)}`);
  assert.equal(not[1], 'image/png');
  assert.match(not[0], /trop lourde/);
});

test('the picture is there at once when the form is sent, or the page left, before the site answers', { skip }, async () => {
  await visit(`${site}/#new`, '[data-paste]');
  await page(`type('#title', 'Pressé'); ${tap(at + '/lent.gif')} await until(() => q('#toast').textContent.includes('original'));
    q('#dreamForm .btn:not([type=button])').click(); await until(() => q('#done'))`);
  const planted = (await call('GET', '/list')).dreams.find(d => d.title === 'Pressé');
  assert.deepEqual(await moves(planted.id), [false]);
  free();
  await visit(`${site}/?b#d=${dream.id}`, '[data-paste]');
  await page(
    `${tap(at + '/lent.gif')} await until(() => q('#toast').textContent.includes('original')); location.hash = ''; await until(() => q('.home, .list, .cats, h1') && !q('#big')); await wait(300)`,
  );
  for (let i = 0; i < 40 && !(await moves()).length; i++) await new Promise(r => setTimeout(r, 50));
  assert.deepEqual(await moves(), [false]);
  free();
  await new Promise(r => setTimeout(r, 200));
  assert.equal((await moves()).length, 1, 'the answer that comes later adds nothing');
});

test('only an address: the image there, moving or not; what is no image is said', { skip }, async () => {
  await visit(`${site}/#d=${dream.id}`, '[data-paste]');
  await page(`${keys(at + '/anime.gif', false, 'text/plain')} ${SHOWN}`);
  await page(
    `window.copied = [{ 'text/plain': '${at}/photo.png' }]; q('[data-paste]').click(); await until(() => document.querySelectorAll('[data-show]').length === 2); await settled()`,
  );
  assert.deepEqual(await moves(), [true, false]);
  assert.match(
    await page(
      `q('#toast').textContent = ''; ${keys(at + '/page', false, 'text/plain')} await until(() => q('#toast').textContent); return q('#toast').textContent`,
    ),
    /Seule l'adresse/,
  );
  // In a field, an address is text.
  asked.length = 0;
  assert.equal(
    await page(
      `const d = new DataTransfer(); d.setData('text/plain', '${at}/anime.gif'); const e = new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true }); q('#addStep input').dispatchEvent(e); await wait(200); return e.defaultPrevented`,
    ),
    false,
  );
  assert.deepEqual(asked, []);
});

test('the picture itself in what was copied: no site is asked', { skip }, async () => {
  await visit(`${site}/#new`, '[data-paste]');
  const type = await page(
    `${tap(`data:image/gif;base64,${Buffer.from(gif()).toString('base64')}`)} await until(() => q('#file').files.length === 1); return q('#file').files[0].type`,
  );
  assert.equal(type, 'image/gif');
  assert.deepEqual(asked, []);
});

test('on « it came true »: said in the dialog; and the memory moves', { skip }, async () => {
  await visit(`${site}/#d=${dream.id}`, '#done');
  const said =
    await page(`window.VideoEncoder = undefined; q('#done').click(); await until(() => q('dialog [data-paste]')); ${tap(at + '/lourd.gif', 'dialog')} await until(() => q('dialog [data-said]')); const t = q('dialog [data-said]').textContent;
    ${tap(at + '/anime.gif', 'dialog')} await until(() => q('#dPhoto').files.length === 2); q('dialog .btn:not([type=button])').click(); await until(() => q('#undone') && !q('dialog')); await settled(); return t`);
  assert.match(said, /trop lourde/);
  assert.deepEqual(await moves(dream.id, 'memoryPhotos'), [false, true]);
});

test('in a locked category: no site is asked without a yes, and the page does not speak of it', { skip }, async () => {
  await visit(`${site}/#c=garden`, '#gPass');
  await page(
    `q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('#gNotes')); await go('new&c=garden', '[data-paste]')`,
  );
  const files = "[...q('#file').files].map(f => f.type)";
  const r =
    await page(`const hint = q('.asks').offsetHeight; ${tap(at + '/photo.png')} await until(() => q('#file').files.length === 1); const quiet = asks.length;
    ${tap(at + '/anime.gif')} await until(() => q('#file').files.length === 2); return [hint, quiet, asks.length, ${files}, q('#toast').textContent]`);
  assert.deepEqual(r.slice(0, 4), [0, 0, 1, ['image/png', 'image/png']]);
  assert.match(r[4], /propre site/);
  assert.deepEqual(asked, []);
  await page(`${keys(at + '/anime.gif', false, 'text/plain')} await until(() => asks.length === 2); await settled()`);
  assert.deepEqual(asked, [], 'an address alone neither');
  assert.deepEqual(await page(`yes = true; ${tap(at + '/anime.gif')} await until(() => q('#file').files.length === 3); return ${files}`), [
    'image/png',
    'image/png',
    'image/gif',
  ]);
  assert.deepEqual(asked, ['/anime.gif']);
});

test('said where one pastes, in every language, on a phone', { skip }, async () => {
  const said = new Set();
  for (const lang of readdirSync(new URL('../locales/ui/', import.meta.url)).map(f => f.replace('.json', ''))) {
    await cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
    await visit(`${site}/?${lang}#d=${dream.id}`, '.asks');
    const r = await page(
      "q('.asks').scrollIntoView({ block: 'center' }); return [document.documentElement.scrollWidth, q('.asks').offsetHeight > 0, q('.asks').textContent]",
    );
    assert.deepEqual(r.slice(0, 2), [375, true], lang);
    said.add(r[2]);
    if (process.env.SHOTS && lang === 'fr')
      writeFileSync(`${process.env.SHOTS}/paste-gif.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
  }
  assert.equal(said.size, 12);
});

test('turned to another time before the original is there: the picture stays with the one it was pasted for', { skip }, async () => {
  const { id } = await call('POST', '/dreams', { title: 'Deux fois', category: 'travel', since: UNKNOWN, status: 'done', doneOn: '2020' });
  const two = (await call('POST', `/dreams/${id}/times`, { on: '2022' })).times[0].id;
  for (const t of ['first', two]) await send('PUT', `/dreams/${id}/photo/memory?time=${t}`, PNG);
  const photos = async () => (await find(id)).times.map(t => t.photos.map(p => p.url.endsWith('?gif')));
  await visit(`${site}/#d=${id}`, '#times');
  // The page is on the latest.
  await page(
    `${tap(at + '/lent.gif')} await until(() => q('#toast').textContent); await wait(100); q('[data-time-see=first]').click(); await wait(300)`,
  ).catch(() => {});
  free?.();
  free = null;
  await page('await settled(); await wait(200)');
  assert.deepEqual(await photos(), [[false, false], [false]]);
  // An address alone, the same: nothing is added elsewhere, and it is said.
  await page(
    `q('[data-time-see=first]').click(); ${keys(at + '/lent.gif', false, 'text/plain')} await wait(200); q('[data-time-see="${two}"]').click()`,
  );
  for (let i = 0; i < 100 && !free; i++) await sleep(50);
  free?.();
  free = null;
  await page('await settled(); await wait(200)');
  assert.deepEqual(await photos(), [[false, false], [false]]);
});

test('the question about one time is left for that of another: the picture does not follow', { skip }, async () => {
  const { id } = await call('POST', '/dreams', {
    title: 'Deux questions',
    category: 'travel',
    since: UNKNOWN,
    status: 'done',
    doneOn: '2020',
  });
  const two = (await call('POST', `/dreams/${id}/times`, { on: '2022' })).times[0].id;
  await visit(`${site}/#d=${id}`, '#times');
  await page(`q('[data-time-edit="${two}"]').click(); await until(() => q('dialog [data-paste]')); ${tap(at + '/lent.gif', 'dialog')}
    await until(() => q('#toast').textContent.includes('original')); q('dialog [data-no]').click(); await until(() => !q('dialog'));
    q('[data-time-edit=first]').click(); await until(() => q('dialog #dPhoto'))`);
  for (let i = 0; i < 100 && !free; i++) await sleep(50);
  free?.();
  free = null;
  assert.equal(await page("await settled(); await wait(200); return q('dialog #dPhoto').files.length"), 0);
});
