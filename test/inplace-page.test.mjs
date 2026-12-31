// A dream changed where it is read: a text, a choice, a step, a note, a time; by the mouse, a finger, the keyboard. What must
// never open anything; what is typed, never lost; another device, never erased without a word; a locked dream, never in clear.
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import './keys.mjs';
import { cdp, drag, page, PNG, skip, sleep, startChrome, stopChrome, visit } from './chrome.mjs';
import { nothingOf } from './nothing.mjs';
import { startApp } from './server.mjs';
import { center, glide, middle, touch } from './touch.mjs';
import { buildUi } from './ui.mjs';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden } from '../src/ui/garden/vault.ts';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PASS = 'quatre canards sous la pluie';
const WHY = 'Pour la lumière.\nEt le silence.';
let app, site, id, note, dir, garden;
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
const { call } = wire;
const now = async (of = id) => (await call('GET', '/list')).dreams.find(d => d.id === of);

before(async () => {
  await buildUi();
  if (skip) return;
  app = await startApp(
    ['jules', 'fanny'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW);`,
  );
  site = app.base.replace('127.0.0.1', 'localhost');
  await call('GET', '/list');
  const g = (garden = await createGarden(wire, { get: () => 0, set: () => {} }, PASS, newCode()));
  for (const title of ['Secret', 'Caché'])
    await g.save(null, 0, { title, text: 'premier texte', status: 'someday', created: '2026-01-02T03:04:05.000Z' }, []);
  dir = mkdtempSync(join(tmpdir(), 'pissenlit-inplace-'));
  writeFileSync(join(dir, 'a.png'), PNG);
  await startChrome(site, 't-jules');
  // As in a window one looks at: leaving a field is told.
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
});
after(async () => {
  await stopChrome();
  app?.stop();
  if (dir) rmSync(dir, { recursive: true, force: true });
});
const size = (width, height) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
const open = (of = id) => visit(`${site}/?${Math.random()}#d=${of}`, '.dream', '[data-field=title]');
beforeEach(async () => {
  if (skip) return;
  await cdp('Storage.clearDataForOrigin', { origin: site, storageTypes: 'local_storage' });
  await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
  await size(375, 667);
  const d = await call('POST', '/dreams', {
    title: 'Un phare',
    category: 'travel',
    since: { kind: 'unknown' },
    why: WHY,
    url: 'https://exemple.test/phare',
    steps: [
      { text: 'Choisir', done: false },
      { text: 'Partir', done: false },
    ],
    note: 'Première note',
  });
  id = d.id;
  if (!d.own.notes.length) await call('POST', `/dreams/${id}/notes`, { text: 'Première note' });
  note = (await now()).own.notes[0].id;
  await open();
});

const at = key => `[...document.querySelectorAll('[data-field]')].find(e => e.dataset.field.startsWith(${JSON.stringify(key)}))`;
const says = key => `${at(key)}.querySelector('[data-says]')`;
/** What is open: the field's key, or null. */
const opened = () => page("return q('.inplace')?.closest('[data-field]').dataset.field ?? null");
/** Opens one by its pencil, as the keyboard does. */
const pen = key =>
  page(`(await until(() => ${at(key)}?.querySelector('[data-edit]'))).click(); await until(() => ${at(key)}.querySelector('.inplace'))`);
const put = (key, v) =>
  page(
    `const t = ${at(key)}.querySelector('textarea'); t.value = ${JSON.stringify(v)}; t.dispatchEvent(new Event('input', { bubbles: true }))`,
  );
const shut = () => page("await until(() => !q('.inplace')); await settled()");
const toast = words => page(`await until(() => q('#toast').matches('.on') && q('#toast').textContent.includes(${JSON.stringify(words)}))`);
const KEYS = { Enter: 13, Escape: 27, Tab: 9, ArrowUp: 38, ' ': 32 };
async function key(k, modifiers = 0) {
  const x = {
    key: k,
    code: k,
    windowsVirtualKeyCode: KEYS[k],
    modifiers,
    ...(k === 'Enter' && !modifiers ? { text: '\r' } : k === ' ' ? { text: ' ' } : {}),
  };
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...x });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...x });
}
const mouse = (type, { x, y }, n = 1) =>
  cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: n });
async function click(on) {
  await center(on);
  const p = await middle(on);
  await mouse('mousePressed', p);
  await mouse('mouseReleased', p);
}
async function finger(on) {
  await center(on);
  await touch('touchStart', await middle(on));
  await touch('touchEnd');
  await sleep(150);
}
/**
 * A finger as Safari has it on an iPad or an iPhone, which Chrome's own does not do: the mouse's events come once the finger is
 * up, in one go, and the focus goes only to what one types or picks in: touched, a choice, its words or a button leave it nowhere.
 */
const ipad = (on, ms = 60) =>
  page(`const e = ${on}; e.scrollIntoView({ block: 'center' });
    const r = e.getBoundingClientRect(), at = { bubbles: true, cancelable: true, composed: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
    const finger = { ...at, pointerType: 'touch', pointerId: 7, isPrimary: true };
    e.dispatchEvent(new PointerEvent('pointerdown', finger));
    await wait(40);
    e.dispatchEvent(new PointerEvent('pointerup', finger));
    await wait(${ms});
    if (e.dispatchEvent(new MouseEvent('mousedown', at))) {
      const types = e.closest('textarea, select, input:not([type=radio], [type=checkbox])');
      if (types) types.focus(); else document.activeElement.blur();
    }
    e.dispatchEvent(new MouseEvent('mouseup', at));
    e.dispatchEvent(new MouseEvent('click', { ...at, detail: 1 }));
    // Chrome gives it to the choice whose words were clicked.
    if (e.closest('label')?.control === document.activeElement) document.activeElement.blur();
    await wait(80)`);
const label = v => `q('.inplace [value="${v}"]').closest('label')`;
const stored = () => page('return JSON.stringify([{ ...localStorage }, { ...sessionStorage }])');
/** The next requests with these words fail, as without a network. */
const cut = words =>
  page(
    `window.real ??= window.fetch; window.fetch = (u, o) => String(u).includes(${JSON.stringify(words)}) && o?.method !== 'GET' && o?.method ? Promise.reject(new TypeError('x')) : real(u, o)`,
  );

test('the title has its size on each screen, and nothing moves as it is opened', { skip }, async () => {
  for (const title of ['Un phare', 'Visiter les Pays-Bas à vélo', 'Traverser le Canada en train, de Halifax à Vancouver, sans se presser'])
    for (const [width, height, font] of [
      [375, 812, '24px'],
      [820, 1180, '28px'],
      [1180, 820, '28px'],
    ]) {
      await size(width, height);
      const { id: of } = await call('POST', '/dreams', { title, category: 'travel', since: { kind: 'about', at: '1994' } });
      await open(of);
      const seen = await page(`await document.fonts.ready;
        const tops = () => ['since', 'why'].map(k => q('[data-field=' + k + ']').getBoundingClientRect().top + scrollY);
        const was = tops(), h1 = getComputedStyle(q('.dream h1')).fontSize, pens = [...document.querySelectorAll('.pen')].map(e => e.getBoundingClientRect());
        q('[data-field=title] [data-edit]').click();
        const box = await until(() => q('.inplace textarea'));
        return { h1, box: getComputedStyle(box).fontSize, moved: Math.max(...tops().map((t, i) => Math.abs(t - was[i]))),
          small: pens.filter(r => r.width < 44 || r.height < 44).length, wide: document.documentElement.scrollWidth > innerWidth }`);
      const { moved, ...rest } = seen;
      assert.deepEqual(rest, { h1: font, box: font, small: 0, wide: false }, `${title}, ${width}`);
      assert.ok(moved < 0.5, `${title}, ${width}: moved by ${moved}`);
    }
});

