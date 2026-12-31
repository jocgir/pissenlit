// « All my dreams », in a Chrome without a window: every dream on one page, in the order chosen; the search, the status and the
// categories to keep; from one dream to the next in that order, and back; someone else's list; several hundred dreams. And those of the
// locked categories: among the others everywhere while the garden is open, and nothing of them once it closes.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import './keys.mjs';
import { cdp, page, PNG, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { nothingOf } from './nothing.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';
const year = y => ({ kind: 'year', at: String(y), about: null });
let app, site;
async function send(method, path, body, token, who = 'jules') {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { cookie: `pl_session=t-${who}`, ...(token ? { [TOKEN_HEADER]: token } : {}) },
    body,
  });
  assert.ok(r.ok, `${method} ${path}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
const wireOf = who => ({
  call: async (m, p, b, t) => JSON.parse(Buffer.from(await send(m, p, b === undefined ? undefined : JSON.stringify(b), t, who)).toString()),
  bytes: (p, b, t) => send(b ? 'PUT' : 'GET', p, b, t, who),
});
const wire = wireOf('jules'),
  { call } = wire;
const size = (width, height) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
const shot = async name => {
  if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
};

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(
    ['jules', 'fanny', 'many'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW);`,
  );
  site = app.base.replace('127.0.0.1', 'localhost');
  await call('GET', '/list');
  // Added in this order; the oldest first: Zèbre, Étoile, Abeille, Montagne.
  for (const [title, category, y, more] of [
    ['Montagne', 'travel', 2006, { audience: 'list' }],
    ['Zèbre', 'nature', 2001, { audience: 'list', status: 'planned', dueOn: { kind: 'year', at: '2190' } }],
    ['Abeille', 'nature', 2004, { audience: 'private' }],
    ['Étoile', 'travel', 2002, { audience: 'list', dueOn: { kind: 'year', at: '2180' } }],
    ['Trouvaille', 'travel', 2003, { inbox: true }],
  ])
    await call('POST', '/dreams', { title, category, since: year(y), ...more });
  await call('PUT', '/list', { shares: [{ kind: 'member', id: 'm-fanny' }] });
  const g = await createGarden(wire, { get: () => 0, set: () => {} }, PASS, newCode());
  for (const [title, y] of [
    ['Secret A', 2000],
    ['Secret B', 2003],
  ])
    await g.save(null, 0, { title, text: '', since: year(y), status: 'someday', created: '2026-01-02T03:04:05.000Z' }, []);
  await startChrome(site, 't-jules');
});
after(async () => {
  await stopChrome();
  app?.stop();
});
const as = who => cdp('Network.setCookie', { name: 'pl_session', value: `t-${who}`, url: site });
beforeEach(async () => {
  if (skip) return;
  await cdp('Storage.clearDataForOrigin', { origin: site, storageTypes: 'local_storage' });
  await as('jules');
  await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
  await size(375, 667);
});
const titles = "[...document.querySelectorAll('#results .list b')].map(b => b.textContent)";
const shown = () => page(`return ${titles}`);
const sort = by => page(`q('#by').value = '${by}'; q('#by').dispatchEvent(new Event('change', { bubbles: true })); return ${titles}`);
const is = t => page(`await until(() => q('h1')?.textContent === '${t}' && q('#big'))`);
const where = () => page("return q('#where')?.firstChild.textContent ?? null");
const press = async way => {
  const was = await page("return q('h1').textContent");
  await page(`q('[data-way="${way}"]').click(); await until(() => q('h1')?.textContent !== '${was}' && q('#big'))`);
};
/** The dreams from this one on, by the « next » button. */
async function walk() {
  const l = [await page("return q('h1').textContent")];
  while (!(await page('return q(\'[data-way="1"]\').disabled'))) {
    await press(1);
    l.push(await page("return q('h1').textContent"));
  }
  return l;
}
const all = (more = '') => visit(`${site}/?${Math.random()}#${more}all`, '#by');
const OPEN = `(await until(() => q('#gPass'))).value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => entry('Secret A'));`;
/** Opens the garden, on a page loaded anew. */
async function garden() {
  await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
  await page(OPEN);
}
/** All that the page shows or keeps. */
const kept = () =>
  page(
    'return JSON.stringify([document.documentElement.outerHTML, document.title, location.href, { ...localStorage }, { ...sessionStorage }])',
  );

