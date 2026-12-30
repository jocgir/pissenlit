// Any image one gives is made to fit, in a Chrome without a window: animated WebP and PNG keep moving, read as the browser reads
// them; what is transparent does not turn black; a very large one is not drawn blank; and the photo of a page is made lighter too.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import './keys.mjs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { readMovie } from '../shared/movie.ts';
import { readMoving } from '../src/ui/moving.ts';

const b64 = b => Buffer.from(b).toString('base64');
const u32 = n => Buffer.from([n >>> 24, n >>> 16, n >>> 8, n]);
const piece = (type, data) => {
  const x = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), x, u32(crc32(x))]);
};
/** An animated PNG in RGBA: frames { x, y, w, h, at(x, y) → [r, g, b, a], after 0 to 2, over, time in ms }; `apart`: a picture before, that is not one of them. */
function apng(w, h, frames, { apart = false } = {}) {
  let n = 0;
  const raw = (fw, fh, at) =>
      deflateSync(
        Buffer.concat(Array.from({ length: fh }, (_, y) => Buffer.from([0, ...Array.from({ length: fw }, (_, x) => at(x, y)).flat()]))),
      ),
    out = [
      Buffer.from('89504e470d0a1a0a', 'hex'),
      piece('IHDR', Buffer.from([...u32(w), ...u32(h), 8, 6, 0, 0, 0])),
      piece('acTL', Buffer.from([...u32(frames.length), 0, 0, 0, 0])),
      piece('tEXt', Buffer.from('Comment\0chez Fanny')),
    ];
  if (apart)
    out.push(
      piece(
        'IDAT',
        raw(w, h, () => [255, 0, 255, 255]),
      ),
    );
  frames.forEach(({ x = 0, y = 0, w: fw = w, h: fh = h, at, after = 0, over = 0, time = 100 }, i) => {
    out.push(
      piece(
        'fcTL',
        Buffer.from([...u32(n++), ...u32(fw), ...u32(fh), ...u32(x), ...u32(y), time >> 8, time & 255, 1000 >> 8, 1000 & 255, after, over]),
      ),
    );
    const d = raw(fw, fh, at);
    // In two pieces, as encoders do.
    for (const p of [d.subarray(0, 40), d.subarray(40)])
      out.push(i || apart ? piece('fdAT', Buffer.concat([u32(n++), p])) : piece('IDAT', p));
  });
  return Buffer.concat([...out, piece('IEND', Buffer.alloc(0))]);
}
const noise = (x, y) => [(x * 31 + y * 17) & 255, (x * y) & 255, (x * 7) & 255, 255],
  spot = more => ({ x: 8, y: 6, w: 22, h: 18, at: (x, y) => ((x + y) % 3 ? [200, 40 + x, y, 255] : [0, 0, 0, 0]), ...more });
const turns = n => Array.from({ length: n }, (_, i) => ({ at: () => [(i * 50) % 256, 90, 200 - i * 9, 255] }));
/** An animated WebP, its frames drawn by the browser: [x, y, w, h, colour or null, quality], after, over. Runs in the page. */
const WEBP = `const webp = async (w, h, frames) => {
  const u24 = n => [n & 255, (n >> 8) & 255, n >> 16], u32 = n => [...u24(n & 0xffffff), n >>> 24], text = s => [...s].map(c => c.charCodeAt(0)), box = (t, d) => [...text(t), ...u32(d.length), ...d, ...(d.length & 1 ? [0] : [])];
  const inside = [];
  for (const f of frames) {
    const c = new OffscreenCanvas(f.w, f.h), x = c.getContext('2d');
    for (let a = 0; a < f.w; a += 4) for (let b = 0; b < f.h; b += 4) if (!f.holes || (a + b) % 12) { x.fillStyle = 'rgb(' + [f.red, a * 5 % 256, b * 7 % 256] + ')'; x.fillRect(a, b, 4, 4); }
    const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/webp', quality: f.quality })).arrayBuffer());
    const d = []; for (let i = 12; i < b.length; ) { const n = b[i + 4] + b[i + 5] * 256 + b[i + 6] * 65536, end = i + 8 + n + (n & 1); if (/^(ALPH|VP8 |VP8L)$/.test(String.fromCharCode(...b.subarray(i, i + 4)))) d.push(...b.subarray(i, end)); i = end; }
    inside.push(...box('ANMF', [...u24(f.x / 2), ...u24(f.y / 2), ...u24(f.w - 1), ...u24(f.h - 1), ...u24(f.time ?? 100), (f.over ? 0 : 2) | (f.empty ? 1 : 0), ...d]));
  }
  const all = [...text('WEBP'), ...box('VP8X', [0x12, 0, 0, 0, ...u24(w - 1), ...u24(h - 1)]), ...box('ANIM', [0, 0, 0, 0, 0, 0]), ...inside];
  return new Uint8Array([...text('RIFF'), ...u32(all.length), ...all]);
};`;
const BYTES =
  'const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)), text64 = b => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); };';
