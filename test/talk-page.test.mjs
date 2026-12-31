// The discussion on a dream's page, in a Chrome without a window, on a phone's screen: what is said before one writes, words
// that look like HTML, the mark of a message not read, a text kept, what its owner may do, and what is asked before a dream
// with messages goes into a locked category. Made-up people.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import './keys.mjs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { LANGS } from 'descaps-common/i18n';
import { uiText } from './catalogs.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden } from '../src/ui/garden/vault.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';

const PASS = 'quatre canards sous la pluie',
  fr = uiText('fr');
let app, site, list;
const D = {};
async function send(method, path, body, token, who = 't-jules') {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { cookie: `pl_session=${who}`, ...(token ? { [TOKEN_HEADER]: token } : {}) },
    body,
  });
  assert.ok(r.ok, `${method} ${path}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
const call = async (m, p, b, who, t) =>
  JSON.parse(Buffer.from(await send(m, p, b === undefined ? undefined : JSON.stringify(b), t, who)).toString());
const wire = { call: (m, p, b, t) => call(m, p, b, undefined, t), bytes: (p, b, t) => send(b ? 'PUT' : 'GET', p, b, t) };
const plant = async (title, more = { audience: 'list' }) => {
  D[title] = (await call('POST', '/dreams', { title, category: 'joy', since: { kind: 'unknown', at: null }, ...more })).id;
};
const say = async (title, text, who = 't-fanny') => {
  const at = `/dreams/${D[title]}/talk`,
    { me, name } = await call('GET', at, undefined, who);
  return call('POST', at, { text, me, name }, who);
};
const kept = title => app.sql('DB', `SELECT text FROM dream_messages WHERE dream_id='${D[title]}' ORDER BY pos`).map(m => m.text);
const as = who => cdp('Network.setCookie', { name: 'pl_session', value: who, url: site });
const speak = lang => cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
/** What the page asks, and what is answered. */
const answer = yes => page(`window.said = []; window.confirm = m => { said.push(m); return ${yes}; }`);
const wide = () => page('return document.documentElement.scrollWidth - innerWidth');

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
  await call('GET', '/list');
  await call('PUT', '/list', { shares: [{ kind: 'member', id: 'm-fanny' }] });
  for (const t of ['Aurores', 'Piano', 'Fjord', 'Verrou', 'Lot']) await plant(t);
  await plant('Seul', { audience: 'private' });
  list = (await call('GET', '/shared', undefined, 't-fanny'))[0].id;
  await createGarden(wire, { get: () => 0, set: () => {} }, PASS, newCode());
  await startChrome(site, 't-jules');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 667, deviceScaleFactor: 1, mobile: true });
});
after(async () => {
  await stopChrome();
  await app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  app.sql('DB', 'DELETE FROM dream_sends');
  await cdp('Storage.clearDataForOrigin', { origin: site, storageTypes: 'local_storage' });
  await as('t-jules');
  await speak('fr');
});

test('someone else reads who will read them, writes, and erases their own', { skip }, async () => {
  await say('Aurores', 'Déjà là', 't-jules');
  await as('t-fanny');
  await visit(`${site}/#l=${list}&d=${D.Aurores}`, '#say');
  assert.equal(await page("return q('#sayTo').textContent"), fr('talk.readBy', { owner: 'Jules', name: 'Fanny' }));
  assert.ok(await page("return !!(q('#sayTo').compareDocumentPosition(q('#say textarea')) & 4)"), 'said before the field');
  assert.equal(await page("return document.querySelectorAll('[data-unsay], #talkClose').length"), 0, 'nothing to erase, nor to close');
  // Words that look like HTML stay words.
  const text = '<img src=x onerror="window.bad=1"> <b>Moi</b>\nDeuxième ligne';
  await page(`type('#say textarea', ${JSON.stringify(text)}); q('#say button').click(); await until(() => q('.said.mine'))`);
  assert.deepEqual(
    await page("return [q('.said.mine .text').textContent, q('.said.mine').querySelectorAll('img, .text b').length, !!window.bad]"),
    [text, 0, false],
  );
  assert.equal(await page("return q('#say textarea').value"), '');
  assert.ok((await wide()) <= 0);
  await answer(true);
  await page("q('[data-unsay]').click(); await until(() => !q('.said.mine'))");
  assert.deepEqual(kept('Aurores'), ['Déjà là']);
});