test('a title, by the mouse: typed in its own place, saved by Enter; « Undo » puts it back', { skip }, async () => {
  await size(1200, 850);
  await center(says('title'));
  const was = await page(
    `const r = ${says('title')}.getBoundingClientRect(), s = getComputedStyle(${says('title')}); return [r.x, r.y, s.fontSize]`,
  );
  await click(says('title'));
  await page("await until(() => document.activeElement.matches('.inplace textarea'))");
  const is = await page(
    "const t = q('.inplace textarea'), s = getComputedStyle(t), r = t.getBoundingClientRect(); return [r.x + parseFloat(s.paddingLeft), r.y + parseFloat(s.paddingTop), s.fontSize]",
  );
  assert.ok(Math.abs(was[0] - is[0]) < 2 && Math.abs(was[1] - is[1]) < 4, `${was} ${is}`);
  assert.equal(is[2], was[2]);
  await put('title', 'Un phare\n breton ');
  await key('Enter');
  await shut();
  assert.equal(await page(`return ${says('title')}.textContent`), 'Un phare breton');
  assert.equal((await now()).title, 'Un phare breton');
  await toast('Enregistré');
  await page("q('#toast button').click()");
  await toast('comme avant');
  assert.equal((await now()).title, 'Un phare');
  assert.equal(await page(`return ${says('title')}.textContent`), 'Un phare');
});

test('Escape gives back what was there; an empty title is not one', { skip }, async () => {
  await pen('title');
  await put('title', 'Autre');
  await key('Escape');
  await shut();
  assert.equal(await page(`return ${says('title')}.textContent`), 'Un phare');
  assert.equal(await page(`return document.activeElement === ${at('title')}.querySelector('[data-edit]')`), true, 'the keyboard goes back');
  await pen('title');
  await put('title', '  ');
  await key('Enter');
  await page("await until(() => q('.inplace .err:not(:empty)'))");
  assert.equal(await opened(), 'title');
  assert.equal((await now()).title, 'Un phare');
});

test('several lines: Enter makes one, leaving saves; emptied, it can be said again', { skip }, async () => {
  await pen('why');
  await key('Enter');
  assert.equal(await opened(), 'why');
  await put('why', 'Un\nDeux');
  await key('Tab');
  await key('Tab');
  await key('Tab');
  await shut();
  assert.equal((await now()).why, 'Un\nDeux');
  await pen('why');
  await put('why', '');
  await key('Enter', 2);
  await shut();
  assert.equal((await now()).why ?? '', '');
  assert.match(await page(`return ${at('why')}.textContent`), /^\+ /);
  await finger(`${at('why')}.querySelector('.more')`);
  assert.equal(await opened(), 'why');
});

test('a choice is saved as it is made; from key to key, only by Enter', { skip }, async () => {
  await pen('status');
  await click("q('.inplace [value=planned]').closest('label')");
  await shut();
  assert.equal((await now()).status, 'planned');
  await pen('status');
  await page(
    "const r = q('.inplace [value=ongoing]'); r.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); r.click(); await wait(150)",
  );
  assert.equal(await opened(), 'status');
  assert.equal(await page("return q('.inplace .saves').hidden"), true, 'no button');
  await key('Enter');
  await shut();
  assert.equal((await now()).status, 'ongoing');
  // Gone through by the real arrows, then left: nothing was chosen. Space chooses.
  await pen('status');
  await key('ArrowUp');
  await sleep(100);
  assert.equal(await page("return q('.inplace :checked').value"), 'planned');
  await page("q('main').click()");
  await shut();
  assert.equal((await now()).status, 'ongoing');
  await pen('status');
  await key('ArrowUp');
  await key(' ');
  await shut();
  assert.equal((await now()).status, 'planned');
  // The one already made, touched again: it closes.
  await pen('status');
  await click("q('.inplace :checked').closest('label')");
  await shut();
  await pen('category');
  await click("q('.inplace [value=joy]').closest('label')");
  await shut();
  const d = await now();
  assert.deepEqual([d.category, d.title, d.why], ['joy', 'Un phare', WHY]);
  // One that asks for nothing more, among others that do.
  await call('PUT', '/dreams/' + id, { since: { kind: 'year', at: '2001' } });
  await open();
  await pen('since');
  await click("q('.inplace [value=unknown]').closest('label')");
  await shut();
  assert.equal((await now()).since.kind, 'unknown');
});

test('on an iPad, how likely it is: nothing touched in it closes it; the choice is there after a reload', { skip }, async () => {
  await ipad(`${at('odds')}.querySelector('[data-edit]')`);
  await page("await until(() => q('.inplace'))");
  assert.equal(await opened(), 'odds');
  await ipad("q('.inplace [name=odds][value=\"3\"]').closest('label')");
  assert.equal(await opened(), 'odds');
  assert.equal(await page("return q('.inplace [name=odds]:checked').value"), '3');
  await ipad("q('#oddsTheme')");
  // Its menu is the device's own: closed, it leaves the focus nowhere, and nothing was pressed in the page.
  await page(`const s = q('#oddsTheme'); s.value = [...s.options].find(o => !o.selected).value; window.theme = s.value;
    s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); s.blur(); await wait(150)`);
  assert.equal(await opened(), 'odds');
  const theme = await page('return theme');
  // Beside the choices, then again on one.
  await ipad("q('.inplace .edits > div')");
  await ipad("q('.inplace [name=odds][value=\"4\"]').closest('label')");
  assert.equal(await opened(), 'odds');
  await ipad("q('.inplace [data-save]')");
  await shut();
  assert.deepEqual((await now()).own.odds, { theme, level: 4 });
  await open();
  await pen('odds');
  assert.deepEqual(await page("return [q('.inplace [name=odds]:checked').value, q('#oddsTheme').value]"), ['4', theme]);
});

test('on an iPad, each choice is taken, saved, and there after a reload', { skip }, async () => {
  await call('PUT', '/dreams/' + id, { since: { kind: 'year', at: '2001' } });
  await open();
  for (const [what, v] of [
    ['status', 'planned'],
    ['category', 'joy'],
    ['since', 'unknown'],
  ]) {
    await ipad(`${at(what)}.querySelector('[data-edit]')`);
    await page("await until(() => q('.inplace'))");
    await ipad(label(v));
    await shut();
    await open();
    const d = await now();
    assert.equal(what === 'since' ? d.since.kind : d[what], v);
  }
  // One that asks for more stays, and a finger outside saves it.
  await pen('due');
  await ipad(label('year'));
  assert.equal(await opened(), 'due');
  await ipad("q('#wYear')");
  await page("type('#wYear', '2040')");
  await ipad("q('.inplace legend')");
  assert.equal(await opened(), 'due');
  await ipad("q('main h1')");
  await shut();
  assert.equal((await now()).dueOn.at, '2040');
  // Who sees it: by its button only.
  await pen('seen');
  await ipad(label('list'));
  await ipad("q('main h1')");
  assert.equal(await opened(), 'seen');
  await ipad("q('.inplace [data-save]')");
  await shut();
  assert.equal((await now()).own.audience, 'list');
});

