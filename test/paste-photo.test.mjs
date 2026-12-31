// « Paste a photo », in a Chrome without a window whose clipboard is made up: beside each button that adds photos, read on the
// tap alone, a picture in any of the shapes a phone gives it, and what is said when there is none.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import './keys.mjs';
import { cdp, page, PNG, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden, openMine, readGardens } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie';
const LINK = '#import&url=' + encodeURIComponent('http://127.0.0.1:1/voyages/kayak.html');
const LANGS = readdirSync(new URL('../locales/ui/', import.meta.url)).map(f => f.replace('.json', ''));
let app, site, dream, script;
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
const none = { get: () => 0, set: () => {} };
const find = async id => (await wire.call('GET', '/list')).dreams.find(d => d.id === id);
const screen = (width, height) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
const speak = lang => cdp('Network.setCookie', { name: 'lang', value: lang, url: site });

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(['jules'], '');
  site = app.base.replace('127.0.0.1', 'localhost');
  await wire.call('GET', '/list');
  await createGarden(wire, none, PASS, newCode());
  await startChrome(site, 't-jules');
  // `copied`: what each thing copied holds, by type; a string is text, and « picture » a PNG.
  const { identifier } = await cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `{ window.copied = []; window.reads = 0; window.sites = [];
      const png = Uint8Array.from(atob('${PNG.toString('base64')}'), c => c.charCodeAt(0));
      const real = window.fetch; window.fetch = (u, o) => { if (/^https?:/.test(u) || String(u).includes('/api/photo')) sites.push(String(u)); return real(u, o); };
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: () => {
        reads++; window.inTap = !!window.event && event.type === 'click';
        if (copied === 'refused') return Promise.reject(new DOMException('no', 'NotAllowedError'));
        return Promise.resolve(copied.map(x => ({ types: Object.keys(x), getType: async t => new Blob([x[t] === 'picture' ? png : x[t]], { type: t }) })));
      } } }); }`,
  });
  script = identifier;
});
after(async () => {
  await stopChrome();
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  await cdp('Storage.clearDataForOrigin', { origin: site, storageTypes: 'local_storage' });
  await speak('fr');
  await screen(375, 667);
  dream = await wire.call('POST', '/dreams', { title: 'Un rêve', category: 'travel', since: UNKNOWN });
});
const PICTURE = "[{ 'image/png': 'picture' }]";
const DATA = `data:image/png;base64,${PNG.toString('base64')}`;
/** Taps the button of a place, with this copied. */
const tapPaste = (copied, on = '') => `window.copied = ${copied}; q('${on} [data-paste]').click(); `;

test('on a dream: read on the tap alone, made lighter and sent as those chosen, each in turn', { skip }, async () => {
  await visit(`${site}/#d=${dream.id}`, '[data-paste]');
  const r =
    await page(`const before = reads; window.types = []; const real = window.fetch; window.fetch = (u, o) => { if (o?.body instanceof Blob) types.push(o.body.type); return real(u, o); };
    ${tapPaste("[{ 'image/png': 'picture', 'text/html': '<img src=\"https://exemple.test/a.png\">' }, { 'image/png': 'picture' }]")}
    const tap = inTap; await until(() => document.querySelectorAll('[data-show]').length === 2); return { before, reads, tap, types, sites }`);
  assert.deepEqual(r, { before: 0, reads: 1, tap: true, types: ['image/jpeg', 'image/jpeg'], sites: [] });
  assert.equal((await find(dream.id)).photos.length, 2);
});

test('a page with the picture in it is a picture too', { skip }, async () => {
  await visit(`${site}/#new`, '[data-paste]');
  assert.deepEqual(
    await page(`${tapPaste(`[{ 'text/html': '<p>Une image</p><img src="${DATA}">' }]`)} await until(() => q('#file').files.length === 1);
      ${tapPaste(PICTURE)} await until(() => q('#file').files.length === 2); type('#title', 'Collé'); const plant = q('#dreamForm .btn:not([type=button])'); plant.click();
      const once = plant.disabled; await until(() => q('#done')); return [once, sites]`),
    [true, []],
    'the button that sends is held, not this one: twice would plant two',
  );
  assert.equal((await wire.call('GET', '/list')).dreams.find(d => d.title === 'Collé').photos.length, 2);
});

