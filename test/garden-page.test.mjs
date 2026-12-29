// The garden's page itself, in a Chrome without a window, against the app: what is typed is never lost, whatever ends late.
// Chrome is driven through its own debugging port, without a dependency; it is the one of the machine (or CHROME=…), and on a
// machine without any these tests are skipped, except in the CI.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startApp } from './server.mjs';
import { buildUi } from '../scripts/build-ui.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { TOKEN_HEADER } from '../shared/garden.ts';
import { newCode } from '../src/ui/garden/crypto.ts';
import { createGarden, openMine, readGardens } from '../src/ui/garden/vault.ts';

const CHROME = [
  process.env.CHROME,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(p => p && existsSync(p));
const skip = !CHROME && !process.env.CI && 'no Chrome on this machine';
const PASS = 'quatre canards sous la pluie';
const sleep = ms => new Promise(r => setTimeout(r, ms));

let app, site, chrome, dir, socket, garden;
let asked = 0;
const waiting = new Map();
const cdp = (method, params = {}) =>
  new Promise((ok, no) => {
    // A page left in the middle of a script never answers.
    const late = setTimeout(() => no(new Error(`No answer: ${method}`)), 20_000);
    waiting.set(++asked, d => {
      clearTimeout(late);
      if (d.error) no(new Error(d.error.message));
      else ok(d.result);
    });
    socket.send(JSON.stringify({ id: asked, method, params }));
  });
/** Runs a script in the page, and gives what it returns. */
async function page(script) {
  const r = await cdp('Runtime.evaluate', {
    expression: `(async()=>{${script}})()`,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
/** What the scripts use: `hold` keeps the requests whose address has these words, until `free`. */
const TOOLS = `(() => {
  // From one test to the next, the page is left without being asked.
  const listen = window.addEventListener;
  window.addEventListener = (e, ...x) => { if (e !== 'beforeunload') listen.call(window, e, ...x); };
  const real = window.fetch, held = new Map();
  window.fetch = async (u, o) => {
    for (const [words, all] of held) if (String(u).includes(words)) await new Promise(r => all.push(r));
    return real(u, o);
  };
  window.hold = words => void held.set(words, []);
  window.free = words => { const all = held.get(words); held.delete(words); for (const r of all) r(); };
  window.asked = words => until(() => held.get(words).length);
  window.q = s => document.querySelector(s);
  window.wait = ms => new Promise(r => setTimeout(r, ms));
  window.until = async f => {
    for (let i = 0; i < 400; i++) { try { const v = f(); if (v) return v; } catch {} await wait(25); }
    throw new Error('waited for ' + f);
  };
  window.type = (s, v) => { const e = q(s); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); };
  window.tap = async s => (await until(() => q(s))).click();
  window.entry = t => [...document.querySelectorAll('[data-entry]')].find(b => b.querySelector('b').textContent === t);
  window.edit = async t => { (await until(() => entry(t))).click(); await tap('#gEdit'); await until(() => q('#gText')); };
  window.add = async (title, text) => { await tap('#gAdd'); await until(() => q('#gText')); type('#gTitle', title); type('#gText', text); };
  window.back = async s => { history.back(); await until(() => q(s)); };
  window.save = () => q('#gardenForm .row .btn').click();
  window.drafts = () => document.querySelectorAll('[data-resume]').length;
})();`;

const wire = {
  call: async (m, p, b, t) => JSON.parse(Buffer.from(await send(m, p, b === undefined ? undefined : JSON.stringify(b), t)).toString()),
  bytes: (p, b, t) => send(b ? 'PUT' : 'GET', p, b, t),
};
async function send(method, path, body, token) {
  const r = await fetch(app.base + '/api' + path, {
    method,
    headers: { cookie: 'pl_session=t-jules', ...(token ? { [TOKEN_HEADER]: token } : {}) },
    body,
  });
  const bytes = new Uint8Array(await r.arrayBuffer());
  if (r.ok) return bytes;
  throw Object.assign(new Error('refused'), JSON.parse(Buffer.from(bytes).toString()));
}
const none = { get: () => 0, set: () => {} };
const content = (title, text) => ({ title, text, since: UNKNOWN, status: 'someday', created: '2026-01-02T03:04:05.000Z' });
const now = async () => openMine(wire, none, (await readGardens(wire)).mine, { passphrase: PASS });
const byTitle = async t => [...(await now()).entries.values()].filter(e => e.content.title === t);

before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(['jules'], "INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');");
  // Passkeys want a name, not an address made of numbers.
  site = app.base.replace('127.0.0.1', 'localhost');
  garden = await createGarden(wire, none, PASS, newCode());
  for (const t of ['Alpha', 'Bêta', 'Delta']) await garden.save(null, 0, content(t, 'premier texte'), []);
  const bin = await garden.save(null, 0, content('Jetée', ''), []);
  await garden.remove(bin, 1);
  dir = mkdtempSync(join(tmpdir(), 'pissenlit-chrome-'));
  chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${dir}`,
      '--no-first-run',
      ...(process.env.CI ? ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] : []),
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );
  let target,
    told = '';
  chrome.stderr.on('data', x => (told += x));
  // The first start on a new machine takes long.
  for (let i = 0; i < 600 && !target && chrome.exitCode === null; i++) {
    await sleep(100);
    try {
      const port = readFileSync(join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0];
      target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page');
    } catch {}
  }
  assert.ok(target, `Chrome did not start: ${told}`);
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise(r => (socket.onopen = r));
  socket.onmessage = m => {
    const d = JSON.parse(m.data);
    if (d.id) {
      waiting.get(d.id)?.(d);
      waiting.delete(d.id);
    } else if (d.method === 'Page.javascriptDialogOpening') void cdp('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});
  };
  await cdp('Page.enable');
  await cdp('Network.setCookie', { name: 'pl_session', value: 't-jules', url: site });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: TOOLS });
});
after(async () => {
  socket?.close();
  if (chrome) {
    const gone = new Promise(r => chrome.once('exit', r));
    chrome.kill();
    await gone;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  app?.stop();
});
beforeEach(async () => {
  if (skip) return;
  await cdp('Page.navigate', { url: 'about:blank' });
  await cdp('Page.navigate', { url: site + '/#garden' });
  for (let i = 0; i < 100 && !(await page("return location.href !== 'about:blank' && !!window.tap").catch(() => false)); i++)
    await sleep(50);
  await page(
    `await until(() => q('#gPass')); q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('#gAdd'))`,
  );
});

test('two drafts of the same entry: both are kept, and saving one leaves the other', { skip }, async () => {
  const r = await page(`
    await edit('Alpha'); type('#gText', 'un long brouillon'); await back('#gEdit');
    await tap('#gEdit'); await until(() => q('#gText')); const fresh = q('#gText').value;
    type('#gText', 'un autre'); await back('#gEdit'); await back('#gAdd');
    const two = drafts(); q('[data-resume]').click(); await until(() => q('#gText'));
    const first = q('#gText').value; type('#gText', first + ' fini'); save(); await until(() => q('#gAdd') && drafts() === 1);
    q('[data-resume]').click(); await until(() => q('#gText')); return { fresh, two, first, second: q('#gText').value }`);
  assert.deepEqual(r, { fresh: 'premier texte', two: 2, first: 'un long brouillon', second: 'un autre' });
  assert.equal((await byTitle('Alpha'))[0].content.text, 'un long brouillon fini');
});

test('a slow save: the draft written further meanwhile stays', { skip }, async () => {
  const r = await page(`
    hold('/changes'); await add('Lente', 'un'); save(); await asked('/changes'); await back('[data-resume]');
    q('[data-resume]').click(); await until(() => q('#gText')); type('#gText', 'un et bien plus'); await back('[data-resume]');
    free('/changes'); await until(() => entry('Lente')); await wait(200);
    const left = drafts(); q('[data-resume]').click(); await until(() => q('#gText')); return { left, text: q('#gText').value }`);
  assert.deepEqual(r, { left: 1, text: 'un et bien plus' });
  assert.equal((await byTitle('Lente'))[0].content.text, 'un');
});

test('a delete, or a restore, that ends while something else is typed leaves it alone', { skip }, async () => {
  const typed = `const n = q('#gTitle')?.value + ' / ' + q('#gText')?.value; `;
  const r = await page(`
    hold('/changes'); (await until(() => entry('Delta'))).click(); await tap('#gDelete'); await asked('/changes'); await back('#gAdd');
    await add('Neuve', 'une page entière'); free('/changes'); await until(() => q('#toast').classList.contains('on')); await wait(300);
    ${typed} return n`);
  assert.equal(r, 'Neuve / une page entière');
  const s = await page(`
    await back('#gAdd'); const gone = !entry('Delta'), kept = drafts(); await tap('#gManage'); await until(() => q('[data-restore]'));
    hold('/changes'); q('[data-restore]').click(); await asked('/changes'); await back('#gAdd');
    await add('Autre', 'encore une page'); free('/changes'); await until(() => q('#toast').classList.contains('on')); await wait(300);
    ${typed} return { gone, kept, n }`);
  assert.deepEqual(s, { gone: true, kept: 1, n: 'Autre / encore une page' });
});

test('photos chosen and saved at once, or left at once, are there', { skip }, async () => {
  const choose = `
    const c = document.createElement('canvas'); c.width = 3000; c.height = 2000; const x = c.getContext('2d');
    for (let i = 0; i < 1500; i++) { x.fillStyle = 'hsl(' + ((i * 37) % 360) + ' 80% 50%)'; x.fillRect((i * 97) % 3000, (i * 61) % 2000, 90, 90); }
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.95)), t = new DataTransfer();
    for (const n of [1, 2]) t.items.add(new File([b], n + '.jpg', { type: 'image/jpeg' }));
    const f = q('#gFile'); f.files = t.files; f.dispatchEvent(new Event('change', { bubbles: true })); `;
  await page(`await add('Photos', ''); ${choose} save(); await until(() => entry('Photos'))`);
  assert.equal((await byTitle('Photos'))[0].content.photos.length, 2);
  const n = await page(`await add('Photos laissées', ''); ${choose} await back('[data-resume]'); q('[data-resume]').click();
    await until(() => q('#gText')); return document.querySelectorAll('.gphotos .ph').length`);
  assert.equal(n, 2);
});

test('« keep both », then Escape: nothing typed after it goes away', { skip }, async () => {
  await page(`await edit('Bêta'); type('#gText', 'le mien')`);
  const g = await now(),
    e = [...g.entries.values()].find(x => x.content.title === 'Bêta');
  await g.save(e.id, e.version, content('Bêta', 'le leur'), []);
  await page(`save(); await until(() => q('#gBoth')); hold('/changes'); q('#gBoth').click(); await asked('/changes')`);
  for (const type of ['keyDown', 'keyUp', 'keyDown', 'keyUp'])
    await cdp('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  assert.equal(await page(`const still = q('#gardenForm').inert; free('/changes'); await until(() => q('#gAdd')); return still`), true);
  assert.deepEqual((await byTitle('Bêta')).map(x => x.content.text).sort(), ['le leur', 'le mien']);
});

test('nothing of an entry stays on screen while the next page comes', { skip }, async () => {
  const r = await page(`
    (await until(() => entry('Alpha'))).click(); await until(() => q('.gtitle')); hold('/api/'); location.hash = 'settings'; await wait(400);
    const left = document.body.innerText.includes('Alpha'); free('/api/'); await until(() => !q('main')?.classList.contains('garden') && q('main')); return left`);
  assert.equal(r, false);
});

/** A device's Face ID, played by Chrome. */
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
const told = "document.querySelector('#toast').textContent";
const turnOn = (then = "await until(() => q('[data-device]'))") => `
  q('#toast').textContent = '';
  if (!q('#gDevice')) await tap('#gManage');
  await until(() => q('#gDevicePass')); q('#gDevicePass').value = ${JSON.stringify(PASS)}; q('#gDevice .btn').click();
  await until(() => q('#gDeviceName')); const suggested = q('#gDeviceName').value; type('#gDeviceName', 'Mon appareil');
  q('#gDevice .btn').click(); ${then};`;
const slots = async () => (await readGardens(wire)).mine.devices;

test('Face ID turned on, then it opens the garden; taken out, it no longer does', { skip }, async () => {
  const face = await faceId();
  try {
    const on = await page(`${turnOn()} return { suggested, name: q('[data-device]').parentElement.querySelector('b').textContent,
      kept: JSON.stringify([localStorage, sessionStorage]), dbs: (await indexedDB.databases()).length }`);
    assert.equal(on.name, 'Mon appareil');
    assert.ok(on.suggested);
    assert.equal(on.dbs, 0);
    const [slot] = await slots(),
      [key] = await face.keys();
    assert.equal(Buffer.from(key.credentialId, 'base64').toString('base64url'), slot.id);
    assert.equal(key.rpId, 'localhost', 'this host, and not one above it');
    assert.equal(key.isResidentCredential, true);
    assert.ok(!on.kept.includes(slot.id) && !on.kept.includes(slot.wrap), 'nothing of it in the browser');
    // Closed, then opened without a word typed.
    const opened = await page(`q('#gClose').click(); await until(() => q('#gKey') && !q('#gKeyBox').hidden); const pass = !!q('#gPass');
      q('#gKey').click(); await until(() => q('#gAdd')); return { pass, n: document.querySelectorAll('[data-entry]').length }`);
    assert.equal(opened.pass, true, 'the passphrase is still asked for beside it');
    assert.equal(opened.n, (await now()).entries.size);
    // The same device twice: said, and nothing more is made.
    assert.match(await page(`${turnOn(`await until(() => ${told})`)} return ${told}`), /passkey|clé d'accès/);
    assert.equal((await slots()).length, 1);
    // The person is not recognised: closed.
    await face.set(false);
    const not = await page(`q('#gClose').click(); await until(() => q('#gKey') && !q('#gKeyBox').hidden); q('#toast').textContent = '';
      q('#gKey').click(); await until(() => ${told}); return { said: ${told}, open: !!q('#gAdd') }`);
    assert.equal(not.open, false);
    assert.ok(not.said);
    await face.set(true);
    // Taken out from another device while this page shows its button.
    await (await now()).removeDevice(slot.id);
    const out = await page(
      `q('#toast').textContent = ''; q('#gKey').click(); await until(() => ${told}); return { said: ${told}, open: !!q('#gAdd') }`,
    );
    assert.equal(out.open, false);
    // And the passphrase opens as before.
    assert.equal(
      await page(`q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen .btn').click(); await until(() => q('#gAdd')); return true`),
      true,
    );
  } finally {
    await face.gone();
  }
});

