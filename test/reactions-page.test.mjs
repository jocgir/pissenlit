// Reactions on a dream's page, in a Chrome without a window: the row one chooses from, the pills and who they are from, by touch,
// mouse and keyboard, the dot of a new one, « See as… », and what is said before they are lost. Made-up people.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { center, middle, touch } from './touch.mjs';
import { buildUi } from './ui.mjs';
import { LANGS } from 'descaps-common/i18n';
import { uiText } from './catalogs.ts';

const fr = uiText('fr');
let app, site, list;
const D = {};
async function call(method, path, body, who = 't-jules') {
  const r = await fetch(app.base + '/api' + path, { method, headers: { cookie: `pl_session=${who}` }, body: body && JSON.stringify(body) });
  assert.ok(r.ok, `${method} ${path}: ${r.status}`);
  return r.json();
}
const plant = async (title, more = { audience: 'list' }) => {
  D[title] = (await call('POST', '/dreams', { title, category: 'joy', since: { kind: 'unknown', at: null }, ...more })).id;
};
const talk = (title, who) => call('GET', `/dreams/${D[title]}/talk`, undefined, who);
const say = async (title, text, who = 't-fanny') => {
  const { me, name } = await talk(title, who);
  return (await call('POST', `/dreams/${D[title]}/talk`, { text, me, name }, who)).messages.at(-1).id;
};
const react = async (title, on, emoji, who = 't-fanny') => {
  const { me, name } = await talk(title, who);
  return call('PUT', `/dreams/${D[title]}/reactions`, { on, emoji, me, name }, who);
};
const rows = title =>
  app.sql('DB', `SELECT account, emoji FROM dream_reactions WHERE dream_id='${D[title]}' ORDER BY pos`).map(r => `${r.account} ${r.emoji}`);
const as = who => cdp('Network.setCookie', { name: 'pl_session', value: who, url: site });
const phone = () => cdp('Emulation.setDeviceMetricsOverride', { width: 320, height: 640, deviceScaleFactor: 1, mobile: true });
const key = async (k, code = k) => {
  for (const type of ['keyDown', 'keyUp'])
    await cdp('Input.dispatchKeyEvent', {
      type,
      key: k,
      code,
      windowsVirtualKeyCode: { Enter: 13, Escape: 27, Tab: 9 }[k],
      ...(k === 'Enter' && type === 'keyDown' ? { text: '\r' } : {}),
    });
};
const hers = title => `${site}/#l=${list}&d=${D[title]}`;
const outside = () =>
  page(
    "const r = q('.reacting').getBoundingClientRect(); return r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight",
  );

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(
    ['jules', 'fanny', 'lea'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW),
      ('m-lea','PG','<b>Léa</b>','lea@exemple.test',NULL,0,1,0,$NOW);`,
  );
  site = app.base.replace('127.0.0.1', 'localhost');
  await call('GET', '/list');
  await call('PUT', '/list', { shares: [{ kind: 'group', id: 'PG' }] });
  for (const t of ['Aurores', 'Piano', 'Fjord', 'Voile', 'Clavier', 'Langues', 'Perdu', 'Tablette']) await plant(t);
  list = (await call('GET', '/shared', undefined, 't-fanny'))[0].id;
  await startChrome(site, 't-jules');
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
});
after(async () => {
  await stopChrome();
  await app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  app.sql('DB', 'DELETE FROM dream_sends; DELETE FROM dream_reaction_sends');
  await phone();
  await as('t-jules');
  await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
});

test('to a dream: the row says who will see it; the same again takes it away, another takes its place', { skip }, async () => {
  await react('Aurores', null, '❤️', 't-lea');
  await as('t-fanny');
  await visit(hers('Aurores'), '#reactions .react');
  await page("q('#reactions .react').click(); await until(() => q('.reacting'))");
  assert.equal(await page("return q('.reacting .hint').textContent"), fr('react.seenBy', { name: 'Fanny' }));
  assert.equal(await outside(), false);
  const choose = e => page(`q('.reacting [data-emoji="${e}"]').click(); await until(() => !q('.reacting')); await settled()`);
  await choose('🙋');
  assert.deepEqual(rows('Aurores'), ['acc-lea ❤️', 'acc-fanny 🙋']);
  const pills = () =>
    page("return [...document.querySelectorAll('#reactions .pill')].map(b => b.textContent + (b.matches('.mine') ? '*' : ''))");
  assert.deepEqual(await pills(), ['❤️ 1', '🙋 1*']);
  await page("q('#reactions .react').click(); await until(() => q('.reacting'))");
  assert.equal(await page("return q('.reacting [aria-pressed=true]').dataset.emoji"), '🙋');
  // « + »: more of them, still on the screen.
  await page("q('[data-more]').click()");
  assert.equal(await outside(), false);
  await choose('🌈');
  assert.deepEqual(await pills(), ['❤️ 1', '🌈 1*']);
  await page("q('#reactions .react').click(); await until(() => q('.reacting'))");
  await choose('🌈');
  assert.deepEqual(rows('Aurores'), ['acc-lea ❤️']);
});

test('a pill says who, in words; its owner takes one away, and has no button on their own dream', { skip }, async () => {
  await react('Piano', null, '❤️', 't-lea');
  await react('Piano', null, '❤️');
  await visit(`${site}/#d=${D.Piano}`, '#reactions .pill');
  assert.equal(await page("return !!q('#reactions .react')"), false);
  assert.equal(await page("return q('#reactions .pill').title"), '<b>Léa</b> et Fanny');
  await page("q('#reactions .pill').click(); await until(() => q('.reacting'))");
  assert.deepEqual(await page("return [...document.querySelectorAll('.reacting li span')].map(e => e.textContent)"), [
    '<b>Léa</b>',
    'Fanny',
  ]);
  // Pressed again, it closes; so does a touch elsewhere.
  const press = async on => {
    const at = await middle(on);
    await touch('touchStart', at);
    await touch('touchEnd');
  };
  await press("q('#reactions .pill')");
  await page("await until(() => !q('.reacting'))");
  await page("q('#reactions .pill').click(); await until(() => q('.reacting'))");
  await press("q('.dream h1')");
  await page("await until(() => !q('.reacting'))");
  await page(
    "q('#reactions .pill').click(); (await until(() => q('.reacting [data-unreact]'))).click(); await until(() => !q('.reacting')); await settled()",
  );
  assert.deepEqual(rows('Piano'), ['acc-fanny ❤️']);
});

