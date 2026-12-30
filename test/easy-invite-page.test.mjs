// Opening a locked category to someone by a link, on the page itself, in a Chrome without a window: the owner's link, what
// becomes of it in the address, the browser and the network, and each way to accept. Run: npm test
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import './keys.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { acceptInvite, createGarden, guestKey, openInvite, openTheirs, readGardens } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie',
  FANNY = 'la rivière est douce en juin',
  HERS = 'un sentier dans la brume du matin',
  LANGS = ['de', 'en', 'es', 'fr', 'hi', 'ht', 'it', 'ja', 'ko', 'pt', 'ru', 'zh'];
let app, site, g, hers;
const wire = who => {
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
const J = wire('jules'),
  F = wire('fanny');
const none = { get: () => 0, set: () => {} };
const content = title => ({ title, text: 'Pieds nus.', since: UNKNOWN, status: 'someday', created: '2026-01-02T03:04:05.000Z' });
const as = who => cdp('Network.setCookie', { name: 'pl_session', value: who ? `t-${who}` : 'nobody', url: site });
const view = async () => (await readGardens(F)).others[0];
const faceId = async (options = {}) => {
  await cdp('WebAuthn.enable');
  const { authenticatorId } = await cdp('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      hasPrf: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
      ...options,
    },
  });
  return {
    keys: async () => (await cdp('WebAuthn.getCredentials', { authenticatorId })).credentials,
    set: yes => cdp('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: yes }),
    gone: () => cdp('WebAuthn.removeVirtualAuthenticator', { authenticatorId }),
  };
};
/** The code of a new invitation, without its dashes, and its link. */
const invite = async () => {
  const code = (await g.invite({ member: 'm-fanny' })).replaceAll('-', '');
  return { code, link: `${site}/#i=${g.id}.${code}` };
};
const enter = pass => `await until(() => q('#gPass')); type('#gPass', ${JSON.stringify(pass)}); q('#gOpen .btn').click(); `;
/** No two elements have the same id, and nothing goes out of a phone's screen. */
const sound = `const ids = [...document.querySelectorAll('[id]')].map(e => e.id), twice = ids.filter((x, i) => ids.indexOf(x) !== i);
  const out = [...document.querySelectorAll('main *')].filter(e => e.checkVisibility() && e.getBoundingClientRect().right > innerWidth + 1).map(e => e.outerHTML.slice(0, 120));
  return { twice, out, wide: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth) };`;
const isSound = async what => assert.deepEqual(await page(sound), { twice: [], out: [], wide: 0 }, what);
const READS = `await until(() => entry('Danser sous la pluie')); `;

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
  await startChrome(site, 't-fanny');
  await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 800, deviceScaleFactor: 1, mobile: false });
});
after(async () => {
  await stopChrome();
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  // Nothing of the test before still asks for anything.
  await cdp('Page.navigate', { url: 'about:blank' });
  app.sql('DB', 'PRAGMA foreign_keys=ON; DELETE FROM dream_garden_keys; DELETE FROM dream_garden_guests; DELETE FROM dream_gardens;');
  app.sql('PL', 'DELETE FROM throttle');
  g = await createGarden(J, none, PASS, newCode());
  await g.save(null, 0, content('Danser sous la pluie'), []);
  hers = null;
  await as('fanny');
});
const herGarden = async () => {
  hers = await createGarden(F, none, HERS, newCode());
  await hers.save(null, 0, content('Siffler avec les merles'), []);
};
const acceptedBy = async way => {
  const { code } = await invite(),
    v = await view();
  await guestKey(F, none, v, await openInvite(v, code), way, code);
};

