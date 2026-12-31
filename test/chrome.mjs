// The app's page in a Chrome without a window, driven through its own debugging port, without a dependency. It is the one of
// the machine (or CHROME=…); on a machine without any, the tests that need it are skipped, except in the CI.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keep, release } from './keeper.mjs';

const CHROME = [
  process.env.CHROME,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(p => p && existsSync(p));
export const skip = !CHROME && !process.env.CI && 'no Chrome on this machine';
export const sleep = ms => new Promise(r => setTimeout(r, ms));

let chrome, dir, socket;
let asked = 0;
const waiting = new Map();
export const cdp = (method, params = {}) =>
  new Promise((ok, no) => {
    // A page left in the middle of a script never answers. The error is made now, to say which line asked.
    const silent = new Error(`No answer: ${method}`);
    const late = setTimeout(() => no(silent), 20_000);
    waiting.set(++asked, d => {
      clearTimeout(late);
      if (d.error) no(new Error(d.error.message));
      else ok(d.result);
    });
    socket.send(JSON.stringify({ id: asked, method, params }));
  });
/** Runs a script in the page, and gives what it returns. */
export async function page(script) {
  const r = await cdp('Runtime.evaluate', {
    expression: `(async()=>{${script}})()`,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
/** What the scripts use: `hold` keeps the requests whose address has these words, until `free`; `settled` waits for them all. */
const TOOLS = `(() => {
  // From one test to the next, the page is left without being asked; leaves() says whether it would be.
  const asks = [];
  window.leaves = () => { const e = new Event('beforeunload', { cancelable: true }); for (const f of asks) f(e); return !e.defaultPrevented; };
  const listen = window.addEventListener;
  window.addEventListener = (e, ...x) => { if (e === 'beforeunload') asks.push(x[0]); else listen.call(window, e, ...x); };
  const real = window.fetch, held = new Map();
  let busy = 0;
  window.fetch = async (u, o) => {
    busy++;
    try {
      for (const [words, all] of held) if (String(u).includes(words)) await new Promise(r => all.push(r));
      return await real(u, o);
    } finally { busy--; }
  };
  // One save goes after another: over once nothing has been asked for a while.
  window.settled = async () => { for (let n = 0; n < 12;) { await wait(25); n = busy ? 0 : n + 1; } };
  window.hold = words => void held.set(words, []);
  window.free = words => { const all = held.get(words); held.delete(words); for (const r of all) r(); };
  window.asked = words => until(() => held.get(words).length);
  window.q = s => document.querySelector(s);
  window.wait = ms => new Promise(r => setTimeout(r, ms));
  window.until = async f => {
    for (let i = 0; i < 400; i++) { try { const v = f(); if (v) return v; } catch {} await wait(25); }
    // What the page says of it: a server that did not answer looks like anything else from here.
    const b = q('dialog form .btn') ?? q('main form .btn');
    throw new Error('waited for ' + f + ' | the page says: « ' + (q('#toast')?.textContent ?? '') + ' » | the form’s button: ' + (b ? (b.disabled ? 'off' : 'on') : 'none'));
  };
  window.type = (s, v) => { const e = q(s); e.value = v; e.dispatchEvent(new Event('input', { bubbles: true })); };
  window.tap = async s => (await until(() => q(s))).click();
  window.entry = t => [...document.querySelectorAll('.list a')].find(b => b.querySelector('b').textContent === t);
  // The form of a dream, for the drafts begun there: nothing leads to it from its page.
  window.toForm = async () => { await until(() => q('.dream')); location.hash = location.hash.replace(/#.*/, '#edit=' + new URLSearchParams(location.hash.slice(1)).get('d')); };
  window.edit = async t => { (await until(() => entry(t))).click(); await toForm(); await until(() => q('#why')); };
  window.add = async (title, text) => { await tap('a[href="#new&c=garden"]'); await until(() => q('#why')); type('#title', title); type('#why', text); };
  window.go = async (h, s) => { location.hash = h; return until(() => q(s)); };
  // Whom to share with, by typing; and taken away, by the × of their chip.
  window.chosen = s => [...document.querySelectorAll(s + ' .pick [data-id]')].map(b => b.dataset.id);
  window.pick = (s, name) => {
    const f = q(s + ' [data-typed]'), press = key => f.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    f.focus(); f.value = name; f.dispatchEvent(new Event('input', { bubbles: true })); press('Enter');
  };
  window.save = () => q('#dreamForm .btn:not([type=button])').click();
  window.drafts = () => document.querySelectorAll('[data-resume]').length;
})();`;
/** Opens an address, and waits until these are on the page. */
export async function visit(url, ...ready) {
  await cdp('Page.navigate', { url: 'about:blank' });
  await cdp('Page.navigate', { url });
  for (let i = 0; i < 400; i++) {
    if (await page(`return location.href !== 'about:blank' && !!window.tap && ${JSON.stringify(ready)}.every(q)`).catch(() => false))
      return;
    await sleep(50);
  }
  assert.fail(`${url} did not open`);
}
export const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);
/** Drags files, or what another site's page gives, over the middle of an element; `drop`: and lets go there. */
export async function drag(on, { files = [], items = [] }, drop = true) {
  const at = await page(
    `const e = q('${on}'); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }`,
  );
  const data = { files, items, dragOperationsMask: 1 };
  for (const type of ['dragEnter', 'dragOver', ...(drop ? ['drop'] : [])]) await cdp('Input.dispatchDragEvent', { type, ...at, data });
}

/** Started once and closed before the tests: the first start on a new machine takes long, and several files would wait for it at once. */
export async function warmChrome() {
  if (skip) return;
  await startChrome('http://127.0.0.1', 'nobody');
  await page("document.body.textContent = 'ready'; await new Promise(r => document.createElement('canvas').toBlob(r))");
  await stopChrome();
}

/** Opens it, signed in to the app as this session. */
export async function startChrome(base, session) {
  dir = mkdtempSync(join(tmpdir(), 'pissenlit-chrome-'));
  keep(dir);
  chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${dir}`,
      '--no-first-run',
      // Without the graphics card: a Mac whose screen turns off takes it away, and pictures are then never drawn.
      '--disable-gpu',
      ...(process.env.CI ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
      'about:blank',
    ],
    // A group of its own, stopped whole by the keeper: Chrome is many processes.
    { stdio: ['ignore', 'ignore', 'pipe'], detached: true },
  );
  keep(-chrome.pid);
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
  // Chrome may take its window for hidden: timers slow down, and a dialog never says that it is closed.
  await cdp('Emulation.setFocusEmulationEnabled', { enabled: true });
  await cdp('Network.setCookie', { name: 'pl_session', value: session, url: base });
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: TOOLS });
  return { pid: chrome.pid, dir };
}
export async function stopChrome() {
  socket?.close();
  if (!chrome) return;
  // One that stopped by itself says so no more.
  if (chrome.exitCode === null && chrome.signalCode === null) {
    const gone = new Promise(r => chrome.once('exit', r));
    chrome.kill();
    const late = setTimeout(() => chrome.kill('SIGKILL'), 5000);
    await gone;
    clearTimeout(late);
  }
  release(-chrome.pid);
  // Else the keeper erases it: what else is to be stopped does not wait for it.
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    release(dir);
  } catch {}
}
