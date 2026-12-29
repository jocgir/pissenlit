// When an open garden closes, with a clock and a page of our own.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const veil = new Set(),
  on = {};
let now = 1_000_000,
  tick = () => {};
const page = {
  hidden: false,
  documentElement: {
    classList: {
      toggle: (c, yes) => void (yes ? veil.add(c) : veil.delete(c)),
      add: c => void veil.add(c),
      remove: c => void veil.delete(c),
    },
  },
  addEventListener: (e, f) => void (on[e] = f),
};
Object.assign(globalThis, {
  document: page,
  addEventListener: (e, f) => void (on[e] = f),
  setInterval: f => void (tick = f),
  clearInterval: () => {},
});
Date.now = () => now;
const { delay, delayKnown, during, setDelay, UNTIL_LEFT, unwatch, watch } = await import('../src/ui/garden/lock.ts');

let closed = 0;
const start = () => {
  closed = 0;
  page.hidden = false;
  watch(() => {
    closed++;
    unwatch();
  });
};
const after = minutes => void (now += minutes * 60_000);
const show = yes => {
  page.hidden = !yes;
  on.visibilitychange();
};

test('fifteen minutes without a gesture', () => {
  start();
  after(14);
  on.pointerdown();
  after(14);
  tick();
  assert.equal(closed, 0);
  after(2);
  on.pointerdown();
  assert.equal(closed, 1, 'a late gesture does not give more time');
});
test('as long out of sight, veiled at once', () => {
  start();
  show(false);
  assert.ok(veil.has('veil'));
  after(14);
  show(true);
  assert.deepEqual([closed, veil.size], [0, 0]);
  show(false);
  after(2);
  show(true);
  assert.deepEqual([closed, veil.size], [1, 0]);
});
test('a device that slept during a request: veiled until it ends, then closed', async () => {
  start();
  let end = () => {};
  const work = during(() => new Promise(r => (end = r)));
  show(false);
  after(180);
  show(true);
  on.pointerdown();
  tick();
  assert.deepEqual([closed, veil.has('veil')], [0, true]);
  end();
  await work;
  assert.deepEqual([closed, veil.size], [1, 0]);
});
test('something short under way changes nothing', async () => {
  start();
  await during(async () => after(1));
  assert.equal(closed, 0);
  after(14.5);
  tick();
  assert.equal(closed, 1);
});
test('asleep with the page visible, during a request: veiled too', async () => {
  start();
  let end = () => {};
  const work = during(() => new Promise(r => (end = r)));
  after(480);
  tick();
  on.pointerdown();
  assert.deepEqual([closed, veil.has('veil')], [0, true]);
  end();
  await work;
  assert.deepEqual([closed, veil.size], [1, 0]);
});
test('chosen in another tab: it counts here too', () => {
  const kept = globalThis.localStorage;
  let value = '0';
  Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => value }, configurable: true, writable: true });
  on.storage({ key: null });
  start();
  after(300);
  tick();
  assert.equal(closed, 0);
  value = '5';
  on.storage({ key: 'pissenlit-garden-delay' });
  assert.equal(closed, 1);
  Object.defineProperty(globalThis, 'localStorage', { value: kept, configurable: true, writable: true });
  on.storage({ key: null });
});
test('opened once out of sight: veiled from the start', () => {
  page.hidden = true;
  watch(() => {});
  assert.ok(veil.has('veil'));
  unwatch();
});
test('the time chosen, among a few', () => {
  assert.deepEqual([delay(), delayKnown()], [15, false]);
  setDelay(5);
  assert.equal(delayKnown(), true);
  start();
  show(false);
  after(4);
  show(true);
  assert.equal(closed, 0);
  after(1.5);
  tick();
  assert.equal(closed, 1);
  setDelay(60);
  start();
  after(50);
  tick();
  assert.equal(closed, 0);
  setDelay(100_000);
  assert.equal(delay(), 15, 'anything else is the usual one');
  unwatch();
});
test('until the app is closed: never by itself, but veiled out of sight', () => {
  setDelay(UNTIL_LEFT);
  start();
  show(false);
  assert.ok(veil.has('veil'));
  after(60 * 24 * 30);
  tick();
  show(true);
  on.pointerdown();
  assert.deepEqual([closed, veil.size], [0, 0]);
  unwatch();
});