test('on an iPad, a text: its keyboard put away saves it, as a finger outside does; its buttons do what they say', { skip }, async () => {
  for (const [key, v] of [
    ['why', 'Du doigt'],
    ['step:0', 'Du pouce'],
    ['note:', 'De la main'],
  ]) {
    await pen(key);
    await ipad("q('.inplace textarea')");
    await put(key, v);
    // Beside the words: not left.
    await ipad("q('.inplace .saves')");
    assert.ok(await opened());
    await ipad("q('main h1')");
    await shut();
  }
  const d = await now();
  assert.deepEqual([d.why, d.steps[0].text, d.own.notes[0].text], ['Du doigt', 'Du pouce', 'De la main']);
  await pen('why');
  await ipad("q('.inplace textarea')");
  await put('why', 'Rangé');
  await page('document.activeElement.blur()');
  await shut();
  assert.equal((await now()).why, 'Rangé');
  // Scrolled from the words, or pressed long, without a click nor a key: put away, the keyboard saves all the same.
  for (const [key, field, v] of [
    ['why', 'textarea', 'Glissé'],
    ['due', '#due', 'Collé'],
  ]) {
    await pen(key);
    await ipad(`q('.inplace ${field}')`);
    await page(`const e = q('.inplace ${field}'), at = { bubbles: true, pointerType: 'touch', pointerId: 7, isPrimary: true };
      type('.inplace ${field}', '${v}');
      e.dispatchEvent(new PointerEvent('pointerdown', at)); await wait(30); e.dispatchEvent(new PointerEvent('pointercancel', at)); await wait(60);
      e.blur()`);
    await shut();
  }
  assert.deepEqual([(await now()).why, (await now()).due], ['Glissé', 'Collé']);
  await pen('why');
  await put('why', 'Pour rien');
  await ipad("q('.inplace [data-no]')");
  await shut();
  assert.equal((await now()).why, 'Glissé');
});

test('on an iPad, a finger that scrolls from inside leaves it open; one that scrolls outside too', { skip }, async () => {
  const slide = on =>
    page(`const e = ${on}, at = y => ({ bubbles: true, pointerType: 'touch', pointerId: 7, isPrimary: true, clientX: 50, clientY: y });
      e.dispatchEvent(new PointerEvent('pointerdown', at(300))); await wait(30);
      e.dispatchEvent(new PointerEvent('pointercancel', at(260))); await wait(150)`);
  await pen('odds');
  await slide("q('.inplace label')");
  assert.equal(await opened(), 'odds');
  await ipad("q('.inplace [name=odds][value=\"2\"]').closest('label')");
  await slide("q('main')");
  assert.equal(await opened(), 'odds');
  await ipad("q('main h1')");
  await shut();
  assert.equal((await now()).own.odds.level, 2);
});

/** « Save » as it is seen, and as a screen reader finds it: greyed out or lit. */
const lit = () =>
  page(`await wait(30); const b = q('.inplace [data-save]');
    if (b.disabled || (b.getAttribute('aria-disabled') === 'true') !== (getComputedStyle(b).opacity === '0.5')) throw new Error(b.outerHTML);
    return b.getAttribute('aria-disabled') === 'false'`);
const ELSEWHERE = "[...document.querySelectorAll('main h2')].at(-1)";
/** The ways to leave a box: a finger on an iPad, a mouse, the keyboard. */
const LEAVE = {
  finger: () => ipad(ELSEWHERE),
  // The margin of the page: what follows may be under the box.
  mouse: async () => {
    const p = await page("const r = q('main').getBoundingClientRect(); return { x: r.x + 4, y: innerHeight / 2 }");
    await mouse('mousePressed', p);
    await mouse('mouseReleased', p);
  },
  keyboard: async () => {
    await page(
      "if (!q('.inplace').contains(document.activeElement)) q('.inplace :is(input, textarea, select):not([type=hidden])').focus()",
    );
    for (let i = 0; i < 25 && (await page("return !!q('.inplace')?.contains(document.activeElement)")); i++) await key('Tab');
  },
};
const fill = (on, v) => () =>
  page(`const i = q('.inplace ${on}'); i.value = ${JSON.stringify(v)};
    for (const e of ['input', 'change']) i.dispatchEvent(new Event(e, { bubbles: true }))`);
