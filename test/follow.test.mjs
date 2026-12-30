// « Show my new dreams automatically… », in a Chrome without a window: off at first; on, every form of a new dream starts on
// « like my list » and still lets one choose; nothing already there changes; what is « to sort » waits; and nothing that was in a
// locked category is ever made visible by it.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import './keys.mjs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';
const LANGS = readdirSync(new URL('../locales/ui/', import.meta.url)).map(f => f.replace('.json', ''));
let app, site;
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
const list = () => wire.call('GET', '/list');
const audience = async title => (await list()).dreams.find(d => d.title === title)?.own.audience;
const follow = on => wire.call('PUT', '/list', { follow: on });
const speak = lang => cdp('Network.setCookie', { name: 'lang', value: lang, url: site });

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
  await wire.call('PUT', '/list', { shares: [{ kind: 'member', id: 'm-fanny' }] });
  await wire.call('POST', '/dreams', { title: 'Déjà là', category: 'joy', since: UNKNOWN });
  await createGarden(wire, { get: () => 0, set: () => {} }, PASS, newCode());
  await startChrome(site, 't-jules');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
});
after(async () => {
  await stopChrome();
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  await cdp('Storage.clearDataForOrigin', { origin: site, storageTypes: 'local_storage' });
  await speak('fr');
  await follow(false);
});
const CHOSEN = "q('[name=audience]:checked').value";
const plant = (title, more = '') =>
  `type('#title', '${title}'); ${more} q('form:has(#title) .btn:not([type=button])').click(); await until(() => q('#done'));`;

