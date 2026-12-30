// Several times a dream came true, in a Chrome without a window: asked, shown, changed and removed on its page; then the same
// in a locked category, on the way in, on the way out, in a backup, and when it closes in the middle.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import './keys.mjs';
import { page, PNG, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { aboutSince, sinceAt, UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { makeBackup, openBackup, restoreBackup } from '../src/ui/garden/backup.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden, openMine, readGardens } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';
let app, site;
async function send(method, path, body, token) {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { cookie: 'pl_session=t-jules', ...(token ? { [TOKEN_HEADER]: token } : {}) },
    body,
  });
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (r.ok) return bytes;
  throw Object.assign(new Error('refused'), JSON.parse(Buffer.from(bytes).toString()));
}
const wire = {
  call: async (m, p, b, t) => JSON.parse(Buffer.from(await send(m, p, b === undefined ? undefined : JSON.stringify(b), t)).toString()),
  bytes: (p, b, t) => send(b ? 'PUT' : 'GET', p, b, t),
};
const none = { get: () => 0, set: () => {} };
const now = async () => openMine(wire, none, (await readGardens(wire)).mine, { passphrase: PASS });
const entryOf = async title => [...(await now()).entries.values()].find(e => e.content.title === title);
const find = async title => (await wire.call('GET', '/list')).dreams.find(d => d.title === title);
const plant = (title, more) =>
  wire.call('POST', '/dreams', { title, category: 'joy', since: UNKNOWN, status: 'done', doneOn: '2020-05-04', memory: 'un', ...more });
const said = d => d.times.map(t => [t.on, t.thanks, t.memory, t.photos.length]);
const open = (hash, ...ready) => visit(site + '/#' + hash, ...ready);
const enter = `await until(() => q('#gPass')); q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('[data-shut]')); `;
const blow = "q('dialog .btn:not([type=button])').click(); await until(() => !q('dialog')); ";
const pick = (id, v) => `q('${id}').value = '${v}'; q('${id}').dispatchEvent(new Event('change', { bubbles: true })); `;

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(['jules'], '');
  site = app.base.replace('127.0.0.1', 'localhost');
  await wire.call('GET', '/list');
  await createGarden(wire, none, PASS, newCode());
  await startChrome(site, 't-jules');
});
after(async () => {
  await stopChrome();
  app?.stop();
});

test('it came true again: a month, then about so long ago; each is there, and the tile says how many', { skip }, async () => {
  const { id } = await plant('Voir la mer');
  await open('d=' + id, '#again');
  assert.equal(await page("return !!q('#times')"), false, 'one time: the page is as it was');
  await page(`q('#again').click(); await until(() => q('dialog #dMemory')); ${pick('#dOnKind', 'month')} ${pick('#dOnMonth', '08')}
    type('#dOnMonthYear', '2024'); type('#dMemory', 'deux'); ${blow}`);
  assert.deepEqual(said(await find('Voir la mer')), [
    ['2024-08', null, 'deux', 0],
    ['2020-05-04', null, 'un', 0],
  ]);
  const bad =
    await page(`await until(() => q('#times')); q('#again').click(); await until(() => q('dialog #dMemory')); ${pick('#dOnKind', 'about')}
    q('dialog .btn:not([type=button])').click(); await wait(200); return [!!q('dialog'), q('#dOnAgo').validationMessage !== '']`);
  assert.deepEqual(bad, [true, true], 'about, and nothing typed: it is not sent');
  const day = await page("return new Date().toLocaleDateString('sv')");
  await page(`type('#dOnAgo', '9'); type('#dThanks', 'Noa'); ${blow}`);
  const about = '~' + sinceAt(aboutSince(108, day));
  assert.deepEqual(said(await find('Voir la mer'))[2], [about, 'Noa', null, 0]);
  const r = await page(`await until(() => document.querySelectorAll('.time').length === 3);
    const texts = [...document.querySelectorAll('.time h3')].map(e => e.textContent), undone = !!q('#undone');
    await go('c=joy', '.list'); return { texts, undone, tile: entry('Voir la mer').textContent }`);
  assert.match(r.texts[0], /2024/);
  assert.match(r.texts[2], /vers|around/);
  assert.equal(r.undone, false);
  assert.match(r.tile, /3.*2024/);
});

