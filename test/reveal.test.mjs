// « Show what I type », in each form of the garden, with a real touch on the box, at the size of a phone: it shows every
// secret field of its own form and no other, keeps what is typed and the cursor, and hides them again.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { cdp, page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { acceptInvite, createGarden, openMine, readGardens } from '../src/ui/garden/vault.ts';

const PASS = 'quatre canards sous la pluie',
  NEXT = 'cinq hiboux dans la neige',
  FANNY = 'la rivière est douce en juin';
let app, site, garden, invite;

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
const as = who => cdp('Network.setCookie', { name: 'pl_session', value: `t-${who}`, url: site });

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
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await cdp('WebAuthn.enable');
  await cdp('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      hasPrf: true,
    },
  });
});
after(async () => {
  await stopChrome();
  app?.stop();
});

/** A real click in the middle of an element. */
async function click(on) {
  const at = await page(
    `const e = q(${JSON.stringify(on)}); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }`,
  );
  for (const type of ['mousePressed', 'mouseReleased'])
    await cdp('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
}
/** The box of the form `id`, which has these secret fields. */
async function box(id, ...fields) {
  await page(`await until(() => q('#${id} [data-reveal]')); const d = q('#${id}').closest('details'); if (d) d.open = true;`);
  const look = () =>
    page(`const f = q('#${id}'), all = [...document.querySelectorAll('[data-secret]')], e = document.activeElement, ids = [...document.querySelectorAll('[id]')].map(x => x.id);
      return { mine: all.filter(x => f.contains(x)).map(x => [x.id, x.type, x.value]), others: all.filter(x => !f.contains(x)).map(x => x.type),
        on: f.querySelector('[data-reveal]').checked, at: [e.id, e.selectionStart, e.selectionEnd], twice: ids.filter((x, i) => ids.indexOf(x) !== i) }`);
  const typed = fields.map(f => `mots de ${f}`),
    is = type => fields.map((f, i) => [f, type, typed[i]]);
  await page(
    `${fields.map((f, i) => `type('#${f}', ${JSON.stringify(typed[i])});`).join(' ')} const e = q('#${fields[0]}'); e.focus(); e.setSelectionRange(2, 4)`,
  );
  const check = async (type, cursor = true) => {
    const s = await look();
    assert.deepEqual([s.mine, s.on, s.twice], [is(type), type === 'text', []], `${id}: ${type}`);
    assert.ok(
      s.others.every(t => t === 'password'),
      `${id}: another form is shown`,
    );
    if (cursor) assert.deepEqual(s.at, [fields[0], 2, 4], `${id}: the cursor moved`);
  };
  const touch = `#${id} .chk:has([data-reveal])`;
  await check('password');
  await click(touch);
  await check('text');
  if (process.env.SHOTS) writeFileSync(`${process.env.SHOTS}/${id}.png`, (await cdp('Page.captureScreenshot')).data, 'base64');
  await click(touch);
  await check('password');
  // Out of sight.
  await click(touch);
  await page(`Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))`);
  await check('password');
  // Sent, whatever the answer: the fields that are not secret are left empty here, and the form is not gone.
  await click(touch);
  await check('text');
  await page(
    `const f = q('#${id}'), was = f.onsubmit; f.onsubmit = e => e.preventDefault(); f.noValidate = true; f.requestSubmit(); f.onsubmit = was; f.noValidate = false`,
  );
  await check('password');
}
const fill = (id, values) =>
  page(
    `${Object.entries(values)
      .map(([f, v]) => `type('#${f}', ${JSON.stringify(v)});`)
      .join(' ')} q('#${id} .btn').click()`,
  );

test('the first passphrase', { skip }, async () => {
  await visit(site + '/#garden', '#gCreate');
  await box('gCreate', 'gNew', 'gAgain');
});

test('the door, on its page and over a form; a passphrase forgotten', { skip }, async () => {
  garden = await createGarden(wireOf('jules'), none, PASS, newCode());
  invite = await garden.invite({ member: 'm-fanny' });
  await visit(site + '/#c=garden', '#gOpen');
  await box('gOpen', 'gPass');
  await click('#gForgot');
  await box('gReset', 'gNew', 'gAgain');
  await visit(site + '/#settings', '[data-do="edit"][data-id="garden"]');
  await click('[data-do="edit"][data-id="garden"]');
  await page(`await until(() => q('dialog #gOpen'))`);
  await box('gOpen', 'gPass');
});

/** Goes to a step of « Manage », by its address. */
const step = (name, form) => page(`await go('garden&step=${name}', '#${form}')`);
test('the steps of « Manage »: each alone, hidden once closed, and the passphrase is changed', { skip }, async () => {
  await visit(site + '/#garden', '#gOpen');
  await fill('gOpen', { gPass: PASS });
  await page(`await until(() => q('.choices'))`);
  for (const name of ['code', 'device-add', 'pass']) {
    await step(name, 'gPresent');
    await box('gPresent', 'gNow');
    await page(`await go('garden', '.choices')`);
  }
  await step('restore', 'gRestore');
  await box('gRestore', 'gSecret');
  await step('pass', 'gPresent');
  await fill('gPresent', { gNow: PASS });
  await page(`await until(() => q('#gChange'))`);
  await box('gChange', 'gNew', 'gAgain');
  await click('#gChange .chk');
  await fill('gChange', { gNew: NEXT, gAgain: NEXT });
  await page(`await until(() => q('#toast').classList.contains('on') && q('.choices') && !q('[data-secret]'))`);
  const w = wireOf('jules');
  (await openMine(w, none, (await readGardens(w)).mine, { passphrase: NEXT })).close();
  await step('pass', 'gPresent');
  await click('#gPresent .chk');
  assert.equal(await page(`const e = q('#gNow'); q('[data-shut]').click(); return e.type`), 'password');
});

test('the person it is open to: the invitation, the door, and their own passphrase', { skip }, async () => {
  await as('fanny');
  await visit(`${site}/#i=${garden.id}.${invite.replaceAll('-', '')}`, '#gAccept');
  await box('gAccept', 'gNew', 'gAgain');
  const w = wireOf('fanny');
  (await acceptInvite(w, none, (await readGardens(w)).others[0], invite, FANNY)).close();
  await visit(`${site}/#garden=${garden.id}`, '#gOpen');
  await box('gOpen', 'gPass');
  await fill('gOpen', { gPass: FANNY });
  await page(`await until(() => q('.choices')); await tap('a[href$="step=pass"]'); await until(() => q('#gPresent'))`);
  await box('gPresent', 'gNow');
  await fill('gPresent', { gNow: FANNY });
  await page(`await until(() => q('#gChange'))`);
  await box('gChange', 'gNew', 'gAgain');
});
