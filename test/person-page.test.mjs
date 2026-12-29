// The menus that choose one person, in a Chrome without a window: nobody is chosen beforehand, even when there is only one, and
// the invitation to a locked category names the person and the category before anything is sent.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import './keys.mjs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden, readGardens } from '../src/ui/garden/vault.ts';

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
const guest = async () => (await readGardens(wire)).mine.guest;

before(async () => {
  if (skip) return;
  await buildUi();
  // Fanny is the only other person there is.
  app = await startApp(
    ['jules', 'fanny'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW);`,
  );
  site = app.base.replace('127.0.0.1', 'localhost');
  await createGarden(wire, { get: () => 0, set: () => {} }, PASS, newCode());
  await startChrome(site, 't-jules');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
});
after(async () => {
  await stopChrome();
  app?.stop();
});

const speak = lang => cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
/** The garden's page, through its door. */
async function manage() {
  await visit(site + '/#garden', '#gPass');
  await page(`q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('#gInvite'))`);
}
const key = async (k, code, text) => {
  for (const type of ['keyDown', 'keyUp'])
    await cdp('Input.dispatchKeyEvent', { type, key: k, windowsVirtualKeyCode: code, ...(text && type === 'keyDown' ? { text } : {}) });
};
/** What a menu says, to the eye and to a screen reader, and whether it can be sent. */
const state = form => `(() => { const f = q('${form}'), m = f.querySelector('select'), o = m.selectedOptions[0];
  return { value: m.value, says: o?.text, choice: !!o && !o.disabled, label: m.getAttribute('aria-label'), off: f.querySelector('button').disabled,
    people: [...m.options].filter(x => !x.disabled).map(x => x.text) }; })()`;
const nobody = (r, says, people) =>
  assert.deepEqual(r, { value: '', says, choice: false, label: 'Personne', off: true, people: people ?? ['Fanny'] });

test('« See as… » and the invitation open on nobody, in every language, and fit a phone', { skip }, async () => {
  assert.equal(LANGS.length, 12);
  const said = new Set();
  const look = async (form, lang) => {
    const r =
      await page(`const f = q('${form}'), b = f.querySelector('button').getBoundingClientRect(), m = f.querySelector('select').getBoundingClientRect();
      return { ...${state(form)}, over: document.documentElement.scrollWidth - innerWidth, end: b.right, high: Math.min(b.height, m.height), cut: [...f.children].filter(e => { const w = e.offsetWidth; e.style.cssText = 'width: max-content; flex: none'; const all = e.offsetWidth; e.style.cssText = ''; return all > w + 1; }).length }`);
    assert.deepEqual([r.value, r.choice, r.off, r.over, r.cut], ['', false, true, 0, 0], `${lang} ${form}`);
    assert.ok(r.says && r.end <= 375 && r.high >= 44, `${lang} ${form}: ${JSON.stringify(r)}`);
    said.add(r.says);
  };
  for (const lang of LANGS) {
    await speak(lang);
    await visit(site + '/#share', '#seeAs');
    await look('#seeAs', lang);
    // The same menu: its door is slow to open, so the longest words only.
    if (!['fr', 'de', 'ru'].includes(lang)) continue;
    await manage();
    await look('#gInvite', lang);
  }
  assert.equal(said.size, 12, [...said].join(' '));
  await speak('fr');
});

test('« See as… »: chosen and opened with the keyboard alone, never without a choice', { skip }, async () => {
  await visit(site + '/#share', '#seeAs');
  nobody(await page(`return ${state('#seeAs')}`), 'Choisir une personne…');
  // Whatever sends the form, nothing goes anywhere.
  await page(`q('#seeAs').requestSubmit(); q('#seeAs').dispatchEvent(new Event('submit', { cancelable: true })); q('#who').focus()`);
  await key('Tab', 9);
  assert.deepEqual(await page(`return [location.hash, document.activeElement === q('#seeAs button')]`), ['#share', false]);
  await page(`q('#who').focus()`);
  await key('f', 70, 'f');
  const r = await page(`await until(() => !q('#seeAs button').disabled); return ${state('#seeAs')}`);
  assert.deepEqual([r.value, r.says, r.off], ['m-fanny', 'Fanny', false]);
  await key('Tab', 9);
  assert.ok(await page(`return document.activeElement === q('#seeAs button')`));
  await key('Enter', 13, '\r');
  assert.match(await page(`await until(() => location.hash !== '#share'); return location.hash`), /^#as=m-fanny/);
});

test('sharing: nothing is ticked beforehand, and what was saved still shows', { skip }, async () => {
  const ticked = `[...document.querySelectorAll('[data-share]')].filter(c => c.checked).map(c => c.dataset.id)`;
  await visit(site + '/#share', '#with [data-share]');
  assert.deepEqual(await page(`return ${ticked}`), []);
  await visit(site + '/#new', '#some [data-share]');
  assert.deepEqual(await page(`return [${ticked}, q('[name=audience]:checked').value]`), [[], 'private']);
  await wire.call('PUT', '/list', { shares: [{ kind: 'member', id: 'm-fanny' }] });
  await wire.call('PUT', '/list/link', { on: true });
  await visit(site + '/#share', '#with [data-share]');
  assert.deepEqual(await page(`return ${ticked}`), ['m-fanny']);
  // The secret link is one of the choices, not the one made.
  nobody(await page(`return ${state('#seeAs')}`), 'Choisir une personne…', ['Lien secret', 'Fanny']);
});

test('the invitation: names the person and the category first, and sends nothing without a yes', { skip }, async () => {
  await manage();
  nobody(await page(`return ${state('#gInvite')}`), 'Choisir une personne…');
  const pick = `const m = q('#gWho'); m.value = 'm-fanny'; m.dispatchEvent(new Event('change', { bubbles: true })); `;
  const no = await page(`window.asks = []; window.confirm = m => { asks.push(m); return false; };
    q('#gInvite').dispatchEvent(new Event('submit', { cancelable: true })); const early = asks.length;
    ${pick} q('#gInvite button').click(); await wait(300); return { early, asks, ...${state('#gInvite')} }`);
  assert.equal(no.early, 0);
  assert.equal(no.asks.length, 1);
  assert.match(no.asks[0], /Fanny.*« Jardin »/);
  assert.deepEqual([no.value, no.off, await guest()], ['m-fanny', false, null], 'the choice stays; nobody is invited');
  const code = await page(`window.confirm = () => true; q('#gInvite button').click(); return (await until(() => q('.gcode'))).textContent`);
  assert.ok(code.length > 10);
  assert.equal((await guest()).member, 'm-fanny');
});
