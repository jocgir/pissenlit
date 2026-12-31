// « Manage », one thing at a time, in a Chrome without a window: what a password manager sees of each screen, « back » and a
// reload between the steps, a garden that closes on one of them, and what is said when no answer comes. Run: npm test
import { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { test } from './halves.mjs';
import './keys.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { makeBackup } from '../src/ui/garden/backup.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { Ring } from '../src/ui/garden/ring.ts';
import { createGarden, guestKey, openInvite, openMine, openTheirs, readGardens } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie',
  NEXT = 'cinq hiboux dans la neige',
  FANNY = 'la rivière est douce en juin',
  HERS = 'un sentier dans la brume du matin',
  LANGS = ['de', 'en', 'es', 'fr', 'hi', 'ht', 'it', 'ja', 'ko', 'pt', 'ru', 'zh'];
let app, site, g, code, authenticatorId;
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
  F = wireOf('fanny');
const none = { get: () => 0, set: () => {} };
const content = title => ({ title, text: 'Pieds nus.', since: UNKNOWN, status: 'someday', created: '2026-01-02T03:04:05.000Z' });
const as = who => cdp('Network.setCookie', { name: 'pl_session', value: `t-${who}`, url: site });
const speak = lang => cdp('Network.setCookie', { name: 'lang', value: lang, url: site });
const paper = value => cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }] });
/** Whether this opens my garden, as the server has it now. */
const opens = async secret => {
  try {
    (await openMine(J, none, (await readGardens(J)).mine, secret)).close();
    return true;
  } catch {
    return false;
  }
};
const theirs = async () => (await readGardens(F)).others[0];
const shot = async name => {
  if (!process.env.SHOTS) return;
  await page(`q('#toast').classList.remove('on'); scrollTo(0, 0); await wait(250)`);
  const { data } = await cdp('Page.captureScreenshot', { captureBeyondViewport: true });
  writeFileSync(`${process.env.SHOTS}/${name}.png`, data, 'base64');
};

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(
    ['jules', 'fanny'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW), ('m-fanny','PG','Fanny','fanny@exemple.test',NULL,0,1,0,$NOW);
    INSERT INTO partners (member_id,partner_id) VALUES ('m-jules','m-fanny');`,
  );
  site = app.base.replace('127.0.0.1', 'localhost');
  await startChrome(site, 't-jules');
  await cdp('Network.enable');
  await cdp('Emulation.setDeviceMetricsOverride', {
    width: 375,
    height: 812,
    deviceScaleFactor: process.env.SHOTS ? 2 : 1,
    mobile: true,
  });
  await cdp('WebAuthn.enable');
  ({ authenticatorId } = await cdp('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      hasPrf: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  }));
});
after(async () => {
  await stopChrome();
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  await cdp('Page.navigate', { url: 'about:blank' });
  // It has room for three passkeys only.
  await cdp('WebAuthn.clearCredentials', { authenticatorId });
  app.sql('DB', 'PRAGMA foreign_keys=ON; DELETE FROM dream_garden_keys; DELETE FROM dream_garden_guests; DELETE FROM dream_gardens;');
  app.sql('PL', 'DELETE FROM throttle');
  code = newCode();
  g = await createGarden(J, none, PASS, code);
  await g.save(null, 0, content('Danser sous la pluie'), []);
  await as('jules');
  await speak('fr');
  await paper('light');
});

const enter = pass =>
  `await until(() => q('#gPass')); type('#gPass', ${JSON.stringify(pass)}); q('#gOpen .btn').click(); await until(() => q('[data-shut]') && !q('#gPass')); `;
/** Opens the door in front of an address of « Manage ». */
const manage = async (at = 'garden', pass = PASS) => {
  await visit(`${site}/#${at}`, '#gOpen');
  await page(`${enter(pass)} await until(() => q('#gTitle') && !q('#gWait'))`);
};
const present = (pass = PASS) => `await until(() => q('#gPresent')); type('#gNow', ${JSON.stringify(pass)}); q('#gPresent .btn').click(); `;
const renew = pass =>
  `await until(() => q('#gChange')); type('#gNew', ${JSON.stringify(pass)}); type('#gAgain', ${JSON.stringify(pass)}); q('#gChange .btn').click(); `;
const saying = "await until(() => q('#toast').classList.contains('on') && q('#toast').textContent); ";
/** The browser's « back », once the page is drawn. */
const back = at => `history.back(); await until(() => location.hash === ${JSON.stringify(at)}); await wait(50); `;

/** What there is on a screen for a password manager, folded or hidden included, for a screen reader, and for a phone. */
const screen = async (what, use, who) => {
  const s = await page(`await until(() => !q('#gWait')); await settled();
    const all = [...document.querySelectorAll('input')], ids = [...document.querySelectorAll('[id]')].map(e => e.id), on = document.activeElement,
      secret = all.filter(e => e.type === 'password' || e.hasAttribute('data-secret') || /password/.test(e.autocomplete));
    return { uses: secret.map(e => e.autocomplete), forms: new Set(secret.map(e => e.form)).size, filled: secret.filter(e => e.value).length,
      who: all.filter(e => e.autocomplete === 'username').map(e => e.value), users: all.filter(e => e.autocomplete === 'username').every(e => secret.some(s => s.form === e.form)),
      twice: ids.filter((x, i) => ids.indexOf(x) !== i), heads: [...document.querySelectorAll('main :is(h1,h2,h3,h4)')].map(e => Number(e.tagName[1])),
      at: on.id === 'gTitle' ? 'title' : on.form?.getAttribute('aria-labelledby') === 'gTitle' ? 'field' : on.outerHTML.slice(0, 80), title: document.title,
      out: [...document.querySelectorAll('main *')].filter(e => e.checkVisibility() && e.getBoundingClientRect().right > innerWidth + 1).map(e => e.outerHTML.slice(0, 100)),
      wide: Math.max(0, document.documentElement.scrollWidth - innerWidth) }`);
  const uses = { none: [], current: ['current-password'], new: ['new-password', 'new-password'], apart: ['off'] }[use];
  assert.deepEqual(
    [s.uses, s.forms, s.filled, s.users, s.twice, s.out, s.wide],
    [uses, uses.length ? 1 : 0, 0, true, [], [], 0],
    `${what}: ${JSON.stringify(s)}`,
  );
  assert.deepEqual(s.who, use === 'current' || use === 'new' ? [who] : [], what);
  assert.ok(s.heads[0] === 1 && s.heads.every((n, i) => i === 0 || (n > 1 && n <= s.heads[i - 1] + 1)), `${what}: ${s.heads}`);
  assert.ok(['title', 'field'].includes(s.at), `${what}: the focus is on ${s.at}`);
  assert.doesNotMatch(s.title, /Danser|Siffler|Fanny|Jules|loutres/, what);
};
/** The steps the menu leads to. */
const steps = () =>
  page(`return [...document.querySelectorAll('.choices a')].map(a => new URLSearchParams(a.hash.slice(1)).get('step')).join(' ')`);
