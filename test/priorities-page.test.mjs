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

const PLAIN = ["C'est presque fait", 'À portée de main', 'Possible', 'Il faudrait un coup de chance', 'Un peu fou'];
/** Chooses in a menu, or an answer of the form. */
const pick = (sel, v) =>
  page(
    `const e = q(${JSON.stringify(sel)}); e.focus(); e.value = ${JSON.stringify(v)}; for (const t of ['input', 'change']) e.dispatchEvent(new Event(t, { bubbles: true })); await settled()`,
  );
const answers = () =>
  page("return [...document.querySelectorAll('.odds [data-odds]')].map(b => [b.textContent, b.getAttribute('aria-pressed')])");
const pressed = async () => (await answers()).filter(x => x[1] === 'true').map(x => x[0]);
const oddsOf = async t => (await call('GET', '/list')).dreams.find(d => d.title === t).own.odds;

test('how likely: five answers, in the words of a theme, on its page', { skip }, async () => {
  await size(375, 667);
  await at('d=' + D['Longer un fjord'], '#done');
  assert.deepEqual(
    await answers(),
    PLAIN.map(t => [t, 'false']),
  );
  // Another theme before anything is said: the words only.
  await pick('#oddsTheme', 'weather');
  assert.deepEqual([(await answers())[0][0], await oddsOf('Longer un fjord')], ['Grand soleil', null]);
  // Answered on another device meanwhile: choosing the words does not take it away.
  await call('PUT', '/dreams/' + D['Longer un fjord'], { odds: { level: 1, theme: 'needs' } });
  await pick('#oddsTheme', 'dandelion');
  assert.deepEqual(await oddsOf('Longer un fjord'), { level: 1, theme: 'needs' });
  await call('PUT', '/dreams/' + D['Longer un fjord'], { odds: null });
  await pick('#oddsTheme', 'weather');
  await page('q(\'[data-odds="2"]\').focus(); q(\'[data-odds="2"]\').click(); await settled()');
  assert.deepEqual([await pressed(), await oddsOf('Longer un fjord')], [['Belles éclaircies'], { level: 2, theme: 'weather' }]);
  assert.equal(await page('return document.activeElement.dataset.odds'), '2', 'the focus stays there');
  // The level stays, whatever the words.
  for (const [theme, says] of [
    ['needs', 'Il me faut du temps'],
    ['dandelion', 'En fleur'],
    ['weather', 'Belles éclaircies'],
    ['plain', 'À portée de main'],
  ]) {
    await pick('#oddsTheme', theme);
    assert.deepEqual([await pressed(), await oddsOf('Longer un fjord')], [[says], { level: 2, theme }]);
    await page("q('.odds').scrollIntoView({ block: 'center' })");
    await shot('theme-' + theme);
  }
  // Two gestures at once: each starts from the other.
  await page(
    "hold('/dreams/'); q('[data-odds=\"4\"]').click(); const m = q('#oddsTheme'); m.value = 'needs'; m.dispatchEvent(new Event('change')); await asked('/dreams/'); free('/dreams/'); await settled()",
  );
  assert.deepEqual([await pressed(), await oddsOf('Longer un fjord')], [["Il me faut quelqu'un"], { level: 4, theme: 'needs' }]);
  // At once, before it is saved, and on a page drawn again meanwhile.
  await page("hold('/dreams/'); q('[data-odds=\"1\"]').click(); await asked('/dreams/')");
  assert.deepEqual(await pressed(), ["Je n'ai qu'à me décider"]);
  await page("await go('', '.to-all'); history.back(); await until(() => q('.odds'))");
  assert.deepEqual(await pressed(), ["Je n'ai qu'à me décider"]);
  await page("free('/dreams/'); await settled(); q('[data-odds=\"4\"]').click(); await settled()");
  assert.deepEqual([await pressed(), await oddsOf('Longer un fjord')], [["Il me faut quelqu'un"], { level: 4, theme: 'needs' }]);
  // The first refused, the second saved: the second is shown.
  await page(
    "{ const real = window.fetch; let n = 0; window.fetch = (...a) => (n++ ? real(...a) : Promise.reject(new TypeError('x'))); const m = q('#oddsTheme'); for (const v of ['weather', 'dandelion']) { m.value = v; m.dispatchEvent(new Event('change')); } await until(() => n > 1); await settled(); await wait(100); window.fetch = real }",
  );
  assert.deepEqual([await pressed(), await oddsOf('Longer un fjord')], [['Une petite pousse'], { level: 4, theme: 'dandelion' }]);
  await pick('#oddsTheme', 'needs');
  // Refused: what is shown is what is kept.
  await page(
    "const real = window.fetch; window.fetch = () => Promise.reject(new TypeError('x')); const m = q('#oddsTheme'); m.value = 'plain'; m.dispatchEvent(new Event('change')); await until(() => m.value === 'needs'); window.fetch = real",
  );
  assert.deepEqual(await pressed(), ["Il me faut quelqu'un"]);
  await page('q(\'[data-odds="4"]\').click(); await settled()');
  assert.deepEqual([await pressed(), await oddsOf('Longer un fjord')], [[], null], 'pressed again, it says nothing');
});