test('one is changed, one removed, and photos go to the one chosen', { skip }, async () => {
  const { id } = await plant('Dormir dehors');
  const two = (await wire.call('POST', `/dreams/${id}/times`, JSON.parse('{"on":"~2022","memory":"deux"}'))).times[0].id;
  await wire.bytes(`/dreams/${id}/photo/memory`, new Uint8Array(PNG));
  await open('d=' + id, '#times');
  await page(`q('[data-field="memory:${two}"] [data-edit]').click(); await until(() => q('.inplace')); type('.inplace textarea', 'deux, corrigé');
    q('.inplace [data-save]').click(); await until(() => !q('.inplace')); await settled()`);
  assert.deepEqual(
    said(await find('Dormir dehors')),
    [
      ['~2022', null, 'deux, corrigé', 0],
      ['2020-05-04', null, 'un', 1],
    ],
    'its date stays as it was',
  );
  await page(`const c = document.createElement('canvas'); c.width = c.height = 9; const b = await new Promise(r => c.toBlob(r)); const t = new DataTransfer();
    t.items.add(new File([b], 'a.png', { type: 'image/png' })); await until(() => q('#photo')); HTMLInputElement.prototype.click = () => {};
    q('[data-time-add="${two}"]').click(); const f = q('#photo'); f.files = t.files; f.dispatchEvent(new Event('change', { bubbles: true }));
    await until(() => q('[data-time-see="${two}"]'))`);
  assert.deepEqual(
    said(await find('Dormir dehors')).map(x => x[3]),
    [1, 1],
  );
  // The form leaves the times alone.
  await page(
    "await toForm(); await until(() => q('#why')); if (q('#memory')) throw new Error('memory'); type('#why', 'pour voir'); save(); await until(() => q('#times'))",
  );
  await page("q('[data-time-drop=first]').click(); await until(() => !q('#times') && q('#undone'))");
  const d = await find('Dormir dehors');
  assert.deepEqual([d.why, d.first, said(d)], ['pour voir', two, [['~2022', null, 'deux, corrigé', 1]]]);
  // Alone, and in the place of the first: the form changes it, and knows which it is.
  await page("await toForm(); await until(() => q('#memory')); type('#memory', 'seul'); save(); await until(() => q('#again'))");
  assert.deepEqual(said(await find('Dormir dehors')), [['~2022', null, 'seul', 1]]);
});

test('into a locked category, in its backup, and out again: every time, with its photos', { skip }, async () => {
  const { id } = await plant('Traverser le lac', {
    doneOn: '2020-05',
    thanks: 'Max',
    times: [
      { on: '~2015', memory: 'avant' },
      { on: '2024-08-17', memory: 'deux' },
    ],
  });
  const [last, , past] = (await find('Traverser le lac')).times.map(t => t.id);
  for (const t of ['', last, last, past]) await wire.bytes(`/dreams/${id}/photo/memory${t && '?time=' + t}`, new Uint8Array(PNG));
  await wire.bytes(`/dreams/${id}/photo/dream`, new Uint8Array(PNG));
  const whole = said(await find('Traverser le lac'));
  assert.deepEqual(whole, [
    ['2024-08-17', null, 'deux', 2],
    ['2020-05', 'Max', 'un', 1],
    ['~2015', null, 'avant', 1],
  ]);
  await open('c=garden');
  await page(enter);
  await page(`await go('edit=${id}', '#category'); ${pick('#category', 'garden')} save(); await until(() => q('#times'))`);
  assert.equal(await find('Traverser le lac'), undefined);
  const e = await entryOf('Traverser le lac');
  assert.deepEqual(
    [e.content.doneOn, e.content.times.length, e.content.photos.length, e.content.memoryPhotos.length],
    ['2020-05', 2, 5, 4],
  );

  const g = await now(),
    file = await makeBackup({ root: g, others: [], broken: 0, read: async () => {} }, (await readGardens(wire)).mine);
  await g.remove(e.id, e.version);
  assert.equal((await restoreBackup(g, await openBackup(file, { passphrase: PASS }))).added, 1);
  const back = (await entryOf('Traverser le lac')).content;
  assert.deepEqual([back.times, back.photos.length, Object.values(back.timed).sort()], [e.content.times, 5, [last, last, past].sort()]);

  // One more there, and the first one goes: the next one added takes its place.
  await open('c=garden');
  await page(enter);
  await page(`(await until(() => entry('Traverser le lac'))).click(); await until(() => q('#again')); q('#again').click(); await until(() => q('dialog #dMemory'));
    type('#dOn', '2025-01-02'); type('#dMemory', 'trois'); ${blow} await until(() => document.querySelectorAll('.time').length === 4);
    q('[data-time-drop=first]').click(); await until(() => document.querySelectorAll('.time').length === 3)`);
  const c = (await entryOf('Traverser le lac')).content;
  assert.deepEqual([c.memory, c.memoryPhotos.length, c.times.map(t => t.memory)], ['avant', 3, ['deux', 'trois']]);
  assert.equal(c.first, e.content.times[0].id);

  await page(
    `await toForm(); await until(() => q('#why')); ${pick('#category', 'joy')} save(); await until(() => location.hash.startsWith('#d=') && q('#times') && !q('main[data-garden]'))`,
  );
  const out = await find('Traverser le lac');
  assert.deepEqual(said(out), [
    ['2025-01-02', null, 'trois', 0],
    ['2024-08-17', null, 'deux', 2],
    ['~2015', null, 'avant', 1],
  ]);
  assert.equal(out.photos.length, 1);
});

