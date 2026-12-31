// The reactions of a dream of a locked category, in a Chrome without a window: the same row and pills as on any shared dream, for
// its owner, whoever it is open to, and « See as… »; read again meanwhile; the dot; a move and the questions before it.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import './keys.mjs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { middle, touch } from './touch.mjs';
import { buildUi } from './ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { GARDEN, TOKEN_HEADER } from '../shared/garden.ts';
import { newCode, newId } from '../src/ui/garden/crypto.ts';
import { Ring } from '../src/ui/garden/ring.ts';
import { acceptInvite, createGarden, openMine, openTheirs, readGardens } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie',
  THEIRS = 'la rivière est douce en juin';
let app, site, garden, id;
const wireOf = who => {
  const send = async (method, path, body, token) => {
    const r = await fetch(app.base + '/api' + path, {
        method,
        headers: { cookie: `pl_session=t-${who}`, ...(token ? { [TOKEN_HEADER]: token } : {}) },
        body,
      }),
      bytes = new Uint8Array(await r.arrayBuffer());
    if (r.ok) return bytes;
    throw Object.assign(new Error('refused'), JSON.parse(Buffer.from(bytes).toString()));
  };
  return {
    call: async (m, p, b, t) => JSON.parse(Buffer.from(await send(m, p, b === undefined ? undefined : JSON.stringify(b), t)).toString()),
    bytes: (p, b, t) => send(b ? 'PUT' : 'GET', p, b, t),
  };
};
const J = wireOf('jules'),
  F = wireOf('fanny'),
  M = wireOf('max'),
  none = { get: () => 0, set: () => {} };
const content = title => ({ title, text: '', since: UNKNOWN, status: 'someday', created: '2026-01-02T03:04:05.000Z' });
/** Each as they have it now, from another device. */
const mine = async () => {
  const g = await openMine(J, none, (await readGardens(J)).mine, { passphrase: PASS });
  await g.loadTalk();
  return g;
};
const theirs = async (w = F) => {
  const f = await openTheirs(w, none, (await readGardens(w)).others[0], THEIRS);
  await f.loadTalk();
  return f;
};
const letIn = async (g, w, member) => {
  app.sql('PL', `UPDATE partners SET partner_id='${member}' WHERE member_id='m-jules'`);
  const code = await g.invite({ member }, true);
  return acceptInvite(w, none, (await readGardens(w)).others[0], code, THEIRS);
};
const idOf = (g, text, e = id) => g.talkOf(e).messages.find(m => m.text === text).id;
const kept = async (e = id) => (await mine()).talkOf(e).reactions.map(r => [r.by, r.text]);
const size = (width, height) =>
  cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: process.env.SHOTS ? 2 : 1, mobile: width < 700 });
