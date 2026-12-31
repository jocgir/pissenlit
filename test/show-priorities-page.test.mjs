// « Show my priorities » in a Chrome without a window: a box per share on the page of the list, off at the start; the person's own
// page by that order, on a category and on all the dreams, with nothing to move; « See as… » the same; and in a locked category.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import './keys.mjs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { acceptInvite, createGarden, readGardens } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie',
  FANNY = 'la rivière est douce en juin';
let app, site, garden;
const wireOf = who => {
  const send = async (method, path, body, token) => {
    const r = await fetch(app.base + '/api' + path, {
      method,
      headers: { cookie: `pl_session=t-${who}`, ...(token ? { [TOKEN_HEADER]: token } : {}) },
      body,
    });
    assert.ok(r.ok, `${method} ${path}: ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  };
  return {
    call: async (m, p, b, t) => JSON.parse(Buffer.from(await send(m, p, b === undefined ? undefined : JSON.stringify(b), t)).toString()),
    bytes: (p, b, t) => send(b ? 'PUT' : 'GET', p, b, t),
  };
};
const J = wireOf('jules'),
  F = wireOf('fanny'),
  device = () => ({ get: () => 0, set: () => {} });
const year = y => ({ kind: 'year', at: String(y), about: null });
const size = (width, height) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
const shot = async name => {
  if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${name}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
};
const cookie = (name, value) => cdp('Network.setCookie', { name, value, url: site });
const as = who => cookie('pl_session', `t-${who}`);
const at = (hash, wait) => visit(`${site}/?${Math.random()}#${hash}`, wait);
const shown = () => page("return [...document.querySelectorAll('#results .list b')].map(b => b.textContent)");
const ORDER = ['Longer un fjord', 'Voir Venise', 'Traverser le désert'];
let list;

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
  await J.call('GET', '/list');
  const ids = {};
  for (const [title, y, more] of [
    ['Voir Venise', 2001],
    ['Traverser le désert', 2003],
    ['Longer un fjord', 2005],
    ['Rien que pour moi', 2006, { audience: 'private' }],
  ])
    ids[title] = (await J.call('POST', '/dreams', { title, category: 'travel', since: year(y), audience: 'list', ...more })).id;
  await J.call('PUT', `/dreams/${ids['Rien que pour moi']}/place`, { before: ids['Voir Venise'] });
  await J.call('PUT', `/dreams/${ids['Longer un fjord']}/place`, { before: ids['Voir Venise'] });
  await J.call('PUT', '/list', { shares: [{ kind: 'member', id: 'm-fanny' }] });
  [{ id: list }] = await F.call('GET', '/shared');
  garden = await createGarden(J, device(), PASS, newCode());
  for (const [title, rank] of [
    ['Secret A', 'c'],
    ['Secret B', 'a'],
    ['Secret C', 'b'],
  ])
    await garden.save(null, 0, { title, text: '', since: year(2000), status: 'someday', created: '2020-01-02T03:04:05.000Z', rank }, []);
  const code = await garden.invite({ member: 'm-fanny' });
  await acceptInvite(F, device(), (await readGardens(F)).others[0], code, FANNY);
  await startChrome(site, 't-jules');
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
});
after(async () => {
  await stopChrome();
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  await cdp('Storage.clearDataForOrigin', { origin: site, storageTypes: 'local_storage' });
  await cookie('lang', 'fr');
  await as('jules');
  await size(375, 667);
});
const tick = () => page("q('[data-ranks]').click(); await until(() => q('#toast').textContent); await settled()");

test('off at the start: she has no such order, and the page of my own says that nobody sees it', { skip }, async () => {
  await at('c=travel', '[data-mine]');
  await page("q('[data-mine]').click()");
  assert.match(await page("return q('#results .hint').textContent"), /Personne d'autre ne voit cet ordre/);
  await as('fanny');
  await at(`l=${list}&c=travel`, '#results .list');
  assert.equal(await page("return !!q('[data-mine]')"), false);
  await at(`l=${list}&all`, '#by');
  assert.equal(await page("return !!q('#by option[value=mine]')"), false);
  // Nor on « See as… », which is what she sees.
  await as('jules');
  await at('as=m-fanny&c=travel', '#results .list');
  assert.equal(await page("return !!q('[data-mine]')"), false);
  await at('as=m-fanny&all', '#by');
  assert.equal(await page("return !!q('#by option[value=mine]')"), false);
});

test('ticked: her page by that order, nothing to move, and nothing of the dream she does not see', { skip }, async () => {
  await at('share', '[data-ranks]');
  assert.equal(await page("return q('[data-ranks]').checked"), false);
  await tick();
  assert.equal(await page("return q('[data-ranks]').checked"), true);
  await page("q('.orders').scrollIntoView({ block: 'center' })");
  await shot('share');
  assert.equal((await J.call('GET', '/list')).own.shares[0].ranks, true);
  await at('c=travel', '[data-mine]');
  await page("q('[data-mine]').click()");
  assert.match(await page("return q('#results .hint').textContent"), /Cet ordre est montré à : Fanny\./);
  await shot('mine');
  await as('fanny');
  await at(`l=${list}&c=travel`, '[data-mine], [data-by]');
  await page("q('[data-mine]')?.click()");
  assert.deepEqual(await shown(), ORDER);
  assert.deepEqual(await page("return [q('#order p').textContent, !!q('[data-grip]'), !!q('#results .hint')]"), [
    'Priorités de Jules',
    false,
    false,
  ]);
  await shot('theirs');
  await at(`l=${list}&all`, '#by');
  await page("const m = q('#by'); m.value = 'mine'; m.dispatchEvent(new Event('change'))");
  assert.deepEqual([await shown(), await page("return !!q('[data-grip]')")], [ORDER, false]);
  assert.doesNotMatch(await page('return document.body.textContent'), /Rien que pour moi/);
  // The same for me, with her eyes.
  await as('jules');
  await at('as=m-fanny&c=travel', '[data-mine], [data-by]');
  await page("q('[data-mine]')?.click()");
  assert.deepEqual(await shown(), ORDER);
});

test('a page read before does not undo what was chosen on another device', { skip }, async () => {
  await at('share', '[data-ranks]');
  await J.call('PUT', '/list', { shares: [{ kind: 'member', id: 'm-fanny', ranks: false }] });
  // Ticked here still, and something else is changed.
  await page("q('[data-journal]').click(); await until(() => q('#toast').textContent); await settled()");
  assert.equal((await J.call('GET', '/list')).own.shares[0].ranks, false);
  assert.equal(await page("return q('[data-ranks]').checked"), false, 'and it is shown as it is');
});

test('in a locked category: on its own page, for whoever it is open to', { skip }, async () => {
  await at('c=garden', '#gPass');
  const BY = ['Secret B', 'Secret C', 'Secret A'],
    /** The category as Fanny sees it, on « See as… »: whether there is her order, and the dreams by it. */
    seenAs = async () => {
      await page("await go('as=m-fanny&c=garden', '.seeing'); await until(() => q('.seeing ~ main #results .list'))");
      const there = await page("return !!q('[data-mine]') || q('#order p').textContent === 'Priorités de Jules'");
      if (there) await page("q('[data-mine]')?.click()");
      return [there, there && (await shown()), await page("return !!q('[data-grip]')")];
    };
  await page(`q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('.list'))`);
  assert.deepEqual(await seenAs(), [false, false, false]);
  await page("await go('garden&step=guest', '#gRanks')");
  assert.equal(await page("return q('#gRanks').checked"), false);
  await page("q('#gRanks').click(); await settled(); await until(() => !q('#gRanks').disabled)");
  assert.equal(await page("return q('#gRanks').checked"), true);
  await page("q('#gRanks').scrollIntoView({ block: 'center' })");
  await shot('locked');
  assert.deepEqual(await seenAs(), [true, BY, false]);
  await page("await go('garden&step=guest', '#gRanks'); q('#gRanks').click(); await settled(); await until(() => !q('#gRanks').disabled)");
  assert.deepEqual(await seenAs(), [false, false, false], 'off again');
  await page("await go('garden&step=guest', '#gRanks'); q('#gRanks').click(); await settled(); await until(() => !q('#gRanks').disabled)");
  await as('fanny');
  await at(`g=${garden.id}`, '#gPass');
  await page(
    `q('#gPass').value = ${JSON.stringify(FANNY)}; q('#gPass').closest('form').querySelector('.btn').click(); await until(() => q('[data-mine], [data-by]'))`,
  );
  await page("q('[data-mine]')?.click()");
  assert.deepEqual([await shown(), await page("return !!q('[data-grip]')")], [BY, false]);
  await shot('locked-theirs');
});

test('on a phone and a computer, in every language', { skip }, async () => {
  for (const [w, high] of [
    [375, 667],
    [1280, 800],
  ]) {
    await size(w, high);
    for (const f of readdirSync(new URL('../locales/ui/', import.meta.url))) {
      await cookie('lang', f.replace('.json', ''));
      await at('share', '[data-ranks]');
      assert.equal(await page('return document.documentElement.scrollWidth <= innerWidth'), true, `${f} ${w}`);
    }
  }
});
