// My priorities and how likely a dream is, in a Chrome without a window: put in order with a finger, a mouse and buttons, on a
// category's page and on that of all the dreams; from one dream to the next in that order; three words, and those only; nothing of
// it for anyone else; and the same in a locked category, where the server sees neither.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import './keys.mjs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { carry, center, touch } from './touch.mjs';
import { buildUi } from './ui.mjs';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';
let app, site;
const D = {};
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
const year = y => ({ kind: 'year', at: String(y), about: null });
const plant = async (title, category, y, more = {}) => {
  D[title] = (await call('POST', '/dreams', { title, category, since: year(y), audience: 'list', ...more })).id;
};
const size = (width, height) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
const shot = async name => {
  if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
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
  await call('GET', '/list');
  // Added in this order; the oldest first is the other way round.
  await plant('Dormir dans un phare', 'travel', 2009);
  await plant('Traverser le désert', 'travel', 2007);
  await plant('Voir Venise', 'travel', 2005, { status: 'done', doneOn: '2024-05-01' });
  await plant('Longer un fjord', 'travel', 2003);
  await plant('Apprendre le violon', 'learn', 2001);
  await plant('Lire en japonais', 'learn', 2000);
  await call('PUT', '/list', { shares: [{ kind: 'member', id: 'm-fanny' }] });
  const g = await createGarden(wire, { get: () => 0, set: () => {} }, PASS, newCode());
  for (const [title, y] of [
    ['Secret A', 2000],
    ['Secret B', 2003],
    ['Secret C', 2005],
  ])
    await g.save(null, 0, { title, text: '', since: year(y), status: 'someday', created: `${y}-01-02T03:04:05.000Z` }, []);
  await startChrome(site, 't-jules');
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
});
after(async () => {
  await stopChrome();
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  await cdp('Storage.clearDataForOrigin', { origin: site, storageTypes: 'local_storage' });
  await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
  await size(375, 667);
});
const titles = "[...document.querySelectorAll('#results .list b')].map(b => b.textContent)";
const shown = () => page(`return ${titles}`);
const at = (hash, wait) => visit(`${site}/?${Math.random()}#${hash}`, wait);
const travel = async () => {
  await at('c=travel', '#order .link');
  await page("q('[data-mine]')?.click(); await until(() => q('[data-grip]'))");
};
/** The order the server has, by a list read anew. */
const saved = async (category = 'travel') =>
  (await call('GET', '/list')).dreams
    .filter(d => d.category === category && d.status !== 'done')
    .sort((a, b) => (a.own.rank < b.own.rank ? -1 : 1))
    .map(d => d.title);
const grip = t => `entry('${t}').closest('li').querySelector('[data-grip]')`;
/** Takes one with a finger to where another is. */
async function drag(t, to) {
  await center(`entry('${to}')`);
  await carry(grip(t), grip(to));
  await touch('touchEnd');
  await page("await until(() => !q('[data-held]')); await settled()");
}
const press = (t, way) => page(`entry('${t}').closest('li').querySelector('[data-do="${way}"]').click(); await settled()`);

test('a category by my priorities: with a finger, remembered, and from one dream to the next', { skip }, async () => {
  await at('c=travel', '#order .link');
  assert.deepEqual(await shown(), ['Longer un fjord', 'Voir Venise', 'Traverser le désert', 'Dormir dans un phare']);
  await page("q('[data-mine]').click()");
  assert.deepEqual(
    await shown(),
    ['Dormir dans un phare', 'Traverser le désert', 'Longer un fjord', 'Voir Venise'],
    'as added, then those come true',
  );
  assert.deepEqual(
    await page("return [q('#order p').textContent, q('#results h2').textContent, document.querySelectorAll('[data-grip]').length]"),
    ['Mes priorités', 'Accomplis', 3],
  );
  await drag('Longer un fjord', 'Dormir dans un phare');
  const now = ['Longer un fjord', 'Dormir dans un phare', 'Traverser le désert'];
  assert.deepEqual((await shown()).slice(0, 3), now);
  assert.deepEqual(await saved(), now);
  await page('scrollTo(0, 0)');
  await shot('category');
  await page("entry('Longer un fjord').click(); await until(() => q('#big'))");
  await page("q('[data-way=\"1\"]').click(); await until(() => q('h1').textContent === 'Dormir dans un phare')");
  await page("history.back(); await until(() => q('[data-grip]'))");
  await at('c=travel', '[data-grip]');
  assert.deepEqual((await shown()).slice(0, 3), now, 'this browser remembers it');
  await page('q(\'[data-by="oldest"]\').click()');
  assert.equal((await shown())[1], 'Voir Venise');
  assert.equal(await page("return document.activeElement.hasAttribute('data-mine')"), true);
});

