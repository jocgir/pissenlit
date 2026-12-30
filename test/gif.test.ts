// A GIF read from its bytes: whether it moves, what is kept of it, and what is too much for a phone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { imageType, readGif } from '../shared/image.ts';
import { LIMITS } from '../shared/dream.ts';
import { COMMENT, gif, XMP } from './gifs.mjs';

const has = (b: Uint8Array, s: string): boolean => Buffer.from(b).includes(Buffer.from(s, 'latin1'));

test('its frames are counted, from its bytes', () => {
  assert.equal(readGif(gif())!.frames, 4);
  assert.equal(readGif(gif({ frames: 1 }))!.frames, 1);
  for (const b of [new Uint8Array(), new Uint8Array(40), new TextEncoder().encode('GIF89a'), gif({ frames: 0 })])
    assert.equal(readGif(b), null);
  assert.equal(imageType(new TextEncoder().encode('GIF8 is not one')), null);
});

test('a comment, an XMP block and what follows the end are taken out; nothing else changes', () => {
  const b: Uint8Array = gif({ secrets: true });
  assert.ok(has(b, COMMENT) && has(b, XMP));
  const { bytes } = readGif(b)!;
  assert.ok(!has(bytes, 'Fanny') && !has(bytes, 'GPS') && !has(bytes, 'XMP'));
  assert.deepEqual(bytes, gif(), 'as if they had never been there: the frames, their times and the repeat are whole');
  assert.deepEqual(readGif(bytes)!.bytes, bytes, 'and the same again');
});

test('without its end mark it is whole; cut in a block it is not read', () => {
  assert.deepEqual(readGif(gif({ end: false }))!.bytes, gif());
  const b: Uint8Array = gif();
  for (const at of [12, 20, 30, 50, b.length - 5]) assert.equal(readGif(b.subarray(0, at)), null, String(at));
});

test('too wide, too long, too heavy, or huge once drawn: it does not fit', () => {
  assert.equal(readGif(gif())!.fits, true);
  assert.equal(readGif(gif({ size: [LIMITS.gifSide + 1, 10] }))!.fits, false);
  assert.equal(readGif(gif({ w: 1, h: 1, frames: LIMITS.gifFrames + 1 }))!.fits, false);
  const huge: Uint8Array = gif({ w: 2, h: 2, size: [1600, 1600], frames: 16 });
  assert.ok(huge.length < 2000);
  assert.equal(readGif(huge)!.fits, false);
  assert.equal(readGif(gif({ frames: 4, weight: 600_000 }))!.fits, false);
});
