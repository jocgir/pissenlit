// A GIF too heavy made a short video after its first picture (src/ui/lighter.ts, shared/movie.ts), in a Chrome without a window:
// read as the browser reads it, picture by picture; light, moving where a GIF would, still where it would be; a plain photo for
// pages from before; what is slipped into one refused; and nothing seen by the server in a locked category.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import './keys.mjs';
import { cdp, page, PNG, skip, sleep, startChrome, stopChrome, visit } from './chrome.mjs';
import { nothingOf } from './nothing.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { gif, gifOf, heavy } from './gifs.mjs';
import { LIMITS, UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { jpegEnd, readMovie, readSettings, trimmed } from '../shared/movie.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden, openMine, readGardens } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';
const none = { get: () => 0, set: () => {} };
const b64 = b => Buffer.from(b).toString('base64');
const HEAVY = heavy();
let app, site, chunk, film;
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
const find = async id => (await wire.call('GET', '/list')).dreams.find(d => d.id === id);
const kept = async p => send('GET', p.url.replace('/api', ''));
const plant = async (title, photos = []) => {
  let d = await wire.call('POST', '/dreams', { title, category: 'travel', since: UNKNOWN });
  for (const p of photos) d = JSON.parse(Buffer.from(await wire.bytes(`/dreams/${d.id}/photo/dream`, p)).toString());
  return d;
};
/** How many different pictures the middle of an element shows, looked at ten times. */
async function looks(on) {
  const at = await page(
    `const r = q(${JSON.stringify(on)}).getBoundingClientRect(); return { x: r.x + scrollX + r.width / 2, y: r.y + scrollY + r.height / 2 }`,
  );
  const seen = new Set();
  for (let i = 0; i < 10; i++) {
    seen.add((await cdp('Page.captureScreenshot', { clip: { x: at.x - 4, y: at.y - 4, width: 8, height: 8, scale: 1 } })).data);
    await sleep(60);
  }
  return seen.size;
}
async function moves(on) {
  await page(`await until(() => q(${JSON.stringify(on)}).parentElement.querySelector('.film.on'))`);
  assert.ok((await looks(on)) > 1, `${on} moves`);
}
async function stays(on) {
  await page(
    `await until(() => q(${JSON.stringify(on)}).naturalWidth > 1 && !q(${JSON.stringify(on)}).parentElement.querySelector('.film'))`,
  );
  await sleep(150);
  assert.equal(await looks(on), 1, `${on} is still`);
}
const media = reduce =>
  cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduce ? 'reduce' : '' }] });
const BIG = '#big li:not([inert]) img';
const choose = (input, ...files) =>
  `{ const t = new DataTransfer(); for (const [n, type, b] of ${JSON.stringify(files)}) t.items.add(new File([Uint8Array.from(atob(b), c => c.charCodeAt(0))], n, { type }));
    q('${input}').files = t.files; q('${input}').dispatchEvent(new Event('change', { bubbles: true })); }`;
/** Runs in the page, with the module of the page itself. */
const make = async b =>
  Buffer.from(
    await page(`const { lighter } = await import('${chunk}'); const out = await lighter(Uint8Array.from(atob('${b64(b)}'), c => c.charCodeAt(0)));
      let s = ''; for (const x of out) s += String.fromCharCode(x); return btoa(s)`),
    'base64',
  );

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(['jules'], '');
  site = app.base.replace('127.0.0.1', 'localhost');
  chunk = '/chunks/' + readdirSync(new URL('../public/chunks/', import.meta.url)).find(f => f.startsWith('lighter-'));
  await wire.call('GET', '/list');
  await createGarden(wire, none, PASS, newCode());
  await startChrome(site, 't-jules');
  await visit(site + '/', 'main');
  film = await make(HEAVY);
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