test('the owner is given a link and its QR code, on this page only; the code to type is folded', { skip }, async () => {
  await as('jules');
  await visit(`${site}/#garden&step=guest`, '#gOpen');
  await page(`${enter(PASS)} await until(() => q('#gGuest summary'))`);
  await isSound('without a guest');
  const r = await page(`window.confirm = () => true; window.shared = []; navigator.share = async x => void shared.push(x);
    q('[data-partner]').click(); await until(() => q('.qr'));
    const code = q('.gcode').textContent; q('#gShare').click(); await wait(50);
    return { code, shown: q('.gcode').checkVisibility(), shared, size: q('.qr').getBoundingClientRect().width, kept: JSON.stringify([{ ...localStorage }, { ...sessionStorage }]) }`);
  assert.equal(r.shown, false, 'the code is folded');
  assert.equal(r.shared.length, 1);
  assert.equal(r.shared[0].url, `${site}/#i=${g.id}.${r.code.replaceAll('-', '')}`);
  assert.doesNotMatch(r.shared[0].text, /Fanny|Jules|Jardin|@/, 'neither a name nor the category goes with the link');
  assert.ok(r.size >= 200, `${r.size}`);
  assert.ok(!r.kept.includes(r.code.slice(0, 9)));
  await isSound('the link');
  // Its page once someone is invited, then once they accepted.
  await page(`q('#gGiven').click(); await until(() => q('#gInviteAgain'))`);
  await isSound('with a guest');
  assert.equal(await page(`q('[data-shut]').click(); await until(() => !q('.qr')); return document.body.innerHTML.includes('i=')`), false);
});

test('the link: out of the address and of the history before anything is asked, and in nothing that is sent', { skip }, async () => {
  const { code, link } = await invite(),
    sent = [];
  const { identifier } = await cdp('Page.addScriptToEvaluateOnNewDocument', {
    source: `{ const real = window.fetch; window.firsts = []; window.fetch = (u, o) => { firsts.push([String(u), JSON.stringify(o ?? {}), location.href]); return real(u, o); }; }`,
  });
  const face = await faceId();
  try {
    await visit(link, '#gWithKey');
    const r = await page(`return { at: location.href, firsts, title: document.title, page: document.documentElement.outerHTML,
      kept: JSON.stringify([{ ...localStorage }, { ...sessionStorage }]), dbs: (await indexedDB.databases()).length }`);
    assert.equal(r.at, `${site}/#invite`);
    assert.ok(r.firsts.length, 'something was asked');
    sent.push(...r.firsts.flat());
    for (const x of [...sent, r.title, r.page, r.kept]) assert.ok(!x.includes(code) && !x.includes(code.slice(0, 12)), x.slice(0, 300));
    assert.equal(r.dbs, 0, 'signed in, nothing is written down');
    // Its addresses: until the page has loaded, Chrome also notes for itself what was typed (`userTypedURL`), out of our reach.
    const history = async () => (await cdp('Page.getNavigationHistory')).entries.map(e => e.url).join(' ');
    assert.ok(!(await history()).includes(code), await history());
    // Pasted in a page already open, the same.
    await page(
      `location.hash = 'settings'; await until(() => q('#cats')); location.hash = ${JSON.stringify(link.split('#')[1])}; await until(() => q('#gWithKey'))`,
    );
    assert.ok(!(await history()).includes(code));
    // Left, it is forgotten.
    await page(`location.hash = 'settings'; await until(() => q('#cats')); location.hash = 'invite'; await until(() => q('#gStop'))`);
  } finally {
    await face.gone();
    await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  }
});

