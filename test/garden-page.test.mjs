// The garden's page itself, in a Chrome without a window, against the app: what is typed is never lost, whatever ends late.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { cdp, drag, page, PNG, skip, sleep, startChrome, stopChrome } from './chrome.mjs';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp } from './server.mjs';
import { buildUi } from '../scripts/build-ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden, openMine, readGardens } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';

let app, garden;

const wire = {
  call: async (m, p, b, t) => JSON.parse(Buffer.from(await send(m, p, b === undefined ? undefined : JSON.stringify(b), t)).toString()),
  bytes: (p, b, t) => send(b ? 'PUT' : 'GET', p, b, t),
};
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
const none = { get: () => 0, set: () => {} };
const content = (title, text) => ({ title, text, since: UNKNOWN, status: 'someday', created: '2026-01-02T03:04:05.000Z' });
const now = async () => openMine(wire, none, (await readGardens(wire)).mine, { passphrase: PASS });
const byTitle = async t => [...(await now()).entries.values()].filter(e => e.content.title === t);

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(['jules'], "INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');");
  garden = await createGarden(wire, none, PASS, newCode());
  for (const t of ['Alpha', 'Bêta', 'Delta']) await garden.save(null, 0, content(t, 'premier texte'), []);
  const bin = await garden.save(null, 0, content('Jetée', ''), []);
  await garden.remove(bin, 1);
  await startChrome(app.base, 't-jules');
});
after(async () => {
  await stopChrome();
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  await cdp('Page.navigate', { url: 'about:blank' });
  await cdp('Page.navigate', { url: app.base + '/#garden' });
  for (let i = 0; i < 100 && !(await page("return location.href !== 'about:blank' && !!window.tap").catch(() => false)); i++)
    await sleep(50);
  await page(
    `await until(() => q('#gPass')); q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('#gAdd'))`,
  );
});

test('two drafts of the same entry: both are kept, and saving one leaves the other', { skip }, async () => {
  const r = await page(`
    await edit('Alpha'); type('#gText', 'un long brouillon'); await back('#gEdit');
    await tap('#gEdit'); await until(() => q('#gText')); const fresh = q('#gText').value;
    type('#gText', 'un autre'); await back('#gEdit'); await back('#gAdd');
    const two = drafts(); q('[data-resume]').click(); await until(() => q('#gText'));
    const first = q('#gText').value; type('#gText', first + ' fini'); save(); await until(() => q('#gAdd') && drafts() === 1);
    q('[data-resume]').click(); await until(() => q('#gText')); return { fresh, two, first, second: q('#gText').value }`);
  assert.deepEqual(r, { fresh: 'premier texte', two: 2, first: 'un long brouillon', second: 'un autre' });
  assert.equal((await byTitle('Alpha'))[0].content.text, 'un long brouillon fini');
});

test('a slow save: the draft written further meanwhile stays', { skip }, async () => {
  const r = await page(`
    hold('/changes'); await add('Lente', 'un'); save(); await asked('/changes'); await back('[data-resume]');
    q('[data-resume]').click(); await until(() => q('#gText')); type('#gText', 'un et bien plus'); await back('[data-resume]');
    free('/changes'); await until(() => entry('Lente')); await wait(200);
    const left = drafts(); q('[data-resume]').click(); await until(() => q('#gText')); return { left, text: q('#gText').value }`);
  assert.deepEqual(r, { left: 1, text: 'un et bien plus' });
  assert.equal((await byTitle('Lente'))[0].content.text, 'un');
});

test('a delete, or a restore, that ends while something else is typed leaves it alone', { skip }, async () => {
  const typed = `const n = q('#gTitle')?.value + ' / ' + q('#gText')?.value; `;
  const r = await page(`
    hold('/changes'); (await until(() => entry('Delta'))).click(); await tap('#gDelete'); await asked('/changes'); await back('#gAdd');
    await add('Neuve', 'une page entière'); free('/changes'); await until(() => q('#toast').classList.contains('on')); await wait(300);
    ${typed} return n`);
  assert.equal(r, 'Neuve / une page entière');
  const s = await page(`
    await back('#gAdd'); const gone = !entry('Delta'), kept = drafts(); await tap('#gManage'); await until(() => q('[data-restore]'));
    hold('/changes'); q('[data-restore]').click(); await asked('/changes'); await back('#gAdd');
    await add('Autre', 'encore une page'); free('/changes'); await until(() => q('#toast').classList.contains('on')); await wait(300);
    ${typed} return { gone, kept, n }`);
  assert.deepEqual(s, { gone: true, kept: 1, n: 'Autre / encore une page' });
});

