// Several locked categories in the page itself, in a Chrome without a window, against the app: making one, locking one that
// is there, stopping halfway, unlocking, and what someone who opens the app without the passphrase can tell.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import './keys.mjs';
import { cdp, page, PNG, skip, sleep, startChrome, stopChrome } from './chrome.mjs';
import { nothingOf } from './nothing.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { Ring } from '../src/ui/garden/ring.ts';
import { acceptInvite, openMine, readGardens } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';
let app, site, own;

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
const now = async () => Ring.open(await openMine(wire, none, (await readGardens(wire)).mine, { passphrase: PASS }));
const list = () => wire.call('GET', '/list');
const titles = g => [...g.entries.values()].map(e => e.content.title).sort();
const plant = (title, more) =>
  wire.call('POST', '/dreams', { title, category: 'joy', since: UNKNOWN, status: 'someday', audience: 'private', ...more });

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
  site = app.base.replace('127.0.0.1', 'localhost');
  own = (await wire.call('POST', '/categories', { name: 'Mes marmottes', drawing: 'summit' })).id;
  for (const t of ['Siffler', 'Hiberner', 'Creuser']) await plant(t, { category: own, why: 'texte de ' + t });
  for (const t of ['Danser sous la pluie', 'Compter les lucioles']) await plant(t);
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
  await page('window.confirm = m => { (window.asks ??= []).push(m); return true; }; return 1');
};
const enter = `await until(() => q('#gPass')); q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('[data-shut]')); `;
const kept = `JSON.stringify([document.documentElement.outerHTML, document.title, location.href, { ...localStorage }, { ...sessionStorage }])`;
/** In the settings, the dialog of the category `id`. */
const dialogOf = id =>
  `await until(() => q('[data-do="edit"][data-id="${id}"]')); q('[data-do="edit"][data-id="${id}"]').click(); await until(() => q('#catName')); `;

/** Yes to the question, then until the dreams have all gone. */
const yes = `await until(() => q('[data-yes]')); q('[data-yes]').click(); `;
const over = `await until(() => !q('dialog')); await wait(50); `;

test('the first one: an ordinary category is locked, and the garden is made with it', { skip }, async () => {
  await visit('settings');
  const r = await page(`
    ${dialogOf(own)} q('[data-lock]').click(); await until(() => q('[data-yes]')); const ask = q('[data-yes]').closest('dialog').textContent; ${yes}
    await until(() => q('#gMake')); const at = location.hash, title = q('#app').textContent;
    for (const x of document.querySelectorAll('#gMake input[type=password], #gMake input[type=text]')) x.value = ${JSON.stringify(PASS)};
    q('#gMake .btn').click(); await until(() => q('#gBack')); const c = q('.gcode').textContent.split('-'); q('#gBack').value = c[1] + c[4]; q('#gCheck .btn').click();
    await until(() => q('[data-shut]')); await until(() => entry('Siffler') && !q('dialog'));
    return { ask, at, title, there: location.hash, shown: ['Siffler', 'Hiberner', 'Creuser'].map(t => !!entry(t)), storage: JSON.stringify({ ...localStorage, ...sessionStorage }) }`);
  assert.match(r.ask, /3 /);
  assert.equal(r.at, '#garden');
  assert.match(r.title, /Mes marmottes/);
  assert.deepEqual([r.there, r.shown], ['#c=garden', [true, true, true]]);
  nothingOf(['marmottes', 'Siffler'], r.storage);
  const l = await list();
  assert.deepEqual(l.dreams.map(d => d.title).sort(), ['Compter les lucioles', 'Danser sous la pluie']);
  assert.ok(!l.categories.some(c => c.id === own) && !JSON.stringify(l).includes('marmottes'));
  const all = await now();
  assert.deepEqual(
    [all.root.name, all.root.drawing, all.root.about.from, titles(all.root)],
    ['Mes marmottes', 'summit', undefined, ['Creuser', 'Hiberner', 'Siffler']],
  );
  assert.equal([...all.root.entries.values()].find(e => e.content.title === 'Creuser').content.text, 'texte de Creuser');
});

