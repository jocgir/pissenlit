// The place of a dream among one's priorities (shared/dream.ts): always between its two neighbours, however often things move.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareRanks, lastRank, placeBeside, rankAt, rankOf } from '../shared/dream.ts';

const NOW = '2026-06-01T00:00:00.000Z';
let seed = 7;
const upTo = (n: number): number => {
  seed = (seed * 48271) % 2147483647;
  return seed % n;
};
const id = (n: number): string => `${String(n).padStart(4, '0')}abcdefghijkl`;

test('put anywhere, thousands of times, it is where it was put', () => {
  // Several added at the very same moment.
  const all = Array.from({ length: 12 }, (_, n) => ({ id: id(n), created: `2026-01-0${1 + (n % 3)}T00:00:00.000Z`, rank: '' }));
  let order = [...all].sort((a, b) => compareRanks(rankOf(a), rankOf(b)));
  for (let i = 0; i < 5000; i++) {
    const [d] = order.splice(upTo(order.length), 1),
      at = i % 3 ? upTo(order.length + 1) : i % 2 ? 0 : 5;
    d.rank = rankAt(order.map(rankOf), at, d.id, new Date(Date.parse(NOW) + i).toISOString());
    order.splice(at, 0, d);
    assert.deepEqual(
      [...all].sort((a, b) => compareRanks(rankOf(a), rankOf(b))).map(x => x.id),
      order.map(x => x.id),
      `move ${i}`,
    );
    // And one added now is the last.
    assert.ok(order.every(x => rankOf(x) < lastRank('new', '2027-01-01T00:00:00.000Z')));
  }
  assert.ok(Math.max(...all.map(d => d.rank.length)) < 200, `${Math.max(...all.map(d => d.rank.length))}`);
  order = [];
});

test('beside one that is no longer there: nowhere; after one whose clock was ahead, still after', () => {
  const [a, b] = [0, 1].map(n => ({ id: id(n), created: `203${n}-01-01T00:00:00.000Z` }));
  assert.equal(placeBeside([a, b], { after: 'gone' }, 'me', NOW), null);
  assert.ok(placeBeside([a, b], { after: b.id }, 'me', NOW)! > rankOf(b));
  const mid = placeBeside([b, a], { before: b.id }, 'me', NOW)!;
  assert.ok(rankOf(a) < mid && mid < rankOf(b));
  // Two in the same gap, on two devices, are not at the same place.
  assert.notEqual(rankAt([rankOf(a), rankOf(b)], 1, 'aaaa1', NOW), rankAt([rankOf(a), rankOf(b)], 1, 'bbbb1', NOW));
});

test('two at the very same place: what goes between them goes right after both, not to the end', () => {
  const [x, y] = ['2026-01-01T00:00:00.000Z x', '2026-01-02T00:00:00.000Z y'],
    r = rankAt([x, x, y], 1, 'dddd', NOW);
  assert.ok(x < r && r < y);
});

test('after a clock that was ahead, again and again: at the end each time, and never longer', () => {
  const all = ['2031-01-01T00:00:00.000Z first'];
  for (let i = 0; i < 300; i++) all.push(rankAt(all, all.length, id(i), NOW));
  assert.deepEqual([...all].sort(compareRanks), all);
  assert.ok(all.at(-1)!.length < 60, all.at(-1));
});