test('every dream, whatever its category, in the order chosen, which is remembered', { skip }, async () => {
  await visit(`${site}/?home`, '.to-all');
  await page("q('.bar').scrollIntoView()");
  await shot('home');
  assert.equal(await page('return q(\'[data-f=""]\').textContent'), 'Tous les états', 'not to be taken for all my dreams');
  await page("q('.to-all').click(); await until(() => q('#by'))");
  assert.deepEqual(await page("return [location.hash, q('h1').textContent, q('#count').textContent]"), [
    '#all',
    'Tous mes rêves',
    '4 rêves',
  ]);
  assert.deepEqual(await shown(), ['Zèbre', 'Étoile', 'Abeille', 'Montagne'], 'from the oldest, without the one to sort');
  assert.deepEqual(await sort('soonest'), ['Étoile', 'Zèbre', 'Abeille', 'Montagne']);
  assert.match(await page("return entry('Étoile').textContent"), /2180/);
  assert.deepEqual(await sort('added'), ['Étoile', 'Abeille', 'Zèbre', 'Montagne']);
  assert.deepEqual(await sort('title'), ['Abeille', 'Étoile', 'Montagne', 'Zèbre'], 'accents in their place');
  assert.deepEqual(await sort('category'), ['Étoile', 'Montagne', 'Zèbre', 'Abeille']);
  assert.deepEqual(await page("return [...document.querySelectorAll('#results h2')].map(e => e.textContent)"), [
    'Voyages',
    'Nature et ciel',
  ]);
  await shot('all-category');
  await all();
  assert.equal(await page("return q('#by').value"), 'category');
});

test('the search, the status and the categories to keep', { skip }, async () => {
  await all();
  await page("type('#q', 'etoi')");
  assert.deepEqual(await shown(), ['Étoile']);
  await page("type('#q', ''); q('[data-f=\"planned\"]').click()");
  assert.deepEqual(await shown(), ['Zèbre']);
  await page("q('[data-f=\"\"]').click(); q('.only summary').click(); q('.only input[value=\"nature\"]').click()");
  assert.deepEqual(await shown(), ['Zèbre', 'Abeille']);
  assert.deepEqual(await page("return [q('#count').textContent, q('#kept').textContent]"), ['2 rêves', ' (1)']);
  await page("entry('Zèbre').click()");
  await is('Zèbre');
  assert.deepEqual(await walk(), ['Zèbre', 'Abeille'], 'and from one to the next, those only');
  await page("history.back(); await until(() => q('#by'))");
  assert.deepEqual(await shown(), ['Zèbre', 'Abeille'], 'still so when one comes back');
  await page("q('#every').click()");
  assert.equal((await shown()).length, 4);
  assert.deepEqual(await page("return [q('#every').hidden, document.activeElement.type]"), [true, 'checkbox']);
});

test('from one dream to the next in that order, across categories; back, by its link too', { skip }, async () => {
  await all();
  await sort('title');
  await page("entry('Abeille').click()");
  await is('Abeille');
  assert.equal(await where(), '1 sur 4');
  assert.deepEqual(await walk(), ['Abeille', 'Étoile', 'Montagne', 'Zèbre']);
  assert.match(await page("return q('main > p').textContent"), /Tous mes rêves · Nature et ciel/);
  await page("q('main > p a').click(); await until(() => q('#by'))");
  assert.deepEqual([await page('return location.hash'), await shown()], ['#all', ['Abeille', 'Étoile', 'Montagne', 'Zèbre']]);
  // By its own address, a dream says nothing of that page.
  await page("location.hash = 'c=nature'; await until(() => entry('Zèbre') && !q('#by')); entry('Zèbre').click()");
  await is('Zèbre');
  assert.doesNotMatch(await page("return q('main > p').textContent"), /Tous mes rêves/);
});

test('the list of someone else, and « See as… »: what may be seen of it', { skip }, async () => {
  await visit(`${site}/?as#as=m-fanny&all`, '#by');
  assert.deepEqual(await shown(), ['Zèbre', 'Étoile', 'Montagne']);
  const { link } = await call('PUT', '/list/link', { on: true });
  await visit(`${site}/?link#s=${link}&all`, '#by');
  assert.deepEqual(await shown(), ['Zèbre', 'Étoile', 'Montagne']);
  await as('fanny');
  await visit(`${site}/?theirs#shared`, '.people a');
  await page("q('.people a').click(); (await until(() => q('.to-all'))).click(); await until(() => q('#by'))");
  assert.deepEqual(await shown(), ['Zèbre', 'Étoile', 'Montagne']);
  assert.match(await page("return q('h1').textContent"), /: tous ses rêves$/);
  await page("entry('Étoile').click()");
  await is('Étoile');
  assert.equal(await where(), '2 sur 3');
});

