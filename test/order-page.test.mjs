// Photos and categories put in order by drag and drop, in a Chrome without a window, with a finger and a mouse: where a thing
// lands, what the gesture leaves alone (the page's scroll, the next dream, a tap), an order that is refused, locked categories,
// the keyboard, and from one list to another.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import './keys.mjs';
import { cdp, page, PNG, skip, sleep, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';
let app, site, dream, other;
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
const size = (width, height) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(['jules'], '');
  site = app.base.replace('127.0.0.1', 'localhost');
  await call('GET', '/list');
  dream = (await call('POST', '/dreams', { title: 'Un phare', category: 'travel', since: { kind: 'year', at: '2001', about: null } })).id;
  other = (await call('POST', '/dreams', { title: 'Une dune', category: 'travel', since: { kind: 'year', at: '2002', about: null } })).id;
  for (let i = 0; i < 5; i++) await wire.bytes(`/dreams/${dream}/photo/dream`, PNG);
  const g = await createGarden(wire, { get: () => 0, set: () => {} }, PASS, newCode());
  await g.save(null, 0, { title: 'Secret', text: '', status: 'someday', created: '2026-01-02T03:04:05.000Z' }, []);
  await startChrome(site, 't-jules');
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
});
after(async () => {
  await stopChrome();
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
  await size(375, 667);
});

/** The middle of an element once it is on screen. Chrome answers a touch once it draws, and it only draws what changes. */
const middle = on =>
  page(
    `if (!window.beat) { const b = document.body.appendChild(document.createElement('i')); b.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px'; let n = 0; window.beat = () => { b.style.background = n++ % 2 ? '#000' : '#fff'; requestAnimationFrame(beat); }; beat(); }
    // Those still sliding to their place are not there yet.
    await until(() => !document.getAnimations().some(a => a.id === 'order'));
    const r = (${on}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }`,
  );
const center = on => page(`(${on}).scrollIntoView({ block: 'center' }); await wait(80)`);
const touch = (type, ...at) =>
  cdp('Input.dispatchTouchEvent', { type, touchPoints: at.map(({ x, y }, id) => ({ x: Math.round(x), y: Math.round(y), id: id + 1 })) });
const mouse = (type, { x, y }, buttons = 1) =>
  cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: type === 'mouseMoved' ? 0 : 1 });
async function glide(move, a, b) {
  for (let i = 1; i <= 8; i++) await move({ x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 });
}
/** Picks up `on` with a finger and takes it to the middle of `to`, without letting go. */
async function carry(on, to, hold = true) {
  const a = await middle(on),
    b = typeof to === 'string' ? await middle(to) : to(a);
  await touch('touchStart', a);
  // Not a time: a busy machine takes longer.
  if (hold) await page("await until(() => q('[data-held]'))");
  await glide(p => touch('touchMove', p), a, b);
  return b;
}
const photo = i => `document.querySelectorAll('#arrange li')[${i}].querySelector('.ph')`;
const line = i => `document.querySelectorAll('.cats li')[${i}]`;
const shown = () => page("return [...document.querySelectorAll('#arrange li')].map(l => l.dataset.photo)");
const saved = async () => (await call('GET', '/list')).dreams.find(d => d.id === dream).photos.map(p => p.id);
const lines = () => page("return [...document.querySelectorAll('.cats li')].map(l => l.dataset.id)");
/** As the server has them: where the locked ones stand, if they do, is said apart. */
const places = async () => {
  const { categories, own } = await call('GET', '/list'),
    l = categories.map(c => c.id);
  l.splice(own.garden.at, 0, 'garden');
  return l;
};
const moved = (l, from, to) => {
  const x = l.filter((_, i) => i !== from);
  x.splice(to, 0, l[from]);
  return x;
};
async function photos() {
  await visit(`${site}/?${Math.random()}#d=${dream}`, '#arrange li');
  await page("q('#arrange').open = true");
  await center("q('#arrange ol')");
  return shown();
}
const quiet = () =>
  page("return [document.querySelectorAll('[data-held], [data-place], [data-holding]').length, q('#arrange li, .cats li').style.cssText]");

