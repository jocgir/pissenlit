// Whom to share with, by typing a name, in a Chrome without a window on a phone's width: who is suggested and nobody else, the
// keyboard, what a screen reader is given, the chips, those in none of my groups any more, drafts, every language.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';

let app, site, dream;
const call = async (method, path, body) => {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { cookie: 'pl_session=t-jules' },
    body: body && JSON.stringify(body),
  });
  assert.ok(r.ok, `${method} ${path}: ${r.status}`);
  return r.json();
};
const person = id => ({ kind: 'member', id });
const shares = async () => (await call('GET', '/list')).own.shares.map(s => s.id).sort();
const speak = lang => cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
const shot = async name => {
  if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/champ-${name}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
};
const key = async (k, vk, text) => {
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: vk, ...(text ? { text } : {}) });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: vk });
};
const DOWN = () => key('ArrowDown', 40),
  UP = () => key('ArrowUp', 38),
  ENTER = () => key('Enter', 13, '\r'),
  ESCAPE = () => key('Escape', 27),
  BACK = () => key('Backspace', 8);
let n = 0;
const at = hash => visit(`${site}/?${++n}#${hash}`, '.whom');
const FIELD = "q('.whom [data-typed]')";
const offers = () => page("return q('.offers').hidden ? null : [...document.querySelectorAll('.offers b')].map(b => b.textContent)");
const typed = text => page(`${FIELD}.focus(); type('.whom [data-typed]', ${JSON.stringify(text)})`);
const saved = () => page('await wait(50); await settled()');

