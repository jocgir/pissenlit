// From one dream to the next on their pages, in a Chrome without a window touched as by a finger: in the order of the list one
// came from, to its ends; what a slide leaves alone; what is being written; « back »; those no longer there; and a locked
// category, among the others only while it is open.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import './keys.mjs';
import { cdp, page, PNG, skip, sleep, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';
const year = y => ({ kind: 'year', at: String(y), about: null });
let app, site;
const D = {};
async function send(method, path, body, token, who = 't-jules') {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { cookie: `pl_session=${who}`, ...(token ? { [TOKEN_HEADER]: token } : {}) },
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
const plant = async (title, category, y, more = {}) => {
  D[title] = (await call('POST', '/dreams', { title, category, since: year(y), ...more })).id;
};
const size = (width, height) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });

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
  await call('GET', '/list');
  // Oldest first: V1 J1 V2 J2 V3 (V: travel, J: joy); one to sort; J1 is private.
  await plant('V1', 'travel', 2001, { audience: 'list', why: 'mot '.repeat(400) });
  await plant('J1', 'joy', 2002, { audience: 'private' });
  await plant('V2', 'travel', 2003, { audience: 'list' });
  await plant('J2', 'joy', 2004, { audience: 'list' });
  await plant('V3', 'travel', 2005, { audience: 'list' });
  await plant('Trouvaille', 'travel', 2002, { inbox: true });
  for (let i = 0; i < 2; i++) await wire.bytes(`/dreams/${D.V2}/photo/dream`, PNG);
  await call('PUT', '/list', { shares: [{ kind: 'member', id: 'm-fanny' }] });
  const g = await createGarden(wire, { get: () => 0, set: () => {} }, PASS, newCode());
  for (const [title, y] of [
    ['Secret A', 2002],
    ['Secret B', 2004],
  ])
    await g.save(null, 0, { title, text: '', since: year(y), status: 'someday', created: '2026-01-02T03:04:05.000Z' }, []);
  await startChrome(site, 't-jules');
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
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
  await cdp('Network.setCookie', { name: 'pl_session', value: 't-jules', url: site });
  await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
  await size(375, 667);
});
/** Slides a finger on an element, from a place in it, by so much; `hold`: how long it stays first. */
async function slide(on, dx, dy = 0, { from, hold = 0, two = false } = {}) {
  const at = await page(
    // Chrome answers a touch once it draws, and without a window it draws only what changes.
    `if (!window.beat) { const b = document.body.appendChild(document.createElement('i')); b.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px'; let n = 0; window.beat = () => { b.style.background = n++ % 2 ? '#000' : '#fff'; requestAnimationFrame(beat); }; beat(); }
    const e = q(${JSON.stringify(on)}); e.scrollIntoView({ block: 'center' }); await wait(60); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }`,
  );
  const x = from ?? at.x,
    points = i => [{ x: x + (dx * i) / 6, y: at.y + (dy * i) / 6, id: 1 }, ...(two ? [{ x: x + 20, y: at.y + 40, id: 2 }] : [])];
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: points(0) });
  await sleep(hold);
  for (let i = 1; i <= 6; i++) await cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: points(i) });
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(120);
}
const title = () => page("return q('h1').textContent");
const is = t => page(`await until(() => q('h1')?.textContent === '${t}' && q('#big'))`);
const where = () => page("return q('#where')?.firstChild.textContent ?? null");
const press = way => page(`q('[data-way="${way}"]').click()`);
/** Opens a list, then a dream of it. */
async function from(hash, t, list = '.list a') {
  await visit(`${site}/?${Math.random()}#${hash}`, list);
  await page(`(await until(() => entry('${t}'))).click()`);
  await is(t);
}
/** The dreams from this one to the end, with their places. */
async function walk(way = 1) {
  const l = [[await title(), await where()]];
  for (let i = 0; i < 9; i++) {
    if (await page(`return q('[data-way="${way}"]').disabled`)) return l;
    const was = l.at(-1)[0];
    await press(way);
    await page(`await until(() => q('h1')?.textContent !== '${was}' && q('#big'))`);
    l.push([await title(), await where()]);
  }
}