test('each picture is read as the browser reads it', { skip }, async () => {
  await visit(site + '/', 'main');
  const noise = (x, y, n) => (x * 31 + y * 17 * (n + 1) + ((x * y) >> 2)) & 255,
    spot = more => ({ x: 9, y: 5, w: 22, h: 19, at: (x, y) => ((x + y) % 3 ? 40 + x : 7), clear: 7, ...more });
  const made = {
    whole: gifOf(61, 47, [{ at: noise }, { at: noise, time: 3 }, { at: noise, rows: true, time: 250 }]),
    long: gifOf(300, 200, [{ at: noise }, { at: (x, y) => (x >> 5) + (y >> 5) }]),
    parts: gifOf(61, 47, [{ at: noise }, spot(), spot({ x: 30, own: true }), spot({ y: 20, rows: true })]),
    back: gifOf(61, 47, [{ at: noise, after: 1 }, spot({ after: 3 }), spot({ x: 33, after: 3 }), spot({ y: 25 })]),
    wiped: gifOf(61, 47, [{ at: noise, after: 1 }, spot({ after: 2 }), spot({ x: 33, after: 2, own: true }), spot({ y: 25 })]),
  };
  for (const [name, b] of Object.entries(made)) {
    const r = await page(`const { pictures } = await import('${chunk}'); const b = Uint8Array.from(atob('${b64(b)}'), c => c.charCodeAt(0));
      const d = new ImageDecoder({ data: b, type: 'image/gif' }); await d.tracks.ready; const out = []; let n = 0;
      for (const p of pictures(b)) {
        const { image } = await d.decode({ frameIndex: n++ }), c = new OffscreenCanvas(image.displayWidth, image.displayHeight), x = c.getContext('2d');
        x.drawImage(image, 0, 0); const want = x.getImageData(0, 0, c.width, c.height).data; let bad = 0;
        for (let i = 0; i < want.length; i += 4) if (want[i + 3] !== p.rgba[i + 3] || (want[i + 3] && [0, 1, 2].some(k => want[i + k] !== p.rgba[i + k]))) bad++;
        out.push([bad, image.duration / 10000 === p.time]); image.close(); }
      return { out, all: d.tracks.selectedTrack.frameCount }`);
    assert.equal(r.out.length, r.all, name);
    for (const [i, x] of r.out.entries()) assert.deepEqual(x, [0, true], `${name}, picture ${i}`);
  }
});

test('light, as long as it was, and a photo for what only knows photos', { skip }, async () => {
  assert.ok(HEAVY.length > 1_500_000 && film.length <= LIMITS.photoBytes, `${HEAVY.length} → ${film.length}`);
  const m = readMovie(film);
  assert.deepEqual([m.width, m.height, m.frames, m.lasts], [320, 240, 24, 2.4]);
  assert.equal(m.at, jpegEnd(film));
  const r =
    await page(`const b = Uint8Array.from(atob('${b64(film)}'), c => c.charCodeAt(0)); const i = await createImageBitmap(new Blob([b]));
    const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(new Blob([b.subarray(${m.at})], { type: 'video/mp4' })); await v.play();
    return [i.width, i.height, v.videoWidth, v.videoHeight, v.duration]`);
  assert.deepEqual(r, [320, 240, 320, 240, 2.4]);
});

