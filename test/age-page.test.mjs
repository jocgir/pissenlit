// « Since I was… » and « before I am… »: the date of birth stays its owner's, and others read an age and a year. The server, a
// page from before, then the form, the sharing page and a locked category in a Chrome without a window. Made-up dates only.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden, openMine, readGardens } from '../src/ui/garden/vault.ts';

const BORN = '1980-12-31',
  AGAIN = '1982-02-28',
  PASS = 'quatre canards sous la pluie';
let app;
async function ask(method, path, body, who = 'jules', token) {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(who ? { cookie: `pl_session=t-${who}` } : {}),
      ...(token ? { [TOKEN_HEADER]: token } : {}),
    },
    body: body && JSON.stringify(body),
  });
  return { status: r.status, cache: r.headers.get('cache-control'), body: await r.json() };
}
const api = async (...x) => (await ask(...x)).body;
const make = (title, more) => api('POST', '/dreams', { title, category: 'joy', since: UNKNOWN, ...more });
const find = async id => (await api('GET', '/list')).dreams.find(d => d.id === id);
const born = date => ask('POST', '/account/birth-date', { date });
/** Changed in another app: this one is not told. */
const bornElsewhere = date => app.sql('PL', `UPDATE accounts SET birth_date=${date ? `'${date}'` : 'NULL'} WHERE id='acc-jules'`);
const row = id => app.sql('DB', `SELECT since_kind, since_at, since_age, due_kind, due_at, due_age FROM dreams WHERE id='${id}'`)[0];
const eight = at => ({ kind: 'age', at, age: 8 });
const fifty = at => ({ kind: 'age', at, age: 50 });