const pick = on => () => page(`const i = q('.inplace ${on}'); i.focus(); i.click()`);
/** Each kind of box: a change, the way back to what was there (a text goes back to its words), and what the page then says of the change. */
const BOXES = [
  ['title', fill('textarea', 'Un grand phare'), null, /Un grand phare/],
  ['why', fill('textarea', 'Autre raison'), null, /Autre raison/],
  ['url', fill('textarea', 'https://exemple.test/neuf'), null, /exemple\.test/],
  ['step:0', fill('textarea', 'Choisir bien'), null, /Choisir bien/],
  ['note:', fill('textarea', 'Note changée'), null, /Note changée/],
  ['since', () => pick('[value=year]')().then(fill('#sYear', '2003')), pick('[value=unknown]'), /2003/],
  ['due', fill('#due', 'Un jour de pluie'), fill('#due', ''), /Un jour de pluie/],
  ['odds', pick('[name=odds][value="4"]'), pick('[name=odds][value=""]'), /./],
];
/** Nothing changed: greyed out, closed by leaving it, without a word nor a request. Changed: lit, greyed again once back, saved by leaving it. */
async function kinds(way, boxes) {
  for (const [name, change, back, after] of boxes) {
    const why = `${name}, ${way}`;
    await page(`q('#toast').classList.remove('on'); window.sent = 0; window.net ??= fetch;
      window.fetch = (u, o) => { if (o?.method && o.method !== 'GET') sent++; return net(u, o); }`);
    await pen(name);
    const before = await page("return q('.inplace textarea')?.value ?? ''");
    assert.equal(await lit(), false, why);
    await page("q('.inplace [data-save]').click(); await wait(30)");
    assert.ok(await opened(), `${why}: greyed out, it does nothing`);
    await LEAVE[way]();
    await shut();
    assert.deepEqual(await page("return [sent, q('#toast').matches('.on')]"), [0, false], why);
    await pen(name);
    await change();
    assert.equal(await lit(), true, why);
    if (before) await fill('textarea', before)();
    else await back();
    assert.equal(await lit(), false, `${why}: back to what was there`);
    assert.doesNotMatch(await stored(), /"in:/, 'nor is anything kept of it');
    await change();
    assert.equal(await lit(), true, why);
    await LEAVE[way]();
    await shut();
    await toast('Annuler');
    assert.equal(await page('return sent'), 1, why);
    assert.match(await page(`return ${says(name)}.textContent`), after, why);
  }
}
for (const way of Object.keys(LEAVE))
  test(`« Save » is lit by a change only, which leaving saves: each kind of box, by the ${way}`, { skip }, async () => {
    await size(1200, 850);
    await kinds(way, BOXES);
    const d = await now();
    assert.deepEqual(
      [d.title, d.why, d.url, d.steps[0].text, d.own.notes[0].text, d.since.at, d.due, d.own.odds.level],
      ['Un grand phare', 'Autre raison', 'https://exemple.test/neuf', 'Choisir bien', 'Note changée', '2003', 'Un jour de pluie', 4],
    );
    // Given up, by the button or by Escape: nothing of it is saved.
    await pen('due');
    await fill('#due', 'Jamais')();
    if (way === 'keyboard') await key('Escape');
    else await (way === 'finger' ? ipad : click)("q('.inplace [data-no]')");
    await shut();
    assert.equal((await now()).due, 'Un jour de pluie');
  });

test('« Save » in a locked category: the same, by a finger, the mouse and the keyboard', { skip }, async () => {
  await size(1200, 850);
  for (const [i, way] of Object.keys(LEAVE).entries()) {
    const g = `Boîte ${i}`;
    await garden.load();
    await garden.save(
      null,
      0,
      { title: g, text: 'premier texte', status: 'someday', since: { kind: 'unknown', at: null }, created: '2026-01-02T03:04:05.000Z' },
      [],
    );
    await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
    await page(
      `${enter} (await until(() => entry(${JSON.stringify(g)}))).click(); await until(() => q('h1')?.textContent === ${JSON.stringify(g)})`,
    );
    // Without its words last: the title is how it is found.
    await kinds(
      way,
      BOXES.filter(([name]) => ['why', 'due', 'since', 'odds'].includes(name)),
    );
    nothingOf(['raison', 'pluie'], await stored());
  }
});

test('the time a dream came true: « Save » is lit by a change only, which leaving saves', { skip }, async () => {
  await size(1200, 850);
  await call('PUT', '/dreams/' + id, { status: 'done', doneOn: '2020', memory: 'Le vent' });
  for (const way of Object.keys(LEAVE)) {
    await open();
    await kinds(way, [
      ['on:', fill('[id$=OnYear]', '2019'), fill('[id$=OnYear]', '2020'), /2019/],
      ['memory:', fill('textarea', 'La mer'), null, /La mer/],
    ]);
    const [t] = (await now()).times;
    assert.deepEqual([t.on, t.memory], ['2019', 'La mer']);
    await call('PUT', '/dreams/' + id, { doneOn: '2020', memory: 'Le vent' });
  }
});

test('who sees it: left with nothing changed, it closes; changed, only its button saves it, and « Cancel » or Escape gives it up', {
  skip,
}, async () => {
  await size(1200, 850);
  const seen = async () => (await now()).own.audience;
  for (const way of Object.keys(LEAVE)) {
    await pen('seen');
    assert.equal(await lit(), false, way);
    await LEAVE[way]();
    await shut();
    // People, then as before: greyed out again.
    await pen('seen');
    await pick('[value=some]')();
    assert.equal(await lit(), true, way);
    await page("pick('.inplace', 'Fanny')");
    assert.equal(await lit(), true, way);
    await pick('[value=private]')();
    assert.equal(await lit(), false, way);
    await pick('[value=list]')();
    await LEAVE[way]();
    await sleep(300);
    assert.equal(await opened(), 'seen', way);
    assert.equal(await lit(), true, way);
    assert.equal(await seen(), 'private');
    if (way === 'keyboard') {
      await page("q('.inplace :checked').focus()");
      await key('Escape');
    } else await (way === 'finger' ? ipad : click)("q('.inplace [data-no]')");
    await shut();
    assert.equal(await seen(), 'private');
  }
  // Shown to someone: the same people again is no change, a name typed and not chosen is something to lose.
  await pen('seen');
  await pick('[value=some]')();
  await page("pick('.inplace', 'Fanny')");
  await ipad("q('.inplace [data-save]')");
  await shut();
  assert.equal(await seen(), 'some');
  await open();
  await pen('seen');
  assert.equal(await lit(), false);
  await page("q('.inplace .pick .x').click()");
  assert.equal(await lit(), true, 'taken away');
  await page("pick('.inplace', 'Fanny')");
  assert.equal(await lit(), false, 'and put back');
  await page("type('.inplace [data-typed]', 'Quelqu')");
  assert.equal(await lit(), true, 'typed');
  await ipad(ELSEWHERE);
  await sleep(200);
  assert.equal(await opened(), 'seen');
  await page("type('.inplace [data-typed]', '')");
  await ipad(ELSEWHERE);
  await shut();
  assert.equal((await now()).own.shares.length, 1);
});

test('who sees it: someone added then taken away again leaves it open, by the finger, the mouse and the keyboard', { skip }, async () => {
  await size(1200, 850);
  await call('PUT', '/dreams/' + id, { audience: 'some', shares: [] });
  await open();
  const x = "q('.inplace .pick .x')";
  await pen('seen');
  for (const by of [ipad, click, on => page(`${on}.focus()`).then(() => key('Enter'))]) {
    await page("pick('.inplace', 'Fanny')");
    assert.equal(await lit(), true);
    await by(x);
    await sleep(200);
    assert.equal(await opened(), 'seen');
    assert.equal(await lit(), false);
  }
  // A name typed, then emptied by Escape: nothing to save any more.
  await page("q('.inplace [data-typed]').focus(); type('.inplace [data-typed]', 'Fa')");
  assert.equal(await lit(), true);
  await key('Escape');
  await key('Escape');
  assert.equal(await page("return q('.inplace [data-typed]').value"), '');
  assert.equal(await lit(), false);
});

test('a dream come true on a day not known: today is offered, saved by the button and not by leaving it', { skip }, async () => {
  await call('PUT', '/dreams/' + id, { status: 'done', doneOn: '2020' });
  app.sql('DB', `UPDATE dreams SET done_on=NULL WHERE id='${id}'`);
  await open();
  await pen('on:');
  assert.equal(await lit(), true);
  await ipad(ELSEWHERE);
  await shut();
  assert.equal((await now()).times[0].on, '');
  await pen('on:');
  await ipad("q('.inplace [data-save]')");
  await shut();
  assert.match((await now()).times[0].on, /^\d{4}-\d\d-\d\d$/);
});

test('replaced what another device put there, by what was there before, and refused: it is still to save', { skip }, async () => {
  await pen('title');
  await call('PUT', '/dreams/' + id, { title: 'Ailleurs' });
  await put('title', 'Ici');
  await key('Enter');
  await page("await until(() => q('.inplace .err:not(:empty)'))");
  await put('title', 'Un phare');
  await page(`window.net ??= fetch; window.fetch = (u, o) => o?.method === 'PUT' ? Promise.resolve(new Response(JSON.stringify({ error: 'non' }), { status: 429 })) : net(u, o);
    q('.inplace [data-save]').click(); await wait(300)`);
  assert.equal(await lit(), true);
  await page("window.fetch = net; q('.inplace [data-save]').click()");
  await shut();
  assert.equal((await now()).title, 'Un phare');
});

test('captures: « Save » greyed out, then lit', { skip: skip || !process.env.SHOTS }, async () => {
  for (const [name, width, height] of [
    ['ordi', 1200, 850],
    ['tel', 375, 667],
  ])
    for (const scheme of ['light', 'dark']) {
      await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: scheme }] });
      await size(width, height);
      for (const [key, change] of [
        ['due', fill('#due', 'Un jour de pluie')],
        ['seen', pick('[value=list]')],
      ]) {
        await open();
        await pen(key);
        for (const step of ['grise', 'allume']) {
          if (step === 'allume') await change();
          await center("q('.inplace .saves')");
          await sleep(300);
          const { data } = await cdp('Page.captureScreenshot', { format: 'jpeg', quality: 60 });
          writeFileSync(`${process.env.SHOTS}/${key}-${step}-${name}-${scheme}.jpg`, data, 'base64');
        }
        // Or it comes back with the next one.
        await page("q('.inplace [data-no]').click()");
        await shut();
      }
    }
  await cdp('Emulation.setEmulatedMedia', { features: [] });
});