test('a device that does not give the secret: said, and nothing is turned on', { skip }, async () => {
  const face = await faceId({ hasPrf: false });
  try {
    const said = await page(`${turnOn(`await until(() => ${told})`)} return ${told}`);
    assert.match(said, /secret/);
    assert.deepEqual(await slots(), []);
  } finally {
    await face.gone();
  }
});

test('the wrong passphrase, or a garden closed halfway, turns nothing on', { skip }, async () => {
  const face = await faceId();
  try {
    const r =
      await page(`await tap('#gManage'); await until(() => q('#gDevicePass')); q('#gDevicePass').value = 'une tout autre phrase'; q('#gDevice .btn').click();
      await until(() => ${told}); const said = ${told}, asked = !!q('#gDeviceName'); q('#toast').textContent = '';
      q('#gDevicePass').value = ${JSON.stringify(PASS)}; q('#gDevice .btn').click(); await until(() => q('#gDeviceName'));
      q('#gClose').click(); await until(() => q('#gPass')); return { said, asked, button: !!q('#gKey') }`);
    assert.ok(r.said);
    assert.deepEqual([r.asked, r.button], [false, false]);
    assert.deepEqual([await slots(), await face.keys()], [[], []]);
  } finally {
    await face.gone();
  }
});

test('without any such lock on the device, the page says so and the passphrase is enough', { skip }, async () => {
  const r = await page(
    `await tap('#gManage'); await until(() => q('#gDevices p:nth-of-type(2)')?.textContent !== '…'); return !!q('#gDevicePass')`,
  );
  assert.equal(r, false);
});

