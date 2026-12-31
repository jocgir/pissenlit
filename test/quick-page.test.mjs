// How soon the next dream is there, in a Chrome without a window, behind a relay that makes the server answer in 300 ms and send
// a photo in one second: from the key to the title. No key lost; nothing left of what is no longer shared, nor of a closed locked
// category; and what is being typed stays.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import './keys.mjs';
import { cdp, page, PNG, skip, sleep, startChrome, stopChrome, visit } from './chrome.mjs';
import { nothingOf } from './nothing.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';
const year = y => ({ kind: 'year', at: String(y), about: null });
let app, relay, site;
/** How long the relay waits, in ms; and what the page asked it for. */
const slow = { api: 0, photo: 0 };
let asked = [];
const D = {};
async function send(method, path, body, token, who = 'jules') {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { cookie: `pl_session=t-${who}`, ...(token ? { [TOKEN_HEADER]: token } : {}) },
    body,
  });
  assert.ok(r.ok, `${method} ${path}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
const wire = {
  call: async (m, p, b, t) => JSON.parse(Buffer.from(await send(m, p, b === undefined ? undefined : JSON.stringify(b), t)).toString()),
  bytes: (p, b, t) => send(b ? 'PUT' : 'GET', p, b, t),
};
const { call } = wire;
const N = 8;
let garden;

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(
    ['jules', 'fanny'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW), ('m-marc','PG','Marc','marc@exemple.test',NULL,0,1,0,$NOW);`,
  );
  const to = new URL(app.base);
  relay = createServer((q, s) => {
    const photo = q.method === 'GET' && /^\/api\/.*photos?\//.test(q.url);
    asked.push(`${q.method} ${q.url}`);
    setTimeout(
      () => {
        const r = request({ host: to.hostname, port: to.port, path: q.url, method: q.method, headers: q.headers }, x => {
          s.writeHead(x.statusCode, x.headers);
          x.pipe(s);
        });
        r.on('error', () => s.destroy());
        q.pipe(r);
      },
      photo ? slow.photo : q.url.startsWith('/api/') ? slow.api : 0,
    );
  });
  await new Promise(r => relay.listen(0, '127.0.0.1', r));
  site = `http://localhost:${relay.address().port}`;
  await call('GET', '/list');
  for (let i = 1; i <= N; i++) {
    const { id } = await call('POST', '/dreams', { title: `R${i}`, category: 'travel', since: year(2000 + i), audience: 'list' });
    D[`R${i}`] = id;
    await wire.bytes(`/dreams/${id}/photo/dream`, PNG);
  }
  await call('PUT', '/list', { shares: [{ kind: 'member', id: 'm-fanny' }] });
  // Titles long enough never to be spelled by chance in what is encrypted: two letters are, once in twenty times.
  garden = await createGarden(wire, { get: () => 0, set: () => {} }, PASS, newCode());
  for (let i = 1; i <= N; i++)
    await garden.save(
      null,
      0,
      { title: `Secret${i}`, text: '', since: year(2000 + i), status: 'someday', created: '2026-01-02T03:04:05.000Z' },
      // Not the same bytes: each is decrypted for itself.
      [{ is: Uint8Array.from([...PNG, i]) }],
    );
  await startChrome(site, 't-jules');
});
after(async () => {
  await stopChrome();
  relay?.close();
  relay?.closeAllConnections();
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  Object.assign(slow, { api: 0, photo: 0 });
  asked = [];
  await cdp('Storage.clearDataForOrigin', { origin: site, storageTypes: 'local_storage' });
  await cdp('Network.setCookie', { name: 'pl_session', value: 't-jules', url: site });
  await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1000, height: 800, deviceScaleFactor: 1, mobile: false });
});
const CODES = { ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35 };
const down = (key, more = {}) =>
  cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: CODES[key], ...more });
