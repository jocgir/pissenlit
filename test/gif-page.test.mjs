// GIFs that move, in a Chrome without a window: sent as they are and really moving on the page, large and on the tiles (what is
// drawn is looked at several times); still wherever nothing is to move; what is asked of one too heavy where the browser cannot make it lighter
// (film.test.mjs: where it can); and in a locked category.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import './keys.mjs';
import { cdp, page, PNG, skip, sleep, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { COMMENT, gif } from './gifs.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden, openMine, readGardens } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';
const none = { get: () => 0, set: () => {} };
const b64 = b => Buffer.from(b).toString('base64');
let app, site;
const ask = (method, path, body, token) =>
  fetch(app.base + '/api' + path, {
    method,
    headers: { cookie: 'pl_session=t-jules', ...(token ? { [TOKEN_HEADER]: token } : {}) },
    body,
  });
async function send(...x) {
  const r = await ask(...x);
  assert.ok(r.ok, `${x[0]} ${x[1]}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
const wire = {
  call: async (m, p, b, t) => JSON.parse(Buffer.from(await send(m, p, b === undefined ? undefined : JSON.stringify(b), t)).toString()),
  bytes: (p, b, t) => send(b ? 'PUT' : 'GET', p, b, t),
};
const dreams = async () => (await wire.call('GET', '/list')).dreams;
const plant = async (title, photos = []) => {
  let d = await wire.call('POST', '/dreams', { title, category: 'travel', since: UNKNOWN });
  for (const p of photos) d = JSON.parse(Buffer.from(await wire.bytes(`/dreams/${d.id}/photo/dream`, p)).toString());
  return d;
};
/** How many different pictures the middle of an element shows, looked at eight times. */
async function looks(on) {
  const at = await page(
    `const r = q(${JSON.stringify(on)}).getBoundingClientRect(); return { x: r.x + scrollX + r.width / 2, y: r.y + scrollY + r.height / 2 }`,
  );
  const seen = new Set();
  for (let i = 0; i < 8; i++) {
    seen.add((await cdp('Page.captureScreenshot', { clip: { x: at.x - 4, y: at.y - 4, width: 8, height: 8, scale: 1 } })).data);
    await sleep(45);
  }
  return seen.size;
}
const moves = async on => assert.ok((await looks(on)) > 1, `${on} moves`);
/** Still, and with a picture in it. */
async function stays(on) {
  await page(`await until(() => q(${JSON.stringify(on)}).naturalWidth > 1)`);
  await sleep(150);
  assert.equal(await looks(on), 1, `${on} is still`);
}
const media = reduce =>
  cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduce ? 'reduce' : '' }] });
const BIG = '#big li:not([inert]) img';
/** Chooses files in an input, named and typed as one says. */
const choose = (input, ...files) =>
  `{ const t = new DataTransfer(); for (const [n, type, b] of ${JSON.stringify(files)}) t.items.add(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], n, { type }));
    q('${input}').files = t.files; q('${input}').dispatchEvent(new Event('change', { bubbles: true })); }`;
const HEAVY = gif({ frames: 4, weight: 600_000 });
let trip;

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(['jules'], '');
  site = app.base.replace('127.0.0.1', 'localhost');
  await wire.call('GET', '/list');
  await createGarden(wire, none, PASS, newCode());
  await startChrome(site, 't-jules');
  trip = await plant('Islande', [gif({ secrets: true }), PNG]);
});
after(async () => {
  await stopChrome();
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  await media(false);
  await cdp('Storage.clearDataForOrigin', { origin: site, storageTypes: 'local_storage' });
  await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
});

test('the server keeps it whole but for what it says, says so in its address, and refuses what is too much', { skip }, async () => {
  const [a, b] = trip.photos;
  assert.match(a.url, /\?gif$/);
  // Nothing after the ids, which are random and could spell « gif ».
  assert.match(b.url, /\/photos\/[\w-]+$/);
  const r = await fetch(app.base + a.url, { headers: { cookie: 'pl_session=t-jules' } });
  assert.equal(r.headers.get('content-type'), 'image/gif');
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), gif());
  const status = async x => (await ask('PUT', `/dreams/${trip.id}/photo/dream`, x)).status;
  assert.equal(await status(gif({ size: [5000, 5000] })), 413);
  assert.equal(await status(gif().subarray(0, 60)), 415);
});

test('chosen, it goes as it is, whatever its name and type say; one frame, or none that moves, goes as a photo', { skip }, async () => {
  const d = await plant('Choisi');
  await visit(`${site}/#d=${d.id}`, '#photo');
  await page(`${choose('#photo', ['a.jpg', 'image/jpeg', b64(gif({ secrets: true }))], ['b.gif', 'image/gif', b64(gif({ frames: 1 }))])}
    await until(() => document.querySelectorAll('[data-show]').length === 2)`);
  const { photos } = (await dreams()).find(x => x.id === d.id);
  const kept = await Promise.all(photos.map(p => send('GET', p.url.replace('/api', ''))));
  assert.deepEqual(kept[0], gif());
  assert.equal(Buffer.from(kept[0]).includes(COMMENT.slice(0, 10)), false);
  assert.deepEqual([...kept[1].subarray(0, 2)], [0xff, 0xd8]);
  await moves(BIG);
});

