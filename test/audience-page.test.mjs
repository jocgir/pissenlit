// « Who sees what » (#who), in a Chrome without a window on a phone's width: ticking, what is said before anything changes, each
// visibility, « Undo », what another device changed meanwhile, the keyboard and what a screen reader is given, every language.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';

const LANGS = readdirSync(new URL('../locales/ui/', import.meta.url)).map(f => f.replace('.json', ''));
let app, site;
const call = async (method, path, body, who = 'jules') => {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { cookie: `pl_session=t-${who}` },
    body: body && JSON.stringify(body),
  });
  assert.ok(r.ok, `${method} ${path}: ${r.status}`);
  return r.json();
};
const FANNY = { kind: 'member', id: 'm-fanny' },
  MAX = { kind: 'member', id: 'm-max' };
/** The visibility of each dream, by title. */
const now = async () =>
  Object.fromEntries((await call('GET', '/list')).dreams.map(d => [d.title, [d.own.audience, ...d.own.shares.map(s => s.name)].join(' ')]));
const idOf = async title => (await call('GET', '/list')).dreams.find(d => d.title === title).id;
const speak = lang => cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
const shot = async name => {
  if (process.env.SHOTS)
    writeFileSync(`${process.env.SHOTS}/qui-voit-quoi-${name}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
};
const PHONE = { width: 375, height: 667, deviceScaleFactor: 1, mobile: true };
let n = 0;
const at = () => visit(`${site}/?${++n}#who`, '#ticks li');
/** In the page: a dream's box, ticking several, asking for a visibility, and going through with it. */
const TOOLS = `const box = t => [...document.querySelectorAll('#ticks input')].find(c => c.nextElementSibling.firstChild.textContent === t);
  const tick = (...l) => l.forEach(t => box(t).click());
  // Without the keyboard where it was: the dialog would give it back there as it closes, before the change is told of.
  const ask = a => { document.activeElement.blur(); q('#to [data-to=' + a + ']').click(); return q('dialog[open]'); };
  const confirm = async () => { q('dialog .btn').click(); await until(() => !q('dialog') && document.activeElement.id === 'done'); };
  // Said at once, over once the list is read again: asked before that, a change would be about dreams as they were, and refused.
  const undo = async () => { document.activeElement.blur(); q('#undo').click(); await until(() => !q('#undo') && document.activeElement.id === 'done'); };
  const text = s => q(s).innerText.replace(/\\s+/g, ' ').trim();
  const rows = () => [...document.querySelectorAll('#ticks .chk > span')].map(e => e.innerText.replace(/\\n+/g, ' | '));`;
const run = script => page(TOOLS + script);

const PEOPLE = `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
  INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
    ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW),
    ('m-max','PG','Max','max@exemple.test',NULL,0,1,0,$NOW), ('m-lea','PG','Léa',NULL,NULL,0,1,0,$NOW);
  INSERT INTO families (id,group_id,name,pos) VALUES ('f-gagnon','PG','Les Gagnon',1);`;
before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(['jules', 'fanny', 'max'], PEOPLE);
  site = app.base.replace('127.0.0.1', 'localhost');
  await call('GET', '/list');
  await startChrome(site, 't-jules');
});
after(async () => {
  await stopChrome();
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  await cdp('Emulation.setDeviceMetricsOverride', PHONE);
  await speak('fr');
  app.sql('DB', "DELETE FROM dreams; DELETE FROM dream_shares; UPDATE dream_lists SET link=NULL, hidden='[]'");
  app.sql('PL', "UPDATE members SET active=1 WHERE id='m-max'");
  await call('PUT', '/list', { shares: [FANNY] });
  for (const [title, category, more] of [
    ['Voir les aurores', 'nature', { audience: 'list' }],
    ['Marcher Compostelle', 'adventure', {}],
    ['Apprendre le piano', 'learn', {}],
    ['Une surprise pour Fanny', 'joy', { audience: 'some', shares: [MAX] }],
    ['Dormir dans une yourte', 'adventure', {}],
  ])
    await call('POST', '/dreams', { title, category, since: UNKNOWN, ...more });
});