test('what is not exactly ours is no video: the photo alone is kept', { skip }, async () => {
  const at = jpegEnd(film),
    photo = film.subarray(0, at),
    video = film.subarray(at);
  const inside = (words, f) => {
    const b = Buffer.from(film);
    f(b, b.indexOf(words, at, 'latin1'));
    return b;
  };
  const box = (type, body) => {
    const b = Buffer.alloc(8 + body.length);
    b.writeUInt32BE(b.length);
    b.write(type, 4, 'latin1');
    b.set(body, 8);
    return b;
  };
  /** One more box in these ones, their sizes and the place of the pictures set right. */
  const grown = (parents, extra) => {
    const end = film.indexOf('mdat', at, 'latin1') - 4,
      b = Buffer.concat([film.subarray(0, end), extra, film.subarray(end)]);
    for (const p of parents) {
      const i = b.indexOf(p, at, 'latin1') - 4;
      b.writeUInt32BE(b.readUInt32BE(i) + extra.length, i);
    }
    const s = b.indexOf('stco', at, 'latin1') + 12;
    b.writeUInt32BE(b.readUInt32BE(s) + extra.length, s);
    return b;
  };
  const words = Buffer.from('chez Fanny');
  const bad = {
    'words after it': Buffer.concat([film, words]),
    'a box more': Buffer.concat([film, box('free', words)]),
    'words in it': grown(['moov'], box('udta', words)),
    'a second track': grown(['moov'], box('trak', words)),
    'a sound track': inside('vide', (b, i) => b.write('soun', i, 'latin1')),
    'another kind of picture': inside('avc1\0\0\0\0', (b, i) => b.write('hvc1', i, 'latin1')),
    'a name': inside('vide', (b, i) => (b[i + 16] = 65)),
    cut: film.subarray(0, film.length - 9),
    'pictures it does not say': inside('stsz', (b, i) => b.writeUInt32BE(23, i + 12)),
    'far too many': inside('stsz', (b, i) => b.writeUInt32BE(0xffffffff, i + 12)),
    'a size beyond': inside('moov', (b, i) => b.writeUInt32BE(0xfffffff0, i - 4)),
    'an empty size': inside('moov', (b, i) => b.writeUInt32BE(0, i - 4)),
    elsewhere: inside('stco', (b, i) => b.writeUInt32BE(8, i + 12)),
    'words among the pictures': inside('mdat', (b, i) => (b[i + 8] = 6)),
    'too long': inside('mdhd', (b, i) => b.writeUInt32BE(1, i + 16)),
    'settings that are words': inside('avcC', (b, i) => b.write('chez Fanny', i + 14, 'latin1')),
    'settings of another size': inside('avc1\0\0\0\0', (b, i) => b.writeUInt16BE(322, i + 28)),
    'a first picture drawn from another': inside('stss', (b, i) => b.writeUInt32BE(2, i + 12)),
    huge: inside('avc1\0\0\0\0', (b, i) => b.writeUInt16BE(9000, i + 28)),
  };
  assert.ok(readMovie(film));
  assert.equal(readMovie(video), null, 'a video alone');
  assert.equal(readMovie(photo), null);
  const d = await plant('Piégés');
  for (const [why, b] of Object.entries(bad)) {
    assert.equal(readMovie(b), null, why);
    assert.deepEqual(Buffer.from(trimmed(b)), Buffer.from(photo), why);
  }
  for (const why of ['words in it', 'a sound track', 'a box more', 'cut']) {
    const is = JSON.parse(Buffer.from(await wire.bytes(`/dreams/${d.id}/photo/dream`, bad[why])).toString()).photos.at(-1);
    assert.doesNotMatch(is.url, /film/, why);
    assert.deepEqual(Buffer.from(await kept(is)), Buffer.from(photo), why);
  }
  assert.equal((await ask('PUT', `/dreams/${d.id}/photo/dream`, video)).status, 415);
  // Any byte changed: read or not, never an error, and never for ever.
  for (let i = 0; i < 4000; i++) {
    const b = Buffer.from(film);
    b[at + ((i * 7919) % Math.min(video.length, 1200))] = (i * 31) & 255;
    readMovie(b);
  }
});

test('GIFs made to harm are given up, quickly', { skip }, async () => {
  await visit(site + '/', 'main');
  const size = (b, w, h) => {
    const c = Buffer.from(b);
    c.writeUInt16LE(w, 6);
    c.writeUInt16LE(h, 8);
    return c;
  };
  const small = gifOf(40, 30, [{ at: x => x }, { at: x => x + 9 }]);
  const frame = small.indexOf(Buffer.from([0x2c, 0, 0, 0, 0, 40, 0, 30, 0])),
    giant = Buffer.from(small);
  giant.writeUInt16LE(65535, frame + 5);
  giant.writeUInt16LE(65535, frame + 7);
  const many = gif({ frames: LIMITS.heavyFrames + 1, w: 1, h: 1 });
  for (const [why, b] of Object.entries({
    'a huge screen': size(small, 65535, 65535),
    'a frame larger than its screen': giant,
    'too many': many,
    cut: small.subarray(0, small.length - 60),
    'one frame': gifOf(40, 30, [{ at: x => x }]),
    'no size': size(small, 0, 0),
  })) {
    const r = await page(`const { lighter } = await import('${chunk}'); const t = performance.now();
      return [await lighter(Uint8Array.from(atob('${b64(b)}'), c => c.charCodeAt(0))).then(() => 'made', e => e.constructor.name.length && 'given up'), performance.now() - t]`);
    assert.equal(r[0], 'given up', why);
    assert.ok(r[1] < 3000, `${why}: ${r[1]} ms`);
  }
});