test('in the order of the list one came from: a category, the whole list, a search', { skip }, async () => {
  await from('c=travel', 'V1');
  assert.deepEqual(await walk(), [
    ['V1', '1 sur 3'],
    ['V2', '2 sur 3'],
    ['V3', '3 sur 3'],
  ]);
  assert.deepEqual(
    (await walk(-1)).map(x => x[0]),
    ['V3', 'V2', 'V1'],
    'and back, to its beginning',
  );
  await from('', 'V1');
  assert.deepEqual(await walk(), [
    ['V1', '1 sur 5'],
    ['J1', '2 sur 5'],
    ['V2', '3 sur 5'],
    ['J2', '4 sur 5'],
    ['V3', '5 sur 5'],
  ]);
  await visit(`${site}/?find`, '#q');
  await page("type('#q', 'J'); await until(() => document.querySelectorAll('.list a').length === 2); entry('J1').click()");
  await is('J1');
  assert.deepEqual(await walk(), [
    ['J1', '1 sur 2'],
    ['J2', '2 sur 2'],
  ]);
});

test('by its own address: its category; one still to sort is among none', { skip }, async () => {
  await visit(`${site}/?own#d=${D.J2}`, '#where');
  assert.equal(await where(), '2 sur 2');
  await visit(`${site}/?sort#d=${D.Trouvaille}`, '#big');
  assert.equal(await where(), null);
});

test('a finger that slides changes the dream, both ways, and stops at the ends', { skip }, async () => {
  await from('c=travel', 'V1');
  await slide('h1', 150);
  assert.equal(await title(), 'V1', 'none before');
  assert.equal(await page("return q('.dream').style.transform"), '');
  await slide('h1', -150);
  await is('V2');
  await slide('h1', -150);
  await is('V3');
  await slide('h1', -150);
  assert.equal(await title(), 'V3');
  await slide('h1', 150);
  await is('V2');
});

test('left alone: the photos, up and down, a short one, a field, the edges, two fingers, a long press', { skip }, async () => {
  await from('c=travel', 'V2');
  await page("q('[data-play]').click()");
  const at = () => page("return +q('[data-at]').textContent.split(' ')[0]");
  const first = await at();
  await slide('#big [data-strip]', first === 1 ? -200 : 200);
  await page(`await until(() => +q('[data-at]').textContent.split(' ')[0] !== ${first})`);
  assert.equal(await title(), 'V2', 'a photo changes its photo');
  await slide('#big [data-strip]', first === 1 ? -200 : 200);
  await sleep(300);
  assert.equal(await title(), 'V2', 'and the last one does not lead to the next dream');
  await slide('h1', -40, -200);
  await slide('h1', -25);
  await slide('#addNote textarea', -150);
  await slide('h1', 150, 0, { from: 8 });
  await slide('h1', -150, 0, { from: 370 });
  await slide('h1', -150, 0, { two: true });
  await slide('h1', -150, 0, { hold: 500 });
  await sleep(200);
  assert.equal(await title(), 'V2');
  await page("getSelection().selectAllChildren(q('h1'))");
  await slide('h1', -150);
  assert.equal(await title(), 'V2', 'text is being selected');
});