test('closed while it is asked again: what was typed comes back, for one more time and not over the first', { skip }, async () => {
  const g = await now();
  await g.save(
    null,
    0,
    { title: 'Encore', text: '', since: UNKNOWN, status: 'done', doneOn: '2020-05-04', memory: 'un', created: '2026-01-02T03:04:05.000Z' },
    [],
  );
  await open('c=garden');
  await page(enter);
  const typed =
    await page(`(await until(() => entry('Encore'))).click(); await until(() => q('#again')); q('#again').click(); await until(() => q('dialog #dMemory'));
    ${pick('#dOnKind', 'year')} type('#dOnYear', '2023'); type('#dMemory', 'mots en cours'); q('[data-shut]').click(); await until(() => q('#gPass'));
    const left = document.documentElement.outerHTML.includes('mots en cours'); ${enter} await until(() => q('dialog #dMemory'));
    const r = [left, q('#dOnKind').value, q('#dOnYear').value, q('#dMemory').value]; ${blow} await until(() => q('#times')); return r`);
  assert.deepEqual(typed, [false, 'year', '2023', 'mots en cours']);
  const { content } = await entryOf('Encore');
  assert.deepEqual([content.memory, content.times.map(t => [t.on, t.memory])], ['un', [['2023', 'mots en cours']]]);
});

test('« write over it » asked for another field: the time replaced meanwhile is still not written over', { skip }, async () => {
  const first = {
    title: 'Pendant',
    text: '',
    since: UNKNOWN,
    status: 'done',
    doneOn: '2020-05-04',
    memory: 'un',
    created: '2026-01-02T03:04:05.000Z',
  };
  await (await now()).save(null, 0, first, []);
  await open('c=garden');
  await page(enter);
  await page("await edit('Pendant'); type('#memory', 'un, corrigé'); type('#title', 'Pendant, ici')");
  let e = await entryOf('Pendant');
  await (await now()).save(e.id, e.version, { ...e.content, title: 'Pendant, ailleurs' }, []);
  await page("save(); await until(() => q('dialog [data-over]'))");
  e = await entryOf('Pendant, ailleurs');
  await (await now()).save(e.id, e.version, { ...e.content, doneOn: '2022', memory: 'deux', first: 'abcdefghijklmnop' }, []);
  await page("q('dialog [data-over]').click(); await settled()");
  const { content } = await entryOf('Pendant, ailleurs');
  assert.deepEqual([content.memory, content.doneOn], ['deux', '2022']);
});

test('a form begun for a time since removed does not give its words to the one in its place', { skip }, async () => {
  const { id } = await plant('Brouillon');
  await open('edit=' + id, '#memory');
  await page("type('#memory', 'un, en cours'); type('#why', 'pour voir')");
  await wire.call('POST', `/dreams/${id}/times`, { on: '2022', memory: 'deux' });
  await wire.call('DELETE', `/dreams/${id}/times/first`);
  await open('edit=' + id, '#memory');
  assert.deepEqual(await page("return [q('#memory').value, q('#why').value]"), ['deux', 'pour voir']);
  await page("save(); await until(() => q('#again'))");
  const d = await find('Brouillon');
  assert.deepEqual([d.why, said(d)], ['pour voir', [['2022', null, 'deux', 0]]]);
});

test('in a locked category, a time changed here and replaced elsewhere: both may be kept, never one over the other', { skip }, async () => {
  let g = await now();
  await g.save(
    null,
    0,
    {
      title: 'Ailleurs',
      text: '',
      since: UNKNOWN,
      status: 'done',
      doneOn: '2020-05-04',
      memory: 'un',
      created: '2026-01-02T03:04:05.000Z',
    },
    [],
  );
  await open('c=garden');
  await page(enter);
  await page("await edit('Ailleurs'); type('#memory', 'un, corrigé')");
  g = await now();
  const e = await entryOf('Ailleurs');
  await g.save(e.id, e.version, { ...e.content, doneOn: '2022', memory: 'deux', first: 'abcdefghijklmnop' }, []);
  const over = await page(
    "save(); await until(() => q('dialog [data-both]')); const o = !!q('dialog [data-over]'); q('dialog [data-both]').click(); await until(() => q('#again')); return o",
  );
  assert.equal(over, false);
  const all = [...(await now()).entries.values()].filter(x => x.content.title === 'Ailleurs').map(x => x.content.memory);
  assert.deepEqual(all.sort(), ['deux', 'un, corrigé']);
});

