// The QR code of an invitation, square by square against the codes that another encoder made (fixtures/qr.json): one for each
// size there is here, 1 to 10, and for each of the eight masks. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { qr, qrPicture } from '../src/ui/garden/qr.ts';

interface Known {
  text: string;
  mask: number;
  size: number;
  sha256: string;
}
const { whole, codes } = JSON.parse(readFileSync(new URL('fixtures/qr.json', import.meta.url), 'utf8')) as {
  whole: { text: string; mask: number; rows: string[] };
  codes: Known[];
};
const rows = (text: string, mask?: number): string[] => qr(text, mask).map(l => l.map(Number).join(''));

test('the same squares as another encoder, for every size and every mask', () => {
  assert.deepEqual(rows(whole.text, whole.mask), whole.rows);
  for (const { text, mask, size, sha256 } of codes) {
    const r = rows(text, mask);
    assert.equal(r.length, size, `${text.length} signs`);
    assert.equal(createHash('sha256').update(r.join('\n')).digest('hex'), sha256, `${text.length} signs, mask ${mask}`);
  }
  assert.deepEqual([new Set(codes.map(c => c.size)).size, new Set(codes.map(c => c.mask)).size], [10, 8]);
});
test('left to choose, one of the eight masks; too long is refused', () => {
  const { text } = codes[4],
    all = Array.from({ length: 8 }, (_, k) => rows(text, k).join());
  assert.ok(all.includes(rows(text).join()));
  assert.throws(() => qr('x'.repeat(214)), RangeError);
});
test('the picture is dark on white, with a margin of four squares', () => {
  const p = qrPicture('https://exemple.test', 'Code');
  assert.match(p, /viewBox="0 0 33 33"/);
  assert.match(p, /fill="#fff" d="M0 0h33v33H0z"/);
  assert.doesNotMatch(p.split('#000')[1], /M([0-3]|29|3\d) | ([0-3]|29|3\d)h/);
});