test('it moves on the page, large and on the tiles; its mark and the list to arrange stay still', { skip }, async () => {
  await visit(`${site}/#d=${trip.id}`, BIG);
  await page("await until(() => q('[data-show] img'))");
  await moves(BIG);
  await stays('[data-show="0"] img');
  await page("q('[data-open]').click(); await until(() => q('.viewer li img')?.naturalWidth)");
  await moves('.viewer li img');
  await page("q('.viewer .close').click(); q('#arrange summary').click(); q('#arrange li img').scrollIntoView({ block: 'center' })");
  await stays('#arrange li img');
  // Its category's tile may show its other photo: one alone, elsewhere.
  const d = await wire.call('POST', '/dreams', { title: 'Seul', category: 'joy', since: UNKNOWN });
  await wire.bytes(`/dreams/${d.id}/photo/dream`, gif());
  await visit(`${site}/?tiles`, '.tile');
  await page(
    "const i = await until(() => q('.tile img[src$=\"?gif\"]')); i.id = 'one'; i.scrollIntoView({ block: 'center' }); await until(() => i.naturalWidth)",
  );
  await moves('#one');
});

test('photos follow one another as ever, with it among them', { skip }, async () => {
  await visit(`${site}/?slow#d=${trip.id}`, BIG);
  await page("const at = () => +q('[data-at]').textContent.split(' ')[0]; await until(() => at() === 2); await until(() => at() === 1)");
  await moves(BIG);
});

test('still when paused, and moving again; picked by hand, it moves', { skip }, async () => {
  await visit(`${site}/?pause#d=${trip.id}`, '[data-play] svg');
  await page("q('[data-play]').click()");
  await stays(BIG);
  await page("q('[data-open]').click(); await until(() => q('.viewer li img'))");
  await stays('.viewer li img');
  await page("q('.viewer .close').click(); q('[data-play]').click()");
  await moves(BIG);
  await page('q(\'[data-show="1"]\').click(); await wait(300); q(\'[data-show="0"]\').click(); await wait(700)');
  await moves(BIG);
});

test('still with less motion or on « stopped », everywhere, even as it changes', { skip }, async () => {
  await visit(`${site}/?m1#d=${trip.id}`, BIG);
  await moves(BIG);
  await media(true);
  await stays(BIG);
  await media(false);
  await moves(BIG);
  await media(true);
  await visit(`${site}/?m2#d=${trip.id}`, BIG);
  await stays(BIG);
  assert.match(await page(`return q('${BIG}').src`), /^blob:/);
  await media(false);
  await page("localStorage.setItem('pissenlit-pace', 'stopped')");
  await visit(`${site}/?m3`, '.tile');
  await page(
    "const i = await until(() => [...document.querySelectorAll('.tile img')].find(i => i.src.startsWith('blob:'))); i.id = 'one'; i.scrollIntoView({ block: 'center' })",
  );
  await stays('#one');
  assert.equal(await page('return !!q(\'img[src$="?gif"]\')'), false);
});

test('too heavy: the others go first, then one is asked; yes keeps a still one, no keeps none', { skip }, async () => {
  for (const yes of [true, false]) {
    const d = await plant(yes ? 'Lourd' : 'Refusé');
    await visit(`${site}/?${yes}#d=${d.id}`, '#photo');
    const said =
      await page(`window.VideoEncoder = undefined; window.said = []; window.confirm = m => { said.push([m, q('#toast').textContent]); return ${yes}; };
      ${choose('#photo', ['a.gif', 'image/gif', b64(HEAVY)], ['b.png', 'image/png', b64(PNG)], ['c.gif', 'image/gif', b64(gif())])}
      await until(() => document.querySelectorAll('[data-show]').length === ${yes ? 3 : 2}); await settled(); return [...said, q('#toast').textContent]`);
    assert.equal(said.length, 2);
    assert.match(said[0][0], /trop lourd.*image fixe/);
    assert.match(said[1], yes ? /3 photos ajoutées/ : /2 photos ajoutées/);
    const { photos } = (await dreams()).find(x => x.id === d.id);
    assert.deepEqual(
      photos.map(p => p.url.endsWith('?gif')),
      yes ? [false, true, false] : [false, true],
    );
  }
});