test('chosen, it is made light by itself and moves on the page, large and on the tiles; its marks stay still', { skip }, async () => {
  const d = await plant('Lourd');
  await visit(`${site}/#d=${d.id}`, '#photo');
  await page(`window.asks = 0; window.confirm = () => { asks++; return false; }; ${choose('#photo', ['a.gif', 'image/gif', b64(HEAVY)], ['b.png', 'image/png', b64(PNG)])}
    await until(() => document.querySelectorAll('[data-show] img').length === 2); if (asks) throw new Error('asked')`);
  const { photos } = await find(d.id);
  assert.deepEqual(
    photos.map(p => p.url.endsWith('?film')),
    [true, false],
  );
  const r = await ask('GET', photos[0].url.replace('/api', ''));
  assert.match(r.headers.get('content-type'), /^image\/jpeg/);
  assert.ok(readMovie(new Uint8Array(await r.arrayBuffer())));
  await moves(BIG);
  await stays('[data-show="0"] img');
  await page("q('[data-open]').click(); await until(() => q('.viewer li img')?.naturalWidth)");
  await moves('.viewer li img');
  await page("q('.viewer .close').click(); q('#arrange summary').click(); q('#arrange li img').scrollIntoView({ block: 'center' })");
  await stays('#arrange li img');
  const alone = await wire.call('POST', '/dreams', { title: 'Seul', category: 'joy', since: UNKNOWN });
  await wire.bytes(`/dreams/${alone.id}/photo/dream`, film);
  await visit(`${site}/?tiles`, '.tile');
  await page("const i = await until(() => q('.tile img[src$=\"?film\"]')); i.id = 'one'; i.scrollIntoView({ block: 'center' })");
  await moves('#one');
  await page("window.scrollTo(0, 0); q('#one').closest('.tile').style.marginTop = '3000px'; await until(() => !q('.film'))");
});

test('still when paused, with less motion, or where the device lets no video start', { skip }, async () => {
  const d = await plant('Deux', [film, PNG]);
  await visit(`${site}/?a#d=${d.id}`, '[data-play] svg');
  await moves(BIG);
  await page("q('[data-play]').click()");
  await stays(BIG);
  await page("q('[data-play]').click()");
  await moves(BIG);
  // Alone, so that no other photo takes its place meanwhile.
  const alone = await plant('Économie', [film]);
  await visit(`${site}/?m#d=${alone.id}`, BIG);
  await moves(BIG);
  await media(true);
  await stays(BIG);
  await media(false);
  await moves(BIG);
  // Low Power Mode, as an iPhone answers; touched, it is tried once more.
  await visit(`${site}/?b`, 'main');
  await page(`window.tries = 0; const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function () { tries++; return window.low === false ? play.call(this) : Promise.reject(new DOMException('no', 'NotAllowedError')); };
    await go('d=${alone.id}', '${BIG}'); await until(() => tries === 1); await wait(400); if (tries !== 1) throw new Error('tried ' + tries)`);
  await stays(BIG);
  await page("low = false; document.body.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))");
  await moves(BIG);
});

test('photos follow one another as ever, with it among them', { skip }, async () => {
  const d = await plant('Suite', [film, PNG]);
  await visit(`${site}/?slow#d=${d.id}`, BIG);
  await page("const at = () => +q('[data-at]').textContent.split(' ')[0]; await until(() => at() === 2); await until(() => at() === 1)");
  await moves(BIG);
  assert.equal(await page("return document.querySelectorAll('.film').length"), 1);
});