test('signing in first: kept encrypted, under a key that cannot be read, then erased', { skip }, async () => {
  const { code, link } = await invite();
  await as('');
  await visit(link, '#signinForm input');
  const r =
    await page(`const [x] = Object.keys(sessionStorage).filter(k => k.includes('invite')), kept = JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
    const db = await new Promise(r => { const o = indexedDB.open('pissenlit-invite'); o.onsuccess = () => r(o.result); }), key = await new Promise(r => { const o = db.transaction('key').objectStore('key').get('key'); o.onsuccess = () => r(o.result); }); db.close();
    const plain = String.fromCharCode(...JSON.parse(sessionStorage.getItem(x)).data);
    return { x, kept, plain, at: location.hash, out: key.extractable, read: await crypto.subtle.exportKey('raw', key).then(() => true, () => false) }`);
  assert.equal(r.at, '#signin&back=invite');
  assert.ok(r.x && !r.kept.includes(code) && !r.plain.includes(code));
  assert.deepEqual([r.out, r.read], [false, false]);
  // Signed in, on a page loaded again.
  await as('fanny');
  await visit(`${site}/#invite`, '#gWays');
  const after = await page(
    `q('#gLater').click(); await wait(200); return [Object.keys(sessionStorage), (await indexedDB.databases()).map(d => d.name)]`,
  );
  assert.deepEqual(after, [[], []]);
  // Too late, it is asked for again.
  await as('');
  await visit((await invite()).link, '#signinForm input');
  await page(
    `const k = sessionStorage.getItem('pissenlit-invite'); sessionStorage.setItem('pissenlit-invite', JSON.stringify({ ...JSON.parse(k), at: Date.now() - 3600001 }))`,
  );
  await as('fanny');
  await visit(`${site}/#invite`, '#gStop');
  assert.deepEqual(await page(`await wait(200); return Object.keys(sessionStorage)`), []);
});

test('another account: said without whose invitation it is, and it goes on with the right one', { skip }, async () => {
  const { link, code } = await invite();
  await as('max');
  await visit(link, '#gOther');
  const text = await page(`return document.body.innerText`);
  assert.match(text, /max@exemple\.test/);
  assert.ok(!/Jules|Fanny|Tremblay/.test(text), text);
  // Signed out by the button; the session of the test's database goes with it.
  await page(`q('#gOther').click(); await until(() => q('#signinForm input'))`);
  const r = await page(
    `await until(() => sessionStorage.getItem('pissenlit-invite')); return [location.hash, JSON.stringify({ ...sessionStorage })]`,
  );
  assert.equal(r[0], '#signin&back=invite');
  assert.ok(!r[1].includes(code));
  await as('fanny');
  await visit(`${site}/#invite`, '#gWays');
});

test('a link replaced by a newer one, used or expired: each is said', { skip }, async () => {
  const old = await invite(),
    last = await invite();
  await visit(old.link, '#gStop');
  assert.match(await page(`return q('#gStop').innerText`), /Jules/);
  app.sql('DB', "UPDATE dream_garden_guests SET expires='2020-01-01T00:00:00.000Z'");
  await visit(last.link, '#gOther');
  const again = await invite();
  await acceptInvite(F, none, await view(), again.code, FANNY);
  // Used: straight to the door it opened.
  await visit(again.link, '#gOpen');
  assert.equal(await page(`return location.hash`), `#g=${g.id}`);
  await visit(`${site}/#i=broken`, '#gStop');
});

test('without a garden: Face ID is enough, under a name that says whose garden it is and nothing more', { skip }, async () => {
  const face = await faceId();
  try {
    await visit((await invite()).link, '#gWithKey');
    await isSound('to accept');
    assert.equal(await page(`return q('#gNew').checkVisibility()`), false, 'the passphrase is folded');
    const r = await page(`q('#gWithKey').click(); ${READS} const at = location.hash; q('[data-shut]').click();
      await until(() => q('#gKey') && !q('#gKeyBox').hidden); const pass = !!q('#gPass'); q('#gKey').click(); ${READS} return { at, pass, add: !!q('a[href^="#new"]') }`);
    assert.deepEqual(r, { at: `#g=${g.id}`, pass: false, add: false });
    const [key] = await face.keys();
    assert.equal(key.userName, 'Pissenlit – Garden · Jules');
    assert.doesNotMatch(key.userName, /\d:\d\d|exemple|Danser/);
    const v = await view();
    assert.deepEqual([v.pass, v.mine, v.devices.length], [null, null, 1]);
    // Their page: a passphrase is added with the passkey, and the last way in is not taken out without a word.
    await page(`location.hash = 'garden=${g.id}&step=device'; await until(() => q('[data-device]'))`);
    await isSound('keys, by a passkey');
    const asked = await page(
      `let said = ''; window.confirm = x => { said = x; return false; }; q('[data-device]').click(); await wait(50); return said`,
    );
    assert.match(asked, /invitation/i);
    await page(
      `await go('garden=${g.id}&step=pass', '#gChange'); type('#gNew', ${JSON.stringify(FANNY)}); type('#gAgain', ${JSON.stringify(FANNY)}); q('#gChange .btn').click(); await until(() => q('.choices')); await go('garden=${g.id}&step=pass', '#gPresent')`,
    );
    assert.equal((await openTheirs(F, none, await view(), FANNY)).entries.size, 1);
    await isSound('keys, by both');
  } finally {
    await face.gone();
  }
});