test('a secret only given when asked again: one more answer, and it opens', { skip }, async () => {
  const face = await faceId();
  try {
    await page(`const real = navigator.credentials.create.bind(navigator.credentials);
      navigator.credentials.create = async o => { const c = await real(o); c.getClientExtensionResults = () => ({ prf: { enabled: true } }); return c; };
      ${turnOn()} q('#gClose').click(); await until(() => q('#gKey') && !q('#gKeyBox').hidden); q('#gKey').click(); await until(() => q('#gAdd'))`);
    assert.equal((await slots()).length, 1);
    await (await now()).removeDevice((await slots())[0].id);
  } finally {
    await face.gone();
  }
});

test('opened with the passphrase while the passkey is slow to answer: what is typed stays', { skip }, async () => {
  const face = await faceId();
  try {
    const r = await page(`${turnOn()} q('#gClose').click(); await until(() => q('#gKey') && !q('#gKeyBox').hidden);
      const real = navigator.credentials.get.bind(navigator.credentials); let answer; const wait1 = new Promise(r => (answer = r));
      navigator.credentials.get = async o => { const c = await real(o); await wait1; return c; };
      q('#gKey').click(); q('#gPass').value = ${JSON.stringify(PASS)}; q('#gOpen').requestSubmit(); await add('En cours', 'des mots');
      answer(); await wait(800); return q('#gText')?.value`);
    assert.equal(r, 'des mots');
  } finally {
    await (await now()).removeDevice((await slots())[0].id);
    await face.gone();
  }
});