test('given up, it asks for a still one, as before; the page says what it does', { skip }, async () => {
  const d = await plant('Annulé');
  await visit(`${site}/#d=${d.id}`, '#photo');
  const r =
    await page(`const flush = VideoEncoder.prototype.flush; VideoEncoder.prototype.flush = function () { return new Promise(() => {}); };
    const encode = VideoEncoder.prototype.encode; VideoEncoder.prototype.encode = function (...a) { encode.apply(this, a); const t = performance.now(); while (performance.now() - t < 60); };
    window.confirm = m => { window.said = m; return true; }; ${choose('#photo', ['a.gif', 'image/gif', b64(HEAVY)])}
    const g = await until(() => q('dialog[open] progress') && q('dialog[open]')); await until(() => q('progress').value > 0); const text = g.textContent, box = [g.scrollWidth <= g.clientWidth, g.querySelector('button').offsetHeight >= 44];
    g.querySelector('button').click(); await until(() => window.said); await until(() => q('#big img[src*="/photos/"]')); return { text, box, said, left: document.querySelectorAll('dialog').length }`);
  assert.match(r.text, /Allègement/);
  assert.deepEqual(r.box, [true, true]);
  assert.match(r.said, /image fixe/);
  assert.equal(r.left, 0);
  assert.doesNotMatch((await find(d.id)).photos[0].url, /film|gif/);
});

test('for a link too: shown moving, and planted so, once', { skip }, async () => {
  await visit(`${site}/#import&url=${encodeURIComponent('http://127.0.0.1:1/voyages/kayak.html')}`, '#foundForm');
  await page(
    `${choose('#other', ['a.gif', 'image/gif', b64(HEAVY)])} await until(() => q('#shot img').src.startsWith('blob:')); q('#shot').scrollIntoView()`,
  );
  await moves('#shot img');
  await page("type('#title', 'Un lien'); q('#foundForm .btn').click(); await until(() => q('#done'))");
  await moves(BIG);
});

test('in a locked category: made in the page, encrypted, moving once opened, gone when it closes; taken out, the same', {
  skip,
}, async () => {
  await visit(`${site}/#c=garden`, '#gPass');
  const sent =
    await page(`window.sent = []; const f = fetch; window.fetch = (u, o) => { if (o?.body && /photo|garden/.test(u)) sent.push(o.body); return f(u, o); };
    q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('#gNotes')); await go('new&c=garden', '#file');
    type('#title', 'Secret'); ${choose('#file', ['a.gif', 'image/gif', b64(HEAVY)])} save(); await until(() => q('#done')); await until(() => q('${BIG}').src.startsWith('blob:'));
    return Promise.all(sent.map(async b => typeof b === 'string' ? b : [btoa(Array.from(new Uint8Array(await new Response(b).arrayBuffer()), x => String.fromCharCode(x)).join(''))]))`);
  assert.ok(sent.some(b => typeof b === 'string') && sent.some(b => typeof b !== 'string'), 'the entry and its photo');
  // How a film, a GIF and a JPEG begin, and the title. Four letters of them would be spelled by chance.
  nothingOf(
    ['ftypisom', 'GIF89a', 'JFIF\0', 'Secret'],
    sent.map(b => (typeof b === 'string' ? b : Buffer.from(b[0], 'base64'))),
    'sent',
  );
  await moves(BIG);
  const mine = await openMine(wire, none, (await readGardens(wire)).mine, { passphrase: PASS });
  const e = [...mine.entries.values()].find(x => x.content.title === 'Secret');
  const bytes = Buffer.from(await mine.photo(e.content.photos[0]));
  assert.ok(readMovie(bytes));
  for (const begins of ['ftypisom', 'JFIF\0']) assert.ok(bytes.includes(begins), 'what was looked for is in it, once opened');
  await visit(`${site}/?again#c=garden`, '#gPass');
  const left = await page(`window.made = []; window.ended = []; const { createObjectURL: c, revokeObjectURL: r } = URL;
    URL.createObjectURL = b => { const u = c.call(URL, b); made.push([u, b.type]); return u; }; URL.revokeObjectURL = u => { ended.push(u); r.call(URL, u); };
    q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('#gNotes')); (await until(() => entry('Secret'))).click(); await until(() => q('.film.on'));
    q('[data-shut]').click(); await until(() => q('#gPass')); await wait(300);
    return { types: [...new Set(made.map(m => m[1]))].sort(), open: made.filter(m => !ended.includes(m[0])).length, videos: document.querySelectorAll('video').length }`);
  assert.deepEqual(left, { types: ['image/jpeg', 'video/mp4'], open: 0, videos: 0 });
  await visit(`${site}/?out#c=garden`, '#gPass');
  await page(`q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('#gNotes')); (await until(() => entry('Secret'))).click(); await toForm();
    await until(() => q('#category')); window.confirm = () => true; q('#category').value = 'travel'; for (const x of ['input', 'change']) q('#category').dispatchEvent(new Event(x, { bubbles: true })); save();
    await until(() => q('#big img[src*="/photos/"]'))`);
  const d = (await wire.call('GET', '/list')).dreams.find(x => x.title === 'Secret');
  assert.match(d.photos[0].url, /\?film$/);
  assert.deepEqual(Buffer.from(await kept(d.photos[0])), bytes);
});