test('after a choice is touched on an iPad, Escape gives it up and Enter saves it, though the focus is nowhere', { skip }, async () => {
  const four = "q('.inplace [name=odds][value=\"4\"]').closest('label')";
  await pen('odds');
  await ipad(four);
  assert.equal(await page('return document.activeElement === document.body'), true);
  await key('Escape');
  await shut();
  assert.equal((await now()).own.odds, null);
  await pen('odds');
  await ipad(four);
  await key('Enter');
  await shut();
  assert.equal((await now()).own.odds.level, 4);
  // Who sees it: never by Enter.
  await pen('seen');
  await ipad(label('list'));
  await key('Enter');
  await sleep(200);
  assert.equal(await opened(), 'seen');
  await key('Escape');
  await shut();
  assert.equal((await now()).own.audience, 'private');
});

test('a step, a note, and the box that ticks', { skip }, async () => {
  await finger(says('step:0'));
  assert.equal(await opened(), 'step:0:Choisir');
  await put('step:0', 'Choisir le mois');
  await key('Enter');
  await shut();
  await page("q('[data-step]').click(); await settled()");
  assert.deepEqual((await now()).steps, [
    { text: 'Choisir le mois', done: true },
    { text: 'Partir', done: false },
  ]);
  await pen('note:');
  await put('note:', 'Note revue');
  await page("q('.inplace [data-save]').click()");
  await shut();
  const { notes } = (await now()).own;
  assert.deepEqual([notes.length, notes[0].id, notes[0].text], [1, note, 'Note revue']);
});

/** Presses a point of a step's line: `x` of the way between its words' pencil and its end, `y` pixels from its top. */
async function beside(n, x, y, by) {
  const line = `document.querySelectorAll('.steps .chk')[${n}]`;
  await center(line);
  await middle(line);
  const p = await page(
    `const r = ${line}.getBoundingClientRect(), from = ${line}.querySelector('.pen').getBoundingClientRect().right; return { x: from + (r.right - from) * ${x}, y: r.y + ${y} }`,
  );
  if (by === 'finger') {
    await touch('touchStart', p);
    await touch('touchEnd');
  } else {
    await mouse('mousePressed', p);
    await mouse('mouseReleased', p);
  }
  await sleep(150);
}
test('a step opens wherever its line is touched, beside its words too; its box only ticks', { skip }, async () => {
  for (const by of ['finger', 'mouse']) {
    await size(by === 'finger' ? 375 : 1200, 760);
    for (const [x, y] of [
      [0.5, 23],
      [0.5, 2],
      [0.5, 44],
    ]) {
      await beside(1, x, y, by);
      assert.equal(await opened(), 'step:1:Partir', `${by} ${x} ${y}`);
      await key('Escape');
      await shut();
    }
  }
  await beside(1, 0.5, 23, 'mouse');
  await put('step:1', 'Partir tôt');
  await key('Enter');
  await shut();
  await click("document.querySelectorAll('.steps .tick')[0]");
  await page('await settled()');
  assert.equal(await opened(), null);
  assert.deepEqual((await now()).steps, [
    { text: 'Choisir', done: true },
    { text: 'Partir tôt', done: false },
  ]);
  // The box, wider than it looks, stops before the words: their first letter does not tick.
  assert.equal(
    await page(
      `const w = ${says('step:0')}.getBoundingClientRect(); return document.elementFromPoint(w.left + 0.5, w.y + w.height / 2).closest('.tick') === null && q('.steps .tick').getBoundingClientRect().right <= w.left`,
    ),
    true,
  );
  // Nor do its buttons, nor a finger that slides from beside its words.
  await page("q('.steps [data-do=down]').click(); await settled()");
  assert.equal(await opened(), null);
  const line = await page("const r = q('.steps .chk').getBoundingClientRect(); return { x: r.right - 60, y: r.y + r.height / 2 }");
  await touch('touchStart', line);
  await glide(p => touch('touchMove', p), line, { x: line.x - 80, y: line.y });
  await touch('touchEnd');
  await sleep(150);
  assert.equal(await opened(), null);
  // What is beside another text is not that text: only a step has a line of its own.
  const p = await page(`const r = ${at('title')}.getBoundingClientRect(); return { x: r.right - 5, y: r.y + r.height / 2 }`);
  await mouse('mousePressed', p);
  await mouse('mouseReleased', p);
  await sleep(150);
  assert.equal(await opened(), null);
});

test('with a mouse, the pencils are there without being looked for: pale, then full on the line it is on', { skip }, async () => {
  await size(1200, 850);
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  try {
    await open();
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
    // What is for a mouse, as if there was one: the machine of the tests may have none.
    const rules = await page(
      "const l = [...document.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch { return []; } }).filter(r => r.media?.mediaText.includes('hover: hover')); for (const r of l) r.media.mediaText = 'all'; return l.length",
    );
    assert.ok(rules > 0);
    const seen = () => page("return [...document.querySelectorAll('.pen')].map(b => Number(getComputedStyle(b).opacity))");
    const all = await seen();
    // Enough to be made out: 3 to 1 on a light page.
    assert.ok(all.length > 5 && all.every(o => o >= 0.7 && o < 1), String(all));
    await center(says('step:0'));
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...(await middle(says('step:0'))) });
    await page(`await until(() => getComputedStyle(${at('step:0')}.querySelector('.pen')).opacity === '1')`);
    assert.equal((await seen()).filter(o => o === 1).length, 1);
  } finally {
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  }
});

test('the steps of a dream come true: their words are changed, and nothing else', { skip }, async () => {
  const steps = [
    { text: 'Choisir', done: true },
    { text: 'Partir', done: false },
  ];
  for (const more of [{}, { again: true }]) {
    await call('PUT', '/dreams/' + id, { status: 'done', doneOn: '2020-05', steps, ...more });
    await open();
    assert.deepEqual(
      await page(
        "return ['[data-grip]', '[data-unstep]', '#addStep', '.steps input:not(:disabled)'].map(s => document.querySelectorAll(s).length)",
      ),
      [0, 0, 0, 0],
    );
    await click("document.querySelectorAll('.steps .tick')[1]");
    assert.equal(await opened(), null);
    await finger(says('step:1'));
    assert.equal(await opened(), 'step:1:Partir');
    await put('step:1', 'Partir tôt');
    await key('Enter');
    await shut();
    const d = await now();
    assert.deepEqual([d.status, d.steps], ['done', [steps[0], { text: 'Partir tôt', done: false }]]);
    await toast('Enregistré');
    await page("q('#toast button').click()");
    await toast('redevenu comme avant');
    assert.deepEqual((await now()).steps, steps);
    await pen('step:0');
    await key('Escape');
    await shut();
  }
});

test('a step of a dream come true, changed without a network and gone meanwhile: its words are in the field of a new note', {
  skip,
}, async () => {
  const done = steps => call('PUT', '/dreams/' + id, { status: 'done', doneOn: '2020-05', steps });
  await done([{ text: 'Partir', done: true }]);
  await open();
  await cut('/dreams/');
  await pen('step:0');
  await put('step:0', 'Partir tôt');
  await key('Enter');
  await page("await until(() => q('.inplace .err:not(:empty)'))");
  await done([{ text: 'Rester', done: true }]);
  await open();
  await toast('encore ici');
  assert.equal(await page("return q('#addNote textarea').value"), 'Partir tôt');
  assert.equal(await opened(), null);
  assert.deepEqual((await now()).steps, [{ text: 'Rester', done: true }]);
});