const goTo = (at, on) =>
  page(
    `location.hash = ${JSON.stringify(at)}; await until(() => location.hash === ${JSON.stringify('#' + at)} && q(${JSON.stringify(on)}))`,
  );

test('my garden with one category: a menu without a field, then one secret at most on each screen', { skip }, async () => {
  const me = 'Mon jardin';
  await manage();
  await screen('menu', 'none');
  assert.equal(await steps(), 'guest device delay pass code backup bin unlock off');
  assert.equal(await page(`return document.querySelectorAll('main :is(input, select, textarea, button)').length`), 0);
  await shot('01-menu');
  for (const [step, on, use, name] of [
    ['guest', '#gInvite', 'none', '02-ouvrir-a-une-personne'],
    ['device', '#gDeviceAdd', 'none', '03-face-id'],
    ['delay', '#gDelay', 'none', '05-fermeture-automatique'],
    ['pass', '#gPresent', 'current', '06-phrase-1-actuelle'],
    ['code', '#gPresent', 'current', '08-code-1-phrase'],
    ['forgot', '#gCodeForm', 'none', '10-phrase-oubliee-1-code'],
    ['backup', '#gBackup', 'none', '12-copie'],
    ['restore', '#gRestore', 'apart', '13-remettre-une-copie'],
    ['bin', '.card', 'none', '14-corbeille'],
    ['unlock', '#gUnlock', 'none', '15-deverrouiller'],
    ['off', '#gOff', 'none', '16-supprimer'],
  ]) {
    await goTo('garden&step=' + step, on);
    await screen(step, use, me);
    await shot(name);
  }
  // The second screens, each from the first.
  await goTo('garden&step=pass', '#gPresent');
  await page(`${present()} await until(() => q('#gChange'))`);
  assert.equal(await page(`return location.hash`), '#garden&step=pass-new');
  await screen('pass-new', 'new', me);
  await shot('07-phrase-2-nouvelle');
  await goTo('garden&step=code', '#gPresent');
  await page(`${present()} await until(() => q('#gCheck'))`);
  await screen('code-new', 'none');
  await shot('09-code-2-nouveau');
  await goTo('garden&step=forgot', '#gCodeForm');
  await page(`type('#gCode', ${JSON.stringify(code)}); q('#gCodeForm .btn').click(); await until(() => q('#gChange'))`);
  await screen('forgot-new', 'new', me);
  await goTo('garden&step=device', '#gDeviceAdd');
  await page(`q('#gDeviceAdd').click(); await until(() => q('#gPresent'))`);
  await screen('device-add', 'current', me);
  await page(`${present()} await until(() => q('#gDeviceName'))`);
  await screen('device-name', 'none');
  await shot('04-face-id-nom');
  assert.ok((await opens({ passphrase: PASS })) && (await opens({ code })), 'nothing changed on the way');
  await goTo('garden', '.choices');
  await paper('dark');
  await shot('17-menu-sombre');
  await goTo('garden&step=pass', '#gPresent');
  await shot('18-phrase-sombre');
});

test('several categories: what they share, and the page of each', { skip }, async () => {
  const all = await Ring.open(g),
    more = await all.add({ name: 'Mes loutres' });
  await more.save(null, 0, content('Siffler'), []);
  await manage();
  await screen('menu of all', 'none');
  await shot('19-plusieurs-categories');
  assert.equal(await steps(), '  device delay pass code backup off');
  await page(
    `[...document.querySelectorAll('.choices a')].find(a => a.textContent.includes('Mes loutres')).click(); await until(() => q('h1').textContent === 'Mes loutres')`,
  );
  await screen('menu of one', 'none');
  assert.equal(await steps(), 'guest bin  unlock drop');
  await shot('20-une-categorie');
  const one = await page(`return location.hash.slice(1)`);
  for (const [step, on] of [
    ['guest', '#gInvite'],
    ['bin', '.card'],
    ['unlock', '#gUnlock'],
    ['drop', '#gDrop'],
  ]) {
    await goTo(`${one}&step=${step}`, on);
    await screen(step, 'none');
    assert.match(await page(`return q('main').innerText`), /Mes loutres/, 'which one it is about');
  }
  // What is common has no step here: its menu instead.
  await page(
    `location.hash = ${JSON.stringify(one + '&step=pass')}; await until(() => location.hash === ${JSON.stringify('#' + one)} && q('.choices'))`,
  );
  // Closed, the address says neither that there are several nor which one; open again, the step is there.
  await goTo(`${one}&step=drop`, '#gDrop');
  const shut = await page(
    `q('[data-shut]').click(); await until(() => q('#gPass')); const at = location.hash; ${enter(PASS)} await until(() => q('#gDrop')); return [at, location.hash.slice(1)]`,
  );
  assert.deepEqual(shut, ['#garden=garden&step=drop', `${one}&step=drop`]);
  // Turned off, it comes back from the bin.
  await page(
    `window.confirm = () => true; q('#gDrop').click(); await until(() => q('.tiles')); await go('garden&step=bin', '[data-take]')`,
  );
  await screen('bin of all', 'none');
  await page(`q('[data-take]').click(); await until(() => !q('[data-take]'))`);
  assert.equal((await Ring.open(await openMine(J, none, (await readGardens(J)).mine, { passphrase: PASS }))).all.length, 2);
});