test('the device wants a second answer, or refuses: said, and nothing half accepted', { skip }, async () => {
  const face = await faceId();
  try {
    await visit((await invite()).link, '#gWithKey');
    const r =
      await page(`const create = navigator.credentials.create.bind(navigator.credentials), get = navigator.credentials.get.bind(navigator.credentials);
      navigator.credentials.create = async () => { throw new DOMException('no', 'NotAllowedError'); }; q('#toast').textContent = '';
      q('#gWithKey').click(); await until(() => q('#toast').textContent && !q('#gWithKey').disabled); const no = !!q('#gAccept');
      navigator.credentials.create = async o => { const c = await create(o); c.getClientExtensionResults = () => ({ prf: { enabled: true } }); return c; };
      let n = 0; navigator.credentials.get = async o => { if (!n++) throw new DOMException('no', 'NotAllowedError'); return get(o); };
      q('#gWithKey').click(); await until(() => !q('#gAccept')); return no`);
    assert.equal(r, true);
    assert.ok((await view()).invite, 'not yet');
    await page(`await until(() => !q('#gWithKey').disabled); q('#gWithKey').click(); ${READS}`);
    assert.equal((await view()).devices.length, 1);
  } finally {
    await face.gone();
  }
});

test('without a garden nor such a device: a passphrase, kept apart from the account’s', { skip }, async () => {
  await visit((await invite()).link, '#gAccept');
  await isSound('by a passphrase');
  const r =
    await page(`const f = [...q('#gAccept').querySelectorAll('input:not([type=checkbox])')].map(i => [i.name, i.autocomplete, i.name ? i.value : '']);
    const key = !!q('#gWithKey'); type('#gNew', ${JSON.stringify(FANNY)}); type('#gAgain', 'x'); q('#gAccept .btn').click(); await until(() => q('#toast').classList.contains('on')); const still = !!q('#gAccept');
    type('#gAgain', ${JSON.stringify(FANNY)}); await until(() => !q('#gAccept .btn').disabled); q('#gAccept .btn').click(); ${READS} return { f, key, still }`);
  assert.deepEqual([r.key, r.still], [false, true]);
  assert.match(r.f[0][2], /Jules/, 'the name it is kept under');
  assert.deepEqual(
    r.f.map(x => x.slice(0, 2)),
    [
      ['username', 'username'],
      ['', 'new-password'],
      ['', 'new-password'],
    ],
  );
});

test('the code typed, or the link pasted: folded, and no password manager keeps it', { skip }, async () => {
  const { code, link } = await invite();
  await visit(`${site}/#g=${g.id}`, '#gTyped');
  await isSound('typed');
  const r =
    await page(`const i = q('#gCode'), f = [i.checkVisibility(), i.autocomplete, 'opIgnore' in i.dataset || i.hasAttribute('data-1p-ignore'), i.form.querySelectorAll('input').length];
    q('#gTypedBox summary').click(); type('#gCode', '${'0'.repeat(28)}'); q('#gTyped .btn').click(); await until(() => q('#toast').classList.contains('on')); await until(() => !q('#gTyped .btn').disabled);
    type('#gCode', '${code.toLowerCase()}'); q('#gTyped .btn').click(); await until(() => q('#gWays')); return f`);
  assert.deepEqual(r, [false, 'off', true, 1]);
  await visit(`${site}/#g=${g.id}`, '#gTyped');
  await page(
    `q('#gTypedBox summary').click(); type('#gCode', ${JSON.stringify(link)}); q('#gTyped .btn').click(); await until(() => q('#gWays'))`,
  );
});