before(async () => {
  if (!skip) await buildUi();
  app = await startApp(
    ['jules', 'fanny'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW);`,
  );
  await api('GET', '/list');
  if (skip) return;
  await startChrome(app.base, 't-jules');
  await cdp('Emulation.setTimezoneOverride', { timezoneId: 'America/Toronto' });
});
after(async () => {
  if (!skip) await stopChrome();
  app?.stop();
});

test('the year is worked out by the server, for its owner; others get the age and the year, never the date', async () => {
  assert.equal((await born(BORN)).status, 200);
  // Whatever year the page says.
  const d = await make('Voler', { since: eight('1901'), dueOn: fifty('1902'), audience: 'list' });
  assert.deepEqual([d.since, d.dueOn], [eight('1988'), fifty('2030')]);
  // What the code from before reads: childhood.
  assert.deepEqual(
    { ...row(d.id) },
    { since_kind: 'childhood', since_at: '1988', since_age: 8, due_kind: 'age', due_at: '2030', due_age: 50 },
  );
  const { link } = await api('PUT', '/list/link', { on: true }),
    seen = await ask('GET', '/link/' + link, undefined, null);
  assert.deepEqual(
    seen.body.dreams.map(x => [x.since, x.dueOn]),
    [[eight('1988'), fifty('2030')]],
  );
  const mine = await ask('GET', '/session');
  assert.deepEqual([mine.body.birthDate, mine.cache], [BORN, 'no-store']);
  assert.equal((await api('GET', '/session', undefined, 'fanny')).birthDate, null);
  assert.ok(!('birthDate' in (await api('GET', '/session', undefined, null))));
  for (const [path, who] of [
    ['/link/' + link, null],
    ['/list', 'jules'],
    ['/dreams/' + d.id, 'jules'],
    ['/list', 'fanny'],
    ['/session', 'fanny'],
  ])
    assert.ok(!JSON.stringify((await ask('GET', path, undefined, who)).body).includes(BORN), path);
  // Nor is it anywhere in this app's own database.
  for (const { name } of app.sql('DB', "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE '\\_%' ESCAPE '\\'"))
    assert.ok(!JSON.stringify(app.sql('DB', `SELECT * FROM "${name}"`)).includes(BORN), name);
});

test('the date changed, here or in another app, then erased: the years follow, the ages stay as typed', async () => {
  await born(BORN);
  const d = await make('Marcher sur un volcan', { since: eight(null), dueOn: fifty(null) }),
    gone = await make('Au bac', { since: eight(null) });
  await api('DELETE', '/dreams/' + gone.id);
  await born(AGAIN);
  // At once, before its owner comes back.
  assert.deepEqual([row(d.id).since_at, row(d.id).due_at], ['1990', '2032']);
  bornElsewhere('1975-06-15');
  const now = await find(d.id);
  assert.deepEqual([now.since, now.dueOn], [eight('1983'), fifty('2025')]);
  assert.deepEqual([row(d.id).since_at, row(d.id).due_at], ['1983', '2025']);
  await born(null);
  const none = await find(d.id);
  assert.deepEqual([none.since, none.dueOn], [eight(null), fifty(null)]);
  // Saved again without a date, the ages are still there.
  const kept = await api('PUT', '/dreams/' + d.id, { title: 'Encore', since: none.since, dueOn: none.dueOn, ages: true });
  assert.deepEqual([kept.since, kept.dueOn], [eight(null), fifty(null)]);
  await born(BORN);
  assert.deepEqual((await find(d.id)).since, eight('1988'));
  // Out of the bin, as it would be had it never been there.
  bornElsewhere(AGAIN);
  assert.deepEqual((await api('POST', `/dreams/${gone.id}/restore`)).since, eight('1990'));
});

test('a page from before erases no age; this one takes it out when asked', async () => {
  await born(BORN);
  const d = await make('Dormir dehors', { since: eight(null), dueOn: fifty(null) });
  // The page before knows no such choice: it sends back what it read of the first, and nothing of the second.
  const old = await api('PUT', '/dreams/' + d.id, { title: 'Dormir dehors, enfin', since: d.since, due: 'un été', dueOn: null });
  assert.deepEqual([old.title, old.due, old.since, old.dueOn], ['Dormir dehors, enfin', 'un été', eight('1988'), fifty('2030')]);
  // One older still knows neither.
  assert.deepEqual((await api('PUT', '/dreams/' + d.id, { title: 'Dehors' })).dueOn, fifty('2030'));
  const none = await api('PUT', '/dreams/' + d.id, { since: { kind: 'year', at: '2001' }, dueOn: null, ages: true });
  assert.deepEqual([none.since, none.dueOn], [{ kind: 'year', at: '2001' }, null]);
  assert.deepEqual([row(d.id).since_age, row(d.id).due_age], [null, null]);
  for (const b of [{ since: { kind: 'age', at: null, age: 0 } }, { dueOn: { kind: 'age', at: null, age: 300 } }])
    assert.equal((await ask('PUT', '/dreams/' + d.id, b)).status, 400);
});

test('changed where it is read: a year worked out again is nobody’s change, another age is', async () => {
  await born(BORN);
  const d = await make('Une aurore', { since: eight(null), dueOn: fifty(null) }),
    put = b => ask('PUT', '/dreams/' + d.id, b);
  bornElsewhere(AGAIN);
  await find(d.id);
  // The page still says the years from before.
  const said = await put({ dueOn: { kind: 'age', at: null, age: 60 }, ages: true, was: { dueOn: fifty('2030') } });
  assert.deepEqual([said.status, said.body.dueOn], [200, { kind: 'age', at: '2042', age: 60 }]);
  assert.equal((await put({ dueOn: null, ages: true, was: { dueOn: fifty('2032') } })).status, 409);
  // One from before the ages, whose panel has none to say: the words are saved, and the age stays.
  const old = await put({ due: 'un été', dueOn: null, was: { due: null, dueOn: said.body.dueOn } });
  assert.deepEqual([old.body.due, old.body.dueOn], ['un été', said.body.dueOn]);
});

const send = "q('#dreamForm .btn:not([type=button])').click()";
const save = () => page(`${send}; await until(() => location.hash.startsWith('#d='))`);
const choices = () =>
  page("return $$('[name=since], [name=when]').map(e => e.id)".replace('$$(', '[...document.querySelectorAll(').replace(').map', ')].map'));

test('without a date of birth: no age to choose, where to add it, and childhood only where it is said', { skip }, async () => {
  await born(null);
  const d = await make('Un cerf-volant', { since: { kind: 'childhood', at: null } });
  await visit(app.base + '/#new', '#wAgo');
  const all = await choices();
  assert.ok(!all.some(x => /childhood|age$/.test(x)), String(all));
  assert.equal(await page("return q('[data-birth] a').getAttribute('href')"), '#account');
  await visit(app.base + '/#edit=' + d.id, '#wAgo');
  assert.equal(await page("return q('[name=since]:checked').id"), 's-childhood');
  await save();
  assert.deepEqual((await find(d.id)).since, { kind: 'childhood', at: null });
});

test('with one: typed, said, saved, and read again', { skip }, async () => {
  await born(BORN);
  const d = await make('Un phare', { since: { kind: 'childhood', at: null } }),
    edit = () => visit(app.base + '/#edit=' + d.id, '#wAgo');
  await edit();
  assert.ok((await choices()).includes('s-childhood'));
  assert.equal(await page("return q('[data-birth]')"), null);
  // Nothing typed, an age not reached yet, or one gone by: said, and it does not go.
  await page("q('#s-age').click()");
  for (const age of ['', '0', '8,5', '99']) assert.ok(await page(`type('#sAge', '${age}'); return q('#sAge').validationMessage`), age);
  await page(`${send}; await wait(400)`);
  assert.equal(await page('return location.hash'), '#edit=' + d.id);
  await page("type('#sAge', '8')");
  assert.match(await page("return q('#sSay').textContent"), /l'âge de 8 ans, il y a environ \d+ ans|the age of 8, about \d+ years ago/);
  await page("q('#w-age').click(); type('#wAge', '12')");
  assert.ok(await page("return q('#wAge').validationMessage"));
  await page("type('#wAge', '110')");
  assert.match(await page("return q('#wSay').textContent"), /110.*2090/);
  await save();
  const now = await find(d.id);
  assert.deepEqual([now.since, now.dueOn], [eight('1988'), { kind: 'age', at: '2090', age: 110 }]);
  assert.match(await page("return (await until(() => q('main .since'))).closest('main').textContent"), /1988.*2090|2090.*1988/s);
  await edit();
  assert.deepEqual(await page("return [q('#sAge').value, q('#wAge').value, !!q('#s-childhood')]"), ['8', '110', false]);
  // Erased since: what was typed is still there, and can be saved.
  await born(null);
  await edit();
  assert.deepEqual(await page("return [q('[name=since]:checked').id, q('#sAge').value, q('#wAge').value]"), ['s-age', '8', '110']);
  await save();
  assert.deepEqual((await find(d.id)).dueOn, { kind: 'age', at: null, age: 110 });
});

test('on the dream’s page, in place: both ages typed, said, then taken out', { skip }, async () => {
  await born(BORN);
  const d = await make('Une île'),
    change = async (key, what) => {
      await page(`q('[data-field=${key}] [data-edit]').click(); await until(() => q('.inplace [data-save]')); ${what}`);
      await page("q('.inplace [data-save]').click(); await until(() => !q('.inplace'))");
      return find(d.id);
    };
  await visit(app.base + '/#d=' + d.id, '[data-field=since] [data-edit]');
  assert.deepEqual((await change('since', "q('#s-age').click(); type('#sAge', '8')")).since, eight('1988'));
  assert.match(await page("return q('[data-field=since]').textContent"), /1988/);
  // Nothing typed: said, and it stays open.
  await page("q('[data-field=due] [data-edit]').click(); await until(() => q('#w-age')); q('#w-age').click()");
  await page("q('.inplace [data-save]').click(); await wait(300)");
  assert.ok(await page("return !!q('#wAge') && !!q('#wAge').validationMessage"));
  await page("type('#wAge', '110'); q('.inplace [data-save]').click(); await until(() => !q('.inplace'))");
  assert.deepEqual((await find(d.id)).dueOn, { kind: 'age', at: '2090', age: 110 });
  assert.match(await page("return q('[data-field=due]').textContent"), /110.*2090/);
  assert.equal((await change('due', "q('#w-unknown').click()")).dueOn, null);
  assert.deepEqual((await find(d.id)).since, eight('1988'));
});

test('the sharing page says when the link tells the year of birth', { skip }, async () => {
  await born(BORN);
  for (const x of (await api('GET', '/list')).dreams) await api('DELETE', '/dreams/' + x.id);
  const d = await make('Un secret', { since: eight(null), audience: 'private' }),
    warned = async () => {
      await visit(app.base + '/#share', '#makeLink, #copyLink');
      return page("return !!q('#saysAge')");
    };
  assert.equal(await warned(), false);
  await api('PUT', '/dreams/' + d.id, { audience: 'list' });
  assert.equal(await warned(), true);
  await born(null);
  assert.equal(await warned(), false);
});

test('in a locked category the browser works it out, and writes it again when the date changes', { skip }, async () => {
  await born(BORN);
  const none = { get: () => 0, set: () => {} },
    call = async (m, p, b, t) => {
      const r = await ask(m, p, b, 'jules', t);
      if (r.status >= 400) throw Object.assign(new Error(r.body.error), r.body);
      return r.body;
    },
    wire = { call, bytes: () => assert.fail('no photo here') },
    now = async () => openMine(wire, none, (await readGardens(wire)).mine, { passphrase: PASS }),
    entry = async () => [...(await now()).entries.values()][0].content,
    g = await createGarden(wire, none, PASS, newCode());
  await g.save(
    null,
    0,
    { title: 'Bal masqué', text: '', since: eight('1988'), dueOn: fifty('2030'), status: 'someday', created: '2026-01-02T03:04:05.000Z' },
    [],
  );
  bornElsewhere(AGAIN);
  await visit(app.base + '/#c=garden', '#gPass');
  await page(`q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('[data-shut]'))`);
  let c;
  for (let i = 0; i < 40; i++) {
    c = await entry();
    if (c.since.at === '1990') break;
    await new Promise(r => setTimeout(r, 250));
  }
  assert.deepEqual([c.since, c.dueOn], [eight('1990'), fifty('2032')]);
  // Not a word of it in clear in the database, as text or as bytes.
  const text = v => (v instanceof Uint8Array ? Buffer.from(v).toString() : String(v));
  for (const { name } of app.sql('DB', "SELECT name FROM sqlite_master WHERE name LIKE 'dream_garden%' AND type='table'"))
    for (const r of app.sql('DB', `SELECT * FROM "${name}"`))
      for (const v of Object.values(r)) assert.ok(!/"at":"1990"|"age":8|Bal masqué/.test(text(v)), name);
});
