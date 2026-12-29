// The garden: the page's own code (src/ui/garden/) against the app on throwaway databases, as the people who use it and as
// those who should see nothing. Every request and answer is kept, and searched for anything in clear. Run: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import './keys.mjs';
import { startApp } from './server.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import {
  b64,
  mark,
  newCode,
  newId,
  random,
  readCode,
  sealJson,
  unb64,
  Unopened,
  unseal,
  useDataKey,
  useMaster,
} from '../src/ui/garden/crypto.ts';
import { shotsOf } from '../src/ui/garden/content.ts';
import { makeBackup, NotBackup, openBackup, openBackupWith, restoreBackup } from '../src/ui/garden/backup.ts';
import {
  acceptInvite,
  changeGuestPassphrase,
  changeKeys,
  Conflict,
  createGarden,
  masterOf,
  Damaged,
  Older,
  openMine,
  openTheirs,
  readGardens,
} from '../src/ui/garden/vault.ts';

let app;
before(async () => {
  // Jules, Fanny and Max are the Tremblay group; Sam is in none of Jules's groups; Zoé too is a Tremblay, without an account.
  app = await startApp(
    ['jules', 'fanny', 'max', 'sam'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules'), ('AUTRE','Bureau',$NOW,NULL);
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW),
      ('m-max','PG','Max','max@exemple.test',NULL,0,1,0,$NOW), ('m-zoe','PG','Zoé','zoe@exemple.test',NULL,0,1,0,$NOW),
      ('m-sam','AUTRE','Sam','sam@exemple.test',NULL,1,1,0,$NOW);`,
  );
});
after(() => app?.stop());

const PASS = 'quatre canards sous la pluie',
  FANNY = 'la rivière est douce en juin',
  // Made up and harmless; each word is looked for everywhere it must not be.
  TITLE = 'Danser sous la pluie',
  TEXT = 'Pieds nus, un soir de juillet, avec un parapluie rouge.';
/** All that went through the network: addresses, headers, bodies and answers. */
const traffic = [];
/** The part of it that is the garden's. */
const gardenTraffic = [];
/** What the next requests go through first, to fail or to change what is there meanwhile. */
let hook = null;
/** False while a test sends words in clear on purpose, to see them refused. */
let watched = true;
async function send(who, method, path, body, token) {
  await hook?.(method, path);
  const headers = { cookie: `pl_session=t-${who}`, 'accept-language': 'fr', ...(token ? { [TOKEN_HEADER]: token } : {}) };
  const r = await fetch(app.base + '/api' + path, { method, headers, body });
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (watched) {
    const said = [Buffer.from(`${method} ${path} ${JSON.stringify(headers)}`), Buffer.from(body ?? ''), Buffer.from(bytes)];
    traffic.push(...said);
    if (path.startsWith('/garden')) gardenTraffic.push(...said);
  }
  if (r.ok) return bytes;
  const e = JSON.parse(Buffer.from(bytes).toString());
  throw Object.assign(new Error(e.error), { code: e.code, status: r.status });
}
const wire = who => ({
  call: async (method, path, body, token) =>
    JSON.parse(Buffer.from(await send(who, method, path, body === undefined ? undefined : JSON.stringify(body), token)).toString()),
  bytes: (path, body, token) => send(who, body ? 'PUT' : 'GET', path, body, token),
});
/** A device: what it remembers of the revisions. */
const device = () => {
  const m = new Map();
  return { get: id => m.get(id) ?? 0, set: (id, r) => void m.set(id, r) };
};
const J = wire('jules'),
  F = wire('fanny');
const content = (title = TITLE, text = TEXT) => ({ title, text, since: UNKNOWN, status: 'someday', created: '2026-01-02T03:04:05.000Z' });
const open = async (seen = device()) => openMine(J, seen, (await readGardens(J)).mine, { passphrase: PASS });
const theirs = async (pass = FANNY) => openTheirs(F, device(), (await readGardens(F)).others[0], pass);
const refused = (code, p) => assert.rejects(p, e => e.code === code || assert.fail(`${e.code ?? e} instead of ${code}`));
const titles = g => [...g.entries.values()].map(e => e.content.title).sort();
const only = g => [...g.entries.values()][0];
const PHOTO = random(5000);
const code = newCode();
let id;

test('nobody has a garden before asking for one', async () => {
  assert.deepEqual(await readGardens(J), { mine: null, off: [], others: [] });
  await refused('garden.notFound', J.call('GET', '/garden/AAAAAAAAAAAAAAAA/entries'));
});

test('a garden is made, and opens with its passphrase or its recovery code only', async () => {
  const g = await createGarden(J, device(), PASS, code);
  id = g.id;
  await g.save(null, 0, content(), [PHOTO]);
  await refused('garden.exists', createGarden(J, device(), PASS, code));
  const { mine } = await readGardens(J);
  for (const secret of [{ passphrase: PASS }, { code }, { code: code.toLowerCase().replaceAll('-', '') }]) {
    const again = await openMine(J, device(), mine, secret),
      e = only(again);
    assert.equal(e.content.title, TITLE);
    assert.equal(e.content.text, TEXT);
    assert.deepEqual(await again.photo(e.content.photos[0]), PHOTO);
    assert.deepEqual(again.wrong, { lost: [], index: false, older: false });
  }
  await assert.rejects(openMine(J, device(), mine, { passphrase: PASS + '.' }), Unopened);
  await assert.rejects(openMine(J, device(), mine, { code: newCode() }), Unopened);
});

test('a closed garden keeps nothing, and says no', async () => {
  const g = await open(),
    e = only(g);
  g.close();
  assert.equal(g.entries.size, 0);
  await assert.rejects(g.load(), Unopened);
  await assert.rejects(g.photo(e.content.photos[0]), Unopened);
  await assert.rejects(g.save(null, 0, content('Autre'), []), Unopened);
});

test('a session without the passphrase changes nothing', async () => {
  const calls = [
    ['PUT', `/garden/${id}/keys`, { keysRev: 1 }],
    ['POST', `/garden/${id}/changes`, { gen: 1, rev: 2 }],
    ['POST', `/garden/${id}/guest`, { member: 'm-max' }],
    ['POST', `/garden/${id}/rotation`, {}],
    ['PUT', `/garden/${id}/rotation`, {}],
    ['POST', `/garden/${id}/rotation/finish`, {}],
  ];
  for (const [m, p, b] of calls) {
    await refused('garden.locked', J.call(m, p, b));
    await refused('garden.locked', J.call(m, p, b, b64(random(32))));
    for (const other of ['fanny', 'sam']) await refused('garden.notFound', wire(other).call(m, p, b, b64(random(32))));
  }
  await refused('garden.locked', J.bytes(`/garden/${id}/photos/AAAAAAAAAAAAAAAA?entry=AAAAAAAAAAAAAAAA&gen=1`, PHOTO));
});

test('the server refuses anything that is not encrypted, or that it does not know', async () => {
  // The token, as the page would send it.
  let token;
  hook = null;
  const g = await open();
  const spy = {
    ...J,
    call: (m, p, b, t) => {
      token = t ?? token;
      return J.call(m, p, b, t);
    },
  };
  await changeKeys(spy, id, { passphrase: PASS }, { code });
  const ask = more =>
    J.call('POST', `/garden/${id}/changes`, { format: 2, gen: g.gen, rev: g.rev, index: b64(sealedLike(1024)), ...more }, token);
  const sealedLike = n => Uint8Array.from([1, ...random(28 + n)]);
  watched = false;
  const entry = { id: 'AAAAAAAAAAAAAAAA', version: 1, data: b64(sealedLike(1024)), photos: [] };
  for (const wrong of [
    { title: TITLE },
    { index: TITLE },
    { index: b64(Buffer.from(JSON.stringify(content()))) },
    { put: [{ ...entry, title: TITLE }] },
    { put: [{ ...entry, data: b64(Buffer.from(TEXT)) }] },
    { put: [{ ...entry, data: b64(sealedLike(1000)) }] },
    { put: [{ ...entry, id: TITLE }] },
    { put: [{ ...entry, photos: ['AAAAAAAAAAAAAAAA'] }] },
  ])
    await refused('garden.bad', ask(wrong));
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, ...random(100)]);
  await refused('garden.bad', J.bytes(`/garden/${id}/photos/AAAAAAAAAAAAAAAA?entry=AAAAAAAAAAAAAAAA&gen=1`, png, token));
  watched = true;
  assert.deepEqual(titles(await open()), [TITLE]);
});

test('an entry is changed, deleted, and brought back; a photo no longer used is erased', async () => {
  const g = await open(),
    e = only(g);
  await g.save(e.id, e.version, { ...content(TITLE + ' encore'), status: 'done', since: { kind: 'childhood', at: null } }, [
    e.content.photos[0],
    random(100),
  ]);
  assert.equal(app.sql('DB', 'SELECT COUNT(*) n FROM dream_garden_photos')[0].n, 2);
  const h = await open(),
    now = only(h);
  assert.deepEqual([now.version, now.content.status, now.content.since.kind], [2, 'done', 'childhood']);
  await h.save(now.id, 2, content(), [e.content.photos[0]]);
  assert.equal(app.sql('DB', 'SELECT COUNT(*) n FROM dream_garden_photos')[0].n, 1);
  await h.remove(now.id, 3);
  const k = await open();
  assert.equal(k.entries.size, 0);
  assert.equal(k.bin.get(now.id).content.title, TITLE);
  await k.restore(now.id);
  const l = await open();
  assert.deepEqual(titles(l), [TITLE]);
  assert.deepEqual(await l.photo(only(l).content.photos[0]), PHOTO);
});

test('a page from before what entries hold now changes nothing: it would drop what it does not know', async () => {
  const g = await open(),
    before = await J.call('GET', `/garden/${id}/entries`);
  const old = {
    ...J,
    call: (m, p, b, t) => J.call(m, p, b && 'format' in b ? { ...b, format: undefined } : b, t),
  };
  const stale = await openMine(old, device(), (await readGardens(J)).mine, { passphrase: PASS }),
    e = only(stale);
  await refused('garden.oldPage', stale.save(e.id, e.version, content(TITLE, 'perdu'), []));
  await refused('garden.oldPage', stale.save(null, 0, content('Autre'), []));
  await refused('garden.oldPage', stale.remove(e.id, e.version));
  assert.deepEqual((await J.call('GET', `/garden/${id}/entries`)).entries, before.entries);
  assert.deepEqual(titles(g), [TITLE]);
});

test('an entry written before opens as it is, and gains the rest', async () => {
  const { mine } = await readGardens(J),
    raw = await masterOf(mine, { passphrase: PASS }),
    master = await useMaster(raw),
    key = await useDataKey(await unseal(master.key, ['data', id, mine.gen], unb64(mine.dataKey))),
    g = await open(),
    at = newId();
  // What the page wrote then, with nothing more.
  const was = { ...content('Voir un héron', 'Au bord de la rivière'), photos: [], updated: '2026-01-02T03:04:05.000Z' },
    data = await sealJson(key, ['entry', id, g.gen, at, 1], was),
    { entries } = await J.call('GET', `/garden/${id}/entries`),
    live = Object.fromEntries(await Promise.all(entries.map(async e => [e.id, [e.version, await mark(unb64(e.data))]])));
  live[at] = [1, await mark(data)];
  const index = b64(await sealJson(key, ['index', id, g.gen, g.rev + 1], { live, bin: {} }));
  await J.call(
    'POST',
    `/garden/${id}/changes`,
    { format: 2, gen: g.gen, rev: g.rev, index, put: [{ id: at, version: 1, data: b64(data), photos: [] }] },
    master.token,
  );
  const now = await open(),
    c = now.entries.get(at).content;
  assert.deepEqual(now.wrong, { lost: [], index: false, older: false });
  assert.deepEqual(
    [c.title, c.text, c.status, c.steps, c.notes, c.url, c.memoryPhotos],
    ['Voir un héron', 'Au bord de la rivière', 'someday', [], [], null, []],
  );
  await now.save(at, 1, { ...c, url: 'https://exemple.test/heron', steps: [{ text: 'Se lever tôt', done: false }] }, shotsOf(c));
  const after = (await open()).entries.get(at).content;
  assert.deepEqual([after.text, after.url, after.steps], [c.text, 'https://exemple.test/heron', [{ text: 'Se lever tôt', done: false }]]);
  await now.remove(at, 2);
});

test('everything a dream holds is kept, its photos told apart with their credit; the garden has a name of its own', async () => {
  const g = await open(),
    all = {
      ...content('Traverser le lac', 'À la nage'),
      status: 'done',
      since: { kind: 'about', at: '2019', month: 5 },
      url: 'https://exemple.test/lac',
      due: 'un été',
      doneOn: '2026-07-14',
      thanks: 'Max',
      memory: 'Eau froide',
      steps: [{ text: 'Nager', done: true }],
      notes: [{ id: 'n1', text: 'Demain matin', created: '2026-07-13T00:00:00.000Z' }],
    },
    credit = { author: 'Max', license: 'CC BY 4.0', source: 'https://exemple.test/photo' },
    [a, b, c] = [random(50), random(60), random(70)];
  const at = await g.save(null, 0, all, [{ is: b, memory: true }, { is: a, credit }, c]);
  await g.rename('Mes bulles');
  const now = await open(),
    e = now.entries.get(at).content;
  assert.equal(now.name, 'Mes bulles');
  for (const k of Object.keys(all)) assert.deepEqual(e[k], all[k], k);
  const [pa, pc, pb] = e.photos;
  assert.deepEqual(await Promise.all([pa, pc, pb].map(p => now.photo(p))), [a, c, b]);
  assert.deepEqual([e.memoryPhotos, e.credits], [[pb], { [pa]: credit }]);
  // A photo kept beside a conflict has another id: its credit and its kind follow.
  const copy = now.entries.get((await now.saveCopy(e, shotsOf(e))).id).content;
  assert.deepEqual([copy.memoryPhotos, copy.credits[copy.photos[0]]], [[copy.photos[2]], credit]);
  // The name stays through every other change.
  await now.remove(at, 1);
  await now.restore(at);
  assert.equal((await open()).name, 'Mes bulles');
  await assert.rejects(
    now.save(null, 0, { ...content(), notes: Array(60).fill({ id: 'n', text: 'x'.repeat(4000), created: '' }) }, []),
    x => x.code === 'garden.tooLong',
  );
  await now.rename(null);
  for (const x of [...now.entries.values()]) if (x.content.title === all.title) await now.remove(x.id, x.version);
});

test('where its tile stands, and whether it hides: the server knows only that', async () => {
  const own = async () => (await J.call('GET', '/list')).own;
  await J.call('PUT', '/list', { order: ['travel', 'garden', 'joy'] });
  assert.deepEqual((await own()).garden, { at: 1, hidden: false });
  await J.call('PUT', '/list', { hideGarden: true });
  // A page from before knows neither: it leaves both.
  await J.call('PUT', '/list', { hidden: ['career'], order: ['joy', 'travel'] });
  assert.deepEqual([(await own()).garden, (await own()).hidden], [{ at: 1, hidden: true }, ['career']]);
  await J.call('PUT', '/list', { hideGarden: false, hidden: [], order: [] });
  assert.equal((await own()).garden.hidden, false);
});

test('two devices: a change elsewhere is kept, the same entry is a conflict, never silently overwritten', async () => {
  const a = await open(),
    b = await open(),
    e = only(a);
  // Another entry meanwhile: both stay.
  const other = await b.save(null, 0, content('Voir la mer'), []);
  await a.save(e.id, e.version, content(TITLE, 'Version A'), e.content.photos);
  assert.deepEqual(titles(await open()), [TITLE, 'Voir la mer']);
  // The same entry.
  const clash = b.save(e.id, e.version, content(TITLE, 'Version B'), [...e.content.photos]);
  await assert.rejects(clash, x => x instanceof Conflict && x.theirs.content.text === 'Version A');
  assert.equal((await open()).entries.get(e.id).content.text, 'Version A');
  // Kept beside it, with its photo.
  const copy = await b.saveCopy(content(TITLE + ' (copie)', 'Version B'), e.content.photos);
  assert.equal(copy.missing, 0);
  const g = await open();
  assert.equal(g.entries.get(copy.id).content.text, 'Version B');
  assert.deepEqual(await g.photo(g.entries.get(copy.id).content.photos[0]), PHOTO);
  // Deleted elsewhere, or changed before it is deleted here.
  await a.load();
  await a.remove(other, 1);
  await assert.rejects(b.save(other, 1, content('Voir la mer', 'encore'), []), x => x instanceof Conflict && x.theirs === null);
  await assert.rejects(b.remove(e.id, e.version), Conflict);
  await a.remove(copy.id, 1);
});

test('an answer lost on the way: the change is there once, and no conflict with oneself', async () => {
  const g = await open(),
    e = only(g);
  let cut = 1;
  const lossy = {
    ...J,
    call: async (m, p, b, t) => {
      const r = await J.call(m, p, b, t);
      if (p.endsWith('/changes') && cut-- > 0) throw new TypeError('Failed to fetch');
      return r;
    },
  };
  const h = await openMine(lossy, device(), (await readGardens(J)).mine, { passphrase: PASS });
  await h.save(e.id, e.version, content(TITLE, TEXT), [e.content.photos[0], random(50)]);
  const now = (await open()).entries.get(e.id);
  assert.equal(now.version, e.version + 1);
  assert.equal(now.content.text, TEXT);
});

test('bytes changed, swapped, brought back from before, or taken away in the database are noticed', async () => {
  const seen = device(),
    g = await open(seen),
    e = only(g),
    second = await g.save(null, 0, content('Compter les étoiles'), []);
  const rows = "SELECT hex(data) d, version v FROM dream_garden_entries WHERE id='$'";
  const row = i => app.sql('DB', rows.replace('$', i))[0];
  const put = (i, r) => app.sql('DB', `UPDATE dream_garden_entries SET data=X'${r.d}', version=${r.v} WHERE id='${i}'`);
  const lost = async () => (await open()).wrong.lost.sort();
  const before = row(e.id),
    other = row(second);
  // Swapped.
  put(e.id, other);
  put(second, before);
  assert.deepEqual(await lost(), [e.id, second].sort());
  put(second, other);
  // One bit.
  put(e.id, { ...before, d: before.d.slice(0, -1) + (before.d.at(-1) === '0' ? '1' : '0') });
  assert.deepEqual(await lost(), [e.id]);
  // Someone who does not see it damages nothing more, and what does open is still there.
  const h = await open();
  assert.deepEqual(titles(h), ['Compter les étoiles']);
  await h.save(second, 1, content('Compter les étoiles', 'une par une'), []);
  put(e.id, before);
  assert.deepEqual(await lost(), []);
  // The older version of an entry, which was good in its time.
  const changed = await open();
  await changed.save(e.id, e.version, content(TITLE, 'Plus récent'), e.content.photos);
  const newer = row(e.id);
  put(e.id, before);
  assert.deepEqual(await lost(), [e.id]);
  put(e.id, newer);
  // Hidden from me.
  app.sql('DB', `UPDATE dream_garden_entries SET garden='${id}', gen=99 WHERE id='${second}'`);
  assert.deepEqual(await lost(), [second]);
  app.sql('DB', `UPDATE dream_garden_entries SET gen=1 WHERE id='${second}'`);
  // An older index with the older entries: this device remembers it saw a later one.
  const idx = app.sql('DB', 'SELECT hex(idx) i, rev r FROM dream_gardens')[0];
  const later = await open(seen);
  await later.save(null, 0, content('Une cabane'), []);
  app.sql('DB', `UPDATE dream_gardens SET idx=X'${idx.i}', rev=${idx.r}`);
  assert.equal((await open(seen)).wrong.older, true);
  assert.equal((await open()).wrong.older, false);
  // An index of another revision, or changed: nothing can be written over, but what opens can be read.
  app.sql('DB', `UPDATE dream_gardens SET rev=${idx.r + 1}`);
  const blind = await open();
  assert.equal(blind.wrong.index, true);
  assert.ok(titles(blind).includes(TITLE));
  await assert.rejects(blind.save(null, 0, content('Non'), []), Damaged);
  app.sql('DB', `UPDATE dream_gardens SET rev=${idx.r}`);
  app.sql('DB', `DELETE FROM dream_garden_entries WHERE id NOT IN ('${e.id}','${second}') AND deleted IS NULL`);
  // A photo changed.
  const p = e.content.photos[0];
  const data = app.sql('DB', `SELECT hex(data) d FROM dream_garden_photos WHERE id='${p}'`)[0].d;
  app.sql('DB', `UPDATE dream_garden_photos SET data=X'${data.slice(0, -2)}${data.endsWith('00') ? '01' : '00'}' WHERE id='${p}'`);
  await assert.rejects((await open()).photo(p), Unopened);
  app.sql('DB', `UPDATE dream_garden_photos SET data=X'${data}' WHERE id='${p}'`);
  assert.deepEqual(await (await open()).photo(p), PHOTO);
});

test('another passphrase; a forgotten one replaced with the recovery code; another code', async () => {
  const NEXT = 'cinq hérons au bord du lac',
    mine = async () => (await readGardens(J)).mine;
  await assert.rejects(changeKeys(J, id, { passphrase: NEXT }, { passphrase: NEXT }), Unopened);
  // A change that fails leaves the present one good.
  hook = (m, p) => {
    if (p.endsWith('/keys')) throw new TypeError('Failed to fetch');
  };
  await assert.rejects(changeKeys(J, id, { passphrase: PASS }, { passphrase: NEXT }), TypeError);
  hook = null;
  await open();
  const stillOpen = await open();
  await changeKeys(J, id, { passphrase: PASS }, { passphrase: NEXT });
  await assert.rejects(openMine(J, device(), await mine(), { passphrase: PASS }), Unopened);
  assert.ok((await openMine(J, device(), await mine(), { passphrase: NEXT })).entries.size);
  // A device where it is open goes on.
  const e = [...stillOpen.entries.values()][0];
  await stillOpen.save(e.id, e.version, { ...e.content, text: 'Suite' }, e.content.photos);
  await changeKeys(J, id, { code }, { passphrase: PASS });
  await open();
  const code2 = newCode();
  await changeKeys(J, id, { passphrase: PASS }, { code: code2 });
  await assert.rejects(openMine(J, device(), await mine(), { code }), Unopened);
  await openMine(J, device(), await mine(), { code: code2 });
  await changeKeys(J, id, { passphrase: PASS }, { code });
});

test('one other person: invited with a code, then their own passphrase; they read, and only read', async () => {
  const g = await open();
  await refused('garden.noAccount', g.invite('m-zoe'));
  await refused('share.bad', g.invite('m-sam'));
  await refused('garden.bad', g.invite('m-jules'));
  const first = await g.invite('m-fanny');
  const [v] = (await readGardens(F)).others;
  assert.deepEqual([v.name, v.pass], ['Jules', null]);
  // Not before it is accepted, nor with another code; and nobody else sees it.
  await refused('garden.notFound', F.call('GET', `/garden/${id}/entries`));
  await assert.rejects(acceptInvite(F, device(), v, newCode(), FANNY), Unopened);
  assert.deepEqual((await readGardens(wire('max'))).others, []);
  await refused('garden.guestTaken', g.invite('m-max'));
  // Invited again: the first code is of no use.
  const again = await g.invite('m-fanny');
  await assert.rejects(acceptInvite(F, device(), (await readGardens(F)).others[0], first, FANNY), Unopened);
  const f = await acceptInvite(F, device(), (await readGardens(F)).others[0], again, FANNY);
  assert.deepEqual(titles(f), titles(await open()));
  const e = [...f.entries.values()].find(x => x.content.photos.length);
  assert.deepEqual(await f.photo(e.content.photos[0]), PHOTO);
  assert.equal(f.owner, false);
  assert.equal(f.bin.size, 0);
  assert.equal((await readGardens(F)).others[0].invite, null);
  assert.equal((await readGardens(J)).mine.guest.state, 'open');
  // The deleted entries are not sent, and nothing can be written.
  const sent = await F.call('GET', `/garden/${id}/entries`);
  assert.equal(sent.entries.length, f.entries.size);
  assert.equal(sent.dataKey, null);
  await assert.rejects(f.save(null, 0, content('Intrus'), []), Unopened);
  await assert.rejects(f.remove(e.id, e.version), Unopened);
  await refused('garden.notFound', F.call('DELETE', `/garden/${id}`));
  // Her passphrase is hers.
  await assert.rejects(theirs(PASS), Unopened);
  await assert.rejects(openMine(J, device(), (await readGardens(J)).mine, { passphrase: FANNY }), Unopened);
  await changeGuestPassphrase(F, device(), (await readGardens(F)).others[0], FANNY, FANNY + ' encore');
  await assert.rejects(theirs(), Unopened);
  await theirs(FANNY + ' encore');
  await changeGuestPassphrase(F, device(), (await readGardens(F)).others[0], FANNY + ' encore', FANNY);
});

test('someone who leaves the group sees nothing any more', async () => {
  app.sql('PL', "UPDATE members SET active=0 WHERE id='m-fanny'");
  assert.deepEqual((await readGardens(F)).others, []);
  await refused('garden.notFound', F.call('GET', `/garden/${id}/entries`));
  assert.equal((await readGardens(J)).mine.guest.name, '');
  app.sql('PL', "UPDATE members SET active=1 WHERE id='m-fanny'");
  assert.equal((await readGardens(F)).others.length, 1);
});

test('a garden is nowhere else: not in the lists, the settings, the sharing nor the bin of anyone', async () => {
  await J.call('POST', '/dreams', { title: 'Une randonnée', category: 'nature', since: UNKNOWN, audience: 'list' });
  await J.call('PUT', '/list', { shares: [{ kind: 'group', id: 'PG' }] });
  const { link } = await J.call('PUT', '/list/link', { on: true });
  const list = (await F.call('GET', '/shared'))[0];
  assert.equal(list.count, 1);
  const photo = [...(await open()).entries.values()].find(x => x.content.photos.length).content.photos[0];
  for (const [who, paths] of [
    ['jules', ['/bin', '/session', '/list/as/m-fanny', '/list/as/link', '/share-options']],
    ['fanny', ['/shared', '/shared/' + list.id, '/session', `/link/${link}`]],
    ['max', ['/shared', '/shared/' + list.id, '/session', '/garden', '/share-options']],
    ['sam', ['/shared', '/session', '/garden', `/link/${link}`]],
  ])
    for (const p of paths) {
      const text = JSON.stringify(await wire(who).call('GET', p));
      assert.ok(!text.includes(id) && !/garden|jardin/i.test(text), `${who} ${p}`);
    }
  // Its owner's list says where its tile is, and nothing else; the category is not one of the list.
  const mine = await J.call('GET', '/list');
  assert.deepEqual([Object.keys(mine.own.garden).sort(), mine.own.garden.hidden], [['at', 'hidden'], false]);
  delete mine.own.garden;
  assert.ok(!/garden|jardin/i.test(JSON.stringify(mine)));
  assert.equal((await F.call('GET', '/list')).own.garden, null);
  for (const who of ['max', 'sam']) {
    await refused('garden.notFound', wire(who).call('GET', `/garden/${id}/entries`));
    await refused('garden.notFound', wire(who).bytes(`/garden/${id}/photos/${photo}`));
    await refused('garden.notFound', wire(who).call('POST', `/garden/${id}/restore`, {}));
  }
  assert.equal((await fetch(`${app.base}/api/garden/${id}/entries`)).status, 401);
});

test('the end of an access: at once, then a new key; stopped halfway, the garden is as before', async () => {
  const g = await open(),
    f = await theirs(),
    all = titles(g),
    gen = g.gen;
  // What Fanny could have kept.
  const [kept] = (await readGardens(F)).others;
  hook = (m, p) => {
    if (p.endsWith('/finish')) throw Object.assign(new Error('stop'), { code: 'stop' });
  };
  await refused('stop', g.endAccess());
  hook = null;
  await assert.rejects(f.load(), e => e.code === 'garden.notFound');
  assert.deepEqual((await readGardens(F)).others, []);
  assert.equal((await readGardens(J)).mine.guest.state, 'ended');
  await refused('garden.guestTaken', (await open()).invite('m-fanny'));
  const same = await open();
  assert.equal(same.gen, gen);
  assert.deepEqual(titles(same), all);
  const e = [...same.entries.values()].find(x => x.content.photos.length);
  assert.deepEqual(await same.photo(e.content.photos[0]), PHOTO);
  await same.save(e.id, e.version, { ...e.content, text: 'Toujours là' }, e.content.photos);

  // Again, and this time another device writes in the middle: it starts over, and nothing is lost.
  const other = await open();
  let once = true;
  hook = async (m, p) => {
    if (!p.endsWith('/finish') || !once) return;
    once = false;
    await other.save(null, 0, content('Pendant ce temps'), []);
  };
  const steps = [];
  await same.endAccess((n, total) => steps.push([n, total]));
  hook = null;
  assert.equal(steps.at(-1)[0], steps.at(-1)[1]);
  const now = await open();
  assert.equal(now.gen, gen + 1);
  assert.deepEqual(now.wrong, { lost: [], index: false, older: false });
  assert.deepEqual(titles(now), [...all, 'Pendant ce temps'].sort());
  assert.deepEqual(await now.photo(e.content.photos[0]), PHOTO);
  assert.ok(now.bin.size > 0);
  assert.equal((await readGardens(J)).mine.guest, null);
  assert.deepEqual(app.sql('DB', 'SELECT DISTINCT gen FROM dream_garden_entries UNION SELECT DISTINCT gen FROM dream_garden_photos'), [
    { gen: gen + 1 },
  ]);
  // The device that wrote goes on with the new key, and the recovery code still opens.
  await other.save(null, 0, content('Et après'), [random(20)]);
  await openMine(J, device(), (await readGardens(J)).mine, { code });
  // Fanny's key opens nothing of what is there now, even given all of it.
  const stolen = {
    call: async () => ({ ...(await J.call('GET', `/garden/${id}/entries`)), dataKey: null, gen }),
    bytes: J.bytes,
  };
  const ghost = await openTheirs(stolen, device(), kept, FANNY);
  assert.equal(ghost.entries.size, 0);
  assert.equal(ghost.wrong.index, true);
});

test('two devices ending the same access never mix their keys', async () => {
  const g = await open(),
    invited = await g.invite('m-max');
  const M = wire('max');
  await acceptInvite(M, device(), (await readGardens(M)).others[0], invited, FANNY);
  const h = await open(),
    all = titles(h);
  await Promise.allSettled([g.endAccess(), h.endAccess()]);
  const now = await open();
  assert.deepEqual(now.wrong, { lost: [], index: false, older: false });
  assert.deepEqual(titles(now), all);
  for (const e of now.entries.values()) for (const p of e.content.photos) await now.photo(p);
});

test('a backup opens without the server, and puts back what is gone, once', async () => {
  const g = await open(),
    e = [...g.entries.values()].find(x => x.content.photos.length),
    gone = [...g.entries.values()].find(x => !x.content.photos.length),
    file = await makeBackup(g),
    count = g.entries.size;
  const bytes = Buffer.from(await file.arrayBuffer());
  for (const word of [TITLE, 'pluie', 'Pendant ce temps', PASS]) assert.ok(!bytes.includes(word), word);
  await assert.rejects(openBackup(file, { passphrase: 'pas la bonne phrase' }), Unopened);
  await assert.rejects(openBackup(new Blob([bytes.subarray(0, -1)]), { passphrase: PASS }), NotBackup);
  await assert.rejects(openBackup(new Blob(['une photo de vacances']), { passphrase: PASS }), NotBackup);
  const b = await openBackup(file, { code });
  assert.equal(b.entries.length, count);
  assert.deepEqual(await b.photo(e.content.photos[0]), PHOTO);
  // Nothing is missing: nothing comes.
  assert.deepEqual(await restoreBackup(g, b), { added: 0, kept: count, damaged: 0 });
  // One deleted, one changed: both come back, and the changed one stays.
  await g.remove(gone.id, gone.version);
  await g.save(e.id, e.version, content(TITLE, 'Changé depuis'), []);
  assert.deepEqual(await restoreBackup(g, b), { added: 2, kept: count - 2, damaged: 0 });
  assert.deepEqual(await restoreBackup(g, b), { added: 0, kept: count, damaged: 0 });
  const now = await open(),
    back = [...now.entries.values()].filter(x => x.content.title === TITLE);
  assert.equal(now.entries.get(e.id).content.text, 'Changé depuis');
  assert.equal(back.length, 2);
  assert.deepEqual(await now.photo(back.find(x => x.id !== e.id).content.photos[0]), PHOTO);
  // A damaged one says so.
  const broken = Buffer.from(bytes);
  broken[broken.length - 1] ^= 1;
  const c = await openBackup(new Blob([broken]), { passphrase: PASS });
  assert.equal(c.entries.length, count);
  const photos = b.entries.flatMap(x => x.content.photos);
  assert.equal((await Promise.allSettled(photos.map(p => c.photo(p)))).filter(r => r.status === 'rejected').length, 1);
});

test('a backup made before entries held all of a dream is put back', async () => {
  const g = await open(),
    count = g.entries.size,
    b = await openBackup(new Blob([readFileSync(new URL('fixtures/garden-before.bin', import.meta.url))]), { passphrase: PASS });
  assert.deepEqual(await restoreBackup(g, b), { added: 2, kept: 0, damaged: 0 });
  assert.deepEqual(await restoreBackup(g, b), { added: 0, kept: 2, damaged: 0 });
  const back = [...(await open()).entries.values()].filter(e => ['Apprendre à siffler', 'Voir un héron'].includes(e.content.title)),
    whistle = back.find(e => e.content.photos.length);
  assert.equal(g.entries.size, count + 2);
  assert.deepEqual([whistle.content.status, whistle.content.since.at, whistle.content.memoryPhotos], ['ongoing', '2019', []]);
  assert.deepEqual([...(await g.photo(whistle.content.photos[0]))], [1, 2, 3, 4]);
  for (const e of back) await g.remove(e.id, e.version);
});

test('a garden goes to someone else through a backup, and nothing follows a list that changes owner', async () => {
  const g = await open(),
    file = await makeBackup(g),
    M = wire('max'),
    THEIRS = 'un sentier dans la brume';
  // The list and its dreams change owner: the garden stays with Jules, and Max sees nothing of it.
  app.sql(
    'DB',
    "UPDATE dreams SET owner='acc-max'; UPDATE dream_lists SET owner='acc-max' WHERE owner='acc-jules'; UPDATE dream_shares SET owner='acc-max'",
  );
  assert.deepEqual((await readGardens(M)).mine, null);
  assert.ok(!JSON.stringify(await M.call('GET', '/list')).includes(id));
  assert.deepEqual(titles(await open()), titles(g));
  // Handed over: the file, and what opens it.
  const m = await createGarden(M, device(), THEIRS, newCode());
  const r = await restoreBackup(m, await openBackup(file, { passphrase: PASS }));
  assert.equal(r.added, g.entries.size);
  const again = await openMine(M, device(), (await readGardens(M)).mine, { passphrase: THEIRS });
  assert.deepEqual(titles(again), titles(g));
});

test('turned off, it can be brought back for 30 days, then all of it is erased', async () => {
  const all = titles(await open());
  await J.call('DELETE', `/garden/${id}`);
  const off = await readGardens(J);
  assert.equal(off.mine, null);
  assert.deepEqual(
    off.off.map(x => x.id),
    [id],
  );
  await refused('garden.notFound', J.call('GET', `/garden/${id}/entries`));
  await J.call('POST', `/garden/${id}/restore`, {});
  assert.deepEqual(titles(await open()), all);
  // An entry deleted long ago goes, and is not taken for a missing one.
  const g = await open(),
    e = [...g.bin.values()][0],
    old = new Date(Date.now() - 31 * 86_400_000).toISOString();
  app.sql('DB', `UPDATE dream_garden_entries SET deleted='${old}' WHERE id='${e.id}'`);
  await readGardens(J);
  assert.equal(app.sql('DB', `SELECT COUNT(*) n FROM dream_garden_entries WHERE id='${e.id}'`)[0].n, 0);
  await J.call('DELETE', `/garden/${id}`);
  app.sql('DB', `UPDATE dream_gardens SET deleted='${old}' WHERE id='${id}'`);
  await refused('garden.notFound', J.call('POST', `/garden/${id}/restore`, {}));
  await readGardens(J);
  for (const [t, c] of [
    ['gardens', 'id'],
    ['garden_entries', 'garden'],
    ['garden_photos', 'garden'],
    ['garden_guests', 'garden'],
  ])
    assert.equal(app.sql('DB', `SELECT COUNT(*) n FROM dream_${t} WHERE ${c}='${id}'`)[0].n, 0, t);
});

test('saves at the same moment on one open garden: all of them are there, and the key can still change', async () => {
  id = (await createGarden(J, device(), PASS, code)).id;
  const g = await open();
  await Promise.all(Array.from({ length: 12 }, (_, i) => g.save(null, 0, content('Vague ' + i), [])));
  await Promise.all([g.save(null, 0, content('Marée'), [random(40)]), g.load(), g.remove([...g.entries.keys()][0], 1)]);
  const now = await open();
  assert.equal(now.entries.size, 12);
  assert.deepEqual(now.wrong, { lost: [], index: false, older: false });
  await now.endAccess();
  assert.equal((await open()).entries.size, 12);
});

test('neither an answer nor a reload: saved again, an entry is there once', async () => {
  let down = false;
  const lossy = {
    ...J,
    call: async (m, p, b, t) => {
      if (down) throw new TypeError('Failed to fetch');
      const r = await J.call(m, p, b, t);
      if (p.endsWith('/changes') && armed) {
        down = true;
        throw new TypeError('Failed to fetch');
      }
      return r;
    },
  };
  let armed = true;
  const g = await openMine(lossy, device(), (await readGardens(J)).mine, { passphrase: PASS }),
    count = g.entries.size,
    at = newId(),
    photo = random(60);
  await assert.rejects(g.save(at, 0, content('Une fois'), [photo]), TypeError);
  armed = down = false;
  await g.save(at, 0, content('Une fois'), [photo]);
  assert.equal(g.entries.size, count + 1);
  // One there already, with a new photo: no conflict with oneself.
  const e = g.entries.get(at),
    more = [...e.content.photos, random(61)];
  armed = true;
  await assert.rejects(g.save(at, e.version, content('Une fois', 'deux photos'), more), TypeError);
  armed = down = false;
  await g.save(at, e.version, content('Une fois', 'deux photos'), more);
  const now = (await open()).entries.get(at);
  assert.deepEqual([now.version, now.content.photos.length], [2, 2]);
});

test('closed while it saves: it is saved, and nothing comes back in memory', async () => {
  const g = await open();
  hook = (m, p) => {
    if (p.endsWith('/changes')) g.close();
  };
  await g.save(null, 0, content('Juste avant'), []);
  hook = null;
  assert.equal(g.entries.size, 0);
  assert.ok(titles(await open()).includes('Juste avant'));
});

test('an older garden than the last one seen: nothing is written over it until it is accepted', async () => {
  const seen = device(),
    keep = ['dream_gardens', 'dream_garden_entries'].map(t => {
      app.sql('DB', `DROP TABLE IF EXISTS old_${t}; CREATE TABLE old_${t} AS SELECT * FROM ${t}`);
      return t;
    }),
    g = await open(seen);
  const before = titles(g);
  await g.save(null, 0, content('Perdu'), []);
  app.sql('DB', 'PRAGMA foreign_keys=OFF');
  app.sql(
    'DB',
    `UPDATE dream_gardens SET (rev, idx)=(SELECT rev, idx FROM old_dream_gardens o WHERE o.id=dream_gardens.id) WHERE id='${id}'`,
  );
  app.sql('DB', `DELETE FROM dream_garden_entries WHERE id NOT IN (SELECT id FROM old_dream_garden_entries)`);
  for (const t of keep) app.sql('DB', `DROP TABLE old_${t}`);
  // The one that was open notices it too, instead of writing on it.
  await assert.rejects(g.save(null, 0, content('Encore'), []), Older);
  const h = await open(seen);
  assert.equal(h.wrong.older, true);
  await assert.rejects(h.save(null, 0, content('Encore'), []), Older);
  await assert.rejects(h.endAccess(), Older);
  assert.equal((await open(seen)).wrong.older, true, 'still said');
  h.acceptOlder();
  await h.save(null, 0, content('Encore'), []);
  const now = await open(seen);
  assert.equal(now.wrong.older, false);
  assert.deepEqual(titles(now), [...before, 'Encore'].sort());
});

test('what no longer opens can be given up, and then the key can change', async () => {
  const g = await open(),
    [a, b] = [...g.entries.values()].filter(e => !e.content.photos.length),
    withPhoto = [...g.entries.values()].find(e => e.content.photos.length),
    count = g.entries.size;
  await g.remove(withPhoto.id, withPhoto.version);
  const flip = (t, where) =>
    app.sql('DB', `UPDATE dream_garden_${t} SET data=CAST(X'01'||randomblob(length(data)-1) AS BLOB) WHERE ${where}`);
  flip('entries', `id='${a.id}'`);
  app.sql('DB', `DELETE FROM dream_garden_entries WHERE id='${b.id}'`);
  // One the index does not know is told as well.
  app.sql(
    'DB',
    `INSERT INTO dream_garden_entries SELECT garden, gen, 'AAAAAAAAAAAAAAAA', 1, updated, NULL, data FROM dream_garden_entries WHERE id='${a.id}'`,
  );
  const h = await open();
  assert.deepEqual([...h.wrong.lost].sort(), [a.id, b.id, 'AAAAAAAAAAAAAAAA'].sort());
  await assert.rejects(h.endAccess(), Damaged);
  await h.forget();
  assert.deepEqual((await open()).wrong.lost, []);
  // A damaged photo of a deleted entry: it cannot be taken out of it, so the entry is among those to give up.
  flip('photos', `entry='${withPhoto.id}'`);
  await assert.rejects(h.endAccess(), Damaged);
  assert.deepEqual(h.wrong.lost, [withPhoto.id]);
  await h.forget();
  await h.endAccess();
  const now = await open();
  assert.equal(now.entries.size, count - 3);
  assert.deepEqual(now.wrong, { lost: [], index: false, older: false });
  await assert.rejects(now.restore(withPhoto.id), Conflict, 'one erased is not said to be back');
});

test('the end of an access asked late does not touch the guest invited since', async () => {
  const g = await open(),
    code1 = await g.invite('m-fanny');
  await acceptInvite(F, device(), (await readGardens(F)).others[0], code1, FANNY);
  const late = await open(),
    from = g.gen;
  await g.endAccess();
  const M = wire('max'),
    given = await g.invite('m-max');
  await acceptInvite(M, device(), (await readGardens(M)).others[0], given, FANNY);
  await late.endAccess(() => {}, from);
  assert.equal((await readGardens(J)).mine.guest.state, 'open');
  assert.ok((await openTheirs(M, device(), (await readGardens(M)).others[0], FANNY)).entries.size);
});

test('a passphrase that looks like a recovery code opens its backup', async () => {
  const shaped = 'cheval montagne terre citron roc';
  assert.ok(readCode(shaped));
  await changeKeys(J, id, { passphrase: PASS }, { passphrase: shaped });
  const file = await makeBackup(await openMine(J, device(), (await readGardens(J)).mine, { passphrase: shaped }));
  for (const typed of [shaped, code]) assert.ok((await openBackupWith(file, typed)).entries.length);
  await assert.rejects(openBackupWith(file, PASS), Unopened);
  await changeKeys(J, id, { passphrase: shaped }, { passphrase: PASS });
});

test('the room for photos is one person’s, not one garden’s; and what is old goes whoever comes', async () => {
  const S = wire('sam'),
    make = async () => createGarden(S, device(), PASS, newCode());
  const first = await make();
  await first.save(null, 0, content(), [random(30)]);
  app.sql('DB', `UPDATE dream_garden_photos SET bytes=19999990 WHERE garden='${first.id}'`);
  await S.call('DELETE', `/garden/${first.id}`);
  const second = await make();
  await refused('photo.full', second.save(null, 0, content(), [random(30)]));
  const old = new Date(Date.now() - 31 * 86_400_000).toISOString();
  app.sql('DB', `UPDATE dream_gardens SET deleted='${old}' WHERE id='${first.id}'`);
  await readGardens(F);
  for (const t of ['garden_entries', 'garden_photos'])
    assert.equal(app.sql('DB', `SELECT COUNT(*) n FROM dream_${t} WHERE garden='${first.id}'`)[0].n, 0, t);
  await second.save(null, 0, content(), [random(30)]);
});

test('a backup is whole, or is not made', async () => {
  const slow = { ...J },
    g = await openMine(slow, device(), (await readGardens(J)).mine, { passphrase: PASS });
  await g.save(null, 0, content('Avec photo'), [PHOTO]);
  const count = g.entries.size,
    [first] = [...g.entries.values()].filter(e => !e.content.photos.length);
  // An entry deleted here while the copy is made is still in it: the copy is of one moment.
  let going;
  slow.bytes = async (...a) => {
    going ??= g.remove(first.id, first.version);
    return J.bytes(...a);
  };
  const file = await makeBackup(g);
  await going;
  const b = await openBackup(file, { passphrase: PASS });
  assert.deepEqual([b.entries.length, b.lost], [count, 0]);
  await g.restore(first.id);
  // A photo taken out on another device meanwhile: no copy, rather than half of one.
  const other = await open(),
    e = [...other.entries.values()].find(x => x.content.title === 'Avec photo');
  let once = true;
  slow.bytes = async (...a) => {
    if (once) {
      once = false;
      await other.save(e.id, e.version, content('Avec photo', 'sans photo'), []);
      await readGardens(J);
    }
    return J.bytes(...a);
  };
  await refused('garden.changed', makeBackup(g));
  // Closed meanwhile.
  for (const n of [1, 2]) {
    slow.bytes = J.bytes;
    slow.call = J.call;
    const h = await openMine(slow, device(), (await readGardens(J)).mine, { passphrase: PASS });
    let asked = 0;
    slow.call = async (m, p, ...a) => {
      const r = await J.call(m, p, ...a);
      if (p.endsWith('/entries') && ++asked === n) h.close();
      return r;
    };
    await assert.rejects(makeBackup(h), Unopened);
  }
});

test('a backup brings back what another state of the same version hides, and a photo that was damaged', async () => {
  const g = await open(),
    at = await g.save(null, 0, content('Marelle', 'au soleil'), [PHOTO, random(300)]),
    file = await makeBackup(g),
    bytes = Buffer.from(await file.arrayBuffer());
  // The same version, with other words: what an older garden that went on looks like.
  const b = await openBackup(file, { passphrase: PASS }),
    mine = b.entries.find(e => e.id === at);
  mine.content.text = 'sous la pluie fine';
  const r = await restoreBackup(g, b);
  assert.deepEqual([r.added, r.damaged], [1, 0]);
  assert.ok([...g.entries.values()].some(e => e.content.text === 'sous la pluie fine'));
  // Into another garden, first from a damaged file, twice, then from a good one.
  const M = wire('max');
  for (const x of [(await readGardens(M)).mine].filter(Boolean)) await M.call('DELETE', `/garden/${x.id}`);
  const m = await createGarden(M, device(), PASS, newCode()),
    broken = Buffer.from(bytes);
  broken[broken.length - 1] ^= 1;
  const count = b.entries.length,
    from = async x => restoreBackup(m, await openBackup(new Blob([x]), { passphrase: PASS }));
  assert.deepEqual(await from(broken), { added: count, kept: 0, damaged: 1 });
  assert.deepEqual(await from(broken), { added: 0, kept: count, damaged: 1 });
  // Another file, damaged elsewhere, has the photo the first one lost.
  const first = b.entries.flatMap(x => x.content.photos).length - 2,
    elsewhere = Buffer.from(bytes),
    sizes = JSON.parse(bytes.subarray(12, 12 + bytes.readUInt32BE(8))).photos.map(p => p.size);
  assert.deepEqual(mine.content.photos, b.entries.flatMap(x => x.content.photos).slice(first), 'its photos are the last ones');
  elsewhere[bytes.length - sizes.at(-1) - 1] ^= 1;
  assert.deepEqual(await from(elsewhere), { added: 1, kept: count - 1, damaged: 1 });
  assert.deepEqual(await from(bytes), { added: 1, kept: count - 1, damaged: 0 });
  assert.deepEqual(await from(bytes), { added: 0, kept: count, damaged: 0 });
  // A file that cannot be read is not a damaged photo.
  const unread = {
    ...(await openBackup(file, { passphrase: PASS })),
    mark: () => 'autre',
    photo: () => Promise.reject(new Error('unreadable')),
  };
  await assert.rejects(restoreBackup(m, unread), /unreadable/);
  // Without its index, the entries still come back, and it says so.
  const length = bytes.readUInt32BE(8),
    head = JSON.parse(bytes.subarray(12, 12 + length)),
    index = Buffer.from(head.index, 'base64url');
  index[index.length - 1] ^= 1;
  const text = Buffer.from(JSON.stringify({ ...head, index: index.toString('base64url') })),
    size = Buffer.alloc(4);
  size.writeUInt32BE(text.length);
  const c = await openBackup(new Blob([bytes.subarray(0, 8), size, text, bytes.subarray(12 + length)]), { passphrase: PASS });
  assert.deepEqual([c.entries.length, c.lost], [count, 1]);
});

test('a save in another tab is not taken for an older garden', async () => {
  const seen = device(),
    a = await open(seen);
  let once = true;
  const late = {
    ...J,
    call: async (m, p, ...rest) => {
      const r = await J.call(m, p, ...rest);
      if (p.endsWith('/entries') && once) {
        once = false;
        await a.save(null, 0, content('Dans l’autre onglet'), []);
      }
      return r;
    },
  };
  const b = await openMine(late, seen, (await readGardens(J)).mine, { passphrase: PASS });
  assert.equal(b.wrong.older, false);
  assert.deepEqual(titles(b), titles(a));
});

test('photos of a restore that stopped do not take the room for good; those erased are sent again', async () => {
  const g = await open(),
    photo = random(80),
    at = newId(),
    waiting = 'garden IN (SELECT id FROM dream_gardens WHERE deleted IS NULL) AND kept=0';
  hook = (m, p) => {
    if (p.endsWith('/changes')) throw Object.assign(new Error('stop'), { code: 'stop' });
  };
  await refused('stop', g.save(at, 0, content('Interrompu'), [photo]));
  hook = null;
  app.sql('DB', `UPDATE dream_garden_photos SET bytes=19999999, created='2026-01-01T00:00:00.000Z' WHERE ${waiting}`);
  await g.save(null, 0, content('Il y a de la place'), [random(30)]);
  assert.equal(app.sql('DB', `SELECT COUNT(*) n FROM dream_garden_photos WHERE ${waiting}`)[0].n, 0);
  // The first one is told no once, then goes through.
  await refused('garden.bad', g.save(at, 0, content('Interrompu'), [photo]));
  await g.save(at, 0, content('Interrompu'), [photo]);
  assert.deepEqual(await g.photo(g.entries.get(at).content.photos[0]), photo);
});

test('an index as big as it may be goes through', async () => {
  const g = await open();
  let token;
  const spy = {
    ...J,
    call: (m, p, b, t) => {
      token = t ?? token;
      return J.call(m, p, b, t);
    },
  };
  await changeKeys(spy, id, { passphrase: PASS }, { code });
  const big = b64(Uint8Array.from([1, ...new Uint8Array(28 + 249 * 1024)]));
  // Refused for its revision, not for its size.
  await refused('garden.changed', J.call('POST', `/garden/${id}/changes`, { format: 2, gen: g.gen, rev: g.rev + 7, index: big }, token));
});

test('a deleted entry erased by the server during a change of key is not taken for a damaged one', async () => {
  const g = await open(),
    e = [...g.entries.values()].find(x => x.content.photos.length);
  await g.remove(e.id, e.version);
  const old = new Date(Date.now() - 31 * 86_400_000).toISOString(),
    real = Date.now;
  let once = true;
  hook = async (m, p) => {
    if (!once || m !== 'GET' || !p.includes('/photos/' + e.content.photos[0])) return;
    once = false;
    app.sql('DB', `UPDATE dream_garden_entries SET deleted='${old}' WHERE id='${e.id}'`);
    await F.call('GET', '/garden');
    // As much later for the page as for the server.
    Date.now = () => real() + 31 * 86_400_000;
  };
  try {
    await g.endAccess();
  } finally {
    hook = null;
    Date.now = real;
  }
  assert.equal(once, false);
  assert.deepEqual((await open()).wrong, { lost: [], index: false, older: false });
});

test('the session of the guest alone cannot shut the guest out', async () => {
  const g = await open(),
    noise = { wrap: b64(Uint8Array.from([1, ...random(60)])), salt: b64(random(32)), iterations: 1_000_000 },
    path = `/garden/${id}/guest`,
    attack = async () => {
      await refused('garden.locked', F.call('PUT', path, { gen: g.gen, pass: noise }));
      await refused('garden.locked', F.call('PUT', path, { gen: g.gen, pass: noise }, b64(random(32))));
    };
  const given = await g.invite('m-fanny');
  await attack();
  await acceptInvite(F, device(), (await readGardens(F)).others[0], given, FANNY);
  await attack();
  assert.ok((await theirs()).entries.size);
  await changeGuestPassphrase(F, device(), (await readGardens(F)).others[0], FANNY, FANNY + ' encore');
  assert.ok((await theirs(FANNY + ' encore')).entries.size);
  await g.endAccess();
});

/** What a passkey would answer for this garden: here, any 32 bytes. Those that opened something are looked for in the traffic. */
const prfs = [];
const passkey = () => {
  const id = b64(random(20)),
    secret = random(32);
  prfs.push(b64(secret), Buffer.from(secret).toString('hex'), Buffer.from(secret).toString('base64'));
  return { device: id, secret, say: () => ({ device: id, prf: secret.slice() }) };
};
const outcome = async p =>
  p.then(
    () => 'done',
    e => e.code ?? e.constructor.name,
  );

test('a passkey opens what the passphrase opens, and nothing else does with it', async () => {
  let mine = (await readGardens(J)).mine;
  const g = await openMine(J, device(), mine, { passphrase: PASS });
  assert.deepEqual(mine.devices, [], 'none before it is asked for');
  const k = passkey(),
    k2 = passkey();
  await assert.rejects(g.addDevice(k.say(), 'x'), Unopened, 'an open garden is not enough');
  await assert.rejects(g.holdKey('pas la bonne phrase du tout'), Unopened);
  await g.holdKey(PASS);
  await g.addDevice(k.say(), 'Téléphone de Jules');
  await assert.rejects(g.addDevice(k2.say(), 'x'), Unopened, 'the passphrase is asked for each');
  mine = (await readGardens(J)).mine;
  assert.deepEqual(
    mine.devices.map(d => Object.keys(d)),
    [['id', 'wrap', 'name', 'created']],
  );
  assert.equal((await g.devices())[0].name, 'Téléphone de Jules');
  const open = await openMine(J, device(), mine, k.say());
  assert.deepEqual([...open.entries.keys()].sort(), [...g.entries.keys()].sort());
  // Another secret, another passkey's name, another garden: closed.
  await assert.rejects(openMine(J, device(), mine, { device: k.device, prf: random(32) }), Unopened);
  await assert.rejects(openMine(J, device(), mine, { device: k2.device, prf: k.secret.slice() }), Unopened);
  const moved = { ...mine, devices: [{ ...mine.devices[0], id: k2.device }] };
  await assert.rejects(openMine(J, device(), moved, { device: k2.device, prf: k.secret.slice() }), Unopened, 'an envelope moved');
  await assert.rejects(openMine(J, device(), mine, { device: k.device, prf: new Uint8Array(0) }), Unopened);
  // It can do what the owner does: change the garden, and take a device out.
  await open.save(null, 0, content(), []);
  await open.removeDevice(k.device);
  mine = (await readGardens(J)).mine;
  assert.deepEqual(mine.devices, []);
  await assert.rejects(openMine(J, device(), mine, k.say()), Unopened);
  // The key held is forgotten when the garden closes.
  await g.holdKey(PASS);
  g.close();
  await assert.rejects(g.addDevice(k.say(), 'x'), Unopened);
});

test('passkeys on the server: only with the token, encrypted, at most ten, and each to its own', async () => {
  const { mine } = await readGardens(J),
    g = await openMine(J, device(), mine, { passphrase: PASS }),
    k = passkey();
  await g.holdKey(PASS);
  await g.addDevice(k.say(), 'Un');
  const at = `/garden/${mine.id}/devices`,
    d = (await readGardens(J)).mine.devices[0],
    body = { id: passkey().device, gen: g.gen, wrap: d.wrap, name: d.name };
  for (const token of [undefined, b64(random(32))]) {
    assert.equal(await outcome(J.call('POST', at, body, token)), 'garden.locked');
    assert.equal(await outcome(J.call('DELETE', `${at}/${d.id}`, undefined, token)), 'garden.locked');
  }
  for (const who of ['sam', 'max']) {
    assert.equal(await outcome(wire(who).call('POST', at, body, b64(random(32)))), 'garden.notFound');
    assert.equal(await outcome(wire(who).call('DELETE', `${at}/${d.id}`, undefined, b64(random(32)))), 'garden.notFound');
  }
  let token;
  const spy = {
    ...J,
    call: (m, p, b, t) => {
      token = t ?? token;
      return J.call(m, p, b, t);
    },
  };
  const s = await openMine(spy, device(), (await readGardens(J)).mine, { passphrase: PASS });
  await s.removeDevice(passkey().device);
  watched = false;
  for (const wrong of [{ name: 'Mon téléphone' }, { wrap: b64(random(61)) }, { id: 'court' }, { id: 7 }, { label: 'x' }])
    assert.equal(await outcome(J.call('POST', at, { ...body, ...wrong }, token)), 'garden.bad', JSON.stringify(wrong));
  watched = true;
  assert.equal(await outcome(J.call('POST', at, { ...body, gen: g.gen + 1 }, token)), 'garden.changed');
  assert.equal(await outcome(J.call('POST', at, { ...body, id: d.id }, token)), 'garden.changed', 'none is written over');
  for (let i = 1; i < 10; i++) {
    await g.holdKey(PASS);
    await g.addDevice(passkey().say(), `Appareil ${i}`);
  }
  await g.holdKey(PASS);
  assert.equal(await outcome(g.addDevice(passkey().say(), 'De trop')), 'garden.devicesMax');
  for (const x of await g.devices()) await g.removeDevice(x.id);
  assert.deepEqual(app.sql('DB', 'SELECT id FROM dream_garden_keys'), []);
});

test('a garden closed while a passkey is turned on: what is sent still opens it', async () => {
  const g = await open(),
    k = passkey();
  await g.holdKey(PASS);
  const sent = g.addDevice(k.say(), 'Un');
  g.close();
  await sent;
  assert.ok((await openMine(J, device(), (await readGardens(J)).mine, k.say())).entries.size);
  await (await open()).removeDevice(k.device);
});

test('an answer lost while a passkey is turned on: it is there, once', async () => {
  const g = await openMine(J, device(), (await readGardens(J)).mine, { passphrase: PASS }),
    k = passkey();
  let lose = true;
  const lossy = {
    ...J,
    call: async (m, p, b, t) => {
      const r = await J.call(m, p, b, t);
      if (lose && p.endsWith('/devices')) {
        lose = false;
        throw new Error('no answer');
      }
      return r;
    },
  };
  const l = await openMine(lossy, device(), (await readGardens(J)).mine, { passphrase: PASS });
  await l.holdKey(PASS);
  await l.addDevice(k.say(), 'Un');
  assert.equal((await g.devices()).length, 1);
  await g.removeDevice(k.device);
});

test('what changes the keys, and the passkeys: the owner keeps theirs, the guest loses theirs with the access', async () => {
  const view = async () => (await readGardens(J)).mine,
    theirs = async () => (await readGardens(F)).others.find(o => o.id === g.id);
  const g = await openMine(J, device(), await view(), { passphrase: PASS }),
    kj = passkey(),
    kf = passkey(),
    kf2 = passkey();
  // A garden may be open to someone since an earlier test.
  if ((await view()).guest) await g.endAccess();
  let given = await g.invite('m-fanny');
  await g.holdKey(PASS);
  await g.addDevice(kj.say(), 'Jules');
  const file = await makeBackup(g);
  let f = await acceptInvite(F, device(), await theirs(), given, FANNY);
  await f.holdKey(FANNY);
  await f.addDevice(kf.say(), 'Fanny');
  assert.deepEqual([(await f.devices()).map(d => d.name), (await g.devices()).map(d => d.name)], [['Fanny'], ['Jules']]);
  f = await openTheirs(F, device(), await theirs(), kf.say());
  assert.equal(f.entries.size, g.entries.size);
  assert.equal(f.owner, false);
  // Neither takes out the other's, nor uses it.
  await f.removeDevice(kj.device);
  await g.removeDevice(kf.device);
  assert.deepEqual([(await f.devices()).length, (await g.devices()).length], [1, 1]);
  await assert.rejects(openMine(J, device(), await view(), kf.say()), Unopened);
  // Another passphrase: the passkeys stay, for both.
  const other = 'une autre phrase sous la pluie';
  await changeKeys(J, g.id, { passphrase: PASS }, { passphrase: other });
  await openMine(J, device(), await view(), kj.say());
  await changeKeys(J, g.id, { passphrase: other }, { passphrase: PASS });
  await changeGuestPassphrase(F, device(), await theirs(), FANNY, other);
  await openTheirs(F, device(), await theirs(), kf.say());
  // Not in the groups any more: nothing is given; back in them, as before.
  app.sql('PL', "UPDATE members SET active=0 WHERE id='m-fanny'");
  assert.equal(await theirs(), undefined);
  assert.equal(await outcome(f.removeDevice(kf.device)), 'garden.notFound');
  app.sql('PL', "UPDATE members SET active=1 WHERE id='m-fanny'");
  // Invited again: their passkeys go with their passphrase.
  given = await g.invite('m-fanny');
  assert.deepEqual(app.sql('DB', 'SELECT id FROM dream_garden_keys WHERE guest=1'), []);
  await f.holdKey(other).catch(() => {});
  assert.notEqual(await outcome(f.addDevice(kf2.say(), 'x')), 'done', 'nor can a page left open turn one on');
  f = await acceptInvite(F, device(), await theirs(), given, FANNY);
  await f.holdKey(FANNY);
  await f.addDevice(kf2.say(), 'Fanny');
  // One about to be turned on when the access ends does not outlive it.
  await f.holdKey(FANNY);
  const old = await theirs();
  await g.endAccess();
  assert.notEqual(await outcome(f.addDevice(passkey().say(), 'x')), 'done');
  assert.deepEqual(app.sql('DB', 'SELECT id FROM dream_garden_keys WHERE guest=1'), []);
  assert.notEqual(await outcome(openTheirs(F, device(), old, kf2.say())), 'done', 'even with an envelope kept from before');
  // The owner's opens the new data key, and a backup only opens with its passphrase or its code.
  assert.equal((await openMine(J, device(), await view(), kj.say())).entries.size, g.entries.size);
  await assert.rejects(openBackup(file, kj.say()), Unopened);
  assert.ok(!Buffer.from(await file.arrayBuffer()).includes(kj.device), 'and names no passkey');
  await restoreBackup(g, await openBackup(file, { passphrase: PASS }));
  await openMine(J, device(), await view(), kj.say());
  // Turned off and brought back, it opens as before; erased for good, its passkeys are too.
  await J.call('DELETE', `/garden/${g.id}`);
  await J.call('POST', `/garden/${g.id}/restore`, {});
  await openMine(J, device(), await view(), kj.say());
  await J.call('DELETE', `/garden/${g.id}`);
  app.sql('DB', `UPDATE dream_gardens SET deleted='2020-01-01T00:00:00.000Z' WHERE id='${g.id}'`);
  await readGardens(J);
  assert.deepEqual(app.sql('DB', 'SELECT id FROM dream_garden_keys'), []);
});

test('no word, passphrase or code ever went through the network or into the database', () => {
  const clear = [
    TITLE,
    'pluie',
    TEXT,
    'Version A',
    'Voir la mer',
    'étoiles',
    'Mes bulles',
    'Demain matin',
    'Eau froide',
    'exemple.test/lac',
    'héron',
    PASS,
    FANNY,
    code,
    code.replaceAll('-', ''),
    'Téléphone',
    ...prfs,
  ];
  const files = readdirSync(app.dir, { recursive: true, withFileTypes: true })
    .filter(f => f.isFile())
    .map(f => readFileSync(join(f.parentPath, f.name)));
  assert.ok(files.length > 1 && traffic.length > 100);
  assert.ok(prfs.length > 30);
  // The one made-up dream of the list is there, in clear: the search does find words.
  assert.ok(files.some(f => f.includes('Une randonnée')));
  assert.ok(traffic.some(t => t.includes('Une randonnée')));
  // A status is an ordinary word of the list too: only the garden's own requests must be without it.
  assert.ok(gardenTraffic.length > 100);
  assert.ok(!gardenTraffic.some(t => t.includes('someday')), 'a status on the network');
  for (const word of clear) {
    assert.ok(!traffic.some(t => t.includes(word)), `${word} on the network`);
    assert.ok(!files.some(f => f.includes(word)), `${word} in the database`);
  }
});
