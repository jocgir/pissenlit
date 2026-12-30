// The garden's door where its passkey opens it and where it does not, on the page itself, in a Chrome without a window: which
// of the passkey and the passphrase comes first, what the device is asked by itself, and what this browser keeps of it.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import './keys.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden, openMine, readGardens } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie',
  KEY = 'pissenlit-ask',
  LANGS = ['de', 'en', 'es', 'fr', 'hi', 'ht', 'it', 'ja', 'ko', 'pt', 'ru', 'zh'];
let app, site, garden, face;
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
const none = { get: () => 0, set: () => {} };
const as = who => cdp('Network.setCookie', { name: 'pl_session', value: who ? `t-${who}` : 'nobody', url: site });
const authenticator = async hasPrf =>
  (
    await cdp('WebAuthn.addVirtualAuthenticator', {
      options: {
        protocol: 'ctap2',
        ctap2Version: 'ctap2_1',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        hasPrf,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    })
  ).authenticatorId;
/** False: it is asked, and says no, as when its question is cancelled. By a cookie, for the pages to come too. */
const recognises = yes =>
  yes ? cdp('Network.deleteCookies', { name: 'refuses', url: site }) : cdp('Network.setCookie', { name: 'refuses', value: '1', url: site });
/** The passkeys of the device, and the one that opens the garden of all these tests. */
const keys = async () => (await cdp('WebAuthn.getCredentials', { authenticatorId: face })).credentials.map(c => c.credentialId);
const julesKey = async () => {
  const [slot] = (await readGardens(wireOf('jules'))).mine.devices;
  return (await keys()).find(id => Buffer.from(id, 'base64').toString('base64url') === slot.id);
};
/** The finger of a phone, or the mouse of a computer. */
const phone = enabled => cdp('Emulation.setTouchEmulationEnabled', { enabled, maxTouchPoints: enabled ? 5 : 1 });
/** What is known in this browser of how it went. */
const keep = word => page(word ? `localStorage.setItem('${KEY}', '${word}')` : `localStorage.removeItem('${KEY}')`);
const DOOR = `await until(() => q('#gKey') && !q('#gKeyBox').hidden);`;
/** From the list, a touch on the garden's tile. A page loaded again each time: what is known comes from the browser only. */
const touchTile = async (then, before = '') => {
  await visit(`${site}/#`, '.tile[href="#c=garden"]');
  return page(`${before} q('.tile[href="#c=garden"]').click(); ${then}`);
};
/** Once the door is drawn, what the server says of the gardens goes through `how`. */
const later = how => `const real = window.fetch; window.fetch = async (u, o) => {
  if (!q('#gKeyBox') || !String(u).endsWith('/garden')) return real(u, o); ${how} };`;
/** The door as it is drawn: which comes first, where the focus is, how often the device was asked, and why. */
const LOOK = `return { quiet: 'quiet' in q('#gKeyBox').dataset,
  under: !!(q('#gOpen').compareDocumentPosition(q('#gKeyBox')) & Node.DOCUMENT_POSITION_FOLLOWING), focus: document.activeElement.id,
  asks, why: q('#gKeyWhy').textContent, kept: localStorage.getItem('${KEY}'), open: !!q('[data-shut]') };`;
const OPEN = `await until(() => q('[data-shut]')); return [asks, localStorage.getItem('${KEY}')];`;
const PRESENT = `await wait(300);`;
const byHand = `type('#gPass', ${JSON.stringify(PASS)}); q('#gOpen').requestSubmit(); await until(() => q('[data-shut]'));`;
const first = { quiet: true, under: true, focus: 'gPass', open: false };

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(
    ['jules', 'fanny', 'max', 'lea'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW);
    INSERT INTO partners (member_id,partner_id) VALUES ('m-jules','m-fanny');`,
  );
  site = app.base.replace('127.0.0.1', 'localhost');
  garden = await createGarden(wireOf('jules'), none, PASS, newCode());
  await startChrome(site, 't-jules');
  await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 800, deviceScaleFactor: 1, mobile: false });
  await cdp('Network.setCookie', { name: 'lang', value: 'en', url: site });
  // Counts what the device is asked.
  await cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.asks = 0; if (navigator.credentials) { const get = navigator.credentials.get.bind(navigator.credentials);
      navigator.credentials.get = async o => { window.asks++; if (!document.cookie.includes('refuses')) return get(o);
        await new Promise(r => setTimeout(r, 150)); throw new DOMException('no', 'NotAllowedError'); }; }`,
  });
  await cdp('WebAuthn.enable');
  face = await authenticator(true);
  // Turned on once, for all the tests.
  await visit(`${site}/#garden&step=device-add`, '#gOpen');
  const made = await page(`${byHand} await until(() => q('#gPresent')); type('#gNow', ${JSON.stringify(PASS)}); q('#gPresent .btn').click();
    await until(() => q('#gDeviceName')); q('#gDevice .btn').click(); await until(() => q('[data-device]')); return localStorage.getItem('${KEY}')`);
  assert.equal(made, 'yes', 'made here, and it gave its secret');
});
after(async () => {
  await stopChrome();
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  await recognises(true);
  await phone(false);
  await as('jules');
  await visit(`${site}/#settings`, '#cats');
  await keep(null);
});