test('a draft that says nothing of it leaves the answer given since', { skip }, async () => {
  await at('edit=' + D['Longer un fjord'], '#oddsTheme');
  await page("type('#why', 'pour le vent'); await wait(50)");
  await at('d=' + D['Longer un fjord'], '.odds');
  await page('q(\'[data-odds="3"]\').click(); await settled()');
  await at('edit=' + D['Longer un fjord'], '#oddsTheme');
  assert.deepEqual(await page("return [q('#why').value, q('#odds-3').checked]"), ['pour le vent', true]);
  await page("q('#dreamForm .btn:not([type=button])').click(); await until(() => q('#done'))");
  assert.equal((await oddsOf('Longer un fjord')).level, 3);
  await call('PUT', '/dreams/' + D['Longer un fjord'], { odds: null });
});

test('how likely: in the form, in the lists, by level whatever the words', { skip }, async () => {
  await at('edit=' + D['Longer un fjord'], '#oddsTheme');
  assert.equal(await page("return q('[name=odds]:checked').id"), 'odds-none');
  await pick('#oddsTheme', 'dandelion');
  await page("q('#odds-5').click()");
  assert.equal(await page("return q('#odds-5').closest('label').textContent"), 'Une graine au vent');
  // Left, and come back to: as it was.
  await at('edit=' + D['Longer un fjord'], '#oddsTheme');
  assert.deepEqual(await page("return [q('#oddsTheme').value, q('#odds-5').checked, q('#odds-5').closest('label').textContent]"), [
    'dandelion',
    true,
    'Une graine au vent',
  ]);
  await page("q('#dreamForm .btn:not([type=button])').click(); await until(() => q('#done'))");
  assert.deepEqual(await oddsOf('Longer un fjord'), { level: 5, theme: 'dandelion' });
  const [other] = (await saved()).filter(t => t !== 'Longer un fjord');
  await call('PUT', '/dreams/' + D[other], { odds: { level: 5, theme: 'needs' } });
  await at('', '#likely');
  assert.deepEqual(await page("return [...q('#likely').options].map(o => o.textContent)"), ['Peu importe ses chances', ...PLAIN]);
  await pick('#likely', '5');
  assert.deepEqual((await shown()).sort(), ['Longer un fjord', other].sort());
  assert.deepEqual((await page("return [...document.querySelectorAll('.list .odd')].map(e => e.getAttribute('aria-label'))")).sort(), [
    'Il me faut de la chance',
    'Une graine au vent',
  ]);
  await page("await go('all', '#by')");
  assert.deepEqual([(await shown()).length, await page("return q('#likely').value")], [2, '5']);
  await shot('list-odds');
  await pick('#likely', '0');
  assert.ok((await shown()).length > 3);
  // Those most likely first; those that say nothing after them.
  await call('PUT', '/dreams/' + D[other], { odds: { level: 1, theme: 'weather' } });
  await at('all', '#by');
  await pick('#by', 'likely');
  assert.deepEqual((await shown()).slice(0, 2), [other, 'Longer un fjord']);
  await pick('#by', 'oldest');
  await call('PUT', '/dreams/' + D[other], { odds: null });
});