test('with buttons: the focus follows the dream, and its new place is said', { skip }, async () => {
  await travel();
  const [first] = await shown();
  await press(first, 'down');
  assert.deepEqual(
    await page(
      "const b = document.activeElement; return [b.dataset.do, b.closest('li').querySelector('b').textContent, q('#moved').textContent, b.getAttribute('aria-label')]",
    ),
    ['down', first, `${first} · 2 sur 3`, `Descendre : ${first}`],
  );
  await page('document.activeElement.click(); await settled()');
  assert.deepEqual(await page("const b = document.activeElement; return [b.dataset.do, q('#moved').textContent]"), [
    'up',
    `${first} · 3 sur 3`,
  ]);
  assert.equal((await saved()).at(-1), first);
});

test('two devices: one added meanwhile stays, and beside one that left, the list is read again', { skip }, async () => {
  await travel();
  const [a, b, c] = await shown();
  await plant('Ajouté ailleurs', 'travel', 1999);
  await press(c, 'up');
  assert.deepEqual(await saved(), [a, c, b, 'Ajouté ailleurs']);
  await call('PUT', '/dreams/' + D[b], { category: 'food' });
  // Now after the one that left.
  await page(
    `entry(${JSON.stringify(c)}).closest('li').querySelector('[data-do="down"]').click(); await until(() => entry('Ajouté ailleurs') && !entry(${JSON.stringify(b)}))`,
  );
  assert.deepEqual((await shown()).slice(0, 3), [a, c, 'Ajouté ailleurs']);
  await call('PUT', '/dreams/' + D[b], { category: 'travel' });
  await call('DELETE', '/dreams/' + D['Ajouté ailleurs']);
});

test('refused, the order saved comes back', { skip }, async () => {
  await travel();
  const was = await shown();
  await page(`const real = window.fetch; window.fetch = (u, o) => String(u).includes('/place') ? Promise.reject(new TypeError('x')) : real(u, o);
    entry(${JSON.stringify(was[0])}).closest('li').querySelector('[data-do="down"]').click(); await until(() => q('#toast')?.textContent && ${titles}[0] === ${JSON.stringify(was[0])}); window.fetch = real`);
  assert.deepEqual(await shown(), was);
});

test('drawn again before the answer comes, or left and come back to: it is where it was put', { skip }, async () => {
  await travel();
  const [a, b, c] = await shown();
  const down = t => `entry(${JSON.stringify(t)}).closest('li').querySelector('[data-do="down"]').click();`;
  await page(`hold('/place'); ${down(a)} await asked('/place'); await go('', '.to-all'); await go('c=travel', '[data-grip]')`);
  assert.deepEqual((await shown()).slice(0, 3), [b, a, c], 'before the answer');
  await page("free('/place'); await settled()");
  assert.deepEqual(
    [(await shown()).slice(0, 3), await saved()],
    [
      [b, a, c],
      [b, a, c],
    ],
  );
  // Several at once, the first one refused: the page shows what was saved.
  await page(`const real = window.fetch; let n = 0; window.fetch = (u, o) => (String(u).includes('/place') && !n++ ? Promise.reject(new TypeError('x')) : real(u, o));
    ${down(b)} ${down(c)} ${down(a)} await until(() => n === 3 || (n === 2 && q('#toast')?.textContent)); await wait(300); await settled(); window.fetch = real`);
  assert.deepEqual((await shown()).slice(0, 3), await saved());
  assert.equal(await page('return !!document.activeElement.dataset.do'), true, 'and the focus is still on a button of theirs');
});