test('nothing known, on a computer: nothing is asked, the passphrase has the focus, and the passkey is a link under it', {
  skip,
}, async () => {
  const r = await touchTile(`${DOOR} ${PRESENT} ${LOOK}`);
  assert.deepEqual(r, { ...first, asks: 0, why: '', kept: null });
  // By the link, it opens; from then on the device is asked by itself.
  assert.deepEqual(await page(`q('#gKey').click(); ${OPEN}`), [1, 'yes']);
  assert.deepEqual(await touchTile(OPEN), [1, 'yes']);
  // Opened by hand says nothing of the passkey.
  await visit(`${site}/#settings`, '#cats');
  await keep(null);
  assert.deepEqual(await touchTile(`${DOOR} ${byHand} ${OPEN}`), [0, null]);
});

test('nothing known, on a phone: the device is asked at once, and it opens', { skip }, async () => {
  await phone(true);
  assert.equal(await page(`return matchMedia('(pointer: coarse)').matches`), true);
  assert.deepEqual(await touchTile(OPEN), [1, 'yes']);
  // Closed by its padlock: the button is first, nothing is asked, and no keyboard comes up.
  const r = await page(`await until(() => q('#gNotes, .list')); q('[data-shut]').click(); ${DOOR} ${PRESENT} ${LOOK}`);
  assert.deepEqual([r.quiet, r.under, r.asks, r.why], [false, false, 1, '']);
  assert.notEqual(r.focus, 'gPass');
});

test('cancelled: what is typed stays, the passphrase takes the lead with the focus, and it is not asked again', { skip }, async () => {
  await visit(`${site}/#settings`, '#cats');
  await keep('yes');
  await recognises(false);
  // Something was typed while the device was asking; told once, by the form alone.
  const r = await touchTile(`await until(() => q('#gPass')); const field = q('#gPass'), said = [];
    new MutationObserver(() => said.push(q('#gKeyWhy').textContent)).observe(q('#gKeyWhy'), { childList: true }); field.value = 'quatre';
    await until(() => 'quiet' in q('#gKeyBox').dataset); ${PRESENT}
    window.told = [field === q('#gPass'), field.value, said.length, q('#gKeyWhy').getAttribute('aria-live'), q('#toast').classList.contains('on'), q('#gKey').disabled]; ${LOOK}`);
  assert.deepEqual({ ...r, why: !!r.why }, { ...first, asks: 1, why: true, kept: 'no' });
  assert.deepEqual(await page('return told'), [true, 'quatre', 1, 'polite', false, false]);
  for (const on of [false, true]) {
    await phone(on);
    const again = await touchTile(`${DOOR} ${PRESENT} ${LOOK}`);
    assert.deepEqual(again, { ...first, asks: 0, why: r.why, kept: 'no' }, on ? 'on a phone too' : 'after a reload');
  }
  await phone(false);
  // Asked by the link and refused again: said by the message only, and the focus is back in the field.
  const twice = await page(`q('#gKey').focus(); q('#gKey').click(); await until(() => q('#toast').textContent && !q('#gKey').disabled);
    return [document.activeElement.id, q('#gKeyWhy').getAttribute('aria-live'), asks]`);
  assert.deepEqual(twice, ['gPass', 'off', 1]);
  // It works after all: by itself again.
  await recognises(true);
  assert.deepEqual(await page(`q('#gKey').click(); ${OPEN}`), [2, 'yes']);
  assert.deepEqual(await touchTile(OPEN), [1, 'yes']);
});

