// The installable app: what scripts/build.mjs adds to dist/ (descaps-common's buildPwa with scripts/pwa.mjs), then its
// service worker run against a fake network. Above all: no /api response is ever cached, nor answered by the worker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LANGS } from 'descaps-common/pwa/build';
import { distFetch, loadServiceWorker } from 'descaps-common/pwa/testing';
import { buildUi } from '../scripts/build-ui.mjs';
import { buildInstallable } from '../scripts/pwa.mjs';
import { sharedHash } from '../shared/address.ts';

const ORIGIN = 'https://pissenlit.descaps.ca';
const pngSize = file => {
  const b = readFileSync(file);
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
};

/** A dist/ made from public/ (app.js stubbed when the UI is not built), with the PWA files. */
function built() {
  const dir = mkdtempSync(join(tmpdir(), 'pissenlit-pwa-'));
  cpSync(new URL('../public/', import.meta.url), dir, { recursive: true });
  if (!existsSync(join(dir, 'app.js'))) writeFileSync(join(dir, 'app.js'), '');
  return { dir, ...buildInstallable(dir) };
}

test("the icons: 192 and 512 px, maskable, Apple's 180 px", () => {
  const icons = new URL('../public/icons/', import.meta.url).pathname;
  assert.deepEqual(pngSize(join(icons, 'icon-192.png')), [192, 192]);
  assert.deepEqual(pngSize(join(icons, 'icon-512.png')), [512, 512]);
  assert.deepEqual(pngSize(join(icons, 'maskable-512.png')), [512, 512]);
  assert.deepEqual(pngSize(join(icons, 'apple-touch-icon.png')), [180, 180]);
});

test('the build writes a manifest per language, the offline page and the worker', () => {
  const { dir, shell } = built();
  for (const l of ['', ...LANGS.map(l => `.${l}`)]) {
    const m = JSON.parse(readFileSync(join(dir, `manifest${l}.webmanifest`), 'utf8'));
    assert.equal(m.name, 'Pissenlit', l);
    assert.equal(m.display, 'standalone');
    assert.equal(m.start_url, '/');
    assert.equal(m.theme_color, '#12483a');
    assert.deepEqual(m.share_target, {
      action: '/',
      method: 'GET',
      enctype: 'application/x-www-form-urlencoded',
      params: { url: 'share_url', text: 'share_text', title: 'share_title' },
    });
    assert.ok(m.description.length > 20, `${l}: ${m.description}`);
  }
  assert.match(JSON.parse(readFileSync(join(dir, 'manifest.fr.webmanifest'), 'utf8')).description, /rêves/);
  assert.ok(shell.includes('/') && shell.includes('/app.js') && shell.includes('/offline'));
  assert.ok(!shell.some(u => u.startsWith('/api')));
  rmSync(dir, { recursive: true });
});

// While a deploy spreads, each file may come from the old or the new one, and Cloudflare Pages ignores « ?v=… »: two files
// could be mixed, and the service worker would keep them so. One file cannot.
test('the page has its code and its styles in one file, so that a deploy never mixes them', async () => {
  await buildUi();
  const { dir, shell } = built();
  assert.deepEqual(
    shell.filter(u => /\.(js|css)$/.test(u) && !u.startsWith('/chunks/')),
    ['/app.js'],
  );
  assert.ok(!existsSync(join(dir, 'style.css')), 'no stylesheet of its own');
  assert.match(readFileSync(join(dir, 'app.js'), 'utf8'), /--deep: #12483a;/, 'app.js has the styles');
  rmSync(dir, { recursive: true });
});

test('no /api response is ever cached or answered by the worker', async () => {
  const { dir } = built();
  const source = readFileSync(join(dir, 'sw.js'), 'utf8');
  const files = distFetch(dir);
  // The network answers like the API: JSON, the session cookie, sometimes cacheable headers (the worker must not care).
  const sw = loadServiceWorker(source, {
    origin: ORIGIN,
    fetch: req =>
      new URL(req.url).pathname.startsWith('/api')
        ? new Response('{"signedIn":true}', { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=3600' } })
        : files(req),
  });
  await sw.install();
  await sw.activate();
  const kept = sw.puts.length;
  for (const [path, init] of [
    ['/api/session'],
    ['/api/account'],
    ['/api/account/images/3'],
    ['/api/list'],
    ['/api/dreams/abc'],
    ['/api/link/abc'],
    ['/api/dreams/abc', { mode: 'navigate' }],
    ['/api/session', { method: 'POST', body: '{}' }],
    ['/api/lang', { method: 'PUT', body: '{}' }],
    ['/api/list', { method: 'POST', body: '{}' }],
    ['/api/session', { method: 'DELETE' }],
  ]) {
    const { handled } = await sw.fetch(path, { ...init, headers: { Cookie: 'pl_session=secret' } });
    assert.equal(handled, false, `${init?.method || 'GET'} ${path}: the network, untouched`);
  }
  assert.equal(sw.puts.length, kept, 'nothing was added to a cache');
  assert.ok(!sw.puts.some(u => new URL(u).pathname.startsWith('/api')));
  assert.ok(
    sw.requests.every(r => !new URL(r.url).pathname.startsWith('/api')),
    'the worker itself never calls the API',
  );
  // A page of the app (hash routes) opens from the kept shell.
  const { handled, response } = await sw.fetch('/', { mode: 'navigate' });
  assert.ok(handled);
  assert.match(await response.text(), /<title>Pissenlit</);
  // So does what the share menu sends: the kept page, never cached under that address, which the page then reads.
  const search = '?share_title=Soupe&share_text=' + encodeURIComponent('Une soupe https://example.com/soupe') + '&share_url=';
  const shared = await sw.fetch('/' + search, { mode: 'navigate' });
  assert.ok(shared.handled);
  assert.match(await shared.response.text(), /<title>Pissenlit</);
  assert.equal(sw.puts.length, kept);
  assert.equal(sharedHash(search), 'import&url=https%3A%2F%2Fexample.com%2Fsoupe');
  rmSync(dir, { recursive: true });
});