test('a locked category, closed: nothing, not even that there is one', { skip }, async () => {
  await all();
  nothingOf(['Secret', 'c=garden', 'Verrouillée', '6 rêves'], await kept());
  assert.equal(await page("return document.querySelectorAll('.only input').length"), 2);
});

test('open: its dreams are among the others everywhere, each with its lock', { skip }, async () => {
  await garden();
  await page("await go('', '.to-all')");
  assert.deepEqual(await shown(), ['Secret A', 'Zèbre', 'Étoile', 'Secret B'], 'among the oldest');
  assert.match(await page("return q('.hero').textContent"), /6 graines/);
  assert.deepEqual(await page("return ['Secret A', 'Zèbre'].map(t => !!entry(t).querySelector('.lock'))"), [true, false]);
  assert.match(await page("return entry('Secret A').querySelector('small').textContent"), /^Verrouillée/, 'for a screen reader too');
  await page("type('#q', 'secret')");
  assert.deepEqual(await shown(), ['Secret A', 'Secret B']);
  await page("type('#q', ''); await go('all', '#by')");
  assert.deepEqual(await shown(), ['Secret A', 'Zèbre', 'Étoile', 'Secret B', 'Abeille', 'Montagne']);
  await shot('all-garden-open');
  await page("entry('Secret A').click()");
  await is('Secret A');
  assert.equal(await where(), '1 sur 6');
  assert.ok(await page("return !!q('main > p .lock')"));
  await shot('dream-garden-open');
  assert.deepEqual(await walk(), ['Secret A', 'Zèbre', 'Étoile', 'Secret B', 'Abeille', 'Montagne']);
  // From its own category, only those of it.
  await page("await go('c=garden', '#gNotes'); await until(() => entry('Secret A') && !entry('Zèbre')); entry('Secret A').click()");
  await is('Secret A');
  assert.equal(await where(), '1 sur 2');
});

test('the garden closes: its dreams leave every page and the sequence at once', { skip }, async () => {
  const gone = ['Secret', 'sur 6', '6 rêves', '6 graines'],
    SHUT = "q('[data-shut]').click();";
  // By itself, after a while without a gesture.
  await garden();
  await page(
    "await go('all', '#by'); const n = Date.now; Date.now = () => n() + 16 * 60_000; dispatchEvent(new Event('wheel')); Date.now = n",
  );
  nothingOf(gone, await kept());
  await page("await until(() => q('#by'))");
  assert.equal((await shown()).length, 4);
  // On the page itself, one of its categories being the only one kept, and its title searched.
  await garden();
  await page("await go('all', '#by'); q('.only summary').click(); q('.only input[value=\"garden\"]').click()");
  assert.deepEqual(await shown(), ['Secret A', 'Secret B']);
  await page(`type('#q', 'Secret'); ${SHUT}`);
  nothingOf(gone, await kept(), 'at once');
  await page("await until(() => q('#by'))");
  assert.deepEqual([await shown(), await page("return q('.only').open")], [['Zèbre', 'Étoile', 'Abeille', 'Montagne'], false]);
  nothingOf(gone, await kept());
  // On an ordinary dream reached among them: it stays, with what is being typed, and its place no longer counts them.
  await garden();
  await page("await go('all', '#by'); entry('Zèbre').click()");
  await is('Zèbre');
  assert.equal(await where(), '2 sur 6');
  const hidden = await page('return q(\'[data-way="-1"]\').dataset.to');
  await page(`type('#addNote textarea', 'une note'); ${SHUT}`);
  assert.deepEqual([await where(), await page("return q('#addNote textarea').value")], ['1 sur 4', 'une note']);
  nothingOf([hidden, ...gone], await kept());
  await page("type('#addNote textarea', '')");
  assert.deepEqual(await walk(), ['Zèbre', 'Étoile', 'Abeille', 'Montagne']);
  // While the list is still being read, for the page asked for from there or behind the next dream, which is there at once: neither
  // its place, nor who was beside it.
  for (const to of ['all', 'next']) {
    await garden();
    await page("await go('all', '#by'); entry('Zèbre').click()");
    await is('Zèbre');
    const r = await page(`const beside = q('[data-way="-1"]').dataset.to, n = Date.now; Date.now = () => n() + 30_000; hold('/api/list');
      if ('${to}' === 'all') location.hash = 'all'; else q('[data-way="1"]').click();
      await asked('/api/list'); const before = q('#where').firstChild.textContent; ${SHUT} const html = document.documentElement.outerHTML, now = q('#where').firstChild.textContent;
      Date.now = n; free('/api/list'); return [before, now, html.includes(beside)]`);
    assert.deepEqual(r, to === 'all' ? ['2 sur 6', '1 sur 4', false] : ['3 sur 6', '2 sur 4', false], to);
    await (to === 'all' ? page("await until(() => q('#by'))") : is('Étoile'));
    nothingOf(gone, await kept());
  }
  // Someone else's list says nothing of it: what is searched there stays, in the field and in the list.
  await garden();
  await page("await go('as=m-fanny&all', '#by'); type('#q', 'etoi'); " + SHUT);
  assert.deepEqual([await sort('title'), await page("return q('#q').value")], [['Étoile'], 'etoi']);
  await sort('oldest');
  // On one of them, that an arrow key brought: its door, and what was said to a screen reader is gone.
  await garden();
  await page("await go('all', '#by'); entry('Zèbre').click()");
  await is('Zèbre');
  await page("dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', cancelable: true }))");
  await is('Secret A');
  assert.match(await page("return q('.unseen[aria-live]').textContent"), /Secret A · 1 sur 6/);
  await page(`${SHUT} await until(() => q('#gPass'))`);
  nothingOf(gone, await kept());
  await page("await go('all', '#by')");
  nothingOf(gone, await kept());
});

