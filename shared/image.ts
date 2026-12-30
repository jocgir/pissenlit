// What an image is, from its bytes: never from its name, nor from what its sender says. And a GIF read block by block, for the
// page and the server alike: whether it moves, whether it is reasonable to play, and without what it says besides.
import { LIMITS } from './dream.ts';

/** The image type of some bytes: JPEG, PNG, WebP or GIF, else null. */
export function imageType(b: Uint8Array): string | null {
  const s = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (s(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'image/webp';
  if (s(0, 6) === 'GIF87a' || s(0, 6) === 'GIF89a') return 'image/gif';
  return null;
}

export interface Gif {
  frames: number;
  /** Small enough, in its size and once drawn, for a phone to play it. */
  fits: boolean;
  /** Its pictures, their colours and times, and how often it repeats: no comment, no XMP, nothing after its end. */
  bytes: Uint8Array<ArrayBuffer>;
}
/** Reads a GIF; null when it is not one, or is cut in the middle of a block. */
export function readGif(b: Uint8Array): Gif | null {
  if (imageType(b) !== 'image/gif' || b.length < 13) return null;
  const kept: Uint8Array[] = [],
    u16 = (i: number): number => b[i] | (b[i + 1] << 8),
    /** The length of the table of colours these flags announce. */
    colours = (flags: number): number => (flags & 0x80 ? 3 << ((flags & 7) + 1) : 0);
  let at = 13 + colours(b[10]),
    width = u16(6),
    height = u16(8),
    frames = 0,
    repeats = false;
  /** The place after the pieces that start here, each with its length first, up to an empty one. */
  const after = (i: number): number => {
    while (b[i]) i += b[i] + 1;
    return i + 1;
  };
  kept.push(b.subarray(0, at));
  // Some have no end mark: what they hold is whole all the same.
  while (at < b.length && b[at] !== 0x3b) {
    const start = at;
    if (b[at] === 0x2c) {
      width = Math.max(width, u16(at + 1) + u16(at + 5));
      height = Math.max(height, u16(at + 3) + u16(at + 7));
      at = after(at + 10 + colours(b[at + 9]) + 1);
      frames++;
      kept.push(b.subarray(start, at));
    } else if (b[at] === 0x21) {
      const kind = b[at + 1];
      at = after(at + 2);
      if (kind === 0xf9) kept.push(b.subarray(start, at));
      // How often it repeats, and only that.
      else if (
        kind === 0xff &&
        !repeats &&
        b[start + 2] === 11 &&
        String.fromCharCode(...b.subarray(start + 3, start + 14)) === 'NETSCAPE2.0' &&
        b[start + 14] === 3 &&
        b[start + 15] === 1
      ) {
        repeats = true;
        kept.push(b.subarray(start, start + 18), new Uint8Array(1));
      }
    } else return null;
    if (at > b.length) return null;
  }
  if (!frames || !width || !height || at > b.length) return null;
  kept.push(new Uint8Array([0x3b]));
  const bytes = new Uint8Array(kept.reduce((n, x) => n + x.length, 0));
  let to = 0;
  for (const x of kept) {
    bytes.set(x, to);
    to += x.length;
  }
  return {
    frames,
    fits:
      bytes.length <= LIMITS.photoBytes &&
      Math.max(width, height) <= LIMITS.gifSide &&
      frames <= LIMITS.gifFrames &&
      width * height * frames <= LIMITS.gifPixels,
    bytes,
  };
}
