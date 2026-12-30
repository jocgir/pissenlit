// A dream's photos following one another on its page, in a Chrome without a window whose clock is hurried: in order and round
// again, until the reader takes over; what makes them wait; nothing asked for before its turn; the same on a list seen by
// another, by its secret link and in a locked category, which takes them away as it closes.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import './keys.mjs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';
let app, site, trip, done, single, entry;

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
};
const call = wire.call;
/** A photo of one colour, wide or tall. */
const photo = async (hue, w, h) =>
  Buffer.from(
    await page(`const c = document.createElement('canvas'); c.width = ${w}; c.height = ${h}; const x = c.getContext('2d');
      x.fillStyle = 'hsl(${hue} 70% 50%)'; x.fillRect(0, 0, ${w}, ${h}); return c.toDataURL('image/jpeg').split(',')[1]`),
    'base64',
  );
const dream = async (title, photos, kind = 'dream', more = {}) => {
  let d = more.id ? more : await call('POST', '/dreams', { title, category: 'travel', since: { kind: 'unknown', at: null, about: null } });
  for (const p of photos) d = JSON.parse(Buffer.from(await wire.bytes(`/dreams/${d.id}/photo/${kind}`, p)).toString());
  return d;
};

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(
    ['jules', 'fanny'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW);`,
  );
  site = app.base.replace('127.0.0.1', 'localhost');
  await startChrome(site, 't-jules');
  const [a, b, c, d] = [await photo(10, 400, 300), await photo(120, 300, 500), await photo(220, 500, 200), await photo(300, 400, 400)];
  trip = await dream('Islande', [a, b, c, d]);
  await call('PUT', `/dreams/${trip.id}/photos/${trip.photos[1].id}`, {
    author: 'Ana Ruiz, dont le nom est assez long pour passer sur une deuxième ligne',
    license: 'CC BY 4.0',
    source: 'https://exemple.test/original',
  });
  single = await dream('Seule', [a]);
  done = await dream('Fait', [a, b]);
  await call('PUT', `/dreams/${done.id}`, { status: 'done', doneOn: '2026-01-02' });
  done = await dream('', [c, d], 'memory', done);
  const g = await createGarden(wire, { get: () => 0, set: () => {} }, PASS, newCode());
  entry = await g.save(
    null,
    0,
    {
      title: 'Secret',
      text: '',
      since: { kind: 'unknown', at: null, about: null },
      status: 'someday',
      created: '2026-01-02T03:04:05.000Z',
    },
    [a, b, c].map(x => new Uint8Array(x)),
  );
  // The page's clock: each look of the slideshow (TICK) comes 25 times sooner, and a turn (DURATION) 9 times.
  await cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `{ const later = window.setTimeout; window.ticks = 0; window.setTimeout = (f, ms, ...x) => { if (ms === 250) ticks++; return later(f, ms === 250 ? 10 : ms, ...x); };
      const move = Element.prototype.animate; window.rolls = 0;
      window.stays = []; let landed;
      Element.prototype.animate = function (f, o) {
        if (o.duration !== 900) return move.call(this, f, o);
        // Two faces turn: the looks (TICK) since the last turn ended are counted once.
        if (++window.rolls % 2 && landed !== undefined) stays.push(ticks - landed);
        const a = move.call(this, f, { ...o, duration: window.slowly ? 3000 : 100 });
        a.finished.then(() => (landed = ticks), () => {});
        return a;
      };
      window.at = () => +q('[data-at]').textContent.split(' ')[0];
      /** The photos seen, until so many have come. */
      window.watchFor = async n => { const l = [at()]; await until(() => { if (at() !== l.at(-1)) l.push(at()); return l.length >= n; }); return l; };
      /** Whether nothing changes for longer than a photo stays. */
      window.still = async () => { const a = at(), n = rolls; await wait(700); return at() === a && rolls === n; }; }`,
  });
});
after(async () => {
  await stopChrome();
  app?.stop();
});
const media = reduce =>
  cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduce ? 'reduce' : '' }] });
beforeEach(async () => {
  if (skip) return;
  await media(false);
  await cdp('Storage.clearDataForOrigin', { origin: site, storageTypes: 'local_storage' });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
});
const speed = p => page(`localStorage.setItem('pissenlit-pace', '${p}')`);
const open = (d = trip, more = '') => visit(`${site}/#d=${d.id}${more}`, '#big img');
/** The number of the photo in the frame, by its address. */
const SEEN = "q('#big li:not([inert]) img').src";

test('in order from the main one, round again; the credit, the mark and the height follow', { skip }, async () => {
  await open();
  const r = await page(`
    const look = () => [${SEEN}, q('.credits .on').textContent, [...document.querySelectorAll('[data-show]')].findIndex(b => b.getAttribute('aria-current')), q('main').offsetHeight, q('#big').offsetHeight];
    // Those that come late change the height by themselves, by a pixel.
    await document.fonts.ready;
    const all = []; for (let i = 0, last = 0; i < 5; i++) { await until(() => at() !== last); last = at(); all.push([last, ...look()]); }
    return { all, wide: document.documentElement.scrollWidth, live: q('[data-at]').getAttribute('aria-live'), marks: document.querySelectorAll('[data-show] img').length }`);
  assert.deepEqual(
    r.all.map(x => x[0]),
    [1, 2, 3, 4, 1],
  );
  for (const [n, src, credit, mark] of r.all) {
    assert.ok(src.includes(trip.photos[n - 1].id), src);
    assert.equal(/Ana Ruiz.*CC BY 4\.0/.test(credit), n === 2);
    assert.equal(mark, n - 1);
  }
  assert.equal(new Set(r.all.map(x => x.slice(4).join())).size, 1, 'the page keeps its height');
  assert.deepEqual([r.wide, r.live, r.marks], [375, 'off', 4]);
});

test('only the next photo is asked for ahead, and one that does not load is left out', { skip }, async () => {
  await cdp('Network.enable');
  await cdp('Network.setBlockedURLs', { urls: [`*${trip.photos[1].id}*`] });
  try {
    await open(trip, '&t=1');
    const r = await page(`
      const asked = () => ${JSON.stringify(trip.photos.map(p => p.id))}.map(id => [...document.querySelectorAll('#big [data-open] img')].some(i => i.src.includes(id)));
      q('[data-play]').click(); const first = asked(); q('[data-play]').click(); return { first, seen: await watchFor(4) }`);
    assert.deepEqual(r.first.slice(3), [false], 'not the last one');
    assert.deepEqual(r.seen, [1, 3, 4, 1]);
  } finally {
    await cdp('Network.setBlockedURLs', { urls: [] });
  }
});

test('an arrow, a key, a mark, a swipe: the photo asked for, and it stays; the button starts and stops', { skip }, async () => {
  for (const [how, to] of [
    ['q(\'[data-go="1"]\').click()', 2],
    ["q('#big .ph').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))", 2],
    ['q(\'[data-show="2"]\').click()', 3],
    ["q('[data-strip]').scrollTo({ left: q('[data-strip]').clientWidth, behavior: 'instant' })", 2],
  ]) {
    await open();
    assert.deepEqual(
      await page(`const b = () => q('[data-play]').getAttribute('aria-label'), before = b(); ${how}; await until(() => at() === ${to} && Math.abs(q('[data-strip]').scrollLeft - ${to - 1} * q('[data-strip]').clientWidth) < 2); await wait(100);
        return [await still(), at(), b() !== before, q('[data-at]').getAttribute('aria-live'), Math.round(q('[data-strip]').scrollLeft / q('[data-strip]').clientWidth)]`),
      [true, to, true, 'polite', to - 1],
      how,
    );
  }
  assert.deepEqual(
    await page("q('[data-play]').click(); const l = await watchFor(2); q('[data-play]').click(); return [l, await still()]"),
    [[2, 3], true],
  );
});

test('taken over in the middle of a turn: each photo is back in its place', { skip }, async () => {
  await open();
  const r = await page(`window.slowly = true; await until(() => q('.turning')); q('[data-go="1"]').click(); await wait(600);
    return [at(), !!q('.turning'), [...document.querySelectorAll('#big li')].map(l => [...l.querySelectorAll('img')].map(i => i.src)), await still()]`);
  assert.deepEqual([r[0], r[1], r[3]], [2, false, true]);
  assert.deepEqual(
    r[2].map(l => l.length),
    [1, 1, 1, 1],
  );
  r[2].slice(0, 3).forEach(([src], i) => {
    assert.ok(src.includes(trip.photos[i].id), src);
  });
});

test('they wait while one is seen large, while they are put in order, and while the page is hidden', { skip }, async () => {
  await open();
  const r = await page(`
    q('#big .ph').click(); await until(() => q('.viewer')); const large = await still(); q('.viewer .close').click(); await watchFor(2);
    q('#arrange').open = true; await wait(150); const order = await still(); q('#arrange').open = false; await watchFor(2);
    Object.defineProperty(document, 'hidden', { get: () => window.away, configurable: true }); window.away = true; await wait(150);
    const hidden = await still(); window.away = false; await watchFor(2); return [large, order, hidden]`);
  assert.deepEqual(r, [true, true, true]);
});

test('less motion asked for: nothing moves by itself, and no button to stop it; by hand, all of them', { skip }, async () => {
  await media(true);
  await open();
  assert.deepEqual(
    await page(
      `const s = await still(), hid = q('[data-play]').offsetWidth === 0; q('[data-go="1"]').click(); return [s, hid, at(), rolls]`,
    ),
    [true, true, 2, 0],
  );
});

test('the pace chosen in the settings: at once, on this device; a photo that is late is waited for', { skip }, async () => {
  /** How many looks of the slideshow (TICK, 250 ms) a photo stays. */
  const stays = 'await until(() => stays.length); return stays[0]';
  for (const [pace, seconds] of [
    [null, 4],
    ['fast', 2.5],
    ['slow', 7],
  ]) {
    await visit(site + '/#settings', '#pace input');
    if (pace) await page(`q('#pace [value=${pace}]').click()`);
    assert.equal(await page("return q('#pace :checked').value"), pace ?? 'normal');
    // By a link of the page, not by loading it again.
    const n = await page(`await go('d=${trip.id}', '[data-play]'); ${stays}`);
    assert.ok(Math.abs(n * 0.25 - seconds) <= 0.5, `${pace}: ${n * 0.25} s`);
  }
  await visit(site + '/#settings', '#pace input');
  assert.deepEqual(
    await page(`q('#pace [value=stopped]').click(); await go('d=${trip.id}', '[data-play]'); const s = await still(), hid = q('[data-play]').offsetWidth === 0;
      q('[data-go="1"]').click(); return [s, hid, at(), rolls]`),
    [true, true, 2, 0],
  );
  // Fast, and the next photo not there yet: the one seen stays, whole.
  await speed('fast');
  await visit(site + '/#settings', '#pace input');
  const late = await page(`const real = HTMLImageElement.prototype.decode; let there; const wait1 = new Promise(r => (there = r));
    HTMLImageElement.prototype.decode = async function () { if (this.src.includes('${trip.photos[1].id}')) await wait1; return real.call(this); };
    await go('d=${trip.id}', '[data-play]'); const stayed = await still(), whole = q('#big li:not([inert]) img').naturalWidth > 0; there(); return [stayed, whole, await watchFor(2)]`);
  assert.deepEqual(late, [true, true, [1, 2]]);
});

test('less motion asked for by the device goes first, and the settings say so; in every language, on a phone', { skip }, async () => {
  const said = new Set();
  for (const lang of readdirSync(new URL('../locales/ui/', import.meta.url)).map(f => f.replace('.json', ''))) {
    await cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
    await media(true);
    await visit(`${site}/?${lang}#settings`, '#pace input');
    said.add(await page("return q('#pace').textContent"));
    assert.deepEqual(
      await page(`const cut = [...document.querySelectorAll('#pace *')].filter(e => e.clientWidth && getComputedStyle(e).display !== 'inline' && e.scrollWidth > e.clientWidth + 1).length;
        return [!!q('#paceCalm').offsetHeight, document.documentElement.scrollWidth, cut]`),
      [true, 375, 0],
      lang,
    );
    if (process.env.SHOTS && ['fr', 'ru'].includes(lang)) {
      await page("q('#pace').scrollIntoView({ block: 'center' })");
      writeFileSync(`${process.env.SHOTS}/pace-${lang}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
    }
    await media(false);
    await page("await until(() => !q('#paceCalm').offsetHeight)");
  }
  assert.equal(said.size, 12);
  await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
  await media(true);
  await speed('fast');
  await open(trip, '&t=calm');
  assert.deepEqual(await page("return [await still(), q('[data-play]').offsetWidth]"), [true, 0]);
});

test('one photo: as before, without a mark or a button', { skip }, async () => {
  await open(single);
  assert.deepEqual(
    await page(`await wait(500); return [!!q('.marks, .credits, [data-play], .steps-row'), rolls, !!q('#big img').naturalWidth]`),
    [false, 0, true],
  );
});

test('come true: the photos of the memory among themselves, then those of the dream', { skip }, async () => {
  await open(done);
  const r =
    await page(`const see = async () => { const l = []; for (let i = 0, last = 0; i < 3; i++) { await until(() => at() !== last); last = at(); l.push(${SEEN}); } return l; };
    const memory = await see(), old = q('.marks'); q('#flip').click(); await until(() => q('.marks') && q('.marks') !== old); return [memory, await see()]`);
  for (const [l, photos] of [
    [r[0], done.memoryPhotos],
    [r[1], done.photos],
  ])
    l.forEach((src, i) => {
      assert.ok(src.includes(photos[i % 2].id), src);
    });
});

test('the same on my list as someone sees it, and by its secret link', { skip }, async () => {
  const { link } = await call('PUT', '/list/link', { on: true });
  await call('PUT', `/dreams/${trip.id}`, { audience: 'list' });
  await call('PUT', '/list', { shares: [{ kind: 'member', id: 'm-fanny' }] });
  for (const at of [`as=m-fanny`, `s=${link}`]) {
    await visit(`${site}/#${at}&d=${trip.id}`, '#big img');
    assert.deepEqual(await page('return await watchFor(3)'), [1, 2, 3], at);
  }
});

test('in a locked category too; closing it takes the photo seen and the next one away at once', { skip }, async () => {
  await visit(site + '/#c=garden', '#gPass');
  const r = await page(`
    q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => window.entry('Secret')); window.entry('Secret').click();
    await until(() => q('[data-play]')); const seen = await watchFor(4); window.slowly = true; await until(() => q('.turning'));
    const imgs = [...document.querySelectorAll('#big img')], blobs = imgs.every(i => i.src.startsWith('blob:'));
    q('[data-shut]').click(); const left = imgs.filter(i => i.getAttribute('src')).length, page = document.documentElement.outerHTML.includes('blob:');
    await until(() => q('#gPass')); await wait(300); return { seen, blobs, left, page, after: document.documentElement.outerHTML.includes('blob:') }`);
  assert.ok(entry);
  assert.deepEqual(r, { seen: [1, 2, 3, 1], blobs: true, left: 0, page: false, after: false });
});

test('the pictures of the page, when asked for', { skip: skip || !process.env.SHOTS }, async () => {
  for (const [name, width, height] of [
    ['phone', 375, 667],
    ['desktop', 1280, 900],
  ]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 });
    await open(trip, '&t=' + name);
    await page("await watchFor(2); q('[data-play]').click()");
    writeFileSync(`${process.env.SHOTS}/${name}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
    await page("window.slowly = true; q('[data-play]').click(); await until(() => q('.turning')); await wait(1200)");
    writeFileSync(`${process.env.SHOTS}/${name}-turn.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
  }
});