test('no network, or no answer from the server: nothing is known of the passkey', { skip }, async () => {
  for (const word of [null, 'yes', 'no']) {
    await visit(`${site}/#settings`, '#cats');
    await keep(word);
    const r = await touchTile(
      `${DOOR} if (${word !== 'yes'}) q('#gKey').click(); await until(() => q('#toast').textContent); return [asks, localStorage.getItem('${KEY}'), 'quiet' in q('#gKeyBox').dataset]`,
      later("throw new TypeError('Failed to fetch');"),
    );
    assert.deepEqual(r, [1, word, word !== 'yes']);
  }
});

test('a passkey turned off elsewhere while the door waits: the passphrase takes the lead', { skip }, async () => {
  await keep('yes');
  const r = await touchTile(
    `await until(() => q('#toast').textContent && !q('#gKey').disabled); ${LOOK}`,
    later('const r = await real(u, o), v = await r.json(); v.mine.devices = []; return new Response(JSON.stringify(v));'),
  );
  assert.deepEqual({ ...r, why: !!r.why }, { ...first, asks: 1, why: true, kept: 'no' });
});

test('over a form: the same door, and the same words', { skip }, async () => {
  const pick = `await go('new&c=joy', '#why'); const m = q('#category'); m.value = 'garden'; for (const e of ['input', 'change']) m.dispatchEvent(new Event(e, { bubbles: true })); await until(() => q('dialog #gPass'));`;
  assert.deepEqual(await page(`${pick} ${DOOR} ${PRESENT} ${LOOK}`), { ...first, asks: 0, why: '', kept: null });
  // Where it is about to ask, no field has the focus; cancelled, it does, and why is said there: the dialog covers the messages.
  await recognises(false);
  await keep('yes');
  await visit(`${site}/#settings`, '#cats');
  const r = await page(
    `${pick} const at = document.activeElement.id; await until(() => 'quiet' in q('#gKeyBox').dataset); ${PRESENT} window.at = [at, !!q('dialog #gKeyWhy')]; ${LOOK}`,
  );
  assert.deepEqual({ ...r, why: !!r.why }, { ...first, asks: 1, why: true, kept: 'no' });
  assert.deepEqual(await page('return at'), ['', true]);
  assert.equal(
    await page(`q('#gKey').click(); await until(() => asks === 2 && !q('#gKey').disabled); return q('#gKeyWhy').getAttribute('aria-live')`),
    'polite',
  );
});

test('one word is kept, which says nothing of the garden; signed out, here or elsewhere, it is forgotten', { skip }, async () => {
  assert.deepEqual(await touchTile(`${DOOR} q('#gKey').click(); ${OPEN}`), [1, 'yes']);
  const [slot] = (await readGardens(wireOf('jules'))).mine.devices,
    all = await page('return JSON.stringify({ ...localStorage })');
  assert.ok(!all.includes(slot.id) && !all.includes(slot.wrap));
  // Another app of the series signed out: the page finds nobody.
  await as(null);
  await visit(`${site}/#settings`, '#signinForm');
  assert.equal(await page(`return localStorage.getItem('${KEY}')`), null);
  await as('max');
  await visit(`${site}/#settings`, '#cats');
  await keep('no');
  await page(`q('[data-signout]').click(); await until(() => localStorage.getItem('${KEY}') === null)`);
});