let app, site, chunk, web;
const ask = (method, path, body) => fetch(app.base + '/api' + path, { method, headers: { cookie: 'pl_session=t-jules' }, body });
const call = async (m, p, b) => (await ask(m, p, b && JSON.stringify(b))).json();
const plant = title => call('POST', '/dreams', { title, category: 'travel', since: UNKNOWN });
const photos = async title => (await call('GET', '/list')).dreams.find(d => d.title === title).photos;
const kept = async p => new Uint8Array(await (await ask('GET', p.url.replace('/api', ''))).arrayBuffer());
const choose = (input, ...files) =>
  `{ const t = new DataTransfer(); for (const [n, type, b] of ${JSON.stringify(files)}) t.items.add(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], n, { type }));
    q('${input}').files = t.files; q('${input}').dispatchEvent(new Event('change', { bubbles: true })); }`;

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(['jules'], '', q => {
    const at = new URL(q.url).pathname;
    if (at === '/page')
      return new Response('<title>Un kayak</title><meta property="og:image" content="/photo.png">', {
        headers: { 'content-type': 'text/html' },
      });
    if (at === '/lourde')
      return new Response('<title>Trop lourde</title><meta property="og:image" content="/heavy.png">', {
        headers: { 'content-type': 'text/html' },
      });
    if (at === '/photo.png') return new Response(web);
    if (at === '/heavy.png') return new Response(new Uint8Array(web), { headers: { 'content-length': '30000000' } });
    return new Response(null, { status: 404 });
  });
  site = app.base.replace('127.0.0.1', 'localhost');
  // Heavier than what the server takes: a photo that packs badly.
  const grain = Buffer.alloc(900 * 700 * 4);
  for (let i = 0, v = 1; i < grain.length; i++) grain[i] = i % 4 === 3 ? 255 : (v = (v * 48271) % 2147483647) & 255;
  web = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    piece('IHDR', Buffer.from([...u32(900), ...u32(700), 8, 6, 0, 0, 0])),
    piece(
      'IDAT',
      deflateSync(
        Buffer.concat(Array.from({ length: 700 }, (_, y) => Buffer.concat([Buffer.alloc(1), grain.subarray(y * 3600, (y + 1) * 3600)]))),
      ),
    ),
    piece('IEND', Buffer.alloc(0)),
  ]);
  chunk = '/chunks/' + readdirSync(new URL('../public/chunks/', import.meta.url)).find(f => f.startsWith('lighter-'));
  await call('GET', '/list');
  await startChrome(site, 't-jules');
});
after(async () => {
  await stopChrome();
  app?.stop();
});
beforeEach(async () => {
  if (!skip) await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
});