test('how likely: one that came true says it only if it is to do again', { skip }, async () => {
  await at('d=' + D['Voir Venise'], '#again');
  assert.equal((await answers()).length, 0);
  await page("q('#wish').click(); await until(() => q('.odds'))");
  assert.equal(await page('return document.activeElement.id'), 'wish');
  await at('edit=' + D['Voir Venise'], '#oddsTheme');
  await page("q('#odds-3').click(); q('#dreamForm .btn').click(); await until(() => q('#wish'))");
  assert.deepEqual(await pressed(), ['Possible']);
  await page("q('#wish').click(); await until(() => !q('.odds'))");
  await call('PUT', '/dreams/' + D['Voir Venise'], { odds: null });
});

test('the theme the others start with, in the settings: no answer changes', { skip }, async () => {
  await at('settings', '#oddsCard');
  assert.equal(await page("return q('#oddsCard').querySelectorAll('.odd').length"), 20);
  await page("q('#oddsCard [value=needs]').click(); await settled(); q('#oddsCard').scrollIntoView()");
  await shot('settings-theme');
  await at('settings', '#oddsCard');
  assert.equal(await page("return q('#oddsCard :checked').value"), 'needs');
  const [none] = (await saved()).filter(t => t !== 'Longer un fjord');
  await at('d=' + D[none], '.odds');
  assert.equal((await answers())[0][0], "Je n'ai qu'à me décider");
  await at('new', '#oddsTheme');
  assert.equal(await page("return q('#oddsTheme').value"), 'needs');
  await at('d=' + D['Longer un fjord'], '.odds');
  assert.deepEqual(await pressed(), ['Une graine au vent']);
  await call('PUT', '/list', { oddsTheme: 'plain' });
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
  await call('PUT', '/dreams/' + D['Longer un fjord'], { odds: { level: 5, theme: 'plain' } });
  await call('PUT', `/dreams/${third}/place`, { before: first });
  assert.equal(await said(), was, 'to the letter');
  assert.doesNotMatch(was, /data-odds|data-grip|class="odd"|Un peu fou|priorité/i);
});

test('« See as… »: neither, whatever this browser remembers', { skip }, async () => {
  await travel();
  await at('all', '#by');
  await page("q('#by').value = 'mine'; q('#by').dispatchEvent(new Event('change', { bubbles: true }))");
  for (const hash of ['as=m-fanny', 'as=m-fanny&all', 'as=m-fanny&c=travel', 'as=m-fanny&d=' + D['Longer un fjord']]) {
    await at(hash, hash.includes('d=') ? '#big' : '.list a, .tiles a');
    assert.deepEqual(
      await page(
        "return [!!q('[data-odds], [data-grip], [data-mine], [data-by], .odds, .odd, #likely, #by option:is([value=mine], [value=likely])'), /priorité|À portée|Un peu fou/i.test(q('main').textContent)]",
      ),
      [false, false],
      hash,
    );
  }
});