const shot = async (name, on = '#talk') => {
  if (!process.env.SHOTS) return;
  await page(`q('#toast').classList.remove('on'); q(${JSON.stringify(on)})?.scrollIntoView({ block: 'center' }); await wait(400)`);
  writeFileSync(`${process.env.SHOTS}/${name}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
};
const cookie = (name, value) => cdp('Network.setCookie', { name, value, url: site });
const as = who => cookie('pl_session', `t-${who}`);
const at = async (hash, pass = PASS) => {
  await visit(`${site}/?${Math.random()}#${hash}`, '#gPass');
  await page(`window.asks = []; window.confirm = m => (asks.push(m), true);
    q('#gPass').value = ${JSON.stringify(pass)}; q('#gPass').closest('form').querySelector('.btn').click(); await until(() => !q('#gPass')); await settled()`);
};
const dreamAt = (e = id) => at(`d=${e}`),
  theirDream = (e = id) => at(`g=${garden.id}&d=${e}`, THEIRS);
/** What shows: the pills of the dream, those of each message, and whether one may react to each. */
const PILLS = `const pills = x => [...x.querySelectorAll('[data-who]')].map(b => b.textContent.trim() + (b.classList.contains('mine') ? ' *' : ''));
  const seen = () => [pills(q('#reactions')), !!q('#reactions .react'), [...document.querySelectorAll('.said')].map(m => [m.querySelector('.text').textContent, ...pills(m), !!m.querySelector('.react')])]; `;
const seen = () => page(`${PILLS} await settled(); return seen()`);
/** Chooses an emoji, by the button of the dream (''), or of the message of these words. */
const button = text =>
  text
    ? `[...document.querySelectorAll('.said')].find(m => m.querySelector('.text').textContent === ${JSON.stringify(text)}).querySelector('.react')`
    : "q('#reactions .react')";
const CHOOSE = (text, emoji) =>
  `${button(text)}.click(); q('.reacting [data-emoji="${emoji}"]').click(); await until(() => !q('.reacting')); await settled(); `;

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(
    ['jules', 'fanny', 'max'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW),
      ('m-max','PG','Max','max@exemple.test',NULL,0,1,0,$NOW);
    INSERT INTO partners (member_id,partner_id) VALUES ('m-jules','m-fanny');`,
  );
  site = app.base.replace('127.0.0.1', 'localhost');
  await J.call('GET', '/list');
  await J.call('PUT', '/list', { shares: [{ kind: 'group', id: 'PG' }] });
  garden = await createGarden(J, none, PASS, newCode());
  id = await garden.save(null, 0, content('Dormir dans un phare'), []);
  await startChrome(site, 't-jules');
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
});
after(async () => {
  await stopChrome();
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  app.sql('DB', 'DELETE FROM dream_sends; DELETE FROM dream_reaction_sends');
  app.sql('PL', 'DELETE FROM throttle');
  await cdp('Storage.clearDataForOrigin', { origin: site, storageTypes: 'local_storage' });
  await cookie('lang', 'fr');
  await as('jules');
  await size(375, 812);
});

test('nobody to react without anyone else; then she reacts to the dream and to messages, he to messages only', { skip }, async () => {
  await dreamAt();
  assert.deepEqual(await seen(), [[], false, []]);
  await letIn(garden, F, 'm-fanny');
  await garden.say(id, 'On y va en train de nuit ?');
  await as('fanny');
  await theirDream();
  assert.deepEqual(await seen(), [[], true, [['On y va en train de nuit ?', true]]]);
  await page(`${button('')}.click()`);
  assert.match(await page("return q('.reacting .hint').textContent"), /^Sera lu par Jules, et par toute personne/);
  await shot('01-choisir', '#reactions');
  await page(`${button('')}.click()`);
  await page(`${CHOOSE('', '🙋')} ${CHOOSE('On y va en train de nuit ?', '❤️')}`);
  assert.deepEqual(await seen(), [['🙋 1 *'], true, [['On y va en train de nuit ?', '❤️ 1 *', true]]]);
  await as('jules');
  await dreamAt();
  assert.deepEqual(await seen(), [['🙋 1'], false, [['On y va en train de nuit ?', '❤️ 1', true]]]);
  await page(CHOOSE('On y va en train de nuit ?', '❤️'));
  assert.deepEqual((await seen())[2], [['On y va en train de nuit ?', '❤️ 2 *', true]]);
  await shot('02-proprietaire', '#talk');
  assert.equal(await page(`q('.said [data-who]').click(); return q('.reacting ul').textContent.replaceAll('×', ' ').trim()`), 'Fanny Vous');
  await shot('03-de-qui', '.said');
  // Another one, then none.
  await page(`q('.said [data-who]').click(); ${CHOOSE('On y va en train de nuit ?', '😂')}`);
  assert.deepEqual((await seen())[2][0], ['On y va en train de nuit ?', '❤️ 1', '😂 1 *', true]);
  await page(CHOOSE('On y va en train de nuit ?', '😂'));
  assert.deepEqual((await seen())[2][0], ['On y va en train de nuit ?', '❤️ 1', true]);
  assert.deepEqual(await kept(), [
    ['them', '🙋'],
    ['them', '❤️'],
  ]);
});

test('« See as… » and a closed discussion show them, with nothing to do; the owner takes any away', { skip }, async () => {
  await at('c=garden');
  await page(`await go('as=m-fanny&d=${id}', '.seeing ~ main .said')`);
  assert.deepEqual(await seen(), [['🙋 1'], false, [['On y va en train de nuit ?', '❤️ 1', false]]]);
  assert.equal(await page("q('#reactions [data-who]').click(); return !!q('.reacting [data-unreact]')"), false);
  await dreamAt();
  await page("q('#talkClose').click(); await settled()");
  assert.deepEqual(await seen(), [['🙋 1'], false, [['On y va en train de nuit ?', '❤️ 1', false]]]);
  await as('fanny');
  await theirDream();
  assert.deepEqual(await seen(), [['🙋 1 *'], false, [['On y va en train de nuit ?', '❤️ 1 *', false]]]);
  await as('jules');
  await dreamAt();
  await page(
    "q('#talkClose').click(); await settled(); q('#reactions [data-who]').click(); q('.reacting [data-unreact]').click(); await until(() => !q('.reacting')); await settled()",
  );
  assert.deepEqual((await seen())[0], []);
  assert.deepEqual(await kept(), [['them', '❤️']]);
});

test('the dot: for a reaction meant for me, gone once it was on screen; never read past a message not seen', { skip }, async () => {
  const f = await theirs();
  await dreamAt();
  await page("q('.said:last-of-type').scrollIntoView(); await settled(); await wait(200)");
  await f.react(id, '', '🌟');
  const dots = async () => {
    await at('c=garden');
    return page("await until(() => q('[data-id]')); await settled(); return !!q('[data-id] .dot')");
  };
  assert.equal(await dots(), true);
  await page(
    `location.hash = 'd=${id}'; await until(() => q('#reactions [data-who]')); q('#reactions').scrollIntoView({ block: 'center' }); await wait(400); await settled()`,
  );
  assert.equal(await dots(), false);
  // On her own message, hers is not news to him; his to hers is, to her.
  await f.say(id, 'Avec une grande couverture');
  await f.react(id, idOf(f, 'Avec une grande couverture'), '👏');
  await page(
    `location.hash = 'd=${id}'; await until(() => document.querySelectorAll('.said').length === 2); q('.said:last-of-type').scrollIntoView({ block: 'center' }); await wait(400); await settled()`,
  );
  await f.loadTalk();
  await f.unreact(f.talkOf(id).reactions.find(r => r.text === '👏'));
  await f.react(id, idOf(f, 'Avec une grande couverture'), '🎉');
  assert.equal(await dots(), false);
  await (await mine()).react(id, idOf(f, 'Avec une grande couverture'), '😍');
  await f.loadTalk();
  assert.equal(f.talkOf(id).unread, true);
  // One that is out of sight is not seen because another is.
  for (let i = 0; i < 9; i++) {
    app.sql('DB', 'DELETE FROM dream_sends');
    await f.say(id, `Une ligne de plus ${i}`);
  }
  app.sql('DB', 'DELETE FROM dream_sends');
  await f.react(id, '', '🌈');
  assert.equal(await dots(), true);
  await page(
    `location.hash = 'd=${id}'; await until(() => q('#reactions [data-who]')); await settled(); scrollTo(0, 0); q('#reactions').scrollIntoView({ block: 'end' }); await wait(400); await settled()`,
  );
  assert.equal((await mine()).talkOf(id).unread, true);
  await page("[...document.querySelectorAll('.said')].at(-1).scrollIntoView({ block: 'center' }); await wait(500); await settled()");
  assert.equal((await mine()).talkOf(id).unread, false);
});

test('read again while a row is open: it stays, its choice goes, and what came shows once it is closed', { skip }, async () => {
  await dreamAt();
  const f = await theirs(),
    first = 'On y va en train de nuit ?';
  // Drawn from what it knows, its reading on its way, with something new in it.
  const reading = async text => {
    await f.say(id, text);
    await page(
      `location.hash = 'c=garden'; await until(() => !q('#talk')); await settled(); hold('/messages?after'); location.hash = 'd=${id}'; await until(() => q('.said .react')); await asked('/messages?after')`,
    );
  };
  await reading('Pendant ce temps');
  const r = await page(`${PILLS} ${button(first)}.click(); const row = q('.reacting'); free('/messages?after'); await settled();
    const still = row.isConnected, before = document.querySelectorAll('.said').length;
    q('.reacting [data-emoji="👏"]').click(); await until(() => !q('.reacting')); await settled();
    return [still, document.querySelectorAll('.said').length - before, seen()[2][0]]`);
  assert.deepEqual(r, [true, 1, [first, '❤️ 1', '👏 1 *', true]]);
  // Closed without choosing: it shows too; and the keyboard is back where it was.
  await reading('Et encore');
  assert.deepEqual(
    await page(`const b = ${button(first)}; b.focus(); b.click(); free('/messages?after'); await settled(); const n = document.querySelectorAll('.said').length;
      dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await settled();
      return [document.querySelectorAll('.said').length - n, document.activeElement === ${button(first)}]`),
    [1, true],
  );
  // By a finger held on the message, as it is read again.
  await reading('Et enfin');
  await page(`${button(first)}.closest('.said').scrollIntoView({ block: 'center' }); await wait(100)`);
  const p = await middle("q('.said .text')");
  await touch('touchStart', p);
  await page("await wait(100); free('/messages?after'); await wait(500)");
  await touch('touchEnd');
  assert.equal(await page("await settled(); return !!q('.reacting [data-copy]')"), true);
  await page(`q('.reacting [data-emoji="😮"]').click(); await until(() => !q('.reacting')); await settled()`);
  assert.deepEqual((await seen())[2][0], [first, '❤️ 1', '😮 1 *', true]);
});

test('too many in a minute: it is said, for a reaction as for a message; what was typed stays, and nothing goes', { skip }, async () => {
  await dreamAt();
  const before = await seen(),
    first = 'On y va en train de nuit ?';
  app.sql(
    'DB',
    `INSERT INTO dream_sends (account,at) WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM k WHERE i<${GARDEN.sendsMinute}) SELECT 'garden:acc-jules', '${new Date().toISOString()}' FROM k`,
  );
  const told = `await until(() => q('#toast').textContent); await settled(); return q('#toast').textContent`,
    says = /rien n'a été envoyé, et ce que vous écriviez reste là. Réessayez dans une minute/;
  await page("const f = q('#say textarea'); f.value = 'Je réfléchis'; f.dispatchEvent(new Event('input', { bubbles: true }))");
  assert.match(
    await page(`q('#toast').textContent = ''; ${button(first)}.click(); q('.reacting [data-emoji="👏"]').click(); ${told}`),
    says,
  );
  assert.match(await page(`q('#toast').textContent = ''; q('#say button').click(); ${told}`), says);
  assert.equal(await page("return q('#say textarea').value"), 'Je réfléchis');
  assert.deepEqual(await seen(), before);
  // A minute later, the same words go.
  app.sql('DB', 'DELETE FROM dream_sends');
  await page("q('#say button').click(); await settled(); await until(() => !q('#say textarea').value)");
  assert.equal((await seen())[2].at(-1)[0], 'Je réfléchis');
});

test('open to someone else since the row was opened: nothing is sent, and it is said who would see it', { skip }, async () => {
  await dreamAt();
  const g = await mine();
  await page(`${button('On y va en train de nuit ?')}.click()`);
  await g.endAccess();
  await letIn(g, M, 'm-max');
  const n = app.sql('DB', 'SELECT COUNT(*) n FROM dream_garden_messages')[0].n;
  const said = await page(
    `q('#toast').textContent = ''; q('.reacting [data-emoji="🙋"]').click(); await until(() => q('#toast').textContent); await settled(); return q('#toast').textContent`,
  );
  assert.match(said, /Max/);
  assert.doesNotMatch(said, /Fanny/);
  assert.equal(app.sql('DB', 'SELECT COUNT(*) n FROM dream_garden_messages')[0].n, n);
  // The one before is not named, nor taken for the one who is there.
  assert.equal(
    await page(
      "await until(() => !q('.reacting')); await settled(); q('.said [data-who]').click(); return q('.reacting ul').textContent.replace('×', '')",
    ),
    'Quelqu’un qui avait accès avant'.replace('’', "'"),
  );
  await shot('04-quelquun-avant', '.said');
  await g.loadTalk();
  await g.endAccess();
  await letIn(g, F, 'm-fanny');
});

test('a readable dream comes with its reactions; out again, they are lost and it is said', { skip }, async () => {
  const d = (await J.call('POST', '/dreams', { title: 'Traverser un lac gelé', category: 'travel', since: UNKNOWN, audience: 'list' })).id,
    { me, name } = await F.call('GET', `/dreams/${d}/talk`);
  await F.call('POST', `/dreams/${d}/talk`, { text: 'Avec une luge', me, name });
  await F.call('PUT', `/dreams/${d}/reactions`, { on: null, emoji: '🙋', me, name });
  await at('c=garden');
  await page(`await go('d=${d}', '.dream'); await settled(); ${CHOOSE('Avec une luge', '❤️')}`);
  const move =
    to => `await toForm(); await until(() => q('#why')); { const m = q('#category'), o = [...m.options].find(o => o.text.includes(${JSON.stringify(to)})); m.value = o.value; for (const e of ['input', 'change']) m.dispatchEvent(new Event(e, { bubbles: true })); }
    asks.length = 0; save(); await until(() => q('#done') && !q('#dreamForm')); await settled(); return asks.join(' ')`;
  // Another emoji, between the copy and the erasing.
  await page(`hold('/erase'); window.moving = (async () => { ${move('Jardin')} })(); await asked('/erase')`);
  await F.call('PUT', `/dreams/${d}/reactions`, { on: null, emoji: '🌈', me, name });
  const asked = await page("free('/erase'); return await window.moving");
  assert.doesNotMatch(asked, /réaction/);
  assert.deepEqual(await seen(), [['🌈 1'], false, [['Avec une luge', '❤️ 1 *', true]]]);
  await shot('05-venues-avec-le-reve', '#reactions');
  assert.equal(app.sql('DB', `SELECT COUNT(*) n FROM dream_reactions WHERE dream_id='${d}'`)[0].n, 0);
  const all = [...(await mine()).entries.values()].filter(e => e.content.title === 'Traverser un lac gelé');
  assert.equal(all.length, 1);
  const out = await page(move('Voyages'));
  assert.match(out, /Le message de sa discussion ne le suit pas/);
  assert.match(out, /2 réactions seront effacées pour de bon/);
});

test('unlocking goes on without a question when only what never shows is left', { skip }, async () => {
  const c = await J.call('POST', '/categories', { name: 'Presque sortie', drawing: 'summit' }),
    all = await Ring.open(await mine()),
    g = await all.add({ name: 'Presque sortie', drawing: 'summit' }),
    e = await g.save(null, 0, content('Un dernier rêve'), []);
  await g.bringSaid(e, { backup: garden.id }, [
    { from: 'a', guest: 0, text: 'Un mot', at: '2026-01-02T03:04:05.000Z' },
    { from: 'b', guest: 0, text: '❤️', at: '2026-01-02T03:04:05.000Z', on: 'a' },
  ]);
  app.sql('DB', `DELETE FROM dream_garden_messages WHERE id='${idOf(g, 'Un mot', e)}'`);
  await g.describe({ leaving: c.id });
  // They could not be erased as the garden opened.
  await visit(`${site}/?${Math.random()}#c=garden`, '#gPass');
  await page(`const real = window.fetch; window.fetch = async (u, o) => { if (window.refuse && String(u).includes('/messages/erase')) throw new TypeError('offline'); return real(u, o); }; window.refuse = true;
    q('#gPass').value = ${JSON.stringify(PASS)}; q('#gPass').closest('form').querySelector('.btn').click(); await until(() => !q('#gPass')); await settled(); window.refuse = false`);
  assert.equal(app.sql('DB', `SELECT COUNT(*) n FROM dream_garden_messages WHERE entry='${e}'`)[0].n, 1);
  assert.equal(
    await page(
      `await go('', '.tile'); [...document.querySelectorAll('.tile')].find(t => t.textContent.includes('Presque sortie') && t.matches('.locked, [href*="garden"]')).click(); await until(() => q('[data-go]')); q('#toast').textContent = ''; q('[data-go]').click(); await until(() => q('[data-yes]') || q('#toast').textContent); return !!q('[data-yes]')`,
    ),
    false,
  );
  await page('await settled()');
  assert.ok((await J.call('GET', '/list')).dreams.some(d => d.title === 'Un dernier rêve'));
});