test('the code to type comes with its way, in every language: followed to the letter, it leads to the invitation', { skip }, async () => {
  try {
    for (const lang of LANGS) {
      await cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
      await as('jules');
      await visit(`${site}/#garden&step=guest`, '#gOpen');
      const [code, way, folded] = await page(`window.confirm = () => true; ${enter(PASS)}
        await tap(':is([data-partner], #gInviteAgain)'); await until(() => q('.gcode')); const folded = !q('#gWhere').checkVisibility();
        q('details:has(.gcode) summary').click(); await until(() => q('#gWhere').checkVisibility()); q('#gWhere').scrollIntoView({ block: 'center' });
        return [q('.gcode').textContent, q('#gWhere').textContent, folded]`);
      assert.ok(folded, 'with the code only');
      await isSound(`the way, ${lang}`);
      if (process.env.SHOTS && lang === 'fr')
        writeFileSync(`${process.env.SHOTS}/code-a-taper.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
      const names = [...way.matchAll(/[„“«「‘]\s?(.+?)\s?[“”»」’]/g)].map(m => m[1]);
      assert.equal(names.length, 3, way);
      // From her own list.
      await as('fanny');
      await visit(site, 'nav a');
      await page(`const named = (s, t) => until(() => [...document.querySelectorAll(s)].find(e => e.checkVisibility() && e.textContent.includes(t)));
        const [shared, see, typed] = ${JSON.stringify(names)};
        (await named('nav a', shared)).click(); (await named('main a', see)).click(); (await named('summary', typed)).click();
        type('#gCode', ${JSON.stringify(code)}); q('#gTyped .btn').click(); await until(() => q('#gWays'))`);
    }
  } finally {
    await cdp('Network.deleteCookies', { name: 'lang', url: site });
  }
});

test('with a garden: it is opened, and opens both; hers holds nothing of his', { skip }, async () => {
  await herGarden();
  await visit((await invite()).link, '#gOpen');
  await isSound('with a garden');
  await page(`${enter(HERS)} ${READS}`);
  assert.equal((await view()).mine.garden, hers.id);
  const r =
    await page(`const add = !!q('a[href^="#new"]'); location.hash = 'c=garden'; await until(() => entry('Siffler avec les merles')); const hers = [!!entry('Siffler avec les merles'), !!entry('Danser sous la pluie')];
    await go('', '.tiles'); const seeds = [...document.querySelectorAll('[data-title]')].map(e => e.dataset.title), tiles = document.querySelectorAll('.tile[href^="#c=garden"]').length;
    await go('new&c=garden', '#category'); const into = [...q('#category').options].filter(o => o.value.startsWith('garden')).length;
    await go('shared', '.list, main'); q('[data-shut]').click(); await until(() => !q('[data-shut]'));
    await go('g=${g.id}', '#gOpen'); ${enter(HERS)} ${READS} location.hash = 'c=garden'; await until(() => entry('Siffler avec les merles')); return { add, hers, seeds, tiles, into }`);
  assert.deepEqual([r.add, r.hers, r.tiles, r.into], [false, [true, false], 1, 1]);
  assert.ok(!r.seeds.includes('Danser sous la pluie'));
  // Opened by her own door, his needs nothing more.
  await visit(`${site}/#c=garden`, '#gOpen');
  await page(`${enter(HERS)} await until(() => entry('Siffler avec les merles')); location.hash = 'g=${g.id}'; ${READS}`);
  // Open already, one button.
  const { link } = await invite();
  await page(
    `location.hash = 'c=garden'; await until(() => entry('Siffler avec les merles')); location.hash = ${JSON.stringify(link.split('#')[1])}; await until(() => q('#gWithMine')); q('#gWithMine').click(); ${READS}`,
  );
  assert.ok((await view()).mine);
  await page(`location.hash = 'garden=${g.id}'; await until(() => q('.choices'))`);
  await isSound('keys, by hers');
  assert.equal(
    await page(`return [...document.querySelectorAll('.choices a')].map(a => a.hash.split('step=')[1]).join()`),
    'delay',
    'no passphrase nor passkey apart',
  );
});

test('his access ends while both are open: his goes, hers stays', { skip }, async () => {
  await herGarden();
  await acceptedBy({ mine: hers });
  await visit(`${site}/#g=${g.id}`, '#gOpen');
  await page(`${enter(HERS)} ${READS}`);
  await g.endAccess();
  // Read again after a while, as on a page left and come back to.
  const r =
    await page(`location.hash = 'c=garden'; await until(() => entry('Siffler avec les merles')); const real = Date.now; Date.now = () => real() + 120000;
    location.hash = ''; await until(() => q('.tiles')); location.hash = 'g=${g.id}'; await until(() => q('main h1') && !q('.list')); Date.now = real;
    const open = !!q('[data-shut]'); location.hash = 'c=garden'; await until(() => entry('Siffler avec les merles')); return { open, his: document.body.innerText.includes('Danser') }`);
  assert.deepEqual(r, { open: true, his: false });
});

test('her garden turned off: warned before, told after, and all as before once it is back', { skip }, async () => {
  await herGarden();
  await acceptedBy({ mine: hers });
  await visit(`${site}/#garden&step=off`, '#gOpen');
  const said = await page(
    `let said = ''; window.confirm = x => { said = x; return true; }; ${enter(HERS)} (await until(() => q('#gOff'))).click(); await until(() => location.hash === '#settings' && q('#cats')); return said`,
  );
  assert.match(said, /Jules/);
  await visit(`${site}/#g=${g.id}`, '#gLost');
  await isSound('lost');
  await page(`await tap('[data-back]'); ${enter(HERS)} ${READS}`);
  // Gone for good: no way back but an invitation, and no door that would open on nothing.
  await F.call('DELETE', `/garden/${hers.id}`);
  app.sql('DB', `UPDATE dream_gardens SET deleted='2020-01-01T00:00:00.000Z' WHERE id='${hers.id}'`);
  await visit(`${site}/#g=${g.id}`, '#gLost');
  assert.equal(await page(`return !!q('[data-back]')`), false);
});

test('an access by a passphrase, as before; moved to her garden when she wants it', { skip }, async () => {
  await herGarden();
  await acceptedBy({ passphrase: FANNY });
  await visit(`${site}/#garden=${g.id}`, '#gOpen');
  await page(`${enter(FANNY)} await until(() => q('.choices'))`);
  await isSound('keys, by a passphrase');
  await page(`await tap('a[href$="step=move"]'); await until(() => q('#gPresent')); type('#gNow', ${JSON.stringify(FANNY)}); q('#gPresent .btn').click(); (await until(() => q('#gMove .btn'))).click(); await until(() => q('dialog #gPass')); type('dialog #gPass', ${JSON.stringify(HERS)}); q('dialog #gOpen .btn').click();
    await until(() => q('.choices') && !q('a[href$="step=move"]')); location.hash = 'g=${g.id}'; ${READS} location.hash = 'c=garden'; await until(() => entry('Siffler avec les merles'))`);
  const v = await view();
  assert.deepEqual([v.pass, v.mine.garden], [null, hers.id]);
});

test('on a phone, light and dark, in every language: nothing out of the page', { skip }, async () => {
  await herGarden();
  const { link } = await invite();
  try {
    for (const [i, lang] of LANGS.entries()) {
      await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: i % 2 ? 'dark' : 'light' }] });
      await cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
      await visit(link, '#gWays');
      await page(`for (const d of document.querySelectorAll('main details')) d.open = true; await wait(30)`);
      await isSound(`to accept, ${lang}`);
    }
  } finally {
    await cdp('Emulation.setEmulatedMedia', { features: [] });
    await cdp('Network.deleteCookies', { name: 'lang', url: site });
  }
});

