// Opening a locked category to anyone by an address, on the page itself, in a Chrome without a window: what the owner enters,
// reads again and sends; what someone in no group sees; and what the page does when an acceptance is cut short. Run: npm test
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import './keys.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden, guestKey, openInvite, readGardens } from '../src/ui/garden/vault.ts';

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
const view = async () => (await readGardens(F, g.id)).others[0];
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
    ['jules', 'fanny', 'max', 'lea'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW),
      ('m-max','PG','Max','max@exemple.test',NULL,0,1,0,$NOW);
    INSERT INTO partners (member_id,partner_id) VALUES ('m-jules','m-fanny');`,
  );
  site = app.base.replace('127.0.0.1', 'localhost');
  await startChrome(site, 't-fanny');
  await cdp('Network.enable');
  await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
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
const byMail = async (email = 'lea@exemple.test') => {
  const code = (await g.invite({ email })).replaceAll('-', '');
  return { code, link: `${site}/#i=${g.id}.${code}` };
};
/** Before the page's own code. */
const first = async source => {
  const { identifier } = await cdp('Page.addScriptToEvaluateOnNewDocument', { source });
  return () => cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier });
};

test('an address: read again, invited, sent by the person’s own mail; and recognised later by the name given', { skip }, async () => {
  await as('jules');
  const back = await first('delete Navigator.prototype.share;');
  try {
    await visit(`${site}/#garden&step=guest`, '#gOpen');
    const r = await page(`${enter(PASS)} await until(() => q('#gInvite')); q('#gGuest summary').click();
      type('#gMail', 'Lea@exemple.test'); type('#gCall', 'Ma grande amie'); q('#gInvite .btn').click(); (await until(() => q('dialog [data-yes]'))).click(); await until(() => q('.qr'));
      return { text: q('#gGuest').innerText, mail: q('#gShare').getAttribute('href'), typed: !!q('.gcode'), kept: [{ ...localStorage }, { ...sessionStorage }] }`);
    assert.match(r.text, /Ma grande amie[\s\S]*lea@exemple\.test[\s\S]*jusqu'à ce que vous y mettiez fin/);
    assert.equal(r.typed, false, 'there is nowhere to type a code');
    // The garden's id and what is encrypted are random: a short word would be spelled there now and then.
    const { [`pissenlit-seen-more:${g.id}`]: sealed, ...clear } = r.kept[0];
    assert.match(sealed, /^[\w-]+$/);
    assert.ok(!/lea|amie/i.test(JSON.stringify([clear, r.kept[1]]).replaceAll(g.id, '')));
    assert.ok(!/lea@|exemple\.test|grande amie/i.test(JSON.stringify(r.kept)));
    const m = new URL(r.mail);
    assert.deepEqual([m.protocol, m.pathname], ['mailto:', 'lea@exemple.test']);
    const body = m.searchParams.get('body');
    assert.match(body, new RegExp(`lea@exemple\\.test[\\s\\S]*${site}/#i=${g.id}\\.[0-9A-Z]{28}$`));
    assert.ok(!/Jardin|amie|Jules/.test(m.search), 'neither my name for them nor the category');
    await isSound('the link by mail');
    // The server has the address, until it is accepted, and never the name.
    const own = JSON.stringify(await readGardens(J));
    assert.ok(!/lea@|amie/.test(own));
    await page(`q('#gGiven').click(); await until(() => q('#gInviteAgain'))`);
    await isSound('it waits');
    await visit(`${site}/#garden&step=guest`, '#gOpen');
    assert.match(
      await page(`${enter(PASS)} await until(() => q('#gInviteAgain')); return q('#gGuest').innerText`),
      /Ma grande amie a une invitation/,
    );
    // Expired: only taken back, then another address may be typed.
    app.sql('DB', "UPDATE dream_garden_guests SET expires='2020-01-01T00:00:00.000Z'");
    await visit(`${site}/#garden&step=guest`, '#gOpen');
    const gone = await page(
      `${enter(PASS)} await until(() => q('#gEnd')); const x = [q('#gGuest').innerText, !!q('#gInviteAgain')]; q('#gEnd').click(); await until(() => q('#gInvite')); return x`,
    );
    assert.match(gone[0], /Ma grande amie[\s\S]*effacée/);
    assert.equal(gone[1], false);
  } finally {
    await back();
  }
});

test('an address of mine is refused on the page, and nobody is invited', { skip }, async () => {
  await as('jules');
  await visit(`${site}/#garden&step=guest`, '#gOpen');
  const said =
    await page(`${enter(PASS)} await until(() => q('#gInvite')); q('#gGuest summary').click(); type('#gMail', 'jules@exemple.test'); q('#gInvite .btn').click();
    (await until(() => q('dialog [data-yes]'))).click(); await until(() => /vôtres/.test(q('#toast').textContent)); return !!q('#gInvite')`);
  assert.equal(said, true);
  assert.equal((await readGardens(J)).mine.guest, null);
});

test('someone in no group, by the link: accepts, reads, and has an app of their own with nothing of anyone', { skip }, async () => {
  await as('lea');
  const { link } = await byMail();
  // Without the link, nothing tells of it.
  await visit(`${site}/#shared`, 'main h1');
  await page(`await wait(300); return 1`);
  assert.ok(!(await page(`return document.body.innerText`)).includes('Jules'));
  await visit(link, '#gAccept');
  await isSound('to accept');
  assert.match(await page(`return q('#gWays').innerText`), /par un lien[\s\S]*confirmer qui est cette personne[\s\S]*si vous l'attendiez/);
  try {
    for (const [i, lang] of LANGS.entries()) {
      await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: i % 2 ? 'dark' : 'light' }] });
      await cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
      await visit(link, '#gWays');
      await isSound(`to accept, ${lang}`);
    }
  } finally {
    await cdp('Emulation.setEmulatedMedia', { features: [] });
    await cdp('Network.setCookie', { name: 'lang', value: 'fr', url: site });
  }
  await visit(link, '#gAccept');
  await page(`type('#gNew', ${JSON.stringify(FANNY)}); type('#gAgain', ${JSON.stringify(FANNY)}); q('#gAccept .btn').click(); ${READS}`);
  for (const at of ['', '#shared', '#share', '#settings', '#new']) {
    await visit(`${site}/${at}`, 'main');
    const r = await page(`await wait(400); return { text: document.body.innerText, bad: q('#toast').classList.contains('on') }`);
    assert.ok(!/Fanny|Max|Tremblay/.test(r.text) && !r.bad, `${at}: ${r.text}`);
    await isSound(at);
  }
  await visit(`${site}/#shared`, 'a[href*="g="]');
});

