// The « new version » bar in the page itself, in a Chrome without a window: a deploy while it is open is soon seen, never in the
// middle of what is being written, unless the server refuses this version. The service worker is the real one, on a small shell.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { page, skip, startChrome, stopChrome, visit } from './chrome.mjs';
import { startApp } from './server.mjs';
import { buildUi } from './ui.mjs';

const WORKER = readFileSync(new URL('../node_modules/descaps-common/pwa/sw.js', import.meta.url), 'utf8');
let app,
  front,
  site,
  version = 1;

/** In front of the app: its worker, and a page that says which version it is. */
async function answer(req, res) {
  const url = new URL(req.url, app.base);
  if (url.pathname === '/sw.js') {
    res.writeHead(200, { 'content-type': 'application/javascript', 'cache-control': 'no-cache' });
    return res.end(
      `const PWA = ${JSON.stringify({ app: 'pissenlit', version: `v${version}`, shell: ['/'], hashes: {}, offline: '/' })};\n${WORKER}`,
    );
  }
  const body = [];
  for await (const x of req) body.push(x);
  const { host: _, connection: __, ...headers } = req.headers,
    r = await fetch(url, { method: req.method, headers, body: body.length ? Buffer.concat(body) : undefined }),
    type = r.headers.get('content-type') ?? '';
  let sent = Buffer.from(await r.arrayBuffer());
  if (url.pathname === '/') sent = Buffer.from(sent.toString().replace('<body>', `<body data-version="${version}">`));
  res.writeHead(r.status, { 'content-type': type, 'cache-control': 'no-cache' });
  res.end(sent);
}
before(async () => {
  if (skip) return;
  await buildUi();
  app = await startApp(
    ['jules'],
    `INSERT INTO groups (id,name,created,created_by) VALUES ('PG','Famille Tremblay',$NOW,'acc-jules');
    INSERT INTO members (id,group_id,name,email,account_id,is_admin,active,in_memory,created) VALUES
      ('m-jules','PG','Jules','jules@exemple.test',NULL,1,1,0,$NOW);`,
  );
  front = createServer((req, res) => void answer(req, res).catch(() => res.destroy()));
  await new Promise(r => front.listen(0, '127.0.0.1', r));
  site = `http://localhost:${front.address().port}`;
  await startChrome(site, 't-jules');
  await visit(site + '/', '.tiles');
  await page('await navigator.serviceWorker.ready; await until(() => navigator.serviceWorker.controller)');
});
after(async () => {
  await stopChrome();
  front?.closeAllConnections();
  front?.close();
  app?.stop();
});
/** Back on the page, `ms` later. */
const back = ms => `const real = Date.now; Date.now = () => real() + ${ms}; document.dispatchEvent(new Event('visibilitychange'));`;
const bar = `const bar = () => getComputedStyle(q('.pwa-update')).display !== 'none'; `;

test('a deploy while the page is open: said on the way back to it, not over a form; « Reload » gives the new version', {
  skip,
}, async () => {
  await visit(site + '/', '.tiles');
  assert.equal(await page('return document.body.dataset.version'), '1');
  version = 2;
  const r = await page(`${bar} ${back(61_000)} await until(bar);
    await go('new', '#dreamForm'); const form = bar(); await go('', '.tiles'); return { form, home: bar() }`);
  assert.deepEqual(r, { form: false, home: true });
  await page("setTimeout(() => q('.pwa-reload').click()); return 1");
  for (let i = 0; i < 100 && (await page('return document.body.dataset.version').catch(() => '')) !== '2'; i++)
    await new Promise(r => setTimeout(r, 50));
  await visit(site + '/', '.tiles');
  assert.equal(await page('return document.body.dataset.version'), '2');
});

test('refused by the server as too old: said even over a form, and even put off before', { skip }, async () => {
  await visit(site + '/', '.tiles');
  version = 3;
  const r = await page(`${bar} ${back(61_000)} await until(bar); q('.pwa-later').click(); const off = bar();
    const get = window.fetch; window.fetch = async (u, o) => String(u).endsWith('/api/garden')
      ? new Response(JSON.stringify({ code: 'garden.oldPage', error: 'trop ancienne' }), { status: 409 }) : get(u, o);
    location.hash = 'garden'; await until(bar); await go('new', '#dreamForm'); return { off, form: bar() }`);
  assert.deepEqual(r, { off: false, form: true });
});