test('all my dreams: the priorities of each category, one after the other; a search moves among those shown', { skip }, async () => {
  await at('all', '#by');
  await page("q('#by').value = 'mine'; q('#by').dispatchEvent(new Event('change', { bubbles: true }))");
  assert.deepEqual(await page("return [...document.querySelectorAll('#results h2')].map(e => e.textContent)"), [
    'Voyages',
    'Apprendre',
    'Accomplis',
  ]);
  await press('Lire en japonais', 'up');
  assert.deepEqual(await saved('learn'), ['Lire en japonais', 'Apprendre le violon']);
  await page('scrollTo(0, 0)');
  await shot('all');
  // Among those a search shows, right beside the one it is put next to.
  const [a, b, c] = await saved();
  const words = [a, c].map(t => t.split(' ')[0]);
  await call('PUT', '/dreams/' + D[a], { why: 'soleil' });
  await call('PUT', '/dreams/' + D[c], { why: 'soleil' });
  await at('all', '#by');
  assert.equal(await page("return q('#by').value"), 'mine');
  await page("type('#q', 'soleil')");
  assert.equal((await shown()).length, 2, `${words}`);
  await press(c, 'up');
  assert.deepEqual(await saved(), [c, a, b]);
});

test('how likely: on its page, in the form, and those only', { skip }, async () => {
  await at('d=' + D['Longer un fjord'], '#done');
  const on = () => page("return [...document.querySelectorAll('[data-odds]')].map(b => [b.textContent, b.getAttribute('aria-pressed')])");
  assert.deepEqual(await on(), [
    ['À portée de main', 'false'],
    ['Possible', 'false'],
    ['Un peu fou', 'false'],
  ]);
  await page('q(\'[data-odds="near"]\').click(); await settled()');
  assert.equal((await on())[0][1], 'true');
  assert.equal(await page('return document.activeElement.dataset.odds'), 'near', 'the focus stays there');
  await page("q('.odds').scrollIntoView({ block: 'center' })");
  await shot('odds');
  await page('q(\'[data-odds="near"]\').click(); await settled()');
  assert.equal((await on())[0][1], 'false', 'pressed again, it says nothing');
  await page("q('[data-odds=\"near\"]').click(); await settled(); q('a[href^=\"#edit\"]').click(); await until(() => q('#odds'))");
  assert.equal(await page("return q('#odds').value"), 'near');
  await page(
    "q('#odds').value = 'crazy'; q('#odds').dispatchEvent(new Event('input', { bubbles: true })); q('#dreamForm .btn').click(); await until(() => q('#done'))",
  );
  assert.equal((await on())[2][1], 'true');
  await at('', '.to-all');
  await page('q(\'[data-odds="crazy"]\').click()');
  assert.deepEqual(await shown(), ['Longer un fjord']);
  await page("await go('all', '#by')");
  assert.deepEqual(
    [await shown(), await page("return q('[data-odds=\"crazy\"]').getAttribute('aria-pressed')")],
    [['Longer un fjord'], 'true'],
  );
  await page('q(\'[data-odds="crazy"]\').click()');
  assert.ok((await shown()).length > 3);
  // One that came true no longer says it, unless it is to do again: on its page and in its form.
  await at('d=' + D['Voir Venise'], '#again');
  assert.equal((await on()).length, 0);
  await page("q('#wish').click(); await until(() => q('.odds'))");
  assert.equal(await page('return document.activeElement.id'), 'wish');
  await at('edit=' + D['Voir Venise'], '#odds');
  await page(
    "q('#odds').value = 'possible'; q('#odds').dispatchEvent(new Event('input', { bubbles: true })); q('#dreamForm .btn').click(); await until(() => q('#wish'))",
  );
  assert.equal((await on())[1][1], 'true');
  await page("q('#wish').click(); await until(() => !q('.odds'))");
  await call('PUT', '/dreams/' + D['Voir Venise'], { odds: null });
});

test('« Who sees what »: neither the order nor the odds', { skip }, async () => {
  await travel();
  const said = async () => {
    await at('who', 'main input[type=checkbox]');
    return page("return q('main').innerHTML");
  };
  await call('PUT', '/dreams/' + D['Longer un fjord'], { odds: null });
  const was = await said(),
    [first, , third] = (await saved()).map(t => D[t]);
  await call('PUT', '/dreams/' + D['Longer un fjord'], { odds: 'crazy' });
  await call('PUT', `/dreams/${third}/place`, { before: first });
  assert.equal(await said(), was, 'to the letter');
  assert.doesNotMatch(was, /data-odds|data-grip|Un peu fou|priorité/i);
});