test('each picture of an animated PNG or WebP is as the browser draws it', { skip }, async () => {
  await visit(site + '/', 'main');
  const pngs = {
    whole: apng(61, 47, [{ at: noise }, { at: (x, y) => noise(y, x), time: 33 }, { at: noise, time: 0 }]),
    over: apng(61, 47, [{ at: noise }, spot({ over: 1 }), spot({ x: 30 }), spot({ y: 20, over: 1 })]),
    back: apng(61, 47, [{ at: noise }, spot({ after: 2, over: 1 }), spot({ x: 33, after: 1, over: 1 }), spot({ y: 25, over: 1 })]),
    'back from the first': apng(61, 47, [{ at: noise, after: 2 }, spot({ over: 1 }), spot({ x: 30, over: 1 })]),
    apart: apng(61, 47, [{ at: noise }, spot({ over: 1 })], { apart: true }),
  };
  const f = { x: 0, y: 0, w: 64, h: 48, red: 10 };
  const webps = {
    lossy: [
      { ...f, quality: 0.8 },
      { ...f, red: 200, quality: 0.8 },
    ],
    'with holes': [
      { ...f, quality: 0.9 },
      { x: 8, y: 6, w: 24, h: 20, red: 90, holes: true, over: true, quality: 0.8 },
      { x: 30, y: 10, w: 21, h: 19, red: 250, holes: true, quality: 0.8 },
    ],
    lossless: [
      { ...f, quality: 1, empty: true },
      { x: 8, y: 6, w: 24, h: 20, red: 90, holes: true, over: true, quality: 1, empty: true },
      { x: 2, y: 2, w: 9, h: 9, red: 1, over: true, quality: 1 },
    ],
  };
  const all = [
    ...Object.entries(pngs).map(([n, b]) => [n, 'image/png', `bytes('${b64(b)}')`]),
    ...Object.entries(webps).map(([n, x]) => [n, 'image/webp', `await webp(64, 48, ${JSON.stringify(x)})`]),
  ];
  for (const [name, type, made] of all) {
    const r =
      await page(`${BYTES} ${WEBP} const { drawn, readMoving } = await import('${chunk}'), b = ${made}, m = readMoving(b), c = new OffscreenCanvas(m.width, m.height), x = c.getContext('2d', { willReadFrequently: true });
      const d = new ImageDecoder({ data: b, type: '${type}' }); await d.tracks.ready.catch(e => { throw new Error('${name} ' + e + ' ' + text64(b).slice(0, 200)); }); const out = []; let n = 0;
      for await (const p of drawn(m, m.parts.map(() => 1))(x)) {
        const { image } = await d.decode({ frameIndex: n++ }), c2 = new OffscreenCanvas(m.width, m.height), y = c2.getContext('2d'); y.drawImage(image, 0, 0); image.close();
        const have = x.getImageData(0, 0, m.width, m.height).data, want = y.getImageData(0, 0, m.width, m.height).data; let most = 0;
        for (let i = 0; i < want.length; i++) most = Math.max(most, Math.abs(want[i] - have[i])); out.push(most); }
      return [out, d.tracks.selectedTrack.frameCount]`);
    assert.equal(r[0].length, r[1], name);
    for (const [i, most] of r[0].entries()) assert.ok(most <= 2, `${type} ${name}, picture ${i}: off by ${most}`);
  }
});

test('chosen, they keep moving; one that does not is a photo as ever', { skip }, async () => {
  const d = await plant('Animées');
  await visit(`${site}/#d=${d.id}`, '#photo');
  const webp = await page(
    `${BYTES} ${WEBP} return text64(await webp(320, 240, [10, 90, 170, 250].map(red => ({ x: 0, y: 0, w: 320, h: 240, red, quality: 0.8, time: 120 }))))`,
  );
  await page(`window.asks = 0; window.confirm = () => { asks++; return false; };
    ${choose('#photo', ['a.webp', 'image/webp', webp], ['b.png', 'image/png', b64(apng(200, 150, turns(5)))], ['c.png', '', b64(apng(200, 150, turns(1)))])}
    await until(() => document.querySelectorAll('[data-show]').length === 3); if (asks) throw new Error('asked'); await until(() => q('#big .film.on'))`);
  const l = await photos('Animées');
  assert.deepEqual(
    l.map(p => p.url.endsWith('?film')),
    [true, true, false],
  );
  const [a, b] = await Promise.all(l.slice(0, 2).map(async p => readMovie(await kept(p))));
  assert.deepEqual([a.width, a.height, a.frames, a.lasts], [320, 240, 4, 0.48]);
  assert.deepEqual([b.width, b.height, b.frames, b.lasts], [200, 150, 5, 0.5]);
});

test('where the browser cannot, a still one is offered, in words that fit', { skip }, async () => {
  const said = new Set(),
    langs = readdirSync(new URL('../locales/ui/', import.meta.url)).map(f => f.replace('.json', '')),
    d = await plant('Fixe');
  for (const lang of langs) {
    await cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
    await visit(`${site}/?${lang}#d=${d.id}`, '#photo');
    said.add(
      await page(
        `let m; window.VideoEncoder = undefined; window.confirm = x => { m = x; return false; }; ${choose('#photo', ['b.png', 'image/png', b64(apng(20, 15, turns(5)))])} return until(() => m)`,
      ),
    );
  }
  assert.equal(said.size, langs.length);
  for (const m of said) assert.doesNotMatch(m, /GIF/);
});