test('invited by name, as a person of a group: nothing is said of who cannot be confirmed', { skip }, async () => {
  await visit((await invite()).link, '#gWays');
  assert.ok(!/confirmer qui/.test(await page(`return q('#gWays').innerText`)));
});

test('with another address than the one invited: said, with what to do', { skip }, async () => {
  const { link } = await byMail();
  await visit(link, '#gOther');
  const text = await page(`return q('#gStop').innerText`);
  assert.match(text, /fanny@exemple\.test[\s\S]*ajoutez cette adresse/);
  assert.ok(!/lea@|Jules/.test(text));
});

test('with a garden, its field says whose passphrase it asks for', { skip }, async () => {
  await herGarden();
  await visit((await invite()).link, '#gOpen');
  assert.match(await page(`return q('label[for=gPass]').textContent`), /votre propre jardin/);
});

// ---- What the security review found ----

/** Cuts answers short: `lose`, once each, when the server has already done it; `down`: not sent at all. */
const CUT = `{ const real = window.fetch; window.lose = []; window.down = []; window.fetch = async (u, o) => {
  const at = (o?.method ?? 'GET') + ' ' + u, hit = l => { const i = l.findIndex(x => at.includes(x)); if (i >= 0) l.splice(i, 1); return i >= 0; };
  if (hit(down)) throw new TypeError('cut'); const r = await real(u, o); if (hit(lose)) throw new TypeError('cut'); return r; }; }`;

test('accepted by a passkey, then the network drops: it is accepted, and that passkey opens it', { skip }, async () => {
  const back = await first(CUT),
    face = await faceId();
  try {
    await visit((await invite()).link, '#gWithKey');
    await page(
      `down.push('/entries'); q('#gWithKey').click(); await until(() => /accepté/.test(q('#toast').textContent) && location.hash.startsWith('#g='))`,
    );
    assert.equal((await face.keys()).length, 1);
    // Its door asks for it by itself, or its button does.
    await page(`await until(() => entry('Danser sous la pluie') || q('#gKey')?.checkVisibility()); q('#gKey:enabled')?.click(); ${READS}`);
    assert.equal((await view()).devices.length, 1);
  } finally {
    await face.gone();
    await back();
  }
});

