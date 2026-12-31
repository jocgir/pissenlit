// The discussion of a dream of a locked category, in a Chrome without a window: for its owner, for whoever it is open to, and on
// « See as… »; what is being typed; the garden closed; moves with and without the messages, stopped on the way; someone new; the
// end of an access; a copy put back.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync } from 'node:fs';
import './keys.mjs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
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
  assert.ok(!/phare|lampe/.test(closed));
  await at('c=garden');
  const dots = `[...document.querySelectorAll('.dot')].map(e => e.closest('li, a')?.querySelector('b')?.textContent)`;
  assert.deepEqual(await page(`await until(() => q('.dot')); return ${dots}`), ['Dormir dans un phare']);
  await shot('03-point-reve', '.list');
  assert.deepEqual(await page(`await go('', '.tiles'); await until(() => q('.tile .dot')); await settled(); return ${dots}`), [
    'Jardin',
    'Dormir dans un phare',
  ]);
  await shot('04-point-categorie', '.tile .dot');
  await page(`await go('d=${id}', '.said'); q('.said:last-of-type').scrollIntoView(); await settled(); await wait(200); await settled()`);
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
    assert.ok(!/marmottes/.test(r.typed), `${who}: ${r.typed}`);
    assert.ok(!/marmottes|train de nuit|couverture|phare/.test(r.closed), who);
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
  const M = wireOf('max'),
    d = await readable('Voir un volcan', [J, 'De loin'], [M, 'De près']);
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
  const M = wireOf('max'),
    d = await readable('Nager avec une tortue', [J, 'Lentement']);
  await at('c=garden');
  await page(`await go('d=${d}', '.dream'); hold('/entries'); ${MOVE('Jardin')} await asked('/entries')`);
  const { me, name } = await M.call('GET', `/dreams/${d}/talk`);
  await M.call('POST', `/dreams/${d}/talk`, { text: 'Je viens aussi', me, name });
  await page(`free('/entries'); await until(() => q('#toast').textContent && !q('#dreamForm').inert); await settled()`);
  assert.equal((await J.call('GET', `/dreams/${d}/talk`)).messages.length, 2);
  assert.equal(byTitle((await now()).root, 'Nager avec une tortue').length, 0, 'and it is not there twice');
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
    /^Déplacer ce rêve\?\n\n2 messages de discussion seront effacés/,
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
  await readable('Suivre une rivière', [F, 'Jusqu’à la mer']);
  await at('c=garden');
  const lock =
    await page(`await go('settings', '[data-do="edit"][data-id="travel"]'); q('[data-do="edit"][data-id="travel"]').click(); await until(() => q('[data-lock]')); q('[data-lock]').click();
    await until(() => q('[data-yes]')); const t = q('[data-yes]').closest('dialog').textContent; q('[data-yes]').click(); await until(() => !q('dialog')); await settled(); return t`);
  assert.match(lock, /1 message de discussion vient avec son rêve, chiffré/);
  assert.match(lock, /messages? de discussion ser(a|ont) effacés?/);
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
  assert.ok(!Buffer.from(file, 'base64').includes('train de nuit'));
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

test('on a phone and a computer, in every language', { skip }, async () => {
  const { root } = await now();
  await root.endAccess();
  await letIn(root, true);
  await (await theirs()).say(id, 'Un mot de plus');
  for (const [w, high] of [
    [375, 667],
    [1280, 800],
  ]) {
    await size(w, high);
    for (const f of readdirSync(new URL('../locales/ui/', import.meta.url))) {
      await cookie('lang', f.replace('.json', ''));
      await dreamAt(id);
      await page("await until(() => q('.said') && q('#say'))");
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