test('a dot on the tiles until the message is on screen; none for what I wrote', { skip }, async () => {
  await say('Piano', 'As-tu commencé?');
  await visit(`${site}/#`, '.tile .dot', '.list .dot');
  assert.equal(await page("return document.querySelectorAll('.dot').length"), 2, 'the category, and the dream');
  assert.equal(await page("return entry('Piano').querySelector('.dot').textContent"), fr('talk.unread'));
  await page(
    "hold('/talk/read'); entry('Piano').click(); await until(() => q('.said')); q('.said').scrollIntoView(); await asked('/talk/read')",
  );
  await page("free('/talk/read'); await settled(); location.hash = ''; await until(() => q('.tile')); ");
  assert.equal(await page("return document.querySelectorAll('.dot').length"), 0);
  await as('t-fanny');
  await visit(`${site}/#shared`, '.people a');
  // Jules’s message on the first dream is news to Fanny only if she has not been there: here she has.
  await say('Fjord', 'Viens!', 't-jules');
  await visit(`${site}/#shared`, '.people .dot');
  await visit(`${site}/#l=${list}`, '.tile .dot');
});

test('what is being written waits, from page to page, and after a refusal', { skip }, async () => {
  await visit(`${site}/#d=${D.Fjord}`, '#say');
  await page("type('#say textarea', 'Pas fini'); location.hash = ''; await until(() => q('.tile'))");
  await visit(`${site}/#d=${D.Fjord}`, '#say');
  assert.equal(await page("return q('#say textarea').value"), 'Pas fini');
  // Something else changed on the page: the text is still there.
  await page("type('#addStep input', 'Une étape'); q('#addStep button').click(); await until(() => q('[data-unstep]') && q('#say'))");
  assert.equal(await page("return q('#say textarea').value"), 'Pas fini');
  // Closed on another device meanwhile.
  await call('PUT', `/dreams/${D.Fjord}/talk`, { closed: true });
  await page("q('#say button').click(); await until(() => !q('#say') && q('#toast.bad'))");
  await page("q('#talkClose').click(); await until(() => q('#say'))");
  assert.equal(await page("return q('#say textarea').value"), 'Pas fini');
});

test('another account in the same browser: neither the text, nor the name, nor the messages cross', { skip }, async () => {
  const at = `${site}/#d=${D.Aurores}`,
    hers = `${site}/#l=${list}&d=${D.Aurores}`,
    before = kept('Aurores');
  await visit(at, '#say');
  await page("type('#say textarea', 'Brouillon de Jules')");
  // Jules's session ended elsewhere; Fanny signs in here.
  await as('t-fanny');
  await page("q('#say button').click(); await until(() => q('#toast.bad')); await settled()");
  assert.deepEqual(kept('Aurores'), before, 'nothing goes under a name that was not said');
  await visit(hers, '#say');
  assert.equal(await page("return q('#say textarea').value"), '');
  assert.ok(!(await page('return JSON.stringify({ ...localStorage })')).includes('Brouillon'));
  // Signed out in another app: nothing stays to be read, on this page or back on it.
  await page("type('#say textarea', 'Encore là')");
  await as('t-nobody');
  await page("q('#say button').click(); await until(() => q('#talk').hidden && !q('.said'))");
});