const NAMES = ['Émile', 'Zoé', 'Marc-André', 'Lou', 'Béatrice', 'Simon', 'Clara', 'Noah', 'さくら', 'Анна'];
before(async () => {
  if (skip) return;
  await buildUi();
  const members = NAMES.map((name, i) => `('p-${i}','PG','${name}',NULL,NULL,0,1,0,$NOW)`).join();
  app = await startApp(
    ['jules', 'sam'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules'), ('CH','Chorale',$NOW,'acc-jules'), ('XX','Ailleurs',$NOW,'acc-sam');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('c-jules','CH','Jules','jules@exemple.test',NULL,1,1,0,$NOW),
      ('c-lou','CH','Lou',NULL,NULL,0,1,0,$NOW), ('x-sam','XX','Samuel','sam@exemple.test',NULL,1,1,0,$NOW), ${members};
    INSERT INTO families (id,group_id,name,pos) VALUES ('f-gagnon','PG','Les Gagnon',1);`,
  );
  site = app.base.replace('127.0.0.1', 'localhost');
  dream = await call('POST', '/dreams', {
    title: 'Voir les aurores',
    category: 'nature',
    since: UNKNOWN,
    audience: 'some',
    shares: [person('p-1')],
  });
  await startChrome(site, 't-jules');
  // As the window in front: else nothing hears that it has the keyboard.
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
});
after(async () => {
  await stopChrome();
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  await speak('fr');
  await cdp('Storage.clearDataForOrigin', { origin: site, storageTypes: 'local_storage' });
  app.sql('PL', "UPDATE members SET active=1 WHERE id='c-jules'");
  await call('PUT', '/list', { shares: [] });
  await call('PUT', '/dreams/' + dream.id, { audience: 'some', shares: [person('p-1')] });
});

test('before typing, a few; typed, any part of a name, without accents nor case; never anyone else', { skip }, async () => {
  await at('share');
  assert.equal(await offers(), null);
  await shot('vide');
  await page(`${FIELD}.focus()`);
  assert.deepEqual(await offers(), ['Zoé', 'Chorale (tout le groupe)', 'Famille Tremblay (tout le groupe)']);
  await typed('EMI');
  assert.deepEqual(await offers(), ['Émile']);
  await typed('andré marc');
  assert.deepEqual(await offers(), ['Marc-André']);
  await typed('ga');
  assert.match(await page("return q('.offers').textContent"), /Les Gagnon.*Sous-groupe : Famille Tremblay/);
  await shot('suggestions');
  await typed('さく');
  assert.deepEqual(await offers(), ['さくら']);
  await typed('анна');
  assert.deepEqual(await offers(), ['Анна']);
  // The same name in two groups: told apart.
  await typed('lou');
  assert.deepEqual(await page("return [...document.querySelectorAll('.offers small')].map(b => b.textContent)"), [
    'Chorale',
    'Famille Tremblay',
  ]);
  // An address says nothing of whoever has it: it is offered to be invited, no more.
  await typed('Sam@exemple.test');
  assert.deepEqual(await offers(), ['Inviter sam@exemple.test']);
  for (const t of ['samuel', 'ailleurs', 'sam@exemple', 'jules']) {
    await typed(t);
    assert.deepEqual(await offers(), [], t);
  }
  assert.deepEqual(await shares(), [], 'typing saves nothing');
});

test('with the keyboard alone: arrows, Enter, Escape, Backspace', { skip }, async () => {
  await at('share');
  await page(`${FIELD}.focus()`);
  await ESCAPE();
  assert.equal(await offers(), null);
  await DOWN();
  await DOWN();
  await UP();
  const r = await page(
    `const o = q('.offers [aria-selected=true]'); return [o.querySelector('b').textContent, o.id === ${FIELD}.getAttribute('aria-activedescendant'), ${FIELD}.getAttribute('aria-expanded')]`,
  );
  assert.deepEqual(r, ['Zoé', true, 'true']);
  await ENTER();
  await saved();
  assert.deepEqual(
    [await shares(), await page("return [chosen('#with'), document.activeElement.dataset.typed, q('.whom [role=status]').textContent]")],
    [['p-1'], [['p-1'], '', 'Ajouté : Zoé']],
  );
  for (const c of 'cla') await key(c, c.toUpperCase().charCodeAt(0), c);
  await ENTER();
  await saved();
  assert.deepEqual(await shares(), ['p-1', 'p-6']);
  // Nothing typed: Enter takes nothing.
  await ENTER();
  // Back to the last chip first; taken away only when it is pressed again.
  await BACK();
  assert.equal(await page('return document.activeElement.getAttribute("aria-label")'), 'Retirer : Clara');
  await saved();
  assert.deepEqual(await shares(), ['p-1', 'p-6']);
  await BACK();
  await saved();
  assert.deepEqual([await shares(), await page('return document.activeElement.dataset.id')], [['p-1'], 'p-1']);
});

test('a touch takes one; a whole group takes the place of its people, and says so of them', { skip }, async () => {
  await at('share');
  const tap = async s => {
    const p = await page(`const r = ${s}.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }`);
    for (const type of ['mousePressed', 'mouseReleased'])
      await cdp('Input.dispatchMouseEvent', { type, ...p, button: 'left', clickCount: 1 });
  };
  await typed('noah');
  await tap("q('.offers [role=option]')");
  await typed('lou');
  await tap("q('.offers [role=option]')");
  await saved();
  assert.deepEqual(await shares(), ['c-lou', 'p-7']);
  assert.match(await page("return q('#with .picks').textContent"), /Lou ?Chorale/);
  await shot('choisis');
  await page("pick('#with', 'tremblay')");
  await saved();
  assert.deepEqual(
    [await shares(), await page("return chosen('#with')")],
    [
      ['PG', 'c-lou'],
      ['c-lou', 'PG'],
    ],
  );
  await typed('noah');
  assert.match(await page("return q('.offers [aria-disabled]').textContent"), /Déjà avec tout le groupe Famille Tremblay/);
  await ENTER();
  await saved();
  assert.deepEqual(await shares(), ['PG', 'c-lou']);
});

test('« See everyone »: all of them, and as high as the screen allows', { skip }, async () => {
  await at('share');
  await page("q('[data-everyone]').click()");
  assert.equal((await offers()).length, NAMES.length + 4);
  const [top, bottom] = await page("const r = q('.offers').getBoundingClientRect(); return [r.top, r.bottom]");
  assert.ok(top > 0 && bottom <= 667, `${top} ${bottom}`);
  await shot('tout-le-monde');
  // The keyboard of a phone takes half of it: the suggestions stay above.
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 360, deviceScaleFactor: 1, mobile: true });
  await page(`${FIELD}.blur(); ${FIELD}.focus(); await wait(100)`);
  const low = await page("return q('.offers').getBoundingClientRect().bottom");
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
  assert.ok(low <= 360, String(low));
});

test('a group I am no longer in: still shown, does not stop another change, and can be taken away', { skip }, async () => {
  await call('PUT', '/list', { shares: [person('c-lou'), person('p-0')] });
  await call('PUT', '/dreams/' + dream.id, { shares: [person('c-lou'), person('p-0')] });
  app.sql('PL', "UPDATE members SET active=0 WHERE id='c-jules'");
  await at('share');
  assert.match(await page("return q('#with .picks').textContent"), /Lou.*N'est plus dans vos groupes/);
  await page("pick('#with', 'clara')");
  await saved();
  assert.deepEqual(await shares(), ['p-0', 'p-6']);
  // In a dream's form, taking them away is a change by itself.
  await at('edit=' + dream.id);
  await page("q('#some [data-id=c-lou]').click(); save(); await until(() => location.hash.startsWith('#d='))");
  const d = (await call('GET', '/list')).dreams[0];
  assert.deepEqual(
    d.own.shares.map(s => s.id),
    ['p-0'],
  );
});

test('the form: what is typed never sends it, and a draft keeps those chosen, one from before too', { skip }, async () => {
  await at('edit=' + dream.id);
  await typed('rien de tel');
  await ENTER();
  assert.match(await page("return location.hash + chosen('#some')"), /^#edit.*p-1$/);
  await page("pick('#some', 'clara')");
  await at('edit=' + dream.id);
  assert.deepEqual(await page(`return [chosen('#some'), ${FIELD}.value]`), [['p-1', 'p-6'], '']);
  await page(`const k = Object.keys(localStorage).find(x => x.includes('${dream.id}')), d = JSON.parse(localStorage[k]), f = d.fields ?? d;
    delete f.whom; Object.assign(f, { 'member:p-1': false, 'member:p-2': true, 'group:CH': true }); localStorage[k] = JSON.stringify(d)`);
  await at('edit=' + dream.id);
  assert.deepEqual((await page("return chosen('#some')")).sort(), ['CH', 'p-2']);
  await page("q('#cancel').click()");
});

test('in no group any more: those it is shared with still show, and go one and all', { skip }, async () => {
  await call('PUT', '/list', { shares: [person('p-1')] });
  app.sql('PL', "UPDATE members SET active=0 WHERE id IN ('m-jules','c-jules')");
  try {
    await at('share');
    assert.deepEqual(await page("return [chosen('#with'), q('#with .ask').hidden]"), [['p-1'], false]);
    await page("q('#with [data-id=p-1]').click()");
    await saved();
    assert.deepEqual(await shares(), []);
    await at('edit=' + dream.id);
    assert.deepEqual(await page("return [chosen('#some'), q('[name=audience]:checked').value]"), [['p-1'], 'some']);
  } finally {
    app.sql('PL', "UPDATE members SET active=1 WHERE id='m-jules'");
  }
});

test('one save refused: what was chosen after it is not sent either, and the page shows what is so', { skip }, async () => {
  await at('share');
  await page(`const real = window.fetch; let first = true, go; const wait2 = new Promise(r => { go = r; });
    window.fetch = async (u, o) => { if (o?.method === 'PUT' && first) { first = false; await wait2; return new Response('{"error":"Non","code":"x"}', { status: 500 }); } return real(u, o); };
    pick('#with', 'clara'); await wait(20); pick('#with', 'noah'); go(); await until(() => q('#toast').classList.contains('bad') && !chosen('#with').length); await wait(200); window.fetch = real`);
  assert.deepEqual([await shares(), await page("return chosen('#with')")], [[], []]);
});

test('Enter while composing in Safari takes nobody; a name left typed is not sent as if chosen; the same names told apart', {
  skip,
}, async () => {
  await at('share');
  await page(
    `${FIELD}.focus(); type('.whom [data-typed]', 'cla'); const e = new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, cancelable: true }); ${FIELD}.dispatchEvent(e)`,
  );
  await saved();
  assert.deepEqual(await shares(), []);
  // Whole group taken by mistake, then taken away: its people are back.
  await page("pick('#with', 'clara'); pick('#with', 'lou')");
  await page("pick('#with', 'chorale'); q('#with [data-id=CH]').click()");
  await saved();
  assert.deepEqual(await shares(), ['c-lou', 'p-6']);
  assert.ok(
    (await page("return [...document.querySelectorAll('#with .pick button')].map(b => b.getAttribute('aria-label'))")).includes(
      'Retirer : Lou (Chorale)',
    ),
  );
  await at('edit=' + dream.id);
  await typed('clara');
  await page("q('#dreamForm').requestSubmit()");
  assert.match(await page("return location.hash + q('[data-left]').textContent"), /^#edit.*Choisissez un nom/);
});

test('a phone on its side: the suggestions are in sight', { skip }, async () => {
  await cdp('Emulation.setDeviceMetricsOverride', { width: 740, height: 360, deviceScaleFactor: 1, mobile: true });
  try {
    await at('edit=' + dream.id);
    await page(`${FIELD}.scrollIntoView({ block: 'end' }); ${FIELD}.focus(); type('.whom [data-typed]', 'a'); await wait(100)`);
    const [top, bottom] = await page("const r = q('.offers').getBoundingClientRect(); return [r.top, r.bottom]");
    assert.ok(top >= 0 && bottom <= 360, `${top} ${bottom}`);
  } finally {
    await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
  }
});

test('a screen reader: a named combobox and its list; and every language on a phone', { skip }, async () => {
  const labels = new Set();
  await call('PUT', '/list', { shares: [person('p-0'), { kind: 'family', id: 'f-gagnon' }] });
  for (const lang of readdirSync(new URL('../locales/ui/', import.meta.url)).map(f => f.replace('.json', ''))) {
    await speak(lang);
    await at('share');
    await typed('a');
    const tree = (await cdp('Accessibility.getFullAXTree')).nodes.filter(x => !x.ignored),
      of = role => tree.filter(x => x.role?.value === role),
      box = of('combobox').find(x => x.name?.value !== '' && x.properties?.some(p => p.name === 'expanded' && p.value.value === true));
    assert.ok(box, lang);
    labels.add(box.name.value);
    assert.ok(
      box.properties.some(p => p.name === 'activedescendant'),
      lang,
    );
    assert.ok(of('listbox')[0].name.value && of('option').length > 3, lang);
    assert.equal(await page('return document.documentElement.scrollWidth'), 375, lang);
  }
  assert.equal(labels.size, 12);
});