test('a step gone meanwhile, and the page drawn again at once: its words are not erased, nor the note already begun', {
  skip,
}, async () => {
  for (const status of [{ status: 'done', doneOn: '2020-05' }, { status: 'someday' }]) {
    const field = status.doneOn ? '#addNote textarea' : '#addStep input',
      steps = l => call('PUT', '/dreams/' + id, { ...status, steps: l.map(text => ({ text, done: false })) });
    for (const begun of ['', 'déjà commencé']) {
      await steps(['Partir', 'Rester']);
      await open();
      if (begun) await page(`type('${field}', '${begun}')`);
      await pen('step:0');
      await put('step:0', 'Partir tôt');
      await steps(['Rester']);
      await page("q('.inplace [data-save]').click(); await until(() => q('.inplace .err:not(:empty)'))");
      await pen('title');
      await put('title', 'Un phare ' + (begun ? 'rouge' : 'blanc'));
      await page(`${at('title')}.querySelector('[data-save]').click(); await until(() => !q('.inplace')); await settled()`);
      assert.equal(await page(`return q('${field}').value`), begun || 'Partir tôt');
      if (!begun) continue;
      // It waits for that field to be free.
      await page(`type('${field}', '')`);
      await open();
      assert.equal(await page(`return q('${field}').value`), 'Partir tôt');
    }
  }
});

test('a dream come true, of someone else: nothing to change its steps by', { skip }, async () => {
  await call('PUT', '/dreams/' + id, {
    status: 'done',
    doneOn: '2020-05',
    audience: 'some',
    shares: [{ kind: 'member', id: 'm-fanny' }],
  });
  const shared = await (await fetch(app.base + '/api/shared', { headers: { cookie: 'pl_session=t-fanny' } })).json();
  await cdp('Network.setCookie', { name: 'pl_session', value: 't-fanny', url: site });
  try {
    await visit(`${site}/?${Math.random()}#l=${shared[0].id}&d=${id}`, '.steps');
    assert.deepEqual(
      await page("return ['.steps li', '[data-edit]', '[data-field]'].map(s => document.querySelectorAll(s).length)"),
      [2, 0, 0],
    );
  } finally {
    await cdp('Network.setCookie', { name: 'pl_session', value: 't-jules', url: site });
  }
});

test('on an iPad, the day a dream came true, and how likely a locked one is: the finger chooses, and it stays', { skip }, async () => {
  await call('PUT', '/dreams/' + id, { status: 'done', doneOn: '2020-05', memory: 'Le vent' });
  await open();
  await pen('on:');
  await ipad("q('.inplace legend')");
  await ipad("q('.inplace [id$=Kind]')");
  await page("type('.inplace [id$=Kind]', 'year'); document.activeElement.blur(); await wait(150)");
  assert.match(await opened(), /^on:/);
  await ipad("q('.inplace [data-save]')");
  await shut();
  assert.equal((await now()).times[0].on, '2020');
  await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
  const likely = level => `q('.inplace [name=odds][value="${level}"]')`;
  for (const [was, level] of [
    ['', '3'],
    ['3', ''],
  ]) {
    await page(`${enter} entry('Caché').click(); await until(() => q('.dream'))`);
    await pen('odds');
    assert.equal(await page(`return ${likely(was)}.checked`), true);
    await ipad(`${likely(level)}.closest('label')`);
    assert.equal(await opened(), 'odds');
    await ipad("q('main h1')");
    await shut();
    await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
  }
});

test('the memory of a dream come true: its day, thanks to whom, the words', { skip }, async () => {
  await call('PUT', '/dreams/' + id, { status: 'done', doneOn: '2020-05', memory: 'Le vent' });
  await open();
  await pen('memory:');
  await put('memory:', 'Le vent\ntoute la nuit');
  await page("q('.inplace [data-save]').click()");
  await shut();
  await pen('thanks:');
  await put('thanks:', 'Noa');
  await key('Enter');
  await shut();
  const [t] = (await now()).times;
  assert.deepEqual([t.on, t.thanks, t.memory], ['2020-05', 'Noa', 'Le vent\ntoute la nuit']);
});

test('a finger opens a text; one that slides, scrolls, or stays does not, nor one that lets go of a selection', { skip }, async () => {
  await finger(says('why'));
  assert.equal(await opened(), 'why');
  await page("q('.inplace [data-no]').click()");
  await shut();
  for (const [dx, dy] of [
    [-40, 0],
    [0, -120],
  ]) {
    await center(says('why'));
    const a = await middle(says('why'));
    await touch('touchStart', a);
    await glide(p => touch('touchMove', p), a, { x: a.x + dx, y: a.y + dy });
    await touch('touchEnd');
    await sleep(200);
    assert.equal(await opened(), null, `${dx} ${dy}`);
  }
  await center(says('why'));
  await touch('touchStart', await middle(says('why')));
  await sleep(700);
  await touch('touchEnd');
  await sleep(200);
  assert.equal(await opened(), null, 'held');
});

test('the mouse that selects, a link, a photo let go there: nothing opens', { skip }, async () => {
  await size(1200, 850);
  await center(says('why'));
  const r = await page(`const p = ${says('why')}.getBoundingClientRect(); return { x: p.x + 3, y: p.y + 12 }`);
  await mouse('mousePressed', r);
  await glide(p => cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...p, button: 'left', buttons: 1 }), r, { x: r.x + 90, y: r.y });
  await mouse('mouseReleased', { x: r.x + 90, y: r.y });
  await sleep(100);
  assert.ok(await page('return getSelection().toString().length > 2'), 'selected');
  assert.equal(await opened(), null);
  await click(says('title'));
  await sleep(100);
  assert.equal(await opened(), null, 'the click that lets go of a selection');
  await page("getSelection().removeAllRanges(); q('.url a').addEventListener('click', e => e.preventDefault())");
  await click("q('.url a')");
  assert.equal(await opened(), null);
  await drag('h1', { files: [join(dir, 'a.png')] });
  await page("await until(() => q('#big img')); await settled()");
  assert.equal(await opened(), null);
  assert.equal((await now()).photos.length, 1);
});

test('refused: the words stay, and why; sent again, they are saved', { skip }, async () => {
  await cut('/dreams/');
  await pen('why');
  await put('why', 'à ne pas perdre');
  await page("q('.inplace [data-save]').click(); await until(() => q('.inplace .err:not(:empty)'))");
  assert.equal(await page("return q('.inplace textarea').value"), 'à ne pas perdre');
  assert.equal((await now()).why, WHY);
  // The page loaded again, without a network still.
  await open();
  assert.equal(await page("return (await until(() => q('.inplace textarea'))).value"), 'à ne pas perdre');
  await page("q('.inplace [data-save]').click()");
  await shut();
  assert.equal((await now()).why, 'à ne pas perdre');
  assert.doesNotMatch(await stored(), /à ne pas perdre/);
});

test('the page left while typing: saved on the way; refused, it waits on the dream’s page', { skip }, async () => {
  await pen('title');
  await put('title', 'Parti');
  await page("location.hash = 'c=travel'; await until(() => q('.list')); await settled()");
  assert.equal((await now()).title, 'Parti');
  await open();
  await pen('title');
  await put('title', 'Resté');
  await cut('/dreams/');
  await page("location.hash = 'c=travel'; await until(() => q('.list'))");
  await toast('');
  await page(`window.fetch = real; location.hash = 'd=${id}'; await until(() => q('.inplace textarea')?.value === 'Resté')`);
  await page("q('.inplace [data-save]').click()");
  await shut();
  assert.equal((await now()).title, 'Resté');
});