test('for a link: shown moving, and planted so; a paste keeps the movement when it is there', { skip }, async () => {
  await visit(`${site}/#import&url=${encodeURIComponent('http://127.0.0.1:1/voyages/kayak.html')}`, '#foundForm');
  await page(
    `${choose('#other', ['a.gif', 'image/gif', b64(gif())])} await until(() => q('#shot img').src.startsWith('blob:')); q('#shot').scrollIntoView()`,
  );
  await moves('#shot img');
  await page("type('#title', 'Un lien'); q('#foundForm .btn').click(); await until(() => q('#done'))");
  await moves(BIG);
  const d = await plant('Collé');
  await visit(`${site}/#d=${d.id}`, '#photo');
  await page(`Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: async () => [{ types: ['image/png', 'image/gif'],
      getType: async t => new Blob([Uint8Array.from(atob(t === 'image/gif' ? '${b64(gif())}' : '${PNG.toString('base64')}'), c => c.charCodeAt(0))], { type: t }) }] } });
    q('[data-paste]').click(); await until(() => q('#big img[src*="photos"]'))`);
  assert.match((await dreams()).find(x => x.id === d.id).photos[0].url, /\?gif$/);
});

test('in a locked category: encrypted whole, moving once opened, still when asked, and gone when it closes', { skip }, async () => {
  await visit(`${site}/#c=garden`, '#gPass');
  await page(`q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('#gNotes')); await go('new&c=garden', '#file');
    type('#title', 'Secret'); ${choose('#file', ['a.gif', 'image/gif', b64(gif({ secrets: true }))])} save(); await until(() => q('#done')); await until(() => q('${BIG}').src.startsWith('blob:'))`);
  await moves(BIG);
  const mine = await openMine(wire, none, (await readGardens(wire)).mine, { passphrase: PASS });
  const e = [...mine.entries.values()].find(x => x.content.title === 'Secret');
  assert.deepEqual(new Uint8Array(await mine.photo(e.content.photos[0])), gif());
  // Read again from the server and decrypted, with less motion.
  await media(true);
  await visit(`${site}/?again#c=garden`, '#gPass');
  await page(`window.made = []; window.ended = []; const { createObjectURL: c, revokeObjectURL: r } = URL;
    URL.createObjectURL = b => { const u = c.call(URL, b); made.push([u, b.type]); return u; }; URL.revokeObjectURL = u => { ended.push(u); r.call(URL, u); };
    q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('#gNotes')); (await until(() => entry('Secret'))).click(); await until(() => q('#done'));
    await until(() => made.some(m => m[1] === 'image/png'))`);
  await stays(BIG);
  const left = await page(`q('[data-shut]').click(); await until(() => q('#gPass')); await wait(300);
    return { types: made.map(m => m[1]).sort(), open: made.filter(m => !ended.includes(m[0])).length, kept: JSON.stringify(localStorage) + JSON.stringify(sessionStorage), caches: (await caches.keys()).length }`);
  assert.deepEqual(left.types, ['image/gif', 'image/png']);
  assert.equal(left.open, 0, 'the GIF and its first frame are both let go');
  assert.doesNotMatch(left.kept, /blob:|data:image/);
});

test('taken out of a locked category, it is the same, byte for byte', { skip }, async () => {
  await visit(`${site}/?out#c=garden`, '#gPass');
  await page(`q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('#gNotes')); (await until(() => entry('Secret'))).click(); await tap('a[href^="#edit"]');
    await until(() => q('#category')); window.confirm = () => true; q('#category').value = 'travel'; for (const x of ['input', 'change']) q('#category').dispatchEvent(new Event(x, { bubbles: true })); save();
    await until(() => q('#big img[src*="/photos/"]'))`);
  const d = (await dreams()).find(x => x.title === 'Secret');
  assert.deepEqual(await send('GET', d.photos[0].url.replace('/api', '')), gif());
});

test('the question, in every language', { skip }, async () => {
  const said = new Set();
  const langs = readdirSync(new URL('../locales/ui/', import.meta.url)).map(f => f.replace('.json', ''));
  const d = await plant('Langues');
  for (const lang of langs) {
    await cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
    await visit(`${site}/?${lang}#d=${d.id}`, '#photo');
    said.add(
      await page(
        `let m; window.VideoEncoder = undefined; window.confirm = x => { m = x; return false; }; ${choose('#photo', ['a.gif', 'image/gif', b64(gif({ size: [5000, 9] }))])} return until(() => m)`,
      ),
    );
  }
  assert.equal(said.size, langs.length);
  for (const m of said) assert.match(m, /GIF/);
  if (process.env.SHOTS) {
    await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
    await visit(`${site}/?shot#d=${trip.id}`, BIG);
    await sleep(500);
    writeFileSync(`${process.env.SHOTS}/gif-375.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
  }
});