test('shown to those who see the dream: off at first, says who and what, and taken back at once', { skip }, async () => {
  const id = D['Longer un fjord'],
    own = async () => (await call('GET', '/list')).dreams.find(d => d.id === id).own,
    box = () =>
      page("return [q('#oddsShow').hidden, q('#oddsShow input').checked, q('#oddsShow small').textContent, q('#oddsReads').textContent]"),
    toggle = () => page("q('#oddsShow input').click(); await settled()"),
    alone = "Personne d'autre ne le voit.",
    fanny = 'Qui le verra : Fanny.';
  await call('PUT', '/dreams/' + id, { odds: null });
  await at('d=' + id, '.odds');
  assert.equal((await box())[0], true, 'nothing said, nothing to show');
  await pick('#oddsTheme', 'needs');
  await page('q(\'[data-odds="4"]\').click(); await settled()');
  assert.deepEqual(await box(), [false, false, fanny, alone]);
  await toggle();
  assert.deepEqual([(await box()).slice(1), (await own()).oddsShown], [[true, fanny, "Ils lisent : « Il me faut quelqu'un »."], true]);
  await page("q('#oddsShow').scrollIntoView({ block: 'center' })");
  await shot('show-odds');
  // Another theme needs no new yes: the page says what is read now.
  await pick('#oddsTheme', 'weather');
  assert.deepEqual((await box())[3], 'Ils lisent : « Orageux ».'.replace('Orageux', (await pressed())[0]));
  // What the other person has: the answer, and nothing to change it.
  const seen = async hash => {
    await at('as=m-fanny' + hash, hash.includes('d=') ? '#big' : '.list a, .tiles a');
    return page(
      "return [q('.odds.given')?.textContent ?? '', document.querySelectorAll('.odd').length, !!q('[data-odds], #oddsTheme, #oddsShow, #likely')]",
    );
  };
  const words = await seen('&d=' + id);
  assert.match(words[0], /^Ses chances de se réaliser./);
  assert.deepEqual(words.slice(1), [1, false]);
  await page("q('.odds.given').scrollIntoView({ block: 'center' })");
  await shot('show-odds-seen');
  assert.deepEqual(await seen('&c=travel'), ['', 1, false]);
  // Wherever more people are about to see it.
  const says = /Ce rêve montre aussi ses chances/;
  await at('edit=' + id, '#audience');
  assert.match(await page("return q('#audience').textContent"), says);
  await at('share', '#with');
  assert.match(await page("return q('main').textContent"), /1 rêve montre aussi ses chances/);
  // Refused: still shown, and the page says so.
  await at('d=' + id, '.odds');
  await page(
    "const real = window.fetch; window.fetch = () => Promise.reject(new TypeError('x')); q('#oddsShow input').click(); await until(() => q('#oddsShow input').checked); window.fetch = real",
  );
  assert.equal((await own()).oddsShown, true);
  await toggle();
  assert.deepEqual([(await box())[3], (await own()).oddsShown], [alone, false]);
  assert.deepEqual(await seen('&d=' + id), ['', 0, false]);
  await at('edit=' + id, '#audience');
  assert.doesNotMatch(await page("return q('#audience').textContent"), says);
  // The answer taken back unticks it, for the next one too.
  await at('d=' + id, '.odds');
  await toggle();
  await page("const b = q('[data-odds][aria-pressed=true]'); b.click(); b.click(); await settled()");
  assert.deepEqual([(await box()).slice(0, 2), (await own()).oddsShown], [[false, false], false]);
});