test('changed on another device meanwhile: both are shown, and a button chooses; elsewhere in the dream, both stay', { skip }, async () => {
  await pen('title');
  await call('PUT', '/dreams/' + id, { title: 'Ailleurs', why: 'Autre raison' });
  await put('title', 'Ici');
  await key('Enter');
  await page("await until(() => q('.inplace .err:not(:empty)'))");
  assert.match(await page("return q('.inplace').textContent"), /Ailleurs/);
  assert.equal((await now()).title, 'Ailleurs');
  await page("q('.inplace [data-no]').click()");
  await shut();
  assert.equal(await page(`return ${says('title')}.textContent`), 'Ailleurs');
  await pen('title');
  await call('PUT', '/dreams/' + id, { title: 'Encore ailleurs' });
  await put('title', 'Ici');
  await key('Enter');
  await page("await until(() => q('.inplace .err:not(:empty)')); q('.inplace [data-save]').click()");
  await shut();
  assert.equal((await now()).title, 'Ici');
  await call('PUT', '/dreams/' + id, { url: 'https://exemple.test/autre' });
  await pen('why');
  await put('why', 'Les deux');
  await page("q('.inplace [data-save]').click()");
  await shut();
  const d = await now();
  assert.deepEqual([d.title, d.why, d.url], ['Ici', 'Les deux', 'https://exemple.test/autre']);
});

test('who sees it: only by its button; deleted: only once it is confirmed', { skip }, async () => {
  await pen('seen');
  await page("const r = q('.inplace [value=list]'); r.click(); await wait(100)");
  await page("q('main').click(); q('.pen').focus(); await wait(300)");
  assert.equal(await opened(), 'seen');
  assert.equal((await now()).own.audience, 'private');
  await page("q('.inplace [data-save]').click()");
  await shut();
  assert.equal((await now()).own.audience, 'list');
  await page("window.confirm = m => { window.said = m; return false; }; q('#remove').click(); await wait(200)");
  assert.match(await page('return said'), /Un phare.*30/);
  assert.ok(await now());
  await page("window.confirm = () => true; q('#remove').click(); await until(() => !q('.dream')); await settled()");
  assert.equal(await now(), undefined);
});

test('a new category made from there: the dream goes in it', { skip }, async () => {
  await pen('category');
  await click("q('.inplace [data-new]')");
  await page("await until(() => q('dialog #catName')); type('#catName', 'Grands espaces')");
  await click("q('dialog .btn:not([type=button])')");
  await page("await until(() => !q('dialog'))");
  await shut();
  assert.match(await page(`return ${says('category')}.textContent`), /Grands espaces/);
  assert.equal((await now()).custom.name ?? 'Grands espaces', 'Grands espaces');
  assert.ok((await now()).custom);
});

test('Undo: of a link that was given its https://; of a category, with its place among the priorities', { skip }, async () => {
  await pen('url');
  await put('url', 'exemple.test/autre');
  await key('Enter');
  await shut();
  assert.equal((await now()).url, 'https://exemple.test/autre');
  await page("q('#toast button').click()");
  await toast('comme avant');
  assert.equal((await now()).url, 'https://exemple.test/phare');
  const other = (await call('POST', '/dreams', { title: 'Après', category: 'travel', since: { kind: 'unknown' } })).id;
  const order = async () => {
    const [a, b] = [await now(), await now(other)].map(d => d.own.rank);
    return a < b;
  };
  await open();
  assert.equal(await order(), true);
  await pen('category');
  await click("q('.inplace [value=joy]').closest('label')");
  await shut();
  await page("q('#toast button').click()");
  await toast('comme avant');
  assert.deepEqual([(await now()).category, await order()], ['travel', true]);
});

test('a late answer leaves alone what was typed since', { skip }, async () => {
  await pen('title');
  await put('title', 'Un');
  await page(
    `hold('/dreams/'); location.hash = 'c=travel'; await until(() => q('.list')); await asked('/dreams/'); location.hash = 'd=${id}'; await until(() => q('.inplace textarea'))`,
  );
  await put('title', 'Deux');
  await page("free('/dreams/'); await settled()");
  await open();
  assert.equal(await page("return (await until(() => q('.inplace textarea'))).value"), 'Deux');
  await page("q('.inplace [data-save]').click()");
  await page("await wait(200); if (q('.inplace [data-stuck], .inplace[data-stuck]')) q('.inplace [data-save]').click()");
  await shut();
  assert.equal((await now()).title, 'Deux');
});

test('what can no longer be changed there stops nothing, and is not read as words', { skip }, async () => {
  await cut('/dreams/');
  await pen('due');
  await page(
    "const i = q('.inplace input:not([type=radio])') ?? q('.inplace input'); q('#due').value = 'bientôt'; q('#due').dispatchEvent(new Event('input', { bubbles: true })); q('.inplace [data-save]').click(); await until(() => q('.inplace .err:not(:empty)'))",
  );
  await call('PUT', '/dreams/' + id, { status: 'done', doneOn: '2020' });
  await open();
  assert.deepEqual([await opened(), await page("return q('#addNote textarea').value"), await stored()], [null, '', '[{},{}]']);
});

test('who sees it, chosen but not saved, then changed elsewhere: said, and not widened by Enter', { skip }, async () => {
  await pen('seen');
  await page("q('.inplace [value=list]').click(); q('.inplace [value=list]').focus()");
  await key('Enter');
  await sleep(200);
  assert.equal((await now()).own.audience, 'private');
  await call('PUT', '/dreams/' + id, { audience: 'some', shares: [{ kind: 'member', id: 'm-fanny' }] });
  await open();
  await page("await until(() => q('.inplace .err:not(:empty)'))");
  assert.match(await page("return q('.inplace [data-why]').textContent"), /Fanny/);
  assert.equal((await now()).own.audience, 'some');
});

test('a phone’s keyboard, and the message at the bottom, never cover what is open', { skip }, async () => {
  await center(says('url'));
  await pen('url');
  // The keyboard comes: what is seen is half as high.
  await page(
    "Object.defineProperty(visualViewport, 'height', { value: 330, configurable: true }); visualViewport.dispatchEvent(new Event('resize')); await wait(100)",
  );
  assert.ok((await page("return q('.inplace .saves').getBoundingClientRect().bottom")) <= 330);
  await page("delete visualViewport.height; q('.inplace [data-no]').click(); await until(() => !q('.inplace'))");
  await pen('title');
  await put('title', 'Un message');
  await key('Enter');
  await shut();
  await toast('Enregistré');
  await page('scrollTo(0, 1e6)');
  await pen('seen');
  await page('await wait(100)');
  const r = await page(
    "const t = q('#toast'), b = q('.inplace').getBoundingClientRect(); return !t.matches('.on') || b.bottom <= t.getBoundingClientRect().top",
  );
  assert.equal(r, true);
});

const enter = `await until(() => q('#gPass')); q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => entry('Secret'));`;
test('a locked dream: nothing in clear, and what is being typed as the garden closes comes back', { skip }, async () => {
  await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
  await page(`${enter} entry('Secret').click(); await until(() => q('.dream'))`);
  await pen('why');
  await put('why', 'mots défendus');
  nothingOf(['défendus', 'Secret'], await stored());
  await page("q('[data-shut]').click(); await until(() => q('#gPass')); await settled()");
  nothingOf(['défendus', 'Secret'], await stored());
  nothingOf('défendus', await page('return document.documentElement.outerHTML'));
  // The door gives back the page it was closed on.
  await page(
    `q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('.dream') && (q('.inplace textarea')?.value === 'mots défendus' || ${says('why')}.textContent === 'mots défendus'))`,
  );
  await page("q('.inplace [data-save]')?.click()");
  await shut();
  assert.equal(await page(`return ${says('why')}.textContent`), 'mots défendus');
  await page(`location.hash = 'c=garden'; await until(() => entry('Secret'))`);
  await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
  await page(`${enter} entry('Secret').click(); await until(() => ${says('why')}?.textContent === 'mots défendus')`);
  nothingOf(['défendus', 'Secret'], await stored());
});

