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
/**
 * A change of the garden as the server can read it: all of it but the ids and what is encrypted. Those are random, and a word of
 * four letters is spelled there now and then; so they are looked at apart: nothing in what is encrypted reads as text.
 */
const readable = body => {
  const { index, put = [], ...rest } = JSON.parse(body);
  for (const sealed of [index, ...put.map(p => p.data)]) {
    assert.match(sealed, /^[\w-]{1000,}$/);
    assert.doesNotMatch(Buffer.from(sealed, 'base64url').toString('latin1'), /[\w\s":,{}]{24}/, 'encrypted');
  }
  for (const p of put) assert.match(p.id, /^[\w-]{16}$/);
  return JSON.stringify([rest, put.map(({ id, data, ...more }) => more)]);
};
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
/** On its page: opens the answers, folded once one is given; and what the page says of them. */
const unfold = "if (!q('.inplace')) q('[data-field=odds] [data-edit]').click(); await until(() => q('.inplace #oddsTheme')); ";
const answers = () =>
  page(
    `${unfold} return [...document.querySelectorAll('.inplace [name=odds]')].slice(1).map(i => [i.closest('label').textContent, i.checked])`,
  );
const answer = n =>
  page(
    `${unfold} q('#odds-${n || 'none'}').click(); q('.inplace [data-save]').click(); await until(() => !q('.inplace')); await settled()`,
  );
const said = () => page("return q('[data-field=odds] [data-says]')?.textContent ?? null");
const oddsOf = async t => (await call('GET', '/list')).dreams.find(d => d.title === t).own.odds;

test('how likely: on its page, the answer alone; touched, the five of them and the theme', { skip }, async () => {
  await size(375, 667);
  await at('d=' + D['Longer un fjord'], '#done');
  assert.equal(await said(), null);
  assert.match(await page("return q('[data-field=odds]').textContent"), /^\+ Ses chances/);
  assert.equal(await page("return !!q('.odds')"), false);
  assert.deepEqual(
    await answers(),
    PLAIN.map(t => [t, false]),
  );
  // Another theme before anything is said: the words only.
  await pick('#oddsTheme', 'weather');
  assert.deepEqual([(await answers())[0][0], await oddsOf('Longer un fjord')], ['Grand soleil', null]);
  // An answer, saved: folded again.
  await page("q('#odds-2').click(); q('.inplace [data-save]').click(); await until(() => !q('.inplace')); await settled()");
  assert.deepEqual([await said(), await oddsOf('Longer un fjord')], ['Belles éclaircies', { level: 2, theme: 'weather' }]);
  assert.equal(await page("return !!q('[data-field=odds] [data-says] svg')"), true, 'its picture');
  // The level stays, whatever the words.
  for (const [theme, says] of [
    ['needs', 'Il me faut du temps'],
    ['dandelion', 'En fleur'],
    ['weather', 'Belles éclaircies'],
    ['plain', 'À portée de main'],
  ]) {
    await page(unfold);
    await pick('#oddsTheme', theme);
    await page("q('.odds').scrollIntoView({ block: 'center' })");
    await shot('theme-' + theme);
    await page("q('.inplace [data-save]').click(); await until(() => !q('.inplace')); await settled()");
    assert.deepEqual([await said(), await oddsOf('Longer un fjord')], [says, { level: 2, theme }]);
  }
  // Answered on another device meanwhile: said, and never replaced without a yes.
  await page(unfold);
  await call('PUT', '/dreams/' + D['Longer un fjord'], { odds: { level: 1, theme: 'needs' } });
  await page("q('#odds-4').click(); q('.inplace [data-save]').click(); await until(() => q('.inplace .err'))");
  assert.match(await page("return q('.inplace [data-why]').textContent"), /Je n'ai qu'à me décider/);
  await page("q('.inplace [data-no]').click(); await until(() => !q('.inplace'))");
  assert.deepEqual([await said(), await oddsOf('Longer un fjord')], ["Je n'ai qu'à me décider", { level: 1, theme: 'needs' }]);
  await answer(0);
  assert.deepEqual([await said(), await oddsOf('Longer un fjord')], [null, null]);
});

test('a draft that says nothing of it leaves the answer given since', { skip }, async () => {
  await at('edit=' + D['Longer un fjord'], '#oddsTheme');
  await page("type('#why', 'pour le vent'); await wait(50)");
  await at('d=' + D['Longer un fjord'], '[data-field=odds]');
  await answer(3);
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
  assert.equal(await page("return !!q('[data-field=odds]')"), false);
  await page("q('#wish').click(); await until(() => q('[data-field=odds]'))");
  assert.equal(await page('return document.activeElement.id'), 'wish');
  await at('edit=' + D['Voir Venise'], '#oddsTheme');
  await page("q('#odds-3').click(); q('#dreamForm .btn').click(); await until(() => q('#wish'))");
  assert.equal(await said(), 'Possible');
  await page("q('#wish').click(); await until(() => !q('[data-field=odds]'))");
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
  await at('d=' + D[none], '[data-field=odds]');
  assert.equal((await answers())[0][0], "Je n'ai qu'à me décider");
  await at('new', '#oddsTheme');
  assert.equal(await page("return q('#oddsTheme').value"), 'needs');
  await at('d=' + D['Longer un fjord'], '[data-field=odds]');
  assert.equal(await said(), 'Une graine au vent');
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
  assert.doesNotMatch(was, /data-field|data-grip|class="odd"|Un peu fou|priorité/i);
});

test('« See as… »: neither, whatever this browser remembers', { skip }, async () => {
  await travel();
  await at('all', '#by');
  await page("q('#by').value = 'mine'; q('#by').dispatchEvent(new Event('change', { bubbles: true }))");
  for (const hash of ['as=m-fanny', 'as=m-fanny&all', 'as=m-fanny&c=travel', 'as=m-fanny&d=' + D['Longer un fjord']]) {
    await at(hash, hash.includes('d=') ? '#big' : '.list a, .tiles a');
    assert.deepEqual(
      await page(
        "return [!!q('[data-field], [data-grip], [data-mine], [data-by], .odds, .odd, #likely, #by option:is([value=mine], [value=likely])'), /priorité|À portée|Un peu fou/i.test(q('main').textContent)]",
      ),
      [false, false],
      hash,
    );
  }
});

/** In the panel: whether the box is out of sight, ticked, who is said to see it, and what they read. */
const box = () =>
  page(`${unfold} return [q('#oddsShow').hidden, q('#oddsShown').checked, q('#oddsShow small').textContent, q('#oddsReads').textContent]`);
const keepIt = "q('.inplace [data-save]').click(); await until(() => !q('.inplace')); await settled();";
const toggle = () => page(`${unfold} q('#oddsShown').click(); ${keepIt}`);
/** Folded: who reads it. */
const under = () => page("return [q('#oddsSeen')?.textContent, getComputedStyle(q('#oddsSeen')).display !== 'none']");
const leave = () => page("q('.inplace [data-no]').click(); await until(() => !q('.inplace'))");
const ALONE = "Personne d'autre ne le voit.";
const TO_FANNY = 'Montré à : Fanny.';
const ownOf = async id => (await call('GET', '/list')).dreams.find(d => d.id === id).own;

test('shown to those who see the dream: off at first, says who and what, and taken back at once', { skip }, async () => {
  const id = D['Longer un fjord'],
    fanny = 'Qui le verra : Fanny.';
  await call('PUT', '/dreams/' + id, { odds: null });
  await at('d=' + id, '[data-field=odds]');
  assert.equal((await box())[0], true, 'nothing said, nothing to show');
  await pick('#oddsTheme', 'needs');
  // An answer does not close it: the box comes with it.
  await page("q('#odds-4').click()");
  assert.deepEqual(await box(), [false, false, fanny, ALONE]);
  await page(keepIt);
  assert.deepEqual([await said(), await under()], ["Il me faut quelqu'un", [ALONE, true]]);
  // Ticked: what they will read, and nothing sent before it is saved.
  await page(`${unfold} q('#oddsShown').click()`);
  assert.deepEqual(await box(), [false, true, fanny, "Ils liront : « Il me faut quelqu'un », une fois enregistré."]);
  assert.equal((await ownOf(id)).oddsShown, false);
  await page("q('#oddsShow').scrollIntoView({ block: 'center' })");
  await shot('show-odds');
  await page(keepIt);
  assert.deepEqual([await under(), (await ownOf(id)).oddsShown], [[TO_FANNY, true], true]);
  await shot('show-odds-folded');
  assert.equal((await box())[3], "Ils lisent : « Il me faut quelqu'un ».");
  // Another theme needs no new yes: the panel says what will be read.
  await pick('#oddsTheme', 'weather');
  assert.match((await box())[3], /^Ils liront : « (?!Il me faut)/);
  // Unticked, not saved: they still read it, and nothing says otherwise.
  await page("q('#oddsShown').click()");
  assert.equal((await box())[3], "Ils lisent « Il me faut quelqu'un » jusqu'à l'enregistrement.");
  await leave();
  // What the other person has: the answer, and nothing to change it.
  const seen = async hash => {
    await at('as=m-fanny' + hash, hash.includes('d=') ? '#big' : '.list a, .tiles a');
    return page(
      "return [q('.odds.given')?.textContent ?? '', document.querySelectorAll('.odd').length, !!q('[data-field], #oddsTheme, #oddsShow, #oddsSeen, #likely')]",
    );
  };
  const words = await seen('&d=' + id);
  assert.match(words[0], /^Ses chances de se réaliser./);
  assert.deepEqual(words.slice(1), [1, false]);
  await page("q('.odds.given').scrollIntoView({ block: 'center' })");
  await shot('show-odds-seen');
  assert.deepEqual(await seen('&c=travel'), ['', 1, false]);
  // Wherever more people are about to see it: in the form, on its page, and for the whole list.
  const says = /Ce rêve montre aussi ses chances/;
  await at('edit=' + id, '#audience');
  assert.match(await page("return q('#audience').textContent"), says);
  await at('d=' + id, '[data-field=seen]');
  const asks = "q('[data-field=seen] [data-edit]').click(); return (await until(() => q('.inplace #audience'))).textContent";
  assert.match(await page(asks), says);
  await at('share', '#with');
  assert.match(await page("return q('main').textContent"), /1 rêve montre aussi ses chances/);
  // Refused: still shown, and the page says so.
  await at('d=' + id, '[data-field=odds]');
  await page(
    `${unfold} const real = window.fetch; window.fetch = (u, o) => (o?.method === 'PUT' ? Promise.reject(new TypeError('x')) : real(u, o)); q('#oddsShown').click(); q('.inplace [data-save]').click(); await until(() => q('.inplace .err')); window.fetch = real`,
  );
  assert.equal((await ownOf(id)).oddsShown, true);
  assert.equal((await box())[3], "Ils lisent « Il me faut quelqu'un » jusqu'à l'enregistrement.");
  await page(keepIt);
  assert.deepEqual([await under(), (await ownOf(id)).oddsShown], [[ALONE, true], false]);
  assert.deepEqual(await seen('&d=' + id), ['', 0, false]);
  await at('edit=' + id, '#audience');
  assert.doesNotMatch(await page("return q('#audience').textContent"), says);
  // The answer taken back unticks it, for the next one too.
  await at('d=' + id, '[data-field=odds]');
  await toggle();
  await answer(0);
  assert.equal(await said(), null);
  await answer(4);
  assert.deepEqual([(await box()).slice(0, 2), (await ownOf(id)).oddsShown], [[false, false], false]);
  await leave();
});

test('shown: « Undo » puts the box back with the answer; another device’s is never written over', { skip }, async () => {
  const id = D['Longer un fjord'],
    is = async () => {
      const { odds, oddsShown } = await ownOf(id);
      return [odds?.level ?? null, oddsShown];
    },
    undo = () => page("q('#toast button').click(); await until(() => q('#toast').textContent.includes('comme avant')); await settled()");
  await call('PUT', '/dreams/' + id, { odds: { level: 2, theme: 'plain' }, oddsShown: false });
  await at('d=' + id, '[data-field=odds]');
  await toggle();
  assert.deepEqual(await is(), [2, true]);
  await undo();
  assert.deepEqual(
    [await is(), await under()],
    [
      [2, false],
      [ALONE, true],
    ],
  );
  await toggle();
  // Taken back, the box goes with it; both come back.
  await answer(0);
  assert.deepEqual(await is(), [null, false]);
  await undo();
  assert.deepEqual(
    [await is(), await under()],
    [
      [2, true],
      [TO_FANNY, true],
    ],
  );
  await answer(5);
  await undo();
  assert.deepEqual(await is(), [2, true]);
  // Unticked elsewhere since: another answer is not shown by a page that does not know.
  await page(unfold);
  await call('PUT', '/dreams/' + id, { oddsShown: false });
  await page("q('#odds-4').click(); q('.inplace [data-save]').click(); await until(() => q('.inplace .err'))");
  assert.deepEqual(await is(), [2, false]);
  assert.match(await page("return q('.inplace [data-why]').textContent"), /À portée de main · Personne d'autre ne le voit/);
  await leave();
  // Ticked elsewhere since: nor is one chosen as « nobody sees it ».
  await page(unfold);
  await call('PUT', '/dreams/' + id, { oddsShown: true });
  await page("q('#odds-4').click(); q('.inplace [data-save]').click(); await until(() => q('.inplace .err'))");
  assert.deepEqual(await is(), [2, true]);
  assert.match(await page("return q('.inplace [data-why]').textContent"), /À portée de main · Montré à : Fanny/);
  await leave();
  assert.deepEqual(await under(), [TO_FANNY, true]);
});

test('shown: a lost answer, a slow one and a list only the link opens never pass for « nobody »', { skip }, async () => {
  const id = D['Longer un fjord'],
    // Saved, and the page never told.
    lost = `${unfold} { const real = window.fetch; window.fetch = async (u, o) => { const r = await real(u, o); if (o?.method === 'PUT') throw new TypeError('x'); return r; }; q('#oddsShown').click(); ${keepIt} window.fetch = real }`;
  await call('PUT', '/dreams/' + id, { odds: { level: 4, theme: 'needs' }, oddsShown: false });
  await at('d=' + id, '[data-field=odds]');
  // It asks again.
  await page(lost);
  assert.deepEqual(await under(), [TO_FANNY, true]);
  await page(lost);
  assert.deepEqual(await under(), [ALONE, true]);
  // Nor can it be read again: the page says that it does not know, open or folded, until it does.
  await page(
    `${unfold} { const real = window.fetch; window.fetch = async (u, o) => { if (o?.method === 'PUT') await real(u, o); throw new TypeError('x'); }; q('#oddsShown').click(); q('.inplace [data-save]').click(); await until(() => q('.inplace .err')); await settled(); window.fetch = real }`,
  );
  assert.match((await box())[3], /^Le serveur n'a pas répondu/);
  await leave();
  assert.match((await under())[0], /^Le serveur n'a pas répondu/);
  await at('d=' + id, '[data-field=odds]');
  assert.deepEqual(await under(), [TO_FANNY, true]);
  // Taken back: said once it is so, even left and come back to, and leaving before that is asked about.
  await page(`${unfold} hold('/dreams/'); q('#oddsShown').click(); q('.inplace [data-save]').click(); await asked('/dreams/')`);
  const leaves = () => page('return leaves()');
  assert.deepEqual(
    [await page("return [q('#oddsReads').textContent, q('#oddsSeen').textContent]"), await leaves()],
    [['Enregistrement…', 'Enregistrement…'], false],
  );
  await page(`location.hash = 'c=travel'; await until(() => q('.list')); location.hash = 'd=${id}'; await until(() => q('#oddsSeen'))`);
  assert.equal((await under())[0], 'Enregistrement…');
  await page("free('/dreams/'); await settled(); await until(() => !q('.inplace'))");
  assert.deepEqual([await under(), await leaves()], [[ALONE, true], true]);
  // Nobody but whoever has the link: the dream is seen, not this.
  const { shares } = (await call('GET', '/list')).own;
  await call('PUT', '/list', { shares: [] });
  await call('PUT', '/list/link', { on: true });
  await call('PUT', '/dreams/' + id, { oddsShown: true });
  await at('d=' + id, '[data-field=odds]');
  const link = 'Votre lien secret ouvre ce rêve, mais ne montre jamais ses chances.';
  assert.deepEqual(await under(), [link, true]);
  assert.deepEqual((await box()).slice(1), [true, link, ALONE]);
  await leave();
  await call('PUT', '/dreams/' + id, { oddsShown: false });
  await call('PUT', '/list/link', { on: false });
  await call('PUT', '/list', { shares: shares.map(({ kind, id }) => ({ kind, id })) });
});

/** Whatever is changed is saved, but no answer comes, nor to what is asked next: until it is put back. */
const LOST =
  "window.real = window.fetch; window.fetch = async (u, o) => { if (o?.method && o.method !== 'GET') await real(u, o); throw new TypeError('x'); };";
const FOUND = 'window.fetch = real;';
const SAVE = "q('.inplace [data-save]').click();";
const inGarden = `(await until(() => q('#gPass'))).value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => entry('Secret A'));`;
const both = "[q('#oddsReads')?.textContent, q('#oddsSeen').textContent]";

test('shown: the locked categories closed meanwhile, another dream’s page still waits for the server', { skip }, async () => {
  const id = D['Longer un fjord'],
    wait = ['Enregistrement…', 'Enregistrement…'];
  await call('PUT', '/dreams/' + id, { odds: { level: 2, theme: 'plain' }, oddsShown: false });
  await at('c=garden', '#gPass');
  await page(`${inGarden} await go('d=${id}', '#oddsSeen'); q('[data-shut]').click(); await wait(200)`);
  assert.deepEqual(
    await page(`${unfold} hold('/dreams/'); q('#oddsShown').click(); ${SAVE} await asked('/dreams/'); return ${both}`),
    wait,
  );
  await page("free('/dreams/'); await settled()");
  assert.deepEqual(await under(), [TO_FANNY, true]);
  // Closed while it is on its way.
  await at('c=garden', '#gPass');
  await page(
    `${inGarden} await go('d=${id}', '#oddsSeen'); ${unfold} hold('/dreams/'); q('#oddsShown').click(); ${SAVE} await asked('/dreams/'); q('[data-shut]').click(); await wait(200)`,
  );
  assert.deepEqual(await page(`return [${both}, leaves()]`), [wait, false]);
  await page("free('/dreams/'); await settled()");
  assert.deepEqual(await under(), [ALONE, true]);
  // No answer at all.
  await page(`${unfold} ${LOST} q('#oddsShown').click(); ${SAVE} await until(() => q('.inplace .err')); await wait(100); ${FOUND}`);
  assert.match((await under())[0], /^Le serveur n'a pas répondu/);
  // Taken back at once: it is asked, whatever was there before.
  await page(`q('#oddsShown').click(); ${SAVE} await settled()`);
  assert.equal((await ownOf(id)).oddsShown, true);
  assert.match(await page("return q('.inplace [data-why]').textContent"), /Montré à : Fanny/, 'both are shown, and a button chooses');
  await page(`${SAVE} await until(() => !q('.inplace')); await settled()`);
  assert.deepEqual([await under(), (await ownOf(id)).oddsShown], [[ALONE, true], false]);
});

test('shown in a locked category: no answer, and it cannot be read again: never « nobody »', { skip }, async () => {
  await at('c=garden', '#gPass');
  await page(`${inGarden} entry('Secret C').click(); await until(() => q('[data-field=odds]'))`);
  await answer(2);
  assert.deepEqual(await under(), [ALONE, true]);
  await page(`${unfold} ${LOST} q('#oddsShown').click(); ${SAVE} await until(() => q('.inplace .err')); await wait(100); ${FOUND}`);
  assert.match((await box())[3], /^Le serveur n'a pas répondu/);
  await leave();
  assert.match((await under())[0], /^Le serveur n'a pas répondu/);
  // Drawn again from what this page remembers: it knows no better.
  await page("const at = location.hash; await go('', '.to-all'); await go(at.slice(1), '#oddsSeen')");
  assert.doesNotMatch((await under())[0], /^Personne d'autre ne le voit/);
  await at('c=garden', '#gPass');
  await page(`${inGarden} entry('Secret C').click(); await until(() => q('#oddsSeen'))`);
  assert.equal((await under())[0], "Personne d'autre ne voit ce rêve pour l'instant.", 'it was saved');
  // Nor when another dream is on screen as the answer is lost.
  await page(`${unfold} window.real = window.fetch; const gate = new Promise(r => (window.gate = r)); window.sent = false;
    window.fetch = async (u, o) => { if (o?.method && o.method !== 'GET') { await real(u, o); window.sent = true; await gate; } throw new TypeError('x'); };
    q('#oddsShown').click(); ${SAVE} await until(() => window.sent); const at = location.hash;
    location.hash = 'c=' + encodeURIComponent([...document.querySelectorAll('a[href*="c=garden"]')].at(-1)?.getAttribute('href').split('c=')[1] ?? 'garden'); await until(() => entry('Secret A')); entry('Secret A').click(); await until(() => q('h1')?.textContent.includes('Secret A') && q('[data-field=odds]'));
    window.gate(); await settled(); ${FOUND} location.hash = at; await until(() => q('h1')?.textContent.includes('Secret C'))`);
  assert.match((await under())[0], /^Le serveur n'a pas répondu/);
  await at('c=garden', '#gPass');
  await page(`${inGarden} entry('Secret C').click(); await until(() => q('#oddsSeen'))`);
  await answer(0);
});

test('shown: while who sees the dream changes, nor is it « nobody »', { skip }, async () => {
  const id = D['Longer un fjord'],
    open = `${"q('[data-field=seen] [data-edit]').click(); (await until(() => q('.inplace #a-list'))).click();"}`;
  await call('PUT', '/dreams/' + id, { odds: { level: 2, theme: 'plain' }, oddsShown: true, audience: 'private' });
  await at('d=' + id, '#oddsSeen');
  assert.equal((await under())[0], "Personne d'autre ne voit ce rêve pour l'instant.");
  await page(`${open} hold('/dreams/'); ${SAVE} await asked('/dreams/')`);
  assert.equal((await under())[0], 'Enregistrement…');
  await page("free('/dreams/'); await settled(); await until(() => !q('.inplace'))");
  assert.deepEqual(await under(), [TO_FANNY, true]);
  // Ticked after that panel was opened: it counts too.
  await call('PUT', '/dreams/' + id, { audience: 'private', oddsShown: false });
  await at('d=' + id, '#oddsSeen');
  await page(`${open} q('[data-field=odds] [data-edit]').click(); await until(() => q('#oddsShown')); q('#oddsShown').click(); q('[data-field=odds] [data-save]').click();
    await until(() => !q('[data-field=odds] .inplace')); await settled(); hold('/dreams/'); q('[data-field=seen] [data-save]').click(); await asked('/dreams/')`);
  assert.equal((await under())[0], 'Enregistrement…');
  await page("free('/dreams/'); await settled(); await until(() => !q('.inplace'))");
  assert.deepEqual(await under(), [TO_FANNY, true]);
  // Its answer lost, but read again: it is saved, and the page says so.
  await call('PUT', '/dreams/' + id, { audience: 'private' });
  await at('d=' + id, '#oddsSeen');
  await page(
    `${open} window.real = window.fetch; window.fetch = async (u, o) => { const r = await real(u, o); if (o?.method === 'PUT') throw new TypeError('x'); return r; }; ${SAVE} await until(() => !q('.inplace')); await settled(); ${FOUND}`,
  );
  assert.deepEqual(await under(), [TO_FANNY, true]);
  // Not read again either.
  await call('PUT', '/dreams/' + id, { audience: 'private' });
  await at('d=' + id, '#oddsSeen');
  await page(`${open} ${LOST} ${SAVE} await until(() => q('.inplace .err')); await wait(100); ${FOUND}`);
  assert.match((await under())[0], /^Le serveur n'a pas répondu/);
  await leave();
  await call('PUT', '/dreams/' + id, { audience: 'list', oddsShown: false });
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
    window.sent = []; const real = window.fetch; window.fetch = (u, o) => { sent.push([String(u), o?.body ?? null]); return real(u, o); }`);
  assert.deepEqual(await shown(), ['Secret A', 'Secret B', 'Secret C']);
  await drag('Secret C', 'Secret A');
  assert.deepEqual(await shown(), ['Secret C', 'Secret A', 'Secret B']);
  await page("entry('Secret B').click(); await until(() => q('[data-field=odds]'))");
  await answer(5);
  const all = await page('return sent'),
    changes = all.filter(([, body]) => body !== null);
  assert.ok(changes.length >= 2 && changes.every(([u]) => u.endsWith('/changes')), JSON.stringify(all.map(([u]) => u)));
  // The garden's own id is random too.
  const [, own] = /\/garden\/([\w-]+)\/changes$/.exec(changes[0][0]),
    sent = [...all.map(([u]) => u.replaceAll(own, '')), ...changes.map(([, body]) => readable(body))].join();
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

test('in a locked category: shown to its guest only; moved in or out, it is off again; as long, ticked or not', { skip }, async () => {
  const id = D['Longer un fjord'],
    move = to =>
      page(
        `window.confirm = () => true; q('[data-field=category] [data-edit]').click(); (await until(() => q('.inplace [value^="${to}"]'))).click(); await until(() => q('#oddsSeen') && !q('main').inert && !q('.inplace')); await settled()`,
      ),
    nobody = "Personne d'autre ne voit ce rêve pour l'instant.";
  await call('PUT', '/dreams/' + id, { oddsShown: true });
  await at('c=garden', '#gPass');
  await page(
    `q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => entry('Secret A')); await go('d=${id}', '#oddsSeen')`,
  );
  assert.equal((await under())[0], TO_FANNY);
  await move('garden');
  assert.deepEqual(
    [await under(), (await box()).slice(0, 3)],
    [
      [ALONE, true],
      [false, false, nobody],
    ],
  );
  await leave();
  await page(
    "window.sent = []; const real = window.fetch; window.fetch = (u, o) => { if (o?.method && o.method !== 'GET') sent.push(String(o.body ?? '')); return real(u, o); }",
  );
  await toggle();
  assert.equal((await under())[0], nobody);
  await toggle();
  assert.equal((await under())[0], ALONE);
  await page("q('#toast button').click(); await until(() => q('#toast').textContent.includes('comme avant')); await settled()");
  assert.equal((await under())[0], nobody, 'undone there too');
  const sent = (await page('return sent')).filter(b => b.length > 200);
  assert.equal(sent.length, 3);
  assert.equal(new Set(sent.map(b => JSON.parse(b).put[0].data.length)).size, 1, 'as long, ticked or not');
  assert.doesNotMatch(sent.map(readable).join(), /odds|shown|told/i);
  await move('travel');
  assert.deepEqual(
    [await under(), (await box()).slice(0, 3)],
    [
      [ALONE, true],
      [false, false, nobody],
    ],
  );
  await leave();
  const d = (await call('GET', '/list')).dreams.find(d => d.title === 'Longer un fjord');
  D['Longer un fjord'] = d.id;
  assert.deepEqual([d.own.oddsShown, !!d.own.odds, d.own.audience], [false, true, 'private']);
  await call('PUT', '/dreams/' + d.id, { audience: 'list' });
});

test('on a phone, a tablet and a computer, in every language', { skip }, async () => {
  const langs = readdirSync(new URL('../locales/ui/', import.meta.url)).map(f => f.replace('.json', ''));
  await call('PUT', '/dreams/' + D['Longer un fjord'], { odds: { level: 4, theme: 'needs' }, oddsShown: true, audience: 'list' });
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
        ['d=' + D['Longer un fjord'], '[data-field=odds]', '.odds .chip, #oddsTheme, #oddsShow'],
        ['', '#likely', '#likely'],
        ['edit=' + D['Longer un fjord'], '#oddsTheme', '.odds .chip, #oddsTheme'],
        ['settings', '#oddsCard', '#oddsCard .chk'],
      ]) {
        await at(hash, wait);
        if (hash.startsWith('d=')) await page(unfold);
        const r = await page(
          `return [document.documentElement.scrollWidth <= innerWidth, [...document.querySelectorAll('${parts}')].every(e => { const { height, width, right } = e.getBoundingClientRect(); return e.matches('.link') || (height >= 43 && (!e.matches('select') || (width > 90 && right <= innerWidth))); })]`,
        );
        assert.deepEqual(r, [true, true], `${lang} ${w} ${hash}`);
      }
    }
  }
});