test('a long press on a message opens the row, and lets one copy it; not once the discussion is closed', { skip }, async () => {
  await say('Fjord', 'Viens voir');
  await visit(`${site}/#d=${D.Fjord}`, '.said .react');
  assert.equal(await page("return getComputedStyle(q('.said .react')).opacity"), '1', 'always there on a touch screen');
  await center("q('.said')");
  const hold = async () => {
    await touch('touchStart', await middle("q('.said .text')"));
    await page('await wait(700)');
    await touch('touchEnd');
    await page('await wait(100)');
  };
  await hold();
  assert.equal(await page("return !!q('.reacting [data-copy]')"), true, 'still there once the finger is lifted');
  assert.equal(await outside(), false);
  await page(`q('.reacting [data-emoji="👏"]').click(); await until(() => q('.said .pill')); await settled()`);
  assert.deepEqual(rows('Fjord'), ['acc-jules 👏']);
  await call('PUT', `/dreams/${D.Fjord}/talk`, { closed: true });
  await visit(`${site}/#d=${D.Fjord}`, '.said .pill');
  await hold();
  assert.equal(await page("return !!q('.reacting, .said .react')"), false);
  // Mine still goes, by its pill.
  await page("q('.said .pill').click(); (await until(() => q('.reacting [data-unreact]'))).click(); await until(() => !q('.said .pill'))");
  assert.deepEqual(rows('Fjord'), []);
});

/**
 * A finger as Safari has it on an iPad or an iPhone, which Chrome's own does not do (test/inplace-page.test.mjs): the mouse's
 * events come once it is up, and the focus goes to no button, but to what holds it and may have the focus, or nowhere.
 */