const up = key => cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: CODES[key] });
const press = async key => {
  await down(key);
  await up(key);
};
const is = t => page(`await until(() => q('h1')?.textContent === '${t}' && q('#big'))`);
/** Slow from now on, as the page is there. */
const slowly = () => Object.assign(slow, { api: 300, photo: 1000 });
/** The connection of the page is cut, for its list; `tried` counts how many times it asks. */
const cut = () =>
  page(
    `window.tried = 0; window.net ??= fetch; window.fetch = (u, o) => (/\\/api\\/(list|shared)/.test(String(u)) ? (tried++, Promise.reject(new TypeError('Failed to fetch'))) : net(u, o))`,
  );
const mend = () => page('window.fetch = net');
/** Its clock goes on: what was read is read again. */
const later = () => page('const n = Date.now; Date.now = () => n() + 60_000');
/** From the key to the title of the dream it leads to, in ms. */
async function time(t, key = 'ArrowRight') {
  await page(`document.activeElement?.blur(); window.took = null; let from;
    addEventListener('keydown', () => { from ??= performance.now(); }, { capture: true, once: true });
    new MutationObserver((_, o) => { if (q('h1')?.textContent === '${t}') { o.disconnect(); window.took = performance.now() - from; } }).observe(document.body, { childList: true, subtree: true })`);
  await press(key);
  return Math.round(await page('return until(() => window.took)'));
}
async function open(hash, t) {
  await visit(`${site}/?${Math.random()}#${hash}`, '.list a');
  await page(`entry('${t}').click()`);
  await is(t);
}
async function unlock() {
  await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
  await page(`q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => entry('Secret1'))`);
}
const title = () => page("return q('h1').textContent");
/** Every title shown from now on, in order. */
const watch = () =>
  page(`window.titles = [q('h1').textContent];
    new MutationObserver(() => { const t = q('h1')?.textContent; if (t && t !== titles.at(-1)) titles.push(t); }).observe(document.body, { childList: true, subtree: true })`);
const seen = () => page('return titles');
const change = (t, b) => call('PUT', '/dreams/' + D[t], b);
/** The photo in the frame is there. */
const pictured = () => page("const i = q('#big img'); return !!i && i.complete && i.naturalWidth > 0 && !i.src.startsWith('data:')");

test('the next one is there before the server answers, however long ago the list was read', { skip }, async () => {
  await open('c=travel', 'R1');
  Object.assign(slow, { api: 1500, photo: 1500 });
  const all = [];
  for (const t of ['R2', 'R3', 'R4']) {
    await later();
    all.push(await time(t));
  }
  // The quickest: the machine may be busy, but never as long as the server.
  assert.ok(Math.min(...all) < 100 && Math.max(...all) < 1000, `${all} ms`);
  assert.ok(asked.includes('GET /api/list'), 'the list is read again behind');
});

test('no key is lost: five of them, buttons, there and back, Home and End', { skip }, async () => {
  await open('c=travel', 'R1');
  slowly();
  await later();
  for (let i = 0; i < 5; i++) await press('ArrowRight');
  await is('R6');
  await page('document.activeElement?.blur()');
  for (const k of ['ArrowLeft', 'ArrowLeft', 'ArrowRight']) await press(k);
  await is('R5');
  // All at once, before anything is drawn: only the last one is.
  await watch();
  await page('const b = q(\'[data-way="-1"]\'); b.click(); b.click(); b.click()');
  await is('R2');
  assert.deepEqual(await seen(), ['R5', 'R2']);
  assert.equal(await page('return document.activeElement.dataset.way'), '-1', 'the focus stays on the button');
  await press('End');
  await press('ArrowLeft');
  await is('R7');
  await press('Home');
  await press('ArrowRight');
  await is('R2');
  await sleep(700);
  assert.equal(await title(), 'R2');
});

test('nothing to show meanwhile: the keys wait for the list, and are all counted', { skip }, async () => {
  await cdp('Network.setCookie', { name: 'pl_session', value: 't-fanny', url: site });
  await visit(`${site}/?theirs#shared`, '.people a');
  await page("q('.people a').click(); await until(() => entry('R1')); entry('R1').click()");
  await is('R1');
  slowly();
  // Someone else's list, read too long ago.
  await page('const n = Date.now; Date.now = () => n() + 3_600_000');
  await watch();
  for (let i = 0; i < 4; i++) await press('ArrowRight');
  await is('R5');
  assert.deepEqual(await seen(), ['R1', 'R5']);
});