test('what is being written stays, and it is said', { skip }, async () => {
  await from('c=travel', 'V2');
  await page("type('#addNote textarea', 'une note en cours')");
  await press(1);
  await slide('h1', -150);
  assert.deepEqual(await page("return [q('h1').textContent, q('#addNote textarea').value, q('#toast').textContent]"), [
    'V2',
    'une note en cours',
    "Enregistrez ou effacez d'abord ce que vous écrivez.",
  ]);
  await page("type('#addNote textarea', '')");
  // Photos on their way.
  await page(`hold('/photo/dream'); const t = new DataTransfer(); t.items.add(new File([Uint8Array.from(atob('${PNG.toString('base64')}'), c => c.charCodeAt(0))], 'a.png', { type: 'image/png' }));
    q('#photo').files = t.files; q('#photo').dispatchEvent(new Event('change', { bubbles: true })); await asked('/photo/dream'); q('[data-way="1"]').click(); await wait(200)`);
  assert.equal(await title(), 'V2');
  await page("free('/photo/dream'); await settled(); await wait(200); q('[data-way=\"1\"]').click()");
  await is('V3');
});

test('« back » leads to the list at once, where it was left', { skip }, async () => {
  await size(375, 300);
  await visit(`${site}/?back`, '.list a');
  await page("entry('V1').scrollIntoView({ block: 'center' }); await wait(200); window.was = scrollY; entry('V1').click()");
  await is('V1');
  await press(1);
  await is('J1');
  await press(1);
  await is('V2');
  const r = await page("history.back(); await until(() => q('#results a')); await wait(300); return [location.hash, scrollY, was]");
  assert.equal(r[0], '');
  assert.ok(r[2] > 100, 'it was scrolled');
  const seen = await page("const b = entry('V2').getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight");
  assert.ok(r[1] === r[2] || seen, `${r}`);
  assert.ok(seen, 'the last dream seen is on screen');
  // Another page still starts at its top.
  await page("location.hash = 'settings'; await until(() => q('#pace')); await wait(100)");
  assert.equal(await page('return scrollY'), 0);
});

test('one that is gone meanwhile is passed over; the last one gone, the list comes', { skip }, async () => {
  await plant('V4', 'travel', 2006);
  await plant('V5', 'travel', 2007);
  await from('c=travel', 'V3');
  // The list is read again after a while.
  const later = 'const n = Date.now; Date.now = () => n() + 60_000;';
  await call('DELETE', '/dreams/' + D.V4);
  await page(later);
  await press(1);
  await is('V5');
  assert.equal(await where(), '4 sur 4');
  await press(-1);
  await is('V3');
  await call('DELETE', '/dreams/' + D.V5);
  await page(later);
  await press(1);
  await page("await until(() => location.hash === '#c=travel' && q('#results a'))");
});

test('a list shared with me, and a secret link: only what is seen there', { skip }, async () => {
  const { link: token } = await call('PUT', '/list/link', { on: true });
  await visit(`${site}/?link#s=${token}&d=${D.V2}`, '#where');
  assert.equal(await where(), '2 sur 3');
  await visit(`${site}/?linked#s=${token}`, '.list a');
  await page("entry('V1').click()");
  await is('V1');
  assert.deepEqual(await walk(), [
    ['V1', '1 sur 4'],
    ['V2', '2 sur 4'],
    ['J2', '3 sur 4'],
    ['V3', '4 sur 4'],
  ]);
  await cdp('Network.setCookie', { name: 'pl_session', value: 't-fanny', url: site });
  await visit(`${site}/?theirs#shared`, '.people a');
  await page("q('.people a').click(); await until(() => entry('V1')); entry('V1').click()");
  await is('V1');
  assert.deepEqual(
    (await walk()).map(x => x[0]),
    ['V1', 'V2', 'J2', 'V3'],
  );
});