test('files made to harm end there, and never for long', () => {
  const good = apng(40, 30, turns(4));
  assert.equal(readMoving(good).parts.length, 4);
  for (let i = 0; i < 4000; i++) {
    const b = Buffer.from(good);
    b[(i * 7919) % b.length] = (i * 31) & 255;
    readMoving(new Uint8Array(b));
    readMoving(new Uint8Array(good.subarray(0, i % good.length)));
  }
  const webp = Buffer.concat([
    Buffer.from('RIFF\0\0\0\0WEBPVP8X'),
    Buffer.from([10, 0, 0, 0, 2, 0, 0, 0, 9, 0, 0, 9, 0, 0]),
    Buffer.from('ANMF'),
    Buffer.from([255, 255, 255, 255]),
    Buffer.alloc(40),
  ]);
  assert.equal(readMoving(new Uint8Array(webp)), 'unread');
  assert.equal(readMoving(new Uint8Array(good.subarray(0, good.length - 40))), 'unread');
  assert.equal(readMoving(new Uint8Array(apng(4, 4, turns(1)))), null);
  // A frame of 2 by 2 that holds one of 16383 by 16383 is not opened; of its own size, it is read, whatever follows the end.
  const bomb = side => {
    const frame = Buffer.from([0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 100, 0, 0, 0]),
      n = (side - 1) | ((side - 1) << 14),
      inside = Buffer.concat([
        Buffer.from('VP8L'),
        Buffer.from([10, 0, 0, 0, 0x2f, n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255, 0, 0, 0, 0, 0]),
      ]),
      one = Buffer.concat([Buffer.from('ANMF'), Buffer.from([frame.length + inside.length, 0, 0, 0]), frame, inside]),
      all = Buffer.concat([Buffer.from('WEBPVP8X'), Buffer.from([10, 0, 0, 0, 2, 0, 0, 0, 1, 0, 0, 1, 0, 0]), one, one]);
    return new Uint8Array(Buffer.concat([Buffer.from('RIFF'), Buffer.from([all.length, 0, 0, 0]), all, Buffer.from('chez Fanny, 16 o')]));
  };
  assert.equal(readMoving(bomb(16383)), 'unread');
  assert.equal(readMoving(bomb(2)).parts.length, 2);
});

test('what is transparent is white, not black; a very large one is whole', { skip }, async () => {
  const d = await plant('Claire');
  await visit(`${site}/#d=${d.id}`, '#photo');
  const clear = apng(60, 40, [{ at: x => (x < 30 ? [0, 0, 0, 0] : [255, 0, 0, 255]) }]);
  await page(`${BYTES} const c = new OffscreenCanvas(15000, 4000), x = c.getContext('2d'); x.fillStyle = '#00f'; x.fillRect(0, 0, 15000, 4000); const big = text64(new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg' })).arrayBuffer()));
    const t = new DataTransfer(); for (const b of ['${b64(clear)}', big]) t.items.add(new File([bytes(b)], 'x')); q('#photo').files = t.files; q('#photo').dispatchEvent(new Event('change', { bubbles: true }));
    await until(() => document.querySelectorAll('[data-show]').length === 2)`);
  const [a, b] = await Promise.all((await photos('Claire')).map(kept));
  const at = (x, places) =>
    page(`${BYTES} const i = await createImageBitmap(new Blob([bytes('${b64(x)}')])), c = new OffscreenCanvas(i.width, i.height), y = c.getContext('2d'); y.drawImage(i, 0, 0);
    return [[i.width, i.height], ...${JSON.stringify(places)}.map(([a, b]) => [...y.getImageData(a, b, 1, 1).data].slice(0, 3).map(v => Math.round(v / 10)))]`);
  assert.deepEqual(
    await at(a, [
      [5, 20],
      [50, 20],
    ]),
    [
      [60, 40],
      [26, 26, 26],
      [25, 0, 0],
    ],
  );
  assert.deepEqual(
    await at(b, [
      [5, 5],
      [1590, 420],
    ]),
    [
      [1600, 427],
      [0, 0, 25],
      [0, 0, 25],
    ],
  );
});