test('held down, it goes on at a steady pace, and stops with the finger', { skip }, async () => {
  await open('c=travel', 'R1');
  await watch();
  const from = Date.now();
  await down('ArrowRight');
  while (Date.now() - from < 500) {
    await down('ArrowRight', { autoRepeat: true });
    await sleep(15);
  }
  await up('ArrowRight');
  await sleep(60);
  const l = await seen();
  assert.ok(l.length >= 3 && l.length <= 7, `${l}`);
  await sleep(400);
  assert.deepEqual(await seen(), l);
});

test('no longer shared: gone as soon as the list says so, and the next one comes', { skip }, async () => {
  await cdp('Network.setCookie', { name: 'pl_session', value: 't-fanny', url: site });
  await visit(`${site}/?gone#shared`, '.people a');
  await page("q('.people a').click(); await until(() => entry('R1')); entry('R1').click()");
  await is('R1');
  await change('R2', { audience: 'private' });
  try {
    slowly();
    await later();
    await press('ArrowRight');
    await is('R3');
    assert.equal(await page("return q('#where').firstChild.textContent"), '2 sur 7');
    await press('ArrowLeft');
    await is('R1');
    // The whole list closed meanwhile.
    await call('PUT', '/list', { shares: [] });
    await later();
    await press('ArrowRight');
    await page("await until(() => !q('#big') && q('h1'))");
    assert.doesNotMatch(await page('return document.body.textContent'), /R[1-8]/);
  } finally {
    await call('PUT', '/list', { shares: [{ kind: 'member', id: 'm-fanny' }] });
    await change('R2', { audience: 'list' });
  }
});

test('changed on another device: shown once it is read, never over what is being typed', { skip }, async () => {
  await open('c=travel', 'R1');
  slowly();
  await change('R2', { why: 'pour la mer' });
  await later();
  await press('ArrowRight');
  await is('R2');
  await page("await until(() => q('#says').textContent.includes('pour la mer'))");
  // While a note is being written.
  await change('R3', { why: 'pour la neige' });
  await later();
  await press('ArrowRight');
  await is('R3');
  await page("q('#addNote textarea').focus(); type('#addNote textarea', 'une note en cours'); window.field = q('#addNote textarea')");
  await sleep(1800);
  assert.deepEqual(
    await page("return [field.isConnected, document.activeElement === field, field.value, q('#says').textContent.includes('neige')]"),
    [true, true, 'une note en cours', false],
  );
  await page("type('#addNote textarea', ''); field.blur(); await until(() => q('#says').textContent.includes('neige'))");
});

test('changed where it is being typed in place: it stays, and is not written over the other one', { skip }, async () => {
  await open('c=travel', 'R3');
  slowly();
  await change('R4', { why: 'le leur' });
  await later();
  await press('ArrowRight');
  await is('R4');
  await page(
    "q('[data-field=why] [data-edit]').click(); (await until(() => q('.inplace textarea'))).focus(); type('.inplace textarea', 'le mien'); window.field = q('.inplace textarea')",
  );
  await sleep(1800);
  assert.deepEqual(await page('return [field.isConnected, document.activeElement === field, field.value]'), [true, true, 'le mien']);
  await page("q('.inplace [data-save]').click(); await until(() => /le leur/.test(q('.inplace [data-why]')?.textContent))");
  assert.equal(await page("return q('.inplace textarea').value"), 'le mien');
  assert.equal((await call('GET', '/list')).dreams.find(d => d.id === D.R4).why, 'le leur');
  await page("q('.inplace [data-no]').click()");
});