test('off at first, and a new dream is private; turned on, it says who will see, and leaves alone what is there', { skip }, async () => {
  await visit(site + '/#new', '#dreamForm');
  assert.equal(await page(`return ${CHOSEN}`), 'private');
  await visit(site + '/#share', '#follow');
  const r = await page(`const c = q('#follow input'), was = c.checked, to = q('#follow [data-to]').textContent; c.click();
    await until(() => q('#follow [role=status] a')); const kept = q('#follow [role=status]').textContent; q('#follow [role=status] a').click();
    await until(() => q('#ticks input')); return { was, to, kept, at: location.hash, kind: q('#kinds [aria-pressed=true]').dataset.kind, ticked: document.querySelectorAll('#ticks :checked').length }`);
  assert.deepEqual([r.was, r.at, r.kind, r.ticked], [false, '#who', 'private', 0]);
  assert.equal(r.to, 'Ils seront vus par : Fanny');
  assert.match(r.kept, /n'ont pas changé.*Choisir ceux à rendre visibles/);
  assert.deepEqual([(await list()).own.follow, await audience('Déjà là')], [true, 'private']);
  // The people changed, and a secret link: both are said.
  await wire.call('PUT', '/list/link', { on: true });
  await visit(site + '/#share', '#follow');
  assert.deepEqual(await page("return [q('#follow input').checked, q('#follow [data-to]').textContent]"), [
    true,
    'Ils seront vus par : Fanny et toute personne qui a votre lien secret',
  ]);
  assert.match(
    await page(`q('#with [data-id=m-fanny]').click(); await until(() => !/Fanny/.test(q('#follow [data-to]').textContent)); const t = q('#follow [data-to]').textContent;
    q('#with [data-id=m-fanny]').click(); await until(() => /Fanny/.test(q('#follow [data-to]').textContent)); return t`),
    /: toute personne qui a votre lien secret$/,
  );
  await page("q('#follow input').click(); await wait(100); await settled()");
  assert.equal((await list()).own.follow, false);
  await wire.call('PUT', '/list/link', { on: false });
});

test('refused by the server, the box says so', { skip }, async () => {
  await visit(site + '/#share', '#follow');
  assert.deepEqual(
    await page(`const real = window.fetch; window.fetch = async () => { throw new TypeError('no'); }; q('#follow input').click();
      await until(() => !q('#follow input').checked && q('#toast').classList.contains('bad')); window.fetch = real; return !!q('#follow a')`),
    false,
  );
  assert.equal((await list()).own.follow, false);
});

test('on: the form starts on « like my list », says with whom, and another choice is kept', { skip }, async () => {
  await follow(true);
  await visit(site + '/#new', '#dreamForm');
  assert.deepEqual(await page(`return [${CHOSEN}, q('label:has(#a-list) small').textContent]`), ['list', 'Fanny']);
  await page(plant('Suivi'));
  await page(`await go('new&c=joy', '#dreamForm'); ${plant('Pour moi', "q('#a-private').click();")}`);
  assert.deepEqual([await audience('Suivi'), await audience('Pour moi')], ['list', 'private']);
  // One of mine keeps its own.
  const id = (await list()).dreams.find(d => d.title === 'Déjà là').id;
  await visit(`${site}/#edit=${id}`, '#dreamForm');
  assert.equal(await page(`return ${CHOSEN}`), 'private');
});

test('begun while it was on, and turned off since: the form taken up again is private', { skip }, async () => {
  await follow(true);
  await visit(site + '/#new', '#dreamForm');
  await page("type('#title', 'En attente')");
  await follow(false);
  await visit(site + '/#new', '#dreamForm');
  assert.deepEqual(await page(`return [q('#title').value, ${CHOSEN}]`), ['En attente', 'private']);
  // The other way round, what was begun private stays so.
  await page("type('#title', 'En attente encore')");
  await follow(true);
  await visit(site + '/#new', '#dreamForm');
  assert.deepEqual(await page(`return [q('#title').value, ${CHOSEN}]`), ['En attente encore', 'private']);
});

const LINK = '/#import&url=' + encodeURIComponent('http://127.0.0.1:1/voyages/kayak.html');
test('a link: the same choice; kept to sort, nobody sees it until it is planted', { skip }, async () => {
  await visit(site + LINK, '#foundForm');
  assert.equal(await page(`return ${CHOSEN}`), 'private');
  await follow(true);
  await visit(site + LINK, '#foundForm');
  assert.equal(await page(`return ${CHOSEN}`), 'list');
  await page(plant('Lien suivi'));
  assert.equal(await audience('Lien suivi'), 'list');
  for (const [t, more] of [
    ['Trouvé', ''],
    ['Trouvé, privé', "q('#a-private').click();"],
    ['Trouvé, puis privé', ''],
  ]) {
    await visit(site + LINK, '#foundForm');
    await page(`type('#title', '${t}'); ${more} q('[value=keep]').click(); await until(() => location.hash.length < 2)`);
  }
  const sees = async () => (await wire.call('GET', '/list/as/m-fanny')).dreams.map(d => d.title).sort();
  assert.deepEqual(await sees(), ['Lien suivi', 'Suivi']);
  const row = t => `[...document.querySelectorAll('.found')].find(f => f.querySelector('b').textContent === '${t}')`;
  await visit(site + '/#', '.found [data-seers]');
  assert.deepEqual(
    await page(
      `return [${row('Trouvé')}, ${row('Trouvé, privé')}].map(f => { const o = f.querySelector('[data-seers] select').selectedOptions[0]; return [o.value, o.text, f.querySelector('[data-seers] small').textContent]; })`,
    ),
    [
      ['list', 'Comme ma liste', 'Fanny'],
      ['private', 'Privé', 'Moi seul, même si ma liste est partagée'],
    ],
  );
  await page(`${row('Trouvé')}.querySelector('[data-plant]').click(); await until(() => q('#done'))`);
  assert.deepEqual(await sees(), ['Lien suivi', 'Suivi', 'Trouvé']);
  // No longer followed when it is sorted: private.
  await follow(false);
  await visit(site + '/#', '.found [data-seers]');
  await page(`${row('Trouvé, puis privé')}.querySelector('[data-plant]').click(); await until(() => q('#done'))`);
  assert.equal(await audience('Trouvé, puis privé'), 'private');
  // Kept for certain people: it stays theirs.
  const d = (await list()).dreams.find(x => x.title === 'Trouvé, privé');
  await wire.call('PUT', '/dreams/' + d.id, { audience: 'some', shares: [{ kind: 'member', id: 'm-fanny' }] });
  await visit(site + '/#', '.found [data-seers]');
  await page(`${row('Trouvé, privé')}.querySelector('[data-plant]').click(); await until(() => q('#done'))`);
  const own = (await list()).dreams.find(x => x.id === d.id).own;
  assert.deepEqual([own.audience, own.inbox, own.shares.length], ['some', false, 1]);
});

test('a locked category: never; what leaves it is private, saved or not', { skip }, async () => {
  await follow(true);
  await visit(site + '/#c=garden', '#gPass');
  await page(`q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('[data-shut]')); await until(() => q('#gNotes'));
    await go('new&c=garden', '#dreamForm'); type('#title', 'Secret'); q('#dreamForm .btn:not([type=button])').click(); await until(() => q('#done'))`);
  assert.equal(await audience('Secret'), undefined, 'not in clear');
  const menu = v =>
    `{ const m = q('#category'); m.value = '${v}'; for (const e of ['input', 'change']) m.dispatchEvent(new Event(e, { bubbles: true })); } `;
  // The question before it is moved out is answered yes by the test's Chrome.
  await page(
    `q('a[href^="#edit"]').click(); await until(() => q('#dreamForm')); ${menu('joy')} q('#dreamForm .btn:not([type=button])').click()`,
  );
  for (let i = 0; i < 100 && !(await audience('Secret')); i++) await page('await wait(50)');
  assert.equal(await audience('Secret'), 'private');
  // Begun there and not saved yet: out of it, private until I say otherwise; and what I say then counts.
  const r =
    await page(`await until(() => q('#done')); await go('new&c=garden', '#dreamForm'); const hidden = q('#audience').hidden; ${menu('joy')}
    const out = [q('#audience').hidden, ${CHOSEN}]; q('#a-list').click(); return [hidden, out, ${CHOSEN}]`);
  assert.deepEqual(r, [true, [false, 'private'], 'list']);
});

test('in every language, all of it fits a phone', { skip }, async () => {
  await follow(true);
  await wire.call('PUT', '/list/link', { on: true });
  await wire.call('POST', '/dreams', { title: 'À voir', category: 'joy', since: UNKNOWN, inbox: true, audience: 'list' });
  const said = new Set();
  for (const lang of LANGS) {
    await speak(lang);
    await visit(`${site}/?${lang}#share`, '#follow');
    const r =
      await page(`q('#follow input').click(); await settled(); q('#follow input').click(); await until(() => q('#follow [role=status] a')); await settled();
      const wide = () => document.documentElement.scrollWidth, share = [q('#follow span').textContent, wide()];
      const cut = [...document.querySelectorAll('#follow *')].filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && e.clientWidth).length;
      ${process.env.SHOTS ? "q('#follow').scrollIntoView({ block: 'center' });" : ''} return [...share, cut]`);
    if (process.env.SHOTS && ['fr', 'de', 'ru'].includes(lang))
      writeFileSync(`${process.env.SHOTS}/follow-${lang}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
    said.add(r[0]);
    assert.deepEqual(r.slice(1), [375, 0], lang);
    assert.equal(await page("await go('', '.found'); return document.documentElement.scrollWidth"), 375, lang);
    if (process.env.SHOTS && lang === 'fr')
      writeFileSync(`${process.env.SHOTS}/inbox.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
  }
  assert.equal(said.size, LANGS.length);
});