test('the garden’s passkeys, their help and what is said before one is made: whole on a phone, in every language', {
  skip,
}, async () => {
  const shot = async name => {
    if (!process.env.SHOTS) return;
    const { data } = await cdp('Page.captureScreenshot');
    writeFileSync(`${process.env.SHOTS}/${name}.png`, data, 'base64');
  };
  const speak = lang => cdp('Network.setCookie', { name: 'lang', value: lang, url: site }),
    top = "scrollTo(0, q('#gDevices').getBoundingClientRect().top + scrollY - 10); await wait(100);",
    scale = deviceScaleFactor => cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 1100, deviceScaleFactor, mobile: false });
  const paper = value => cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
  await paper('light');
  await as('jules');
  await speak('fr');
  if (process.env.SHOTS) await scale(2);
  let face;
  try {
    // One that its password manager copies elsewhere, then one that says nothing of it.
    for (const synced of [true, false]) {
      face = await faceId({ defaultBackupEligibility: synced, defaultBackupState: synced });
      await visit(`${site}/#garden&step=device`, '#gOpen');
      await page(`${enter(PASS)} await until(() => q('#gDeviceAdd')); ${top}`);
      if (synced) await shot('1-avant-de-creer');
      await page(
        `q('#gDeviceAdd').click(); await until(() => q('#gPresent')); type('#gNow', ${JSON.stringify(PASS)}); q('#gPresent .btn').click(); await until(() => q('#gDeviceName')); ${top}`,
      );
      if (synced) await shot('2-nommer');
      await page(`q('#gDevice .btn').click(); await until(() => document.querySelectorAll('[data-device]').length === ${synced ? 1 : 2})`);
      const [{ userName }] = await face.keys();
      assert.match(userName, synced ? /^Pissenlit – Jardin$/ : /^Pissenlit – Jardin, .*\d/, 'the second one has its time');
      if (synced) await face.gone();
    }
    await page(`q('#toast').classList.remove('on'); ${top}`);
    await shot('3-liste');
    await page(`q('#gKeyHelp').open = true; q('#gKeyHelp').scrollIntoView({ block: 'center' }); await wait(100)`);
    await shot('4-aide');
    await page(`q('[data-shut]').click(); await until(() => q('#gKey')?.checkVisibility()); scrollTo(0, 0); await wait(100)`);
    await shot('5-ouvrir');
    // Else it opens by itself, sometimes before the page is looked at.
    await face.set(false);
    for (const lang of LANGS) {
      await speak(lang);
      await visit(`${site}/?${lang}#garden&step=device`, '#gOpen');
      await page(`${enter(PASS)} await until(() => q('#gKeyHelp')); q('#gKeyHelp').open = true`);
      await isSound(`the passkeys, ${lang}`);
    }
    const { link } = await invite();
    await as('fanny');
    for (const lang of LANGS) {
      await speak(lang);
      await visit(link.replace('/#', `/?${lang}#`), '#gWithKey');
      await isSound(`before accepting, ${lang}`);
      if (lang === 'fr') await shot('6-invitee');
    }
    await paper('dark');
    await speak('fr');
    await visit(link, '#gWithKey');
    await shot('6b-invitee-sombre');
    await as('jules');
    await visit(`${site}/#garden&step=device`, '#gOpen');
    await page(`${enter(PASS)} await until(() => q('#gKeyHelp')); q('#gKeyHelp').open = true; ${top}`);
    await shot('3b-liste-sombre');
  } finally {
    await cdp('Emulation.setEmulatedMedia', { features: [] });
    await cdp('Network.deleteCookies', { name: 'lang', url: site });
    await scale(1);
    await face?.gone();
  }
});