test('a locked category: among themselves from its page, among the others while it is open; closed, its door', { skip }, async () => {
  await visit(`${site}/?locked#c=garden`, '#gPass');
  await page(
    `q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => entry('Secret A')); entry('Secret A').click()`,
  );
  await is('Secret A');
  assert.deepEqual(await walk(), [
    ['Secret A', '1 sur 2'],
    ['Secret B', '2 sur 2'],
  ]);
  await slide('h1', -150);
  assert.equal(await title(), 'Secret B');
  await slide('h1', 150);
  await is('Secret A');
  // Open, the whole list has them too.
  await page("location.hash = ''; await until(() => entry('V1')); entry('V1').click()");
  await is('V1');
  assert.equal(await where(), '1 sur 7');
  assert.deepEqual((await walk()).map(x => x[0]).sort(), ['J1', 'J2', 'Secret A', 'Secret B', 'V1', 'V2', 'V3']);
  await page("location.hash = 'c=garden'; await until(() => entry('Secret A')); entry('Secret A').click()");
  await is('Secret A');
  await page("q('[data-shut]').click(); await until(() => q('#gPass'))");
  assert.doesNotMatch(await page('return document.body.textContent'), /Secret|sur [27]/);
});

test('the keyboard and a screen reader: the button stays under the focus, and says where one is', { skip }, async () => {
  await from('c=travel', 'V1');
  await page('q(\'[data-way="1"]\').focus(); q(\'[data-way="1"]\').click()');
  await is('V2');
  assert.deepEqual(
    await page(
      "const b = document.activeElement; return [b.dataset.way, q('#' + b.getAttribute('aria-describedby')).textContent, q('.ways').getAttribute('aria-label')]",
    ),
    ['1', '2 sur 3 · V2', "D'un rêve à l'autre"],
  );
  await press(1);
  await is('V3');
  assert.equal(await page('return document.activeElement.dataset.way'), '-1', 'at the end, the other one');
  // The arrow keys are the photos'.
  await press(-1);
  await is('V2');
  await page("q('[data-open]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })); await wait(200)");
  assert.equal(await title(), 'V2');
});