const ipad = on =>
  page(`const e = ${on}; e.scrollIntoView({ block: 'nearest' });
    const r = e.getBoundingClientRect(), at = { bubbles: true, cancelable: true, composed: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
    const finger = { ...at, pointerType: 'touch', pointerId: 7, isPrimary: true };
    e.dispatchEvent(new PointerEvent('pointerdown', finger));
    await wait(40);
    e.dispatchEvent(new PointerEvent('pointerup', finger));
    await wait(60);
    if (e.dispatchEvent(new MouseEvent('mousedown', at))) {
      const to = e.closest('textarea, [tabindex]');
      if (to) to.focus({ preventScroll: true }); else document.activeElement.blur();
    }
    e.dispatchEvent(new MouseEvent('mouseup', at));
    e.dispatchEvent(new MouseEvent('click', { ...at, detail: 1 }));
    await wait(80)`);
const open = () => page("return !!q('.reacting')");

test('on an iPad, where the focus goes to no button: the row and its « + » stay, and what is touched is chosen', { skip }, async () => {
  await say('Tablette', 'Viens voir');
  // Without the window's own focus, the page is told of none.
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  // The page itself may have the focus, once the keyboard was given back to it.
  for (const holds of [false, true]) {
    await as('t-fanny');
    await visit(hers('Tablette'), '#reactions .react', '.said .react');
    if (holds) await page("q('main').tabIndex = -1");
    for (const [where, on] of [
      ['#reactions', null],
      ['.said', 'message'],
    ]) {
      const button = `q('${where} .react')`;
      // From what one was typing: the keyboard goes away, and the window may change its size.
      await ipad("q('#say textarea')");
      await ipad(button);
      assert.equal(await open(), true, where);
      await page("dispatchEvent(new Event('resize')); await wait(50)");
      assert.equal(await open(), true, `the keyboard put away, ${holds}`);
      await ipad("q('.reacting .hint')");
      await ipad("q('.reacting [data-more]')");
      assert.equal(await page("return q('.reacting [data-all]').hidden"), false);
      assert.equal(await outside(), false);
      await page('document.activeElement.blur(); await wait(50)');
      await ipad(`q('.reacting [data-emoji="🌈"]')`);
      await page(`await until(() => !q('.reacting') && q('${where} .pill.mine')); await settled()`);
      assert.equal(rows('Tablette').filter(r => r === 'acc-fanny 🌈').length, on ? 2 : 1);
      // Its own button closes it, and does not open it again; the same for a pill, whose × takes it away.
      await ipad(button);
      await ipad(button);
      assert.equal(await open(), false, `closed by its button, ${holds}`);
      await ipad(`q('${where} .pill')`);
      await ipad(`q('${where} .pill')`);
      assert.equal(await open(), false, `closed by its pill, ${holds}`);
      await ipad(`q('${where} .pill')`);
      await ipad("q('.reacting b')");
      if (!on) continue;
      for (const w of ['.said', '#reactions']) {
        if (!(await open())) await ipad(`q('${w} .pill')`);
        await ipad("q('[data-unreact]')");
        await page(`await until(() => !q('.reacting') && !q('${w} .pill')); await settled()`);
      }
      assert.deepEqual(rows('Tablette'), []);
    }
    // Pressed long: the finger goes up on an open row, then the focus goes away.
    await ipad("q('#say textarea')");
    await center("q('.said')");
    await touch('touchStart', await middle("q('.said .text')"));
    await page("await until(() => q('.reacting [data-copy]')); await wait(100)");
    await touch('touchEnd');
    await page(`await wait(60); ${holds ? "q('main').focus({ preventScroll: true })" : 'document.activeElement.blur()'}; await wait(80)`);
    assert.equal(await open(), true, `pressed long, ${holds}`);
    await ipad("q('.reacting [data-more]')");
    await ipad(`q('.reacting [data-emoji="🌈"]')`);
    await page("await until(() => !q('.reacting') && q('.said .pill.mine')); await settled()");
    assert.deepEqual(rows('Tablette'), ['acc-fanny 🌈']);
    await ipad("q('.said .pill')");
    await ipad("q('[data-unreact]')");
    await page("await until(() => !q('.said .pill')); await settled()");
    // A finger elsewhere closes it.
    await ipad("q('.said .react')");
    await ipad("q('.dream h1')");
    assert.equal(await open(), false);
  }
});