test('the owner: whom it is read by, closed and open again, and alone once it is private', { skip }, async () => {
  await visit(`${site}/#d=${D.Piano}`, '#say');
  assert.equal(await page("return q('#sayTo').textContent"), fr('talk.readByOwn', { names: 'Fanny', name: 'Jules' }));
  assert.ok(await page("return q('[data-unsay]').closest('.said:not(.mine)') !== null"), 'someone else’s can go');
  await page("q('#talkClose').click(); await until(() => !q('#say'))");
  assert.ok(await page(`return q('#talk').textContent.includes(${JSON.stringify(fr('talk.closed'))})`));
  await page("q('#talkClose').click(); await until(() => q('#say'))");
  await call('PUT', '/dreams/' + D.Piano, { audience: 'private' });
  await visit(`${site}/#d=${D.Piano}`, '.said');
  assert.ok(await page(`return q('#talk .notice').textContent === ${JSON.stringify(fr('talk.alone'))} && !q('#say') && !q('#talkClose')`));
  // One that was never shared says nothing of it.
  await visit(`${site}/#d=${D.Seul}`, '#addNote');
  await page('await settled()');
  assert.equal(await page("return q('#talk').hidden"), true);
});

test('« See as… » shows it and changes nothing; the secret link never does', { skip }, async () => {
  await say('Aurores', 'Pour voir');
  await visit(`${site}/#as=m-fanny&d=${D.Aurores}`, '.said');
  assert.equal(await page("return document.querySelectorAll('#say, [data-unsay], #talkClose').length"), 0);
  const { link } = await call('PUT', '/list/link', { on: true });
  for (const at of [`as=link`, `s=${link}`]) {
    await visit(`${site}/#${at}&d=${D.Aurores}`, '.dream h1');
    await page('await settled()');
    assert.equal(await page("return !!q('#talk') || document.body.textContent.includes('Pour voir')"), false, at);
  }
});

test('nothing goes past the screen of a phone, in any language', { skip }, async () => {
  await say('Aurores', 'Donaudampfschifffahrtsgesellschaftskapitänsmütze'.repeat(4));
  for (const lang of LANGS) {
    await speak(lang);
    await visit(`${site}/#d=${D.Aurores}`, '.said', '#say');
    assert.ok((await wide()) <= 0, lang);
    assert.deepEqual(
      await page(
        "return [...document.querySelectorAll('#talk *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).map(e => e.outerHTML.slice(0, 80))",
      ),
      [],
      lang,
    );
  }
});

const openGarden = async () => {
  await visit(`${site}/#garden`, '#gPass');
  await page(`type('#gPass', ${JSON.stringify(PASS)}); q('#gOpen button').click(); await until(() => !q('#gPass')); await settled()`);
};
test('a dream with messages goes into a locked category only once its owner knows they are lost', { skip }, async () => {
  await say('Verrou', 'Un mot');
  await say('Verrou', 'Un autre');
  const { me, name } = await call('GET', `/dreams/${D.Verrou}/talk`, undefined, 't-fanny');
  await call('PUT', `/dreams/${D.Verrou}/reactions`, { on: null, emoji: '❤️', me, name }, 't-fanny');
  await openGarden();
  const move = `location.hash = 'edit=${D.Verrou}'; await until(() => q('#dreamForm')); q('#category').value = 'garden';
    q('#category').dispatchEvent(new Event('change', { bubbles: true })); save(); await until(() => said.length)`;
  await answer(false);
  await page(move + '; await settled()');
  const asked = await page('return said[0]');
  for (const words of [fr('talk.lossAsk', { n: 2 }), fr('react.lossAsk', { n: 1 })]) assert.ok(asked.includes(words), words);
  assert.deepEqual(kept('Verrou'), ['Un mot', 'Un autre'], 'refused, all of it stays');
  // Someone writes just as the readable version is about to be erased.
  await answer(true);
  await page(`hold('/erase'); save(); await asked('/erase')`);
  await say('Verrou', 'Attends!');
  await page("free('/erase'); await until(() => q('#toast.bad')); await settled()");
  assert.equal(await page("return q('#toast').textContent"), fr('talk.lossNew'));
  assert.deepEqual(kept('Verrou'), ['Un mot', 'Un autre', 'Attends!']);
  await page('said.length = 0; save(); await until(() => said.length); await until(() => q(".dream")); await settled()');
  assert.ok((await page('return said[0]')).includes(fr('talk.lossAsk', { n: 3 })));
  assert.deepEqual(kept('Verrou'), []);
  assert.equal(await page("return q('#talk').hidden"), true);
  assert.equal(app.sql('DB', `SELECT id FROM dreams WHERE id='${D.Verrou}'`).length, 0);
});