test('« See as… »: neither, whatever this browser remembers', { skip }, async () => {
  await travel();
  await at('all', '#by');
  await page("q('#by').value = 'mine'; q('#by').dispatchEvent(new Event('change', { bubbles: true }))");
  for (const hash of ['as=m-fanny', 'as=m-fanny&all', 'as=m-fanny&c=travel', 'as=m-fanny&d=' + D['Longer un fjord']]) {
    await at(hash, hash.includes('d=') ? '#big' : '.list a, .tiles a');
    assert.deepEqual(
      await page(
        "return [!!q('[data-odds], [data-grip], [data-mine], [data-by], .odds, #by option[value=mine]'), /priorité|À portée|Un peu fou/i.test(q('main').textContent)]",
      ),
      [false, false],
      hash,
    );
  }
});

test('the copy of all that is written says neither, whoever it is given to', { skip }, async () => {
  await at('settings', '#cats');
  const text = await page(`const real = URL.createObjectURL; let b; URL.createObjectURL = x => { b = x; return real.call(URL, x); };
    q('#export').click(); await until(() => b); URL.createObjectURL = real; return b.text()`);
  assert.match(text, /LONGER UN FJORD/);
  assert.doesNotMatch(text, /Un peu fou|crazy|priorit/i);
});

test('a locked category: the same, encrypted; closed, nothing of it', { skip }, async () => {
  await at('c=garden', '#gPass');
  await page(`(await until(() => q('#gPass'))).value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => entry('Secret A')); q('[data-mine]')?.click(); await until(() => q('[data-grip]'));
    window.sent = []; const real = window.fetch; window.fetch = (u, o) => { sent.push(String(u) + ' ' + (o?.body ?? '')); return real(u, o); }`);
  assert.deepEqual(await shown(), ['Secret A', 'Secret B', 'Secret C']);
  await drag('Secret C', 'Secret A');
  assert.deepEqual(await shown(), ['Secret C', 'Secret A', 'Secret B']);
  await page("entry('Secret B').click(); await until(() => q('.odds')); q('[data-odds=\"crazy\"]').click(); await settled()");
  const sent = await page('return sent.join()');
  assert.match(sent, /changes/);
  assert.doesNotMatch(sent, /crazy|\/place|rank|odds/);
  await at('c=garden', '#gPass');
  await page(
    `q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => entry('Secret A') && q('[data-grip]'))`,
  );
  assert.deepEqual(await shown(), ['Secret C', 'Secret A', 'Secret B'], 'kept, with the rest of it');
  await page("await go('', '.to-all'); q('[data-odds=\"crazy\"]').click()");
  assert.deepEqual((await shown()).sort(), ['Longer un fjord', 'Secret B']);
  await page("q('[data-shut]').click(); await until(() => q('.to-all'))");
  assert.doesNotMatch(await page('return document.documentElement.outerHTML + JSON.stringify({ ...localStorage })'), /Secret/);
});

test('on a phone, a tablet and a computer, in every language', { skip }, async () => {
  const langs = readdirSync(new URL('../locales/ui/', import.meta.url)).map(f => f.replace('.json', ''));
  await travel();
  for (const [w, high] of [
    [375, 667],
    [820, 1180],
    [1280, 800],
  ]) {
    await size(w, high);
    for (const lang of langs) {
      await cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
      for (const [hash, wait, parts] of [
        ['c=travel', '[data-grip]', '#order .link, [data-grip]'],
        ['d=' + D['Longer un fjord'], '.odds', '.odds .chip'],
        ['', '[data-odds]', '[data-odds]'],
      ]) {
        await at(hash, wait);
        const r = await page(
          `return [document.documentElement.scrollWidth <= innerWidth, [...document.querySelectorAll('${parts}')].every(e => e.getBoundingClientRect().height >= 43 || e.matches('.link'))]`,
        );
        assert.deepEqual(r, [true, true], `${lang} ${w} ${hash}`);
      }
    }
  }
});