test('all of them, with who sees each; found by visibility, category and words; « tick all » ticks what is shown', { skip }, async () => {
  await call('POST', '/dreams', { title: 'À voir', category: 'joy', since: UNKNOWN, inbox: true, audience: 'list' });
  await at();
  assert.deepEqual(await run('return rows()'), [
    'Voir les aurores | Comme ma liste',
    'Marcher Compostelle | Privé : vous seul',
    'Apprendre le piano | Privé : vous seul',
    'Une surprise pour Fanny | Seulement : Max',
    'Dormir dans une yourte | Privé : vous seul',
  ]);
  assert.match(await run("return text('main')"), /Votre liste est vue par : Fanny .*1 rêve à trier n'est pas ici/);
  await shot('liste');
  const r = await run(`const out = [q('#acts').hidden];
    q('#kinds [data-kind=private]').click(); q('#allShown').click(); out.push(rows().length, text('#count'));
    q('#kinds [data-kind=""]').click(); out.push(q('#allShown').indeterminate);
    const c = q('#sc'); c.value = 'adventure'; c.onchange({ target: c }); out.push(rows().length, text('#count'), q('#allShown').checked);
    type('#sq', 'YOURTÉ'); out.push(rows().length, text('#shownCount')); type('#sq', 'rien'); out.push(text('#ticks'), q('#allShown').disabled);
    q('#untick').click(); out.push(q('#acts').hidden); return out`);
  assert.deepEqual(r, [
    true,
    3,
    '3 rêves cochés',
    true,
    2,
    "3 rêves cochés dont 1 hors de l'affichage",
    true,
    1,
    '1 rêve',
    "Aucun rêve ici pour l'instant.",
    true,
    true,
  ]);
});

test('like my list: said before, done, then undone', { skip }, async () => {
  await call('PUT', '/list/link', { on: true });
  await at();
  const before = await now();
  const said = await run(
    "tick('Marcher Compostelle', 'Une surprise pour Fanny', 'Voir les aurores'); ask('list'); return text('dialog form')",
  );
  assert.match(said, /3 rêves : Comme ma liste Dont 1 déjà ainsi\./);
  assert.match(said, /Vont maintenant les voir Fanny 2 rêves toute personne qui a votre lien secret 2 rêves/);
  assert.match(said, /Votre lien secret ouvrira aussi ces rêves/);
  assert.match(said, /Ne les verront plus Max 1 rêve .*cesse tout de suite.*Changer 2 rêves/);
  await shot('avant-de-changer');
  // Neither « Cancel » nor Escape changes anything, and the ticks stay.
  assert.equal(await run("q('[data-no]').click(); await until(() => !q('dialog')); return text('#count')"), '3 rêves cochés');
  await run("ask('list')");
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await run("await until(() => !q('dialog'))");
  assert.deepEqual(await now(), before);
  assert.deepEqual(await run("ask('list'); await confirm(); return [text('#done p'), q('#to').hidden]"), [
    '2 rêves suivent maintenant votre liste.',
    true,
  ]);
  assert.equal((await now())['Une surprise pour Fanny'], 'list');
  await shot('change-et-annuler');
  // One may go and look, and come back to undo.
  await run("await go('as=m-fanny', '#results a'); await go('who', '#undo')");
  assert.equal(
    await run("q('#undo').click(); await until(() => /redevenus/.test(q('#done').textContent)); return text('#done')"),
    '2 rêves sont redevenus comme avant.',
  );
  assert.deepEqual(await now(), before);
});

test('certain people, chosen once for all; then private', { skip }, async () => {
  await at();
  const r =
    await run(`tick('Marcher Compostelle', 'Voir les aurores'); ask('some'); const out = [text('#effect'), q('dialog .btn').disabled];
    pick('dialog', 'max'); out.push(text('#effect'), text('dialog .btn')); return out`);
  assert.deepEqual(r.slice(0, 2), ['Choisissez au moins une personne ou un groupe.', true]);
  assert.match(r[2], /Vont maintenant les voir Max 2 rêves Ne les verront plus Fanny 1 rêve Une personne qui fait aussi partie/);
  assert.equal(r[3], 'Changer 2 rêves');
  await shot('certaines-personnes');
  assert.equal(await run("await confirm(); return text('#done p')"), '2 rêves sont maintenant réservés à : Max.');
  assert.deepEqual([(await now())['Voir les aurores'], (await now())['Marcher Compostelle']], ['some Max', 'some Max']);
  // The whole group: Max is in it, and loses nothing.
  const whole = await run(`tick('Marcher Compostelle'); ask('some'); const out = [chosen('dialog').join(), text('#effect')];
    pick('dialog', 'tremblay'); out.push(text('#effect')); q('[data-no]').click(); await until(() => !q('dialog')); return out`);
  assert.equal(whole[0], 'm-max');
  assert.match(whole[1], /déjà ainsi/);
  assert.doesNotMatch(whole[2], /plus Max/);
  const all = await run("q('#untick').click(); q('#allShown').click(); ask('private'); return text('#effect')");
  assert.match(all, /Dont 2 déjà ainsi\. Ne les verront plus Max 3 rêves/);
  await run('await confirm()');
  assert.deepEqual([...new Set(Object.values(await now()))], ['private']);
});

test('a page left open: what changed elsewhere is left alone and said, on the way there and on the way back', { skip }, async () => {
  await at();
  const piano = await idOf('Apprendre le piano'),
    walk = await idOf('Marcher Compostelle');
  await call('PUT', '/dreams/' + piano, { audience: 'some', shares: [MAX] });
  assert.equal(
    await run(
      "tick('Apprendre le piano', 'Marcher Compostelle', 'Dormir dans une yourte'); ask('list'); await confirm(); return text('#done p')",
    ),
    "2 rêves suivent maintenant votre liste. 1 rêve modifié ailleurs entre-temps n'a pas été touché.",
  );
  assert.equal((await now())['Apprendre le piano'], 'some Max');
  // It stays ticked, and shows what it is now.
  assert.deepEqual(await run("await until(() => /Max/.test(rows()[2])); return [rows()[2], text('#count')]"), [
    'Apprendre le piano | Seulement : Max',
    '1 rêve coché',
  ]);
  await call('PUT', '/dreams/' + walk, { audience: 'private' });
  assert.equal(
    await run("await undo(); return text('#done')"),
    "1 rêve est redevenu comme avant. 1 rêve modifié ailleurs entre-temps n'a pas été touché.",
  );
  // My list shared with someone more since: nobody the page did not name.
  await call('PUT', '/list', { shares: [FANNY, MAX] });
  assert.match(
    await run(
      "ask('list'); q('dialog .btn').click(); await until(() => q('#toast').classList.contains('bad')); await until(() => /Max/.test(q('#listSeers').textContent)); return q('#toast').textContent",
    ),
    /Le partage a changé entre-temps/,
  );
  assert.equal((await now())['Apprendre le piano'], 'some Max');
  assert.match(await run("ask('list'); return text('#effect')"), /Vont maintenant les voir Fanny 1 rêve/);
});

test('certain people in the dialog: Escape closes the suggestions, then the dialog; nobody is cut off', { skip }, async () => {
  await at();
  await run("tick('Marcher Compostelle'); ask('some'); q('dialog [data-typed]').focus(); type('dialog [data-typed]', 'a')");
  const [low, wide, names] =
    await run(`const l = q('.offers'), r = l.getBoundingClientRect(); return [r.bottom <= q('dialog').getBoundingClientRect().bottom && r.height > 200, q('dialog').scrollWidth <= q('dialog').clientWidth,
    [...l.querySelectorAll('b')].map(b => b.textContent)]`);
  assert.deepEqual([low, wide], [true, true]);
  assert.ok(names.includes('Max') && names.includes('Les Gagnon'), names.join());
  await shot('choisir');
  await key('Escape', 'Escape', 27);
  assert.deepEqual(await run("await wait(50); return [q('.offers').hidden, !!q('dialog[open]')]"), [true, true]);
  await key('Escape', 'Escape', 27);
  await key('Escape', 'Escape', 27);
  await run("await until(() => !q('dialog'))");
  assert.equal(await run("return text('#count')"), '1 rêve coché');
});

test('undone: the journal too; someone who has left meanwhile is not put back, and it is said', { skip }, async () => {
  const id = await idOf('Une surprise pour Fanny');
  await call('PUT', '/dreams/' + id, { shares: [{ ...FANNY, journal: { notes: [] } }, MAX] });
  await call('POST', `/dreams/${id}/notes`, { text: 'Lu', readers: ['m-fanny'] });
  await call('POST', `/dreams/${id}/notes`, { text: 'Pour moi', readers: [] });
  const journal = async () => (await call('GET', '/list/as/m-fanny')).dreams.find(d => d.id === id)?.journal?.map(x => x.text);
  assert.deepEqual(await journal(), ['Lu']);
  await at();
  await run("tick('Une surprise pour Fanny'); ask('private'); await confirm()");
  assert.equal(await journal(), undefined);
  app.sql('PL', "UPDATE members SET active=0 WHERE id='m-max'");
  assert.match(
    await run("await undo(); return text('#done')"),
    /1 rêve est redevenu comme avant\. Vous ne pouvez plus partager avec certaines/,
  );
  assert.deepEqual([(await now())['Une surprise pour Fanny'], await journal()], ['some Fanny', ['Lu']]);
});

test('the list shared with someone more while the question is open: nobody it did not name', { skip }, async () => {
  await at();
  await run("tick('Marcher Compostelle'); ask('list')");
  await call('PUT', '/list', { shares: [FANNY, MAX] });
  // The page itself has read the list again meanwhile.
  await run(`const real = window.fetch; tick('Marcher Compostelle'); q('[data-no]').click(); await until(() => !q('dialog')); tick('Apprendre le piano');
    let go; const wait = new Promise(r => { go = r; });
    window.fetch = async (u, o) => { if (String(u) === '/api/list') await wait; return real(u, o); };
    ask('private'); q('dialog .btn').disabled; q('[data-no]').click(); await until(() => !q('dialog'));
    tick('Apprendre le piano', 'Une surprise pour Fanny'); ask('private'); q('dialog .btn').click(); await until(() => !q('dialog'));
    tick('Marcher Compostelle'); ask('list'); window.said = text('#effect'); go(); window.fetch = real;
    await until(() => /Max/.test(q('#listSeers').textContent)); q('dialog .btn').click(); await until(() => q('#toast').classList.contains('bad'))`);
  assert.doesNotMatch(await run('return window.said'), /Max/);
  assert.equal((await now())['Marcher Compostelle'], 'private');
});

test('undone: a note written meanwhile for someone who reads the journal stays theirs', { skip }, async () => {
  const id = await idOf('Une surprise pour Fanny'),
    journal = async () =>
      (await call('GET', '/list/as/m-fanny')).dreams
        .find(d => d.id === id)
        ?.journal?.map(x => x.text)
        .sort(),
    note = text => call('POST', `/dreams/${id}/notes`, { text, readers: ['m-fanny'] }),
    undo = () => run('await undo()');
  await call('PUT', '/dreams/' + id, { shares: [{ ...FANNY, journal: { notes: [] } }] });
  await at();
  await note('Avant');
  await run("tick('Une surprise pour Fanny'); ask('private'); await confirm()");
  await undo();
  assert.deepEqual(await journal(), ['Avant']);
  await run("tick('Une surprise pour Fanny'); ask('some'); pick('dialog', 'max'); await confirm()");
  await note('Entre les deux');
  await undo();
  assert.deepEqual(await journal(), ['Avant', 'Entre les deux']);
  // The whole group sees it, but does not read it: said.
  assert.match(
    await run("tick('Une surprise pour Fanny'); ask('some'); pick('dialog', 'tremblay'); return text('#effect')"),
    /ne liront plus leur journal Fanny 1 rêve/,
  );
});

test('the answer lost once it is done: said as done, with « Undo », which may lose its own too', { skip }, async () => {
  await at();
  const lose = `const real = window.fetch; window.fetch = async (u, o) => { const r = await real(u, o); if (o?.method === 'PUT') { window.fetch = real; throw new TypeError('Coupé'); } return r; };`;
  assert.equal(
    await run(`${lose} tick('Marcher Compostelle'); ask('list'); await confirm(); return text('#done p')`),
    '1 rêve suit maintenant votre liste.',
  );
  assert.equal((await now())['Marcher Compostelle'], 'list');
  assert.equal(await run(`${lose} await undo(); return text('#done')`), '1 rêve est redevenu comme avant.');
  assert.equal((await now())['Marcher Compostelle'], 'private');
  // Nothing answers any more, and one gives up: what the page shows is what is.
  await run(`const real = window.fetch; tick('Marcher Compostelle'); ask('list');
    window.fetch = async (u, o) => { if (o?.method === 'PUT') await real(u, o); throw new TypeError('Coupé'); }; q('dialog .btn').click();
    await until(() => q('dialog [data-said]')); window.fetch = real; q('[data-no]').click(); await until(() => /Comme ma liste/.test(rows()[1]))`);
  // Undo refused: the keyboard stays there.
  await run("tick('Apprendre le piano'); ask('list'); await confirm()");
  assert.equal(
    await run(`const real = window.fetch; window.fetch = async (u, o) => o?.method === 'PUT' ? new Response('{"error":"Non","code":"x"}', { status: 409 }) : real(u, o);
      q('#undo').focus(); q('#undo').click(); await until(() => q('#toast').classList.contains('bad') && document.activeElement.id); window.fetch = real; return document.activeElement.id`),
    'undo',
  );
});

test('the same person in two groups: each share by its group; a page come back to is read again', { skip }, async () => {
  app.sql(
    'PL',
    `INSERT INTO groups (id,name,created,created_by) VALUES ('CH','Chorale','2026-01-01','acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES ('c-jules','CH','Jules','jules@exemple.test',NULL,1,1,0,'2026-01-01'), ('c-fanny','CH','Fanny','fanny@exemple.test',NULL,0,1,0,'2026-01-01')`,
  );
  try {
    await call('PUT', '/list', { shares: [FANNY, { kind: 'member', id: 'c-fanny' }] });
    await at();
    const said = await run("tick('Marcher Compostelle', 'Apprendre le piano'); ask('list'); return text('#effect')");
    assert.match(said, /Fanny \(Famille Tremblay\) 2 rêves/);
    assert.match(said, /Fanny \(Chorale\) 2 rêves/);
    await run("q('[data-no]').click(); await until(() => !q('dialog'))");
    await call('PUT', '/dreams/' + (await idOf('Apprendre le piano')), { audience: 'list' });
    await run(`const real = Date.now; Date.now = () => real() + 3600000; document.dispatchEvent(new Event('visibilitychange'));
      await until(() => /Comme ma liste/.test(rows()[2])); Date.now = real`);
  } finally {
    await call('PUT', '/list', { shares: [] });
    app.sql('PL', "DELETE FROM members WHERE group_id='CH'; DELETE FROM groups WHERE id='CH'");
  }
});

test('no answer: nothing is lost of what was chosen, and it can be sent again', { skip }, async () => {
  await at();
  const r = await run(`tick('Marcher Compostelle'); ask('some'); pick('dialog', 'max'); const real = window.fetch;
    window.fetch = async () => { throw new TypeError('Pas de réseau'); }; q('dialog .btn').click(); await until(() => q('dialog [data-said]')); window.fetch = real;
    const out = [text('dialog [data-said]'), chosen('dialog').join()]; await until(() => !q('dialog .btn').disabled); await confirm(); return [...out, text('#done p')]`);
  assert.deepEqual(r, ['Pas de réseau', 'm-max', '1 rêve est maintenant réservé à : Max.']);
});

test('reached from the sharing page and from the list; the locked categories are told of only when they show', { skip }, async () => {
  await visit(`${site}/?s#share`, '#whoCard a');
  assert.match(await run("return text('#whoCard')"), /Qui voit quoi Comme ma liste \(1\) · Certaines personnes \(1\) · Privé \(3\)/);
  await shot('page-de-partage');
  await run("q('#whoCard a').click(); await until(() => q('#ticks'))");
  await visit(`${site}/?h#`, '.to-who');
  await shot('depuis-la-liste');
  // The two ways of seeing it, side by side, each its own page, and back.
  assert.equal(await run('return document.documentElement.scrollWidth'), 375);
  await run("q('.to-all').click(); await until(() => q('#by'))");
  assert.equal(await run('return location.hash'), '#all');
  await run("history.back(); (await until(() => q('.to-who'))).click(); await until(() => q('#ticks'))");
  assert.doesNotMatch(await run("return text('main')"), /verrouillées/);
});

const key = async (k, code, vk, text) => {
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, ...(text ? { text } : {}) });
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk });
};
const TAB = () => key('Tab', 'Tab', 9),
  SPACE = () => key(' ', 'Space', 32, ' '),
  ENTER = () => key('Enter', 'Enter', 13, '\r');
