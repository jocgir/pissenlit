// The garden's page itself, in a Chrome without a window, against the app: what is typed is never lost, whatever ends late.
import { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { cdp, drag, page, PNG, skip, sleep, startChrome, stopChrome } from './chrome.mjs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from './halves.mjs';
import { nothingOf } from './nothing.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { shotsOf } from '../src/ui/garden/content.ts';
import { acceptInvite, createGarden, openMine, readGardens } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';

let app, site, garden;

const wireOf = who => ({
  call: async (m, p, b, t) => JSON.parse(Buffer.from(await send(who, m, p, b === undefined ? undefined : JSON.stringify(b), t)).toString()),
  bytes: (p, b, t) => send(who, b ? 'PUT' : 'GET', p, b, t),
});
const wire = wireOf('jules');
async function send(who, method, path, body, token) {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { cookie: `pl_session=t-${who}`, ...(token ? { [TOKEN_HEADER]: token } : {}) },
    body,
  });
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (r.ok) return bytes;
  throw Object.assign(new Error('refused'), JSON.parse(Buffer.from(bytes).toString()));
}
const none = { get: () => 0, set: () => {} };
const content = (title, text) => ({ title, text, since: UNKNOWN, status: 'someday', created: '2026-01-02T03:04:05.000Z' });
const now = async () => openMine(wire, none, (await readGardens(wire)).mine, { passphrase: PASS });
const byTitle = async t => [...(await now()).entries.values()].filter(e => e.content.title === t);
/** One once it is saved as said: what is sent after the page was left has no time of its own. */
const saved = async (t, as) => {
  for (let i = 0; i < 100; i++) {
    const [e] = await byTitle(t);
    if (e && as(e.content)) return e.content;
    await sleep(100);
  }
  assert.fail(`« ${t} » is not saved so: ${JSON.stringify((await byTitle(t)).map(e => e.content))}`);
};

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(
    ['jules', 'fanny'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW);
    INSERT INTO partners (member_id,partner_id) VALUES ('m-jules','m-fanny');`,
  );
  // Passkeys want a name, not an address made of numbers.
  site = app.base.replace('127.0.0.1', 'localhost');
  garden = await createGarden(wire, none, PASS, newCode());
  for (const t of ['Alpha', 'Bêta', 'Delta']) await garden.save(null, 0, content(t, 'premier texte'), []);
  const bin = await garden.save(null, 0, content('Jetée', ''), []);
  await garden.remove(bin, 1);
  await startChrome(site, 't-jules');
});
after(async () => {
  await stopChrome();
  app?.stop();
});
const visit = async hash => {
  await cdp('Page.navigate', { url: 'about:blank' });
  await cdp('Page.navigate', { url: site + '/#' + hash });
  for (let i = 0; i < 100 && !(await page("return location.href !== 'about:blank' && !!window.tap").catch(() => false)); i++)
    await sleep(50);
};
/** Through the door, by the passphrase. */
const enter = `await until(() => q('#gPass')); q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('[data-shut]')); `;
beforeEach(async () => {
  if (skip) return;
  await visit('c=garden');
  await page(`${enter} await until(() => q('#gNotes'))`);
});
/** All that the page shows or keeps. */
const kept = `JSON.stringify([document.documentElement.outerHTML, document.title, location.href, { ...localStorage }, { ...sessionStorage }])`;
const JPEG = `const c = document.createElement('canvas'); c.width = 900; c.height = 600; const x = c.getContext('2d');
  for (let i = 0; i < 300; i++) { x.fillStyle = 'hsl(' + ((i * 37) % 360) + ' 80% 50%)'; x.fillRect((i * 97) % 900, (i * 61) % 600, 90, 90); }
  const jpeg = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9)); `;
const choose = (
  input,
  n = 2,
) => `${JPEG} { const t = new DataTransfer(); for (let i = 0; i < ${n}; i++) t.items.add(new File([jpeg], i + '.jpg', { type: 'image/jpeg' }));
  const f = q('${input}'); f.files = t.files; f.dispatchEvent(new Event('change', { bubbles: true })); } `;
const clear = async title => (await wire.call('GET', '/list')).dreams.filter(d => d.title === title);

test('closed, a tile that says nothing; its door, then a category like the others; closed again, nothing is left', { skip }, async () => {
  const r = await page(`
    q('[data-shut]').click(); await until(() => q('#gPass')); await go('', '.tiles'); const tile = () => q('.tile[href="#c=garden"]');
    const closed = tile().outerHTML, home = ${kept}; tile().click(); ${enter}
    await until(() => entry('Alpha')); const title = document.title, at = location.hash;
    await go('', '.tiles'); const open = tile().textContent, seeds = [...document.querySelectorAll('[data-title]')].map(e => e.dataset.title);
    type('#q', 'alph'); const found = !!entry('Alpha'); q('[data-shut]').click(); await until(() => tile());
    return { closed, home, title, at, open, seeds, found, after: ${kept}, query: q('#q')?.value ?? '', shut: !!q('[data-shut]') }`);
  nothingOf(['Alpha', 'Bêta'], r.closed);
  assert.doesNotMatch(r.closed, /\d (rêve|dream)/);
  nothingOf('Alpha', r.home);
  assert.deepEqual([r.title, r.at], ['Pissenlit', '#c=garden']);
  assert.match(r.open, /[34] (dreams|rêves)/);
  assert.ok(r.seeds.includes('Alpha'), 'on the dandelion too');
  assert.deepEqual([r.found, r.query, r.shut], [true, '', false]);
  nothingOf(['Alpha', 'Bêta', 'Delta', 'blob:'], r.after);
});

test('closing on a dream, in its viewer or its questions: all of it goes, and the door is there', { skip }, async () => {
  const g = await now(),
    e = [...g.entries.values()].find(x => x.content.title === 'Delta');
  await g.save(e.id, e.version, content('Delta', 'secret de Delta'), [Uint8Array.from(Buffer.from(PNG))]);
  const r = await page(`
    await wait(50); await go('settings', '#cats'); await go('c=garden', '#gNotes'); location.reload = () => {};
    const look = async f => { location.hash = 'c=garden'; (await until(() => entry('Delta'))).click(); await until(() => q('#done')); await f();
      q('[data-shut]').click(); await until(() => q('#gPass')); const s = ${kept}; ${enter} await until(() => q('#done')); return s; };
    const tab = []; const all = [await look(async () => tab.push(document.title)),
      await look(async () => { q('#done').click(); await until(() => q('dialog #dMemory')); type('#dMemory', 'mots en cours'); })];
    await until(() => q('dialog #dMemory')); return { all, tab, back: q('#dMemory').value }`);
  nothingOf(['Delta', 'mots en cours', 'blob:'], r.all);
  assert.deepEqual([r.tab, r.back], [['Pissenlit'], 'mots en cours']);
});

test('closed while a form is being written: nothing of it is left, and it comes back whole', { skip }, async () => {
  const r = await page(`
    await edit('Alpha'); type('#why', 'un long brouillon'); q('[data-shut]').click(); await until(() => q('#gPass')); const one = ${kept};
    ${enter} await until(() => q('#why')); const first = q('#why').value;
    await go('c=garden', '#gNotes'); await add('Avec photos', 'à finir'); ${choose('#file')} q('[data-shut]').click(); await until(() => q('#gPass')); const two = ${kept};
    ${enter} await until(() => q('#file')); const second = [q('#title').value, q('#why').value, q('#file').files.length, q('#category').value];
    await go('c=garden', '#gNotes'); const n = drafts();
    // An ordinary new dream does not take it up.
    await go('new&c=travel', '#why'); const other = q('#title').value; await go('c=garden', '#gNotes');
    q('[data-resume*="new"]').click(); await until(() => q('#file')); save(); await until(() => q('#done'));
    return { one, two, first, second, n, other }`);
  nothingOf(['brouillon', 'Avec photos', 'à finir', 'blob:'], [r.one, r.two]);
  assert.deepEqual([r.first, r.second, r.n, r.other], ['un long brouillon', ['Avec photos', 'à finir', 2, 'garden'], 2, '']);
  assert.equal((await byTitle('Avec photos'))[0].content.photos.length, 2);
  assert.equal((await byTitle('Alpha'))[0].content.text, 'premier texte');
});

test('chosen in an ordinary form, the garden opens over it; not one word stays in the browser', { skip }, async () => {
  const r = await page(`
    q('[data-shut]').click(); await go('new&c=joy', '#why'); type('#title', 'Compter les lucioles'); const before = ${kept};
    const pick = async () => { const m = q('#category'); m.value = 'garden'; for (const e of ['input', 'change']) m.dispatchEvent(new Event(e, { bubbles: true })); await until(() => q('dialog #gPass')); };
    await pick(); q('dialog [data-no]').click(); await until(() => !q('dialog')); const no = [q('#category').value, q('#audience').hidden];
    await pick(); ${enter} await until(() => !q('dialog') && !q('#apart').hidden); const words = JSON.stringify({ ...localStorage }), yes = [q('#category').value, q('#title').value, q('#audience').hidden];
    save(); await until(() => q('#done')); return { before, no, yes, words }`);
  assert.ok(r.before.includes('Compter les lucioles'));
  assert.deepEqual(
    [r.no, r.yes],
    [
      ['joy', false],
      ['garden', 'Compter les lucioles', true],
    ],
  );
  assert.ok(!r.words.includes('lucioles'));
  assert.equal((await byTitle('Compter les lucioles')).length, 1);
  assert.deepEqual(await clear('Compter les lucioles'), []);
});

test('the whole page of a dream works: steps, journal, photos in order and credited, done, not done', { skip }, async () => {
  await page(`await add('Tout essayer', 'pour voir'); save(); await until(() => q('#addStep'));
    type('#addNote textarea', 'une note en cours'); type('#addStep input', 'Un pas'); q('#addStep button').click(); await until(() => q('[data-step]'));
    if (q('#addNote textarea').value !== 'une note en cours') throw new Error('the note was lost');
    q('#addNote button').click(); await until(() => q('.note')); q('[data-step]').click(); await wait(300);
    ${choose('#photo')} await until(() => document.querySelectorAll('#arrange li').length === 2); q('#arrange').open = true;
    const first = q('#arrange img').src; q('[data-do=main]:enabled').click(); await until(() => q('#arrange img').src !== first);
    q('[data-do=credit]').click(); await until(() => q('#cAuthor')); q('#cAuthor').value = 'Ana'; q('dialog .btn').click(); await until(() => !q('dialog'));
    q('#done').click(); await until(() => q('#dMemory')); type('#dMemory', 'Quel jour'); q('dialog .btn:not([type=button])').click(); await until(() => q('#undone'))`);
  const [{ content: c }] = await byTitle('Tout essayer');
  assert.deepEqual(
    [c.status, c.memory, c.steps, c.notes.map(n => n.text)],
    ['done', 'Quel jour', [{ text: 'Un pas', done: true }], ['une note en cours']],
  );
  assert.equal(c.photos.length, 2);
  assert.equal(c.credits[c.photos[0]].author, 'Ana');
  assert.deepEqual(await clear('Tout essayer'), []);
});

test('a slow save, its page left: what is typed elsewhere stays there', { skip }, async () => {
  const r = await page(`
    await add('Lente', 'un'); hold('/changes'); save(); await asked('/changes'); await go('c=garden', '#gNotes'); await edit('Bêta'); type('#why', 'autre chose');
    free('/changes'); await wait(700); return [q('#title').value, q('#why').value, q('#dreamForm').inert]`);
  assert.deepEqual(r, ['Bêta', 'autre chose', false]);
  await saved('Lente', c => c.text === 'un');
});

test('closed while a photo is sent: the dream does not come back on screen', { skip }, async () => {
  const r = await page(`
    await add('Envoyer', 'mot à cacher'); save(); await until(() => q('#photo')); hold('/photos/');
    ${choose('#photo', 2)} await asked('/photos/'); q('[data-shut]').click(); await until(() => q('#gPass')); q('#gPass').value = 'en train'; free('/photos/'); await wait(900);
    if (q('#gPass').value !== 'en train') throw new Error('typed, and lost'); const a = ${kept}; ${enter} await until(() => q('#done')); q('#done').click(); await until(() => q('#dMemory')); type('#dMemory', 'un mot'); await settled(); hold('/photos/');
    { ${choose('#dPhoto', 1)} } q('dialog .btn:not([type=button])').click(); await asked('/photos/'); q('[data-shut]').click(); await until(() => q('#gPass')); free('/photos/'); await wait(900); return [a, ${kept}]`);
  nothingOf(['Envoyer', 'mot à cacher', 'un mot', 'blob:'], r);
  await saved('Envoyer', c => c.memory === 'un mot');
});

test('steps added on two devices are both there; done on both, it asks', { skip }, async () => {
  const at = await (await now()).save(null, 0, { ...content('Deux appareils', ''), steps: [{ text: 'Un', done: false }] }, []);
  await visit('c=garden');
  await page(`${enter} (await until(() => entry('Deux appareils'))).click(); await until(() => q('#addStep'))`);
  let g = await now(),
    e = g.entries.get(at);
  await g.save(at, e.version, { ...e.content, steps: [{ text: 'Zéro', done: false }, ...e.content.steps] }, []);
  await page(`q('[data-step]').click(); await until(() => document.querySelectorAll('[data-step]').length === 2); type('#addStep input', 'Trois'); q('#addStep button').click();
    await until(() => document.querySelectorAll('[data-step]').length === 3)`);
  g = await now();
  e = g.entries.get(at);
  assert.deepEqual(
    e.content.steps.map(s => [s.text, s.done]),
    [
      ['Zéro', false],
      ['Un', true],
      ['Trois', false],
    ],
  );
  await g.save(at, e.version, { ...e.content, status: 'done', doneOn: '2026-05-05', memory: 'le leur' }, []);
  await page(`q('#done').click(); await until(() => q('#dMemory')); type('#dMemory', 'le mien'); q('dialog .btn:not([type=button])').click(); (await until(() => q('[data-both]'))).click();
    await until(() => !q('dialog') && location.hash !== '#d=${at}')`);
  assert.deepEqual((await byTitle('Deux appareils')).map(x => x.content.memory).sort(), ['le leur', 'le mien']);
});

test('closed while a dream leaves the garden: nothing is left in clear', { skip }, async () => {
  const at = await (await now()).save(null, 0, content('Presque sorti', 'mots'), [Uint8Array.from(PNG)]);
  await visit('c=garden');
  await page(`${enter} await edit('Presque sorti'); const m = q('#category'); m.value = 'nature'; for (const e of ['input', 'change']) m.dispatchEvent(new Event(e, { bubbles: true }));
    window.confirm = () => true; hold('/photo/dream'); save(); await asked('/photo/dream'); q('[data-shut]').click(); await until(() => q('#gPass')); free('/photo/dream'); await wait(1500)`);
  assert.deepEqual(await clear('Presque sorti'), []);
  assert.ok((await now()).entries.has(at));
});

test('« let it fly » asked, closed, and done elsewhere meanwhile: both are there to choose', { skip }, async () => {
  const at = await (await now()).save(null, 0, content('Deux souvenirs', ''), []);
  await visit('c=garden');
  await page(`${enter} (await until(() => entry('Deux souvenirs'))).click(); (await until(() => q('#done'))).click(); await until(() => q('#dMemory')); type('#dMemory', 'le mien');
    q('[data-shut]').click(); await until(() => q('#gPass'))`);
  const g = await now(),
    e = g.entries.get(at);
  await g.save(at, 1, { ...e.content, status: 'done', doneOn: '2026-05-05', memory: 'le leur' }, []);
  await page(
    `${enter} await until(() => q('#dMemory')?.value === 'le mien'); q('dialog .btn:not([type=button])').click(); (await until(() => q('[data-both]'))).click(); await until(() => !q('dialog'))`,
  );
  assert.deepEqual((await byTitle('Deux souvenirs')).map(x => x.content.memory).sort(), ['le leur', 'le mien']);
});

test('a draft of an ordinary dream survives one of the garden, and the door left closed', { skip }, async () => {
  const pick = `{ const m = q('#category'); m.value = 'garden'; for (const e of ['input', 'change']) m.dispatchEvent(new Event(e, { bubbles: true })); await until(() => q('dialog #gPass')); }`;
  const r = await page(`
    await add('Du jardin', 'secret B'); q('[data-shut]').click(); await until(() => q('#gPass')); await go('new&c=joy', '#why'); type('#title', 'En clair'); type('#why', 'A');
    ${pick} const during = JSON.stringify({ ...localStorage }).includes('En clair'); q('dialog [data-no]').click(); await until(() => !q('dialog'));
    await go('c=garden', '#gPass'); ${enter} (await until(() => q('[data-resume]'))).click(); await until(() => q('#title')?.value === 'Du jardin'); type('#why', 'secret B2'); save(); await until(() => q('#done'));
    await go('new&c=joy', '#why'); const got = [during, q('#title').value, q('#why').value]; q('#cancel').click(); return got`);
  assert.deepEqual(r, [true, 'En clair', 'A']);
  assert.equal((await byTitle('Du jardin'))[0].content.text, 'secret B2');
});

test('a form of a dream deleted elsewhere: what was typed can still be kept', { skip }, async () => {
  const at = await (await now()).save(null, 0, content('Effacé ailleurs', 'avant'), []);
  await visit('c=garden');
  await page(`${enter} await edit('Effacé ailleurs'); type('#why', 'mes mots'); q('[data-shut]').click(); await until(() => q('#gPass'))`);
  const g = await now();
  await g.remove(at, 1);
  const n = await page(
    `${enter} await until(() => q('#why')); const n = q('#why').value; save(); (await until(() => q('[data-both]'))).click(); await until(() => q('#done')); return n`,
  );
  assert.equal(n, 'mes mots');
  assert.deepEqual(
    (await byTitle('Effacé ailleurs')).map(x => x.content.text),
    ['mes mots'],
  );
});

test('its own name leaves the settings when it closes; signing out everywhere closes it', { skip }, async () => {
  const r = await page(`
    q('[data-shut]').click(); await until(() => q('#gPass')); await go('settings', '#showGarden'); q('[data-do=edit][data-id=garden]').click(); await until(() => q('dialog #gPass')); ${enter}
    (await until(() => q('#catName'))).value = 'Nom caché'; q('dialog .btn').click(); await until(() => q('#cats').textContent.includes('Nom caché'));
    q('[data-shut]').click(); await until(() => q('#showGarden') && !q('[data-shut]')); await wait(200); return ${kept}`);
  assert.ok(!r.includes('Nom caché'));
  await (await now()).describe({ name: null });
});

test('deleted, then taken back; from the bin of the settings too', { skip }, async () => {
  const r = await page(`
    await add('Jeter', ''); save(); await toForm(); await tap('#delete'); await until(() => q('#toast button') && q('#gNotes')); const gone = !entry('Jeter');
    q('#toast button').click(); await until(() => entry('Jeter')); entry('Jeter').click(); await toForm(); await tap('#delete'); await until(() => q('#gNotes'));
    await go('settings', '[data-restore]'); const row = [...document.querySelectorAll('.bin')].find(b => b.textContent.includes('Jeter')); row.querySelector('button').click();
    await until(() => ![...document.querySelectorAll('.bin')].some(b => b.textContent.includes('Jeter'))); return gone`);
  assert.equal(r, true);
  assert.equal((await byTitle('Jeter')).length, 1);
});

test('changed on two devices: another field goes with mine; the same one is asked about, and nothing is lost', { skip }, async () => {
  await page(`await edit('Bêta'); type('#due', 'demain'); q('#w-year').click(); type('#wYear', '2031')`);
  let g = await now(),
    e = [...g.entries.values()].find(x => x.content.title === 'Bêta');
  await g.save(e.id, e.version, { ...e.content, text: 'le leur' }, []);
  await page(
    `save(); await until(() => q('#done')); await edit('Bêta').catch(() => {})`.replace(" await edit('Bêta').catch(() => {})", ''),
  );
  [e] = await byTitle('Bêta');
  assert.deepEqual([e.content.due, e.content.dueOn, e.content.text], ['demain', { kind: 'year', at: '2031' }, 'le leur']);
  await page(`await toForm(); await until(() => q('#why')); type('#why', 'le mien')`);
  g = await now();
  await g.save(e.id, e.version, { ...e.content, text: 'encore le leur' }, []);
  await page(`save(); await until(() => q('[data-both]')); hold('/changes'); q('[data-both]').click(); await asked('/changes')`);
  for (const type of ['keyDown', 'keyUp', 'keyDown', 'keyUp'])
    await cdp('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  assert.equal(await page(`const still = q('#dreamForm').inert; free('/changes'); await until(() => q('#done')); return still`), true);
  assert.deepEqual((await byTitle('Bêta')).map(x => x.content.text).sort(), ['encore le leur', 'le mien']);
});

test('into the garden: encrypted, read again, and only then the readable one goes, all of it', { skip }, async () => {
  const d = await wire.call('POST', '/dreams', {
    title: 'Marcher sur la glace',
    category: 'joy',
    since: { kind: 'year', at: '2015' },
    why: 'Doucement',
    due: 'un hiver',
    dueOn: { kind: 'winter', at: '2029-12' },
    audience: 'list',
  });
  await wire.call('POST', `/dreams/${d.id}/notes`, { text: 'Avec des crampons' });
  await wire.bytes(`/dreams/${d.id}/photo/dream`, PNG);
  const move = `const m = q('#category'); m.value = 'garden'; for (const e of ['input', 'change']) m.dispatchEvent(new Event(e, { bubbles: true })); window.asks = []; window.confirm = s => (asks.push(s), true); save(); `;
  // An address that grows once encoded goes in whole.
  const long = await wire.call('POST', '/dreams', {
    title: 'Lien long',
    category: 'joy',
    since: { kind: 'unknown', at: null },
    url: 'https://exemple.test/' + 'ж'.repeat(300) + '?page=7',
  });
  assert.ok(long.url.length > 1000 && long.url.endsWith('?page=7'));
  // Made elsewhere: the page reads its list again.
  await visit('c=garden');
  await page(enter);
  // The erasing does not go through: both are there, and it is said.
  const half =
    await page(`const real = window.fetch; window.down = true; window.fetch = async (u, o) => { if (down && String(u).endsWith('/erase')) throw new TypeError('offline'); return real(u, o); };
    await go('edit=${d.id}', '#why'); type('#why', 'Tout doucement'); q('#toast').textContent = ''; ${move} await until(() => q('#toast').textContent); return [asks, q('#toast').textContent, location.hash]`);
  assert.match(half[0][0], /backup|sauvegarde/);
  assert.match(half[1], /erased|effacée/);
  assert.equal(half[2], '#edit=' + d.id);
  assert.equal((await clear('Marcher sur la glace')).length, 1);
  // Again: the same one, once.
  await page(`down = false; save(); await until(() => q('#done')); if (location.hash.includes('${d.id}')) throw new Error('the same id')`);
  assert.deepEqual(await clear('Marcher sur la glace'), []);
  assert.ok(!(await wire.call('GET', '/bin')).some(x => x.id === d.id));
  for (const t of ['dream_images', 'dream_photos', 'dream_notes', 'dream_shares'])
    assert.equal(app.sql('DB', `SELECT COUNT(*) n FROM ${t} WHERE dream_id='${d.id}'`)[0].n, 0, t);
  await page(`await go('edit=${long.id}', '#why'); ${move} await until(() => q('#done'))`);
  assert.equal((await byTitle('Lien long'))[0].content.url, long.url);
  const there = await byTitle('Marcher sur la glace');
  assert.equal(there.length, 1);
  const c = there[0].content;
  assert.deepEqual([c.text, c.since.at, c.notes[0].text, c.created], ['Tout doucement', '2015', 'Avec des crampons', d.created]);
  assert.deepEqual([c.due, c.dueOn], ['un hiver', { kind: 'winter', at: '2029-12' }]);
  assert.deepEqual(Buffer.from(await (await now()).photo(c.photos[0])), PNG);
});

test('out of the garden: asked first, private, whole; refused on the way, nothing is left in clear', { skip }, async () => {
  const g = await now();
  const id = await g.save(
    null,
    0,
    {
      ...content('Pêcher la lune', 'Avec un seau'),
      notes: [{ id: 'n', text: 'La nuit', created: '2026-02-03T00:00:00.000Z' }],
      steps: [{ text: 'Trouver un seau', done: true }],
      dueOn: { kind: 'month', at: '2030-10' },
    },
    [{ is: Uint8Array.from(PNG), credit: { author: 'Ana', license: null, source: null } }],
  );
  const move = `const m = q('#category'); m.value = 'nature'; for (const e of ['input', 'change']) m.dispatchEvent(new Event(e, { bubbles: true })); `;
  const r = await page(`q('[data-shut]').click(); ${enter} await until(() => entry('Pêcher la lune')); await edit('Pêcher la lune'); ${move}
    window.confirm = () => false; save(); await wait(300); const stay = location.hash; window.confirm = () => true;
    const real = window.fetch; window.fetch = async (u, o) => (/dreams.*photo/.test(u) ? new Response('{"error":"non"}', { status: 500 }) : real(u, o));
    q('#toast').textContent = ''; save(); await until(() => q('#toast').textContent && !q('#dreamForm').inert); window.fetch = real; return stay`);
  assert.equal(r, '#edit=' + id);
  assert.deepEqual(await clear('Pêcher la lune'), []);
  assert.equal((await byTitle('Pêcher la lune')).length, 1);
  await page(`save(); await until(() => q('#done')); return location.hash`);
  const [d] = await clear('Pêcher la lune');
  assert.deepEqual(
    [d.category, d.own.audience, d.own.shares, d.own.notes[0].text, d.steps],
    ['nature', 'private', [], 'La nuit', [{ text: 'Trouver un seau', done: true }]],
  );
  assert.deepEqual([d.photos.length, d.photos[0].author, d.created], [1, 'Ana', '2026-01-02T03:04:05.000Z']);
  assert.deepEqual(d.dueOn, { kind: 'month', at: '2030-10' });
  assert.deepEqual(await byTitle('Pêcher la lune'), []);
});

test('its name, its place and its tile, in the settings', { skip }, async () => {
  const r = await page(`
    await go('settings', '#showGarden'); q('[data-do=edit][data-id=garden]').click(); await until(() => q('#catName')); q('#catName').value = 'Mes nuages'; q('dialog .btn').click();
    await until(() => q('#cats').textContent.includes('Mes nuages')); q('[data-do=up][data-id=garden]').click(); await wait(300);
    await go('', '.tiles'); const names = [...document.querySelectorAll('.tile b')].map(b => b.textContent);
    await go('settings', '#showGarden'); q('#showGarden').click(); await wait(300); q('[data-shut]').click(); await until(() => !q('[data-shut]') && q('#showGarden')); const shut = document.body.textContent.includes('Mes nuages');
    await go('', '.tiles'); const hidden = !q('.tile[href="#c=garden"]'); await go('settings', '#gardenCard a'); q('#gardenCard a').click(); ${enter} await until(() => q('h1').textContent === 'Mes nuages');
    await go('settings', '#showGarden'); q('#showGarden').click(); await wait(300); return { at: names.indexOf('Mes nuages'), n: names.length, shut, hidden }`);
  assert.deepEqual([r.at, r.shut, r.hidden], [r.n - 2, false, true]);
  assert.ok(!JSON.stringify(await wire.call('GET', '/list')).includes('nuages'));
});

test('the time before it closes: told once, then chosen, until the app is closed too', { skip }, async () => {
  const r = await page(`
    const told = q('#gTold').textContent; q('[data-told]').click(); const after = !!q('#gTold'), kept = localStorage.getItem('pissenlit-garden-delay');
    await go('garden&step=delay', '#gDelay'); const names = [...q('#gDelay').options].map(o => o.textContent), usual = q('#gDelay').value, hint = q('#gHidden').textContent;
    q('#gDelay').value = '0'; q('#gDelay').dispatchEvent(new Event('change', { bubbles: true }));
    return { told, after, kept, names, usual, changed: q('#gHidden').textContent !== hint, open: !!q('[data-shut]'), last: localStorage.getItem('pissenlit-garden-delay') }`);
  assert.match(r.told, /15/);
  assert.deepEqual([r.after, r.kept, r.usual, r.names.length, r.changed, r.open, r.last], [false, '15', '15', 5, true, true, '0']);
  await page("localStorage.removeItem('pissenlit-garden-delay')");
});

test('a shorter time chosen in another tab, a sign-out there, or a session that ended: this one follows', { skip }, async () => {
  const r = await page(`
    const said = () => new BroadcastChannel('pissenlit-signed-out').postMessage(null);
    said(); await until(() => q('#gPass')); ${enter} await until(() => entry('Alpha')); const real = window.fetch, clock = Date.now;
    window.fetch = (u, o) => String(u).includes('/api/') ? Promise.resolve(new Response('{"error":"x","code":"account.loginRequired"}', { status: 401 })) : real(u, o);
    Date.now = () => clock() + 25000; location.hash = ''; await until(() => !q('[data-shut]')); const left = ${kept};
    window.fetch = real; Date.now = clock; return left`);
  nothingOf(['Alpha', 'blob:'], r);
});
test('nothing of it in the export, in the sharing page, nor in « See as… »', { skip }, async () => {
  const r = await page(`
    let text = ''; const make = URL.createObjectURL; URL.createObjectURL = b => (b.type.startsWith('text') && b.text().then(t => (text = t)), make(b));
    await go('settings', '#export'); q('#export').click(); await until(() => text); const share = await go('share', '#makeLink, #copyLink') && q('main').textContent;
    await go('as=m-fanny', '.hero'); return [text, share, document.body.textContent]`);
  assert.ok(r[0].length > 20);
  nothingOf(['Alpha', 'Delta', 'premier texte'], r);
});

test('a photo of another site, by its address, is asked of nobody', { skip }, async () => {
  await page(
    "await add('Déposée', 'un'); window.sent = []; const f = fetch; window.fetch = (u, o) => (sent.push(String(u)), f(u, o)); q('#toast').textContent = ''",
  );
  // On a menu and on a text field too, where the browser would open it.
  for (const on of ['#category', '#why']) {
    await page("q('#toast').textContent = ''");
    await drag(on, {
      items: [
        { mimeType: 'text/uri-list', data: 'https://exemple.ca/a.png' },
        { mimeType: 'text/html', data: '<img src="https://exemple.ca/a.png">' },
      ],
    });
    await page("await until(() => q('#toast').textContent)");
  }
  assert.equal((await cdp('Target.getTargets')).targetInfos.filter(t => t.type === 'page').length, 1, 'no other tab');
  assert.deepEqual(await page("return [sent, performance.getEntriesByType('resource').filter(x => x.name.includes('exemple')).length]"), [
    [],
    0,
  ]);
  const dir = mkdtempSync(join(tmpdir(), 'pissenlit-drop-')),
    file = join(dir, 'a.png');
  writeFileSync(file, PNG);
  await drag('#dreamForm', { files: [file] });
  await page("await until(() => q('#file').files.length === 1); await wait(200); save(); await until(() => q('#done'))");
  assert.equal((await byTitle('Déposée'))[0].content.photos.length, 1);
  rmSync(dir, { recursive: true, force: true });
});

test('the person invited finds it beside the lists shared with them, to read only, without the journal', { skip }, async () => {
  const g = await now(),
    e = [...g.entries.values()].find(x => x.content.title === 'Alpha');
  await g.save(
    e.id,
    e.version,
    { ...e.content, notes: [{ id: 'n', text: 'pour moi seulement', created: '2026-02-03T00:00:00.000Z' }] },
    shotsOf(e.content),
  );
  const invite = await g.invite({ member: 'm-fanny' }),
    F = wireOf('fanny');
  await acceptInvite(F, none, (await readGardens(F)).others[0], invite, 'la rivière est douce en juin');
  const as = session => cdp('Network.setCookie', { name: 'pl_session', value: session, url: site });
  await as('t-fanny');
  try {
    await visit('shared');
    const r =
      await page(`(await until(() => q('a[href^="#g="]'))).click(); await until(() => q('#gPass')); q('#gPass').value = 'la rivière est douce en juin'; q('#gOpen .btn').click();
      (await until(() => entry('Alpha'))).click(); await until(() => q('.dream')); const text = q('main').textContent, can = !!q('#done, #photo, .pen, #addNote'), title = document.title;
      q('[data-shut]').click(); await until(() => q('#gPass')); return { text, can, title, after: ${kept} }`);
    assert.ok(r.text.includes('premier texte') && !r.text.includes('pour moi seulement'));
    assert.deepEqual([r.can, r.title], [false, 'Pissenlit']);
    nothingOf(['Alpha', 'premier texte'], r.after);
  } finally {
    await as('t-jules');
  }
});

/** A device's Face ID, played by Chrome. */
const faceId = async (options = {}) => {
  await cdp('WebAuthn.enable');
  const { authenticatorId } = await cdp('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      hasPrf: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
      ...options,
    },
  });
  return {
    keys: async () => (await cdp('WebAuthn.getCredentials', { authenticatorId })).credentials,
    set: yes => cdp('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: yes }),
    gone: () => cdp('WebAuthn.removeVirtualAuthenticator', { authenticatorId }),
  };
};
const told = "document.querySelector('#toast').textContent";
const turnOn = (then = "await until(() => q('[data-device]'))") => `
  q('#toast').textContent = '';
  if (!q('#gPresent')) location.hash = 'garden&step=device-add';
  await until(() => q('#gPresent')); q('#gNow').value = ${JSON.stringify(PASS)}; q('#gPresent .btn').click();
  await until(() => q('#gDeviceName')); const suggested = q('#gDeviceName').value, notice = q('#gDevices').innerText; type('#gDeviceName', 'Mon appareil');
  q('#gDevice .btn').click(); ${then};`;
const slots = async () => (await readGardens(wire)).mine.devices;

test('Face ID turned on, then it opens the garden; taken out, it no longer does', { skip }, async () => {
  const face = await faceId();
  try {
    const on = await page(`${turnOn()} return { suggested, name: q('[data-device]').parentElement.querySelector('b').textContent,
      kept: JSON.stringify([localStorage, sessionStorage]), dbs: (await indexedDB.databases()).length }`);
    assert.equal(on.name, 'Mon appareil');
    assert.ok(on.suggested);
    assert.equal(on.dbs, 0);
    const [slot] = await slots(),
      [key] = await face.keys();
    assert.equal(Buffer.from(key.credentialId, 'base64').toString('base64url'), slot.id);
    assert.equal(key.rpId, 'localhost', 'this host, and not one above it');
    assert.equal(key.isResidentCredential, true);
    assert.ok(!on.kept.includes(slot.id) && !on.kept.includes(slot.wrap), 'nothing of it in the browser');
    // Closed, then opened without a word typed.
    const opened = await page(`q('[data-shut]').click(); await until(() => q('#gKey') && !q('#gKeyBox').hidden); const pass = !!q('#gPass');
      q('#gKey').click(); await until(() => q('[data-device]')); location.hash = 'c=garden'; await until(() => q('.list')); const n = document.querySelectorAll('.list a').length; location.hash = 'garden'; await until(() => q('.choices')); return { pass, n }`);
    assert.equal(opened.pass, true, 'the passphrase is still asked for beside it');
    assert.equal(opened.n, (await now()).entries.size);
    // The same device twice: said, and nothing more is made.
    assert.match(await page(`${turnOn(`await until(() => ${told})`)} return ${told}`), /passkey|clé d'accès/);
    assert.equal((await slots()).length, 1);
    // The person is not recognised: closed.
    await face.set(false);
    const not = await page(`q('[data-shut]').click(); await until(() => q('#gKey') && !q('#gKeyBox').hidden); q('#toast').textContent = '';
      q('#gKey').click(); await until(() => ${told}); return { said: ${told}, open: !!q('[data-shut]') }`);
    assert.equal(not.open, false);
    assert.ok(not.said);
    await face.set(true);
    // Taken out from another device while this page shows its button.
    await (await now()).removeDevice(slot.id);
    const out = await page(
      `q('#toast').textContent = ''; q('#gKey').click(); await until(() => ${told}); return { said: ${told}, open: !!q('[data-shut]') }`,
    );
    assert.equal(out.open, false);
    // And the passphrase opens as before.
    assert.equal(
      await page(`q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('[data-shut]')); return true`),
      true,
    );
  } finally {
    await face.gone();
  }
});

test('a device that does not give the secret: said, and nothing is turned on', { skip }, async () => {
  const face = await faceId({ hasPrf: false });
  try {
    const said = await page(`${turnOn(`await until(() => ${told})`)} return ${told}`);
    assert.match(said, /secret/);
    // Tried again on the same screen: one useless passkey at most, not one more each time.
    await page(`q('#toast').textContent = ''; q('#gDevice .btn').click(); await until(() => ${told})`);
    assert.equal((await face.keys()).length, 1);
    assert.deepEqual(await slots(), []);
  } finally {
    await face.gone();
  }
});

test('the wrong passphrase, or a garden closed halfway, turns nothing on', { skip }, async () => {
  const face = await faceId();
  try {
    const r =
      await page(`location.hash = 'garden&step=device-add'; await until(() => q('#gPresent')); q('#gNow').value = 'une tout autre phrase'; q('#gPresent .btn').click();
      await until(() => ${told}); const said = ${told}, asked = !!q('#gDeviceName'); q('#toast').textContent = '';
      q('#gNow').value = ${JSON.stringify(PASS)}; q('#gPresent .btn').click(); await until(() => q('#gDeviceName'));
      q('[data-shut]').click(); await until(() => q('#gPass')); return { said, asked, button: !!q('#gKey') }`);
    assert.ok(r.said);
    assert.deepEqual([r.asked, r.button], [false, false]);
    assert.deepEqual([await slots(), await face.keys()], [[], []]);
  } finally {
    await face.gone();
  }
});

test('without any such lock on the device, the page says so and the passphrase is enough', { skip }, async () => {
  const r = await page(
    `location.hash = 'garden&step=device'; await until(() => (q('#gDevices p:nth-of-type(2)')?.textContent ?? '…') !== '…'); return !!q('#gDeviceAdd')`,
  );
  assert.equal(r, false);
});

test('a secret only given when asked again: one more answer, and it opens', { skip }, async () => {
  const face = await faceId();
  try {
    await page(`const real = navigator.credentials.create.bind(navigator.credentials);
      navigator.credentials.create = async o => { const c = await real(o); c.getClientExtensionResults = () => ({ prf: { enabled: true } }); return c; };
      ${turnOn()} q('[data-shut]').click(); await until(() => q('#gKey') && !q('#gKeyBox').hidden); q('#gKey').click(); await until(() => q('[data-shut]'))`);
    assert.equal((await slots()).length, 1);
    await (await now()).removeDevice((await slots())[0].id);
  } finally {
    await face.gone();
  }
});

test('opened with the passphrase while the passkey is slow to answer: what is typed stays', { skip }, async () => {
  const face = await faceId();
  try {
    const r = await page(`${turnOn()} q('[data-shut]').click(); await until(() => q('#gKey') && !q('#gKeyBox').hidden);
      const real = navigator.credentials.get.bind(navigator.credentials); let answer; const wait1 = new Promise(r => (answer = r));
      navigator.credentials.get = async o => { const c = await real(o); await wait1; return c; };
      q('#gKey').click(); q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen').requestSubmit(); await until(() => q('[data-shut]')); location.hash = 'c=garden'; await add('En cours', 'des mots');
      answer(); await wait(800); return q('#why')?.value`);
    assert.equal(r, 'des mots');
  } finally {
    await (await now()).removeDevice((await slots())[0].id);
    await face.gone();
  }
});

test('a device turned on elsewhere since the page was drawn: known, and its passkey is not replaced', { skip }, async () => {
  const face = await faceId();
  try {
    await page(turnOn());
    const [first] = await slots();
    // The page as it was before: its list is empty.
    const said = await page(`await go('c=garden', '#gNotes'); const real = window.fetch; let once = true;
      window.fetch = async (u, o) => { const r = await real(u, o); if (!once || !String(u).endsWith('/api/garden')) return r;
        const v = await r.json(); v.mine.devices = []; if (q('#gDeviceAdd')) once = false; return new Response(JSON.stringify(v)); };
      location.hash = 'garden&step=device'; await until(() => q('#gDeviceAdd')); once = false; const listed = document.querySelectorAll('[data-device]').length;
      ${turnOn(`await until(() => ${told})`)} return { listed, said: ${told} }`);
    assert.equal(said.listed, 0);
    assert.match(said.said, /passkey|clé d'accès/);
    assert.deepEqual([(await slots()).map(d => d.id), (await face.keys()).length], [[first.id], 1]);
  } finally {
    await (await now()).removeDevice((await slots())[0].id);
    await face.gone();
  }
});

test('no answer from the server while turning on: the passkey it may have kept is left alone', { skip }, async () => {
  const face = await faceId();
  try {
    await page(`const real = window.fetch; let down = false;
      window.fetch = async (u, o) => { if (down) throw new TypeError('offline'); const r = await real(u, o); if (String(u).endsWith('/devices')) { down = true; throw new TypeError('offline'); } return r; };
      ${turnOn(`await until(() => ${told})`)}`);
    assert.match(await page(`return ${told}`), /in the list|dans la liste/);
    const [slot] = await slots(),
      keys = await face.keys();
    assert.deepEqual(
      keys.map(k => Buffer.from(k.credentialId, 'base64').toString('base64url')),
      [slot.id],
    );
  } finally {
    await (await now()).removeDevice((await slots())[0].id);
    await face.gone();
  }
});

test('given up before the second answer: said, with what stays on the device', { skip }, async () => {
  const face = await faceId();
  try {
    const half = `navigator.credentials.create = async o => { const c = await create(o); c.getClientExtensionResults = () => ({ prf: { enabled: true } }); return c; };`,
      left = await page(`const create = navigator.credentials.create.bind(navigator.credentials); ${half}
        navigator.credentials.get = async () => { throw new DOMException('no', 'NotAllowedError'); };
        { ${turnOn("await until(() => !q('#gDeviceName') && q('#gDeviceNo'))")} } q('#gDeviceNo').click(); await until(() => ${told}); const cancelled = ${told}; q('#toast').textContent = '';
        navigator.credentials.get = async () => ({ rawId: new ArrayBuffer(16), response: { authenticatorData: new Uint8Array(37).fill(4).buffer }, getClientExtensionResults: () => ({}) });
        await until(() => q('#gDeviceAdd')); { ${turnOn(`await until(() => ${told})`)} } return [cancelled, ${told}]`);
    for (const said of left) assert.match(said, /Pissenlit/);
    assert.deepEqual(await slots(), []);
  } finally {
    await face.gone();
  }
});

test('the page left while the device asks: nothing is turned on, and the garden is not said to be closed', { skip }, async () => {
  const face = await faceId();
  try {
    const r =
      await page(`const real = navigator.credentials.create.bind(navigator.credentials); let answer; const later = new Promise(r => (answer = r));
      window.names = []; navigator.credentials.create = async o => { names.push(o.publicKey.user.name); const c = await real(o); await later; return c; };
      ${turnOn("const no = q('#gDeviceNo').disabled")}; await go('c=garden', '#gNotes'); answer(); await until(() => ${told}); return { no, said: ${told}, open: !!q('[data-shut]'), names }`);
    assert.deepEqual([r.no, r.open], [true, true]);
    assert.doesNotMatch(r.said, /closed|fermé/);
    assert.match(r.said, /Pissenlit/);
    assert.doesNotMatch(r.names[0], /\d:\d\d/, 'the only one: its name says what it opens, and no more');
    assert.deepEqual(await slots(), []);
  } finally {
    await face.gone();
  }
});

test('the garden’s passkey is told from the account’s: said before it is made, and by its name', { skip }, async () => {
  const face = await faceId();
  // The first category has a name of its own: no password manager is told of it.
  await (await now()).describe({ name: 'Danser sous la pluie' });
  try {
    const r = await page(`window.made = []; const real = navigator.credentials.create.bind(navigator.credentials);
      navigator.credentials.create = o => { made.push([o.publicKey.rp.name, o.publicKey.user.name, o.publicKey.user.displayName, o.publicKey.rp.id]); return real(o); };
      location.hash = 'garden&step=device'; await until(() => q('#gDeviceAdd')); const link = q('#gDevices .hint a').getAttribute('href');
      ${turnOn()} return { notice, link, made, suggested, help: q('#gKeyHelp').textContent, list: q('#gDevices').innerText }`);
    assert.match(r.notice, /“Pissenlit – Garden”.*new item.*DesCaps/s);
    assert.equal(r.link, '#account');
    assert.deepEqual(r.made, [['Pissenlit – Garden', 'Pissenlit – Garden', 'Pissenlit – Garden', 'localhost']]);
    assert.match(r.suggested, /^Made on /, 'where it was made, not the only place it is for');
    assert.match(r.help, /localhost.*“Pissenlit – Garden”.*“Pissenlit” or “My garden”.*descaps\.ca/s);
    assert.doesNotMatch(r.list, /Synced/, 'not known: nothing is said');
  } finally {
    await (await now()).describe({ name: null });
    await (await now()).removeDevice((await slots())[0].id);
    await face.gone();
  }
});

test('a synced passkey says so in the list, and an older page still reads its name', { skip }, async () => {
  const face = await faceId({ defaultBackupEligibility: true, defaultBackupState: true });
  try {
    const r = await page(
      `${turnOn()} const row = q('[data-device]').parentElement; return [row.querySelector('b').textContent, row.innerText]`,
    );
    assert.equal(r[0], 'Mon appareil');
    assert.match(r[1], /Synced/);
    const [d] = await (await now()).devices();
    assert.deepEqual([d.name, d.synced], ['Mon appareil', true]);
  } finally {
    await (await now()).removeDevice((await slots())[0].id);
    await face.gone();
  }
});

test('a passkey made under the older name still opens, and is named again once, by the browser itself only', { skip }, async () => {
  const face = await faceId(),
    again = "localStorage.removeItem('pissenlit-key-names');",
    open = `q('[data-shut]').click(); await until(() => q('#gKey') && !q('#gKeyBox').hidden); q('#gKey').click(); await until(() => q('[data-shut]')); await wait(200);`,
    called = async () => (await face.keys()).map(k => [k.userName, k.userDisplayName]);
  try {
    // As they were made before: « Pissenlit », and « My garden ».
    await page(`const real = navigator.credentials.create.bind(navigator.credentials);
      navigator.credentials.create = o => { o.publicKey.rp.name = 'Pissenlit'; o.publicKey.user.name = o.publicKey.user.displayName = 'My garden'; window.user = o.publicKey.user.id; return real(o); };
      window.sent = []; for (const f of ['signalUnknownCredential', 'signalAllAcceptedCredentials']) PublicKeyCredential[f] = async () => { sent.push(f); };
      window.native = PublicKeyCredential.signalCurrentUserDetails; ${turnOn()}`);
    assert.deepEqual(await called(), [['My garden', 'My garden']]);
    // What an extension may put there: a function of its own, bound, or around the browser's.
    const others = await page(`${again} const own = async () => { sent.push('own'); };
      for (const f of [own, own.bind(null), new Proxy(native, { apply: own }), undefined]) { PublicKeyCredential.signalCurrentUserDetails = f; ${open} }
      return [sent, localStorage.getItem('pissenlit-key-names')]`);
    assert.deepEqual(others, [[], null], 'left alone, and not taken for named');
    assert.deepEqual(await called(), [['My garden', 'My garden']]);
    await page(`PublicKeyCredential.signalCurrentUserDetails = native; ${open}`);
    assert.deepEqual(await called(), [['Pissenlit – Garden', 'Pissenlit – Garden']]);
    // A name chosen since stays.
    await page(
      `await native.call(PublicKeyCredential, { rpId: 'localhost', userId: btoa(String.fromCharCode(...user)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, ''), name: 'Mine', displayName: 'Mine' }); ${open}`,
    );
    assert.deepEqual(await called(), [['Mine', 'Mine']]);
    // One that fails, or never answers, taken for the browser's own.
    const failed = await page(`const text = Function.prototype.toString, tries = [];
      const bad = [() => { tries.push('throws'); throw new Error('no'); }, async () => { tries.push('refuses'); throw new Error('no'); }, () => (tries.push('hangs'), new Promise(() => {}))];
      Function.prototype.toString = function () { return text.call(bad.includes(this) ? native : this); };
      window.lost = []; addEventListener('unhandledrejection', e => lost.push(String(e.reason)));
      for (const f of bad) { ${again} PublicKeyCredential.signalCurrentUserDetails = f; ${open} }
      Function.prototype.toString = text; return [tries, lost, sent]`);
    assert.deepEqual(failed, [['throws', 'refuses', 'hangs'], [], []]);
    assert.equal((await face.keys()).length, 1, 'renamed, never taken away');
  } finally {
    await (await now()).removeDevice((await slots())[0].id);
    await face.gone();
  }
});
