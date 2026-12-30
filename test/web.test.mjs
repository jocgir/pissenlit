// What the server may read of the web for someone (server/web.ts): a photo or a page. A made-up internet answers in the
// place of the real one, and says what it was asked: a refusal is one only if nothing was.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from './chrome.mjs';
import { startApp } from './server.mjs';
import { UNKNOWN } from '../shared/dream.ts';
import { publicUrl, readWeb, TooBig } from '../server/web.ts';

const AT = 'https://photos.exemple.com';
let app;
const asked = [];
const to = (location, status = 302) => new Response(null, { status, headers: { location } });
/** A body that comes piece by piece, without saying its size; `end`: never, when false. */
const flow = (piece, n, end = true) => {
  let i = 0;
  return new ReadableStream({
    pull: c => (i++ < n ? c.enqueue(piece) : end ? c.close() : new Promise(() => {})),
  });
};
/** The start of a photo, and a megabyte. */
const BIG = new Uint8Array(1_000_000);
BIG.set(PNG);
const SITE = {
  '/a.png': () => new Response(PNG),
  '/moved': () => to('/a.png', 301),
  '/elsewhere': () => to('https://autre.exemple.com/a.png', 307),
  '/lower': () => to('http://photos.exemple.com/a.png'),
  '/inside': () => to('https://10.0.0.1/a.png'),
  '/inside-6': () => to('https://[::1]/a.png'),
  '/inside-name': () => to('https://localhost/a.png'),
  '/other-port': () => to('https://photos.exemple.com:8443/a.png'),
  '/other-kind': () => to('ftp://photos.exemple.com/a.png'),
  '/twice': () => to('/inside'),
  '/round': () => to('/round'),
  '/nowhere': () => new Response(null, { status: 302 }),
  '/says-photo': () => new Response('<script>1</script>', { headers: { 'content-type': 'image/png' } }),
  '/heavy': () => new Response(flow(BIG, 40), { headers: { 'content-type': 'image/png' } }),
  '/endless': () => new Response(flow(PNG, 1, false)),
  '/page': () => new Response('<title>Un kayak</title>', { headers: { 'content-type': 'text/html' } }),
  '/page-moved': () => to('/page'),
  '/page-inside': () => to('https://192.168.1.1/'),
  '/page-heavy': () =>
    new Response(flow(new TextEncoder().encode('<title>Un kayak</title>' + ' '.repeat(999_977)), 40), {
      headers: { 'content-type': 'text/html' },
    }),
};
before(async () => {
  app = await startApp(['jules'], '', q => {
    const u = new URL(q.url);
    asked.push({ url: q.url, headers: Object.fromEntries(q.headers) });
    return SITE[u.pathname]?.() ?? new Response(null, { status: 404 });
  });
  await post('/list', undefined, 'GET');
});
after(() => app?.stop());
beforeEach(() => {
  asked.length = 0;
});
const post = (path, body, method = 'POST', headers = {}) =>
  fetch(app.base + '/api' + path, {
    method,
    headers: { cookie: 'pl_session=t-jules', 'content-type': 'application/json', ...headers },
    body: body && JSON.stringify(body),
  });
const photo = async url => (await post('/photo', { url })).status;
const read = async url => (await post('/read', { url })).json();
const urls = () => asked.map(a => a.url);

const REFUSED = {
  'another protocol': ['ftp://photos.exemple.com/a.png', 'file:///etc/passwd', 'data:image/png;base64,AAAA', 'javascript:1'],
  'another port': ['https://photos.exemple.com:8443/a.png', 'http://photos.exemple.com:8080/a.png', 'https://photos.exemple.com:80/a.png'],
  'a name or a password in it': ['https://jules@photos.exemple.com/a.png', 'https://jules:mot@photos.exemple.com/a.png'],
  'private, local or reserved, in IPv4': [
    'https://127.0.0.1/', 'https://10.1.2.3/', 'https://172.16.0.1/', 'https://192.168.1.1/', 'https://169.254.169.254/',
    'https://100.64.0.1/', 'https://0.0.0.0/', 'https://224.0.0.1/', 'https://255.255.255.255/',
  ],
  'the same, written otherwise': [
    'https://2130706433/', 'https://0x7f000001/', 'https://0x7f.0.0.1/', 'https://0177.0.0.1/', 'https://127.1/', 'https://127.0.0.1./',
    'https://１２７.０.０.１/', 'https://127。0。0。1/', 'https://%31%32%37.0.0.1/',
  ],
  'in IPv6': [
    'https://[::1]/', 'https://[::]/', 'https://[fe80::1]/', 'https://[fd00::1]/', 'https://[ff02::1]/',
    'https://[::ffff:127.0.0.1]/', 'https://[::ffff:7f00:1]/', 'https://[64:ff9b::7f00:1]/', 'https://[2002:7f00:1::]/',
  ],
  'a public number too': ['https://1.1.1.1/', 'https://[2606:4700:4700::1111]/'],
  'a name that is not public': [
    'https://localhost/', 'https://LOCALHOST./', 'https://photos.localhost/', 'https://imprimante.local/', 'https://service.internal/',
    'https://nas.home.arpa/', 'https://nas.lan/', 'https://intranet/', 'https://photos.test/', 'https://photos.invalid/',
  ],
}; // biome-ignore format: one table
for (const [why, list] of Object.entries(REFUSED))
  test('refused: ' + why, async () => {
    for (const url of list) {
      assert.equal(publicUrl(url), null, url);
      assert.equal(await photo(url), 404, url);
      await (await post('/read', { url })).text();
    }
    assert.deepEqual(asked, []);
  });