test('a finger presses, then takes a photo to the front: it is the main one, on the page and once read again', { skip }, async () => {
  const was = await photos();
  assert.equal(was.length, 5);
  await carry(photo(3), photo(0));
  const during =
    await page(`const p = q('[data-place]'), tag = [...document.querySelectorAll('#arrange .tag')].filter(t => getComputedStyle(t).display !== 'none');
    return { first: p === [...p.parentElement.children].find(e => !('held' in e.dataset)), tags: tag.map(t => 'place' in t.closest('li').dataset), held: q('[data-held]').dataset.photo, y: scrollY }`);
  assert.deepEqual([during.first, during.tags, during.held], [true, [true, false], was[3]], 'where it would land shows, as the main one');
  await touch('touchEnd');
  assert.deepEqual(await shown(), moved(was, 3, 0), 'at once');
  await page('await settled()');
  assert.deepEqual(await saved(), moved(was, 3, 0));
  assert.deepEqual(await shown(), moved(was, 3, 0));
  assert.deepEqual(await quiet(), [0, '']);
  assert.equal(await page("return q('h1').textContent"), 'Un phare', 'still this dream');
  assert.match(await page("return q('#big img').src"), new RegExp(was[3]));
});

test('two in a row on a slow connection: the last order is the one kept, and nothing jumps back', { skip }, async () => {
  const was = await photos();
  await page("hold('/photos')");
  await carry(photo(0), photo(1));
  await touch('touchEnd');
  await page("await asked('/photos')");
  await sleep(200);
  await carry(photo(4), photo(2));
  // The first one is saved while the second is in the hand.
  await page("free('/photos'); await wait(300)");
  assert.equal(await page("return document.querySelectorAll('[data-held]').length"), 1);
  await touch('touchEnd');
  const want = moved(moved(was, 0, 1), 4, 2);
  assert.deepEqual(await shown(), want);
  await page('await settled()');
  assert.deepEqual([await shown(), await saved()], [want, want]);
});

test('left alone: a finger that moves at once scrolls, or does nothing; neither changes the dream nor the order', { skip }, async () => {
  const was = await photos();
  const y = await page('return scrollY');
  await carry(photo(2), a => ({ x: a.x, y: a.y - 200 }), false);
  await touch('touchEnd');
  await sleep(200);
  assert.ok((await page('return scrollY')) > y + 100, 'the page scrolled');
  await center("q('#arrange ol')");
  await carry(photo(1), a => ({ x: a.x - 150, y: a.y }), false);
  await touch('touchEnd');
  await sleep(300);
  assert.equal(await page("return q('h1').textContent"), 'Un phare', 'not the next dream');
  // Held then slid sideways: no more.
  await carry(photo(1), photo(0));
  await touch('touchCancel');
  await sleep(200);
  assert.equal(await page("return q('h1').textContent"), 'Un phare');
  assert.deepEqual([await shown(), await saved(), await quiet()], [was, was, [0, '']], 'the system took the finger: all is back');
  // Beside them, it still does.
  await center("q('h1')");
  await carry("q('h1')", a => ({ x: a.x - 150, y: a.y }), false);
  await touch('touchEnd');
  await page("await until(() => q('h1')?.textContent === 'Une dune')");
  assert.ok(other);
});

test('an order that is refused: the former one comes back, and it is said', { skip }, async () => {
  const was = await photos();
  await page(
    "const f = window.fetch; window.fetch = (u, o) => String(u).includes('/photos') ? wait(300).then(() => { throw new TypeError('x'); }) : f(u, o)",
  );
  await carry(photo(0), photo(2));
  await touch('touchEnd');
  await page("await until(() => q('#toast').matches('.on.bad'))");
  assert.deepEqual([await shown(), await saved()], [was, was]);
  await visit(`${site}/?${Math.random()}#settings`, '.cats li');
  await center(line(3));
  const cats = await lines();
  // Nothing answers any more, not even the list.
  await page(
    "const f = window.fetch; window.fetch = (u, o) => String(u).includes('/api/') ? wait(300).then(() => { throw new TypeError('x'); }) : f(u, o)",
  );
  await carry(line(3), line(1));
  await touch('touchEnd');
  assert.deepEqual(await lines(), moved(cats, 3, 1));
  await page("await until(() => q('#toast').matches('.on.bad')); await wait(100)");
  assert.deepEqual([await lines(), await places()], [cats, cats]);
});

