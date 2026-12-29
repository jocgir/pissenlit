// The garden's encryption (src/ui/garden/crypto.ts), alone. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GARDEN } from '../shared/garden.ts';
import {
  b64,
  lockWithCode,
  lockWithPassphrase,
  newCode,
  newId,
  openWithCode,
  openWithPassphrase,
  random,
  readCode,
  seal,
  sealJson,
  unb64,
  Unopened,
  unseal,
  unsealJson,
  useDataKey,
  useMaster,
  weakness,
} from '../src/ui/garden/crypto.ts';

const G = newId();
const PASS = 'quatre canards sous la pluie';

test('what is sealed opens, with a new IV each time, and only as what it is', async () => {
  const key = await useDataKey(random(32)),
    id = newId(),
    clear = { title: 'Danser sous la pluie' };
  const a = await sealJson(key, ['entry', G, 1, id, 3], clear),
    b = await sealJson(key, ['entry', G, 1, id, 3], clear);
  assert.deepEqual(await unsealJson(key, ['entry', G, 1, id, 3], a), clear);
  assert.notDeepEqual(a.subarray(1, 13), b.subarray(1, 13));
  assert.notDeepEqual(a, b);
  for (const place of [
    ['entry', G, 1, id, 2],
    ['entry', G, 1, newId(), 3],
    ['entry', G, 2, id, 3],
    ['entry', newId(), 1, id, 3],
    ['photo', G, 1, id, 3],
  ] as const)
    await assert.rejects(unseal(key, place, a), Unopened, place.join());
  await assert.rejects(unseal(await useDataKey(random(32)), ['entry', G, 1, id, 3], a), Unopened);
});

test('one bit changed anywhere, a cut or another format is refused', async () => {
  const key = await useDataKey(random(32)),
    sealed = await seal(key, ['photo', G, 1, 'x'], random(40));
  for (let i = 0; i < sealed.length; i++) {
    const c = sealed.slice();
    c[i] ^= 1;
    await assert.rejects(unseal(key, ['photo', G, 1, 'x'], c), Unopened, `byte ${i}`);
  }
  for (const n of [0, 12, 28, sealed.length - 1]) await assert.rejects(unseal(key, ['photo', G, 1, 'x'], sealed.slice(0, n)), Unopened);
});

test('the size of an entry says little of what it holds', async () => {
  const key = await useDataKey(random(32)),
    size = async (text: string) => (await sealJson(key, ['entry', G, 1, 'x', 1], { text })).length;
  assert.equal(await size(''), await size('Danser sous la pluie '.repeat(40)));
  assert.equal((await size('x'.repeat(3000))) % 1024, 29);
});

test('a passphrase opens, another does not; the accents may be typed either way', async () => {
  const raw = random(32),
    slot = await lockWithPassphrase('Forêt enchantée du nord', ['pass', G], raw);
  assert.equal(slot.iterations, GARDEN.iterations);
  assert.deepEqual(await openWithPassphrase('Forêt enchantée du nord'.normalize('NFD'), ['pass', G], slot), raw);
  await assert.rejects(openWithPassphrase('forêt enchantée du nord', ['pass', G], slot), Unopened);
  await assert.rejects(openWithPassphrase('Forêt enchantée du nord', ['pass', newId()], slot), Unopened);
  // A server that would make it quick to guess, or never end.
  for (const iterations of [1, GARDEN.minIterations - 1, GARDEN.maxIterations + 1, Number.NaN])
    await assert.rejects(openWithPassphrase('Forêt enchantée du nord', ['pass', G], { ...slot, iterations }), Unopened);
});

test('a passphrase must be long and varied', () => {
  assert.equal(weakness('pluie'), 'short');
  assert.equal(weakness('1234567890123'), 'short');
  assert.equal(weakness('aaaaaaaaaaaaaaaaaaaa'), 'simple');
  assert.equal(weakness('1987 06 24 1990 02'), 'simple');
  assert.equal(weakness(PASS), null);
  assert.equal(weakness('雨の中で踊りたいといつも夢見ています'), null);
});

test('a code opens as it is copied: small letters, no dashes, O for 0; one sign off does not', async () => {
  const raw = random(32),
    code = newCode();
  assert.match(code, /^([0-9A-HJKMNP-TV-Z]{4}-){6}[0-9A-HJKMNP-TV-Z]{4}$/);
  assert.notEqual(code, newCode());
  const sealed = await lockWithCode(code, ['recovery', G], raw);
  assert.deepEqual(await openWithCode(` ${code.toLowerCase().replace(/-/g, ' ')} `, ['recovery', G], sealed), raw);
  assert.deepEqual(readCode('oil0-OIL0-0000-0000-0000-0000-0000'), '0110011000000000000000000000');
  const other = (code[0] === 'A' ? 'B' : 'A') + code.slice(1);
  await assert.rejects(openWithCode(other, ['recovery', G], sealed), Unopened);
  for (const bad of ['', code.slice(1), code + '0', code.replace(/.$/, 'U')])
    await assert.rejects(openWithCode(bad, ['recovery', G], sealed), Unopened);
  // An invitation's bytes are not a recovery's.
  await assert.rejects(openWithCode(code, ['invite', G, 1], sealed), Unopened);
});

test('the keys in use cannot be read back, and the token says nothing of them', async () => {
  const raw = random(32),
    { key, token } = await useMaster(raw);
  assert.equal(key.extractable, false);
  await assert.rejects(crypto.subtle.exportKey('raw', key));
  assert.notEqual(token, b64(raw));
  assert.equal((await useMaster(raw)).token, token);
  assert.deepEqual(unb64(b64(raw)), raw);
});