test('a step opened beside its words, untouched yet: the page is not drawn over it either', { skip }, async () => {
  await change('R4', { steps: [{ text: 'Partir', done: false }] });
  await open('c=travel', 'R3');
  slowly();
  await change('R4', { why: 'encore le leur' });
  await later();
  await press('ArrowRight');
  await is('R4');
  const at = await page(
    "const l = q('.steps .chk'); l.scrollIntoView({ block: 'center' }); const r = l.getBoundingClientRect(); return { x: r.right - 40, y: r.y + 3 }",
  );
  for (const type of ['mousePressed', 'mouseReleased'])
    await cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
  await page("window.field = await until(() => q('.steps .inplace textarea'))");
  await sleep(1800);
  assert.deepEqual(await page("return [field.isConnected, document.activeElement === field, q('#says').textContent.includes('encore')]"), [
    true,
    true,
    false,
  ]);
  await page(
    "q('.inplace [data-no]').click(); document.activeElement.blur(); await until(() => q('#says').textContent.includes('encore'))",
  );
});

test('changed here while the list is read again: an older answer does not take it back', { skip }, async () => {
  await change('R5', { steps: ['un', 'deux'].map(text => ({ text, done: false })) });
  await open('c=travel', 'R4');
  slowly();
  // The list is slower than the change.
  await page("hold('/api/list')");
  await later();
  await press('ArrowRight');
  await is('R5');
  await page(
    "await asked('/api/list'); q('[data-step=\"0\"]').click(); await wait(900); free('/api/list'); await settled(); await wait(1500)",
  );
  assert.equal(await page('return q(\'[data-step="0"]\').checked'), true);
  await press('ArrowRight');
  await is('R6');
  await press('ArrowLeft');
  await is('R5');
  assert.equal(await page('return q(\'[data-step="0"]\').checked'), true);
});

test('the photos of the dreams before and after are fetched ahead, but not with « save data »', { skip }, async () => {
  const photos = Object.fromEntries((await call('GET', '/list')).dreams.map(d => [d.title, d.photos[0]?.url]));
  const got = t => asked.some(x => x.includes(photos[t]));
  // What the page before still asks for.
  await sleep(300);
  asked = [];
  await cdp('Network.clearBrowserCache');
  await visit(`${site}/?ahead#d=${D.R4}`, '#where');
  slow.photo = 1000;
  await sleep(1600);
  assert.deepEqual(['R2', 'R3', 'R4', 'R5', 'R6'].map(got), [false, true, true, true, false]);
  await press('ArrowRight');
  await is('R5');
  await sleep(200);
  assert.ok(await pictured(), 'its photo is there with it');
  slow.photo = 0;
  await cdp('Network.clearBrowserCache');
  const { identifier } = await cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: "Object.defineProperty(navigator, 'connection', { value: { saveData: true } })",
  });
  try {
    await visit(`${site}/?saving#d=${D.R4}`, '#where');
    asked = [];
    await sleep(500);
    assert.deepEqual(['R3', 'R5'].map(got), [false, false]);
  } finally {
    await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  }
});

test('a locked category: at once without its photo, which comes; those beside are decrypted ahead', { skip }, async () => {
  await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
  slowly();
  await page(
    `q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => entry('Secret1')); entry('Secret1').click()`,
  );
  await is('Secret1');
  slow.photo = 1500;
  for (const t of ['Secret2', 'Secret3', 'Secret4', 'Secret5', 'Secret6', 'Secret7']) {
    const ms = await time(t);
    assert.ok(ms < 700, `${t}: ${ms} ms`);
  }
  await page("await until(() => q('#big img')?.src.startsWith('blob:'))");
  await sleep(2500);
  await press('ArrowRight');
  await is('Secret8');
  await sleep(150);
  assert.ok(await pictured());
  assert.ok(await page("return q('#big img').src.startsWith('blob:')"));
});

/** The addresses made for the photos decrypted, and those that still lead to one. */
const URLS =
  'window.made = []; const c = URL.createObjectURL; URL.createObjectURL = b => { const u = c.call(URL, b); made.push(u); return u; };';