test('a browser that keeps nothing: the door opens all the same, and what is known lasts as long as the page', { skip }, async () => {
  const { identifier } = await cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('no', 'SecurityError'); } });`,
  });
  try {
    await recognises(false);
    const r =
      await touchTile(`${DOOR} q('#gKey').click(); await until(() => q('#gKeyWhy').textContent && !q('#gKey').disabled); const no = asks;
      await go('', '.tiles'); q('.tile[href="#c=garden"]').click(); ${DOOR} ${PRESENT}
      const again = [asks, !!q('#gKeyWhy').textContent, document.activeElement.id]; ${byHand} return [no, again]`);
    assert.deepEqual(r, [1, [1, true, 'gPass']]);
  } finally {
    await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  }
});

test('a guest whose passkey is the only way in: its button first, and asked by itself, whatever is known', { skip }, async () => {
  const code = (await garden.invite({ member: 'm-fanny' })).replaceAll('-', '');
  await as('fanny');
  await visit(`${site}/#i=${garden.id}.${code}`, '#gWithKey');
  await page(`q('#gWithKey').click(); await until(() => q('[data-shut]'))`);
  for (const word of [null, 'no']) {
    await visit(`${site}/#shared`, 'main');
    await keep(word);
    await visit(`${site}/#shared`, `a[href="#g=${garden.id}"]`);
    assert.deepEqual(await page(`q('a[href="#g=${garden.id}"]').click(); ${OPEN}`), [1, 'yes']);
  }
  await recognises(false);
  const r =
    await page(`q('[data-shut]').click(); ${DOOR} q('#toast').textContent = ''; q('#gKey').click(); await until(() => q('#toast').textContent);
    return [q('#gKey').className, !!q('#gPass'), !!q('#gKeyWhy'), localStorage.getItem('${KEY}')]`);
  assert.deepEqual(r, ['btn', false, false, 'yes'], 'its refusal says nothing of the other gardens');
});

