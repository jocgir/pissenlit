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
const { delay, during, setDelay, unwatch, watch } = await import('../src/ui/garden/lock.ts');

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

test('ten minutes without a gesture', () => {
  start();
  after(9);
  on.pointerdown();
  after(9);
  tick();
  assert.equal(closed, 0);
  after(2);
  on.pointerdown();
  assert.equal(closed, 1, 'a late gesture does not give more time');
});
test('two minutes out of sight, veiled at once', () => {
  start();
  show(false);
  assert.ok(veil.has('veil'));
  after(0.5);
  show(true);
  assert.deepEqual([closed, veil.size], [0, 0]);
  show(false);
  after(3);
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
  after(9.5);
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
test('the time chosen, among a few', () => {
  setDelay(5);
  start();
  show(false);
  after(1.5);
  show(true);
  assert.equal(closed, 1);
  setDelay(60);
  start();
  after(50);
  tick();
  assert.equal(closed, 0);
  setDelay(100_000);
  assert.equal(delay(), 10, 'anything else is the usual one');
  unwatch();
});