test('one of the app stopped halfway: every dream is whole on one side; it goes on later, from its own page', { skip }, async () => {
  for (const t of ['Planter un chêne', 'Voir les baleines']) await plant(t);
  await visit('settings');
  await page(`q('[data-do="edit"][data-id="garden"]') || await until(() => q('[data-do="edit"][data-id="garden"]')); q('[data-do="edit"][data-id="garden"]').click(); ${enter}
    await until(() => !q('#gPass')); await until(() => q('#catName')); q('dialog [data-no]').click(); ${over}
    ${dialogOf('joy')} hold('/erase'); q('[data-lock]').click(); ${yes} await asked('/erase'); q('[data-stop]').click(); free('/erase'); ${over}`);
  let l = await list(),
    all = await now();
  const [g] = all.others;
  assert.equal(all.others.length, 1);
  assert.deepEqual([g.about.from, l.dreams.length + g.entries.size], ['joy', 4]);
  assert.ok(g.entries.size >= 1 && l.dreams.length >= 1, 'stopped between two');
  const names = [...l.dreams.map(d => d.title), ...titles(g)].sort();
  assert.deepEqual(names, ['Compter les lucioles', 'Danser sous la pluie', 'Planter un chêne', 'Voir les baleines']);
  assert.ok(!l.own.hidden.includes('joy'));
  // On another visit.
  await visit('c=garden');
  const r =
    await page(`${enter} await until(() => document.querySelectorAll('.tile[href^="#c=garden"]').length === 2); const at = location.hash;
    const tiles = [...document.querySelectorAll('.tile[href^="#c=garden"]')]; tiles.find(t => t.getAttribute('href') !== '#c=garden').click();
    await tap('#gNotes [data-go]'); await until(() => q('dialog')); ${over} await until(() => entry('Voir les baleines') && !q('#gNotes [data-go]')); return { at, now: location.hash }`);
  assert.equal(r.at.replace('#', ''), '');
  assert.match(r.now, /^#c=garden(:|%3A)/);
  l = await list();
  all = await now();
  assert.deepEqual([l.dreams.length, titles(all.others[0]), all.others[0].about.from], [0, names, undefined]);
  assert.ok(l.own.hidden.includes('joy'));
});

test('closed, one tile « Locked » whatever there is; nothing says how many, on the page or in the storage', { skip }, async () => {
  await visit('');
  const r =
    await page(`const home = async () => { await until(() => q('.tiles')); return { n: document.querySelectorAll('.tile[href^="#c=garden"]').length, all: ${kept} }; };
    const before = await home(); q('.tile[href="#c=garden"]').click(); ${enter} await until(() => document.querySelectorAll('.tile[href^="#c=garden"]').length === 2);
    const open = await home(); q('[data-shut]').click(); await until(() => document.querySelectorAll('.tile[href^="#c=garden"]').length === 1); const after = await home();
    await go('new&c=travel', '#why'); const menu = [...q('#category').options].filter(o => o.value.startsWith('garden')).map(o => o.value);
    await go('settings', '#cats .cats'); return { before, open, after, menu, settings: ${kept} }`);
  assert.deepEqual([r.before.n, r.open.n, r.after.n, r.menu], [1, 2, 1, ['garden']]);
  nothingOf(['marmottes', 'Siffler', 'baleines', 'garden:', 'garden%3A'], [r.before.all, r.after.all, r.settings]);
  assert.match(r.open.all, /marmottes/);
});

test('from one locked category to another, and a new one from the settings; their order is kept', { skip }, async () => {
  await visit('settings');
  const r =
    await page(`await until(() => q('#newCat')); q('#newCat').click(); await until(() => q('#catLock')); type('#catName', 'Mes loutres'); q('#catLock').click(); q('dialog .btn').click();
    await until(() => q('dialog #gPass')); ${enter} await until(() => !q('dialog') && document.querySelectorAll('[data-do="edit"][data-id^="garden"]').length === 3);
    const ids = () => [...document.querySelectorAll('[data-do="edit"]')].map(b => b.dataset.id), named = n => [...document.querySelectorAll('.cats li')].find(l => l.textContent.includes(n)).querySelector('[data-do]').dataset.id;
    const otters = named('loutres'); while (!q('[data-do="up"][data-id="' + otters + '"]').disabled) q('[data-do="up"][data-id="' + otters + '"]').click();
    await settled(); const order = ids().indexOf(otters);
    location.hash = 'c=garden'; await edit('Siffler'); const m = q('#category'); m.value = otters; for (const e of ['input', 'change']) m.dispatchEvent(new Event(e, { bubbles: true })); save();
    await until(() => q('#done')); await go('', '.tiles'); const first = q('.tile').textContent;
    return { order, first, asks: window.asks ?? [] }`);
  assert.deepEqual([r.order, /Mes loutres/.test(r.first), r.asks], [0, true, []]);
  const all = await now(),
    otters = all.others.find(g => g.name === 'Mes loutres');
  assert.deepEqual([titles(all.root), titles(otters)], [['Creuser', 'Hiberner'], ['Siffler']]);
  assert.equal([...otters.entries.values()][0].content.text, 'texte de Siffler');
  // The server knows where locked ones are, not which nor how many.
  const { own: mine } = await list();
  assert.deepEqual(Object.keys(mine.garden).sort(), ['at', 'hidden']);
});

test('from an ordinary form: the door, then which one; left there, nothing changes', { skip }, async () => {
  await visit('new&c=travel');
  const r =
    await page(`await until(() => q('#why')); type('#title', 'Construire un barrage'); type('#why', 'de branches'); const m = q('#category');
    const pick = () => { m.value = 'garden'; for (const e of ['input', 'change']) m.dispatchEvent(new Event(e, { bubbles: true })); };
    pick(); ${enter} await until(() => q('#gPick')); const names = [...q('#gPick').options].map(o => o.text); q('#gPick').closest('dialog').querySelector('[data-no]').click(); ${over} const left = m.value;
    const otters = [...m.options].find(o => o.text === 'Mes loutres'); m.value = otters.value; for (const e of ['input', 'change']) m.dispatchEvent(new Event(e, { bubbles: true })); await wait(100);
    const words = JSON.stringify({ ...localStorage, ...sessionStorage }); save(); await until(() => q('#done')); return { names, left, words }`);
  assert.equal(r.names.length, 3);
  assert.equal(r.left, 'travel');
  assert.ok(!/barrage|branches|loutres/.test(r.words), r.words);
  assert.ok(!(await list()).dreams.some(d => d.title.includes('barrage')));
  assert.deepEqual(titles((await now()).others.find(g => g.name === 'Mes loutres')), ['Construire un barrage', 'Siffler']);
});

test('one deleted, then taken back from the page of them all', { skip }, async () => {
  await visit('');
  const r =
    await page(`await tap('.tile[href="#c=garden"]'); ${enter} const n = () => document.querySelectorAll('.tile[href^="#c=garden"]').length; await until(() => n() === 3);
    [...document.querySelectorAll('.tile')].find(t => t.textContent.includes('loutres')).click(); await until(() => entry('Siffler')); await tap('a[href^="#garden="]'); await tap('a[href$="step=drop"]'); await tap('#gDrop'); await until(() => n() === 2);
    await go('garden&step=bin', '[data-take]'); const said = q('[data-take]').closest('.bin').textContent; q('[data-take]').click(); await until(() => !q('[data-take]')); await go('', '.tiles'); await until(() => n() === 3); return { said, asks: window.asks }`);
  assert.match(r.said, /Mes loutres/);
  assert.match(r.asks.join(), /Mes loutres.*2/);
  assert.deepEqual(titles((await now()).others.find(g => g.name === 'Mes loutres')), ['Construire un barrage', 'Siffler']);
});

test('unlocking cut by leaving the page, then gone on with: each dream once in clear', { skip }, async () => {
  const all = await now(),
    g = await all.add({ name: 'Mes taupes' });
  await g.save(
    null,
    0,
    { title: 'Creuser un tunnel', text: 'tout droit', since: UNKNOWN, status: 'someday', created: '2026-01-02T03:04:05.000Z' },
    [],
  );
  const open = `await tap('.tile[href="#c=garden"]'); ${enter} await until(() => [...document.querySelectorAll('.tile[href^="#c=garden"]')].some(t => t.textContent.includes('taupes')));
    [...document.querySelectorAll('.tile[href^="#c=garden"]')].find(t => t.textContent.includes('taupes')).click(); await until(() => entry('Creuser un tunnel')); `;
  await visit('');
  await page(`${open} await tap('a[href^="#garden="]'); await tap('a[href$="step=unlock"]'); await tap('#gUnlock'); await until(() => q('[data-yes]')); const real = window.fetch;
    window.fetch = async (u, o) => { const r = await real(u, o); if (String(u).endsWith('/api/dreams') && o?.method === 'POST') { window.cut = true; await new Promise(() => {}); } return r; };
    q('[data-yes]').click(); await until(() => window.cut)`);
  assert.equal((await list()).dreams.filter(d => d.title === 'Creuser un tunnel').length, 1);
  await visit('');
  // Closed on it: the address says nothing of the others, and leads back to it.
  const r =
    await page(`${open} q('[data-shut]').click(); await until(() => q('#gPass')); const at = location.hash, keys = Object.keys(localStorage).filter(k => k.startsWith('pissenlit-seen')).length;
    ${enter} await until(() => entry('Creuser un tunnel')); await tap('#gNotes [data-go]'); await until(() => q('[data-stop]')); ${over} await until(() => q('.tiles')); return { at, keys }`);
  assert.deepEqual([r.at, r.keys], ['#c=garden', 2]);
  const l = await list(),
    made = l.dreams.filter(d => d.title === 'Creuser un tunnel');
  assert.equal(made.length, 1);
  assert.ok(!(await now()).others.some(x => x.name === 'Mes taupes'));
  // Out of the way of the tests after this one.
  await wire.call('DELETE', '/dreams/' + made[0].id);
  await wire.call('POST', `/categories/${made[0].custom.id}/remove`, { to: 'travel' });
});

test('gone on with, a dream in clear is erased only when this one has all of it, its photos too', { skip }, async () => {
  const photo = n => new Uint8Array([...PNG, n]),
    created = '2026-01-02T03:04:05.000Z',
    what = title => ({ title, text: 'tout doux', since: UNKNOWN, status: 'someday', created }),
    g = await (await now()).add({ name: 'Mes lynx' }),
    { id: to } = await wire.call('POST', '/categories', { name: 'Mes lynx', drawing: 'summit' });
  // Twins but for their photo; one whose owner added a photo to the dream already out; one cut between two photos.
  for (const [t, ...p] of [
    ['Jumeaux', 1],
    ['Jumeaux', 2],
    ['Enrichi', 1, 2],
    ['Coupé', 1, 2],
  ])
    await g.save(null, 0, what(t), p.map(photo));
  await g.describe({ leaving: to });
  for (const [t, ...p] of [
    ['Enrichi', 1, 2, 3],
    ['Coupé', 1],
  ]) {
    const { text: why, ...rest } = what(t),
      d = await wire.call('POST', '/dreams', { ...rest, why, category: to, audience: 'private' });
    for (const n of p) await wire.bytes(`/dreams/${d.id}/photo/dream`, photo(n));
  }
  await visit('');
  await page(`await tap('.tile[href="#c=garden"]'); ${enter} await until(() => [...document.querySelectorAll('.tile[href^="#c=garden"]')].some(t => t.textContent.includes('lynx')));
    [...document.querySelectorAll('.tile[href^="#c=garden"]')].find(t => t.textContent.includes('lynx')).click(); await tap('#gNotes [data-go]'); await until(() => q('[data-stop]')); ${over} await until(() => q('.tiles'))`);
  const out = (await list()).dreams.filter(d => d.custom?.id === to),
    seen = [];
  for (const d of out) {
    const n = [];
    for (const p of d.photos)
      n.push(new Uint8Array(await (await fetch(app.base + p.url, { headers: { cookie: 'pl_session=t-jules' } })).arrayBuffer()).at(-1));
    seen.push(`${d.title} ${n}`);
  }
  assert.deepEqual(seen.sort(), ['Coupé 1,2', 'Enrichi 1,2', 'Enrichi 1,2,3', 'Jumeaux 1', 'Jumeaux 2']);
  for (const d of out) await wire.call('DELETE', '/dreams/' + d.id);
  await wire.call('POST', `/categories/${to}/remove`, { to: 'travel' });
});

test('a move that fails erases nothing of what was written in clear meanwhile', { skip }, async () => {
  const photo = n => new Uint8Array([...PNG, n]),
    created = '2026-01-02T03:04:05.000Z',
    g = await (await now()).add({ name: 'Mes lynx' });
  await g.save(null, 0, { title: 'Bondir', text: 'tout doux', since: UNKNOWN, status: 'someday', created }, [photo(1)]);
  const there = `await tap('.tile[href="#c=garden"]'); ${enter} await until(() => [...document.querySelectorAll('.tile[href^="#c=garden"]')].some(t => t.textContent.includes('lynx')));
    [...document.querySelectorAll('.tile[href^="#c=garden"]')].find(t => t.textContent.includes('lynx')).click(); `;
  const mine = async () => (await list()).dreams.filter(d => d.title === 'Bondir');
  // The request is lost; another device writes one with that title at the same moment.
  await visit('');
  await page(`${there} await tap('a[href^="#garden="]'); const real = window.fetch;
    window.fetch = async (u, o) => { if (!String(u).endsWith('/api/dreams') || o?.method !== 'POST') return real(u, o);
      await real(u, { ...o, body: JSON.stringify({ title: 'Bondir', why: 'autre chose', category: 'joy', since: JSON.parse(o.body).since, status: 'someday', audience: 'private' }) }); window.lost = true; throw new TypeError('Failed to fetch'); };
    await tap('a[href$="step=unlock"]'); await tap('#gUnlock'); ${yes} await until(() => window.lost); await until(() => !q('[data-stop]'))`);
  const [other, ...rest] = await mine();
  assert.deepEqual([rest.length, other.why, other.category], [0, 'autre chose', 'joy']);
  await wire.call('DELETE', '/dreams/' + other.id);
  // A photo is added to the one made, while its own goes up.
  await visit('');
  await page(`${there} await until(() => q('#gNotes [data-go]')); hold('/photo/'); q('#gNotes [data-go]').click(); await asked('/photo/')`);
  const [made] = await mine();
  await wire.bytes(`/dreams/${made.id}/photo/dream`, photo(9));
  await page(`free('/photo/'); await until(() => !q('[data-stop]'))`);
  const [kept, ...more] = await mine();
  assert.deepEqual([kept.id, kept.photos.length, more.length], [made.id, 2, 0]);
  const all = await now(),
    left = all.others.find(x => x.id === g.id);
  assert.deepEqual(titles(left), ['Bondir']);
  await wire.call('DELETE', '/dreams/' + made.id);
  await wire.call('POST', `/categories/${left.about.leaving}/remove`, { to: 'travel' });
  await all.drop(left);
});

test('a readable copy that may be left behind is always said', { skip }, async () => {
  const g = await (await now()).add({ name: 'Mes lynx' }),
    what = (title, created) => ({ title, text: 'tout doux', since: UNKNOWN, status: 'someday', created });
  // Written on a device ahead of time: the server changes its date, and no answer comes to tell.
  await g.save(null, 0, what('Bondir', new Date(Date.now() + 3600e3).toISOString()), []);
  await visit('');
  const open = `await tap('.tile[href="#c=garden"]'); ${enter} await until(() => [...document.querySelectorAll('.tile[href^="#c=garden"]')].some(t => t.textContent.includes('lynx')));
    [...document.querySelectorAll('.tile[href^="#c=garden"]')].find(t => t.textContent.includes('lynx')).click(); const real = window.fetch; let cut = 0; `;
  const end = `await until(() => cut && !q('[data-stop]')); return q('#toast').textContent`;
  const lost = `if (String(u).endsWith('/api/dreams') && o?.method === 'POST') { await real(u, o); cut = 1; throw new TypeError('Failed to fetch'); }`;
  const mine = async () => (await list()).dreams.filter(d => d.title === 'Bondir');
  const one = await page(
    `${open} await tap('a[href^="#garden="]'); window.fetch = async (u, o) => { ${lost} return real(u, o); }; await tap('a[href$="step=unlock"]'); await tap('#gUnlock'); ${yes} ${end}`,
  );
  assert.match(one, /a readable copy may remain/);
  assert.equal((await mine()).length, 1);
  for (const d of await mine()) await wire.call('DELETE', '/dreams/' + d.id);
  // The list, asked for after that, does not come either.
  await visit('');
  const two =
    await page(`${open} await until(() => q('#gNotes [data-go]')); window.fetch = async (u, o) => { ${lost} if (cut === 1 && String(u).endsWith('/api/list')) { cut = 2; throw new TypeError('Failed to fetch'); } return real(u, o); };
    q('#gNotes [data-go]').click(); ${end}`);
  assert.match(two, /a readable copy may remain/);
  for (const d of await mine()) await wire.call('DELETE', '/dreams/' + d.id);
  const all = await now(),
    left = all.others.find(x => x.id === g.id);
  assert.deepEqual(titles(left), ['Bondir']);
  await wire.call('POST', `/categories/${left.about.leaving}/remove`, { to: 'travel' });
  await all.drop(left);
});

test('one added on another device while the category goes away: it stays, and is said to be left', { skip }, async () => {
  const all = await now(),
    g = await all.add({ name: 'Mes taupes' });
  await visit('');
  await page(`await tap('.tile[href="#c=garden"]'); ${enter} await until(() => [...document.querySelectorAll('.tile[href^="#c=garden"]')].some(t => t.textContent.includes('taupes')));
    [...document.querySelectorAll('.tile[href^="#c=garden"]')].find(t => t.textContent.includes('taupes')).click(); await tap('a[href^="#garden="]'); await tap('a[href$="step=unlock"]'); await tap('#gUnlock'); hold('/ring/'); ${yes} await asked('/ring/')`);
  await g.load();
  await g.save(
    null,
    0,
    { title: 'Creuser un tunnel', text: '', since: UNKNOWN, status: 'someday', created: '2026-01-02T03:04:05.000Z' },
    [],
  );
  await page(`free('/ring/'); ${over}`);
  const left = (await now()).others.find(x => x.id === g.id);
  assert.deepEqual([titles(left), left.name, !!left.about.leaving], [['Creuser un tunnel'], 'Mes taupes', true]);
  await wire.call('POST', `/categories/${left.about.leaving}/remove`, { to: 'travel' });
  await (await now()).drop(left);
});

test('the person invited to one sees that one only', { skip }, async () => {
  const F = wireOf('fanny'),
    all = await now(),
    joy = all.others.find(g => g.entries.size === 4),
    code = await joy.invite({ member: 'm-fanny' });
  await acceptInvite(F, none, (await readGardens(F)).others[0], code, 'un sentier dans la brume');
  await visit('');
  await page(`await tap('.tile[href="#c=garden"]'); ${enter} return 1`);
  const mine = await page(
    `await until(() => document.querySelectorAll('.tile[href^="#c=garden"]').length === 3); await go('garden', '.choices'); return q('#app').textContent`,
  );
  assert.match(mine, /Mes loutres/);
  assert.match(mine, /Fanny/);
  await cdp('Network.setCookie', { url: site, name: 'pl_session', value: 't-fanny' });
  try {
    await visit('g=' + joy.id);
    const r =
      await page(`await until(() => q('#gPass')); q('#gPass').value = 'un sentier dans la brume'; q('#gOpen .btn').click(); await until(() => entry('Voir les baleines')); const one = ${kept};
      await go('', '#app main, #app section, #app div'); await wait(300); return one + ${kept}`);
    nothingOf(['marmottes', 'loutres', 'Creuser', 'Siffler', 'garden:', 'garden%3A'], r);
  } finally {
    await cdp('Network.setCookie', { url: site, name: 'pl_session', value: 't-jules' });
  }
});

test('unlocked: private, in an ordinary category, in its place; the guest has nothing any more', { skip }, async () => {
  await visit('');
  await page(`await tap('.tile[href="#c=garden"]'); ${enter} await until(() => document.querySelectorAll('.tile[href^="#c=garden"]').length === 3);
    [...document.querySelectorAll('.tile[href^="#c=garden"]')].find(t => !/marmottes|loutres/.test(t.textContent)).click(); await until(() => entry('Voir les baleines'));
    await tap('a[href^="#garden="]'); await tap('a[href$="step=unlock"]'); await tap('#gUnlock'); ${yes} await until(() => q('[data-stop]')); ${over} await until(() => q('.tiles')); return 1`);
  const l = await list(),
    c = l.categories.find(x => !['travel', 'adventure', 'nature', 'challenge', 'object', 'learn', 'joy'].includes(x.id) && x.name);
  assert.equal(l.dreams.length, 4);
  for (const d of l.dreams) assert.deepEqual([d.own.audience, d.own.shares, d.custom?.id], ['private', [], c.id]);
  assert.deepEqual(
    (await now()).others.map(g => g.name),
    ['Mes loutres'],
  );
  assert.deepEqual((await readGardens(wireOf('fanny'))).others, []);
});

test('the first one unlocked: the others still open; the last one unlocked, the garden is off', { skip }, async () => {
  const unlock = name =>
    page(`await until(() => q('.tiles')); if (!q('[data-shut]')) { q('.tile[href="#c=garden"]').click(); ${enter} }
    await go('garden', '.choices'); const more = [...document.querySelectorAll('.choices a')].find(b => b.textContent.includes('${name}')); if (more) more.click();
    await tap('a[href$="step=unlock"]'); await tap('#gUnlock'); ${yes} await until(() => q('[data-stop]')); ${over} await until(() => q('.tiles')); return [...document.querySelectorAll('.tile[href^="#c=garden"]')].map(t => t.textContent)`);
  await visit('');
  const left = await unlock('Mes marmottes');
  assert.equal(left.length, 1);
  assert.match(left[0], /Mes loutres/);
  let all = await now();
  assert.deepEqual([all.stands, all.all.map(g => g.name)], [false, ['Mes loutres']]);
  // Closed and opened again from its tile.
  await visit('c=garden');
  await page(`${enter} await until(() => entry('Siffler')); return 1`);
  await visit('');
  assert.deepEqual(await unlock('Mes loutres'), []);
  assert.equal((await readGardens(wire)).mine, null);
  all = await list();
  assert.deepEqual(all.dreams.map(d => d.title).sort(), [
    'Compter les lucioles',
    'Construire un barrage',
    'Creuser',
    'Danser sous la pluie',
    'Hiberner',
    'Planter un chêne',
    'Siffler',
    'Voir les baleines',
  ]);
  assert.ok(all.categories.some(c => c.name === 'Mes marmottes') && all.categories.some(c => c.name === 'Mes loutres'));
  assert.equal(all.own.garden ?? null, null);
});
