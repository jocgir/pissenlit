// Someone invited by an address, on the pages of both, in a Chrome without a window on a phone's width: typed in the field, the
// link to send, the chip that waits; accepted, refused, left; ended everywhere; every language.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';

let app, site;
const LEA = 'lea@exemple.test';
const call = async (who, method, path, body) => {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { cookie: `pl_session=t-${who}` },
    body: body && JSON.stringify(body),
  });
  assert.ok(r.ok, `${method} ${path}: ${r.status}`);
  return r.json();
};
const as = who => cdp('Network.setCookie', { name: 'pl_session', value: 't-' + who, url: site });
const speak = lang => cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
const shot = async name => {
  if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/invitation-${name}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
};
let n = 0;
const at = (hash, ready = 'main h1') => visit(`${site}/?${++n}#${hash}`, ready);
const text = s => page(`return q(${JSON.stringify(s)}).innerText.replace(/\\s+/g, ' ').trim()`);
const shares = async () => (await call('jules', 'GET', '/list')).own.shares;
const invited = async (more = []) => {
  const g = await call('jules', 'POST', '/guests', { email: LEA });
  await call('jules', 'PUT', '/list', { shares: [{ kind: 'guest', id: g.id }, ...more] });
  return g;
};

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(
    ['jules', 'lea'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny',NULL,NULL,0,1,0,$NOW);`,
  );
  site = app.base.replace('127.0.0.1', 'localhost');
  await call('jules', 'POST', '/dreams', { title: 'Voir les aurores', category: 'nature', since: UNKNOWN, audience: 'list' });
  await startChrome(site, 't-jules');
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
  await as('jules');
  app.sql('DB', 'DELETE FROM dream_shares; DELETE FROM dream_guests');
  app.sql('PL', 'DELETE FROM throttle');
});