test('with the keyboard alone, nothing hidden under the bar; each thing has a name for a screen reader', { skip }, async () => {
  await at();
  await run("q('#allShown').focus()");
  await TAB();
  await SPACE();
  // Down to the last dream: each one reached is in sight, above the bar.
  for (let i = 0; i < 4; i++) {
    await TAB();
    const [end, bar] = await run(
      "const e = document.activeElement.closest('li').getBoundingClientRect(); return [e.bottom, q('#acts').getBoundingClientRect().top]",
    );
    assert.ok(end <= bar + 1, `dream ${i + 2}: ${end} under ${bar}`);
  }
  await SPACE();
  assert.equal(await run("return text('#count')"), '2 rêves cochés');
  await TAB(); // Untick
  await TAB(); // Like my list
  await TAB(); // Certain people
  await TAB(); // Private
  assert.equal(await run('return document.activeElement.dataset.to'), 'private');
  await ENTER();
  assert.equal(await run("return q('dialog[open]').contains(document.activeElement)"), true);
  const { nodes } = await cdp('Accessibility.getFullAXTree');
  const named = role => nodes.filter(x => x.role?.value === role && !x.ignored).map(x => x.name?.value);
  assert.deepEqual(named('dialog'), ['2 rêves : Privé']);
  await run("q('dialog .btn').focus()");
  await ENTER();
  await run("await until(() => document.activeElement.id === 'done')");
  await TAB();
  assert.equal(await run('return document.activeElement.id'), 'undo');
  const tree = (await cdp('Accessibility.getFullAXTree')).nodes.filter(x => !x.ignored),
    of = role => tree.filter(x => x.role?.value === role);
  for (const role of ['checkbox', 'button', 'searchbox', 'combobox', 'link'])
    for (const x of of(role)) assert.ok(x.name?.value, `a ${role} without a name`);
  assert.ok(
    of('checkbox').some(x => /Marcher Compostelle.*Privé/.test(x.name.value)),
    'a box says the dream and who sees it',
  );
  assert.ok(of('button').some(x => /Tous/.test(x.name.value) && x.properties.some(p => p.name === 'pressed' && p.value.value === 'true')));
  assert.ok(of('group').some(x => x.name?.value === 'Montrer les rêves selon qui les voit'));
});

