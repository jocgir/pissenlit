// The discussion of a dream of a locked category, in a Chrome without a window: for its owner, for whoever it is open to, and on
// « See as… »; what is being typed; the garden closed; moves with and without the messages, stopped on the way; someone new; the
// end of an access; a copy put back.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import './keys.mjs';
import { cdp, page, PNG, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { nothingOf } from './nothing.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { Ring } from '../src/ui/garden/ring.ts';
import { acceptInvite, createGarden, openMine, openTheirs, readGardens } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie',
  FANNY = 'la rivière est douce en juin',
  // Made up; none may be found where nothing is to be readable.
  ASK = 'On y va en train de nuit ?',
  YES = 'Oui, avec une grande couverture.',
  TYPED = 'Je pense encore aux marmottes';
let app, site, garden, id;
const wireOf = who => {
  const send = async (method, path, body, token) => {
    const r = await fetch(app.base + '/api' + path, {
      method,
      headers: { cookie: `pl_session=t-${who}`, ...(token ? { [TOKEN_HEADER]: token } : {}) },
      body,
    });
    const bytes = new Uint8Array(await r.arrayBuffer());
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
/** Everything as it is now, from another device. */
const now = async () => {
  const all = await Ring.open(await openMine(J, none, (await readGardens(J)).mine, { passphrase: PASS }));
  for (const g of all.every) await g.loadTalk();
  return all;
};
const theirs = async () => {
  const f = await openTheirs(
    F,
    none,
    (await readGardens(F)).others.find(o => o.id === garden.id),
    FANNY,
  );
  await f.loadTalk();
  return f;
};
const byTitle = (g, title) => [...g.entries.values()].filter(e => e.content.title === title);
const heard = (g, e) => g.talkOf(e).messages.map(m => [m.by, m.text]);
const letIn = async (g = garden, told = false) => {
  const code = await g.invite({ member: 'm-fanny' }, told);
  const f = await acceptInvite(
    F,
    none,
    (await readGardens(F)).others.find(o => o.id === g.id),
    code,
    FANNY,
  );
  await f.loadTalk();
  return f;
};
const size = (width, height) =>
  cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: process.env.SHOTS ? 2 : 1, mobile: width < 700 });
const shot = async (name, on = '#talk') => {
  if (!process.env.SHOTS) return;
  await page(`q('#toast').classList.remove('on'); q(${JSON.stringify(on)})?.scrollIntoView({ block: 'center' }); await wait(400)`);
  writeFileSync(`${process.env.SHOTS}/${name}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
};
const cookie = (name, value) => cdp('Network.setCookie', { name, value, url: site });
const as = who => cookie('pl_session', `t-${who}`);
/** An address, its door opened; `window.asks` keeps the questions, all answered yes until `window.no`. */
const at = async (hash, pass = PASS) => {
  await visit(`${site}/?${Math.random()}#${hash}`, '#gPass');
  await page(`window.asks = []; window.confirm = m => (asks.push(m), !window.no);
    q('#gPass').value = ${JSON.stringify(pass)}; q('#gPass').closest('form').querySelector('.btn').click(); await until(() => !q('#gPass')); await settled()`);
};
const dreamAt = e => at(`d=${e}`),
  theirDream = e => at(`g=${garden.id}&d=${e}`, FANNY);
/** What is on the discussion, as someone reads it. */
const TALK = `[q('#talk').hidden, [...document.querySelectorAll('.said')].map(m => [m.querySelector('b').textContent, m.querySelector('.text').textContent, !!m.querySelector('[data-unsay]')]), !!q('#say'), q('#talkClose')?.textContent ?? null]`;
const talk = () => page(`await settled(); return ${TALK}`);
const SEND = text =>
  `type('#say textarea', ${JSON.stringify(text)}); q('#say button').click(); await until(() => [...document.querySelectorAll('.said .text')].some(t => t.textContent === ${JSON.stringify(text)})); await settled(); `;
const kept = `JSON.stringify([document.documentElement.outerHTML, document.title, location.href, { ...localStorage }, { ...sessionStorage }])`;
/** In the form of a dream, its category chosen by its name; `save()` moves it. */
const CHOOSE = name =>
    `await toForm(); await until(() => q('#why')); { const m = q('#category'), o = [...m.options].find(o => o.text.includes(${JSON.stringify(name)})); if (!o) throw new Error('not in ' + m.textContent); m.value = o.value; for (const e of ['input', 'change']) m.dispatchEvent(new Event(e, { bubbles: true })); } asks.length = 0; q('#toast').textContent = ''; `,
  MOVE = name => `${CHOOSE(name)} save(); `;
const MOVED = `await until(() => q('#done') && !q('#dreamForm')); await settled(); `;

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
  await garden.save(null, 0, content('Compter les étoiles filantes'), []);
  await startChrome(site, 't-jules');
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
});
after(async () => {
  await stopChrome();
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  app.sql('DB', 'DELETE FROM dream_sends');
  // Nor those invited.
  app.sql('PL', 'DELETE FROM throttle');
  await cdp('Storage.clearDataForOrigin', { origin: site, storageTypes: 'local_storage' });
  await cookie('lang', 'fr');
  await as('jules');
  await size(375, 812);
});

test('while nobody else has access, there is no discussion; once someone does, both write in it', { skip }, async () => {
  await dreamAt(id);
  assert.deepEqual(await talk(), [true, [], false, null]);
  await letIn();
  await dreamAt(id);
  assert.deepEqual(await talk(), [false, [], true, 'Fermer la discussion']);
  assert.match(await page("return q('#sayTo').textContent"), /^Sera lu par Fanny, et par toute personne/);
  await shot('01-proprietaire-vide');
  await page(SEND(ASK));
  assert.deepEqual((await talk())[1], [['Vous', ASK, true]]);
  await as('fanny');
  await theirDream(id);
  assert.deepEqual(await talk(), [false, [['Jules', ASK, false]], true, null]);
  assert.match(await page("return q('#sayTo').textContent"), /^Sera lu par Jules/);
  await page(SEND(YES));
  assert.deepEqual((await talk())[1], [
    ['Jules', ASK, false],
    ['Vous', YES, true],
  ]);
  await shot('02-invitee');
  const all = await now();
  assert.deepEqual(heard(all.root, id), [
    ['me', ASK],
    ['them', YES],
  ]);
});

test('new: a dot on the dream, its category and the list of the other, gone once read; closed, nothing says so', { skip }, async () => {
  const f = await theirs();
  await f.say(id, 'Et une lampe.');
  await visit(`${site}/?1#`, '.tiles');
  const closed = await page(`await settled(); return ${kept}`);
  assert.equal(await page("return document.querySelectorAll('.dot').length"), 0);
  nothingOf(['phare', 'lampe'], closed, 'closed');
  await at('c=garden');
  const dots = `[...document.querySelectorAll('.dot')].map(e => e.closest('li, a')?.querySelector('b')?.textContent)`;
  assert.deepEqual(await page(`await until(() => q('.dot')); return ${dots}`), ['Dormir dans un phare']);
  await shot('03-point-reve', '.list');
  assert.deepEqual(await page(`await go('', '.tiles'); await until(() => q('.tile .dot')); await settled(); return ${dots}`), [
    'Jardin',
    'Dormir dans un phare',
  ]);
  await shot('04-point-categorie', '.tile .dot');
  await page(`await go('d=${id}', '.said'); q('.said:last-of-type').scrollIntoView(); await settled()`);
  // Read once it is seen, which the page is told in its own time.
  for (let i = 0; i < 40 && (await now()).root.talkOf(id).unread; i++) await page('await wait(100)');
  await page('await settled()');
  assert.equal(await page("await go('c=garden', '.list'); await settled(); return document.querySelectorAll('.dot').length"), 0);
  assert.equal((await now()).root.talkOf(id).unread, false);
  // The same for her, on the line of « Shared with me ».
  await (await now()).root.say(id, 'Et du thé.');
  await as('fanny');
  await at(`g=${garden.id}`, FANNY);
  assert.deepEqual(await page(`await until(() => q('.dot')); return ${dots}`), ['Dormir dans un phare']);
  assert.equal(
    await page(`await go('shared', '[href="#g=${garden.id}"]'); await settled(); return !!q('[href="#g=${garden.id}"] .dot')`),
    true,
  );
  await visit(`${site}/?2#shared`, `[href="#g=${garden.id}"]`);
  assert.equal(await page('await settled(); return document.querySelectorAll(".dot").length'), 0, 'closed');
});

test('what is being typed: never in the browser’s storage; there again once the garden opens, for both', { skip }, async () => {
  for (const [who, open, pass] of [
    ['jules', () => dreamAt(id), PASS],
    ['fanny', () => theirDream(id), FANNY],
  ]) {
    await as(who);
    await open();
    const r =
      await page(`type('#say textarea', ${JSON.stringify(TYPED)}); await wait(300); const typed = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
      q('[data-shut]').click(); await until(() => q('#gPass')); await settled(); const closed = ${kept};
      q('#gPass').value = ${JSON.stringify(pass)}; q('#gPass').closest('form').querySelector('.btn').click(); await until(() => q('#say')); await settled();
      const back = q('#say textarea').value; type('#say textarea', ''); return { typed, closed, back }`);
    nothingOf('marmottes', r.typed, `${who}, typed`);
    nothingOf(['marmottes', 'train de nuit', 'couverture', 'phare'], r.closed, `${who}, closed`);
    assert.equal(r.back, TYPED, who);
  }
});

test('an answer that never came: read again, it is there, once, and is not to be sent again', { skip }, async () => {
  await dreamAt(id);
  await page(`const real = window.fetch; let n = 0;
    window.fetch = async (u, o) => { const r = await real(u, o); if (o?.method === 'POST' && String(u).endsWith('/messages') && n++ < 9) throw new TypeError('offline'); return r; };
    ${SEND('Un sac pour deux')} await until(() => !q('#say textarea').readOnly); window.fetch = real; if (q('#say textarea').value) throw new Error('still to send')`);
  assert.equal(heard((await now()).root, id).filter(m => m[1] === 'Un sac pour deux').length, 1);
});

test('each erases their own, the owner any; closed by the owner, nobody writes, and it opens again', { skip }, async () => {
  await as('fanny');
  await theirDream(id);
  await page(
    `${SEND('À effacer')} [...document.querySelectorAll('.said')].at(-1).querySelector('[data-unsay]').click(); await until(() => !q('#talk').textContent.includes('À effacer'))`,
  );
  await page(SEND('Celui-ci aussi'));
  await as('jules');
  await dreamAt(id);
  await page(
    `[...document.querySelectorAll('.said')].at(-1).querySelector('[data-unsay]').click(); await until(() => !q('#talk').textContent.includes('Celui-ci')); await settled()`,
  );
  await page("q('#talkClose').click(); await until(() => !q('#say'))");
  assert.deepEqual((await talk()).slice(2), [false, 'Rouvrir la discussion']);
  await shot('05-fermee');
  await as('fanny');
  await theirDream(id);
  const r = await talk();
  assert.deepEqual([r[0], r[2], r[3]], [false, false, null]);
  assert.equal(r[1].length > 2, true);
  await as('jules');
  await dreamAt(id);
  await page("q('#talkClose').click(); await until(() => q('#say'))");
});

test('« See as… » shows what she reads, and nothing is done there', { skip }, async () => {
  const f = await theirs();
  await f.say(id, 'Pas encore lu');
  await at('c=garden');
  await page(`await go('as=m-fanny&d=${id}', '.seeing ~ main .said')`);
  const [hidden, all, write, close] = await talk();
  assert.deepEqual([hidden, write, close], [false, false, null]);
  assert.ok(all.every(m => !m[2]) && all.some(m => m[1] === ASK) && all.some(m => m[0] === 'Fanny'), JSON.stringify(all));
  await page("q('.said:last-of-type').scrollIntoView(); await wait(300); await settled()");
  assert.equal((await now()).root.talkOf(id).unread, true, 'nothing is marked as read');
  await shot('06-voir-comme');
});