const alive = () => page('return (await Promise.all(made.map(u => fetch(u).then(() => u, () => null)))).filter(Boolean).length');
test('closed: nothing is left, neither the photos decrypted ahead, those on their way, nor the keys pressed', { skip }, async () => {
  await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
  await page(URLS);
  await page(
    `q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => entry('Secret1')); entry('Secret3').click()`,
  );
  await is('Secret3');
  await sleep(500);
  assert.ok((await alive()) > 2);
  slowly();
  await later();
  await watch();
  // Asked for, and closed before it is drawn.
  await page("const b = q('[data-way=\"1\"]'); b.click(); b.click(); q('[data-shut]').click()");
  await sleep(1800);
  assert.ok(await page("return !!q('#gPass')"), 'its door');
  assert.equal(await alive(), 0);
  nothingOf(
    [1, 2, 3, 4, 5, 6, 7, 8].map(n => `Secret${n}`),
    await page('return document.documentElement.outerHTML + JSON.stringify([{ ...localStorage }, { ...sessionStorage }])'),
  );
  assert.ok(!(await seen()).some(t => /^Secret[45]$/.test(t)), 'nor drawn on the way');
  await press('ArrowRight');
  await sleep(200);
  assert.ok(await page("return !!q('#gPass')"));
});

test('closed from an ordinary dream, while its neighbours come: that page stays, without them', { skip }, async () => {
  await unlock();
  await page(URLS);
  await page("location.hash = ''; await until(() => entry('R1')); entry('R1').click()");
  await is('R1');
  slowly();
  await later();
  await press('End');
  await page("await until(() => ['R8', 'Secret8'].includes(q('h1').textContent))");
  await press('Home');
  await page("await until(() => ['R1', 'Secret1'].includes(q('h1').textContent))");
  if ((await title()) === 'Secret1') await press('ArrowRight');
  await is('R1');
  await page("q('[data-shut]').click()");
  await sleep(1800);
  assert.equal(await title(), 'R1');
  assert.equal(await page("return q('#where').firstChild.textContent"), '1 sur 8');
  assert.equal(await alive(), 0);
  await press('ArrowRight');
  await is('R2');
});