test('photos chosen and saved at once, or left at once, are there', { skip }, async () => {
  const choose = `
    const c = document.createElement('canvas'); c.width = 3000; c.height = 2000; const x = c.getContext('2d');
    for (let i = 0; i < 1500; i++) { x.fillStyle = 'hsl(' + ((i * 37) % 360) + ' 80% 50%)'; x.fillRect((i * 97) % 3000, (i * 61) % 2000, 90, 90); }
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.95)), t = new DataTransfer();
    for (const n of [1, 2]) t.items.add(new File([b], n + '.jpg', { type: 'image/jpeg' }));
    const f = q('#gFile'); f.files = t.files; f.dispatchEvent(new Event('change', { bubbles: true })); `;
  await page(`await add('Photos', ''); ${choose} save(); await until(() => entry('Photos'))`);
  assert.equal((await byTitle('Photos'))[0].content.photos.length, 2);
  const n = await page(`await add('Photos laissées', ''); ${choose} await back('[data-resume]'); q('[data-resume]').click();
    await until(() => q('#gText')); return document.querySelectorAll('.gphotos .ph').length`);
  assert.equal(n, 2);
});

test('« keep both », then Escape: nothing typed after it goes away', { skip }, async () => {
  await page(`await edit('Bêta'); type('#gText', 'le mien')`);
  const g = await now(),
    e = [...g.entries.values()].find(x => x.content.title === 'Bêta');
  await g.save(e.id, e.version, content('Bêta', 'le leur'), []);
  await page(`save(); await until(() => q('#gBoth')); hold('/changes'); q('#gBoth').click(); await asked('/changes')`);
  for (const type of ['keyDown', 'keyUp', 'keyDown', 'keyUp'])
    await cdp('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  assert.equal(await page(`const still = q('#gardenForm').inert; free('/changes'); await until(() => q('#gAdd')); return still`), true);
  assert.deepEqual((await byTitle('Bêta')).map(x => x.content.text).sort(), ['le leur', 'le mien']);
});

test('nothing of an entry stays on screen while the next page comes', { skip }, async () => {
  const r = await page(`
    (await until(() => entry('Alpha'))).click(); await until(() => q('.gtitle')); hold('/api/'); location.hash = 'settings'; await wait(400);
    const left = document.body.innerText.includes('Alpha'); free('/api/'); await until(() => !q('main')?.classList.contains('garden') && q('main')); return left`);
  assert.equal(r, false);
});

test('a photo dropped on an entry is there; one of another site, by its address, is asked of nobody', { skip }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pissenlit-drop-')),
    file = join(dir, 'a.png');
  writeFileSync(file, PNG);
  await page(
    "await add('Déposée', 'un'); window.sent = []; const f = fetch; window.fetch = (u, o) => (sent.push(String(u)), f(u, o)); q('#toast').textContent = ''",
  );
  await drag('#gardenForm', {
    items: [
      { mimeType: 'text/uri-list', data: 'https://exemple.ca/a.png' },
      { mimeType: 'text/html', data: '<img src="https://exemple.ca/a.png">' },
    ],
  });
  await page("await until(() => q('#toast').textContent)");
  assert.deepEqual(await page("return [sent, performance.getEntriesByType('resource').filter(x => x.name.includes('exemple')).length]"), [
    [],
    0,
  ]);
  await drag('#gardenForm', { files: [file] });
  await page("await until(() => q('.gphotos [data-photo] img')); save(); await until(() => entry('Déposée'))");
  assert.equal((await byTitle('Déposée'))[0].content.photos.length, 1);
  rmSync(dir, { recursive: true, force: true });
});