test('categories: a line goes to its place, and is not ticked by the finger that lets go', { skip }, async () => {
  await visit(`${site}/?${Math.random()}#settings`, '.cats li');
  await center(line(4));
  const was = await lines(),
    ticked = await page("return document.querySelectorAll('.cats :checked').length");
  await carry(line(2), line(5));
  await touch('touchEnd');
  await page('await settled()');
  assert.deepEqual([await lines(), await places()], [moved(was, 2, 5), moved(was, 2, 5)]);
  assert.equal(await page("return document.querySelectorAll('.cats :checked').length"), ticked);
  // A tap still ticks.
  const box = await middle(`${line(3)}.querySelector('.chk span')`);
  await touch('touchStart', box);
  await touch('touchEnd');
  await page(`await until(() => document.querySelectorAll('.cats :checked').length !== ${ticked}); await settled()`);
});

test('near the edge, the page scrolls: the first category goes to the end in one gesture', { skip }, async () => {
  await size(375, 480);
  await visit(`${site}/?${Math.random()}#settings`, '.cats li');
  await center(line(0));
  const was = await lines(),
    y = await page('return scrollY');
  await carry(line(0), a => ({ x: a.x, y: 474 }));
  await page(
    `await until(() => { const p = q('[data-place]'); return !p.nextElementSibling || p.nextElementSibling.dataset.held === ''; })`,
  );
  assert.ok((await page('return scrollY')) > y + 200);
  await touch('touchEnd');
  await page('await settled()');
  assert.deepEqual(await places(), moved(was, 0, was.length - 1));
});

test('locked categories are put in order too, open; the server only learns where they stand', { skip }, async () => {
  await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
  await page(
    `q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => entry('Secret')); await go('settings', '.cats li')`,
  );
  const was = await lines(),
    i = was.indexOf('garden');
  assert.ok(i > 1);
  await center(line(i));
  await carry(line(i), line(i - 2));
  await touch('touchEnd');
  await page('await settled()');
  assert.deepEqual([await lines(), await places()], [moved(was, i, i - 2), moved(was, i, i - 2)]);
});

test('photos of a locked dream too', { skip }, async () => {
  await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
  await page(`q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); (await until(() => entry('Secret'))).click(); await until(() => q('#photo'));
    const t = new DataTransfer(); for (const n of [1, 2, 3]) { const c = document.createElement('canvas'); c.width = c.height = 20 * n; c.getContext('2d').fillRect(0, 0, n, n); t.items.add(new File([await new Promise(r => c.toBlob(r))], n + '.png', { type: 'image/png' })); }
    q('#photo').files = t.files; q('#photo').dispatchEvent(new Event('change', { bubbles: true })); await until(() => document.querySelectorAll('#arrange li').length === 3); await settled(); q('#arrange').open = true`);
  await center("q('#arrange ol')");
  const was = await shown();
  await carry(photo(2), photo(0));
  await touch('touchEnd');
  assert.deepEqual(await shown(), moved(was, 2, 0));
  await page(
    "await settled(); entry; location.hash = 'c=garden'; (await until(() => entry('Secret'))).click(); await until(() => q('#arrange li'))",
  );
  assert.deepEqual(await shown(), moved(was, 2, 0), 'and read again');
});

test('the keyboard: buttons that show when it is on them, and the focus follows', { skip }, async () => {
  const was = await photos();
  assert.equal(await page("return q('#arrange .moves').offsetWidth"), 1);
  const r =
    await page(`const b = document.querySelectorAll('#arrange li')[1].querySelector('[data-do=up]'); b.focus(); const w = b.closest('.moves').offsetWidth; b.click(); await settled();
    const f = document.activeElement; return [w > 80, f.dataset.do, f.closest('li').dataset.photo, f.getAttribute('aria-label')]`);
  assert.deepEqual(r, [true, 'down', was[1], 'Reculer la photo 1']);
  assert.deepEqual(await saved(), moved(was, 1, 0));
  await page("[...document.querySelectorAll('#arrange [data-do=main]')].at(-1).click(); await settled()");
  assert.deepEqual(await saved(), moved(moved(was, 1, 0), 4, 0));
});