test('into a locked category: asked first, and nothing of it stays in this browser', { skip }, async () => {
  await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
  await page(`${enter} location.hash = 'd=${id}'; await until(() => q('.dream'))`);
  await page('window.confirm = m => { (window.asks ??= []).push(m); return false; }');
  await pen('category');
  await click("q('.inplace [value=garden]').closest('label')");
  await page('await wait(400); await settled()');
  // Asked by a question of the browser, or by one of the page.
  if (await page("return !!q('dialog[open]')")) await page("(q('dialog [data-no]') ?? q('dialog .ghost')).click(); await wait(200)");
  else assert.ok(await page('return window.asks?.length'), 'asked');
  assert.equal((await now()).category, 'travel');
});

test('into a locked category: nothing else unsaved is left behind, nor typed meanwhile; closed, its name goes', { skip }, async () => {
  await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
  await page(`${enter} location.hash = 'd=${id}'; await until(() => q('.dream')); window.confirm = () => true`);
  await cut('/dreams/');
  await pen('why');
  await put('why', 'pas encore gardé');
  await page("q('.inplace [data-save]').click(); await until(() => q('.inplace .err:not(:empty)'))");
  await pen('category');
  await click(`${at('category')}.querySelector('[value=garden]').closest('label')`);
  await page(`await until(() => ${at('category')}.querySelector('.err'))`);
  assert.equal((await now()).category, 'travel');
  await page(
    `window.fetch = real; ${at('category')}.querySelector('[data-no]').click(); ${at('why')}.querySelector('[data-save]').click()`,
  );
  await shut();
  await pen('category');
  await page(
    "hold('/garden'); q('.inplace [value=garden]').click(); await until(() => q('main').inert); free('/garden'); await until(() => !q('main').inert && !q('.inplace')); await settled()",
  );
  assert.equal(await now(), undefined);
  assert.equal(await page(`return ${says('why')}.textContent`), 'pas encore gardé');
  nothingOf(['pas encore', 'phare'], await stored());
});

test('left and come back to during that move: nothing can be typed there; a message begun stops it; « no » gives the keyboard back', {
  skip,
}, async () => {
  await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
  await page(`${enter} location.hash = 'd=${id}'; await until(() => q('.dream')); window.confirm = () => false`);
  await page("type('#addNote textarea', 'un mot')");
  const lock = "q('.inplace [value=garden]').click();";
  await pen('category');
  await page(`${lock} await until(() => q('.inplace .err:not(:empty)')); q('.inplace [data-no]').click()`);
  await page("type('#addNote textarea', '')");
  await pen('category');
  await page(`${lock} await until(() => !q('.inplace'))`);
  assert.equal(await page(`return document.activeElement === ${at('category')}.querySelector('[data-edit]')`), true);
  await pen('category');
  await page(`window.confirm = () => true; hold('/garden'); ${lock} await asked('/garden'); location.hash = 'c=travel'; await until(() => q('.list'));
    location.hash = 'd=${id}'; await until(() => q('.dream') && q('main').inert); free('/garden');
    await until(() => q('.dream') && !location.hash.includes('${id}') && !q('main').inert); await settled()`);
  assert.equal(await now(), undefined);
});

test('a choice saved just as the page was left asks nothing; Undo of a step leaves its twin alone', { skip }, async () => {
  await cut('/dreams/');
  await pen('status');
  await page("q('.inplace [value=planned]').click(); await until(() => q('.inplace .err:not(:empty)'))");
  await call('PUT', '/dreams/' + id, {
    status: 'planned',
    steps: [
      { text: 'A', done: false },
      { text: 'A', done: false },
    ],
  });
  await open();
  await sleep(200);
  assert.deepEqual([await opened(), await stored()], [null, '[{},{}]']);
  await pen('step:1');
  await put('step:1', 'B');
  await key('Enter');
  await shut();
  await page("q('#toast button').click()");
  await toast('comme avant');
  assert.deepEqual(
    (await now()).steps.map(s => s.text),
    ['A', 'A'],
  );
});

test('a step renamed, no answer, then its former name again: it has it back', { skip }, async () => {
  await call('PUT', '/dreams/' + id, {
    steps: [
      { text: 'un', done: false },
      { text: 'deux', done: false },
    ],
  });
  await open();
  await pen('step:0');
  await put('step:0', 'uno');
  await page(
    "const f = window.fetch; window.fetch = async (u, o) => { await f(u, o); throw new TypeError('x'); }; q('.inplace [data-save]').click(); await until(() => q('.inplace .err:not(:empty)')); window.fetch = f",
  );
  assert.equal((await now()).steps[0].text, 'uno');
  await put('step:0', 'un');
  await key('Enter');
  await shut();
  assert.deepEqual(
    (await now()).steps.map(s => s.text),
    ['un', 'deux'],
  );
});

test('a word being composed as the page is left holds nothing back', { skip }, async () => {
  await pen('why');
  await page(
    `q('.inplace textarea').dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })); location.hash = 'c=travel'; await until(() => q('.list')); location.hash = 'd=${id}'; await until(() => q('.dream'))`,
  );
  await pen('status');
  await page("q('.inplace [value=planned]').click()");
  await shut();
  assert.equal((await now()).status, 'planned');
});

test('the garden closed while its categories are offered: only « Locked » is', { skip }, async () => {
  await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
  const name = await page(`${enter} location.hash = 'd=${id}'; await until(() => q('.dream')); return true`);
  assert.ok(name);
  await pen('category');
  const open1 = await page("return q('.inplace .menu').textContent");
  await page("dispatchEvent(new Event('pagehide')); await wait(100)");
  const shut1 = await page("return [q('.inplace .menu').textContent, q('.inplace [value=garden]').closest('label').textContent]");
  assert.match(shut1[1], /Verrouill/);
  await page("q('.inplace :checked').click(); await until(() => !q('.inplace'))");
  await pen('category');
  assert.equal(await page("return q('.inplace .menu').textContent"), shut1[0], open1);
});

test('in the twelve languages, on a phone: nothing sticks out, read or being changed', { skip }, async () => {
  for (const lang of ['fr', 'en', 'es', 'de', 'it', 'pt', 'ht', 'ru', 'zh', 'ja', 'ko', 'hi']) {
    await cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
    await open();
    const wide = 'document.documentElement.scrollWidth';
    assert.equal(await page(`return ${wide}`), 375, lang);
    for (const k of ['title', 'since', 'due', 'odds', 'seen']) {
      await pen(k);
      assert.equal(await page(`return ${wide}`), 375, `${lang} ${k}`);
      const out = await page(
        "return [...document.querySelectorAll('.inplace button')].filter(b => b.getBoundingClientRect().right > 375 || !b.textContent.trim()).length",
      );
      assert.equal(out, 0, `${lang} ${k}`);
      await page("q('.inplace [data-no]').click(); await until(() => !q('.inplace'))");
    }
    assert.ok(await page("return [...document.querySelectorAll('.pen')].every(b => b.getAttribute('aria-label').length > 2)"), lang);
  }
});