/** A guest who opens mine this way. */
const accept = async way => {
  const c = await g.invite({ member: 'm-fanny' }),
    v = await theirs();
  await guestKey(F, none, v, await openInvite(v, c), way, c);
};
test('a guest with a passphrase: changed in two steps, or moved to a garden of theirs', { skip }, async () => {
  await accept({ passphrase: FANNY });
  await createGarden(F, none, HERS, newCode());
  await as('fanny');
  const base = `garden=${g.id}`,
    who = 'Jardin : Jules';
  await manage(base, FANNY);
  await screen('menu', 'none');
  assert.equal(await steps(), 'device pass move delay');
  await shot('21-personne-invitee');
  for (const [step, on, use] of [
    ['device', '#gDeviceAdd', 'none'],
    ['device-add', '#gPresent', 'current'],
    ['delay', '#gDelay', 'none'],
    ['move', '#gPresent', 'current'],
    ['pass', '#gPresent', 'current'],
  ]) {
    await goTo(`${base}&step=${step}`, on);
    await screen(step, use, who);
  }
  assert.match(await page(`return q('main').innerText`), /nouvelle invitation à Jules/, 'forgotten: a new invitation');
  await shot('22-invitee-phrase');
  await page(`${present('une tout autre phrase')} ${saying}`);
  assert.equal(await page(`return location.hash`), `#${base}&step=pass`);
  await page(`${present(FANNY)} await until(() => q('#gChange'))`);
  await screen('pass-new', 'new', who);
  await page(`${renew(NEXT)} await until(() => q('.choices'))`);
  (await openTheirs(F, none, await theirs(), NEXT)).close();
  // Moved: my own door comes once nothing else asks for anything.
  await goTo(`${base}&step=move`, '#gPresent');
  await page(`${present(NEXT)} await until(() => q('#gMove'))`);
  await screen('move-mine', 'none');
  await shot('23-invitee-son-jardin');
  const uses = await page(
    `q('#gMove .btn').click(); await until(() => q('dialog #gPass')); return document.querySelectorAll('[data-secret]').length`,
  );
  assert.equal(uses, 1);
  await page(
    `type('dialog #gPass', ${JSON.stringify(HERS)}); q('dialog #gOpen .btn').click(); await until(() => q('.choices') && !q('a[href*="step=pass"]'))`,
  );
  await screen('menu, by their garden', 'none');
  assert.equal(await steps(), 'delay');
  await shot('24-invitee-par-son-jardin');
  assert.deepEqual([(await theirs()).pass, !!(await theirs()).mine], [null, true]);
});

test('a guest with a passkey only: a passphrase is added on one screen, asked by the device', { skip }, async () => {
  await g.invite({ member: 'm-fanny' });
  const c = await g.invite({ again: true });
  await as('fanny');
  await visit(`${site}/#i=${g.id}.${c.replaceAll('-', '')}`, '#gWithKey');
  await page(`q('#gWithKey').click(); await until(() => entry('Danser sous la pluie'))`);
  const base = `garden=${g.id}`;
  await goTo(base, '.choices');
  await screen('menu', 'none');
  assert.equal(await steps(), 'device pass delay');
  await goTo(`${base}&step=device`, '[data-device]');
  await screen('device', 'none');
  // Nothing to turn on another one with: no such step.
  await page(`location.hash = '${base}&step=device-add'; await until(() => location.hash === '#${base}' && q('.choices'))`);
  await goTo(`${base}&step=pass`, '#gChange');
  await screen('pass', 'new', 'Jardin : Jules');
  await shot('25-invitee-ajouter-une-phrase');
  await page(`${renew(FANNY)} await until(() => q('.choices'))`);
  (await openTheirs(F, none, await theirs(), FANNY)).close();
});

test('« back », « forward » and a reload: the step before, and never the second screen from nothing', { skip }, async () => {
  await manage();
  const r =
    await page(`await tap('a[href$="step=pass"]'); ${present()} await until(() => q('#gChange')); type('#gNew', 'des mots commencés');
    ${back('#garden&step=pass')} await until(() => q('#gPresent')); const first = q('#gNow').value;
    history.forward(); await wait(300); await until(() => q('#gPresent')); const on = [location.hash, !!q('#gChange')];
    await tap('main a[href="#garden"]'); await until(() => q('.choices')); return { first, on }`);
  assert.deepEqual(r, { first: '', on: ['#garden&step=pass', false] });
  // Reloaded on the second one: the door, then the first.
  for (const step of ['pass-new', 'code-new', 'forgot-new', 'device-name']) {
    const first = { 'pass-new': 'pass', 'code-new': 'code', 'forgot-new': 'forgot', 'device-name': 'device-add' }[step];
    await visit(`${site}/#garden&step=${step}`, '#gOpen');
    assert.equal(await page(`${enter(PASS)} await until(() => q('main form')); return location.hash`), `#garden&step=${first}`);
  }
  // Unknown, or not for this page.
  for (const step of ['nothing', 'move', 'drop', 'constructor'])
    await page(`location.hash = 'garden&step=${step}'; await until(() => location.hash === '#garden' && q('.choices'))`);
  assert.ok(await opens({ passphrase: PASS }));
});

test('the passphrase is changed; a wrong one is refused at once, and on its own', { skip }, async () => {
  await manage('garden&step=pass');
  const no = await page(`${present('une tout autre phrase')} ${saying} return [q('#toast').textContent, location.hash, !!q('#gPresent')]`);
  assert.deepEqual(no, ["Ce n'est pas la bonne phrase secrète.", '#garden&step=pass', true]);
  const r = await page(`${present()} await until(() => q('#gChange')); q('#toast').textContent = '';
    type('#gNew', ${JSON.stringify(NEXT)}); type('#gAgain', 'pas la même phrase du tout'); q('#gChange .btn').click(); ${saying} const differ = [q('#toast').textContent, location.hash]; q('#toast').textContent = '';
    ${renew(NEXT)} await until(() => q('.choices')); ${saying} return { differ, said: q('#toast').textContent, at: location.hash }`);
  assert.deepEqual(r, {
    differ: ['Les deux phrases ne sont pas pareilles.', '#garden&step=pass-new'],
    said: 'Phrase secrète changée.',
    at: '#garden',
  });
  assert.deepEqual([await opens({ passphrase: PASS }), await opens({ passphrase: NEXT }), await opens({ code })], [false, true, true]);
});