test('in every language, all of it fits a phone', { skip }, async () => {
  await call('PUT', '/list/link', { on: true });
  await call('PUT', '/list', { shares: [FANNY, { kind: 'group', id: 'PG' }] });
  const titles = new Set();
  for (const lang of LANGS) {
    await speak(lang);
    await at();
    const [title, ...wide] =
      await run(`const cut = s => [...document.querySelectorAll(s + ' *')].filter(e => e.clientWidth && getComputedStyle(e).display !== 'inline' && e.scrollWidth > e.clientWidth + 1 && !e.matches('select, input, option, .unseen')).map(e => e.outerHTML.slice(0, 90));
      const w = () => document.documentElement.scrollWidth; q('#allShown').click(); const out = [text('h1'), w(), cut('main')];
      for (const a of ['list', 'some', 'private']) { ask(a); if (a === 'some') pick('dialog', 'max'); out.push(cut('dialog'), q('dialog').scrollWidth <= q('dialog').clientWidth); if (a !== 'private') { q('[data-no]').click(); await until(() => !q('dialog')); } }
      await confirm(); out.push(w(), cut('#acts')); return out`);
    titles.add(title);
    assert.deepEqual(wide, [375, [], [], true, [], true, [], true, 375, []], lang);
    await run('await undo()');
    await visit(`${site}/?${++n}#share`, '#whoCard');
    assert.equal(await page('return document.documentElement.scrollWidth'), 375, lang);
  }
  assert.equal(titles.size, LANGS.length);
});