test('by the keyboard: opened, chosen, closed, and back where one was', { skip }, async () => {
  await say('Clavier', 'Un mot');
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1200, height: 800, deviceScaleFactor: 1, mobile: false });
  try {
    await visit(`${site}/#d=${D.Clavier}`, '.said .react');
    await page("q('.said .react').focus()");
    await key('Enter');
    await page("await until(() => q('.reacting')?.contains(document.activeElement))");
    await key('Escape');
    assert.equal(await page("await until(() => !q('.reacting')); return document.activeElement.matches('.said .react')"), true);
    await key('Enter');
    await page("await until(() => q('.reacting')?.contains(document.activeElement))");
    await key('Enter');
    await page("await until(() => q('.said .pill')); await until(() => document.activeElement.matches('.said .react'))");
    assert.deepEqual(rows('Clavier'), ['acc-jules ❤️']);
    assert.equal(await page("return q('.said .pill').getAttribute('aria-label')"), `❤️ 1 (${fr('talk.you')})`);
    // Refused, or taken away by its ×: the focus is not lost.
    app.sql(
      'DB',
      `INSERT INTO dream_reaction_sends (account,at) WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM k WHERE i<99) SELECT 'acc-jules', '${new Date().toISOString()}' FROM k`,
    );
    await key('Enter');
    await page(`(await until(() => q('.reacting [data-emoji="😮"]'))).focus()`);
    await key('Enter');
    await page("await until(() => q('#toast.bad') && !q('.reacting') && document.activeElement.matches('.said .react'))");
    await page("q('.said .pill').focus()");
    await key('Enter');
    await page("(await until(() => q('[data-unreact]'))).focus()");
    await key('Enter');
    await page("await until(() => !q('.said .pill') && document.activeElement.matches('.said .react'))");
    // Closed while the row was open: the row goes with the button.
    await page(
      "hold('/talk'); q('#talkClose').click(); await asked('/talk'); q('.said .react').click(); await until(() => q('.reacting')); free('/talk'); await until(() => !q('#say'))",
    );
    assert.equal(await page("return !!q('.reacting')"), false);
  } finally {
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: true });
  }
});

test('the dot, until what is new has been on screen', { skip }, async () => {
  const m = await say('Voile', 'De Jules', 't-jules');
  await react('Voile', null, '❤️');
  await react('Voile', m, '😂');
  await visit(`${site}/#c=joy`, '.list .dot');
  assert.equal(await page("return entry('Voile').querySelector('.dot').textContent"), fr('talk.unread'));
  await page(
    "entry('Voile').click(); await until(() => q('.said .pill')); q('#reactions').scrollIntoView(); await wait(200); q('.said .pill').scrollIntoView(); await wait(200); await settled()",
  );
  assert.equal((await call('GET', '/list')).dreams.find(d => d.id === D.Voile).unread, undefined);
  await page("location.hash = 'c=joy'; await until(() => entry('Voile'))");
  assert.equal(await page("return !!entry('Voile').querySelector('.dot')"), false);
});

test('« See as… » shows them, with nothing to do; the secret link shows none', { skip }, async () => {
  const m = await say('Perdu', 'Un mot');
  await react('Perdu', null, '😮');
  await react('Perdu', m, '👏', 't-lea');
  await visit(`${site}/#as=m-fanny&d=${D.Perdu}`, '#reactions .pill', '.said .pill');
  await page("q('#reactions .pill').click(); await until(() => q('.reacting'))");
  assert.equal(await page("return document.querySelectorAll('.react, [data-unreact], [data-press]').length"), 0);
  await page("q('#reactions').scrollIntoView(); await wait(200); q('.said .pill').scrollIntoView(); await wait(200); await settled()");
  assert.equal((await call('GET', '/list')).dreams.find(d => d.id === D.Perdu).unread, true, 'nothing is marked as seen there');
  // The same pills, and the same names, as that person has.
  const pills = () => page("return [...document.querySelectorAll('.pill')].map(b => b.textContent)"),
    shown = await pills(),
    names = await page("return q('.said .pill').title");
  await as('t-fanny');
  await visit(hers('Perdu'), '#reactions .pill', '.said .pill');
  assert.deepEqual([await pills(), await page("return q('.said .pill').title")], [shown, names]);
  await as('t-jules');
  // What that person has lost, though its owner still has the reactions.
  await plant('Repris');
  await react('Repris', null, '❤️');
  await call('PUT', `/dreams/${D.Repris}`, { audience: 'private' });
  await visit(`${site}/#d=${D.Repris}`, '#reactions .pill');
  await visit(`${site}/#as=m-fanny&d=${D.Repris}`, 'main');
  await page('await settled()');
  assert.equal(await page("return !!q('#reactions, .pill') || document.body.textContent.includes('Repris')"), false);
  const { link } = await call('PUT', '/list/link', { on: true });
  await visit(`${site}/#s=${link}&d=${D.Perdu}`, '.dream h1');
  await page('await settled()');
  assert.equal(await page("return !!q('#reactions, .pill, .react')"), false);
});