test('one that does not open is said; its owner alone may erase it', { skip }, async () => {
  const f = await theirs();
  await f.say(id, 'Abîmé');
  app.sql('DB', "UPDATE dream_garden_messages SET data=x'0102' WHERE pos=(SELECT MAX(pos) FROM dream_garden_messages)");
  await as('fanny');
  await theirDream(id);
  assert.match(await page("await until(() => q('#talk .notice')); return q('#talk .notice').textContent"), /^1 message ne s'ouvre pas\.$/);
  assert.equal(await page("return !!q('#talkMute')"), false);
  await as('jules');
  await dreamAt(id);
  await page("await until(() => q('#talkMute'))");
  await shot('07-ne-souvre-pas');
  assert.match(
    await page("q('#talkMute').click(); await until(() => !q('#talkMute')); return asks.at(-1)"),
    /Effacer pour de bon ce message/,
  );
  assert.deepEqual((await now()).root.mute, []);
});

/** A readable dream with a message of each of these. */
const readable = async (title, ...by) => {
  const d = (await J.call('POST', '/dreams', { title, category: 'travel', since: UNKNOWN, audience: 'list' })).id;
  for (const [w, text] of by) {
    const { me, name } = await w.call('GET', `/dreams/${d}/talk`);
    await w.call('POST', `/dreams/${d}/talk`, { text, me, name });
  }
  return d;
};

test('into a locked category: its messages come too, said first; whatever stops it, nothing is lost nor twice', { skip }, async () => {
  const words = ['Avec une luge', 'Et un chien'],
    d = await readable('Traverser un lac gelé', [J, words[0]], [F, words[1]]);
  await J.call('PUT', `/dreams/${d}/talk`, { closed: true });
  await at('c=garden');
  await page(`await go('d=${d}', '.dream')`);
  let first = true;
  // Stopped before the copy, then as the readable one is erased.
  for (const words of ['/messages/copies', '/erase']) {
    const r = await page(`const real = window.fetch;
      window.fetch = async (u, o) => { if (o?.method === 'POST' && String(u).endsWith(${JSON.stringify(words)})) throw new TypeError('offline'); return real(u, o); };
      ${first ? MOVE('Jardin') : "asks.length = 0; q('#toast').textContent = ''; save(); "} await until(() => q('#toast').textContent && !q('#dreamForm').inert); window.fetch = real; return [asks, location.hash]`);
    first = false;
    assert.match(r[0][0], /Les 2 messages de sa discussion viennent avec lui, chiffrés/);
    assert.match(r[0][0], /Fanny peut lire cette catégorie/);
    assert.equal(r[1], `#edit=${d}`);
    // The readable one is whole.
    assert.equal((await J.call('GET', `/dreams/${d}/talk`)).messages.length, 2, words);
  }
  // Copied, and the answer lost: it goes on by itself.
  await page(`const real = window.fetch; let n = 0;
    window.fetch = async (u, o) => { const r = await real(u, o); if (String(u).endsWith('/messages/copies') && !n++) throw new TypeError('offline'); return r; };
    save(); ${MOVED} window.fetch = real`);
  const { root } = await now(),
    [e, ...more] = byTitle(root, 'Traverser un lac gelé');
  assert.deepEqual([more.length, root.talkOf(e.id).closed], [0, true]);
  assert.deepEqual(heard(root, e.id), [
    ['me', words[0]],
    ['them', words[1]],
  ]);
  assert.equal(app.sql('DB', `SELECT COUNT(*) n FROM dream_messages WHERE dream_id='${d}'`)[0].n, 0);
  assert.equal(await page("return [...document.querySelectorAll('.said small')].every(s => s.textContent.includes('copié'))"), true);
  await shot('08-venue-avec-son-reve');
});

test('with a message of someone else: today’s question, and they are lost; one more said meanwhile stops it', { skip }, async () => {
  const d = await readable('Voir un volcan', [J, 'De loin'], [M, 'De près']);
  await at('c=garden');
  await page(`await go('d=${d}', '.dream')`);
  assert.match(
    (await page(`window.no = true; ${MOVE('Jardin')} await until(() => asks.length); await settled(); window.no = false; return asks`))[0],
    /2 messages de discussion seront effacés pour de bon/,
  );
  assert.equal(byTitle((await now()).root, 'Voir un volcan').length, 0);
  await page(`save(); ${MOVED}`);
  const { root } = await now(),
    [e] = byTitle(root, 'Voir un volcan');
  assert.deepEqual(heard(root, e.id), []);
});

test('said by someone else between the question and the move: nothing of it is lost', { skip }, async () => {
  const d = await readable('Nager avec une tortue', [J, 'Lentement']);
  await at('c=garden');
  await page(`await go('d=${d}', '.dream'); hold('/entries'); ${MOVE('Jardin')} await asked('/entries')`);
  const { me, name } = await M.call('GET', `/dreams/${d}/talk`);
  await M.call('POST', `/dreams/${d}/talk`, { text: 'Je viens aussi', me, name });
  await page(`free('/entries'); await until(() => q('#toast').textContent && !q('#dreamForm').inert); await settled()`);
  assert.equal((await J.call('GET', `/dreams/${d}/talk`)).messages.length, 2);
  assert.equal(byTitle((await now()).root, 'Nager avec une tortue').length, 0, 'and it is not there twice');
});

/** A reaction of someone to a dream, or to one of its messages. */
const react = async (w, d, emoji, on = null) => {
  const { me, name } = await w.call('GET', `/dreams/${d}/talk`);
  await w.call('PUT', `/dreams/${d}/reactions`, { on, emoji, me, name });
};

test('into a locked category: its reactions come along with its messages; one of someone else meanwhile stops it, and they are lost once that is said', {
  skip,
}, async () => {
  const d = await readable('Planter un verger', [J, 'Des pommiers']),
    alone = await readable('Coudre un cerf-volant');
  await react(F, d, '🌻');
  await react(F, d, '👏', (await J.call('GET', `/dreams/${d}/talk`)).messages[0].id);
  await react(M, alone, '🚀');
  await at('c=garden');
  await page(`await go('d=${d}', '.dream'); hold('/entries'); ${MOVE('Jardin')} await asked('/entries')`);
  const [ask] = await page('return asks');
  assert.match(ask, /Le message de sa discussion vient avec lui, chiffré/);
  assert.doesNotMatch(ask, /réaction/);
  await react(M, d, '🎉');
  await page(`free('/entries'); await until(() => q('#toast').textContent && !q('#dreamForm').inert); await settled()`);
  const still = await J.call('GET', `/dreams/${d}/talk`);
  assert.deepEqual([still.messages.length, still.reactions.length], [1, 2]);
  assert.equal(byTitle((await now()).root, 'Planter un verger').length, 0, 'and it is not there twice');
  // Asked again, with the one that came since.
  assert.match(await page(`asks.length = 0; save(); ${MOVED} return asks[0]`), /3 réactions seront effacées pour de bon/);
  let { root } = await now();
  const [e] = byTitle(root, 'Planter un verger');
  assert.deepEqual(heard(root, e.id), [['me', 'Des pommiers']]);
  assert.deepEqual(root.talkOf(e.id).reactions, []);
  // Without any message.
  const only = await page(`await go('d=${alone}', '.dream'); ${MOVE('Jardin')} ${MOVED} return asks[0]`);
  assert.match(only, /1 réaction sera effacée pour de bon/);
  assert.doesNotMatch(only, /discussion/);
  ({ root } = await now());
  assert.equal(byTitle(root, 'Coudre un cerf-volant').length, 1);
  assert.equal(app.sql('DB', `SELECT COUNT(*) n FROM dream_reactions WHERE dream_id IN ('${d}','${alone}')`)[0].n, 0);
});

test('between locked categories: with its messages when both are open to the same person, otherwise said and lost', { skip }, async () => {
  const all = await now(),
    other = await all.add({ name: 'Nos cabanes', drawing: 'summit' }),
    e = byTitle(all.root, 'Traverser un lac gelé')[0].id;
  await dreamAt(e);
  // Nobody reads there: what Fanny said does not go where she would not find it.
  assert.match(
    (
      await page(`window.no = true; ${MOVE('Nos cabanes')} await until(() => asks.length); await settled(); window.no = false; return asks`)
    )[0],
    /^Déplacer ce rêve\?\n\nLes 2 messages de sa discussion ne le suivent pas : ils restent chiffrés avec l'original, dans la corbeille, pendant 30 jours[\s\S]*les deux catégories sont ouvertes/,
  );
  await letIn(other);
  await all.root.closeTalk(e, false);
  await dreamAt(e);
  // Stopped before the copy, then as the first one goes: it is whole where it was, and only there or to be gone on with.
  let first = true;
  for (const [words, method] of [
    ['/messages/copies', 'POST'],
    ['/changes', 'POST'],
  ]) {
    await page(`const real = window.fetch; let copied = ${words === '/messages/copies'};
      window.fetch = async (u, o) => { const s = String(u); if (copied && o?.method === '${method}' && s.endsWith('${words}')) throw new TypeError('offline'); const r = await real(u, o); if (s.endsWith('/messages/copies')) copied = true; return r; };
      ${first ? MOVE('Nos cabanes') : "q('#toast').textContent = ''; save(); "} await until(() => q('#toast').textContent && !q('#dreamForm').inert); await settled(); window.fetch = real`);
    first = false;
    assert.equal(heard((await now()).root, e).length, 2, words);
  }
  // One more is said while they are copied: it comes along too.
  await (await theirs()).say(e, 'Et des moufles');
  await page(`asks.length = 0; hold('/messages/copies'); save(); await asked('/messages/copies')`);
  await (await theirs()).say(e, 'Attends, encore un mot');
  const asks = await page(`free('/messages/copies'); ${MOVED} return asks`);
  assert.match(asks[0], /Les 3 messages de sa discussion viennent avec lui, chiffrés[\s\S]*Fanny peut lire/);
  const then = await now(),
    there = then.others.find(g => g.id === other.id),
    [x] = byTitle(there, 'Traverser un lac gelé');
  assert.equal(byTitle(then.root, 'Traverser un lac gelé').length, 0);
  assert.deepEqual(heard(there, x.id), [
    ['me', 'Avec une luge'],
    ['them', 'Et un chien'],
    ['them', 'Et des moufles'],
    ['them', 'Attends, encore un mot'],
  ]);
  assert.equal(byTitle(there, 'Traverser un lac gelé').length, 1);
});

test('out of a locked category: how many messages stay behind is said, and none becomes readable', { skip }, async () => {
  const { root } = await now(),
    e = await root.save(null, 0, content('Danser en juillet'), []);
  await root.say(e, 'Pieds nus');
  await (await theirs()).say(e, 'Sur le sable');
  await dreamAt(e);
  // One more once it was asked: it does not go, and nothing is left in clear.
  const clear = async () => (await J.call('GET', '/list')).dreams.filter(d => d.title === 'Danser en juillet').length;
  await page(`${CHOOSE('Voyages')} hold('/api/dreams'); save(); await asked('/api/dreams')`);
  await (await theirs()).say(e, 'Au lever du jour');
  assert.match(
    await page(
      `free('/api/dreams'); await until(() => q('#toast').textContent && !q('#dreamForm').inert); await settled(); return q('#toast').textContent`,
    ),
    /discussion|message/,
  );
  assert.equal(await clear(), 0);
  assert.equal(heard((await now()).root, e).length, 3);
  const asks = await page(`asks.length = 0; save(); ${MOVED} return asks`);
  assert.match(asks[0], /sauvegarde|lisible/);
  assert.match(asks[0], /Les 3 messages de sa discussion ne le suivent pas : ils ne deviennent jamais lisibles/);
  assert.equal((await J.call('GET', '/list')).dreams.filter(d => d.title === 'Danser en juillet').length, 1);
  assert.equal(app.sql('DB', "SELECT COUNT(*) n FROM dream_messages WHERE text IN ('Pieds nus','Sur le sable')")[0].n, 0);
});

test('a category locked with its discussions, then unlocked: said both times', { skip }, async () => {
  await readable('Bâtir une cabane', [J, 'En rondins']);
  await react(F, await readable('Suivre une rivière', [F, 'Jusqu’à la mer']), '🌈');
  await at('c=garden');
  const lock =
    await page(`await go('settings', '[data-do="edit"][data-id="travel"]'); q('[data-do="edit"][data-id="travel"]').click(); await until(() => q('[data-lock]')); q('[data-lock]').click();
    await until(() => q('[data-yes]')); const t = q('[data-yes]').closest('dialog').textContent; q('[data-yes]').click(); await until(() => !q('dialog')); await settled(); return t`);
  assert.match(lock, /1 message de discussion vient avec son rêve, chiffré/);
  assert.match(lock, /messages? de discussion ser(a|ont) effacés?/);
  assert.match(lock, /1 réaction sera effacée pour de bon/);
  const all = await now(),
    g = all.others.find(x => byTitle(x, 'Bâtir une cabane').length);
  assert.deepEqual(heard(g, byTitle(g, 'Bâtir une cabane')[0].id), [['me', 'En rondins']]);
  assert.deepEqual(heard(g, byTitle(g, 'Suivre une rivière')[0].id), []);
  // Nobody else has access, but there are messages: they are shown, with nowhere to write.
  await dreamAt(byTitle(g, 'Bâtir une cabane')[0].id);
  assert.match(await page("await settled(); return q('#talk .notice').textContent"), /vous seul voyez ces messages/);
  assert.equal(await page("return !!q('#say')"), false);
  await shot('09-seul-avec-des-messages');
  const open =
    await page(`await go('settings', '.cats li'); [...document.querySelectorAll('.cats li')].map(l => [l, l.querySelector('[data-do="edit"]')]).find(([l, b]) => l.textContent.includes('Voyages') && b?.dataset.id.startsWith('garden:'))[1].click(); await until(() => q('[data-lock]')); q('[data-lock]').click();
    await until(() => q('[data-yes]')); const t = q('[data-yes]').closest('dialog').textContent; q('[data-yes]').click(); await until(() => !q('dialog')); await settled(); return t`);
  assert.match(open, /1 message de discussion ne suit pas son rêve : il ne devient jamais lisible/);
  assert.equal(
    (await now()).others.some(x => x.id === g.id),
    false,
  );
});

test('a copy holds the discussions; put back, they are copies, and whoever would read them is named first', { skip }, async () => {
  await at('garden&step=backup');
  await page(`const make = URL.createObjectURL; URL.createObjectURL = b => ((window.copy = b), make.call(URL, b)); HTMLAnchorElement.prototype.click = function () { if (!this.download) this.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); };
    q('#gBackup').click(); await until(() => window.copy); await settled()`);
  const file = await page('return btoa(Array.from(new Uint8Array(await copy.arrayBuffer()), b => String.fromCharCode(b)).join(""))');
  nothingOf('train de nuit', Buffer.from(file, 'base64'), 'the copy');
  const { root } = await now(),
    was = heard(root, id),
    [x] = byTitle(root, 'Dormir dans un phare');
  assert.ok(was.length > 3);
  // Nothing is missing: nothing is added.
  const put = `await until(() => q('#gRestore')); { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob('${file}'), c => c.charCodeAt(0))], 'copie.bin')); q('#gCopyFile').files = d.files; } type('#gSecret', ${JSON.stringify(PASS)}); q('#toast').textContent = ''; q('#gRestore .btn').click(); await until(() => q('.choices') && location.hash === '#garden' && q('#toast').textContent); await settled(); return asks`;
  await at('garden&step=restore');
  assert.match((await page(put)).at(-1), /Fanny pourra les lire là où ils reviennent/);
  assert.deepEqual(heard((await now()).root, id), was);
  // The dream gone for good, it comes back with them; said no, without them.
  await root.load();
  await root.remove(x.id, root.entries.get(x.id).version, null);
  app.sql('DB', `DELETE FROM dream_garden_messages WHERE entry='${x.id}'; DELETE FROM dream_garden_entries WHERE id='${x.id}'`);
  await root.load();
  await root.forget();
  await at('garden&step=restore');
  await page(`window.no = true; ${put}`);
  let [back] = byTitle((await now()).root, 'Dormir dans un phare');
  assert.deepEqual(heard((await now()).root, back.id), []);
  await at('garden&step=restore');
  await page(put);
  const g = (await now()).root;
  back = byTitle(g, 'Dormir dans un phare');
  assert.equal(back.length, 1);
  id = back[0].id;
  assert.deepEqual(
    heard(g, id),
    was.map(([by, text]) => [by === 'me' ? 'me' : 'before', text]),
  );
  await dreamAt(id);
  await page("await until(() => q('.said'))");
  await shot('10-remise-dune-copie');
});

test('the end of an access: a message that does not open is named, and given up only if asked', { skip }, async () => {
  await (await theirs()).say(id, 'Abîmé aussi');
  app.sql('DB', "UPDATE dream_garden_messages SET data=x'0102' WHERE pos=(SELECT MAX(pos) FROM dream_garden_messages)");
  await at('garden=garden&step=guest');
  const gen = garden.gen;
  const no = await page(
    `await until(() => q('#gEnd')); window.confirm = m => (asks.push(m), asks.length < 2); q('#toast').textContent = ''; q('#gEnd').click(); await until(() => q('#toast').textContent); await settled(); return [asks, q('#toast').textContent]`,
  );
  assert.match(no[0][1], /1 message de discussion ne s'ouvre pas et empêche de changer la clé/);
  assert.match(no[1], /la clé n'est pas encore changée/);
  assert.deepEqual(
    (await readGardens(F)).others.filter(o => o.id === garden.id),
    [],
    'over all the same',
  );
  await at('garden=garden&step=guest');
  await page("await until(() => q('#gEnd')); q('#gEnd').click(); await until(() => q('[data-partner]'))");
  const { root } = await now();
  assert.ok(root.gen > gen);
  assert.deepEqual(root.mute, []);
});

test('someone is invited where there are messages: the question says how many they will read', { skip }, async () => {
  const n = (await now()).root.talkCount;
  await at('garden=garden&step=guest');
  const asks = await page(
    "await until(() => q('[data-partner]')); q('[data-partner]').click(); await until(() => q('.garden h2') && !q('[data-partner]')); return asks",
  );
  assert.equal(asks.length, 1);
  assert.ok(asks[0].includes(`${n} messages de discussion y sont déjà écrits : cette personne pourra les lire.`), asks[0]);
});

/** Open to this person and nobody else, whatever it was open to; as another device does it. */
const openTo = async (who, w, g) => {
  await g.endAccess();
  app.sql('PL', `UPDATE partners SET partner_id='m-${who}' WHERE member_id='m-jules'`);
  const code = await g.invite({ member: `m-${who}` }, true),
    f = await acceptInvite(
      w,
      none,
      (await readGardens(w)).others.find(o => o.id === g.id),
      code,
      FANNY,
    );
  await f.loadTalk();
  return f;
};
test('opened to someone else on another device: never the name of the one before, and what was written waits', { skip }, async () => {
  const f = await openTo('fanny', F, (await now()).root);
  await f.say(id, 'Encore moi');
  await dreamAt(id);
  assert.match(await page("await until(() => q('#sayTo')); await settled(); return q('#sayTo').textContent"), /^Sera lu par Fanny/);
  await page("type('#say textarea', 'Rien que pour toi')");
  const m = await openTo('max', M, (await now()).root);
  await m.say(id, 'Bonjour de Max');
  const said = await page(
    "q('#toast').textContent = ''; q('#say button').click(); await until(() => q('#toast').textContent && !q('#say textarea').readOnly); await settled(); return [q('#toast').textContent, q('#sayTo').textContent, q('#say textarea').value, [...document.querySelectorAll('.said')].find(m => m.textContent.includes('Bonjour de Max')).querySelector('b').textContent]",
  );
  assert.match(said[0], /Sera lu par Max/);
  assert.match(said[1], /^Sera lu par Max/);
  assert.deepEqual(said.slice(2), ['Rien que pour toi', 'Max']);
  await m.loadTalk();
  assert.ok(!heard(m, id).some(x => x[1] === 'Rien que pour toi'));
  // Read again by itself, before anything is pressed: it still waits once.
  await openTo('fanny', F, (await now()).root);
  await page("type('#say textarea', 'Rien que pour Max'); hold('/ring')");
  const late = await page(
    "q('#toast').textContent = ''; q('#say button').click(); await asked('/ring'); const to = q('#sayTo')?.textContent ?? ''; const signed = [...document.querySelectorAll('.said b')].map(b => b.textContent); free('/ring'); await until(() => q('#toast').textContent && !q('#say textarea').readOnly); await settled(); return [to, signed, q('#toast').textContent]",
  );
  assert.match(late[2], /Sera lu par Fanny/);
  // Pressed once more, it goes to whoever is named.
  await page(`${SEND('Rien que pour Max')} if (q('#say textarea').value) throw new Error('still to send')`);
  assert.equal(heard(await theirs(), id).at(-1)[1], 'Rien que pour Max');
});

test('a guest of two: what is typed in each is found there again, never in the other', { skip }, async () => {
  await openTo('fanny', F, (await now()).root);
  app.sql('PL', "INSERT INTO partners (member_id,partner_id) VALUES ('m-max','m-fanny')");
  const his = await createGarden(M, none, PASS, newCode()),
    e = await his.save(null, 0, content('Rêve de Max'), []),
    code = await his.invite({ member: 'm-fanny' });
  await acceptInvite(
    F,
    none,
    (await readGardens(F)).others.find(o => o.id === his.id),
    code,
    FANNY,
  );
  await as('fanny');
  await theirDream(id);
  const go = `const to = async h => { q('#say').remove(); location.hash = h; await until(() => q('#gPass') || q('#say')); if (q('#gPass')) { q('#gPass').value = ${JSON.stringify(FANNY)}; q('#gPass').closest('form').querySelector('.btn').click(); } await until(() => q('#say') && location.hash === '#' + h); await settled(); return q('#say textarea').value; };
    const one = 'g=${garden.id}&d=${id}', two = 'g=${his.id}&d=${e}';`;
  assert.deepEqual(
    await page(`${go} await until(() => q('#say')); type('#say textarea', 'Pour le premier'); const was = [await to(two)]; type('#say textarea', 'Pour le second');
      was.push(await to(one), await to(two), await to(one)); type('#say textarea', ''); await to(two); type('#say textarea', ''); return was`),
    ['', 'Pour le premier', 'Pour le second', 'Pour le premier'],
  );
});

/** Stopped as the readable one is erased. */
const STOPPED = name =>
  `const real = window.fetch; window.fetch = async (u, o) => { if (o?.method === 'POST' && String(u).endsWith('/erase')) throw new TypeError('offline'); return real(u, o); };
  ${MOVE(name)} await until(() => q('#toast').textContent && !q('#dreamForm').inert); window.fetch = real; asks.length = 0; q('#toast').textContent = ''; `;
test('a move stopped, then done again: only what is brought, closed as it was, and never someone else’s draft', { skip }, async () => {
  await openTo('fanny', F, (await now()).root);
  await J.call('PUT', '/list', { shares: [{ kind: 'group', id: 'PG' }] });
  // Erased by its author meanwhile: it does not stay in the copy.
  let d = await readable('Un lac au matin', [J, 'un'], [F, 'je le regrette'], [J, 'trois']);
  await at('c=garden');
  await page(`await go('d=${d}', '.dream'); ${STOPPED('Jardin')}`);
  await F.call(
    'DELETE',
    `/dreams/${d}/talk/${(await J.call('GET', `/dreams/${d}/talk`)).messages.find(m => m.guest !== 0 && m.text === 'je le regrette').id}`,
  );
  await page(`save(); ${MOVED}`);
  let f = await theirs();
  assert.deepEqual(
    byTitle(f, 'Un lac au matin').map(e => heard(f, e.id).map(m => m[1])),
    [['un', 'trois']],
  );
  // Their loss accepted since: none of them stays, and it is closed all the same.
  d = await readable('Une mer calme', [J, 'un'], [F, 'deux']);
  await J.call('PUT', `/dreams/${d}/talk`, { closed: false });
  await at('c=garden');
  await page(`await go('d=${d}', '.dream'); ${STOPPED('Jardin')}`);
  const { me, name } = await M.call('GET', `/dreams/${d}/talk`);
  await M.call('POST', `/dreams/${d}/talk`, { text: 'Max aussi', me, name });
  await J.call('PUT', `/dreams/${d}/talk`, { closed: true });
  assert.match((await page(`save(); ${MOVED} return asks`))[0], /effacés pour de bon/);
  f = await theirs();
  assert.deepEqual(
    byTitle(f, 'Une mer calme').map(e => [heard(f, e.id), f.talkOf(e.id).closed]),
    [[[], true]],
  );
  // Closed without a word.
  d = await readable('Un ciel vide');
  await J.call('PUT', `/dreams/${d}/talk`, { closed: true });
  await at('c=garden');
  await page(`await go('d=${d}', '.dream'); ${MOVE('Jardin')} ${MOVED}`);
  f = await theirs();
  assert.deepEqual(
    byTitle(f, 'Un ciel vide').map(e => f.talkOf(e.id).closed),
    [true],
  );
  // A draft left in this browser by someone else.
  d = await readable('Une clairière');
  await at('c=garden');
  assert.equal(
    await page(
      `localStorage.setItem('pissenlit-draft:talk:${d}', JSON.stringify({ text: 'Pas de moi', me: 'quelqu’un' })); location.hash = 'edit=${d}'; await until(() => q('#why')); { const m = q('#category'); m.value = [...m.options].find(o => o.text.includes('Jardin')).value; for (const e of ['input', 'change']) m.dispatchEvent(new Event(e, { bubbles: true })); } save(); ${MOVED} await until(() => q('#say')); return q('#say textarea').value`,
    ),
    '',
  );
});

test('one’s own draft follows into a locked category; going out, it is said to be lost, and nothing asks to stay', { skip }, async () => {
  await openTo('fanny', F, (await now()).root);
  const d = await readable('Un brouillon qui suit');
  await at('c=garden');
  await page(
    `await go('d=${d}', '.dream'); await until(() => q('#say')); type('#say textarea', 'pas encore dit'); ${MOVE('Jardin')} ${MOVED}`,
  );
  const [e] = byTitle((await now()).root, 'Un brouillon qui suit');
  assert.equal(
    await page(`await go('d=${e.id}', '.dream'); await until(() => q('#say')); await settled(); return q('#say textarea').value`),
    'pas encore dit',
  );
  const r = await page(
    `${MOVE('Donner')} ${MOVED} return [asks[0], leaves(), JSON.stringify({ ...localStorage }).includes('pas encore dit')]`,
  );
  assert.match(r[0], /commencé sur une page de rêve sans être envoyé \(un message, une note\) sera perdu/);
  assert.deepEqual(r.slice(1), [true, false]);
});

test('taken back out of the bin after its move, then moved again: what the first move brought stays', { skip }, async () => {
  const all = await now(),
    other = await all.add({ name: 'Nos refuges', drawing: 'summit' }),
    e = await all.root.save(null, 0, content('Aller et retour'), []);
  await openTo('fanny', F, all.root);
  await openTo('fanny', F, other);
  await all.root.say(e, 'Premier');
  await all.root.say(e, 'Second');
  await dreamAt(e);
  await page(`${MOVE('Nos refuges')} ${MOVED}`);
  const { root } = await now();
  await root.restore(e);
  await root.eraseSaid([root.talkOf(e).messages[0].id]);
  await dreamAt(e);
  await page(`${MOVE('Nos refuges')} ${MOVED}`);
  const there = (await now()).others.find(g => g.id === other.id);
  assert.deepEqual(
    byTitle(there, 'Aller et retour')
      .map(x => heard(there, x.id).map(m => m[1]))
      .sort((a, b) => a.length - b.length),
    [['Second'], ['Premier', 'Second']],
  );
});

test('locking goes on: whoever was given access since is named, even when nothing is lost; and why an invited one’s do not follow', {
  skip,
}, async () => {
  const c = await J.call('POST', '/categories', { name: 'À demi', drawing: 'summit' }),
    all = await now(),
    g = await all.add({ name: 'À demi', drawing: 'summit', from: c.id });
  await J.call('POST', '/dreams', { title: 'Encore lisible', category: c.id, since: UNKNOWN, audience: 'private' });
  await openTo('fanny', F, g);
  await at('garden');
  const lock = `await go('settings', '[data-id="${c.id}"]'); q('[data-do="edit"][data-id="${c.id}"]').click(); await until(() => q('[data-lock]')); q('[data-lock]').click(); await until(() => q('[data-yes]')); await settled();
    const t = q('[data-yes]').closest('dialog').textContent; `;
  assert.match(
    await page(`${lock} q('[data-no]').click(); await until(() => !q('[data-yes]')); return t`),
    /Fanny peut lire cette catégorie et verra ces rêves\./,
  );
  // From its own page, « Go on » names them too; said no, nothing moves.
  const more = await page(
    `await go('', '.tile'); [...document.querySelectorAll('.tile')].find(t => t.textContent.includes('À demi') && t.matches('.locked, [href*="garden"]')).click(); await until(() => q('[data-go]')); q('[data-go]').click(); await until(() => q('[data-yes]')); const t = q('[data-yes]').closest('dialog').textContent; q('[data-no]').click(); await settled(); return t`,
  );
  assert.match(more, /Fanny peut lire cette catégorie et verra ces rêves\./);
  assert.equal((await now()).others.find(x => x.id === g.id).entries.size, 0);
  // Said once, not twice.
  assert.match(
    await page(
      `${lock} q('[data-yes]').click(); let n = 0; await until(() => { if (q('[data-yes]')) n++; return !q('dialog'); }); await settled(); return n + t`,
    ),
    /^\d+/,
  );
  assert.equal((await now()).others.find(x => x.id === g.id).entries.size, 1);
  // Open to an address: the server does not say whose it is, so nothing of theirs can follow.
  const mail = await (await now()).add({ name: 'Par la poste', drawing: 'summit' });
  await mail.invite({ email: 'quelquun@exemple.test' }, true);
  const d = await readable('Une lettre', [J, 'un'], [F, 'deux']);
  await at('c=garden');
  const asks = await page(
    `await go('d=${d}', '.dream'); window.no = true; ${MOVE('Par la poste')} await until(() => asks.length); await settled(); window.no = false; return asks`,
  );
  assert.match(asks[0], /2 messages de discussion seront effacés[\s\S]*invitée par une adresse ne suivent jamais un rêve/);
});

/**
 * A finger as Safari has it on an iPhone or an iPad (test/inplace-page.test.mjs): the mouse's events come once it is up, to what is
 * under it then, and the focus goes to nothing. `meanwhile`: what happens before it is up; `then`, before the click.
 */
const ipad = (on, meanwhile = '', then = '') =>
  page(`const e = ${on}; e.scrollIntoView({ block: 'center' }); await wait(60);
    const r = e.getBoundingClientRect(), at = { bubbles: true, cancelable: true, composed: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 };
    const finger = { ...at, pointerType: 'touch', pointerId: 7, isPrimary: true };
    e.dispatchEvent(new PointerEvent('pointerdown', finger));
    await wait(40); ${meanwhile}
    (e.isConnected ? e : document.body).dispatchEvent(new PointerEvent('pointerup', finger));
    await wait(40); ${then}
    const under = document.elementFromPoint(at.clientX, at.clientY);
    if (!e.isConnected || !(e.contains(under) || under?.contains(e))) return 'gone';
    if (e.dispatchEvent(new MouseEvent('mousedown', at))) document.activeElement.blur();
    e.dispatchEvent(new MouseEvent('mouseup', at));
    e.dispatchEvent(new MouseEvent('click', { ...at, detail: 1 }));
    await wait(80); await settled(); return 'pressed'`);
test('with a finger on an iPhone or an iPad: each button is pressed once, whatever is read meanwhile, and nothing typed is lost', {
  skip,
}, async () => {
  await openTo('fanny', F, (await now()).root);
  const e = await (await now()).root.save(null, 0, content('Au bout du doigt'), []);
  const words = () => page("return [...document.querySelectorAll('.said .text')].map(m => m.textContent)"),
    /** The page drawn from what it knows, its reading on its way, with something new in it. */
    reading = async text => {
      await (await theirs()).say(e, text);
      await page(
        `location.hash = 'c=garden'; await until(() => !q('#talk')); await settled(); hold('/messages?after'); location.hash = 'd=${e}'; await until(() => q('#say')); await asked('/messages?after')`,
      );
    },
    FREE = "free('/messages?after'); await settled();";
  await dreamAt(e);
  await page("await until(() => q('#say')); q('#say textarea').focus(); type('#say textarea', 'Un seul appui')");
  assert.equal(await ipad("q('#say button')"), 'pressed');
  assert.deepEqual(await words(), ['Un seul appui']);
  assert.equal(await page("return q('#say textarea').value"), '');
  // Something is read as the finger is down, then between the finger and its click.
  for (const [n, when] of [
    [FREE, ''],
    ['', FREE],
  ].entries()) {
    await reading(`Nouveau ${n}`);
    await page(`q('#say textarea').focus(); type('#say textarea', 'Pendant ${n}')`);
    assert.equal(await ipad("q('#say button')", ...when), 'pressed');
    assert.deepEqual((await words()).slice(-2), [`Nouveau ${n}`, `Pendant ${n}`]);
    assert.equal(await page("return q('#say textarea').value"), '');
  }
  // Read while one types: the field stays the same, with the keyboard and where one is in it.
  await reading('En écrivant');
  assert.deepEqual(
    await page(
      `const f = q('#say textarea'); f.focus(); type('#say textarea', 'Ma phrase'); f.setSelectionRange(3, 3); ${FREE} await until(() => [...document.querySelectorAll('.said .text')].some(t => t.textContent === 'En écrivant')); return [document.activeElement === f, f.isConnected, f.value, f.selectionStart]`,
    ),
    [true, true, 'Ma phrase', 3],
  );
  // Erased, closed, opened again: what is typed stays.
  await reading('Encore un');
  const n = (await words()).length;
  await page("type('#say textarea', 'Ma phrase')");
  assert.equal(await ipad("q('[data-unsay]')", FREE), 'pressed');
  assert.equal((await words()).length, n, 'one more came, one went');
  assert.ok(!(await words()).includes('Un seul appui'));
  assert.equal(await page("return q('#say textarea').value"), 'Ma phrase');
  await reading('Un dernier');
  assert.equal(await ipad("q('#talkClose')", FREE), 'pressed');
  assert.equal(await page("return !!q('#say')"), false);
  assert.equal(await ipad("q('#talkClose')"), 'pressed');
  assert.equal(await page("return q('#say textarea').value"), 'Ma phrase');
  // One that does not open.
  await (await theirs()).say(e, 'Abîmé au doigt');
  app.sql('DB', "UPDATE dream_garden_messages SET data=x'0102' WHERE pos=(SELECT MAX(pos) FROM dream_garden_messages)");
  await dreamAt(e);
  await page("await until(() => q('#talkMute')); type('#say textarea', 'Ma phrase')");
  await reading('Après');
  assert.equal(await ipad("q('#talkMute')", FREE), 'pressed');
  assert.equal(await page("return !!q('#talkMute')"), false);
  assert.equal(await page("const v = q('#say textarea').value; type('#say textarea', ''); return v"), 'Ma phrase');
});

/** All that is said of this title in a garden: in it, and in its bin. */
const whole = (g, title) =>
  [g.entries, g.bin].map(all => [...all.values()].filter(e => e.content.title === title).map(e => heard(g, e.id).map(m => m[1])));
const TOAST = "await until(() => q('#toast').textContent && !q('#dreamForm').inert); await settled(); ";
/** A readable dream whose move stopped as it was erased, then something its guest wrote in the locked one. */
const halfMoved = async title => {
  await openTo('fanny', F, (await now()).root);
  const d = await readable(title, [J, 'Venu avec']);
  await at('c=garden');
  await page(`await go('d=${d}', '.dream'); ${STOPPED('Jardin')}`);
  const f = await theirs();
  await f.say(byTitle(f, title)[0].id, 'Écrit ici depuis');
  return d;
};

test('a move done again and refused: what was written meanwhile in the locked dream is never in the bin', { skip }, async () => {
  const title = 'Écouter les baleines',
    d = await halfMoved(title);
  await page("hold('/erase'); save(); await asked('/erase')");
  await react(M, d, '🎉');
  assert.match(
    await page(`free('/erase'); ${TOAST} return q('#toast').textContent`),
    /est chiffré dans le jardin[\s\S]*Enregistrez de nouveau pour finir[\s\S]*ont changé/,
  );
  assert.deepEqual(whole((await now()).root, title), [[['Venu avec', 'Écrit ici depuis']], []]);
  assert.equal((await J.call('GET', `/dreams/${d}/talk`)).messages.length, 1);
  // Asked again, it finishes there.
  assert.match(await page(`asks.length = 0; save(); ${MOVED} return asks[0]`), /1 réaction sera effacée/);
  assert.deepEqual(whole((await now()).root, title), [[['Venu avec', 'Écrit ici depuis']], []]);
  assert.equal(
    (await J.call('GET', '/list')).dreams.some(x => x.id === d),
    false,
  );
});

test('a move done again as the readable dream changes elsewhere: it goes into the one that was written in', { skip }, async () => {
  const title = 'Marcher sur la banquise',
    d = await halfMoved(title);
  await page("hold('/erase'); save(); await asked('/erase')");
  await J.call('PUT', `/dreams/${d}`, { url: 'https://exemple.test/banquise' });
  await page(`free('/erase'); ${MOVED}`);
  const { root } = await now();
  assert.deepEqual(whole(root, title), [[['Venu avec', 'Écrit ici depuis']], []]);
  assert.equal(byTitle(root, title)[0].content.url, 'https://exemple.test/banquise');
});

test('from one locked category to another, refused once something was written in the second: both stay, and that is said', {
  skip,
}, async () => {
  const title = 'Dormir sous un pont',
    all = await now(),
    other = await all.add({ name: 'Nos ponts', drawing: 'summit' }),
    e = await all.root.save(null, 0, content(title), []);
  await openTo('fanny', F, all.root);
  await openTo('fanny', F, other);
  await dreamAt(e);
  const gone = JSON.stringify(`/garden/${all.root.id}/changes`);
  // The second is made; what takes the first one away waits.
  await page(`${CHOOSE('Nos ponts')} hold(${gone}); save(); await asked(${gone})`);
  const f = await openTheirs(
    F,
    none,
    (await readGardens(F)).others.find(o => o.id === other.id),
    FANNY,
  );
  await f.loadTalk();
  await f.say(byTitle(f, title)[0].id, 'Déjà ici');
  await all.root.load();
  await all.root.save(e, 1, { ...content(title), text: 'Changé ailleurs' }, []);
  const told = await page(`free(${gone}); await until(() => !q('#dreamForm').inert); await settled(); return q('#toast').textContent`);
  const then = await now();
  assert.deepEqual(
    whole(
      then.others.find(g => g.id === other.id),
      title,
    ),
    [[['Déjà ici']], []],
  );
  assert.equal(byTitle(then.root, title).length, 1);
  assert.match(told, /est maintenant dans les deux catégories/);
});

test('closed in the locked dream between two tries, a discussion stays closed', { skip }, async () => {
  const title = 'Voir une aurore';
  await halfMoved(title);
  let { root } = await now();
  await root.closeTalk(byTitle(root, title)[0].id, true);
  await page(`save(); ${MOVED}`);
  ({ root } = await now());
  assert.deepEqual(
    byTitle(root, title).map(e => root.talkOf(e.id).closed),
    [true],
  );
});

test('opened to someone else between the question and the move: nothing goes', { skip }, async () => {
  const title = 'Traverser un désert',
    { root } = await now();
  await openTo('fanny', F, root);
  const d = await readable(title);
  await at('c=garden');
  await page(`await go('d=${d}', '.dream'); hold('/entries'); ${MOVE('Jardin')} await asked('/entries')`);
  assert.match(await page('return asks[0]'), /Fanny peut lire/);
  const m = await openTo('max', M, (await now()).root);
  assert.match(await page(`free('/entries'); ${TOAST} return q('#toast').textContent`), /Le jardin a changé sur un autre appareil/);
  await m.load();
  assert.deepEqual([byTitle(m, title).length, whole((await now()).root, title)], [0, [[], []]]);
  // The same between two locked categories.
  const all = await now(),
    other = await all.add({ name: 'Nos dunes', drawing: 'summit' }),
    e = await all.root.save(null, 0, content('Une dune'), []);
  await openTo('fanny', F, other);
  await dreamAt(e);
  await page(`${CHOOSE('Nos dunes')} hold('/entries'); save(); await until(() => asks.length); await asked('/entries')`);
  assert.match(await page('return asks[0]'), /Fanny peut lire/);
  await openTo(
    'max',
    M,
    (await now()).others.find(g => g.id === other.id),
  );
  assert.match(await page(`free('/entries'); ${TOAST} return q('#toast').textContent`), /Le jardin a changé sur un autre appareil/);
  const then = await now();
  assert.deepEqual(
    [then.root, then.others.find(g => g.id === other.id)].map(g => byTitle(g, 'Une dune').length),
    [1, 0],
  );
  // Asked again, whoever reads there is named.
  assert.match(await page(`asks.length = 0; save(); ${MOVED} return asks[0]`), /Max peut lire/);
});

test('a loss accepted for another move is asked again when the locking goes on, and what can come along does', { skip }, async () => {
  const c = await J.call('POST', '/categories', { name: 'En chemin', drawing: 'summit' }),
    all = await now(),
    g = await all.add({ name: 'En chemin', drawing: 'summit', from: c.id }),
    alone = await all.add({ name: 'Rien que moi', drawing: 'summit' });
  await openTo('fanny', F, g);
  const titles = ['Avec Fanny', 'Avec Max'],
    [ok, lost] = [await readable(titles[0], [F, 'De Fanny']), await readable(titles[1], [M, 'De Max'])];
  for (const d of [ok, lost]) await J.call('PUT', `/dreams/${d}`, { category: c.id });
  await at('c=garden');
  // Accepted for a category that nobody reads, where that move then stops before anything is made.
  for (const d of [ok, lost])
    assert.match(
      await page(`await go('d=${d}', '.dream'); const real = window.fetch;
        window.fetch = async (u, o) => { if (String(u).includes('/garden/${alone.id}/entries')) throw new TypeError('offline'); return real(u, o); };
        ${MOVE('Rien que moi')} ${TOAST} window.fetch = real; return asks[0]`),
      /1 message de discussion sera effacé|sera effacé/,
    );
  const said = await page(
    `await go('', '.tile'); [...document.querySelectorAll('.tile')].find(t => t.textContent.includes('En chemin') && t.matches('.locked, [href*="garden"]')).click(); await until(() => q('[data-go]')); q('[data-go]').click(); await until(() => q('[data-yes]')); const t = q('[data-yes]').closest('dialog').textContent; q('[data-yes]').click(); await until(() => !q('dialog')); await settled(); return t`,
  );
  assert.match(said, /1 message de discussion/);
  const then = (await now()).others.find(x => x.id === g.id);
  assert.deepEqual(
    titles.map(t => whole(then, t)[0]),
    [[['De Fanny']], [[]]],
  );
});

/** A note begun on the page of a dream, and not sent. */
const NOTE = text => `type('#addNote textarea', ${JSON.stringify(text)}); `,
  /** The message begun, sent with one press: what is said of it, and the messages there are. */
  ONCE = `q('#toast').textContent = ''; const real = window.fetch, sent = []; window.fetch = (u, o) => { if (o?.method === 'POST' && String(u).includes('/messages')) sent.push(u); return real(u, o); };
    q('#say button').click(); await until(() => (q('#toast').textContent || sent.length) && !q('#say textarea').readOnly); await settled(); window.fetch = real; if (sent.length) throw new Error('sent at once'); return [q('#toast').textContent, q('#say textarea').value, [...document.querySelectorAll('.said .text')].map(m => m.textContent)]`;
/** Another locked category, read by nobody: always the same one, ten are the most there may be. */
const second = async () => {
  const all = await now(),
    g = all.others.find(o => o.about.name === 'Nos cabanes') ?? (await all.add({ name: 'Nos cabanes', drawing: 'summit' }));
  await g.endAccess();
  return (await now()).others.find(o => o.id === g.id);
};
const STORED = 'return JSON.stringify([{ ...localStorage }, { ...sessionStorage }])';
test('a message begun for one person goes with its dream to where someone else reads: one press says who, the next sends', {
  skip,
}, async () => {
  const all = await now(),
    other = await second(),
    e = await all.root.save(null, 0, content('Une falaise'), []);
  await openTo('fanny', F, all.root);
  const m = await openTo('max', M, other);
  await dreamAt(e);
  await page(
    `await until(() => q('#sayTo')?.textContent.includes('Fanny')); type('#say textarea', 'Rien que pour Fanny'); ${MOVE('Nos cabanes')} ${MOVED} await until(() => q('#sayTo')?.textContent.includes('Max'))`,
  );
  /** What the other person reads of it. */
  const read = async title => {
    await m.load();
    await m.loadTalk();
    return byTitle(m, title).map(x => heard(m, x.id));
  };
  let r = await page(ONCE);
  assert.match(r[0], /Sera lu par Max/);
  assert.deepEqual(r.slice(1), ['Rien que pour Fanny', []]);
  assert.deepEqual(await read('Une falaise'), [[]]);
  await page(`${SEND('Rien que pour Fanny')} if (q('#say textarea').value) throw new Error('still to send')`);
  assert.deepEqual(await read('Une falaise'), [[['them', 'Rien que pour Fanny']]]);
  // From a readable dream, for whom it was is not known.
  const d = await readable('Une falaise lisible');
  await at('c=garden');
  await page(
    `await go('d=${d}', '.dream'); await until(() => q('#say')); type('#say textarea', 'Pour qui la voit'); ${MOVE('Nos cabanes')} ${MOVED} await until(() => q('#sayTo')?.textContent.includes('Max'))`,
  );
  r = await page(ONCE);
  assert.match(r[0], /Sera lu par Max/);
  assert.deepEqual(r.slice(1), ['Pour qui la voit', []]);
  assert.deepEqual(await read('Une falaise lisible'), [[]]);
  nothingOf('Pour qui la voit', await page(STORED), 'what the browser keeps');
  await page(SEND('Pour qui la voit'));
});

test('the same person reads both: what was begun for them goes at once, and is not taken for a message sent before', { skip }, async () => {
  const all = await now(),
    other = await second(),
    e = await all.root.save(null, 0, content('Un vallon'), []);
  await openTo('fanny', F, all.root);
  await openTo('fanny', F, other);
  await all.root.say(e, 'Bonjour');
  await dreamAt(e);
  // Never gone: no answer, and nothing there.
  await page(`await until(() => q('.said')); await settled(); const real = window.fetch;
    window.fetch = async (u, o) => { if (o?.method === 'POST' && String(u).includes('/messages')) throw new TypeError('offline'); return real(u, o); };
    type('#say textarea', 'Bonjour'); q('#toast').textContent = ''; q('#say button').click(); await until(() => q('#toast').textContent && !q('#say textarea').readOnly); window.fetch = real`);
  assert.equal(
    await page(`${MOVE('Nos cabanes')} ${MOVED} await until(() => q('.said')); await settled(); return q('#say textarea').value`),
    'Bonjour',
  );
  assert.deepEqual(
    await page(
      "q('#say button').click(); await until(() => document.querySelectorAll('.said').length === 2); await settled(); return q('#say textarea').value",
    ),
    '',
  );
});

test('a note and a step begun follow from one locked category to another, after what is begun there', { skip }, async () => {
  const all = await now(),
    other = await second(),
    e = await all.root.save(null, 0, content('Un étang'), []);
  await dreamAt(e);
  assert.deepEqual(
    await page(`await until(() => q('#addNote')); ${NOTE('Une note commencée')} type('#addStep input', 'Une étape commencée'); ${MOVE('Nos cabanes')} ${MOVED}
      return [q('#addNote textarea').value, q('#addStep input').value]`),
    ['Une note commencée', 'Une étape commencée'],
  );
  assert.equal(
    byTitle(
      (await now()).others.find(g => g.id === other.id),
      'Un étang',
    ).length,
    1,
  );
  // « Let it fly », being answered when the garden closed: asked again there, and saved.
  const f = await all.root.save(null, 0, content('Un ruisseau'), []),
    enter = `await until(() => q('#gPass')); q('#gPass').value = ${JSON.stringify(PASS)}; q('#gPass').closest('form').querySelector('.btn').click(); await until(() => !q('#gPass')); await settled();`;
  await dreamAt(f);
  assert.equal(
    await page(`await until(() => q('#done')); q('#done').click(); await until(() => q('#dMemory')); type('#dMemory', 'Un mot du soir'); q('[data-shut]').click(); await until(() => q('#gPass'));
      location.hash = 'c=garden'; await wait(300); await settled(); ${enter} location.hash = 'edit=${f}'; await until(() => q('#why')); { const m = q('#category'); m.value = [...m.options].find(o => o.text.includes('Nos cabanes')).value; for (const e of ['input', 'change']) m.dispatchEvent(new Event(e, { bubbles: true })); }
      save(); await until(() => q('#dMemory')); const v = q('#dMemory').value; q('dialog .btn:not([type=button])').click(); await until(() => q('#undone')); await settled(); return v`),
    'Un mot du soir',
  );
  assert.deepEqual(
    byTitle(
      (await now()).others.find(g => g.id === other.id),
      'Un ruisseau',
    ).map(e => e.content.memory),
    ['Un mot du soir'],
  );
  // Finishing a move into the entry it made: the note begun there stays, beside the message that comes.
  await openTo('fanny', F, (await now()).root);
  const d = await readable('Un étang lisible');
  await at('c=garden');
  await page(`await go('d=${d}', '.dream'); await until(() => q('#say')); type('#say textarea', 'Message commencé'); ${STOPPED('Jardin')}`);
  const [made] = byTitle((await now()).root, 'Un étang lisible');
  assert.deepEqual(
    await page(`location.hash = 'c=garden'; await until(() => !q('#dreamForm')); await settled(); await go('d=${made.id}', '#addNote'); await settled(); ${NOTE('Note là-bas')} type('#say textarea', 'Là-bas');
      location.hash = 'd=${d}'; await until(() => q('.dream') && !q('#addNote textarea')?.value); await settled(); ${MOVE('Jardin')} ${MOVED} await until(() => q('#say')); return [location.hash, q('#addNote textarea').value, q('#say textarea').value]`),
    [`#d=${made.id}`, 'Note là-bas', 'Là-bas\n\nMessage commencé'],
  );
  assert.match((await page(ONCE))[0], /Sera lu par Fanny/);
});

/** The form of a readable dream, left and opened again; `then`: what is done before it is saved. */
const LEFT = d => `location.hash = 'd=${d}'; await until(() => q('.dream') && !q('#dreamForm')); await settled(); `,
  BACK = d => `location.hash = 'edit=${d}'; await until(() => q('#why')); await settled(); `,
  LOCK = `{ const m = q('#category'); m.value = [...m.options].find(o => o.text.includes('Jardin')).value; for (const e of ['input', 'change']) m.dispatchEvent(new Event(e, { bubbles: true })); } `,
  ASKED = "save(); await until(() => q('dialog [data-over]')); await settled(); ";
/** What a readable dream says now; undefined once it is gone. */
const why = async d => (await J.call('GET', '/list')).dreams.find(x => x.id === d)?.why;
const inside = async title => byTitle((await now()).root, title).map(e => e.content.text);
test('a move stopped, the readable dream changed elsewhere, the form opened again: nothing of the other change is lost', {
  skip,
}, async () => {
  // Only the category was chosen: what the other device wrote goes in.
  let d = await readable('Des mots à garder');
  await J.call('PUT', `/dreams/${d}`, { why: 'Avant' });
  await at('c=garden');
  await page(`await go('d=${d}', '.dream'); ${STOPPED('Jardin')}`);
  await J.call('PUT', `/dreams/${d}`, { why: 'Changé depuis' });
  await page(`${LEFT(d)} ${BACK(d)} save(); ${MOVED}`);
  assert.equal(await why(d), undefined);
  assert.ok((await inside('Des mots à garder')).includes('Changé depuis'));
  // The same words changed on both: both are there to read, and one goes on from there.
  for (const [title, press, there, stays] of [
    ['Des mots en double', 'both', ['À moi', 'À moi'], 'De l’autre'],
    ['Des mots remplacés', 'over', ['À moi'], undefined],
  ]) {
    d = await readable(title);
    await J.call('PUT', `/dreams/${d}`, { why: 'Avant' });
    await J.bytes(`/dreams/${d}/photo/dream`, PNG);
    await at('c=garden');
    await page(
      `await go('d=${d}', '.dream'); await toForm(); await until(() => q('#why')); type('#why', 'À moi'); ${LEFT(d)} ${STOPPED('Jardin')}`,
    );
    await J.call('PUT', `/dreams/${d}`, { why: 'De l’autre' });
    assert.match(
      await page(`${LEFT(d)} ${BACK(d)} ${ASKED} return q('dialog').textContent`),
      /Modifié sur un autre appareil[\s\S]*De l’autre/,
    );
    assert.equal(await why(d), 'De l’autre');
    await page(`q('dialog [data-${press}]').click(); await until(() => !q('dialog')); ${MOVED}`);
    assert.equal(await why(d), stays);
    assert.deepEqual(
      byTitle((await now()).root, title).map(e => [e.content.text, e.content.photos.length]),
      there.map(text => [text, 1]),
    );
  }
});

test('the same with a discussion and its reactions, which change too: it is asked, and each is there once', { skip }, async () => {
  const g = (await now()).root;
  await openTo('fanny', F, g);
  const talkOf = async d => {
    const { messages, reactions } = await J.call('GET', `/dreams/${d}/talk`);
    return [messages.map(m => [m.text, ...(m.reactions ?? []).map(r => r.emoji)]), reactions.map(r => r.emoji)];
  };
  /** The same of an entry. */
  const talkIn = (all, e) => {
    const { messages, reactions } = all.talkOf(e.id),
      on = id => reactions.filter(r => r.on === id).map(r => r.text);
    return [messages.map(m => [m.text, ...on(m.id)]), on('')];
  };
  const before = [
      [
        ['De Jules', '👏'],
        ['De Fanny', '❤️'],
      ],
      ['🌻'],
    ],
    after = [[['De Jules', '🎉'], ['De Fanny', '❤️'], ['Dit depuis']], ['🌻']];
  for (const press of ['over', 'both']) {
    const title = `Un phare à deux, ${press}`,
      d = await readable(title, [J, 'De Jules'], [F, 'De Fanny']),
      on = async text => (await J.call('GET', `/dreams/${d}/talk`)).messages.find(m => m.text === text).id;
    await J.call('PUT', `/dreams/${d}`, { why: 'Avant' });
    await react(F, d, '🌻');
    await react(F, d, '👏', await on('De Jules'));
    await react(J, d, '❤️', await on('De Fanny'));
    await at('c=garden');
    await page(
      `await go('d=${d}', '.dream'); await toForm(); await until(() => q('#why')); type('#why', 'À moi'); ${LEFT(d)} ${STOPPED('Jardin')}`,
    );
    let { root } = await now();
    assert.deepEqual(
      byTitle(root, title).map(e => talkIn(root, e)),
      [before],
    );
    // Elsewhere: the dream, a message, and another emoji in the place of the first.
    await J.call('PUT', `/dreams/${d}`, { why: 'De l’autre' });
    const { me, name } = await F.call('GET', `/dreams/${d}/talk`);
    await F.call('POST', `/dreams/${d}/talk`, { text: 'Dit depuis', me, name });
    await react(F, d, '🎉', await on('De Jules'));
    await page(`${LEFT(d)} ${BACK(d)} ${ASKED}`);
    assert.deepEqual([await why(d), await talkOf(d)], ['De l’autre', after], 'only asked');
    await page(`q('dialog [data-${press}]').click(); await until(() => !q('dialog')); ${MOVED}`);
    ({ root } = await now());
    const there = byTitle(root, title);
    if (press === 'over') {
      assert.equal(await why(d), undefined);
      assert.deepEqual(
        there.map(e => [e.content.text, talkIn(root, e)]),
        [['À moi', after]],
      );
    } else {
      // Beside it: the discussion stays with the dream that stays, and what is kept beside takes none of it.
      assert.deepEqual([await why(d), await talkOf(d)], ['De l’autre', after]);
      assert.deepEqual(
        there.map(e => talkIn(root, e)).sort((a, b) => b[0].length - a[0].length),
        [before, [[], []]],
      );
    }
  }
});

test('a draft kept by this browser, of a readable dream changed elsewhere since: never over the other change unasked', {
  skip,
}, async () => {
  const begin = async (title, typed, old = false) => {
    const d = await readable(title),
      key = `pissenlit-draft:${d}`;
    await J.call('PUT', `/dreams/${d}`, { why: 'Avant' });
    await at('c=garden');
    await page(`await go('d=${d}', '.dream'); await toForm(); await until(() => q('#why')); ${typed} ${LEFT(d)}
      if (!localStorage['${key}']) throw new Error('no draft');
      if (${old}) { const { was, ...x } = JSON.parse(localStorage['${key}']); localStorage['${key}'] = JSON.stringify(x); }`);
    return d;
  };
  const LINK = "type('#url', 'https://exemple.test/a');";
  // Something else was changed here: both are in what goes.
  let d = await begin('Un brouillon d’ici', LINK);
  await J.call('PUT', `/dreams/${d}`, { why: 'De l’autre' });
  await at('c=garden');
  await page(`${BACK(d)} ${LOCK} save(); ${MOVED}`);
  assert.deepEqual(
    byTitle((await now()).root, 'Un brouillon d’ici').map(e => [e.content.text, e.content.url]),
    [['De l’autre', 'https://exemple.test/a']],
  );
  // The same thing on both. And a draft kept by a page of before: it does not say what it was begun on.
  for (const [title, typed, old, mine] of [
    ['Un brouillon des deux', "type('#why', 'À moi');", false, 'À moi'],
    ['Un brouillon d’avant', LINK, true, 'Avant'],
  ]) {
    d = await begin(title, typed, old);
    await J.call('PUT', `/dreams/${d}`, { why: 'De l’autre' });
    await at('c=garden');
    await page(`${BACK(d)} ${LOCK} ${ASKED}`);
    assert.deepEqual([await why(d), await inside(title)], ['De l’autre', []]);
    // Left there, and opened again: it still does not go by itself.
    await page(`q('dialog [data-no]').click(); ${LEFT(d)} ${BACK(d)} ${ASKED}`);
    await page(`q('dialog [data-both]').click(); await until(() => !q('dialog')); ${MOVED}`);
    assert.deepEqual([await why(d), await inside(title)], ['De l’autre', [mine]]);
  }
  // Come true since: the form is that of a dream come true, and what was said then is not lost.
  d = await begin('Un brouillon réalisé', LINK);
  await J.call('PUT', `/dreams/${d}`, { status: 'done', doneOn: '2026-05-01', memory: 'Un soir de mai' });
  await at('c=garden');
  assert.deepEqual(await page(`${BACK(d)} return [q('#memory')?.value, q('#url').value]`), ['Un soir de mai', 'https://exemple.test/a']);
  await page(`save(); await until(() => !q('#dreamForm')); await settled()`);
  const x = (await J.call('GET', '/list')).dreams.find(o => o.id === d);
  assert.deepEqual([x.status, x.memory, x.url], ['done', 'Un soir de mai', 'https://exemple.test/a']);
  // Nothing changed elsewhere: it goes, as before.
  d = await begin('Un brouillon tranquille', "type('#why', 'Tout doux');");
  await at('c=garden');
  await page(`${BACK(d)} ${LOCK} save(); ${MOVED}`);
  assert.deepEqual(await inside('Un brouillon tranquille'), ['Tout doux']);
  nothingOf(['Tout doux', 'Un brouillon tranquille', 'Avant'], await page(STORED), 'what the browser keeps');
});

/** A field changed on the dream's own page. */
const INPLACE = (key, text) =>
    `{ const w = await until(() => q('main [data-field="${key}"]')); w.querySelector('[data-edit]').click(); const t = await until(() => w.querySelector('textarea, input[type=text]')); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input', { bubbles: true })); w.querySelector('[data-save]').click(); await until(() => !q('main .inplace')); await settled(); } `,
  /** Saved, and gone from the form. */
  SAVED = "save(); await until(() => !q('#dreamForm')); await settled(); ",
  FORM = d => `await go('d=${d}', '.dream'); await toForm(); await until(() => q('#why')); `;
const begunOn = async (title, more = {}) => {
  const d = await readable(title);
  await J.call('PUT', `/dreams/${d}`, { why: 'Avant', ...more });
  return d;
};
const clear = async d => (await J.call('GET', '/list')).dreams.find(x => x.id === d);

test('a form left for the garden, its dream changed on its own page meanwhile: what is said there goes in', { skip }, async () => {
  // Here, or on another device, and read here with another change.
  for (const [title, elsewhere, key, text, said] of [
    ['Changé sur sa page', null, 'why', 'Écrit sur la page', ['Écrit sur la page', null]],
    ['Changé ailleurs', 'De l’autre', 'url', 'https://exemple.test/z', ['De l’autre', 'https://exemple.test/z']],
  ]) {
    const d = await begunOn(title);
    await at('c=garden');
    await page(`await go('d=${d}', '.dream'); ${CHOOSE('Jardin')} ${LEFT(d)}`);
    if (elsewhere) await J.call('PUT', `/dreams/${d}`, { why: elsewhere });
    await page(`${INPLACE(key, text)} ${BACK(d)} ${SAVED}`);
    assert.equal(await clear(d), undefined);
    assert.deepEqual(
      byTitle((await now()).root, title).map(e => [e.content.text, e.content.url ?? null]),
      [said],
    );
  }
});

test('« replace with mine », changed once more while it is asked: the newer one is shown before anything goes over it', {
  skip,
}, async () => {
  const OVER = again =>
    `const was = q('dialog'); q('dialog [data-over]').click(); await until(() => ${again ? "q('dialog') && q('dialog') !== was" : "!q('dialog')"}); await settled(); return q('dialog')?.textContent ?? null`;
  // A readable dream on its way in.
  let d = await begunOn('Trois fois');
  await at('c=garden');
  await page(`${FORM(d)} type('#why', 'À moi'); ${LEFT(d)}`);
  await J.call('PUT', `/dreams/${d}`, { why: 'Deuxième' });
  await page(`${BACK(d)} ${LOCK} ${ASKED}`);
  await J.call('PUT', `/dreams/${d}`, { why: 'Troisième' });
  assert.match(await page(OVER(true)), /Troisième/);
  assert.equal(await why(d), 'Troisième');
  assert.equal(await page(OVER(false)), null);
  assert.deepEqual([await why(d), await inside('Trois fois')], [undefined, ['À moi']]);
  // Deleted meanwhile: there is nothing to replace, and mine can be kept.
  d = await begunOn('Puis plus rien');
  await at('c=garden');
  await page(`${FORM(d)} type('#why', 'À moi'); ${LEFT(d)}`);
  await J.call('PUT', `/dreams/${d}`, { why: 'Deuxième' });
  await page(`${BACK(d)} ${LOCK} ${ASKED}`);
  await J.call('DELETE', `/dreams/${d}`);
  assert.match(await page(OVER(true)), /supprimée sur un autre appareil/);
  await page(`q('dialog [data-both]').click(); await until(() => !q('dialog')); ${MOVED}`);
  assert.deepEqual(await inside('Puis plus rien'), ['À moi']);
  // An entry.
  const { root } = await now(),
    e = await root.save(null, 0, content('Trois fois dedans'), []),
    elsewhere = async text => {
      const g = (await now()).root;
      await g.save(e, g.entries.get(e).version, { ...content('Trois fois dedans'), text }, []);
    };
  await dreamAt(e);
  await page("await toForm(); await until(() => q('#why')); type('#why', 'À moi')");
  await elsewhere('Deuxième');
  await page(ASKED);
  await elsewhere('Troisième');
  assert.match(await page(OVER(true)), /Troisième/);
  assert.deepEqual(await inside('Trois fois dedans'), ['Troisième']);
  assert.equal(await page(OVER(false)), null);
  assert.deepEqual(await inside('Trois fois dedans'), ['À moi']);
});

test('a draft of a dream come true, or that comes true since: what was not touched is never written over', { skip }, async () => {
  const LINK = "type('#url', 'https://exemple.test/a'); ",
    done = { status: 'done', doneOn: '2026-05', thanks: 'Anna', memory: 'Avant' };
  // Only the link was typed: in clear, then into the garden.
  let d = await begunOn('Déjà réalisé', done);
  await at('c=garden');
  await page(`${FORM(d)} ${LINK} ${LEFT(d)}`);
  await J.call('PUT', `/dreams/${d}`, { doneOn: '2026-06', thanks: 'Bob', memory: 'Depuis' });
  await at('c=garden');
  await page(`${BACK(d)} ${SAVED}`);
  let x = await clear(d);
  assert.deepEqual([x.times[0].on, x.thanks, x.memory, x.url], ['2026-06', 'Bob', 'Depuis', 'https://exemple.test/a']);
  d = await begunOn('Déjà réalisé, puis au jardin', done);
  await at('c=garden');
  await page(`${FORM(d)} ${LINK} ${LEFT(d)}`);
  await J.call('PUT', `/dreams/${d}`, { doneOn: '2026-06', thanks: 'Bob', memory: 'Depuis' });
  await at('c=garden');
  await page(`${BACK(d)} ${LOCK} save(); await until(() => !q('#dreamForm')); await settled()`);
  let [c] = byTitle((await now()).root, 'Déjà réalisé, puis au jardin').map(e => e.content);
  assert.deepEqual([c.doneOn, c.thanks, c.memory, c.url], ['2026-06', 'Bob', 'Depuis', 'https://exemple.test/a']);
  // The thanks on both: those of the other device are there to read.
  d = await begunOn('Grâce à qui', done);
  await at('c=garden');
  await page(`${FORM(d)} type('#thanks', 'Carole'); ${LEFT(d)}`);
  await J.call('PUT', `/dreams/${d}`, { thanks: 'Bob' });
  await at('c=garden');
  assert.match(await page(`${BACK(d)} ${LOCK} ${ASKED} return q('dialog').textContent`), /Grâce à Bob/);
  await page("q('dialog [data-no]').click()");
  // Come true since, and more than that: in clear, then into the garden.
  const kept = { id: (await J.call('POST', '/categories', { name: 'Ailleurs', drawing: 'summit' })).id };
  const since = {
    title: 'Autre titre',
    why: 'Depuis',
    audience: 'private',
    category: kept.id,
    status: 'done',
    doneOn: '2026-07',
    memory: 'Oui',
  };
  for (const [title, lock] of [
    ['Réalisé depuis', false],
    ['Réalisé depuis, au jardin', true],
  ]) {
    d = await begunOn(title, { audience: 'list', url: null });
    await at('c=garden');
    await page(`${FORM(d)} ${LINK} ${LEFT(d)}`);
    await J.call('PUT', `/dreams/${d}`, { ...since, title: `${title} !` });
    await at('c=garden');
    await page(`${BACK(d)} ${lock ? LOCK : ''} ${SAVED}`);
    if (lock) {
      [c] = byTitle((await now()).root, `${title} !`).map(e => e.content);
      assert.deepEqual([c.text, c.status, c.doneOn, c.memory, c.url], ['Depuis', 'done', '2026-07', 'Oui', 'https://exemple.test/a']);
    } else {
      x = await clear(d);
      assert.deepEqual(
        [x.title, x.why, x.own.audience, x.custom?.id, x.status, x.memory, x.url],
        [`${title} !`, 'Depuis', 'private', kept.id, 'done', 'Oui', 'https://exemple.test/a'],
      );
    }
  }
  // What was chosen stays chosen.
  d = await begunOn('Pour moi seul', { audience: 'list' });
  await at('c=garden');
  await page(`${FORM(d)} q('#a-private').click(); ${LEFT(d)}`);
  await J.call('PUT', `/dreams/${d}`, { why: 'Depuis' });
  await at('c=garden');
  await page(`${BACK(d)} ${SAVED}`);
  x = await clear(d);
  assert.deepEqual([x.own.audience, x.why], ['private', 'Depuis']);
});

test('who sees a dream: the last choice made in a form left and opened again, never one from before', { skip }, async () => {
  const SEEN = "[q('[name=audience]:checked').id, [...document.querySelectorAll('#some .pick [data-id]')].map(x => x.dataset.id)]",
    LINK = "type('#url', 'https://exemple.test/a'); ",
    FANNY = { kind: 'member', id: 'm-fanny' },
    MAX = { kind: 'member', id: 'm-max' },
    shares = async d => (await clear(d)).own.shares.map(s => s.id),
    // As a page of before leaves it.
    BEFORE = d =>
      `{ const k = 'pissenlit-draft:${d}', { was, who, cat, ...x } = JSON.parse(localStorage[k]); localStorage[k] = JSON.stringify(x); } `;
  // Private again after « like my list », which another device chose meanwhile.
  let d = await begunOn('Privé, encore', { audience: 'private' });
  await at('c=garden');
  await page(`${FORM(d)} q('#a-list').click(); ${LEFT(d)}`);
  await J.call('PUT', `/dreams/${d}`, { audience: 'list' });
  await at('c=garden');
  assert.equal((await page(`${BACK(d)} q('#a-private').click(); ${LEFT(d)} ${BACK(d)} return ${SEEN}`))[0], 'a-private');
  await page(`${LINK} ${SAVED}`);
  assert.equal((await clear(d)).own.audience, 'private');
  // Someone taken away after another device let them in.
  d = await begunOn('Sans Max', { audience: 'some', shares: [FANNY] });
  await at('c=garden');
  await page(`${FORM(d)} pick('#some', 'Max'); ${LEFT(d)}`);
  await J.call('PUT', `/dreams/${d}`, { shares: [FANNY, MAX] });
  await at('c=garden');
  const GONE = `q('#some .pick [data-id="m-max"]').click(); `;
  assert.deepEqual(await page(`${BACK(d)} ${GONE} ${LEFT(d)} ${BACK(d)} return ${SEEN}`), ['a-some', ['m-fanny']]);
  await page(`${LINK} ${SAVED}`);
  assert.deepEqual(await shares(d), ['m-fanny']);
  // Left for the garden and opened several times: whom it is shared with is still there.
  d = await begunOn('Toujours Fanny', { audience: 'some', shares: [FANNY] });
  await at('c=garden');
  await page(`${FORM(d)} ${LOCK} ${LEFT(d)} ${BACK(d)} ${LEFT(d)}`);
  assert.deepEqual(await page(`${BACK(d)} ${LOCK.replace('Jardin', 'Voyages')} return ${SEEN}`), ['a-some', ['m-fanny']]);
  await page(`${LINK} ${SAVED}`);
  assert.deepEqual(await shares(d), ['m-fanny']);
  // A draft kept by a page of before, the dream made private since.
  d = await begunOn('Rendu privé', { audience: 'list' });
  await at('c=garden');
  await page(`${FORM(d)} ${LINK} ${LEFT(d)}
    ${BEFORE(d)}`);
  await J.call('PUT', `/dreams/${d}`, { audience: 'private' });
  await at('c=garden');
  assert.equal((await page(`${BACK(d)} return ${SEEN}`))[0], 'a-private');
  await page(SAVED);
  const x = await clear(d);
  assert.deepEqual([x.own.audience, x.url], ['private', 'https://exemple.test/a']);
  // And one where private was chosen again: it stays the choice, whatever another device made of it meanwhile.
  d = await begunOn('Privé, choisi de nouveau', { audience: 'private' });
  await at('c=garden');
  await page(`${FORM(d)} q('#a-list').click(); ${LEFT(d)}`);
  await J.call('PUT', `/dreams/${d}`, { audience: 'list' });
  await at('c=garden');
  assert.equal((await page(`${BACK(d)} q('#a-private').click(); ${LEFT(d)} ${BEFORE(d)} ${BACK(d)} return ${SEEN}`))[0], 'a-private');
  await page(`${LINK} ${SAVED}`);
  assert.equal((await clear(d)).own.audience, 'private');
});

test('two notes, or two steps, put together and too long: said, and nothing is cut', { skip }, async () => {
  const other = await second(),
    { root } = await now(),
    e = await root.save(null, 0, content('Trop long'), []);
  await dreamAt(e);
  // Stopped once it is made there, and before the first is gone.
  await page(`await until(() => q('#addNote')); ${NOTE('a'.repeat(3000))} type('#addStep input', '${'c'.repeat(150)}');
    const real = window.fetch; let n = 0;
    window.fetch = async (u, o) => { if (o?.method === 'POST' && String(u).endsWith('/changes') && (String(u).includes('${root.id}') || n++)) throw new TypeError('offline'); return real(u, o); };
    ${MOVE('Nos cabanes')} ${TOAST} window.fetch = real`);
  const there = async () =>
      byTitle(
        (await now()).others.find(o => o.id === other.id),
        'Trop long',
      ),
    [made] = await there();
  await page(`location.hash = 'c=garden'; await until(() => !q('#dreamForm')); await settled(); await go('d=${made.id}', '#addNote'); await settled(); ${NOTE('b'.repeat(3000))} type('#addStep input', '${'d'.repeat(150)}');
    location.hash = 'd=${e}'; await until(() => q('#addNote textarea')?.value.startsWith('a')); await settled(); ${MOVE('Nos cabanes')} ${MOVED}`);
  for (const [form, field, n] of [
    ['#addNote', '#addNote textarea', 6002],
    ['#addStep', '#addStep input', 301],
  ])
    assert.deepEqual(
      await page(
        `q('#toast').textContent = ''; q('${form} button').click(); await until(() => q('#toast').textContent); await settled(); return [q('${field}').value.length, q('#toast').textContent.includes('trop de texte')]`,
      ),
      [n, true],
      form,
    );
  const [{ content: c }] = await there();
  assert.deepEqual([c.notes, c.steps], [[], []]);
});

test('a readable dream deleted elsewhere, its form kept for the garden: mine can be kept', { skip }, async () => {
  const d = await begunOn('Supprimé ailleurs');
  await at('c=garden');
  await page(`${FORM(d)} ${LOCK} type('#why', 'Un long texte'); ${LEFT(d)}`);
  await J.call('DELETE', `/dreams/${d}`);
  // The list is read again.
  await page(`const real = Date.now; Date.now = () => real() + 60_000; await go('c=garden', '.list'); await settled(); Date.now = real`);
  assert.match(
    await page(
      `${BACK(d)} save(); await until(() => q('dialog [data-both]') || q('#toast').textContent); await settled(); return q('dialog')?.textContent`,
    ),
    /Garder ma version/,
  );
  await page(`q('dialog [data-both]').click(); await until(() => !q('dialog')); ${MOVED}`);
  assert.deepEqual(await inside('Supprimé ailleurs'), ['Un long texte']);
});

test('nobody was said to read there, and someone comes in under the same key before the save: nothing goes', { skip }, async () => {
  const { root } = await now();
  await root.endAccess();
  app.sql('PL', "UPDATE partners SET partner_id='m-fanny' WHERE member_id='m-jules'");
  const d = await readable('Un secret'),
    e = await (await now()).root.save(null, 0, content('Un autre secret'), []);
  await at('c=garden');
  await page(`await go('d=${d}', '.dream'); hold('/entries'); ${MOVE('Jardin')} await asked('/entries')`);
  assert.doesNotMatch((await page('return asks')).join(), /Fanny/);
  const f = await letIn((await now()).root, true);
  assert.match(await page(`free('/entries'); ${TOAST} return q('#toast').textContent`), /Le jardin a changé sur un autre appareil/);
  await f.load();
  assert.equal(byTitle(f, 'Un secret').length, 0);
  assert.notEqual(await why(d), undefined);
  // Asked again, they are named, and it goes.
  assert.match(await page(`asks.length = 0; save(); ${MOVED} return asks[0]`), /Fanny peut lire/);
  // From one locked category to another, and only invited.
  const other = await second();
  await dreamAt(e);
  await page(`${CHOOSE('Nos cabanes')} hold('/entries'); save(); await asked('/entries')`);
  await (await now()).others.find(g => g.id === other.id).invite({ member: 'm-fanny' }, true);
  assert.match(await page(`free('/entries'); ${TOAST} return q('#toast').textContent`), /Le jardin a changé sur un autre appareil/);
  assert.equal(
    byTitle(
      (await now()).others.find(g => g.id === other.id),
      'Un autre secret',
    ).length,
    0,
  );
});

test('someone comes in while a category is being locked: the dreams left stay as they are', { skip }, async () => {
  const c = await J.call('POST', '/categories', { name: 'Peu à peu', drawing: 'summit' }),
    g = await (await now()).add({ name: 'Peu à peu', drawing: 'summit', from: c.id });
  for (const title of ['Premier', 'Second'])
    await J.call('POST', '/dreams', { title, category: c.id, since: UNKNOWN, audience: 'private' });
  app.sql('PL', "UPDATE partners SET partner_id='m-fanny' WHERE member_id='m-jules'");
  await at('garden');
  // The first is in; what erases it waits.
  await page(
    `await go('', '.tile'); [...document.querySelectorAll('.tile')].find(t => t.textContent.includes('Peu à peu') && t.matches('.locked, [href*="garden"]')).click(); await until(() => q('[data-go]')); hold('/erase'); q('[data-go]').click(); await asked('/erase')`,
  );
  const f = await letIn(
    (await now()).others.find(x => x.id === g.id),
    true,
  );
  assert.match(
    await page(`free('/erase'); await until(() => !q('dialog')); await settled(); return q('#toast').textContent`),
    /Le jardin a changé sur un autre appareil/,
  );
  await f.load();
  assert.equal(f.entries.size, 1);
  assert.equal((await J.call('GET', '/list')).dreams.filter(d => d.custom?.id === c.id).length, 1);
});

/** Someone invited by an address, as the page does, from another device; `come`: and they accept. */
const byAddress = async (name, email, w) => {
  const all = await now();
  await all.call(all.root, name);
  const code = await all.root.invite({ email }, true);
  if (!w) return null;
  return acceptInvite(
    w,
    none,
    (await readGardens(w, garden.id)).others.find(o => o.id === garden.id),
    code,
    FANNY,
  );
};
const nobody = async () => {
  const all = await now();
  await all.root.endAccess();
  await all.call(all.root, null);
};
/** Whom the page of another device names. */
const named = async () => {
  const all = await now();
  return [all.who.get(garden.id), all.guests.get(garden.id)?.state];
};
test('someone invited on another device keeps their name, their access and their way in, whatever an older page asks', {
  skip,
}, async () => {
  const guest = `garden=${encodeURIComponent('garden')}&step=guest`,
    press = (what, id) =>
      `q('#toast').textContent = ''; ${what} await until(() => q('#toast').textContent && q('${id}')); await settled(); return [q('#toast').textContent, q('#gGuest').innerText]`;
  // « Nobody », then Bob: nobody else is invited in his place, nor named so.
  await nobody();
  await at(guest);
  await page("await until(() => q('#gInvite')); await settled()");
  let bob = await byAddress('Bob', 'fanny@exemple.test', F);
  let r = await page(
    press(
      "q('#gGuest summary').click(); type('#gMail', 'max@exemple.test'); type('#gCall', 'Carole'); q('#gInvite .btn').click(); (await until(() => q('dialog [data-yes]'))).click();",
      '#gEnd',
    ),
  );
  assert.match(r[0], /Le jardin a changé sur un autre appareil/);
  assert.match(r[1], /Bob/);
  assert.deepEqual(await named(), ['Bob', 'open']);
  // « Anna », then Bob: « invite again », meant for her, leaves him in; and so does the end of her access.
  for (const [what, id] of [
    ["q('#gInviteAgain').click();", '#gEnd'],
    ["q('#gEnd').click();", '#gEnd'],
  ]) {
    await nobody();
    await byAddress('Anna', 'max@exemple.test', M);
    await at(guest);
    await page("await until(() => q('#gEnd') && q('#gGuest').innerText.includes('Anna')); await settled()");
    await nobody();
    bob = await byAddress('Bob', 'fanny@exemple.test', F);
    r = await page(press(what, id));
    assert.match(r[1], /Bob/);
    await bob.load();
    assert.deepEqual(await named(), ['Bob', 'open']);
  }
  // Someone of my groups, pressed where « nobody » was: refused, and the page says who is there.
  await nobody();
  app.sql('PL', "UPDATE partners SET partner_id='m-fanny' WHERE member_id='m-jules'");
  await at(guest);
  await page("await until(() => q('[data-partner]')); await settled()");
  await byAddress('Bob', 'max@exemple.test', M);
  r = await page(
    "q('#toast').textContent = ''; q('[data-partner]').click(); await until(() => q('#toast').textContent); await settled(); return q('#gGuest').innerText",
  );
  assert.match(r, /Bob/);
  assert.deepEqual(await named(), ['Bob', 'open']);
  // Nobody came since: the end of an access takes the name with it.
  await page("q('#gEnd').click(); await until(() => q('#gInvite')); await settled()");
  assert.equal((await now()).root && (a => a.named(a.root))(await now()), null);
});

/** « Send » pressed, and what the page says of it. */
const PRESS =
  "q('#toast').textContent = ''; q('#say button').click(); await until(() => q('#toast').textContent && !q('#say textarea')?.readOnly); await settled(); return q('#toast').textContent";
test('what was typed under another name, the page drawn afresh since: asked once more', {
  skip,
}, async () => {
  const e = await (await now()).root.save(null, 0, content('Une page revue'), []);
  await openTo('fanny', F, (await now()).root);
  await dreamAt(e);
  await page("await until(() => q('#say')); await settled(); type('#say textarea', 'Pour Fanny seulement')");
  const m = await openTo('max', M, (await now()).root);
  // Drawn once as it learns of it, then again when only Max is known.
  for (let i = 0; i < 2; i++)
    await page(`location.hash = 'c=garden'; await until(() => !q('#talk')); await settled(); location.hash = 'd=${e}';
      await until(() => q('#sayTo')?.textContent.startsWith('Sera lu par Max')); await settled()`);
  assert.match(await page(PRESS), /Sera lu par Max/);
  await m.loadTalk();
  assert.deepEqual(heard(m, e), []);
  await page(`${SEND('Pour Fanny seulement')}`);
});

test('sent once the access is over: that is what is said, not « ? »', { skip }, async () => {
  const e = await (await now()).root.save(null, 0, content('Plus personne'), []);
  await openTo('fanny', F, (await now()).root);
  await dreamAt(e);
  await page("await until(() => q('#say')); await settled()");
  await page("type('#say textarea', 'Encore un mot')");
  await (await now()).root.endAccess();
  // The new key is read, and not yet what is said under it.
  await page(
    `hold('/entries'); location.hash = 'c=garden'; await until(() => !q('#talk')); location.hash = 'd=${e}'; await until(() => q('#say')); await asked('/entries'); hold('/messages?after'); free('/entries'); await asked('/messages?after')`,
  );
  const over = await page(PRESS.replace('.click();', `.click(); free('/messages?after');`));
  assert.match(over, /Personne d'autre n'a accès/);
  assert.doesNotMatch(over, /\?/);
});

test('sent, its answer and the next reading lost: found there on coming back, it is not to be sent again', { skip }, async () => {
  const e = await (await now()).root.save(null, 0, content('Sans réponse'), []);
  await openTo('fanny', F, (await now()).root);
  await (await now()).root.say(e, 'Deux fois');
  await dreamAt(e);
  await page(`await until(() => q('#say')); await settled(); const real = window.fetch;
    window.fetch = async (u, o) => { const s = String(u); if (!s.includes('/messages')) return real(u, o); if (o?.method === 'POST') await real(u, o); throw new TypeError('offline'); };
    type('#say textarea', 'Deux fois'); q('#toast').textContent = ''; q('#say button').click(); await until(() => q('#toast').textContent && !q('#say textarea').readOnly); window.fetch = real`);
  assert.equal(await page("return q('#say textarea').value"), 'Deux fois');
  await page(
    `location.hash = 'c=garden'; await until(() => !q('#talk')); await settled(); location.hash = 'd=${e}'; await until(() => q('#say')); await settled()`,
  );
  assert.deepEqual(await page("return [document.querySelectorAll('.said').length, q('#say textarea').value]"), [2, '']);
  // The same words on purpose, not sent yet: they stay.
  await page(
    `type('#say textarea', 'Deux fois'); location.hash = 'c=garden'; await until(() => !q('#talk')); await settled(); location.hash = 'd=${e}'; await until(() => q('#say')); await settled()`,
  );
  assert.equal(await page("const v = q('#say textarea').value; type('#say textarea', ''); return v"), 'Deux fois');
});

test('a press that is never told to be over does not hold the page back', { skip }, async () => {
  await openTo('fanny', F, (await now()).root);
  const e = await (await now()).root.save(null, 0, content('Un clic droit'), []);
  await dreamAt(e);
  await page("await until(() => q('#say')); await settled()");
  let n = 0;
  /** What is pressed, then a message that comes: how long before it shows, or null. */
  const shows = async (how, limit) => {
    const text = `Pendant ce temps ${n++}`;
    await (await theirs()).say(e, text);
    return page(`location.hash = 'c=garden'; await until(() => !q('#talk')); await settled(); hold('/messages?after'); location.hash = 'd=${e}'; await until(() => q('#say')); await asked('/messages?after');
      const b = q('#say button'), at = { bubbles: true, composed: true, pointerType: 'mouse', isPrimary: true }; ${how}
      free('/messages?after'); const t = Date.now(); while (Date.now() - t < ${limit}) { if ([...document.querySelectorAll('.said .text')].some(x => x.textContent === ${JSON.stringify(text)})) return Date.now() - t; await wait(30); } return null`);
  };
  assert.notEqual(await shows("b.dispatchEvent(new PointerEvent('pointerdown', { ...at, button: 2 }));", 2500), null, 'right click');
  assert.notEqual(await shows("b.dispatchEvent(new PointerEvent('pointerdown', { ...at, ctrlKey: true }));", 2500), null, 'ctrl-click');
  assert.notEqual(
    await shows(
      "b.dispatchEvent(new PointerEvent('pointerdown', at)); b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));",
      2500,
    ),
    null,
    'long touch',
  );
  // Nothing at all is said of it: held back for a time, then no more.
  const ms = await shows("b.dispatchEvent(new PointerEvent('pointerdown', at));", 9000);
  assert.ok(ms > 2500 && ms < 8000, String(ms));
});

test('on a phone and a computer, in every language', { skip }, async () => {
  const { root } = await now();
  await openTo('fanny', F, root);
  await (await theirs()).say(id, 'Un mot de plus');
  for (const f of readdirSync(new URL('../locales/ui/', import.meta.url))) {
    await cookie('lang', f.replace('.json', ''));
    for (const [w, high] of [
      [375, 667],
      [1280, 800],
    ]) {
      await size(w, high);
      // Only the styles know the size: the page is turned to it, and loaded at each in one language.
      if (w === 375 || f === 'fr.json') await dreamAt(id);
      await page(`await until(() => innerWidth === ${w} && q('.said') && q('#say'))`);
      assert.deepEqual(
        await page(
          "return [document.documentElement.scrollWidth <= innerWidth, [...q('#talk').querySelectorAll('*')].every(e => e.getBoundingClientRect().right <= innerWidth + 1)]",
        ),
        [true, true],
        `${f} ${w}`,
      );
    }
  }
  await cookie('lang', 'fr');
  await dreamAt(id);
  await page("await until(() => q('.said'))");
  await shot('11-ordinateur');
});
