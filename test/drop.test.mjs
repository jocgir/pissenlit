// Photos dropped on a page or pasted into it (src/ui/drop.ts), in a Chrome without a window: real drags of real files.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cdp, drag, page, PNG, skip, sleep, startChrome, stopChrome } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from '../scripts/build-ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';

const HEIC = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(40)]);
let app, dir, web, webUrl, dream;
const file = name => join(dir, name);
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
  dir = mkdtempSync(join(tmpdir(), 'pissenlit-drop-'));
  for (const n of ['a.png', 'b.png']) writeFileSync(file(n), PNG);
  writeFileSync(file('c.heic'), HEIC);
  writeFileSync(file('d.txt'), 'not a photo');
  web = createServer((q, r) => r.writeHead(200, { 'content-type': 'image/png' }).end(PNG)).listen(0, '127.0.0.1');
  await new Promise(r => web.once('listening', r));
  webUrl = `http://127.0.0.1:${web.address().port}/x.png`;
  await api('GET', '/list');
  await startChrome(app.base, 't-jules');
});
after(async () => {
  await stopChrome();
  web?.close();
  if (dir) rmSync(dir, { recursive: true, force: true });
  app?.stop();
});
beforeEach(async () => {
  if (!skip) dream = (await api('POST', '/dreams', { title: 'Un rêve', category: 'travel', since: UNKNOWN })).id;
});
/** Opens a page. The local server at times drops a request made as another page is left: that page is asked for again. */
async function open(hash, ready) {
  for (let tries = 3; tries; tries--) {
    await cdp('Page.navigate', { url: 'about:blank' });
    await cdp('Page.navigate', { url: app.base + '/' + hash });
    for (let i = 0; i < 80; i++) {
      if (await page(`localStorage.clear(); return location.href !== 'about:blank' && !!window.tap && !!q('${ready}')`).catch(() => false))
        return;
      await sleep(50);
    }
  }
  assert.fail(`${hash} did not open`);
}
const photos = async (kind = 'photos') => (await api('GET', '/list')).dreams.find(d => d.id === dream)[kind].length;
const until = async f => {
  for (let i = 0; i < 100; i++) {
    if (await f()) return;
    await sleep(50);
  }
  assert.fail('waited for ' + f);
};
const said = () => page("return q('#toast').textContent");

test('on a dream: each photo is sent, the others kept when one fails, and what is typed stays', { skip }, async () => {
  await open('#d=' + dream, '#photo');
  await page("type('#addNote textarea', 'une note en cours')");
  await drag('.dream', { files: [file('a.png')] }, false);
  assert.equal(await page("return q('.dream').hasAttribute('data-over')"), true);
  assert.equal(await photos(), 0);
  await drag('.dream', { files: [file('a.png'), file('c.heic'), file('b.png')] });
  await until(async () => (await photos()) === 2);
  await page("await until(() => /HEIC/.test(q('#toast').textContent))");
  assert.deepEqual(await page("return [q('#addNote textarea').value, !!q('[data-over]'), q('#photo').files.length]"), [
    'une note en cours',
    false,
    0,
  ]);
  // Two drops, one right after the other: both are sent.
  await drag('.dream', { files: [file('a.png')] });
  await drag('.dream', { files: [file('b.png')] });
  await until(async () => (await photos()) === 4);
});

test('beside the place, or not a photo: the page stays, with what is typed', { skip }, async () => {
  await open('#new', '#file');
  await page("type('#title', 'Un titre')");
  await drag('h1', { files: [file('a.png')] });
  await drag('h1', { items: [{ mimeType: 'text/uri-list', data: webUrl }] });
  await drag('#dreamForm', { files: [file('d.txt')] });
  await sleep(200);
  assert.deepEqual(await page("return [q('#title').value, q('#file').files.length, location.hash]"), ['Un titre', 0, '#new']);
  assert.match(await said(), /pas une photo|not a photo/);
});

test('in a new dream: they add up, one that does not open leaves at once, and they go with the dream', { skip }, async () => {
  await open('#new', '#file');
  await page("type('#title', 'Avec photos')");
  await drag('#file', { files: [file('a.png')] });
  await drag('#dreamForm', { files: [file('b.png'), file('c.heic')] });
  await page("await until(() => q('#file').files.length === 2 && /HEIC/.test(q('#toast').textContent))");
  await page("q('#dreamForm .btn').click(); await until(() => location.hash.startsWith('#d='))");
  assert.equal((await api('GET', '/list')).dreams.find(d => d.title === 'Avec photos').photos.length, 2);
});

test('« it came true »: on the dialog, which says itself what it refuses', { skip }, async () => {
  await open('#d=' + dream, '#done');
  await page("await tap('#done'); await until(() => q('dialog[open]'))");
  await drag('dialog', { files: [file('d.txt')] });
  assert.ok(await page("return !!q('dialog [data-said]').textContent"));
  await drag('dialog', { files: [file('a.png'), file('b.png')] });
  await page("await until(() => q('#dPhoto').files.length === 2); q('dialog .btn').click()");
  await until(async () => (await photos('memoryPhotos')) === 2);
});

test('pasted: a picture anywhere, text as ever in a field', { skip }, async () => {
  await open('#new', '#file');
  const paste = (on, text, picture) =>
    page(`const d = new DataTransfer();
      if (${JSON.stringify(text)}) d.setData('text/plain', ${JSON.stringify(text)});
      if (${picture}) d.items.add(new File([Uint8Array.from(atob('${PNG.toString('base64')}'), c => c.charCodeAt(0))], 'image.png', { type: 'image/png' }));
      const e = new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true });
      q('${on}').dispatchEvent(e); return [e.defaultPrevented, q('#file').files.length]`);
  assert.deepEqual(await paste('#title', 'du texte', false), [false, 0]);
  assert.deepEqual(await paste('#title', 'une cellule', true), [false, 0], 'a cell of a spreadsheet, with its picture');
  assert.deepEqual(await paste('#title', '', true), [true, 1]);
  assert.deepEqual(await paste('body', '', true), [true, 2]);
});

test('from another site, by its address: read by the server', { skip }, async () => {
  const items = [
    { mimeType: 'text/uri-list', data: webUrl },
    { mimeType: 'text/html', data: `<img src="${webUrl}">` },
  ];
  await open('#d=' + dream, '#photo');
  await page('window.sent = []; const f = fetch; window.fetch = (u, o) => (sent.push(u), f(u, o))');
  await drag('.dream', { items });
  await page("await until(() => sent.includes('/api/photo'))");
});