test('nothing goes past the screen of a small phone, in any language', { skip }, async () => {
  await say('Langues', 'Un mot', 't-jules');
  await as('t-fanny');
  for (const lang of LANGS) {
    await cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
    await visit(hers('Langues'), '#reactions .react', '.said .react');
    await page(
      "q('.said .react').scrollIntoView({ block: 'center' }); q('.said .react').click(); (await until(() => q('[data-more]'))).click()",
    );
    assert.equal(await outside(), false, lang);
    assert.ok((await page('return document.documentElement.scrollWidth - innerWidth')) <= 0, lang);
  }
});

test('a box edited in place and the row leave each other alone: both are saved, and Escape is for the row first', { skip }, async () => {
  await plant('Boîtes', { audience: 'list', note: 'Première note' });
  await say('Boîtes', 'Bravo');
  const tap = async on => {
    await center(on);
    await touch('touchStart', await middle(on));
    await touch('touchEnd');
  };
  const field = k => `[...document.querySelectorAll('[data-field]')].find(e => e.dataset.field.startsWith('${k}'))`;
  const edit = k => page(`${field(k)}.querySelector('[data-edit]').click(); await until(() => ${field(k)}.querySelector('.inplace'))`);
  const mine = async () => (await call('GET', '/list')).dreams.find(d => d.id === D.Boîtes);
  const face = "q('#talk .said .react')";
  const choose = async e => {
    await page("await until(() => q('.reacting'))");
    await tap(`q('.reacting [data-emoji="${e}"]')`);
    await page("await until(() => !q('.reacting')); await settled()");
  };
  const words = `const t = q('.inplace textarea'); t.value = `,
    typed = `; t.dispatchEvent(new Event('input', { bubbles: true }))`;
  await visit(`${site}/#d=${D.Boîtes}`, '#talk .said .react');
  // A text changed, then the row: it is saved, and the row is there to choose from.
  await edit('why');
  await page(`${words}'Pour voir'${typed}`);
  await tap(face);
  await page("await until(() => !q('.inplace')); await settled()");
  assert.equal((await mine()).why, 'Pour voir');
  await choose('🙋');
  assert.deepEqual(rows('Boîtes'), ['acc-jules 🙋']);
  // Who sees it, changed: it stays as it was, behind the row too.
  await edit('seen');
  await page("const r = q('.inplace [value=private]'); r.focus(); r.click()");
  await tap(face);
  await page("await until(() => q('.reacting'))");
  await key('Escape');
  await page("await until(() => !q('.reacting'))");
  assert.equal(await page("return !!q('.inplace [value=private]:checked')"), true);
  await tap(face);
  await choose('❤️');
  assert.deepEqual(rows('Boîtes'), ['acc-jules ❤️']);
  assert.equal(await page("return !!q('.inplace [value=private]:checked')"), true);
  assert.equal((await mine()).own.audience, 'list');
  // Unchanged, a touch on the row's button closes it; the row open, a touch on a pencil closes the row and opens the box.
  await page("q('.inplace [data-no]').click()");
  await edit('seen');
  await tap(face);
  await page("await until(() => !q('.inplace') && q('.reacting'))");
  await tap(`${field('why')}.querySelector('[data-edit]')`);
  await page("await until(() => q('.inplace textarea') && !q('.reacting'))");
});