test('an address typed: offered, invited, and the link to send; then a chip that waits', { skip }, async () => {
  await at('share', '.whom');
  await page("q('.whom [data-typed]').focus(); type('.whom [data-typed]', 'lea@exemple.tes')");
  assert.equal(await text('.offers'), `Inviter lea@exemple.tes Verra ce partage après avoir accepté l'invitation`);
  await page(`type('.whom [data-typed]', '${LEA}')`);
  await shot('taper-une-adresse');
  assert.deepEqual(await call('jules', 'GET', '/guests'), [], 'typing invites nobody');
  await page(`pick('#with', '${LEA}'); await until(() => q('dialog[open]')); await settled()`);
  assert.match(await text('dialog'), /Pissenlit n'envoie aucun courriel : envoyez le lien vous-même/);
  const href = await page("const a = q('dialog [data-send]'); return a.href ? decodeURIComponent(a.href) : ''");
  if (href) assert.match(href, /^mailto:lea@exemple\.test\?subject=Une invitation.*#shared$/s);
  assert.ok(!href.includes('aurores'), 'no title of a dream');
  await shot('envoyer-le-lien');
  await page("q('dialog form > .row:last-child button').click(); await until(() => !q('dialog'))");
  assert.match(await text('#with .picks'), /^lea@exemple\.test ?En attente jusqu'au \d+ \S+ \d+ ?Envoyer le lien/);
  assert.deepEqual(
    (await shares()).map(s => [s.kind, s.name, !!s.waiting]),
    [['guest', LEA, true]],
  );
  await shot('en-attente');
  // Typed again, it is found, not invited twice; the link can be sent again.
  await page(`q('.whom [data-typed]').focus(); type('.whom [data-typed]', '${LEA}')`);
  assert.doesNotMatch(await text('.offers'), /Inviter/);
  await page("q('[data-tell]').click(); await until(() => q('dialog[open]')); q('dialog form > .row:last-child button').click()");
});

test('refused: said where it was typed, and nobody is chosen', { skip }, async () => {
  await at('share', '.whom');
  await page("pick('#with', 'jules@exemple.test'); await until(() => !q('[data-left]').hidden)");
  assert.match(await text('[data-left]'), /l'une des vôtres/);
  assert.deepEqual([await page("return chosen('#with')"), await shares()], [[], []]);
});

test("in a dream's form: kept with it, and « Who sees what » offers them too", { skip }, async () => {
  await at('new', '.whom');
  await page(`type('#title', 'Un phare'); q('#a-some').click(); pick('#some', '${LEA}'); await until(() => q('dialog[open]') && /Enregistrez d'abord/.test(q('dialog').innerText));
    q('dialog form > .row:last-child button').click(); await until(() => !q('dialog')); save(); await until(() => location.hash.startsWith('#d='))`);
  const d = (await call('jules', 'GET', '/list')).dreams.find(x => x.title === 'Un phare');
  assert.deepEqual(
    d.own.shares.map(s => s.name),
    [LEA],
  );
  await at('who', '#ticks li');
  await page(`q('#ticks input').click(); q('#to [data-to=some]').click(); pick('dialog', 'lea')`);
  assert.match(await text('#effect'), /lea@exemple\.test 1 rêve/);
  await call('jules', 'DELETE', '/dreams/' + d.id);
});

test('for the one invited: who, by which address, what they will be called; accepted, then left', { skip }, async () => {
  await invited();
  await as('lea');
  await at('shared', '[data-invited]');
  assert.match(
    await text('[data-invited]'),
    /Jules partage des rêves avec vous Invitation pour lea@exemple\.test\. Si vous acceptez, Jules verra votre nom : lea\./,
  );
  assert.doesNotMatch(await text('main'), /aurores|Personne n'a encore/);
  await shot('accepter');
  await page("q('[data-yes]').click(); await until(() => q('[data-leave]'))");
  await shot('acceptee');
  await page("q('.people a').click(); await until(() => /aurores/.test(document.body.innerText))");
  // All of them on one page too, and nothing there of what only the owner does.
  assert.equal(await page("return !!q('.to-who')"), false);
  await page("q('.to-all').click(); await until(() => q('#by') && /aurores/.test(document.body.innerText))");
  // For the owner, their name now.
  await as('jules');
  await at('share', '#guests');
  assert.match(await text('#guests'), /^Personnes invitées par courriel .* lea Retirer partout$/);
  await page(
    "const m = q('#who'); m.value = [...m.options].find(o => o.text === 'lea').value; m.onchange(); q('#seeAs button').click(); await until(() => /aurores/.test(document.body.innerText))",
  );
  await as('lea');
  await at('shared', '[data-leave]');
  await page("window.confirm = () => false; q('[data-leave]').click(); await wait(50)");
  assert.equal((await shares()).length, 1);
  await page("window.confirm = () => true; q('[data-leave]').click(); await until(() => !q('[data-leave]'))");
  assert.deepEqual(await shares(), []);
});

test('refused by the one invited; ended everywhere by the owner', { skip }, async () => {
  await invited();
  await as('lea');
  await at('shared', '[data-invited]');
  await page("window.confirm = () => true; q('[data-refuse]').click(); await until(() => !q('[data-invited]'))");
  // Not told to whoever invited them; and nothing waits here any more.
  assert.equal((await call('jules', 'GET', '/guests')).length, 1);
  await invited([{ kind: 'member', id: 'm-fanny' }]);
  await as('jules');
  await at('share', '#guests');
  await page("q('#guests').scrollIntoView({ block: 'center' }); await settled()");
  await shot('personnes-invitees');
  await page("window.confirm = () => true; q('[data-end]').click(); await until(() => !q('#guests'))");
  assert.deepEqual([(await shares()).map(s => s.name), await page("return chosen('#with')")], [['Fanny'], ['m-fanny']]);
});

test('not saved: the link is not left to be sent; saved: the card of those invited comes with them', { skip }, async () => {
  await at('share', '.whom');
  await page(`const real = window.fetch; window.fetch = (u, o) => o?.method === 'PUT' ? Promise.resolve(new Response('{"error":"Non","code":"x"}', { status: 500 })) : real(u, o);
    pick('#with', '${LEA}'); await until(() => q('#toast').classList.contains('bad') && !q('dialog') && !chosen('#with').length); window.fetch = real`);
  assert.deepEqual(await shares(), []);
  await at('share', '.whom');
  await page("pick('#with', 'paul@exemple.test'); await until(() => q('dialog[open]') && /paul@exemple/.test(q('#guests').innerText))");
  // Another page: its dialog goes with it.
  await page("location.hash = '#shared'; await until(() => !q('dialog') && !q('#guests'))");
});

test('accepted meanwhile, on a page read a while ago: their name, and nothing taken away by the next change', { skip }, async () => {
  const g = await invited();
  await at('share', '#guests');
  await call('lea', 'POST', '/invitations/' + encodeURIComponent(g.id));
  // As after a while elsewhere: the list is read again, and those it is shared with too.
  await page(`const now = Date.now; Date.now = () => now() + 60000; location.hash = '#shared'; await until(() => !q('#guests'));
    location.hash = '#share'; await until(() => /lea Retirer|lea\\s+Retirer/.test(q('#guests')?.innerText ?? '')); Date.now = now`);
  await page("pick('#with', 'fanny'); await until(() => /enregistr/.test(q('#toast').innerText)); await settled()");
  assert.deepEqual((await shares()).map(s => s.name).sort(), ['Fanny', 'lea']);
});

test('accepted while the page stays open: said at the next change', { skip }, async () => {
  const g = await invited();
  await at('share', '#guests');
  await call('lea', 'POST', '/invitations/' + encodeURIComponent(g.id));
  await page(
    "pick('#with', 'fanny'); await until(() => /lea\\s+Retirer/.test(q('#guests')?.innerText ?? '') && !/En attente/.test(q('#with').innerText)); await settled()",
  );
  assert.deepEqual((await shares()).map(s => s.name).sort(), ['Fanny', 'lea']);
  // Left meanwhile: what is on screen says so when it is refused.
  await call('lea', 'DELETE', '/guests/' + encodeURIComponent(g.id));
  await page("window.confirm = () => true; q('[data-end]').click(); await until(() => !q('#guests'))");
});

test('accepted, and taken away before the change under way is saved: what is on screen is what is saved', { skip }, async () => {
  const g = await invited();
  await at('share', '#guests');
  await call('lea', 'POST', '/invitations/' + encodeURIComponent(g.id));
  // The first save waits: meanwhile Léa is taken away, and the number chosen stays the same.
  await page(`const real = window.fetch; let go; const held = new Promise(r => { go = r; });
    window.fetch = async (u, o) => { if (o?.method === 'PUT') await held; return real(u, o); };
    q('#with [data-journal], #with input[type=checkbox]').click(); await wait(50);
    if (q('dialog[open]')) { q('dialog[open] .btn').click(); await wait(50); }
    q('#with .pick [data-id]').click(); pick('#with', 'fanny'); await wait(50); go(); await until(() => /enregistr/.test(q('#toast').innerText)); await wait(600); window.fetch = real`);
  assert.deepEqual([await page("return chosen('#with')"), (await shares()).map(s => s.name)], [['m-fanny'], ['Fanny']]);
});

test('two invitations become one while a name is being typed: the journal it opens still shows as open', { skip }, async () => {
  const first = await invited();
  await call('lea', 'POST', '/invitations/' + encodeURIComponent(first.id));
  const second = await call('jules', 'POST', '/guests', { email: LEA });
  await call('jules', 'PUT', '/list', { shares: [{ kind: 'guest', id: second.id }] });
  await at('share', '#guests');
  await call('lea', 'POST', '/invitations/' + encodeURIComponent(second.id));
  // Typed in before the save ends: the page is not drawn again under it.
  await page(`const real = window.fetch; let go; const held = new Promise(r => { go = r; });
    window.fetch = async (u, o) => { if (o?.method === 'PUT') await held; return real(u, o); };
    q('#with input[type=checkbox]').click(); await wait(50);
    if (q('dialog[open]')) { q('dialog[open] .btn').click(); await wait(50); }
    type('.whom [data-typed]', 'f'); go(); await until(() => /enregistr/.test(q('#toast').innerText)); await wait(600); window.fetch = real`);
  assert.deepEqual(
    (await shares()).map(s => [s.id, !!s.journal]),
    [[first.id, true]],
  );
  assert.equal(await page("return q('#with input[type=checkbox]').checked"), true);
  // Closed meanwhile from another page: the next change here does not open it again, and the page is drawn by the one left.
  await call('jules', 'PUT', '/list', { shares: [{ kind: 'guest', id: first.id }] });
  await page(
    `type('.whom [data-typed]', ''); pick('#with', 'fanny'); await until(() => chosen('#with').includes('${first.id}')); await settled()`,
  );
  assert.equal(await page("return q('#with input[type=checkbox]').checked"), false);
  assert.deepEqual(
    (await shares()).map(s => [s.id, !!s.journal]),
    [[first.id, false]],
  );
});

test('with nothing to see any more, the one invited can still leave', { skip }, async () => {
  const g = await invited();
  await call('lea', 'POST', '/invitations/' + encodeURIComponent(g.id));
  await call('jules', 'PUT', '/list', { shares: [] });
  await as('lea');
  await at('shared', '[data-leave]');
  assert.match(await text('main'), /Jules/);
  await page("window.confirm = () => true; q('[data-leave]').click(); await until(() => !q('[data-leave]'))");
  assert.deepEqual(await call('jules', 'GET', '/guests'), []);
});

test('in every language, all of it fits a phone, and each button has a name', { skip }, async () => {
  const g = await invited(),
    said = new Set();
  for (const lang of readdirSync(new URL('../locales/ui/', import.meta.url)).map(f => f.replace('.json', ''))) {
    await speak(lang);
    await as('jules');
    await at('share', '#guests');
    assert.equal(await page('return document.documentElement.scrollWidth'), 375, lang);
    // What the chip says, and the ring around ×, never meet.
    const [words, button] = await page(`const r = document.createRange(); r.selectNodeContents(q('#with .pick span'));
      const x = q('#with .pick .x'); x.focus(); const s = getComputedStyle(x);
      return [Math.max(...[...r.getClientRects()].map(c => c.right)), x.getBoundingClientRect().left - parseFloat(s.outlineWidth) - parseFloat(s.outlineOffset)]`);
    assert.ok(words <= button, `${lang}: ${words} > ${button}`);
    assert.ok(await page("q('[data-tell]').click(); const d = q('dialog'); return d.scrollWidth <= d.clientWidth"), lang);
    await as('lea');
    await at('shared', '[data-invited]');
    assert.equal(await page('return document.documentElement.scrollWidth'), 375, lang);
    said.add(await text('[data-invited]'));
  }
  assert.equal(said.size, 12);
  await call('lea', 'POST', '/invitations/' + encodeURIComponent(g.id));
  await at('shared', '[data-leave]');
  const { nodes } = await cdp('Accessibility.getFullAXTree');
  for (const x of nodes) if (x.role?.value === 'button' && !x.ignored) assert.ok(x.name?.value);
});
