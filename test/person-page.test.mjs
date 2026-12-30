// The menus that choose one person, in a Chrome without a window: nobody is chosen beforehand, even when there is only one, and
// the invitation to a locked category, to my partner by name or to anyone by an address, says whom and what before anything is sent.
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
/** Fanny becomes Jules's partner, or no longer is. */
const couple = on =>
  app.sql(
    'PL',
    on ? "INSERT INTO partners (member_id,partner_id) VALUES ('m-jules','m-fanny'), ('m-fanny','m-jules')" : 'DELETE FROM partners',
  );
/** Unfolds « Invite someone else… ». */
const unfold = `q('#gGuest summary').click(); await until(() => q('#gInvite').offsetHeight); `;
/** The garden's page, through its door. */
async function manage() {
  await visit(site + '/#garden&step=guest', '#gPass');
  await page(
    `q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('#gGuest details, #gGuest .btn'))`,
  );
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

test('« See as… » opens on nobody, in every language, and fit a phone', { skip }, async () => {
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

test('no partner known: it is said, and an address is asked, then read again with what it opens', { skip }, async () => {
  for (const lang of ['de', 'ru', 'ja', 'fr']) {
    await speak(lang);
    await manage();
    const over = await page(
      `${unfold} type('#gMail', 'une.adresse.vraiment.tres.longue.pour.un.telephone@exemple.test'); const a = document.documentElement.scrollWidth - innerWidth;
      q('#gInvite .btn').click(); const d = await until(() => q('dialog')); const b = [...d.querySelectorAll('*')].some(e => e.getBoundingClientRect().right > innerWidth); q('[data-no]').click(); return [a, b]`,
    );
    assert.deepEqual(over, [0, false], lang);
  }
  await manage();
  const first = await page(
    `return { text: q('#gGuest').innerText, open: q('#gGuest details').open, buttons: document.querySelectorAll('#gGuest [data-partner]').length, menu: !!q('#gGuest select'), all: q('#gGuest').textContent }`,
  );
  assert.match(first.text, /pas de partenaire/);
  assert.deepEqual([first.open, first.buttons, first.menu], [false, 0, false]);
  assert.ok(!first.all.includes('Fanny'), 'nobody of my groups is shown');
  const no =
    await page(`${unfold} const hint = q('#gInvite').innerText; q('#gInvite .btn').click(); await wait(100); const early = !!q('dialog');
    type('#gMail', ' Lea@Exemple.test '); type('#gCall', 'Léa'); q('#gInvite .btn').click(); await until(() => q('dialog'));
    return { hint, early, ask: q('dialog').innerText, on: document.activeElement.hasAttribute('data-no') }`);
  assert.deepEqual([no.early, no.on], [false, true], 'Enter alone does not invite');
  assert.match(no.hint, /serveur[\s\S]*efface[\s\S]*7 jours/);
  assert.match(no.ask, /lea@exemple\.test[\s\S]*« Jardin »[\s\S]*jusqu'à ce que vous y mettiez fin[\s\S]*votre nom : Jules/);
  await key('Enter', 13, '\r');
  const after = await page(`await until(() => !q('dialog')); await wait(200); return q('#gMail').value`);
  assert.deepEqual([after, await guest()], ['Lea@Exemple.test', null], 'what was typed stays; nobody is invited');
  // Closing the garden takes the question away with the address it holds.
  assert.equal(
    await page(
      `q('#gInvite .btn').click(); await until(() => q('dialog')); q('[data-shut]').click(); await until(() => q('#gPass')); return !!q('dialog')`,
    ),
    false,
  );
  assert.equal(await guest(), null);
});

test('a partner known: their name, no menu, and a question that names the category before anything is sent', { skip }, async () => {
  couple(true);
  for (const lang of ['de', 'ru', 'fr']) {
    await speak(lang);
    await manage();
    const r = await page(
      `const b = q('[data-partner]'); return { over: document.documentElement.scrollWidth - innerWidth, end: b.getBoundingClientRect().right, says: b.textContent, focus: document.activeElement === b }`,
    );
    assert.ok(r.over === 0 && r.end <= 375 && /Fanny/.test(r.says) && !r.focus, `${lang}: ${JSON.stringify(r)}`);
  }
  // Nobody else of the groups: no menu.
  const no = await page(`window.asks = []; window.confirm = m => { asks.push(m); return false; }; const text = q('#gGuest').innerText;
    q('[data-partner]').click(); await wait(200); return { asks, text, menu: !!q('#gGuest select') }`);
  assert.match(no.text, /Fanny est votre partenaire[\s\S]*Inviter Fanny/);
  assert.equal(no.menu, false);
  assert.equal(no.asks.length, 1);
  assert.match(no.asks[0], /Fanny.*« Jardin »[\s\S]*même groupe/);
  assert.equal(await guest(), null);
  const code = await page(`window.confirm = () => true; q('[data-partner]').click(); return (await until(() => q('.gcode'))).textContent`);
  assert.ok(code.length > 10);
  assert.equal((await guest()).member, 'm-fanny');
});

test('no longer a couple: the invitation stays as it was, and she can be given another link', { skip }, async () => {
  couple(false);
  await manage();
  const r = await page(
    `const text = q('#gGuest').innerText; await tap('#gInviteAgain'); await until(() => q('.qr')); return { text, then: q('#gGuest').innerText }`,
  );
  assert.match(r.text, /Fanny a une invitation[\s\S]*même groupe/);
  assert.match(r.then, /L'invitation pour Fanny/);
  assert.deepEqual([(await guest()).state, (await guest()).member], ['invited', 'm-fanny']);
});