test('the photos of one time are put in order among themselves, in clear and in a locked category', { skip }, async () => {
  const { id } = await plant('Ranger', { due: 'un jour', times: [{ on: '2024' }] }),
    two = (await find('Ranger')).times[0].id;
  for (const t of ['', '', two, two, two]) await wire.bytes(`/dreams/${id}/photo/memory${t && '?time=' + t}`, new Uint8Array(PNG));
  const ids = d => d.times.map(t => t.photos.map(p => p.id)),
    before = ids(await find('Ranger')),
    first = `const d = q('#arrange'); d.open = true; (await until(() => q('#arrange li:nth-child(3) [data-do=main]:not([disabled])'))).click(); await settled();`;
  await open('d=' + id, '#times');
  await page(first);
  const [[a, b, c], other] = before;
  assert.deepEqual(ids(await find('Ranger')), [[c, a, b], other]);
  await open('c=garden');
  await page(enter);
  await page(
    `await go('edit=${id}', '#category'); ${pick('#category', 'garden')} save(); await until(() => q('main[data-garden] #times'))`,
  );
  const at = async () => {
    const { photos, memoryPhotos, timed } = (await entryOf('Ranger')).content;
    return [photos.filter(p => timed[p]), memoryPhotos.filter(p => !timed[p])];
  };
  const [[x, y, z], rest] = await at();
  await page(first);
  assert.deepEqual(await at(), [[z, x, y], rest]);
});

test('the order saved late, once turned to another time, leaves that one with its own photos', { skip }, async () => {
  const { id } = await plant('Ordre en retard', { times: [{ on: '2024' }] });
  for (const kind of ['dream', 'dream', 'memory']) await wire.bytes(`/dreams/${id}/photo/${kind}`, new Uint8Array(PNG));
  const two = (await find('Ordre en retard')).times[0].id;
  // The latest has no photo: the dream's own are there to arrange.
  await open('d=' + id, '#times');
  const r =
    await page(`q('[data-time-add="${two}"]').click(); await until(() => document.querySelectorAll('#arrange li').length === 2); q('#arrange').open = true;
    hold('/photos'); q('#arrange li:nth-child(2) [data-do=main]').click(); await asked('/photos'); q('[data-time-see=first]').click();
    free('/photos'); await settled(); q('#arrange').open = true; q('#arrange [data-do=remove]').click(); await settled();
    return [document.querySelectorAll('#arrange li').length, !!q('#ofTime'), !!q('#flip')]`);
  // Without a photo any more, that time no longer says those are its own.
  assert.deepEqual(r, [2, false, false]);
  const d = await find('Ordre en retard');
  assert.deepEqual([d.photos.length, d.times.map(t => t.photos.length)], [2, [0, 0]]);
});

test('« I would like to do it again »: it stays among the dreams to come, and in a locked category too', { skip }, async () => {
  const { id } = await plant('Danser dehors');
  assert.equal((await find('Danser dehors')).again, false, 'off at first');
  await open('d=' + id, '#wish');
  const seeds = 'document.querySelectorAll(".dandelion .seed:not(.gone), .hero > svg .seed:not(.gone)").length';
  await page("q('#wish').click(); await settled()");
  assert.equal((await find('Danser dehors')).again, true);
  // Taken back, then come true anew: off again.
  await wire.call('PUT', '/dreams/' + id, { status: 'ongoing' });
  assert.equal((await wire.call('PUT', '/dreams/' + id, { status: 'done', doneOn: '2020-05-04' })).again, false);
  await wire.call('PUT', '/dreams/' + id, { again: true });
  const tile = await page(
    `await go('', '.tiles'); await until(() => entry('Danser dehors')); return [entry('Danser dehors').textContent, ${seeds}]`,
  );
  assert.match(tile[0], /refaire|again/);
  assert.ok(tile[1] > 0);
  await open('c=garden');
  await page(enter);
  await page(
    `await go('edit=${id}', '#category'); ${pick('#category', 'garden')} save(); await until(() => q('main[data-garden] #wish')?.checked)`,
  );
  assert.equal((await entryOf('Danser dehors')).content.again, true);
  await page("q('#wish').click(); await settled()");
  assert.equal((await entryOf('Danser dehors')).content.again, undefined);
});