test('its colours are those of the GIF, and are named in it', { skip }, async () => {
  const bands = gifOf(
      320,
      240,
      Array.from({ length: 6 }, () => ({ at: x => (x >> 5) * 23 })),
    ),
    b = await make(bands),
    colours = b.indexOf('nclx', jpegEnd(b), 'latin1');
  assert.deepEqual([...b.subarray(colours + 4, colours + 11)], [0, 1, 0, 13, 0, 1, 0x80]);
  const off =
    await page(`const bytes = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)), px = async s => { const c = new OffscreenCanvas(320, 240), x = c.getContext('2d'); x.drawImage(s, 0, 0); return x.getImageData(0, 0, 320, 240).data; };
    const v = document.createElement('video'); v.muted = true; v.src = URL.createObjectURL(new Blob([bytes('${b64(b)}').subarray(${jpegEnd(b)})], { type: 'video/mp4' })); await v.play(); await wait(200);
    const a = await px(await createImageBitmap(new Blob([bytes('${b64(bands)}')]))), d = await px(v);
    let most = 0; for (let k = 0; k < 10; k++) for (let c = 0; c < 3; c++) { const i = (120 * 320 + k * 32 + 16) * 4 + c; most = Math.max(most, Math.abs(a[i] - d[i])); } return most`);
  assert.ok(off <= 8, `off by ${off}`);
});

test('Safari does not name them in the pictures: they are, in the same bytes', () => {
  /** High, 16 by 16; what it says of its colours. */
  const settings = colour => {
    const bits =
      '011001000000000000010110' + // high, its level
      '1' +
      '010' +
      '1' +
      '1' +
      '0' +
      '0' + // its number, 4:2:0, eight bits
      '1' +
      '011' +
      '010' +
      '0' +
      '1' +
      '1' +
      '1' +
      '0' +
      '0' + // the order, one picture kept, 16 by 16, whole
      '1' +
      '0' +
      '0' +
      '1' +
      '101' +
      '1' +
      '1' + // no shape, video, all of the range
      colour.map(c => c.toString(2).padStart(8, '0')).join('') +
      '0000001';
    const sps = [
      0x67,
      ...bits
        .padEnd(Math.ceil(bits.length / 8) * 8, '0')
        .match(/.{8}/g)
        .map(b => Number.parseInt(b, 2)),
    ];
    return Buffer.from([1, 0x64, 0, 0x16, 0xff, 0xe1, 0, sps.length, ...sps, 1, 0, 4, 0x68, 0xee, 0x3c, 0xb0, 0xfd, 0xf8, 0xf8, 0]);
  };
  const none = settings([2, 2, 2]),
    r = readSettings(none);
  assert.deepEqual([r?.width, r?.height], [16, 16]);
  assert.deepEqual(Buffer.from(r.named), settings([1, 13, 1]));
  assert.deepEqual(Buffer.from(readSettings(settings([9, 16, 9])).named), settings([9, 16, 9]), 'told, they stay');
  assert.equal(readSettings(Buffer.concat([none, Buffer.from('chez')])), null);
  // As Safari's engine really wrote them, for 720 by 480.
  const real = readSettings(Buffer.from('01640016ffe1000f27640016ac56702d0f69b81010101001000428ee3cb0fdf8f800', 'hex'));
  assert.deepEqual([real?.width, real?.height], [720, 480]);
  assert.equal(Buffer.from(real.named).toString('hex'), '01640016ffe1000f27640016ac56702d0f69b80868081001000428ee3cb0fdf8f800');
  for (let i = 0; i < none.length - 4; i++) assert.equal(readSettings(none.subarray(0, i)), null);
});