/** A key, as pressed; `on`: what has the focus first. */
async function key(k, { on, modifiers = 0 } = {}) {
  await page(on ? `q(${JSON.stringify(on)}).focus()` : 'document.activeElement?.blur()');
  const code = { ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35, PageDown: 34 }[k];
  for (const type of ['keyDown', 'keyUp'])
    await cdp('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: code, modifiers });
}
test('the arrow keys, Home and End: the same sequence, to its ends, and the new title is said', { skip }, async () => {
  await from('', 'V1');
  await key('ArrowLeft');
  await sleep(200);
  assert.equal(await title(), 'V1', 'none before');
  await key('ArrowRight');
  await is('J1');
  assert.equal(await page("return q('.unseen[aria-live]').textContent"), 'J1 · 2 sur 5');
  await key('End');
  await is('V3');
  await key('ArrowRight');
  await key('End');
  await sleep(200);
  assert.deepEqual([await title(), await where(), await page('return scrollY')], ['V3', '5 sur 5', 0]);
  await key('ArrowLeft');
  await is('J2');
  await key('Home');
  await is('V1');
  assert.deepEqual(
    await page("return [...document.querySelectorAll('[data-way]')].map(b => [b.getAttribute('aria-keyshortcuts'), b.title])"),
    [
      ['ArrowLeft', 'Touche ←. Premier rêve : touche Début.'],
      ['ArrowRight', 'Touche →. Dernier rêve : touche Fin.'],
    ],
  );
  // On a button, the focus stays there.
  await key('ArrowRight', { on: '[data-way="1"]' });
  await is('J1');
  assert.equal(await page('return document.activeElement.dataset.way'), '1');
  // Where the language reads from the right, « next » is on the left.
  await page("document.documentElement.dir = 'rtl'");
  await key('ArrowLeft');
  await is('V2');
  await page("document.documentElement.dir = ''");
});

test('the keys are left to what they are for: a field, a menu, a dialog, the photos, the order of the steps, the browser', {
  skip,
}, async () => {
  await call('PUT', '/dreams/' + D.V2, { steps: ['un', 'deux'].map(text => ({ text, done: false })) });
  await from('c=travel', 'V2');
  await page("q('[data-play]').click()");
  const stays = async (what, k, o) => {
    await key(k, o);
    await sleep(150);
    assert.equal(await title(), 'V2', what);
  };
  await stays('a field', 'ArrowRight', { on: '#addNote textarea' });
  await stays('a field', 'Home', { on: '#addStep input' });
  await stays('the photos', 'ArrowRight', { on: '#big li:not([inert]) [data-open]' });
  await stays('their marks', 'ArrowRight', { on: '[data-show]' });
  await stays('the order of the steps', 'ArrowRight', { on: '.steps .moves button:not(:disabled)' });
  for (const modifiers of [1, 2, 4, 8]) await stays('with another key', 'ArrowRight', { modifiers });
  await page("q('.as-btn').click()");
  await stays('a menu', 'ArrowRight');
  await page("q('.as-btn').click(); q('[data-open]').click(); await until(() => q('dialog[open]'))");
  await stays('a photo opened large', 'End');
  await page("q('dialog[open]').close()");
  await page("type('#addNote textarea', 'en cours')");
  await stays('what is being written', 'ArrowRight');
  assert.match(await page("return q('#toast').textContent"), /ce que vous écrivez/);
  await page("type('#addNote textarea', '')");
  await stays('down the page', 'PageDown');
  assert.ok((await page('await wait(300); return scrollY')) > 0, 'it still scrolls');
  // A box to tick is not a field.
  await key('ArrowRight', { on: '[data-step]' });
  await is('V3');
});

test('the language menu, opened then closed, gives the keys back', { skip }, async () => {
  const { link } = await call('PUT', '/list/link', { on: true });
  await cdp('Network.deleteCookies', { name: 'pl_session', url: site });
  await visit(`${site}/?${Math.random()}#s=${link}`, '.list a');
  await page("entry('V1').click()");
  await is('V1');
  await page("q('.lp-btn').click()");
  await key('ArrowRight');
  await sleep(200);
  assert.equal(await title(), 'V1', 'open, they are its own');
  await page("if (q('.lp-btn').getAttribute('aria-expanded') === 'true') q('.lp-btn').click()");
  await key('ArrowRight');
  await is('V2');
});

test('with less motion, nothing slides: the dream only changes', { skip }, async () => {
  await media(true);
  await from('c=travel', 'V1');
  await page(
    "window.moved = 0; const a = Element.prototype.animate; Element.prototype.animate = function (...x) { moved++; return a.apply(this, x); }; new MutationObserver(() => { if (q('.dream')?.style.transform) moved++; }).observe(document.body, { subtree: true, attributes: true })",
  );
  await slide('h1', -150);
  await is('V2');
  assert.equal(await page('return moved'), 0);
});

test('in every language, on a phone and an iPad', { skip }, async () => {
  const langs = readdirSync(new URL('../locales/ui/', import.meta.url)).map(f => f.replace('.json', ''));
  for (const lang of langs) {
    await cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
    for (const [w, high] of [
      [375, 667],
      [820, 1180],
    ]) {
      await size(w, high);
      // Only the styles know the size: the page is turned to it, and loaded at each in one language.
      if (w === 375 || lang === 'fr') await visit(`${site}/?${lang}${w}#d=${D.V2}`, '#where');
      const r =
        await page(`await until(() => innerWidth === ${w}); const b = [...document.querySelectorAll('.ways > *')].map(e => e.getBoundingClientRect());
        return [document.documentElement.scrollWidth, new Set(b.map(r => Math.round(r.top + r.height / 2))).size, b[0].right <= b[1].left && b[1].right <= b[2].left && b[2].right <= ${w}, b[0].height >= 40]`);
      assert.deepEqual(r, [w, 1, true, true], `${lang} ${w}`);
      if (process.env.SHOTS && ['fr', 'ru'].includes(lang))
        writeFileSync(`${process.env.SHOTS}/ways-${lang}-${w}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
    }
  }
});
