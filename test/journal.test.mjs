// The journal shared, through the API: private until its owner says otherwise, share by share and note by note, and what each
// person then reads. Run: npm test
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { startApp } from './server.mjs';
import { UNKNOWN } from '../shared/dream.ts';

let app;
before(async () => {
  // Jules's groups: the Tremblays (Fanny, Léa and Max; Léa and Max are the Gagnons) and the Office (Léa again, and Bob).
  app = await startApp(
    ['jules', 'fanny', 'lea', 'max', 'sam'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules'), ('BU','Bureau',$NOW,'acc-jules'), ('XX','Ailleurs',$NOW,'acc-sam');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW),
      ('m-lea','PG','Léa','lea@exemple.test',NULL,0,1,0,$NOW), ('m-max','PG','Max','max@exemple.test',NULL,0,1,0,$NOW),
      ('b-jules','BU','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('b-lea','BU','Léa','lea@exemple.test',NULL,0,1,0,$NOW),
      ('x-sam','XX','Sam','sam@exemple.test',NULL,1,1,0,$NOW);
    INSERT INTO families (id,group_id,name,pos) VALUES ('f-gagnon','PG','Les Gagnon',1);
    INSERT INTO member_families (member_id,family_id) VALUES ('m-lea','f-gagnon'), ('m-max','f-gagnon');`,
  );
});
after(() => app?.stop());

async function api(method, path, body, who = 'jules') {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { 'accept-language': 'fr', ...(who ? { cookie: `pl_session=t-${who}` } : {}) },
    body: body && JSON.stringify(body),
  });
  return { status: r.status, body: await r.json() };
}
const ok = async (...a) => {
  const r = await api(...a);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  return r.body;
};
const G = { kind: 'group', id: 'PG' },
  GAGNON = { kind: 'family', id: 'f-gagnon' },
  FANNY = { kind: 'member', id: 'm-fanny' },
  LEA = { kind: 'member', id: 'm-lea' },
  LEA2 = { kind: 'member', id: 'b-lea' };
const next = { notes: [] };
/** Shares the list: [target, journal] each. */
const share = (...l) => ok('PUT', '/list', { shares: l.map(([t, journal]) => ({ ...t, journal })) });
const mine = async id => (await ok('GET', '/list')).dreams.find(d => d.id === id);
let n = 0;
const plant = async (more = {}) =>
  (await ok('POST', '/dreams', { title: `Rêve ${++n}`, category: 'joy', since: UNKNOWN, audience: 'list', ...more })).id;
const note = async (id, text, more = {}) =>
  (await ok('POST', `/dreams/${id}/notes`, { text, ...more })).own.notes.find(x => x.text === text).id;
/** The notes of a dream that someone reads, with their own session and by « See as… », which must agree; null: not the dream. */
const AS = { fanny: 'm-fanny', lea: 'm-lea', max: 'm-max' };
async function reads(who, id) {
  const l = (await ok('GET', '/shared', null, who)).find(x => x.name === 'Jules'),
    d = l && (await ok('GET', '/shared/' + l.id, null, who)).dreams.find(x => x.id === id),
    as = (await ok('GET', '/list/as/' + AS[who])).dreams.find(x => x.id === id);
  assert.deepEqual(as?.journal, d?.journal, '« See as… » is exact');
  assert.ok(!d || !('own' in d));
  return d ? (d.journal ?? []).map(x => x.text).sort() : null;
}

test('the migration only adds: shares and notes from before stay private', () => {
  const db = new DatabaseSync(':memory:'),
    run = f => db.exec(readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8'));
  for (const f of ['0001_initial', '0002_since_unknown', '0003_images', '0005_categories', '0008_follow_list']) run(f + '.sql');
  db.exec(`INSERT INTO dreams (id,owner,title,category,since_kind,created,updated) VALUES ('d','o','t','joy','year','','');
    INSERT INTO dream_shares (owner,dream_id,kind,target,group_id) VALUES ('o','','member','m','g');
    INSERT INTO dream_notes VALUES ('n','d','mot','2025');`);
  run('0009_share_journal.sql');
  const one = q => ({ ...db.prepare(q).get() });
  assert.deepEqual(one('SELECT * FROM dream_shares'), { owner: 'o', dream_id: '', kind: 'member', target: 'm', group_id: 'g', journal: 0 });
  assert.deepEqual(one('SELECT * FROM dream_notes'), { id: 'n', dream_id: 'd', text: 'mot', created: '2025', alone: 0 });
  assert.equal(one('SELECT COUNT(*) c FROM dream_note_readers').c, 0);
  // The code from before still writes, until the new one is online.
  db.exec(`INSERT INTO dream_shares (owner,dream_id,kind,target,group_id) VALUES ('o','d','member','m','g');
    INSERT INTO dream_notes (id,dream_id,text,created) VALUES ('n2','d','mot','2025')`);
  assert.equal(one("SELECT journal FROM dream_shares WHERE dream_id='d'").journal, 0);
});

test('off at first; turned on for the notes to come, those already there stay private', async () => {
  await share([FANNY], [LEA]);
  const id = await plant();
  await note(id, 'avant');
  assert.deepEqual(await reads('fanny', id), []);
  await share([FANNY, next], [LEA]);
  assert.deepEqual(await reads('fanny', id), []);
  await note(id, 'après', { readers: ['m-fanny'] });
  assert.deepEqual(await reads('fanny', id), ['après']);
  assert.deepEqual(await reads('lea', id), [], 'each share has its own choice');
  const notes = (await mine(id)).own.notes;
  assert.deepEqual(
    notes.map(x => [x.text, x.alone, x.readers]),
    [
      ['après', false, ['m-fanny']],
      ['avant', false, []],
    ],
  );
});

test('turned on with those already written: the ones chosen, of dreams that this share shows, and never one kept apart', async () => {
  await share([FANNY]);
  const a = await plant(),
    hidden = await plant({ audience: 'private' }),
    sort = await plant({ inbox: true }),
    some = await plant({ audience: 'some', shares: [FANNY] });
  const ids = [await note(a, 'un'), await note(a, 'gardée', { alone: true })];
  await note(a, 'pas choisie');
  for (const d of [hidden, sort, some]) ids.push(await note(d, 'ailleurs'));
  await share([FANNY, { notes: ids }]);
  assert.deepEqual(await reads('fanny', a), ['un']);
  assert.deepEqual(await reads('fanny', some), [], 'a dream kept for certain people has its own choice');
  // Made visible since: what was written while it was private stays so.
  await ok('PUT', '/list/open', { ids: [hidden] });
  await ok('PUT', '/dreams/' + sort, { inbox: false });
  assert.deepEqual([await reads('fanny', hidden), await reads('fanny', sort)], [[], []]);
});

test('turned off: cut at once, and turned on again it brings nothing back', async () => {
  await share([FANNY, next]);
  const id = await plant();
  await note(id, 'lue', { readers: ['m-fanny'] });
  assert.deepEqual(await reads('fanny', id), ['lue']);
  await share([FANNY]);
  assert.deepEqual(await reads('fanny', id), []);
  await share([FANNY, 'keep']);
  assert.deepEqual(await reads('fanny', id), [], '« keep », from a late page, never turns it on');
  await share([FANNY, next]);
  assert.deepEqual(await reads('fanny', id), []);
  // Kept as it is, it goes on; no longer shared at all, neither is the dream.
  await note(id, 'encore', { readers: ['m-fanny'] });
  await share([FANNY, 'keep'], [LEA]);
  assert.deepEqual(await reads('fanny', id), ['encore']);
  await share([LEA]);
  assert.equal(await reads('fanny', id), null);
  await share([FANNY, 'keep']);
  assert.deepEqual(await reads('fanny', id), []);
});

test('a page from before says nothing of the journal: all of it is private', async () => {
  await share([FANNY, next]);
  const id = await plant();
  await note(id, 'sans rien dire');
  assert.deepEqual(await reads('fanny', id), []);
  await note(id, 'dite', { readers: ['m-fanny'] });
  assert.deepEqual(await reads('fanny', id), ['dite']);
  await ok('PUT', '/list', { hidden: [] });
  assert.deepEqual(await reads('fanny', id), ['dite'], 'another change leaves it');
  await ok('PUT', '/list', { shares: [FANNY] });
  assert.deepEqual(await reads('fanny', id), []);
});

test('several shares that reach the same person: one that gives the journal is enough', async () => {
  const id = await plant();
  await share([GAGNON, next], [LEA]);
  await note(id, 'aux Gagnon', { readers: ['f-gagnon'] });
  assert.deepEqual([await reads('lea', id), await reads('max', id), await reads('fanny', id)], [['aux Gagnon'], ['aux Gagnon'], null]);
  await share([GAGNON], [LEA], [LEA2, next]);
  assert.deepEqual(await reads('lea', id), []);
  await note(id, 'par le Bureau', { readers: ['b-lea'] });
  assert.deepEqual([await reads('lea', id), await reads('max', id)], [['par le Bureau'], []]);
  // By the group, whoever leaves it loses it.
  await share([G, next]);
  await note(id, 'à tous', { readers: ['PG'] });
  assert.deepEqual(await reads('max', id), ['à tous']);
  app.sql('PL', "UPDATE members SET active=0 WHERE id='m-max'");
  assert.ok(!(await ok('GET', '/shared', null, 'max')).length);
  app.sql('PL', "UPDATE members SET active=1 WHERE id='m-max'");
});

test('a note goes to those its owner was told of, and no other; kept apart or shown, one by one', async () => {
  await share([FANNY, next], [LEA, next]);
  const id = await plant();
  // Léa's was turned on from another device: the page only said Fanny.
  const one = await note(id, 'pour Fanny', { readers: ['m-fanny', 'm-max', 'PG'] });
  assert.deepEqual([await reads('fanny', id), await reads('lea', id)], [['pour Fanny'], []]);
  await note(id, 'pour moi', { alone: true, readers: ['m-fanny'] });
  assert.deepEqual(await reads('fanny', id), ['pour Fanny']);
  const at = `/dreams/${id}/notes/${one}`;
  await ok('PUT', at, { alone: true });
  assert.deepEqual(await reads('fanny', id), []);
  await ok('PUT', at, { alone: false });
  assert.deepEqual(await reads('fanny', id), []);
  await ok('PUT', at, { alone: false, readers: ['m-lea'] });
  assert.deepEqual([await reads('fanny', id), await reads('lea', id)], [[], ['pour Fanny']]);
  for (const bad of [{}, { alone: 1 }, { alone: false, readers: 'm-lea' }]) assert.equal((await api('PUT', at, bad)).status, 400);
});

test('one dream for certain people: its own choice, and the list’s is not used', async () => {
  await share([LEA, next]);
  const id = await plant({ audience: 'some', shares: [{ ...FANNY, journal: next }, LEA] });
  await note(id, 'à Fanny', { readers: ['m-fanny', 'm-lea'] });
  assert.deepEqual([await reads('fanny', id), await reads('lea', id)], [['à Fanny'], []]);
  // Like the list again: what was written for Fanny is not Léa's.
  await ok('PUT', '/dreams/' + id, { audience: 'list', shares: [] });
  assert.deepEqual([await reads('fanny', id), await reads('lea', id)], [null, []]);
  await note(id, 'à Léa', { readers: ['m-lea'] });
  assert.deepEqual(await reads('lea', id), ['à Léa']);
  // Private, then back: nobody, then those who had it.
  await ok('PUT', '/dreams/' + id, { audience: 'private' });
  assert.equal(await reads('lea', id), null);
  await note(id, 'en privé', { readers: ['m-lea'] });
  await ok('PUT', '/dreams/' + id, { audience: 'list' });
  assert.deepEqual(await reads('lea', id), ['à Léa']);
  const old = (await mine(id)).own.notes.map(x => x.id);
  await ok('PUT', '/dreams/' + id, { audience: 'some', shares: [{ ...FANNY, journal: { notes: old } }] });
  assert.deepEqual(await reads('fanny', id), ['en privé', 'à Fanny', 'à Léa'].sort());
});

test('never by the secret link, nor for a dream private, to sort or in the bin; its journal is erased with it', async () => {
  await share([FANNY, next]);
  const id = await plant();
  await note(id, 'Mot du journal', { readers: ['m-fanny'] });
  const { link } = await ok('PUT', '/list/link', { on: true });
  for (const l of [await ok('GET', '/link/' + link, null, null), await ok('GET', '/list/as/link')]) {
    assert.ok(l.dreams.some(d => d.id === id));
    assert.ok(!JSON.stringify(l).includes('Mot du journal') && l.dreams.every(d => !('journal' in d)));
  }
  await ok('PUT', '/dreams/' + id, { inbox: true });
  assert.equal(await reads('fanny', id), null);
  assert.deepEqual((await mine(id)).own.notes[0].readers, []);
  await ok('PUT', '/dreams/' + id, { inbox: false });
  await ok('DELETE', '/dreams/' + id);
  assert.equal(await reads('fanny', id), null);
  await ok('POST', `/dreams/${id}/restore`, {});
  const d = await mine(id);
  assert.deepEqual(await reads('fanny', id), ['Mot du journal']);
  await ok('POST', `/dreams/${id}/erase`, { updated: d.own.updated, notes: d.own.notes.map(x => x.id), photos: [] });
  assert.equal(app.sql('DB', `SELECT COUNT(*) c FROM dream_note_readers WHERE note_id='${d.own.notes[0].id}'`)[0].c, 0);
});

test('what comes out of a locked category keeps its journal for its owner alone', async () => {
  await share([FANNY, next]);
  const id = await plant({ notes: [{ text: 'écrite au jardin', created: '2025-01-01T00:00:00.000Z' }] }),
    [x] = (await mine(id)).own.notes;
  assert.deepEqual([x.alone, x.readers], [true, []]);
  await share([FANNY, { notes: [x.id] }]);
  assert.deepEqual(await reads('fanny', id), []);
});

test('only my own notes, and only for my own shares', async () => {
  // Sam shares his list and its journal with nobody of Jules's; he names Jules's note.
  await share([FANNY, next]);
  const id = await plant(),
    theirs = await note(id, 'à Jules'),
    his = (await ok('POST', '/dreams', { title: 'À Sam', category: 'joy', since: UNKNOWN, audience: 'list' }, 'sam')).id;
  assert.equal((await api('PUT', `/dreams/${id}/notes/${theirs}`, { alone: false, readers: ['m-fanny'] }, 'sam')).status, 404);
  await ok('PUT', `/dreams/${his}/notes/${theirs}`, { alone: false, readers: ['m-fanny'] }, 'sam');
  await ok('PUT', '/list', { shares: [{ kind: 'group', id: 'XX', journal: { notes: [theirs] } }] }, 'sam');
  assert.deepEqual(await reads('fanny', id), []);
  assert.equal(app.sql('DB', `SELECT COUNT(*) c FROM dream_note_readers WHERE note_id='${theirs}'`)[0].c, 0);
  assert.equal((await api('PUT', `/dreams/${id}/notes/${theirs}`, { alone: false }, null)).status, 401);
  for (const journal of [true, 'on', {}, { notes: 'x' }, { notes: [1] }])
    assert.equal((await api('PUT', '/list', { shares: [{ ...FANNY, journal }] })).status, 400, JSON.stringify(journal));
});