test('the answer to an acceptance is lost, and so is what would tell: asked before anything is made again', { skip }, async () => {
  const back = await first(CUT),
    face = await faceId();
  try {
    await visit((await invite()).link, '#gWithKey');
    await page(
      `lose.push('PUT '); down.push('GET /api/garden'); q('#gWithKey').click(); await until(() => q('#toast').classList.contains('on') && !q('#gWithKey').disabled)`,
    );
    const doubt = /pas encore si[\s\S]*gardez la clé/;
    assert.match(await page(`return q('#toast').textContent`), doubt);
    assert.equal((await view()).devices.length, 1, 'it was accepted');
    // Still no answer to the question: the same words, and no other passkey is made.
    await page(
      `q('#toast').textContent = ''; down.push('GET /api/garden'); q('#gWithKey').click(); await until(() => q('#toast').textContent && !q('#gWithKey').disabled)`,
    );
    assert.match(await page(`return q('#toast').textContent`), doubt);
    const [kept] = await face.keys();
    await page(
      `q('#gWithKey').click(); await until(() => location.hash.startsWith('#g=') && (entry('Danser sous la pluie') || q('#gKey')?.checkVisibility()))`,
    );
    const now = await face.keys();
    assert.deepEqual(
      now.map(k => k.credentialId),
      [kept.credentialId],
      'no other passkey took its place',
    );
    await page(`q('#gKey:enabled')?.click(); ${READS}`);
  } finally {
    await face.gone();
    await back();
  }
});

test('an acceptance that comes in late, after another try: the first passkey is the one, and none is said to be of no use', {
  skip,
}, async () => {
  // The first PUT is held back; its page is told nothing. It goes just before the second one.
  const back = await first(`{ const real = window.fetch; let held; window.fetch = async (u, o) => {
      if (o?.method !== 'PUT' || !String(u).endsWith('/guest')) return real(u, o);
      if (!held) { held = [u, { ...o, signal: undefined }]; throw new TypeError('cut'); }
      await real(...held); return real(u, o); }; }`),
    face = await faceId();
  try {
    await visit((await invite()).link, '#gWithKey');
    await page(`q('#gWithKey').click(); await until(() => /pas encore/.test(q('#toast').textContent) && !q('#gWithKey').disabled)`);
    await page(`q('#gWithKey').click(); await until(() => location.hash.startsWith('#g='))`);
    assert.match(await page(`return q('#toast').textContent`), /accepté/);
    const v = await view();
    assert.equal(v.devices.length, 1);
    const ids = (await face.keys()).map(k => Buffer.from(k.credentialId, 'base64').toString('base64url'));
    assert.ok(ids.includes(v.devices[0].id), 'the one that opens it is still there');
  } finally {
    await face.gone();
    await back();
  }
});