test('no picture, only an address where there is none, or refused: said, with what to do; a site is asked only for an address', {
  skip,
}, async () => {
  await visit(`${site}/#d=${dream.id}`, '[data-paste]');
  for (const [copied, said] of [
    ['[]', /pas d'image à coller/],
    ["[{ 'text/plain': 'du texte' }]", /pas d'image à coller/],
    ["[{ 'text/html': '<b>du texte</b>', 'text/plain': 'du texte' }]", /pas d'image à coller/],
    ["[{ 'text/plain': 'https://exemple.test/a.jpg' }]", /Seule l'adresse/],
    ["[{ 'text/uri-list': 'https://exemple.test/a.jpg' }]", /Seule l'adresse/],
    ["[{ 'text/html': '<img src=\"https://exemple.test/a.jpg\">' }]", /Seule l'adresse/],
    ["'refused'", /pas pu être lue/],
  ]) {
    const r = await page(
      `sites.length = 0; q('#toast').textContent = ''; ${tapPaste(copied)} await until(() => q('#toast').textContent); return [q('#toast').textContent, sites]`,
    );
    assert.match(r[0], said, copied);
    assert.match(r[0], /choisissez-la/);
    assert.deepEqual(r[1], copied.includes('https:') ? ['/api/photo'] : []);
  }
  assert.equal((await find(dream.id)).photos.length, 0);
});

test('for the memory, on its question and then on the page; and for a link', { skip }, async () => {
  await visit(`${site}/#d=${dream.id}`, '#done');
  assert.match(
    await page(`q('#done').click(); await until(() => q('dialog [data-paste]')); ${tapPaste('[]', 'dialog')} await until(() => q('dialog [data-said]')); const said = q('dialog [data-said]').textContent;
      ${tapPaste(PICTURE, 'dialog')} await until(() => q('#dPhoto').files.length === 1); q('dialog .btn:not([type=button])').click(); await until(() => q('#undone')); return said`),
    /pas d'image/,
  );
  await page(
    `await until(() => q('#undone') && !q('dialog')); await wait(1200); ${tapPaste(PICTURE)} await until(() => document.querySelectorAll('[data-show]').length === 2)`,
  );
  assert.equal((await find(dream.id)).memoryPhotos.length, 2);
  await visit(`${site}/${LINK}`, '#foundForm');
  await page(
    `${tapPaste(PICTURE, '#found')} await until(() => q('#shot img').src.startsWith('blob:')); type('#title', 'Un lien'); q('[value=keep]').click(); await until(() => location.hash.length < 2)`,
  );
  assert.equal((await wire.call('GET', '/list')).dreams.find(d => d.own.inbox).photos.length, 1);
});

test('in a locked category: encrypted as the others; closed meanwhile, nothing comes', { skip }, async () => {
  await visit(`${site}/#c=garden`, '#gPass');
  await page(`q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('#gNotes')); await go('new&c=garden', '[data-paste]');
    type('#title', 'Secret'); ${tapPaste(PICTURE)} await until(() => q('#file').files.length === 1); q('#dreamForm .btn:not([type=button])').click(); await until(() => q('#done'))`);
  const entry = async () =>
    [...(await openMine(wire, none, (await readGardens(wire)).mine, { passphrase: PASS })).entries.values()].find(
      e => e.content.title === 'Secret',
    );
  assert.equal((await entry()).content.photos.length, 1);
  assert.equal(
    (await wire.call('GET', '/list')).dreams.some(d => d.title === 'Secret'),
    false,
  );
  await page(`let give; navigator.clipboard.read = () => new Promise(r => (give = r)); q('[data-paste]').click(); q('[data-shut]').click(); await until(() => q('#gPass'));
    give([{ types: ['image/png'], getType: async () => new Blob(['x'], { type: 'image/png' }) }]); await settled()`);
  assert.equal((await entry()).content.photos.length, 1);
});

test('where the browser cannot read a picture, no button', { skip }, async () => {
  await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: script });
  const { identifier } = await cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: "Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { readText: async () => '' } })",
  });
  await visit(`${site}/#d=${dream.id}`, '#photo');
  assert.equal(await page("return !!q('[data-paste]')"), false);
  await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });
});

test('in every language, on a phone and on an iPad, where dropping is told of too', { skip }, async () => {
  const said = new Set();
  // A browser that can: Chrome's own clipboard, which is not read here.
  for (const [width, height, iPad] of [
    [375, 667, false],
    [820, 1180, true],
  ]) {
    await screen(width, height);
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await cdp('Emulation.setEmulatedMedia', {
      features: [
        { name: 'hover', value: 'none' },
        { name: 'pointer', value: 'coarse' },
      ],
    });
    await cdp('Network.setUserAgentOverride', {
      userAgent: iPad
        ? 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15'
        : 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Mobile/15E148 Safari/604.1',
    });
    for (const lang of iPad ? ['fr', 'ru'] : LANGS) {
      await speak(lang);
      for (const [hash, on] of [
        [`#d=${dream.id}`, '.dream'],
        ['#new', '#dreamForm'],
        [LINK, '#found'],
      ]) {
        await visit(`${site}/?${lang}${iPad}${hash}`, `${on} [data-paste]`);
        const r = await page(`const b = q('${on} [data-paste]'), hint = q('${on} .hint:not(.url)'); b.scrollIntoView({ block: 'center' });
          const drop = [...document.querySelectorAll('${on} .hint')].filter(e => e.offsetHeight && e.previousElementSibling?.querySelector('[data-paste]')).length;
          return [document.documentElement.scrollWidth, b.scrollWidth <= b.clientWidth, b.offsetHeight >= 44, drop, b.textContent]`);
        assert.deepEqual(r.slice(0, 4), [width, true, true, iPad ? 1 : 0], `${lang} ${hash}`);
        said.add(r[4]);
        if (process.env.SHOTS && lang === 'fr')
          writeFileSync(`${process.env.SHOTS}/paste-${width}-${on.slice(1)}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
      }
    }
  }
  assert.equal(said.size, LANGS.length);
});