test('forgotten: the recovery code, without closing the garden', { skip }, async () => {
  await manage('garden&step=code');
  const no = await page(
    `await tap('a[href$="step=forgot"]'); await until(() => q('#gCode')); type('#gCode', 'AAAA-AAAA'); q('#gCodeForm .btn').click(); ${saying} return q('#toast').textContent`,
  );
  assert.equal(no, "Ce code n'ouvre pas ce jardin.");
  const open = await page(
    `type('#gCode', ${JSON.stringify(code)}); q('#gCodeForm .btn').click(); ${renew(NEXT)} await until(() => q('.choices')); return !!q('[data-shut]')`,
  );
  assert.equal(open, true);
  assert.deepEqual([await opens({ passphrase: PASS }), await opens({ passphrase: NEXT })], [false, true]);
});

test('a new recovery code: only once two of its groups are typed again', { skip }, async () => {
  await manage('garden&step=code');
  const next = await page(`${present()} await until(() => q('.gcode')); return q('.gcode').textContent`);
  assert.deepEqual([await opens({ code }), await opens({ code: next })], [true, false]);
  const part = next.split('-');
  await page(`type('#gBack', ${JSON.stringify(part[1] + part[4])}); q('#gCheck .btn').click(); await until(() => q('.choices'))`);
  assert.deepEqual([await opens({ code }), await opens({ code: next }), await opens({ passphrase: PASS })], [false, true, true]);
});

test('Face ID turned on from the menu, then in the list', { skip }, async () => {
  await manage();
  const r =
    await page(`await tap('a[href$="step=device"]'); await tap('#gDeviceAdd'); ${present()} (await until(() => q('#gDeviceName'))).form.requestSubmit();
    await until(() => q('[data-device]')); return location.hash`);
  assert.equal(r, '#garden&step=device');
  await screen('list', 'none');
  await shot('26-face-id-liste');
  assert.equal((await readGardens(J)).mine.devices.length, 1);
});

test('a copy is kept, then put back with its own passphrase', { skip }, async () => {
  await manage('garden&step=backup');
  const r =
    await page(`const make = URL.createObjectURL; let copy; URL.createObjectURL = b => ((copy = b), make.call(URL, b)); HTMLAnchorElement.prototype.click = function () { if (!this.download) this.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); };
    q('#gBackup').click(); await until(() => copy); await tap('a[href$="step=restore"]'); await until(() => q('#gRestore'));
    const put = () => { const d = new DataTransfer(); d.items.add(new File([copy], 'copie.bin')); q('#gCopyFile').files = d.files; };
    put(); type('#gSecret', 'une tout autre phrase'); q('#gRestore .btn').click(); ${saying} const no = q('#toast').textContent; q('#toast').textContent = '';
    type('#gSecret', ${JSON.stringify(PASS)}); q('#gRestore .btn').click(); await until(() => q('.choices') && location.hash === '#garden'); ${saying} return [no, q('#toast').textContent]`);
  assert.match(r[0], /Ni cette phrase ni ce code/);
  assert.match(r[1], /Rien ne manquait/);
});