test('an encoder that stops answering is left at once when one cancels; a GIF not read to its end is not cut short', { skip }, async () => {
  await visit(site + '/', 'main');
  const r =
    await page(`const { lighter } = await import('${chunk}'); const b = Uint8Array.from(atob('${b64(HEAVY)}'), c => c.charCodeAt(0)), out = [], P = VideoEncoder.prototype, own = Object.getOwnPropertyDescriptor(P, 'encodeQueueSize');
    for (const how of ['queue', 'end']) {
      if (how === 'queue') Object.defineProperty(P, 'encodeQueueSize', { configurable: true, get: () => 9 });
      else { Object.defineProperty(P, 'encodeQueueSize', own); P.flush = () => new Promise(() => {}); }
      const stop = new AbortController(); let t = 0; setTimeout(() => { t = performance.now(); stop.abort(); }, 1500);
      await lighter(b, stop.signal).catch(() => {}); out.push(t > 0 && performance.now() - t < 300);
    }
    return out`);
  assert.deepEqual(r, [true, true]);
  const out = gifOf(40, 30, [{ at: x => x }, { at: x => x + 9 }, { at: x => x, w: 30, x: 11 }, { at: x => x }]);
  await visit(site + '/?whole', 'main');
  assert.equal(
    await page(
      `const { lighter } = await import('${chunk}'); return lighter(Uint8Array.from(atob('${b64(out)}'), c => c.charCodeAt(0))).then(() => 'made', () => 'given up')`,
    ),
    'given up',
  );
});

test('a locked category closed while one is made: it stops, and nothing is asked nor sent', { skip }, async () => {
  await visit(`${site}/?shut#c=garden`, '#gPass');
  const r =
    await page(`q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('#gNotes')); await go('new&c=garden', '#file');
    VideoEncoder.isConfigSupported = c => new Promise(r => setTimeout(() => r({ supported: true, config: c }), 1500)); window.asks = 0; window.confirm = () => { asks++; return true; };
    type('#title', 'Fermé'); ${choose('#file', ['a.gif', 'image/gif', b64(HEAVY)], ['b.gif', 'image/gif', b64(HEAVY)])} save(); await until(() => q('dialog[open] progress'));
    window.puts = 0; const f = fetch; window.fetch = (u, o) => { if (o?.method === 'PUT') puts++; return f(u, o); };
    dispatchEvent(new Event('pagehide')); await until(() => !q('progress')); await wait(2500); return [asks, puts, document.querySelectorAll('dialog progress').length]`);
  assert.deepEqual(r, [0, 0, 0]);
});

test('what it says, in every language, on a phone', { skip }, async () => {
  const said = new Set(),
    langs = readdirSync(new URL('../locales/ui/', import.meta.url)).map(f => f.replace('.json', '')),
    d = await plant('Langues');
  for (const lang of langs) {
    await cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
    await visit(`${site}/?${lang}#d=${d.id}`, '#photo');
    const [text, fits] =
      await page(`VideoEncoder.isConfigSupported = () => new Promise(() => {}); ${choose('#photo', ['a.gif', 'image/gif', b64(HEAVY)])}
      const g = await until(() => q('dialog[open] progress') && q('dialog[open]')); return [g.textContent, g.scrollWidth <= g.clientWidth]`);
    assert.ok(fits, lang);
    said.add(text);
    if (process.env.SHOTS && lang === 'fr')
      writeFileSync(`${process.env.SHOTS}/lighter.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
  }
  assert.equal(said.size, langs.length);
});