test('from one list to another, an empty one too', { skip }, async () => {
  const { outputFiles } = await build({
    entryPoints: [fileURLToPath(new URL('../src/ui/order.ts', import.meta.url))],
    bundle: true,
    write: false,
    format: 'iife',
    globalName: 'order',
  });
  await visit(`${site}/?${Math.random()}#settings`, '.cats li');
  await page(`${outputFiles[0].text}; const e = document.createElement('div');
    e.innerHTML = '<ol data-order id="A"><li>a</li><li>b</li><li>c</li></ol><ol data-order id="B"><li>d</li></ol><ol data-order id="C"></ol>';
    for (const l of e.children) l.style.cssText = 'margin:20px 0;padding:0;list-style:none;min-height:50px'; for (const l of e.querySelectorAll('li')) l.style.height = '40px';
    document.body.replaceChildren(e); scrollTo(0, 0); window.beat = null; window.got = []; order.orderable(e, m => got.push([m.item.textContent, m.from.id, m.was, m.to.id, m.at]))`);
  await carry("q('#A li')", "q('#B li')");
  await touch('touchEnd');
  await sleep(200);
  await carry("q('#A li')", "q('#C')");
  await touch('touchEnd');
  const r = await page("return { got, all: ['A', 'B', 'C'].map(i => q('#' + i).textContent) }");
  assert.deepEqual(r.got[1], ['b', 'A', 0, 'C', 0]);
  assert.deepEqual(r.got[0].slice(0, 4), ['a', 'A', 0, 'B']);
  assert.deepEqual([r.all[0], [...r.all[1]].sort().join(''), r.all[2]], ['c', 'ad', 'b']);
});

test('it fits in every language, on a phone and an iPad', { skip }, async () => {
  for (const w of [375, 820]) {
    await size(w, 900);
    for (const lang of readdirSync(new URL('../locales/ui/', import.meta.url)).map(f => f.replace('.json', ''))) {
      await cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
      await photos();
      const fits =
        "return [...document.querySelectorAll('[data-order] > li')].every(l => [...l.querySelectorAll('.row > *')].every(b => b.getBoundingClientRect().right <= l.getBoundingClientRect().right + 1)) && document.documentElement.scrollWidth === innerWidth";
      assert.ok(await page(fits), `photos ${lang} ${w}`);
      await visit(`${site}/?${Math.random()}#settings`, '.cats li');
      assert.ok(await page(fits), `categories ${lang} ${w}`);
    }
  }
});

test('with a mouse, at once: a photo, then a category; neither a click nor the drag of images is in the way', { skip }, async () => {
  const drag = async (on, to) => {
    const [a, b] = [await middle(on), await middle(to)];
    await mouse('mousePressed', a);
    await glide(p => mouse('mouseMoved', p), a, b);
    await mouse('mouseReleased', b, 0);
    await page('await settled()');
  };
  const was = await photos();
  await page("window.native = 0; document.addEventListener('dragstart', () => native++)");
  await drag(photo(0), photo(4));
  assert.deepEqual(await saved(), moved(was, 0, 4));
  assert.equal(await page('return native'), 0);
  await visit(`${site}/?${Math.random()}#settings`, '.cats li');
  await center(line(4));
  const cats = await lines(),
    ticked = await page("return document.querySelectorAll('.cats :checked').length");
  await drag(line(5), line(3));
  assert.deepEqual([await lines(), await places()], [moved(cats, 5, 3), moved(cats, 5, 3)]);
  assert.equal(await page("return document.querySelectorAll('.cats :checked').length"), ticked);
});

// Last: after a second finger, the touches sent this way no longer reach the pages opened next (they still reach this one).
test('Escape, a second finger, or a long press without a move put it back', { skip }, async () => {
  const was = await photos();
  await carry(photo(0), photo(3));
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  assert.deepEqual([await shown(), await quiet()], [was, [0, '']]);
  await touch('touchEnd');
  await carry(photo(1), a => a);
  await touch('touchEnd');
  assert.deepEqual([await shown(), await quiet()], [was, [0, '']]);
  const at = await carry(photo(0), photo(3));
  await touch('touchStart', at, { x: at.x, y: at.y - 60 });
  assert.deepEqual([await shown(), await quiet()], [was, [0, '']]);
  await touch('touchEnd');
  // The page still answers.
  await carry(photo(0), photo(1));
  await touch('touchEnd');
  await page('await settled()');
  assert.deepEqual(await saved(), moved(was, 0, 1));
});
