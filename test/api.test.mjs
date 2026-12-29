// API tests: start the app with wrangler on throwaway local databases (Pissenlit's migrations/, and the shared database's
// real schema from descaps-common for the accounts, sessions and groups), then use it the way the browser does.
// The app runs as a local run (DEV=1) with no mail key: codes are not emailed but returned as devCode; OFFLINE=1 skips
// the breached-password check, so the tests need no network.
// Run: npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';

const PORT = 9191 + Math.floor(Math.random() * 100);
const BASE = `http://127.0.0.1:${PORT}`;
const DIR = mkdtempSync(join(tmpdir(), 'pissenlit-test-'));
let server;
const wrangler = (...args) => execFileSync('npx', ['wrangler', ...args, '--local', '--persist-to', DIR], { stdio: 'pipe' });
const hash = t => createHash('sha256').update(t).digest('hex');
const C = `'${new Date().toISOString()}'`;

before(async () => {
  wrangler('d1', 'migrations', 'apply', 'DB');
  wrangler('d1', 'execute', 'PL', '--file', 'node_modules/descaps-common/schema.sql');
  // Made-up people: Jules and Fanny are in the Tremblay group; Jules is also in another group; Sam is in none.
  // Addresses are confirmed (account_emails): membership goes through a confirmed address only.
  // Léa, Max and Zoé are in the Tremblay group too: Léa in its Gagnon sub-group, Max and Zoé in none (yet).
  // Léo's account is an old one made by a personal link: no address, tied to his member by account_id, which still
  // counts. Noé is tied by account_id to a member whose email is not his: that does not count.
  // Camille's address (the Tremblays have her as a member) is on no account yet: someone confirms it in a test below.
  const people = [
    ['jules', 'jules'],
    ['fan', 'fan'],
    ['sam', 'sam'],
    ['lea', 'lea'],
    ['max', 'max'],
    ['zoe', 'zoe'],
    ['noe', 'noe'],
  ];
  wrangler(
    'd1',
    'execute',
    'PL',
    '--command',
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',${C},'acc-jules'), ('AUTRE','Bureau',${C},NULL);
    INSERT INTO accounts (id,email,created) VALUES ${people.map(([a, e]) => `('acc-${a}','${e}@exemple.test',${C})`).join(', ')}, ('acc-leo',NULL,${C});
    INSERT INTO account_emails (email,account_id,confirmed) VALUES ${people.map(([a, e]) => `('${e}@exemple.test','acc-${a}',${C})`).join(', ')};
    INSERT INTO sessions (hash,account_id,created,seen,agent) VALUES ${[...people, ['leo']].map(([a]) => `('${hash('t-' + a)}','acc-${a}',${C},${C},NULL)`).join(', ')};
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test','acc-jules',1,1,0,${C}), ('m-fan','PG','Fanny','fan@exemple.test',NULL,0,1,0,${C}),
      ('m-ailleurs','AUTRE','Jules','jules@exemple.test',NULL,1,1,0,${C}), ('m-parti','PG','Sam','sam@exemple.test',NULL,0,0,0,${C}),
      ('m-lea','PG','Léa','lea@exemple.test',NULL,0,1,0,${C}), ('m-max','PG','Max','max@exemple.test',NULL,0,1,0,${C}),
      ('m-zoe','PG','Zoé','zoe@exemple.test',NULL,0,1,0,${C}), ('m-bob','AUTRE','Bob',NULL,NULL,0,1,0,${C}),
      ('m-leo','PG','Léo',NULL,'acc-leo',0,1,0,${C}), ('m-autre','PG','Noé','pas-noe@exemple.test','acc-noe',0,1,0,${C}),
      ('m-camille','PG','Camille','camille@exemple.test',NULL,0,1,0,${C});
    INSERT INTO families (id,group_id,name,pos) VALUES ('f-gagnon','PG','Les Gagnon',1), ('f-roy','PG','Les Roy',2), ('f-bureau','AUTRE','Équipe',1);
    INSERT INTO member_families (member_id,family_id) VALUES ('m-lea','f-gagnon'), ('m-jules','f-roy'), ('m-bob','f-bureau');`,
  );
  server = spawn(
    'npx',
    [
      'wrangler',
      'pages',
      'dev',
      'public',
      '--ip',
      '127.0.0.1',
      '--port',
      String(PORT),
      '--persist-to',
      DIR,
      '--binding',
      'DEV=1',
      '--binding',
      'OFFLINE=1',
      '--binding',
      'ACCOUNTS_SECRET=test-secret',
      '--show-interactive-dev-session=false',
    ],
    { stdio: 'ignore', detached: true },
  );
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(BASE + '/')).ok) return;
    } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('Test server did not start');
});
after(() => {
  try {
    process.kill(-server.pid);
  } catch {}
  rmSync(DIR, { recursive: true, force: true });
});

const JULES = 't-jules',
  FANNY = 't-fan',
  SAM = 't-sam',
  LEA = 't-lea',
  MAX = 't-max',
  NOE = 't-noe';
/** Changes Potluck's database while the app runs: someone joins or leaves a group or a family. */
const potluck = sql => wrangler('d1', 'execute', 'PL', '--command', sql);
const own = sql => JSON.parse(wrangler('d1', 'execute', 'DB', '--json', '--command', sql).toString())[0].results;
const group = id => ({ kind: 'group', id }),
  family = id => ({ kind: 'family', id }),
  person = id => ({ kind: 'member', id });
async function api(method, path, body, who, extra = {}) {
  const headers = { 'content-type': 'application/json', 'accept-language': 'fr', ...extra };
  if (who) headers.cookie = `pl_session=${who}`;
  const r = await fetch(BASE + '/api' + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
}
const ok = async (...args) => {
  const r = await api(...args);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const no = async (status, code, ...args) => {
  const r = await api(...args);
  assert.equal(r.status, status, JSON.stringify(r.body));
  assert.equal(r.body.code, code);
};
/** A photo's bytes, or its status, for someone. */
const photo = async (url, who) => fetch(BASE + url, { headers: who ? { cookie: `pl_session=${who}` } : {} });
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='), c =>
  c.charCodeAt(0),
);
const putPhoto = (path, who, bytes = PNG) =>
  fetch(BASE + '/api' + path, { method: 'PUT', headers: { cookie: `pl_session=${who}`, 'content-type': 'image/png' }, body: bytes });
const year = { kind: 'year', at: '2014' };
const D = {};
const titles = l => l.dreams.map(d => d.title).sort();
/** What someone sees of Jules's list: its titles, or null when they see none of it. */
async function seen(who) {
  const l = (await ok('GET', '/shared', null, who)).find(x => x.name === 'Jules');
  return l ? titles(await ok('GET', '/shared/' + l.id, null, who)) : null;
}

test('the session: nobody, then an account with its groups and its name', async () => {
  const none = await ok('GET', '/session');
  assert.equal(none.signedIn, false);
  assert.equal(none.enabled, true);
  const j = await ok('GET', '/session', null, JULES);
  assert.equal(j.name, 'Jules');
  assert.deepEqual(
    j.groups.map(g => g.id),
    ['AUTRE', 'PG'],
  );
});

test('nothing without an account', async () => {
  for (const [m, p] of [
    ['GET', '/list'],
    ['PUT', '/list'],
    ['PUT', '/list/link'],
    ['GET', '/list/as/link'],
    ['GET', '/share-options'],
    ['GET', '/bin'],
    ['GET', '/shared'],
    ['GET', '/shared/x'],
    ['POST', '/read'],
    ['POST', '/dreams'],
    ['PUT', '/dreams/x'],
    ['DELETE', '/dreams/x'],
    ['POST', '/dreams/x/restore'],
    ['POST', '/dreams/x/notes'],
    ['DELETE', '/dreams/x/notes/y'],
    ['GET', '/dreams/x/photos/x'],
    ['POST', '/photo', { url: 'https://exemple.ca/a.png' }],
    ['PUT', '/dreams/x/photo/dream'],
    ['DELETE', '/dreams/x/photos/x'],
  ])
    await no(401, 'account.loginRequired', m, p, m === 'POST' || m === 'PUT' ? {} : null);
});

test('a dream is checked and cleaned', async () => {
  await no(400, 'dream.titleRequired', 'POST', '/dreams', { title: ' ', category: 'object', since: year }, JULES);
  await no(404, 'category.notFound', 'POST', '/dreams', { title: 'X', category: 'nope', since: year }, JULES);
  await no(400, 'dream.badSince', 'POST', '/dreams', { title: 'X', category: 'object', since: { kind: 'day', at: '2024-02-30' } }, JULES);
  await no(400, 'link.badUrl', 'POST', '/dreams', { title: 'X', category: 'object', since: year, url: 'javascript:alert(1)' }, JULES);
  await no(400, 'dream.bad', 'POST', '/dreams', { title: 'X', category: 'object', since: year, status: 'done' }, JULES);
  const d = await ok(
    'POST',
    '/dreams',
    {
      title: '  Des bottes ',
      category: 'object',
      since: { kind: 'about', at: 2016 },
      url: 'exemple.ca/bottes',
      steps: [{ text: ' Choisir ', done: true }, { text: ' ' }],
      owner: 'acc-fan',
      id: 'mine',
      audience: 'list',
    },
    JULES,
  );
  assert.equal(d.title, 'Des bottes');
  assert.deepEqual(d.since, { kind: 'about', at: '2016' });
  assert.equal(d.url, 'https://exemple.ca/bottes');
  assert.deepEqual(d.steps, [{ text: 'Choisir', done: true }]);
  assert.notEqual(d.id, 'mine');
  const { updated, ...own } = d.own;
  assert.ok(updated <= new Date().toISOString());
  assert.deepEqual(own, { audience: 'list', inbox: false, shares: [], notes: [] });
  D.boots = d.id;
  const add = async (key, title, more) => {
    D[key] = (await ok('POST', '/dreams', { title, category: 'travel', since: year, audience: 'list', ...more }, JULES)).id;
  };
  await add('some', 'Pour Léa', { audience: 'some', shares: [family('f-gagnon')] });
  await add('private', 'Privé', { audience: 'private', shares: [group('PG')] });
  await add('inbox', 'À trier', { inbox: true });
  await add('childhood', 'Aurores', { since: { kind: 'childhood' } });
  const l = await ok('GET', '/list', null, JULES);
  assert.equal(l.dreams.length, 5);
  assert.equal(l.dreams[0].title, 'Aurores', 'the oldest first, childhood before any year');
  assert.equal(l.own.link, null);
});

test('since when may be left unsaid: sorted last, and changed either way', async () => {
  const add = async (title, since) => (await ok('POST', '/dreams', { title, category: 'joy', since }, LEA)).id;
  const id = await add('Sans date', { kind: 'unknown', at: '1990' });
  await add('Cette année', { kind: 'year', at: '2026' });
  await add('Petite', { kind: 'childhood' });
  const list = async () => (await ok('GET', '/list', null, LEA)).dreams;
  const since = async s => {
    assert.deepEqual((await ok('PUT', '/dreams/' + id, { since: s }, LEA)).since, { at: null, ...s });
    return (await list()).map(d => d.title);
  };
  assert.deepEqual((await list()).at(-1).since, { kind: 'unknown', at: null });
  assert.deepEqual(await since({ kind: 'year', at: '1950' }), ['Petite', 'Sans date', 'Cette année']);
  // The month of an « about », kept, and sorted within its year.
  assert.deepEqual(await since({ kind: 'about', at: '2025', month: 6 }), ['Petite', 'Sans date', 'Cette année']);
  assert.deepEqual((await ok('PUT', '/dreams/' + id, { why: 'Ailleurs' }, LEA)).since, { kind: 'about', at: '2025', month: 6 });
  await no(400, 'dream.badSince', 'PUT', '/dreams/' + id, { since: { kind: 'about', at: '2025', month: 13 } }, LEA);
  assert.deepEqual(await since({ kind: 'unknown' }), ['Petite', 'Cette année', 'Sans date']);
  // Another field changed alone leaves it as it is.
  assert.deepEqual((await ok('PUT', '/dreams/' + id, { why: 'Encore' }, LEA)).since, { kind: 'unknown', at: null });
});

test('nobody sees anything before it is shared; then each only what is for them', async () => {
  for (const who of [FANNY, SAM, MAX]) assert.equal(await seen(who), null);
  assert.deepEqual(await seen(LEA), ['Pour Léa'], 'a family chosen for one dream');
  await ok('PUT', '/list', { shares: [person('m-fan')] }, JULES);
  assert.deepEqual(await seen(FANNY), ['Aurores', 'Des bottes']);
  assert.deepEqual(await seen(LEA), ['Pour Léa']);
  assert.equal(await seen(MAX), null);
  await ok('PUT', '/list', { shares: [group('PG')] }, JULES);
  assert.deepEqual(await seen(MAX), ['Aurores', 'Des bottes']);
  assert.deepEqual(await seen(LEA), ['Aurores', 'Des bottes', 'Pour Léa']);
  assert.equal(await seen(SAM), null, 'an inactive member is not in the group');
  assert.equal((await ok('GET', '/shared', null, JULES)).length, 0, 'my own list is not among those shared with me');
});

test('a reader never gets the journal, nor who else sees the dream', async () => {
  const d = await ok('POST', `/dreams/${D.boots}/notes`, { text: 'Secret du journal' }, JULES);
  assert.equal(d.own.notes[0].text, 'Secret du journal');
  const id = (await ok('GET', '/shared', null, FANNY))[0].id;
  const r = await ok('GET', '/shared/' + id, null, FANNY);
  assert.ok(!JSON.stringify(r).includes('Secret du journal'));
  assert.ok(!('own' in r) && r.dreams.every(x => !('own' in x)));
  assert.ok(!JSON.stringify(r).includes('acc-'), 'no account id');
  await no(404, 'list.notFound', 'GET', '/shared/' + id, null, SAM);
});

test('only the owner changes anything, even a dream that is shared', async () => {
  const p = `/dreams/${D.boots}`;
  const note = (await ok('GET', '/list', null, JULES)).dreams.find(d => d.id === D.boots).own.notes[0].id;
  for (const [m, path, b] of [
    ['PUT', p, { title: 'Volé' }],
    ['DELETE', p],
    ['POST', p + '/restore', {}],
    ['POST', p + '/notes', { text: 'x' }],
    ['DELETE', `${p}/notes/${note}`],
    ['DELETE', p + '/photos/x'],
    ['PUT', p + '/photos', { order: [] }],
    ['PUT', p + '/photos/x', {}],
  ])
    await no(404, 'dream.notFound', m, path, b, FANNY);
  assert.equal((await putPhoto(p + '/photo/dream', FANNY)).status, 404);
  const mine = (await ok('GET', '/list', null, JULES)).dreams.find(d => d.id === D.boots);
  assert.equal(mine.title, 'Des bottes');
  assert.equal(mine.own.notes.length, 1);
  // A note of another dream is not reached through one's own.
  const f = await ok('POST', '/dreams', { title: 'À Fanny', category: 'joy', since: year }, FANNY);
  await ok('DELETE', `/dreams/${f.id}/notes/${note}`, null, FANNY);
  assert.equal((await ok('GET', '/list', null, JULES)).dreams.find(d => d.id === D.boots).own.notes.length, 1);
});

test('sharing only with my own groups', async () => {
  await no(403, 'share.notMine', 'PUT', '/list', { shares: [group('AUTRE')] }, FANNY);
  await no(403, 'share.notMine', 'PUT', '/list', { shares: [person('m-bob')] }, FANNY);
  await no(403, 'share.notMine', 'PUT', '/list', { shares: [family('f-bureau')] }, FANNY);
  await no(403, 'share.notMine', 'POST', '/dreams', { title: 'X', category: 'joy', since: year, shares: [group('AUTRE')] }, FANNY);
  await no(400, 'share.bad', 'PUT', '/list', { shares: [{ kind: 'world', id: 'x' }] }, FANNY);
  const o = await ok('GET', '/share-options', null, JULES);
  assert.deepEqual(
    o.map(g => g.name),
    ['Bureau', 'Famille Tremblay'],
  );
  assert.ok(!o[1].members.some(m => m.id === 'm-jules' || m.id === 'm-parti'), 'neither me nor someone inactive');
});

test('photos: seen by those who see the dream, and nobody else', async () => {
  const urls = {};
  for (const k of ['boots', 'some', 'private', 'inbox']) {
    const r = await putPhoto(`/dreams/${D[k]}/photo/dream`, JULES);
    assert.equal(r.status, 200);
    urls[k] = (await r.json()).photos[0].url;
  }
  const status = async (k, who) => (await photo(urls[k], who)).status;
  for (const k of Object.keys(urls)) {
    assert.equal(await status(k, JULES), 200);
    assert.equal(await status(k, SAM), 404);
    assert.equal(await status(k, null), 401);
  }
  assert.deepEqual(
    [await status('boots', FANNY), await status('some', FANNY), await status('private', FANNY), await status('inbox', FANNY)],
    [200, 404, 404, 404],
  );
  assert.equal(await status('some', LEA), 200);
  const r = await photo(urls.boots, FANNY);
  assert.equal(r.headers.get('content-type'), 'image/png');
  assert.match(r.headers.get('cache-control'), /^private/);
  assert.deepEqual(new Uint8Array(await r.arrayBuffer()), PNG);
  assert.equal((await putPhoto(`/dreams/${D.boots}/photo/dream`, JULES, new TextEncoder().encode('<svg onload=alert(1)>'))).status, 415);
  assert.equal((await putPhoto(`/dreams/${D.boots}/photo/dream`, JULES, new Uint8Array(2_000_000))).status, 413);
  assert.equal((await putPhoto(`/dreams/${D.boots}/photo/other`, JULES)).status, 404);
});

test('several photos: in the order chosen, with their credit, each on its own; only for the owner to change', async () => {
  const p = `/dreams/${D.boots}`;
  for (const k of ['boots', 'some', 'private', 'inbox'])
    D[k + 'Photo'] = (await ok('GET', '/list', null, JULES)).dreams.find(d => d.id === D[k]).photos[0].id;
  assert.equal((await putPhoto(p + '/photo/dream', JULES)).status, 200);
  const d = await (await putPhoto(p + '/photo/memory', JULES)).json();
  assert.deepEqual([d.photos.length, d.memoryPhotos.length], [2, 1]);
  const [a, b] = d.photos.map(x => x.id),
    m = d.memoryPhotos[0].id;
  const order = async o => (await ok('PUT', p + '/photos', { order: o }, JULES)).photos.map(x => x.id);
  assert.deepEqual(await order([b, a]), [b, a]);
  assert.deepEqual(await order([a]), [a, b], 'one left out stays, after the others');
  assert.deepEqual(await order([b, D.privatePhoto, 'nope']), [b, a], "another dream's is not moved here");
  assert.deepEqual(await order([a, b]), [a, b]);
  await no(400, 'dream.bad', 'PUT', p + '/photos', { order: 'x' }, JULES);
  const credit = { author: ' Ana Ruiz ', license: 'CC BY 4.0', source: 'exemple.ca/photo' };
  const c = (await ok('PUT', `${p}/photos/${a}`, credit, JULES)).photos[0];
  assert.deepEqual([c.id, c.author, c.license, c.source], [a, 'Ana Ruiz', 'CC BY 4.0', 'https://exemple.ca/photo']);
  await no(400, 'link.badUrl', 'PUT', `${p}/photos/${a}`, { source: 'javascript:alert(1)' }, JULES);
  await no(404, 'photo.none', 'PUT', `${p}/photos/${D.privatePhoto}`, credit, JULES);
  // Fanny sees the dream, its photos and their credit, and changes none of it.
  const l = (await ok('GET', '/shared', null, FANNY))[0].id,
    seenBy = (await ok('GET', '/shared/' + l, null, FANNY)).dreams.find(x => x.id === D.boots);
  assert.deepEqual([seenBy.photos[0].author, seenBy.photos.length, seenBy.memoryPhotos.length], ['Ana Ruiz', 2, 1]);
  for (const x of [a, b, m]) {
    assert.equal((await photo(`/api${p}/photos/${x}`, FANNY)).status, 200);
    assert.equal((await photo(`/api${p}/photos/${x}`, SAM)).status, 404);
    assert.equal((await photo(`/api${p}/photos/${x}`)).status, 401);
    await no(404, 'dream.notFound', 'DELETE', `${p}/photos/${x}`, null, FANNY);
    await no(404, 'dream.notFound', 'PUT', `${p}/photos/${x}`, credit, FANNY);
  }
  await no(404, 'dream.notFound', 'PUT', p + '/photos', { order: [b, a] }, FANNY);
  assert.equal((await putPhoto(p + '/photo/dream', FANNY)).status, 404);
  assert.equal((await photo(`/api${p}/photos/${D.privatePhoto}`, FANNY)).status, 404, 'a private one, asked for through a dream one sees');
});

test('twelve photos at most, of a dream as of its memory, even when sent at once', async () => {
  const { id } = await ok('POST', '/dreams', { title: 'Album', category: 'joy', since: year }, NOE);
  const all = await Promise.all(Array.from({ length: 15 }, () => putPhoto(`/dreams/${id}/photo/dream`, NOE)));
  assert.deepEqual(all.map(r => r.status).sort(), [...Array(12).fill(200), 400, 400, 400]);
  const refused = await putPhoto(`/dreams/${id}/photo/dream`, NOE);
  assert.equal((await refused.json()).code, 'photo.tooMany');
  const d = await (await putPhoto(`/dreams/${id}/photo/memory`, NOE)).json();
  assert.deepEqual([d.photos.length, d.memoryPhotos.length, new Set(d.photos.map(p => p.id)).size], [12, 1, 12]);
  const less = await ok('DELETE', `/dreams/${id}/photos/${d.photos[3].id}`, null, NOE);
  assert.deepEqual(
    less.photos.map(p => p.id),
    d.photos.filter((_, i) => i !== 3).map(p => p.id),
  );
  assert.equal((await photo(d.photos[3].url, NOE)).status, 404);
  await no(404, 'photo.none', 'DELETE', `/dreams/${id}/photos/${d.photos[3].id}`, null, NOE);
  await ok('DELETE', '/dreams/' + id, null, NOE);
});

test('photos stop at the room there is, for one account and for all', async () => {
  const { id } = await ok('POST', '/dreams', { title: 'Lourd', category: 'joy', since: year }, NOE);
  const heavy = (dream, bytes) =>
    wrangler(
      'd1',
      'execute',
      'DB',
      '--command',
      `INSERT OR REPLACE INTO dream_images (id,dream_id,kind,pos,type,bytes,data) VALUES ('heavy','${dream}','memory',0,'image/png',${bytes},x'00')`,
    );
  const code = async () => (await (await putPhoto(`/dreams/${id}/photo/dream`, NOE)).json()).code;
  heavy(id, 59_999_990);
  assert.equal(await code(), 'photo.full');
  heavy(D.private, 299_999_990);
  assert.equal(await code(), 'photo.noRoom');
  wrangler('d1', 'execute', 'DB', '--command', "DELETE FROM dream_images WHERE id='heavy'");
  assert.equal(await code(), undefined);
  await ok('DELETE', '/dreams/' + id, null, NOE);
});

test('what the code from before writes in dream_photos follows in dream_images', async () => {
  const { id } = await ok('POST', '/dreams', { title: 'Avant', category: 'joy', since: year }, NOE);
  const of = () => own(`SELECT kind, type, bytes, hex(data) data FROM dream_images WHERE dream_id='${id}'`);
  const old = sql => wrangler('d1', 'execute', 'DB', '--command', sql);
  const save = data => `INSERT INTO dream_photos (dream_id, kind, type, data) VALUES ('${id}','dream','image/png',x'${data}')
      ON CONFLICT (dream_id, kind) DO UPDATE SET type=excluded.type, data=excluded.data`;
  old(save('AA'));
  assert.deepEqual(of(), [{ kind: 'dream', type: 'image/png', bytes: 1, data: 'AA' }]);
  old(save('BBCC'));
  assert.deepEqual(of(), [{ kind: 'dream', type: 'image/png', bytes: 2, data: 'BBCC' }]);
  old(`DELETE FROM dream_photos WHERE dream_id='${id}'`);
  assert.deepEqual(of(), []);
  // One removed here is removed from there too.
  old(save('AA'));
  await ok('DELETE', `/dreams/${id}/photos/${id}-dream`, null, NOE);
  assert.deepEqual(own(`SELECT COUNT(*) n FROM dream_photos WHERE dream_id='${id}'`), [{ n: 0 }]);
  await ok('DELETE', '/dreams/' + id, null, NOE);
});

test('the secret link: what follows the list only, without an account, until it is ended', async () => {
  const { link } = await ok('PUT', '/list/link', { on: true }, JULES);
  assert.ok(link.length >= 32);
  const l = await ok('GET', '/link/' + link);
  assert.deepEqual(titles(l), ['Aurores', 'Des bottes']);
  assert.ok(!JSON.stringify(l).includes('Secret du journal') && !('own' in l) && l.dreams.every(d => !('own' in d)));
  const boots = l.dreams.find(d => d.title === 'Des bottes');
  assert.deepEqual(
    boots.photos.map(p => [p.author, p.license, p.source]),
    [
      ['Ana Ruiz', 'CC BY 4.0', 'https://exemple.ca/photo'],
      [null, null, null],
    ],
    'the credits come with the photos',
  );
  for (const p of [...boots.photos, ...boots.memoryPhotos]) {
    assert.ok(p.url.startsWith('/api/link/'));
    assert.equal((await photo(p.url)).status, 200);
  }
  assert.equal(boots.memoryPhotos.length, 1);
  // Someone who guesses the id of a photo the link does not show: neither at its dream, nor through one it shows.
  for (const k of ['some', 'private', 'inbox']) {
    const id = D[k + 'Photo'];
    for (const dream of [D[k], D.boots]) assert.equal((await photo(`/api/link/${link}/dreams/${dream}/photos/${id}`)).status, 404, k);
  }
  const again = (await ok('PUT', '/list/link', { on: true }, JULES)).link;
  assert.notEqual(again, link);
  await no(404, 'list.noLink', 'GET', '/link/' + link);
  await ok('PUT', '/list/link', { on: false }, JULES);
  await no(404, 'list.noLink', 'GET', '/link/' + again);
  assert.equal((await photo(boots.photos[0].url.replace(link, again))).status, 404);
  assert.equal((await photo(boots.photos[0].url)).status, 404);
  for (const t of ['null', 'NULL', '%00']) assert.equal((await api('GET', '/link/' + t)).status, 404);
});

test('« See as… » shows exactly what that person gets', async () => {
  await ok('PUT', '/list/link', { on: true }, JULES);
  for (const [m, who] of [
    ['m-fan', FANNY],
    ['m-lea', LEA],
    ['m-max', MAX],
  ])
    assert.deepEqual(titles(await ok('GET', '/list/as/' + m, null, JULES)), await seen(who), m);
  assert.deepEqual(titles(await ok('GET', '/list/as/link', null, JULES)), ['Aurores', 'Des bottes']);
  assert.deepEqual(titles(await ok('GET', '/list/as/m-bob', null, JULES)), [], 'someone of another group of mine');
  // A category that holds only private dreams, or one still to sort, says nothing of itself.
  const quiet = [];
  for (const more of [{ category: 'career' }, { category: 'legacy', inbox: true, audience: 'list' }])
    quiet.push((await ok('POST', '/dreams', { title: 'Discret', since: year, ...more }, JULES)).id);
  const { link } = (await ok('GET', '/list', null, JULES)).own;
  for (const l of [
    await ok('GET', '/link/' + link),
    await ok('GET', '/list/as/link', null, JULES),
    await ok('GET', '/list/as/m-fan', null, JULES),
  ]) {
    assert.ok(!('own' in l), 'nor which are hidden');
    assert.ok(!/career|legacy|Discret/.test(JSON.stringify(l)));
  }
  for (const id of quiet) wrangler('d1', 'execute', 'DB', '--command', `DELETE FROM dreams WHERE id='${id}'`);
  await no(404, 'share.bad', 'GET', '/list/as/m-bob', null, FANNY);
  await no(404, 'share.bad', 'GET', '/list/as/m-parti', null, JULES);
  await ok('PUT', '/list/link', { on: false }, JULES);
});

test('leaving a group or a sub-group ends the access; joining opens it', async () => {
  potluck(
    "UPDATE members SET active=0 WHERE id='m-max'; DELETE FROM member_families WHERE member_id='m-lea'; INSERT INTO member_families (member_id,family_id) VALUES ('m-fan','f-gagnon')",
  );
  assert.equal(await seen(MAX), null);
  assert.deepEqual(await seen(LEA), ['Aurores', 'Des bottes']);
  assert.deepEqual(await seen(FANNY), ['Aurores', 'Des bottes', 'Pour Léa']);
  potluck("UPDATE members SET active=1 WHERE id='m-max'");
});

test('changing one thing leaves the rest; a dream done needs its day', async () => {
  const p = `/dreams/${D.boots}`;
  const d = await ok('PUT', p, { status: 'done', doneOn: '2026-05-31', thanks: 'Noa', memory: 'Enfin' }, JULES);
  assert.equal(d.title, 'Des bottes');
  assert.equal(d.doneOn, '2026-05-31');
  assert.deepEqual(d.steps, [{ text: 'Choisir', done: true }]);
  assert.equal(d.own.notes.length, 1);
  await no(400, 'dream.bad', 'PUT', p, { status: 'done' }, JULES);
  await ok('PUT', p, { audience: 'private' }, JULES);
  assert.deepEqual(await seen(FANNY), ['Aurores', 'Pour Léa']);
  await ok('PUT', p, { audience: 'list' }, JULES);
});

test('a new dream is private unless it says otherwise; private ones are made visible by choice, several at once', async () => {
  const add = async (title, more) => ok('POST', '/dreams', { title, category: 'joy', since: year, ...more }, JULES);
  const before = await seen(FANNY),
    a = await add('Défaut A'),
    b = await add('Défaut B', { shares: [group('PG')] }),
    find = await add('Trouvaille', { inbox: true });
  for (const d of [a, b, find]) assert.equal(d.own.audience, 'private');
  assert.deepEqual(await seen(FANNY), before);
  assert.equal((await ok('PUT', '/dreams/' + find.id, { inbox: false }, JULES)).own.audience, 'private', 'planted from « to sort » too');
  const some = (await ok('GET', '/list', null, JULES)).dreams.find(d => d.own.audience === 'some'),
    ids = [a.id, b.id, some.id, 'nope'];
  assert.deepEqual(await ok('PUT', '/list/open', { ids }, FANNY), { opened: 0 }, "nobody opens someone else's");
  assert.deepEqual(await ok('PUT', '/list/open', { ids: [] }, JULES), { opened: 0 });
  assert.deepEqual(await seen(FANNY), before);
  assert.deepEqual(await ok('PUT', '/list/open', { ids }, JULES), { opened: 2 }, 'one kept for certain people stays so');
  assert.deepEqual(await seen(FANNY), [...before, 'Défaut A', 'Défaut B'].sort());
  await no(400, 'dream.bad', 'PUT', '/list/open', { ids: 'all' }, JULES);
  await no(401, 'account.loginRequired', 'PUT', '/list/open', { ids });
  for (const d of [a, b, find]) {
    await ok('DELETE', '/dreams/' + d.id, null, JULES);
    wrangler('d1', 'execute', 'DB', '--command', `DELETE FROM dreams WHERE id='${d.id}'`);
  }
});

test('the bin: out of sight, brought back whole, erased after 30 days', async () => {
  const p = `/dreams/${D.boots}`;
  await ok('DELETE', p, null, JULES);
  assert.deepEqual(await seen(FANNY), ['Aurores', 'Pour Léa']);
  assert.equal((await photo(`/api${p}/photos/${D.bootsPhoto}`, FANNY)).status, 404);
  assert.deepEqual(
    (await ok('GET', '/bin', null, JULES)).map(d => d.title),
    ['Des bottes'],
  );
  assert.deepEqual(await ok('GET', '/bin', null, FANNY), []);
  await no(404, 'dream.notFound', 'PUT', p, { title: 'X' }, JULES);
  const back = await ok('POST', p + '/restore', {}, JULES);
  assert.equal(back.own.notes[0].text, 'Secret du journal');
  assert.equal(back.photos.length, 2);
  assert.equal(back.memoryPhotos.length, 1);
  await ok('DELETE', p, null, JULES);
  wrangler('d1', 'execute', 'DB', '--command', `UPDATE dreams SET deleted='2020-01-01T00:00:00.000Z' WHERE id='${D.boots}'`);
  await ok('GET', '/list', null, FANNY);
  assert.equal((await ok('GET', '/bin', null, JULES)).length, 1, "someone else's visit erases nothing of mine");
  await ok('GET', '/list', null, JULES);
  assert.deepEqual(await ok('GET', '/bin', null, JULES), []);
  assert.deepEqual(
    own(
      `SELECT (SELECT COUNT(*) FROM dream_notes WHERE dream_id='${D.boots}') n, (SELECT COUNT(*) FROM dream_images WHERE dream_id='${D.boots}') p`,
    ),
    [{ n: 0, p: 0 }],
  );
});

test('erased for good and at once, but only as it was read', async () => {
  const make = async more =>
      (await ok('POST', '/dreams', { title: 'Sauter dans les flaques', category: 'joy', since: year, ...more }, JULES)).id,
    read = async id => (await ok('GET', '/list', null, JULES)).dreams.find(d => d.id === id),
    asRead = d => ({ updated: d.own.updated, notes: d.own.notes.map(n => n.id), photos: d.photos.map(p => p.id) }),
    erase = (id, b, who = JULES) => ['POST', `/dreams/${id}/erase`, b, who];
  // Made with its journal and its age, as one that comes out of the garden.
  const id = await make({
      created: '2020-05-06T07:08:09.000Z',
      notes: [{ text: 'Des bottes', created: '2021-01-01T00:00:00.000Z' }, { text: ' ' }],
    }),
    first = await read(id);
  assert.equal(first.created, '2020-05-06T07:08:09.000Z');
  assert.deepEqual(
    first.own.notes.map(n => [n.text, n.created]),
    [['Des bottes', '2021-01-01T00:00:00.000Z']],
  );
  await no(404, 'dream.notFound', ...erase(id, asRead(first), FANNY));
  await no(400, 'dream.bad', ...erase(id, { ...asRead(first), notes: 'x' }));
  // A note, then a word changed since: nothing goes.
  await ok('POST', `/dreams/${id}/notes`, { text: 'Encore' }, JULES);
  await no(409, 'dream.changed', ...erase(id, asRead(first)));
  const second = await read(id);
  await new Promise(r => setTimeout(r, 5));
  await ok('PUT', `/dreams/${id}`, { why: 'Pour rire' }, JULES);
  await no(409, 'dream.changed', ...erase(id, asRead(second)));
  // Whose photo it is, too.
  const [photo] = (await (await putPhoto(`/dreams/${id}/photo/dream`, JULES)).json()).photos,
    third = await read(id);
  await new Promise(r => setTimeout(r, 5));
  await ok('PUT', `/dreams/${id}/photos/${photo.id}`, { author: 'Ana' }, JULES);
  await no(409, 'dream.changed', ...erase(id, asRead(third)));
  const last = await read(id);
  assert.deepEqual([last.why, last.own.notes.length], ['Pour rire', 2]);
  await ok(...erase(id, asRead(last)));
  assert.equal(await read(id), undefined);
  assert.ok(!(await ok('GET', '/bin', null, JULES)).some(d => d.id === id), 'not in the bin either');
  await no(404, 'dream.notFound', 'POST', `/dreams/${id}/restore`, {}, JULES);
});

test('the categories left out', async () => {
  await ok('PUT', '/list', { hidden: ['career', 'nope', 'give'] }, JULES);
  const l = await ok('GET', '/list', null, JULES);
  assert.deepEqual(l.own.hidden, ['give', 'career']);
  assert.equal(l.own.shares.length, 1, 'the shares are left as they were');
});

test('reading a page: refused addresses, a site that does not answer', async () => {
  await no(400, 'link.badUrl', 'POST', '/read', { url: 'rien' }, JULES);
  await no(400, 'link.badUrl', 'POST', '/read', { url: 'file:///etc/passwd' }, JULES);
  await no(400, 'link.badUrl', 'POST', '/read', { url: 'http://localhost/x' }, JULES);
  const s = createServer((q, r) => {
    if (q.url === '/no') {
      r.writeHead(403).end();
      return;
    }
    r.setHeader('content-type', 'text/html; charset=utf-8');
    r.end(
      '<title>x</title><meta content="Un v&eacute;lo de voyage | La boutique" property="og:title"><meta property="og:site_name" content="La boutique"><meta property="og:image" content="/velo.jpg">',
    );
  });
  await new Promise(r => s.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${s.address().port}`;
  const page = await ok('POST', '/read', { url: at + '/velo' }, JULES);
  assert.equal(page.title, 'Un vélo de voyage');
  assert.equal(page.image, at + '/velo.jpg');
  assert.equal(page.category, 'object');
  assert.equal(page.blocked, false);
  s.close();
  const none = await ok('POST', '/read', { url: 'http://127.0.0.1:1/voyages/kayak-parmi-les-icebergs.html' }, JULES);
  assert.equal(none.blocked, true);
  assert.equal(none.title, 'Kayak parmi les icebergs');
  assert.equal(none.category, 'adventure');
});

test('unknown addresses and broken requests', async () => {
  await no(404, 'request.notFound', 'GET', '/nope', null, JULES);
  const r = await fetch(BASE + '/api/dreams', { method: 'POST', headers: { cookie: `pl_session=${JULES}` }, body: '{' });
  assert.equal(r.status, 400);
  assert.equal((await api('GET', '/dreams/%/photos/x', null, JULES)).status, 404);
});

test('passkeys: the app’s router lets their routes through, signing in without a session and adding only with one', async () => {
  // Passkeys work on localhost, not on an IP address.
  const post = (path, body = {}) =>
    fetch(BASE.replace('127.0.0.1', 'localhost') + '/api/' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  const start = await post('auth/passkey-start');
  assert.equal(start.status, 200);
  const asked = await start.json();
  assert.deepEqual([asked.rpId, asked.allowCredentials, asked.userVerification], ['localhost', [], 'required']);
  assert.equal((await post('auth/passkey', { response: {} })).status, 400);
  assert.equal((await post('account/passkeys/options')).status, 401);
});