/** Long after the last gesture. */
const late = `const clock = Date.now; Date.now = () => clock() + 16 * 60000; document.dispatchEvent(new Event('visibilitychange')); Date.now = clock; `;
const kept = `JSON.stringify([document.documentElement.outerHTML, [...document.querySelectorAll('input')].map(e => e.value), location.href, history.state, { ...localStorage }, { ...sessionStorage }])`;
test('the garden closes by itself on a step: nothing stays, nothing changed, and the door says so', { skip }, async () => {
  for (const [step, on, then] of [
    ['pass', '#gChange', `type('#gNew', ${JSON.stringify(NEXT)});`],
    ['code', '#gCheck', ''],
    ['device-add', '#gDeviceName', ''],
  ]) {
    await manage(`garden&step=${step}`);
    const r =
      await page(`${present()} await until(() => q('${on}')); ${then} const shown = q('.gcode')?.textContent; ${late} await until(() => q('#gMid') && q('#gPass')); const all = ${kept};
      return { said: q('#gMid').textContent, all, shown }`);
    assert.match(r.said, /avant la fin : rien n'a été changé/, step);
    for (const word of [PASS, NEXT, r.shown].filter(Boolean)) assert.ok(!r.all.includes(word), `${step}: something typed stays`);
    if (step === 'pass') await shot('27-ferme-en-chemin');
    // Open again: from the first step, and the word at the door is gone.
    const again = await page(
      `${enter(PASS)} await until(() => q('#gPresent')); const at = location.hash; q('[data-shut]').click(); await until(() => q('#gPass')); location.hash = ''; await until(() => q('.tiles')); location.hash = 'garden'; await until(() => q('#gPass')); return [at, !!q('#gMid')]`,
    );
    assert.deepEqual(again, [`#garden&step=${step}`, false]);
  }
  assert.ok((await opens({ passphrase: PASS })) && (await opens({ code })));
  assert.deepEqual((await readGardens(J)).mine.devices, []);
});

test('closed while the change is on its way: the door says what came of it, and opens with the new one', { skip }, async () => {
  await manage('garden&step=pass');
  // By itself, it waits for the end.
  const r =
    await page(`${present()} await until(() => q('#gChange')); hold('/keys'); ${renew(NEXT)} await asked('/keys'); ${late} const open = !!q('[data-shut]');
    q('[data-shut]').click(); await until(() => q('#gMid')); const said = q('#gMid').textContent; free('/keys'); await until(() => q('#gMid')?.textContent !== said && q('#gPass')); return { open, said, then: q('#gMid').textContent }`);
  assert.equal(r.open, true);
  assert.match(r.said, /se termine/);
  assert.equal(r.then, 'Phrase secrète changée.');
  await page(enter(NEXT));
  assert.ok(await opens({ passphrase: NEXT }));
});

/** Long after, and it stays so. */
const lateStay = `window.clock0 ??= Date.now; Date.now = () => clock0() + 16 * 60000; document.dispatchEvent(new Event('visibilitychange')); `;
const door = `await until(() => q('#gPass') && !q('dialog') && q('#gMid')); await settled(); await wait(300); const said = q('#gMid')?.textContent; `;
test('the delay passes while the change is on its way: it is made, then the garden closes, and the door says so', { skip }, async () => {
  const typed = `const p = (await until(() => q('.gcode'))).textContent.split('-'); type('#gBack', p[1] + p[4]); q('#gCheck .btn').click(); `;
  for (const [step, go, said, name] of [
    ['pass', renew(NEXT), 'Phrase secrète changée.', '29-porte-apres-changement'],
    ['code', typed, 'Le nouveau code est en place.', ''],
    ['device-add', `(await until(() => q('#gDeviceName'))).form.requestSubmit(); `, "C'est activé sur cet appareil.", ''],
  ]) {
    const way = step === 'device-add' ? '/devices' : '/keys';
    await manage(`garden&step=${step}`, step === 'pass' ? PASS : NEXT);
    const r =
      await page(`${present(step === 'pass' ? PASS : NEXT)} await until(() => !q('#gPresent')); hold('${way}'); ${go} await asked('${way}'); ${lateStay}
      const open = !!q('[data-shut]'); free('${way}'); ${door} Date.now = clock0; return { open, said, toast: q('#toast').textContent, all: ${kept} }`);
    assert.equal(r.open, true, step);
    assert.equal(r.said, said);
    assert.equal(r.toast, 'Le jardin est fermé.');
    for (const word of [PASS, NEXT]) assert.ok(!r.all.includes(word), step);
    if (name) await shot(name);
  }
  assert.ok(await opens({ passphrase: NEXT }));
  assert.equal((await readGardens(J)).mine.devices.length, 1);
});

test('closed, no answer and still no network: said on the page of the failure too, until a door has said it', { skip }, async () => {
  /** The change is made, and its answer is lost once the garden is closed. */
  const lost = `${present()} await until(() => q('#gChange')); const real = window.fetch; let down = false, sent = false, go2; const gate = new Promise(r => (go2 = r));
    window.fetch = async (u, o) => { if (down) throw new TypeError('offline'); const x = await real(u, o); if (String(u).endsWith('/keys')) { down = sent = true; await gate; throw new TypeError('offline'); } return x; };
    ${renew(NEXT)} await until(() => sent); q('[data-shut]').click(); await until(() => /se termine/.test(q('#gMid')?.textContent)); const none = !q('#gPass'); go2(); await until(() => /peut-être/.test(q('#gMid')?.textContent)); await settled(); `;
  await manage('garden&step=pass');
  const r =
    await page(`${lost} const said = q('#gMid').textContent; window.fetch = real; location.hash = ''; await until(() => q('.tiles')); const away = !!q('#gMid');
    location.hash = 'garden'; await until(() => q('#gPass')); const door = q('#gMid')?.textContent; location.hash = ''; await until(() => q('.tiles')); location.hash = 'garden'; await until(() => q('#gPass'));
    return { none, said, away, door, again: !!q('#gMid') }`);
  assert.match(r.said, /peut-être été changée[\s\S]*avec la nouvelle/);
  assert.deepEqual([r.none, r.away, r.door, r.again], [true, false, r.said, false]);
  g = await openMine(J, none, (await readGardens(J)).mine, { passphrase: NEXT });
  // Much later, it says nothing any more.
  await visit(`${site}/#garden&step=pass`, '#gOpen');
  const old = await page(
    `${enter(NEXT)} ${lost.replaceAll(PASS, NEXT).replace(renew(NEXT), renew(PASS))} window.fetch = real; ${lateStay} location.hash = 'garden'; await until(() => q('#gPass')); Date.now = clock0; return !!q('#gMid')`,
  );
  assert.equal(old, false);
});

test('that word is for the door of that garden only', { skip }, async () => {
  await accept({ passphrase: FANNY });
  await createGarden(F, none, HERS, newCode());
  await as('fanny');
  await manage(`garden=${g.id}&step=pass`, FANNY);
  const r =
    await page(`${present(FANNY)} await until(() => q('#gChange')); const real = window.fetch; window.fetch = async () => { throw new TypeError('offline'); }; q('[data-shut]').click(); await until(() => q('#gMid'));
    window.fetch = real; location.hash = 'garden'; await until(() => q('#gPass')); const other = !!q('#gMid');
    location.hash = 'garden=${g.id}'; await until(() => q('#gPass') && location.hash.includes('=') && q('#gMid')); return { other, said: q('#gMid').textContent }`);
  assert.equal(r.other, false);
  assert.match(r.said, /rien n'a été changé/);
});

test('a new code says that the old one is to be kept until it is used; the first code does not', { skip }, async () => {
  await manage('garden&step=code');
  const text = await page(`${present()} await until(() => q('#gCheck')); return q('main').innerText`);
  assert.match(text, /ne fonctionne pas encore[\s\S]*l'ancien[\s\S]*« Utiliser ce code »/);
  await as('fanny');
  await visit(`${site}/#garden`, '#gNew');
  const first = await page(
    `type('#gNew', ${JSON.stringify(HERS)}); type('#gAgain', ${JSON.stringify(HERS)}); q('#gNew').form.requestSubmit(); await until(() => q('#gCheck')); return q('main').innerText`,
  );
  assert.doesNotMatch(first, /ne fonctionne pas encore|l'ancien/);
});

test('after a refusal, and at the second question of a passkey, the focus is where one goes on', { skip }, async () => {
  const send = f => `q('#${f} .btn').focus(); q('#${f} .btn').click(); ${saying} await wait(150); `;
  await manage('garden&step=pass');
  const r =
    await page(`await until(() => q('#gPresent')); type('#gNow', 'une tout autre phrase'); ${send('gPresent')} const now = document.activeElement.id; q('#toast').textContent = '';
    ${present()} await until(() => q('#gChange')); type('#gNew', ${JSON.stringify(NEXT)}); type('#gAgain', ${JSON.stringify(NEXT)});
    const real = window.fetch; window.fetch = async () => { throw new TypeError('offline'); }; ${send('gChange')} window.fetch = real; return [now, document.activeElement.id]`);
  assert.deepEqual(r, ['gNow', 'gNew']);
  await visit(`${site}/#garden&step=device-add`, '#gOpen');
  const on =
    await page(`${enter(PASS)} ${present()} await until(() => q('#gDeviceName')); const create = navigator.credentials.create.bind(navigator.credentials);
    navigator.credentials.create = async o => { const c = await create(o); c.getClientExtensionResults = () => ({ prf: { enabled: true } }); return c; };
    navigator.credentials.get = async () => { throw new DOMException('no', 'NotAllowedError'); };
    q('#gDevice .btn').focus(); q('#gDeviceName').form.requestSubmit(); await until(() => !q('#gDeviceName') && q('#gDeviceNo')); await wait(150); const e = document.activeElement;
    return [e.tagName, !!e.closest('#gDevices'), e.textContent.length > 20]`);
  assert.deepEqual(on, ['P', true, true]);
});

test('my own door waiting over the page of a move does not keep the garden open', { skip }, async () => {
  await accept({ passphrase: FANNY });
  await createGarden(F, none, HERS, newCode());
  await as('fanny');
  await manage(`garden=${g.id}&step=move`, FANNY);
  const r = await page(
    `${present(FANNY)} (await until(() => q('#gMove .btn'))).click(); await until(() => q('dialog #gPass')); ${late} ${door} return { said, open: !!q('[data-shut]'), dialog: !!q('dialog') }`,
  );
  assert.match(r.said, /rien n'a été changé/);
  assert.deepEqual([r.open, r.dialog], [false, false]);
  assert.equal((await theirs()).mine, null);
});

test('what was typed on a first step is forgotten after 15 minutes, even in a garden that stays open', { skip }, async () => {
  for (const [step, on] of [
    ['pass', '#gChange'],
    ['code', '#gCheck'],
    ['device-add', '#gDeviceName'],
  ]) {
    await visit(`${site}/#garden&step=${step}`, '#gOpen');
    await page(`localStorage.setItem('pissenlit-garden-delay', '0')`);
    await visit(`${site}/#garden&step=${step}`, '#gOpen');
    const r = await page(`${enter(PASS)} ${present()} await until(() => q('${on}'));
      const clock = Date.now, hide = v => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => v }); document.dispatchEvent(new Event('visibilitychange')); };
      hide(true); Date.now = () => clock() + 14 * 60000; hide(false); await wait(200); const before = !!q('${on}');
      Date.now = () => clock() + 15 * 60000 + 1000; hide(true); hide(false); await until(() => q('#gLate') && q('#gPresent')); Date.now = clock;
      return { before, at: location.hash, open: !!q('[data-shut]'), said: q('#gLate').textContent, typed: q('#gNow').value, on: document.activeElement.id }`);
    assert.match(r.said, /oublié après 15 minutes/);
    assert.deepEqual([r.before, r.at, r.open, r.typed, r.on], [true, `#garden&step=${step}`, true, '', 'gNow'], step);
  }
  await shot('30-oublie-apres-15-minutes');
  await page(`localStorage.removeItem('pissenlit-garden-delay')`);
  assert.ok(await opens({ passphrase: PASS }));
});

/** Closes only when the page is left; `later`: this long after, on a page that was out of sight or not. */
const neverCloses = async at => {
  await visit(`${site}/#${at}`, '#gOpen');
  await page(`localStorage.setItem('pissenlit-garden-delay', '0')`);
};
const later = min =>
  `window.clock0 ??= Date.now; Date.now = () => clock0() + ${min} * 60000; document.dispatchEvent(new Event('visibilitychange')); `;
test('a guest too is told why the first step is back', { skip }, async () => {
  await accept({ passphrase: FANNY });
  await as('fanny');
  await neverCloses(`garden=${g.id}`);
  await manage(`garden=${g.id}&step=pass`, FANNY);
  const r =
    await page(`${present(FANNY)} await until(() => q('#gChange')); ${later(16)} await until(() => q('#gPresent')); await settled(); Date.now = clock0; const said = q('#gLate')?.textContent;
    location.hash = 'garden=${g.id}'; await until(() => q('.choices')); location.hash = 'garden=${g.id}&step=pass'; await until(() => q('#gPresent')); localStorage.removeItem('pissenlit-garden-delay'); return { said, again: !!q('#gLate') }`);
  assert.match(r.said, /oublié après 15 minutes/);
  assert.equal(r.again, false);
});

test('typed on a first step and never sent: emptied 15 minutes after the last letter, not while it is tried', { skip }, async () => {
  await neverCloses('garden');
  for (const [step, field] of [
    ['pass', '#gNow'],
    ['forgot', '#gCode'],
    ['restore', '#gSecret'],
  ]) {
    await manage(`garden&step=${step}`);
    const r =
      await page(`await until(() => q('${field}')); type('${field}', 'des mots'); ${later(10)} type('${field}', 'des mots de plus'); ${later(24)} const before = q('${field}').value;
      ${later(26)} const after = q('${field}').value, said = q('#gLate')?.textContent; Date.now = clock0; return { before, after, said, at: location.hash, open: !!q('[data-shut]') }`);
    assert.deepEqual([r.before, r.after, r.at, r.open], ['des mots de plus', '', `#garden&step=${step}`, true], step);
    assert.match(r.said, /oublié après 15 minutes/, step);
  }
  // Being tried: it goes on.
  await manage('garden&step=pass');
  assert.equal(
    await page(
      `await until(() => q('#gNow')); hold('/garden'); ${present()} await asked('/garden'); ${later(16)} const kept = q('#gNow').value.length; free('/garden'); await until(() => q('#gChange')); Date.now = clock0; return kept`,
    ),
    PASS.length,
  );
  // The door is not a step.
  assert.equal(
    await page(
      `q('[data-shut]').click(); await until(() => q('#gPass')); type('#gPass', 'des mots'); ${later(40)} await wait(100); const v = q('#gPass').value; Date.now = clock0; return v`,
    ),
    'des mots',
  );
  // A guest's first passphrase, both times.
  await g.invite({ member: 'm-fanny' });
  const c = await g.invite({ again: true });
  await as('fanny');
  await visit(`${site}/#i=${g.id}.${c.replaceAll('-', '')}`, '#gWithKey');
  await page(`q('#gWithKey').click(); await until(() => entry('Danser sous la pluie'))`);
  await goTo(`garden=${g.id}&step=pass`, '#gChange');
  const r = await page(
    `type('#gNew', 'des mots'); type('#gAgain', 'des mots'); ${later(16)} Date.now = clock0; localStorage.removeItem('pissenlit-garden-delay'); return [q('#gNew').value, q('#gAgain').value, !!q('#gLate')]`,
  );
  assert.deepEqual(r, ['', '', true]);
});

test('a passkey made but not in use yet: too late or closed, it is said that it stays on the device', { skip }, async () => {
  const second = `${present()} await until(() => q('#gDeviceName')); const create = navigator.credentials.create.bind(navigator.credentials);
    navigator.credentials.create = async o => { const c = await create(o); c.getClientExtensionResults = () => ({ prf: { enabled: true } }); return c; };
    navigator.credentials.get = async () => { throw new DOMException('no', 'NotAllowedError'); };
    q('#gDeviceName').form.requestSubmit(); await until(() => !q('#gDeviceName') && q('#gDeviceNo')); await wait(100); `;
  await neverCloses('garden');
  await manage('garden&step=device-add');
  const said = await page(
    `${second} ${later(16)} await until(() => q('#gLate')); Date.now = clock0; localStorage.removeItem('pissenlit-garden-delay'); return q('#gLate').textContent`,
  );
  assert.match(said, /oublié après 15 minutes[\s\S]*est restée dans vos mots de passe/);
  await manage('garden&step=device-add');
  const door = await page(
    `${second} q('[data-shut]').click(); await until(() => q('#gMid') && q('#gPass')); return q('#gMid').textContent`,
  );
  assert.match(door, /^Rien n'a été activé[\s\S]*est restée dans vos mots de passe/);
  assert.deepEqual((await readGardens(J)).mine.devices, []);
});

test('a copy being put back when the garden closes: what the door says is true, and doing it again completes it, once', {
  skip,
}, async () => {
  const PHOTO = new Uint8Array(3000).map((_, i) => i * 7),
    WHOLE = ['Compter les hérissons', 'Danser sous la pluie', 'Siffler'];
  await g.save(null, 0, content('Compter les hérissons'), [PHOTO]);
  const all = await Ring.open(g);
  await (await all.add({ name: 'Mes loutres' })).save(null, 0, content('Siffler'), []);
  const file = Buffer.from(await (await makeBackup(all, (await readGardens(J)).mine)).arrayBuffer()).toString('base64');
  /** Another garden, of today; `own`: with something in it, which stays as it is. */
  const anew = async own => {
    await cdp('Page.navigate', { url: 'about:blank' });
    app.sql('DB', 'PRAGMA foreign_keys=ON; DELETE FROM dream_garden_keys; DELETE FROM dream_garden_guests; DELETE FROM dream_gardens;');
    app.sql('PL', 'DELETE FROM throttle');
    const other = await createGarden(J, none, NEXT, newCode());
    if (own) await other.save(null, 0, content('Planter un tilleul'), []);
  };
  /** What there is, as another device reads it: every entry and photo opens. */
  const there = async () => {
    const r = await Ring.open(await openMine(J, none, (await readGardens(J)).mine, { passphrase: NEXT })),
      titles = [];
    assert.equal(r.broken, 0);
    for (const x of r.every) {
      await x.load();
      for (const e of x.entries.values()) {
        titles.push(e.content.title);
        const has = e.content.title === WHOLE[0];
        assert.equal(e.content.photos?.length ?? 0, has ? 1 : 0);
        if (has) assert.deepEqual(Buffer.from(await x.photo(e.content.photos[0])), Buffer.from(PHOTO));
      }
    }
    return { titles: titles.sort(), named: r.every.map(x => x.name).filter(Boolean) };
  };
  const put = `await until(() => q('#gRestore')); { const d = new DataTransfer(); d.items.add(new File([Uint8Array.from(atob('${file}'), c => c.charCodeAt(0))], 'copie.bin')); q('#gCopyFile').files = d.files; } type('#gSecret', ${JSON.stringify(PASS)}); q('#gRestore .btn').click(); `;
  const again = `${enter(NEXT)} q('#toast').textContent = ''; ${put} await until(() => q('.choices')); ${saying} return q('#toast').textContent`;
  let cut = 0,
    partly = 0;
  // Each write in turn: made, its answer lost, or never sent; then no network. Past the last one, nothing fails.
  for (const lost of [true, false])
    for (let n = 1, whole = false; !whole; n++) {
      const what = `write ${n}, ${lost ? 'answer lost' : 'not sent'}`,
        // The second time around, in a garden that is not empty: the copy's root becomes a category of its own.
        own = !lost;
      assert.ok(n < 20, 'it ends');
      await anew(own);
      await manage('garden&step=restore', NEXT);
      const r =
        await page(`const real = window.fetch; let writes = 0, down = false, go, on; const gate = new Promise(r => (go = r)), reached = new Promise(r => (on = r));
        window.fetch = async (u, o) => { if (down) throw new TypeError('offline'); if (!o?.method || o.method === 'GET') return real(u, o); const nth = ++writes; if (nth === 1) { on(); await gate; }
          if (nth !== ${n}) return real(u, o); if (${lost}) await real(u, o); down = true; throw new TypeError('offline'); };
        ${put} await reached; ${lateStay} const open = !!q('[data-shut]'); go(); await until(() => q('#gMid') && !q('[data-shut]')); await settled(); const failure = down && !q('#gPass'), first = q('#gMid').textContent;
        window.fetch = real; location.hash = ''; await until(() => q('.tiles')); location.hash = 'garden&step=restore'; await until(() => q('#gPass')); const at = q('#gMid')?.textContent ?? null; Date.now = clock0;
        return { open, down, failure, first, at, toast: q('#toast').textContent }`);
      assert.equal(r.open, true, what);
      const now = await there(),
        mine = own ? ['Planter un tilleul'] : [],
        full = [...WHOLE, ...mine].sort();
      assert.ok(!own || now.titles.includes(mine[0]), what);
      assert.equal(new Set(now.titles).size, now.titles.length, `${what}: twice`);
      whole = !r.down;
      if (whole) {
        assert.match(r.first, /^3 entrées sont revenues\./, what);
        assert.equal(r.at, null, 'said once');
        assert.deepEqual(now.titles, full, what);
      } else {
        cut++;
        if (now.titles.length > mine.length && now.titles.length < full.length) partly++;
        assert.equal(r.failure, true, what);
        assert.match(r.first, /interrompue : elle n'est peut-être pas complète/, what);
        assert.equal(r.at, r.first, what);
      }
      const back = await page(`location.hash = ''; await until(() => q('.tiles')); location.hash = 'garden&step=restore'; ${again}`),
        had = now.titles.length - mine.length;
      assert.match(
        back,
        had === 3 ? /^Rien ne manquait\./ : had === 2 ? /^1 entrée est revenue\./ : new RegExp(`^${3 - had} entrées sont revenues`),
        what,
      );
      assert.deepEqual(await there(), { titles: full, named: ['Mes loutres'] }, what);
    }
  assert.ok(cut >= 8 && partly >= 4, `${cut} ${partly}`);
  // By the padlock, halfway: the same word, and nothing about the copy's own secret.
  await anew(false);
  await manage('garden&step=restore', NEXT);
  const shut =
    await page(`const toasts = []; new MutationObserver(() => toasts.push(q('#toast').textContent)).observe(q('#toast'), { childList: true, characterData: true, subtree: true });
    hold('/photos'); ${put} await asked('/photos'); q('[data-shut]').click(); await until(() => q('#gMid') && q('#gPass')); free('/photos'); await settled(); await wait(300); return { said: q('#gMid').textContent, toasts: toasts.filter(Boolean) }`);
  assert.match(shut.said, /interrompue/);
  assert.deepEqual(shut.toasts, []);
  await page(again);
  assert.deepEqual(await there(), { titles: WHOLE, named: ['Mes loutres'] });
});

test('no answer from the server: it may be changed, and how to know is said; nothing sent, nothing changed', { skip }, async () => {
  await manage('garden&step=pass');
  const r = await page(`${present()} await until(() => q('#gChange')); const real = window.fetch; let down = false;
    window.fetch = async (u, o) => { if (down) throw new TypeError('offline'); const x = await real(u, o); if (String(u).endsWith('/keys')) { down = true; throw new TypeError('offline'); } return x; };
    ${renew(NEXT)} const p = await until(() => q('[role=alert]')); const said = p.textContent, on = document.activeElement === p, fields = document.querySelectorAll('input').length;
    window.fetch = real; q('[data-shut]').click(); await until(() => q('#gMid')); return { said, on, fields, door: q('#gMid').textContent }`);
  assert.match(r.said, /peut-être été changée[\s\S]*avec la nouvelle/);
  assert.deepEqual([r.on, r.fields, r.door], [true, 0, r.said]);
  await shot('28-sans-reponse');
  assert.ok(await opens({ passphrase: NEXT }));
  // Down before anything is sent.
  await visit(`${site}/#garden&step=pass`, '#gOpen');
  const no = await page(
    `${enter(NEXT)} ${present(NEXT)} await until(() => q('#gChange')); const real = window.fetch; window.fetch = async () => { throw new TypeError('offline'); }; ${renew(PASS)} ${saying} window.fetch = real; return [!!q('#gChange'), !!q('[role=alert]')]`,
  );
  assert.deepEqual(no, [true, false]);
  assert.ok(await opens({ passphrase: NEXT }));
});

test('the other choice of delay leads to its step', { skip }, async () => {
  await visit(`${site}/#c=garden`, '#gOpen');
  await page(`localStorage.removeItem('pissenlit-garden-delay')`);
  await visit(`${site}/#c=garden`, '#gOpen');
  await page(`${enter(PASS)} await tap('a[data-told]'); await until(() => q('#gDelay'))`);
  await screen('delay', 'none');
});

test('the menu and the steps, in every language, on a phone', { skip }, async () => {
  try {
    for (const [i, lang] of LANGS.entries()) {
      await paper(i % 2 ? 'dark' : 'light');
      await speak(lang);
      await visit(`${site}/?${lang}#garden`, '#gOpen');
      await page(enter(PASS));
      for (const [step, on] of [
        ['', '.choices'],
        ['device', '#gDeviceAdd'],
        ['backup', '#gBackup'],
        ['restore', '#gRestore'],
        ['bin', '.card'],
        ['forgot', '#gCode'],
        ['pass', '#gPresent'],
        ['off', '#gOff'],
      ]) {
        await goTo('garden' + (step && '&step=' + step), on);
        const r = await page(
          `await settled(); return [Math.max(0, document.documentElement.scrollWidth - innerWidth), [...document.querySelectorAll('main *')].filter(e => e.getBoundingClientRect().right > innerWidth + 1).length]`,
        );
        assert.deepEqual(r, [0, 0], `${lang} ${step}`);
      }
    }
  } finally {
    await speak('fr');
    await paper('light');
  }
});