test('a photo that is cut is refused, large or not; a thin line on nothing is a drawing', { skip }, async () => {
  const d = await plant('Coupée');
  await visit(`${site}/#d=${d.id}`, '#photo');
  const said =
    await page(`const put = async b => { const t = new DataTransfer(); t.items.add(new File([b], 'x')); q('#photo').files = t.files; q('#toast').textContent = ''; q('#photo').dispatchEvent(new Event('change', { bubbles: true })); await until(() => q('#toast').textContent || q('[role=alert]')?.textContent); return q('#toast').textContent + (q('[role=alert]')?.textContent ?? ''); };
    const out = []; for (const [w, h] of [[2000, 1000], [9000, 4000]]) { const c = new OffscreenCanvas(w, h), x = c.getContext('2d'); for (let i = 0; i < 400; i++) { x.fillStyle = 'hsl(' + i * 7 + ' 80% 50%)'; x.fillRect((i * 97) % w, (i * 61) % h, 300, 300); } const b = await c.convertToBlob({ type: 'image/jpeg' }); out.push(await put(b.slice(0, b.size / 2))); }
    const c = new OffscreenCanvas(1600, 1600), x = c.getContext('2d'); x.fillRect(801, 0, 1, 1600); const line = await c.convertToBlob({ type: 'image/png' }); const t = new DataTransfer(); t.items.add(new File([line], 'x.png')); q('#photo').files = t.files; q('#photo').dispatchEvent(new Event('change', { bubbles: true })); await until(() => q('#big img[src*="/photos/"]')); return out`);
  for (const s of said) assert.match(s, /ne s'ouvre pas/);
  assert.equal((await photos('Coupée')).length, 1);
});

test('a canvas that a device leaves empty is no photo; an image transparent all over is one, white', { skip }, async () => {
  const d = await plant('Vide');
  await visit(`${site}/#d=${d.id}`, '#photo');
  const said =
    await page(`const make = async (w, fill, type) => { const c = new OffscreenCanvas(w, w), x = c.getContext('2d'); if (fill) x.fillRect(0, 0, w, w); return new File([await c.convertToBlob({ type })], 'x'); }, give = f => { const t = new DataTransfer(); t.items.add(f); q('#photo').files = t.files; q('#photo').dispatchEvent(new Event('change', { bubbles: true })); };
    const files = [await make(200, true, 'image/jpeg'), await make(200, true, 'image/png')], clear = await make(200, false, 'image/png');
    // Nothing is drawn on what is larger than a stamp.
    const P = CanvasRenderingContext2D.prototype, draw = P.drawImage, out = []; P.drawImage = function (...a) { if (this.canvas.width <= 64) draw.apply(this, a); };
    for (const f of files) { q('#toast').textContent = ''; for (const e of document.querySelectorAll('[role=alert]')) e.textContent = ''; give(f); out.push(await until(() => q('#toast').textContent || q('[role=alert]')?.textContent)); }
    P.drawImage = draw; give(clear); await until(() => q('#big img[src*="/photos/"]')); return out`);
  for (const s of said) assert.match(s, /ne s'ouvre pas/);
  assert.equal((await photos('Vide')).length, 1);
});

test('turned as the camera says', { skip }, async () => {
  const d = await plant('Tournée');
  await visit(`${site}/#d=${d.id}`, '#photo');
  await page(`const c = new OffscreenCanvas(80, 40), x = c.getContext('2d'); x.fillStyle = '#f00'; x.fillRect(0, 0, 40, 40); x.fillStyle = '#00f'; x.fillRect(40, 0, 40, 40);
    const b = new Uint8Array(await (await c.convertToBlob({ type: 'image/jpeg' })).arrayBuffer()), exif = [0xff, 0xe1, 0, 34, 69, 120, 105, 102, 0, 0, 77, 77, 0, 42, 0, 0, 0, 8, 0, 1, 1, 18, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0];
    const t = new DataTransfer(); t.items.add(new File([b.subarray(0, 2), new Uint8Array(exif), b.subarray(2)], 'x.jpg')); q('#photo').files = t.files; q('#photo').dispatchEvent(new Event('change', { bubbles: true })); await until(() => q('#big img[src*="/photos/"]'))`);
  const [p] = await photos('Tournée');
  const r = await page(
    `${BYTES} const i = await createImageBitmap(new Blob([bytes('${b64(await kept(p))}')])), c = new OffscreenCanvas(40, 80), y = c.getContext('2d'); y.drawImage(i, 0, 0); return [i.width, i.height, y.getImageData(20, 10, 1, 1).data[0] > 200, y.getImageData(20, 70, 1, 1).data[2] > 200]`,
  );
  assert.deepEqual(r, [40, 80, true, true]);
});

test('the photo of a page is made lighter too; one far too heavy is said to be', { skip }, async () => {
  assert.ok(web.length > 1_800_000);
  const link = async path => {
    await visit(`${site}/?${path}#import&url=${encodeURIComponent('https://photos.exemple.com/' + path)}`, '#foundForm');
    await page("q('#foundForm .btn').click(); await until(() => q('#done'))");
    return page("return q('#toast').textContent");
  };
  // Both buttons, one after the other: one dream.
  await visit(`${site}/?twice#import&url=${encodeURIComponent('https://photos.exemple.com/page')}`, '#foundForm');
  await page(
    "const [a, b] = q('#foundForm').querySelectorAll('.row .btn'); a.click(); await until(() => q('#foundForm').inert); await until(() => q('#done'))",
  );
  assert.equal((await call('GET', '/list')).dreams.filter(d => d.title === 'Un kayak').length, 1);
  const [p] = await photos('Un kayak');
  const b = await kept(p);
  assert.ok(b.length < 1_000_000 && b[0] === 0xff);
  assert.match(await link('lourde'), /trop lourde/);
  assert.deepEqual(await photos('Trop lourde'), []);
});