test('a photo clicked does not take the arrows; reached by the keyboard, it does, and this shows', { skip }, async () => {
  await wire.bytes(`/dreams/${D.R6}/photo/dream`, PNG);
  await open('c=travel', 'R6');
  const at = await page("const r = q('#big [data-open]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }");
  for (const type of ['mousePressed', 'mouseReleased'])
    await cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
  await page("await until(() => q('dialog[open]')); q('dialog[open]').close(); await wait(100)");
  assert.ok(await page("return !!document.activeElement.closest('#big')"), 'the focus is back on it');
  assert.equal(await page("return getComputedStyle(q('#big')).outlineStyle"), 'none');
  await press('ArrowRight');
  await is('R7');
  await press('ArrowLeft');
  await is('R6');
  await page("document.activeElement?.blur(); q('.ways button').focus()");
  for (const type of ['keyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await page("q('#big [data-open]').focus()");
  assert.equal(await page("return getComputedStyle(q('#big')).outlineStyle"), 'dashed');
  await press('ArrowRight');
  await sleep(200);
  assert.equal(await title(), 'R6');
  assert.equal(await page("return q('[data-at]').textContent"), '2 / 2');
});

test('left while the list is read again, or while a field waits: the page that is there stays', { skip }, async () => {
  for (const [hash, there] of [
    ['c=travel', '#results a'],
    ['new', '#title'],
    ['settings', '#pace'],
  ]) {
    await open('c=travel', 'R1');
    slowly();
    await change('R2', { why: `relu ${hash}` });
    await later();
    await press('ArrowRight');
    await is('R2');
    await page(`location.hash = '${hash}'; await until(() => q('${there}')); await wait(900)`);
    assert.ok(await page(`return !!q('${there}') && !q('#big')`), hash);
    slow.api = 0;
  }
  // A difference that waits for the field to be left.
  await open('c=travel', 'R2');
  slowly();
  await change('R3', { why: 'attend' });
  await later();
  await press('ArrowRight');
  await is('R3');
  await page(
    "q('#addNote textarea').focus(); await wait(700); location.hash = 'new'; (await until(() => q('#title'))).focus(); await wait(1200); q('#title').blur(); await wait(1500)",
  );
  assert.ok(await page("return !!q('#title') && !q('#big')"));
});

test('no answer: my own list is still good; someone else’s says it once, without asking again and again', { skip }, async () => {
  await open('c=travel', 'R1');
  await cut();
  await later();
  await press('ArrowRight');
  await is('R2');
  await sleep(500);
  assert.equal(await title(), 'R2');
  await mend();
  await cdp('Network.setCookie', { name: 'pl_session', value: 't-fanny', url: site });
  await visit(`${site}/?cut#shared`, '.people a');
  await page("q('.people a').click(); await until(() => entry('R1')); entry('R1').click()");
  await is('R1');
  await cut();
  await later();
  await press('ArrowRight');
  await page("await until(() => q('h1') && !q('#big'))");
  await sleep(700);
  assert.ok((await page('return tried')) <= 2, 'asked once');
  assert.doesNotMatch(await page('return document.title + document.body.textContent'), /R[1-8]\b/);
});

test('someone added to my list elsewhere: who reads a message is said, even while it is typed', { skip }, async () => {
  await open('c=travel', 'R1');
  await is('R1');
  slowly();
  await call('PUT', '/list', {
    shares: [
      { kind: 'member', id: 'm-fanny' },
      { kind: 'member', id: 'm-marc' },
    ],
  });
  try {
    await later();
    await page("hold('/api/list')");
    await press('ArrowRight');
    await is('R2');
    await page("(await until(() => q('#say textarea'))).focus(); type('#say textarea', 'bonjour'); window.field = q('#say textarea')");
    assert.doesNotMatch(await page("return q('#sayTo').textContent"), /Marc/);
    // Sent before the list says it: not without them being said.
    await page(
      "q('#say button').click(); await wait(100); free('/api/list'); await until(() => /Marc/.test(q('#sayTo').textContent)); await wait(600)",
    );
    assert.deepEqual(await page("return [field.isConnected, field.value, field.readOnly, /Marc/.test(q('#toast').textContent)]"), [
      true,
      'bonjour',
      false,
      true,
    ]);
    assert.ok(!asked.some(x => x === `POST /api/dreams/${D.R2}/talk`));
    await page("q('#say button').click(); await until(() => q('.talk')?.textContent.includes('bonjour'))");
  } finally {
    await call('PUT', '/list', { shares: [{ kind: 'member', id: 'm-fanny' }] });
  }
});

test('right after a change of « since when », the next one is at once there too; without a list, one that is gone is passed over', {
  skip,
}, async () => {
  await open('c=travel', 'R4');
  slow.api = 1500;
  await page(
    `q('[data-field=since] [data-edit]').click(); const f = await until(() => q('.inplace input[type=text], .inplace input[type=number]')); type('#' + f.id, '1990'); q('.inplace [data-save]').click(); await until(() => !q('.inplace') && /1990/.test(q('#says').textContent))`,
  );
  assert.ok((await time('R5')) < 1000);
  slow.api = 0;
  await change('R4', { since: year(2004) });
  await visit(`${site}/?alone#d=${D.R6}`, '#where');
  await call('DELETE', '/dreams/' + D.R7);
  await later();
  await press('ArrowRight');
  await is('R8');
  await call('POST', `/dreams/${D.R7}/restore`, {});
});

test('a list cut on its way is no list; a message sent as the page is left goes all the same', { skip }, async () => {
  await open('c=travel', 'R1');
  await later();
  await page(
    "window.net ??= fetch; window.fetch = (u, o) => String(u).endsWith('/api/list') ? Promise.resolve(new Response('{\"dreams\":[{')) : net(u, o)",
  );
  await press('ArrowRight');
  await is('R2');
  await sleep(300);
  await press('ArrowRight');
  await is('R3');
  await mend();
  await later();
  await page("hold('/api/list')");
  await press('ArrowRight');
  await is('R4');
  await page(
    "(await until(() => q('#say textarea'))).focus(); type('#say textarea', 'à bientôt'); q('#say button').click(); await wait(100); q('[data-way=\"1\"]').click()",
  );
  await is('R5');
  await page("free('/api/list'); await settled(); await wait(800)");
  assert.deepEqual(
    (await call('GET', `/dreams/${D.R4}/talk`)).messages.map(m => m.text),
    ['à bientôt'],
  );
});