test('a public address, in https, even given in http', async () => {
  for (const url of [AT + '/a.png', 'http://photos.exemple.com/a.png', 'photos.exemple.com/a.png', 'https://photos.exemple.com:443/a.png'])
    assert.equal(await photo(url), 200, url);
  assert.deepEqual(new Set(urls()), new Set([AT + '/a.png']));
});

test('redirects: followed, each checked again, and not for ever', async () => {
  for (const p of ['/moved', '/elsewhere', '/lower']) assert.equal(await photo(AT + p), 200, p);
  assert.ok(urls().every(u => u.startsWith('https://')));
  for (const p of ['/inside', '/inside-6', '/inside-name', '/other-port', '/other-kind', '/twice', '/nowhere']) {
    asked.length = 0;
    assert.equal(await photo(AT + p), 404, p);
    assert.ok(
      urls().every(u => u.startsWith(AT + '/')),
      p,
    );
  }
  asked.length = 0;
  assert.equal(await photo(AT + '/round'), 404);
  assert.equal(asked.length, 6);
});

test('refused: what is no photo, whatever it says; too big, without its size said; too slow', async () => {
  assert.equal(await photo(AT + '/says-photo'), 404);
  assert.equal(await photo(AT + '/heavy'), 413, 'and that one is said');
  const start = Date.now();
  assert.equal(await photo(AT + '/endless'), 404);
  const took = Date.now() - start;
  assert.ok(took > 9_000 && took < 20_000, `${took} ms`);
});

test('what does not begin as a photo is left there, not read to its end', async t => {
  let given = 0;
  t.mock.method(
    globalThis,
    'fetch',
    async () =>
      new Response(
        new ReadableStream({
          pull: c => {
            given++;
            c.enqueue(new Uint8Array(65_536).fill(65));
          },
        }),
      ),
  );
  t.mock.method(console, 'log', () => {});
  const want = { accept: 'image/*', max: 20_000_000, ms: 5000 };
  assert.equal(await readWeb(AT + '/text', { ...want, like: b => b[0] === 0x89 }), null);
  assert.ok(given < 5, `${given} pieces`);
  assert.equal(await readWeb(AT + '/text', want), null);
  await assert.rejects(readWeb(AT + '/text', { ...want, tell: true }), TooBig);
  assert.ok(given > 300, 'and without that, up to the most');
});

test('the site is told nothing of the person; and one signs in first', async () => {
  const mine = {
    'accept-language': 'xx-secret',
    referer: 'https://pissenlit.descaps.ca/#d=secret',
    'x-forwarded-for': '203.0.113.9',
    authorization: 'secret',
  };
  await post('/photo', { url: AT + '/a.png' }, 'POST', mine);
  await post('/read', { url: AT + '/page' }, 'POST', mine);
  assert.equal(asked.length, 2);
  for (const { headers } of asked) {
    assert.doesNotMatch(JSON.stringify(headers), /secret|t-jules|pl_session|203\.0\.113/);
    assert.deepEqual(
      Object.keys(headers).filter(h => /cookie|referer|authorization|forwarded/.test(h)),
      [],
    );
  }
  asked.length = 0;
  for (const path of ['/photo', '/read'])
    assert.equal((await post(path, { url: AT + '/a.png' }, 'POST', { cookie: '' })).status, 401, path);
  assert.deepEqual(asked, []);
});

test('a page follows the same rules; one that may not be read keeps its link', async () => {
  const page = await read(AT + '/page-moved');
  assert.deepEqual([page.title, page.url, page.blocked], ['Un kayak', AT + '/page', false]);
  assert.equal((await read(AT + '/page-heavy')).title, 'Un kayak', 'its beginning is enough');
  asked.length = 0;
  const kept = await read('https://photos.exemple.com:8443/kayak-de-mer');
  assert.deepEqual([kept.url, kept.title, kept.blocked], ['https://photos.exemple.com:8443/kayak-de-mer', 'Kayak de mer', true]);
  assert.deepEqual(asked, []);
  assert.equal((await read(AT + '/page-inside')).blocked, true);
  assert.deepEqual(urls(), [AT + '/page-inside']);
});

test('the photo of a new dream too', async () => {
  const plant = async photoUrl =>
    (await (await post('/dreams', { title: 'Un rêve', category: 'travel', since: UNKNOWN, photoUrl })).json()).photos?.length;
  assert.equal(await plant(AT + '/a.png'), 1);
  asked.length = 0;
  assert.equal(await plant('https://192.168.1.1/a.png'), 0);
  assert.deepEqual(asked, []);
});