test('« See as… » erases nothing, a page of one’s own does what no longer counts', { skip }, async () => {
  const g = await mine(),
    e = await g.save(null, 0, content('Un reste'), []);
  await g.bringSaid(e, { backup: newId() }, [
    { from: 'a', guest: 0, text: 'Un mot', at: '2026-01-02T03:04:05.000Z' },
    { from: 'b', guest: 0, text: '❤️', at: '2026-01-02T03:04:05.000Z', on: 'a' },
    { from: 'c', guest: 0, text: 'Un autre', at: '2026-01-02T03:04:05.000Z' },
  ]);
  app.sql('DB', `DELETE FROM dream_garden_messages WHERE id='${idOf(g, 'Un mot', e)}'`);
  const left = () => app.sql('DB', `SELECT COUNT(*) n FROM dream_garden_messages WHERE entry='${e}'`)[0].n;
  await at(`as=m-fanny&d=${e}`);
  await page("await until(() => q('.said')); await settled()");
  assert.equal(left(), 2);
  await page(`location.hash = 'd=${e}'; await until(() => q('#say')); await settled()`);
  assert.equal(left(), 1);
});

test('on a phone and a computer, in every language', { skip }, async () => {
  const f = await theirs();
  await f.react(id, '', '🙋');
  for (const [w, high] of [
    [320, 640],
    [1280, 800],
  ]) {
    await size(w, high);
    for (const file of readdirSync(new URL('../locales/ui/', import.meta.url))) {
      await cookie('lang', file.replace('.json', ''));
      await dreamAt();
      assert.deepEqual(
        await page(
          `await until(() => q('.said .react')); q('.said .react').click(); const r = q('.reacting').getBoundingClientRect(); return [document.documentElement.scrollWidth <= innerWidth, r.left >= 0 && r.right <= innerWidth]`,
        ),
        [true, true],
        `${file} ${w}`,
      );
    }
  }
  await cookie('lang', 'fr');
  await dreamAt();
  await page("await until(() => q('.said .react'))");
  await shot('06-ordinateur', '.said');
});