test('several hundred dreams: soon there, their photos only as they come near, and back to the same place', { skip }, async () => {
  const many = wireOf('many');
  await many.call('GET', '/list');
  const cats = ['travel', 'nature', 'joy', 'food'];
  for (let i = 0; i < 400; i += 20)
    await Promise.all(
      Array.from({ length: 20 }, async (_, k) => {
        const n = i + k,
          { id } = await many.call('POST', '/dreams', { title: `Rêve ${n}`, category: cats[n % 4], since: year(1950 + (n % 70)) });
        await many.bytes(`/dreams/${id}/photo/dream`, PNG);
      }),
    );
  await as('many');
  await all();
  assert.equal((await shown()).length, 400);
  const loaded = () => page("return performance.getEntriesByType('resource').filter(e => e.name.includes('/photo')).length");
  assert.ok((await loaded()) < 150, `${await loaded()} photos at first`);
  const ms = await page(
    `const all = []; for (const w of ['r', 're', 'rev', 'reve', '']) { const t = performance.now(); type('#q', w); document.body.offsetHeight; all.push(performance.now() - t); } return Math.max(...all)`,
  );
  assert.ok(ms < 1000, `${ms} ms to draw them again`);
  await sort('title');
  await page("entry('Rêve 250').scrollIntoView({ block: 'center' }); await wait(200); window.was = scrollY; entry('Rêve 250').click()");
  await is('Rêve 250');
  assert.equal(await where(), '251 sur 400', 'the numbers in their order');
  const r = await page("history.back(); await until(() => q('#by')); await wait(300); return [scrollY, was]");
  assert.ok(Math.abs(r[0] - r[1]) < 2 && r[0] > 5000, `${r}`);
});

test('on a phone, a tablet and a computer, in every language', { skip }, async () => {
  const langs = readdirSync(new URL('../locales/ui/', import.meta.url)).map(f => f.replace('.json', ''));
  for (const lang of langs) {
    await cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
    for (const [w, high] of [
      [375, 667],
      [820, 1180],
      [1280, 800],
    ]) {
      await size(w, high);
      // Only the styles know the size: the page is turned to it, and loaded at each in one language.
      if (w === 375 || lang === 'fr') await all();
      const r = await page(
        `await until(() => innerWidth === ${w}); q('.only').open = true; return [document.documentElement.scrollWidth, [...document.querySelectorAll('main :is(.chip, #by, .pick, summary, .list a)')].every(e => e.getBoundingClientRect().height >= 43)]`,
      );
      assert.deepEqual(r, [w, true], `${lang} ${w}`);
      if (lang === 'fr') await shot(`all-${w}`);
    }
  }
});