test('a whole category: how many messages go is said, and those that come later are asked about again', { skip }, async () => {
  const { id } = await call('POST', '/categories', { name: 'Hiver', drawing: 'aurora' });
  await call('PUT', '/dreams/' + D.Lot, { category: id });
  await say('Lot', 'Un');
  await openGarden();
  const asks = `await until(() => q('[data-yes]')); const ask = q('[data-yes]').closest('dialog').textContent;`;
  // Said after the question, while the dream was on its way: it stays readable, and whole.
  const first = page(`location.hash = 'settings'; await tap('[data-do="edit"][data-id="${id}"]'); await until(() => q('[data-lock]'));
    hold('/erase'); q('[data-lock]').click(); ${asks} q('[data-yes]').click(); await asked('/erase'); return ask`);
  assert.ok((await first).includes(fr('talk.lossAsk', { n: 1 })));
  await say('Lot', 'Deux');
  await page("free('/erase'); await until(() => q('#toast.bad')); await until(() => !q('dialog')); await settled()");
  assert.ok((await page("return q('#toast').textContent")).includes(fr('talk.lossNew')));
  assert.deepEqual(kept('Lot'), ['Un', 'Deux']);
  // Going on with it asks again: « Cancel », then yes.
  const on = "(await until(() => [...document.querySelectorAll('[data-go]')].at(-1))).click();";
  await page(`location.hash = ''; await until(() => q('.tile')); [...document.querySelectorAll('.tile')].find(t => t.querySelector('b').textContent === 'Hiver' && /garden/.test(t.href)).click();
    await until(() => q('[data-go]'))`);
  assert.ok((await page(`${on} ${asks} q('[data-no]').click(); await settled(); return ask`)).includes(fr('talk.lossAsk', { n: 2 })));
  assert.deepEqual(kept('Lot'), ['Un', 'Deux']);
  await page(`${on} ${asks} q('[data-yes]').click(); await until(() => q('#gGoing')); await until(() => !q('dialog')); await settled()`);
  assert.deepEqual(kept('Lot'), []);
  assert.equal(app.sql('DB', `SELECT id FROM dreams WHERE id='${D.Lot}'`).length, 0);
});

/** `slow(method)`: the server's next answer to it reaches the page only at `give()`; `before`: it is not even asked until then. */
const LATE = `const real = window.fetch; let give; const given = new Promise(r => { give = r; }), late = { GET: 0, POST: 0 };
  const slow = (method, before) => { window.fetch = async (u, o) => {
    if (!String(u).endsWith('/talk') || (o?.method ?? 'GET') !== method || late[method]++) return real(u, o);
    if (before) { await given; return real(u, o); }
    const r = await real(u, o); await given; return r; }; };`;

test('a message sent stays on the page when what was read before it is answered after it', { skip }, async () => {
  await plant('Tard');
  await say('Tard', 'Un message');
  await visit(`${site}/#d=${D.Tard}`, '#say');
  // The note draws the page again, which reads the discussion; the message goes meanwhile.
  await page(`${LATE} slow('GET'); type('#addNote textarea', 'Note'); q('#addNote button').click();
    await until(() => q('.note') && q('#say') && late.GET); await wait(100); type('#say textarea', 'Le mien'); q('#say button').click();
    await until(() => document.querySelectorAll('.said').length === 2); give(); await wait(300)`);
  assert.equal(await page("return document.querySelectorAll('.said').length"), 2);
});