test('a photo is shown from the garden that holds it, whatever another says its id is', { skip }, async () => {
  await herGarden();
  await visit(`${site}/#settings`, '#cats');
  const shot = async color =>
    Uint8Array.from(
      await page(`const c = Object.assign(document.createElement('canvas'), { width: 8, height: 8 }), x = c.getContext('2d'); x.fillStyle = '${color}'; x.fillRect(0, 0, 8, 8);
        return [...new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg'))).arrayBuffer())]`),
    );
  const [blue, red] = [await shot('#00f'), await shot('#f00')];
  // His page made his photo's id the same as hers.
  const real = crypto.getRandomValues,
    same = async (garden, title, bytes) => {
      crypto.getRandomValues = a => (new Error().stack.includes('newId') ? a.fill(7) : real.call(crypto, a));
      try {
        await garden.save(title.padEnd(16, '_').slice(0, 16), 0, content(title), [bytes]);
      } finally {
        crypto.getRandomValues = real;
      }
      return [...garden.entries.values()].find(e => e.content.title === title).content.photos;
    };
  assert.deepEqual(await same(hers, 'Une_bleue', blue), await same(g, 'Une_rouge', red));
  await acceptedBy({ mine: hers });
  const shown = title =>
    `await until(() => entry('${title}')); const bytes = async () => { for (const i of document.querySelectorAll('main img')) if (i.src.startsWith('blob:')) return [...new Uint8Array(await (await fetch(i.src)).arrayBuffer())].join(); };
     let got; for (let i = 0; !got && i < 100; i++) { got = await bytes(); await wait(50); } `;
  await visit(`${site}/#g=${g.id}`, '#gOpen');
  const his = await page(`${enter(HERS)} ${shown('Une_rouge')} return got`),
    mine = await page(`location.hash = 'c=garden'; ${shown('Une_bleue')} return got`);
  assert.deepEqual([his, mine], [[...red].join(), [...blue].join()]);
  // His access over, his pictures are given up; hers stay.
  await g.endAccess();
  const left =
    await page(`const all = window.revoked = [], real = URL.revokeObjectURL; URL.revokeObjectURL = x => { all.push(x); real.call(URL, x); };
    const now = Date.now; Date.now = () => now() + 120000; location.hash = ''; await until(() => q('.tiles')); location.hash = 'c=garden'; await until(() => revoked.length); Date.now = now;
    ${shown('Une_bleue')} return [revoked.length, got]`);
  assert.deepEqual(left, [1, [...blue].join()]);
});

test('her garden closed while she accepts: his does not open without it', { skip }, async () => {
  await herGarden();
  const back = await first(
    `{ const real = window.fetch; window.fetch = async (u, o) => { if (o?.method === 'PUT' && String(u).endsWith('/guest')) { const r = await real(u, o); document.querySelector('[data-shut]').click(); return r; } return real(u, o); }; }`,
  );
  try {
    await visit(`${site}/#c=garden`, '#gOpen');
    const { link } = await invite();
    const r =
      await page(`${enter(HERS)} await until(() => entry('Siffler avec les merles')); location.hash = ${JSON.stringify(link.split('#')[1])}; (await until(() => q('#gWithMine'))).click();
      await until(() => location.hash.startsWith('#g=') && q('#gPass')); await wait(300); return { open: !!q('[data-shut]'), text: document.body.innerText.includes('Danser') }`);
    assert.deepEqual(r, { open: false, text: false });
    assert.ok((await view()).mine, 'accepted all the same');
  } finally {
    await back();
  }
});

test('an hour is an hour: loading the page again gives no more, and a page left open erases it too', { skip }, async () => {
  const back =
    await first(`{ const at = Number(new URLSearchParams(location.search).get('later') || 0) * 60000, real = Date.now, set = window.setTimeout; Date.now = () => real() + at;
    window.setTimeout = (f, t, ...a) => { if (t > 60000) window.waits = t; return set(f, window.soon && t > 60000 ? 50 : t, ...a); }; }`);
  const kept = `await until(() => sessionStorage.getItem('pissenlit-invite')); return JSON.parse(sessionStorage.getItem('pissenlit-invite')).at`;
  try {
    const { link } = await invite();
    await as('');
    await visit(link, '#signinForm input');
    const at = await page(kept);
    await visit(`${site}/?later=40#invite`, '#signinForm input');
    assert.equal(await page(kept), at, 'as it was opened');
    assert.ok((await page(`return waits`)) < 21 * 60000);
    await visit(`${site}/?later=61#invite`, '#gStop');
    assert.deepEqual(await page(`await wait(200); return [Object.keys(sessionStorage), (await indexedDB.databases()).length]`), [[], 0]);
    // On the same page, without anything asked.
    await visit(`${site}/#settings`, '#signinForm input');
    await page(
      `window.soon = true; location.hash = ${JSON.stringify(link.split('#')[1])}; await until(() => q('#signinForm input') && location.hash.includes('invite')); await until(() => !sessionStorage.length); await wait(200); if ((await indexedDB.databases()).length) throw new Error('its key stays')`,
    );
  } finally {
    await back();
  }
});

test('a browser that refuses its storage still opens the app, and the link', { skip }, async () => {
  const back = await first(
    `Object.defineProperty(window, 'sessionStorage', { get() { throw new DOMException('no', 'SecurityError'); } });`,
  );
  try {
    await visit(`${site}/#settings`, '#cats');
    await visit((await invite()).link, '#gWays');
  } finally {
    await back();
  }
});