test('a device turned on elsewhere since the page was drawn: known, and its passkey is not replaced', { skip }, async () => {
  const face = await faceId();
  try {
    await page(turnOn());
    const [first] = await slots();
    // The page as it was before: its list is empty.
    const said = await page(`q('[data-home]').click(); await until(() => q('#gAdd')); const real = window.fetch; let once = true;
      window.fetch = async (u, o) => { const r = await real(u, o); if (!once || !String(u).endsWith('/api/garden')) return r;
        const v = await r.json(); v.mine.devices = []; if (q('#gDevicePass')) once = false; return new Response(JSON.stringify(v)); };
      await tap('#gManage'); await until(() => q('#gDevicePass')); once = false; const listed = document.querySelectorAll('[data-device]').length;
      ${turnOn(`await until(() => ${told})`)} return { listed, said: ${told} }`);
    assert.equal(said.listed, 0);
    assert.match(said.said, /passkey|clé d'accès/);
    assert.deepEqual([(await slots()).map(d => d.id), (await face.keys()).length], [[first.id], 1]);
  } finally {
    await (await now()).removeDevice((await slots())[0].id);
    await face.gone();
  }
});

test('no answer from the server while turning on: the passkey it may have kept is left alone', { skip }, async () => {
  const face = await faceId();
  try {
    await page(`const real = window.fetch; let down = false;
      window.fetch = async (u, o) => { if (down) throw new TypeError('offline'); const r = await real(u, o); if (String(u).endsWith('/devices')) { down = true; throw new TypeError('offline'); } return r; };
      ${turnOn(`await until(() => ${told})`)}`);
    const [slot] = await slots(),
      keys = await face.keys();
    assert.deepEqual(
      keys.map(k => Buffer.from(k.credentialId, 'base64').toString('base64url')),
      [slot.id],
    );
  } finally {
    await (await now()).removeDevice((await slots())[0].id);
    await face.gone();
  }
});

test('given up before the second answer: said, with what stays on the device', { skip }, async () => {
  const face = await faceId();
  try {
    const half = `navigator.credentials.create = async o => { const c = await create(o); c.getClientExtensionResults = () => ({ prf: { enabled: true } }); return c; };`,
      left = await page(`const create = navigator.credentials.create.bind(navigator.credentials); ${half}
        navigator.credentials.get = async () => { throw new DOMException('no', 'NotAllowedError'); };
        { ${turnOn("await until(() => !q('#gDeviceName') && q('#gDeviceNo'))")} } q('#gDeviceNo').click(); await until(() => ${told}); const cancelled = ${told}; q('#toast').textContent = '';
        navigator.credentials.get = async () => ({ rawId: new ArrayBuffer(16), response: { authenticatorData: new Uint8Array(37).fill(4).buffer }, getClientExtensionResults: () => ({}) });
        await until(() => q('#gDevicePass')); { ${turnOn(`await until(() => ${told})`)} } return [cancelled, ${told}]`);
    for (const said of left) assert.match(said, /Pissenlit/);
    assert.deepEqual(await slots(), []);
  } finally {
    await face.gone();
  }
});