test('shown: a lost answer, a slow one and a list only the link opens never pass for « nobody »', { skip }, async () => {
  const id = D['Longer un fjord'],
    reads = () => page("return [q('#oddsShow input').checked, q('#oddsReads').textContent]"),
    lost =
      "{ const real = window.fetch; window.fetch = async (u, o) => { const r = await real(u, o); if (o?.method === 'PUT') throw new TypeError('x'); return r; }; q('#oddsShow input').click(); await settled(); await wait(50); window.fetch = real }";
  await call('PUT', '/dreams/' + id, { odds: { level: 4, theme: 'needs' }, oddsShown: false });
  await at('d=' + id, '.odds');
  // Saved, and the page never told: it asks again.
  await page(lost);
  assert.deepEqual(await reads(), [true, "Ils lisent : « Il me faut quelqu'un »."]);
  await page(lost);
  assert.deepEqual(await reads(), [false, "Personne d'autre ne le voit."]);
  // Nor can it be read again: the page says that it does not know, until it does.
  await page(
    "{ const real = window.fetch; window.fetch = async (u, o) => { if (o?.method === 'PUT') await real(u, o); throw new TypeError('x'); }; q('#oddsShow input').click(); await settled(); await wait(50); window.fetch = real }",
  );
  assert.match((await reads())[1], /^Le serveur n'a pas répondu/);
  await at('d=' + id, '.odds');
  assert.equal((await reads())[0], true);
  // Taken back: said once it is so, and leaving before that is asked about.
  await page("hold('/dreams/'); q('#oddsShow input').click(); await asked('/dreams/')");
  assert.deepEqual(await reads(), [false, 'Enregistrement…']);
  const leaves = () => page('return leaves()');
  assert.equal(await leaves(), false);
  await page("free('/dreams/'); await settled()");
  assert.deepEqual([await reads(), await leaves()], [[false, "Personne d'autre ne le voit."], true]);
  // Nobody but whoever has the link: the dream is seen, not this.
  const { shares } = (await call('GET', '/list')).own;
  await call('PUT', '/list', { shares: [] });
  await call('PUT', '/list/link', { on: true });
  await call('PUT', '/dreams/' + id, { oddsShown: true });
  await at('d=' + id, '.odds');
  assert.equal(
    await page("return q('#oddsShow small').textContent"),
    'Votre lien secret ouvre ce rêve, mais ne montre jamais ses chances.',
  );
  assert.deepEqual(await reads(), [true, "Personne d'autre ne le voit."]);
  await call('PUT', '/dreams/' + id, { oddsShown: false });
  await call('PUT', '/list/link', { on: false });
  await call('PUT', '/list', { shares: shares.map(({ kind, id }) => ({ kind, id })) });
});

test('shown: a find about to be planted, and one come true about to be done again, say so', { skip }, async () => {
  await plant('Une trouvaille', 'travel', 2010, { inbox: true, odds: { level: 2, theme: 'plain' } });
  const id = D['Une trouvaille'],
    small = () => page("return q('.found [data-seers] small').textContent");
  await call('PUT', '/dreams/' + id, { oddsShown: true });
  await at('', '.found');
  await pick('.found [data-seers] select', 'list');
  assert.equal(await small(), 'Fanny. Ce rêve montre aussi ses chances de se réaliser à ceux qui le voient.');
  await pick('.found [data-seers] select', 'private');
  assert.doesNotMatch(await small(), /chances/);
  await call('PUT', '/dreams/' + id, { inbox: false, status: 'done', doneOn: '2025-01-01' });
  await at('d=' + id, '#wish');
  assert.match(await page("return q('#wish').closest('label').textContent"), /montre aussi ses chances/);
  await call('DELETE', '/dreams/' + id);
});

test('« Who sees what » says that it will be seen too, before the change', { skip }, async () => {
  const id = D['Longer un fjord'],
    asked = async to => {
      await at('who', '#ticks input');
      return page(
        `q('#ticks input[value="${id}"]').click(); q('#to [data-to="${to}"]').click(); await until(() => q('dialog[open]')); return q('dialog[open]').textContent`,
      );
    };
  await call('PUT', '/dreams/' + id, { audience: 'private', odds: { level: 4, theme: 'needs' } });
  const says = /1 rêve montre aussi ses chances/;
  assert.doesNotMatch(await asked('list'), says);
  await call('PUT', '/dreams/' + id, { oddsShown: true });
  assert.match(await asked('list'), says);
  await call('PUT', '/dreams/' + id, { audience: 'list' });
  assert.doesNotMatch(await asked('private'), says);
  await call('PUT', '/dreams/' + id, { oddsShown: false, odds: { level: 5, theme: 'plain' } });
});

test('the copy of all that is written says neither, whoever it is given to', { skip }, async () => {
  await at('settings', '#cats');
  const text = await page(`const real = URL.createObjectURL; let b; URL.createObjectURL = x => { b = x; return real.call(URL, x); };
    q('#export').click(); await until(() => b); URL.createObjectURL = real; return b.text()`);
  assert.match(text, /LONGER UN FJORD/);
  assert.doesNotMatch(text, /Un peu fou|graine au vent|dandelion|priorit/i);
});

test('a locked category: the same, encrypted; closed, nothing of it', { skip }, async () => {
  await at('c=garden', '#gPass');
  await page(`(await until(() => q('#gPass'))).value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => entry('Secret A')); q('[data-mine]')?.click(); await until(() => q('[data-grip]'));
    window.sent = []; const real = window.fetch; window.fetch = (u, o) => { sent.push(String(u) + ' ' + (o?.body ?? '')); return real(u, o); }`);
  assert.deepEqual(await shown(), ['Secret A', 'Secret B', 'Secret C']);
  await drag('Secret C', 'Secret A');
  assert.deepEqual(await shown(), ['Secret C', 'Secret A', 'Secret B']);
  await page("entry('Secret B').click(); await until(() => q('.odds')); q('[data-odds=\"5\"]').click(); await settled()");
  const sent = await page('return sent.join()');
  assert.match(sent, /changes/);
  assert.doesNotMatch(sent, /dandelion|plain|\/place|rank|odds|level/);
  await at('c=garden', '#gPass');
  await page(
    `q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => entry('Secret A') && q('[data-grip]'))`,
  );
  assert.deepEqual(await shown(), ['Secret C', 'Secret A', 'Secret B'], 'kept, with the rest of it');
  await page("await go('', '.to-all'); const m = q('#likely'); m.value = '5'; m.dispatchEvent(new Event('change'))");
  assert.deepEqual((await shown()).sort(), ['Longer un fjord', 'Secret B']);
  await page("q('[data-shut]').click(); await until(() => q('.to-all'))");
  assert.doesNotMatch(await page('return document.documentElement.outerHTML + JSON.stringify({ ...localStorage })'), /Secret/);
});

test('in a locked category: shown to its guest only; moved in or out, it is off again', { skip }, async () => {
  const id = D['Longer un fjord'],
    move = to =>
      page(
        `const m = q('#category'); m.value = ${to}; for (const e of ['input', 'change']) m.dispatchEvent(new Event(e, { bubbles: true })); window.confirm = () => true; q('#dreamForm .btn:not([type=button])').click(); await until(() => q('#oddsShow') && !location.hash.startsWith('#edit'))`,
      ),
    box = () => page("return [q('#oddsShow').hidden, q('#oddsShow input').checked, q('#oddsShow small').textContent]"),
    form = () => page("q('a[href^=\"#edit\"]').click(); await until(() => q('#dreamForm'))"),
    nobody = "Personne d'autre ne voit ce rêve pour l'instant.";
  await call('PUT', '/dreams/' + id, { oddsShown: true });
  await at('c=garden', '#gPass');
  await page(
    `q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => entry('Secret A')); await go('d=${id}', '#oddsShow')`,
  );
  assert.equal((await box())[1], true);
  await form();
  await move("[...m.options].find(o => o.value.startsWith('garden')).value");
  assert.deepEqual(await box(), [false, false, nobody]);
  await page("q('#oddsShow input').click(); await settled()");
  assert.equal((await box())[1], true);
  await form();
  await move("'travel'");
  assert.deepEqual(await box(), [false, false, nobody]);
  const d = (await call('GET', '/list')).dreams.find(d => d.title === 'Longer un fjord');
  D['Longer un fjord'] = d.id;
  assert.deepEqual([d.own.oddsShown, !!d.own.odds, d.own.audience], [false, true, 'private']);
  await call('PUT', '/dreams/' + d.id, { audience: 'list' });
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
        ['d=' + D['Longer un fjord'], '.odds', '.odds .chip, #oddsShow'],
        ['', '#likely', '#likely'],
        ['edit=' + D['Longer un fjord'], '#oddsTheme', '.odds .chip, #oddsTheme'],
        ['settings', '#oddsCard', '#oddsCard .chk'],
      ]) {
        await at(hash, wait);
        const r = await page(
          `return [document.documentElement.scrollWidth <= innerWidth, [...document.querySelectorAll('${parts}')].every(e => { const { height, width, right } = e.getBoundingClientRect(); return e.matches('.link') || (height >= 43 && (!e.matches('select') || (width > 90 && right <= innerWidth))); })]`,
        );
        assert.deepEqual(r, [true, true], `${lang} ${w} ${hash}`);
      }
    }
  }
});