test('a message on its way when the page is drawn again shows on the new one', { skip }, async () => {
  await plant('Entre');
  await say('Entre', 'Un message');
  await visit(`${site}/#d=${D.Entre}`, '#say');
  await page(`${LATE} slow('POST', true); type('#say textarea', 'Le mien'); q('#say button').click(); await until(() => late.POST);
    type('#addNote textarea', 'Note'); q('#addNote button').click(); await until(() => q('.note') && q('#say')); await wait(300); give(); await wait(500)`);
  assert.deepEqual(kept('Entre'), ['Un message', 'Le mien']);
  assert.deepEqual(await page("return [document.querySelectorAll('.said').length, q('#say textarea').value]"), [2, '']);
});

test('two changes at once: the page ends with both, whichever is answered last', { skip }, async () => {
  await plant('Double');
  await say('Double', 'Un message');
  await visit(`${site}/#d=${D.Double}`, '#say');
  await answer(true);
  // The message is written first, and its answer, which still has the one erased meanwhile, comes last.
  await page(`${LATE} slow('POST'); type('#say textarea', 'Le mien'); q('#say button').click(); await until(() => late.POST); await wait(200);
    q('[data-unsay]').click(); await until(() => !document.body.innerText.includes('Un message')); give();
    await wait(400)`);
  assert.deepEqual(kept('Double'), ['Le mien']);
  assert.deepEqual(await page("return [...document.querySelectorAll('.said .text')].map(e => e.textContent)"), ['Le mien']);
});

test('the discussion and the shared journal each say who reads them, and keep what is typed', { skip }, async () => {
  await plant('Ensemble', {
    audience: 'some',
    shares: [
      { kind: 'group', id: 'PG' },
      { kind: 'member', id: 'm-fanny', journal: { notes: [] } },
    ],
  });
  await call('POST', `/dreams/${D.Ensemble}/notes`, { text: 'Ma note', readers: ['m-fanny'] });
  await say('Ensemble', 'Un message');
  await visit(`${site}/#d=${D.Ensemble}`, '#say');
  const names = new Intl.ListFormat('fr').format(['Famille Tremblay', 'Fanny']);
  assert.deepEqual(await page("return [q('#sayTo').textContent, q('#noteTo').textContent]"), [
    fr('talk.readByOwn', { names, name: 'Jules' }),
    fr('note.will', { names: 'Fanny' }),
  ]);
  assert.ok(await page("return !q('#talk').contains(q('#addNote')) && !!(q('#talk').compareDocumentPosition(q('#addNote')) & 4)"));
  assert.ok(await page("return !q('#talk').textContent.includes('Ma note')"));
  assert.ok((await wide()) <= 0);
  // A note sent leaves the message being written, and the other way round.
  await page(`type('#say textarea', 'Pas fini'); type('#addNote textarea', 'Autre note'); q('#addNote button').click();
    await until(() => document.querySelectorAll('.note').length === 2 && q('#say'))`);
  assert.equal(await page("return q('#say textarea').value"), 'Pas fini');
  await page(
    `type('#addNote textarea', 'En cours'); q('#say button').click(); await until(() => document.querySelectorAll('.said').length === 2)`,
  );
  assert.equal(await page("return q('#addNote textarea').value"), 'En cours');
  assert.deepEqual(kept('Ensemble'), ['Un message', 'Pas fini']);
  // For Fanny, two sections apart.
  await as('t-fanny');
  await visit(`${site}/#l=${list}&d=${D.Ensemble}`, '#say');
  assert.deepEqual(
    await page(
      "return [q('#talk').querySelectorAll('.note').length, document.querySelectorAll('.note').length, q('main').textContent.includes('Un message')]",
    ),
    [0, 2, true],
  );
  assert.ok(await page(`return q('main').textContent.includes(${JSON.stringify(fr('journal.given'))})`));
  assert.ok((await wide()) <= 0);
});