test('the door in every language, light and dark, on a phone: whole, and its link large enough for a finger', { skip }, async () => {
  try {
    for (const lang of LANGS) {
      await cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
      for (const word of ['no', 'cannot']) {
        const dark = word === 'cannot';
        await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
        await visit(`${site}/#settings`, '#cats');
        await keep(word);
        await visit(`${site}/#c=garden`, '#gKey');
        const r =
          await page(`${DOOR} const b = q('#gKey').getBoundingClientRect(), ids = [...document.querySelectorAll('[id]')].map(e => e.id);
          return { tall: b.height >= 44, in: b.right <= innerWidth, why: q('#gKeyWhy').textContent.length > 10, wide: document.documentElement.scrollWidth <= innerWidth, twice: ids.filter((x, i) => ids.indexOf(x) !== i) }`);
        assert.deepEqual(r, { tall: true, in: true, why: true, wide: true, twice: [] }, lang);
        if (process.env.SHOTS && /^(fr|de)$/.test(lang))
          writeFileSync(`${process.env.SHOTS}/door-${lang}-${word}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
      }
    }
  } finally {
    await cdp('Emulation.setEmulatedMedia', { features: [] });
    await cdp('Network.setCookie', { name: 'lang', value: 'en', url: site });
  }
});

/** The device's answers, each secret given in another shape: `how` makes it from its bytes. */
const shaped = (how, on = 'get') => `{ const real = navigator.credentials.${on}.bind(navigator.credentials);
  navigator.credentials.${on} = async o => { const c = await real(o), was = c.getClientExtensionResults(), bytes = [...new Uint8Array(was.prf.results.first)];
    const first = (${how})(bytes); window.given = first; c.getClientExtensionResults = () => ({ prf: { ...was.prf, results: { first } } }); return c; }; }`;

test('a secret given as a list of numbers, or from another window: it opens, and nothing of it is left there', { skip }, async () => {
  for (const how of [
    'b => b',
    'b => Object.freeze(b)',
    'b => new DataView(Uint8Array.from([9, ...b, 9]).buffer, 1, 32)',
    "b => { const f = document.body.appendChild(document.createElement('iframe')).contentWindow; return f.Uint8Array.from(b).buffer; }",
  ]) {
    await visit(`${site}/#settings`, '#cats');
    await keep(null);
    assert.deepEqual(await touchTile(`${DOOR} ${shaped(how)} q('#gKey').click(); ${OPEN}`), [1, 'yes'], how);
    if (how === 'b => b') assert.deepEqual(await page('return given'), Array(32).fill(0));
  }
});

test('a list that is not 32 bytes is no secret: neither filled in, nor cut, nor read as something else', { skip }, async () => {
  for (const how of [
    'b => b.slice(1)',
    'b => [...b, 0]',
    'b => [256, ...b.slice(1)]',
    'b => [-1, ...b.slice(1)]',
    'b => [1.5, ...b.slice(1)]',
    'b => b.map(String)',
    'b => { delete b[3]; return b; }',
    'b => ({ ...b, length: 32 })',
    "b => 'x'.repeat(32)",
    'b => Uint8Array.from(b.slice(1)).buffer',
  ]) {
    await visit(`${site}/#settings`, '#cats');
    await keep(null);
    const r = await touchTile(
      `${DOOR} ${shaped(how)} q('#gKey').click(); await until(() => q('#toast').textContent && !q('#gKey').disabled); ${LOOK}`,
    );
    assert.deepEqual([r.kept, r.open], ['cannot', false], how);
  }
});

test('a passkey made where the secret comes as a list: turned on at once, and it opens', { skip }, async () => {
  const hers = await createGarden(wireOf('fanny'), none, PASS, newCode());
  await as('fanny');
  await visit(`${site}/#garden&step=device-add`, '#gOpen');
  await page(`${shaped('b => b', 'create')} ${byHand} await until(() => q('#gPresent')); type('#gNow', ${JSON.stringify(PASS)}); q('#gPresent .btn').click();
    await until(() => q('#gDeviceName')); q('#gDevice .btn').click(); await until(() => q('[data-device]'))`);
  assert.equal(await page('return asks'), 0, 'no second question');
  assert.deepEqual(await touchTile(OPEN), [1, 'yes']);
  assert.equal((await readGardens(wireOf('fanny'))).mine.id, hers.id);
});

/**
 * A device that answers when the test says so, and that never listens to the page, as some password managers do: `no()`, or
 * `give()` the true answer, its secret as a list to see what becomes of it. `signals`: those of its questions.
 */
const held = `{ const real = navigator.credentials.get.bind(navigator.credentials); window.signals = [];
  navigator.credentials.get = o => { signals.push(o.signal); return new Promise((ok, no) => { window.no = (name = 'NotAllowedError') => no(new DOMException('no', name));
    window.give = async () => { const c = await real({ publicKey: o.publicKey }), was = c.getClientExtensionResults(), first = [...new Uint8Array(was.prf.results.first)];
      window.given = first; c.getClientExtensionResults = () => ({ prf: { results: { first } } }); ok(c); await wait(300); }; }); }; }`;
const ASKED = `await until(() => window.signals?.length);`;
const STATE = `return [localStorage.getItem('${KEY}'), 'quiet' in q('#gKeyBox').dataset, q('#gKey').disabled];`;

test('a refusal that nobody made counts for nothing: the screen locked, or the question ended by the browser', { skip }, async () => {
  await keep('yes');
  const seen = yes =>
    `Object.defineProperty(document, 'hidden', { value: ${!yes}, configurable: true }); document.dispatchEvent(new Event('visibilitychange'));`;
  assert.deepEqual(await touchTile(`${ASKED} ${seen(false)} no(); await wait(100); ${seen(true)} ${STATE}`, held), ['yes', false, false]);
  // Out of sight for a moment only.
  assert.deepEqual(await touchTile(`${ASKED} ${seen(false)} ${seen(true)} no(); await wait(100); ${STATE}`, held), ['yes', false, false]);
  assert.deepEqual(await touchTile(`${ASKED} no('AbortError'); await wait(100); ${STATE}`, held), ['yes', false, false]);
  // In sight all along, it is one.
  assert.deepEqual(await touchTile(`${ASKED} no(); await wait(100); ${STATE}`, held), ['no', true, false]);
});

test('the question is taken back once the page, the door or the dialog is left, and a late secret is wiped', { skip }, async () => {
  const late = `const was = signals[0].aborted; await give(); return [was, given.every(n => n === 0), !!q('[data-shut]'), localStorage.getItem('${KEY}')];`;
  await keep('yes');
  assert.deepEqual(await touchTile(`${ASKED} await go('settings', '#cats'); ${late}`, held), [true, true, false, 'yes']);
  assert.deepEqual(await touchTile(`${ASKED} q('#gForgot').click(); ${late}`, held), [true, true, false, 'yes']);
  await visit(`${site}/#new&c=joy`, '#category');
  assert.deepEqual(
    await page(`${held} const m = q('#category'); m.value = 'garden'; for (const e of ['input', 'change']) m.dispatchEvent(new Event(e, { bubbles: true }));
      ${ASKED} q('dialog [data-no]').click(); await until(() => !q('dialog')); ${late}`),
    [true, true, false, 'yes'],
  );
  // Opened by the passphrase meanwhile: it stays the one that is open, and nothing is said.
  assert.deepEqual(await touchTile(`${ASKED} ${byHand} ${late}`, held), [true, true, true, 'yes']);
  assert.equal(await page(`return q('#toast').classList.contains('on')`), false);
  // Refused once left: nothing either.
  assert.deepEqual(
    await touchTile(`${ASKED} await go('settings', '#cats'); no(); await wait(100); return localStorage.getItem('${KEY}')`, held),
    'yes',
  );
});

test('one question at a time: the door drawn again takes back the first one', { skip }, async () => {
  await keep('yes');
  const r = await touchTile(
    `${ASKED} const first = q('#gKeyBox'); dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })); await until(() => q('#gKeyBox') && q('#gKeyBox') !== first && !q('#gKeyBox').hidden);
      if (signals.length < 2) q('#gKey').click(); await until(() => signals.length === 2); return signals.map(x => x.aborted)`,
    held,
  );
  assert.deepEqual(r, [true, false]);
});

test('taken back for good in the browser itself: the device can be asked again at once', { skip }, async () => {
  const touches = enabled => cdp('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId: face, enabled });
  await keep('yes');
  await touches(false);
  try {
    await touchTile(`await until(() => asks === 1); await wait(100); ${byHand} q('[data-shut]').click(); ${DOOR}`);
  } finally {
    await touches(true);
  }
  assert.deepEqual(await page(`q('#gKey').click(); ${OPEN}`), [2, 'yes']);
});

test('the end of the making of a passkey is not taken back when the page is left', { skip }, async () => {
  await visit(`${site}/#garden&step=device-add`, '#gOpen');
  const r =
    await page(`${byHand} await until(() => q('#gPresent')); type('#gNow', ${JSON.stringify(PASS)}); q('#gPresent .btn').click(); await until(() => q('#gDeviceName'));
    navigator.credentials.create = async () => ({ rawId: new Uint8Array(16).buffer, response: { getAuthenticatorData: () => new Uint8Array(37).buffer }, getClientExtensionResults: () => ({ prf: { enabled: true } }) });
    ${held} q('#gDevice .btn').click(); ${ASKED} await go('settings', '#cats'); const left = signals[0].aborted; no(); await wait(100); return left`);
  assert.equal(r, false);
});

test('a true secret from an answer that verified nobody opens nothing', { skip }, async () => {
  const unverified = `{ const real = navigator.credentials.get.bind(navigator.credentials); navigator.credentials.get = async o => { const c = await real(o), data = new Uint8Array(c.response.authenticatorData).slice();
    window.flags = data[32]; data[32] &= ~4; return { rawId: c.rawId, response: { authenticatorData: data.buffer, userHandle: c.response.userHandle }, getClientExtensionResults: () => c.getClientExtensionResults() }; }; }`;
  const r = await touchTile(
    `${DOOR} ${unverified} q('#gKey').click(); await until(() => q('#toast').textContent && !q('#gKey').disabled); window.was = flags & 4; ${LOOK}`,
  );
  assert.deepEqual([r.kept, r.open, await page('return was')], ['cannot', false, 4]);
});

test('an answer that comes once signed out, or an account that changed: nothing is known for the next one', { skip }, async () => {
  await createGarden(wireOf('lea'), none, PASS, newCode());
  // Chrome's device holds three passkeys: those of the tests before make room.
  for (const c of await keys())
    if (c !== (await julesKey())) await cdp('WebAuthn.removeCredential', { authenticatorId: face, credentialId: c });
  await as('lea');
  await visit(`${site}/#garden&step=device-add`, '#gOpen');
  const r =
    await page(`${byHand} await until(() => q('#gPresent')); type('#gNow', ${JSON.stringify(PASS)}); q('#gPresent .btn').click(); await until(() => q('#gDeviceName'));
    const real = navigator.credentials.create.bind(navigator.credentials); let answer; const wait1 = new Promise(r => (answer = r)); window.made = false;
    navigator.credentials.create = async o => { const c = await real(o); made = true; await wait1; return c; };
    q('#gDevice .btn').click(); await until(() => made); q('[data-signout]').click(); await until(() => q('a[href^="#signin"]')); await settled(); answer(); await wait(300); return localStorage.getItem('${KEY}')`);
  assert.equal(r, null);
  // Someone else since, on a page that was not loaded again: seen when the session is next read.
  await as('jules');
  await visit(`${site}/#manage=PG`, '#gm-name');
  await keep('no');
  const read =
    email => `{ const real = window.fetch; window.fetch = async (u, o) => { const r = await real(u, o); if (!String(u).endsWith('/session')) return r;
      window.reads = (window.reads ?? 0) + 1; return new Response(JSON.stringify({ ...(await r.json()), email: '${email}' })); }; }
    type('#gm-name', 'Famille Tremblay '); q('[data-gm=rename]').requestSubmit(); await settled(); await go('', '.tiles'); await until(() => window.reads); return localStorage.getItem('${KEY}')`;
  assert.equal(await page(read('jules@exemple.test')), 'no', 'the same one');
  await visit(`${site}/#manage=PG`, '#gm-name');
  assert.equal(await page(read('fanny@exemple.test')), null);
  assert.ok(!(await page('return JSON.stringify({ ...localStorage })')).includes('exemple'));
});

// The last one: it takes the device's passkey elsewhere.
test('a browser that has the passkey, but not its secret: asked once at most, then never again by itself', { skip }, async () => {
  const id = await julesKey(),
    key = (await cdp('WebAuthn.getCredentials', { authenticatorId: face })).credentials.find(c => c.credentialId === id);
  await cdp('WebAuthn.removeVirtualAuthenticator', { authenticatorId: face });
  face = await authenticator(false);
  const { credentialId, isResidentCredential, rpId, privateKey, userHandle, signCount } = key;
  await cdp('WebAuthn.addCredential', {
    authenticatorId: face,
    credential: { credentialId, isResidentCredential, rpId, privateKey, userHandle, signCount },
  });
  // As it was on a computer before: asked by itself.
  await keep('yes');
  const r = await touchTile(`await until(() => q('#gKeyBox') && 'quiet' in q('#gKeyBox').dataset); ${PRESENT} ${LOOK}`);
  assert.deepEqual({ ...r, why: /unlock/.test(r.why) }, { ...first, asks: 1, why: true, kept: 'cannot' });
  for (const on of [false, true]) {
    await phone(on);
    assert.deepEqual(await touchTile(`${DOOR} ${PRESENT} ${LOOK}`), { ...r, asks: 0 });
  }
  // The passphrase, in one go.
  assert.deepEqual(await page(`${byHand} ${OPEN}`), [0, 'cannot']);
  assert.ok(await openMine(wireOf('jules'), none, (await readGardens(wireOf('jules'))).mine, { passphrase: PASS }));
});
