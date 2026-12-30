// The moving images that are no GIF: animated WebP and PNG. Read here by hand, as no browser gives their pictures everywhere: each
// is taken out as a small image of its own, which every browser opens, and drawn over those before it (lighter.ts).
import { LIMITS } from '../../shared/dream.ts';
import { imageType } from '../../shared/image.ts';

export interface Part {
  x: number;
  y: number;
  w: number;
  h: number;
  /** In milliseconds. */
  time: number;
  /** Drawn over what is there, or in its place. */
  over: boolean;
  /** What becomes of it before the next: it stays, its place is emptied, or what was there comes back. */
  after: 'stays' | 'empty' | 'back';
  image: () => Blob;
}
export interface Moving {
  width: number;
  height: number;
  parts: Part[];
}
type Bytes = Uint8Array<ArrayBuffer>;
const word = (b: Uint8Array, i: number): string => String.fromCharCode(...b.subarray(i, i + 4));

let table: Uint32Array | undefined;
/** PNG's check of a piece. */
function crc(parts: Uint8Array[]): number {
  table ??= Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });
  let c = 0xffffffff;
  for (const p of parts) for (const x of p) c = table[(c ^ x) & 255] ^ (c >>> 8);
  return ~c >>> 0;
}
const u32 = (n: number): Bytes => new Uint8Array([n >>> 24, n >>> 16, n >>> 8, n]);
function piece(type: string, data: Bytes): Bytes[] {
  const t = Uint8Array.from(type, c => c.charCodeAt(0));
  return [u32(data.length), t, data, u32(crc([t, data]))];
}
function readPng(b: Bytes): Moving | null {
  const d = new DataView(b.buffer, b.byteOffset, b.length),
    parts: Part[] = [],
    /** The colours, the same for all. */
    shared: Bytes[] = [];
  let head: Bytes | undefined,
    moves = false,
    data: Bytes[] | undefined;
  for (let i = 8; i + 12 <= b.length; ) {
    const size = d.getUint32(i),
      type = word(b, i + 4),
      at = i + 8;
    if (at + size + 4 > b.length) return null;
    const body = b.subarray(at, at + size);
    if (type === 'IHDR' && size === 13) head = body;
    else if (type === 'acTL') moves = true;
    else if (type === 'PLTE' || type === 'tRNS' || type === 'gAMA' || type === 'cHRM' || type === 'sRGB' || type === 'iCCP')
      shared.push(b.subarray(i, at + size + 4));
    else if (type === 'fcTL' && size === 26 && head) {
      const [w, h, x, y] = [4, 8, 12, 16].map(k => d.getUint32(at + k)),
        mine: Bytes[] = [],
        first = head.slice();
      new DataView(first.buffer).setUint32(0, w);
      new DataView(first.buffer).setUint32(4, h);
      data = mine;
      parts.push({
        x,
        y,
        w,
        h,
        time: (d.getUint16(at + 20) * 1000) / (d.getUint16(at + 22) || 100),
        over: b[at + 25] === 1,
        after: b[at + 24] === 1 || (b[at + 24] === 2 && !parts.length) ? 'empty' : b[at + 24] === 2 ? 'back' : 'stays',
        image: () =>
          new Blob(
            [
              b.subarray(0, 8),
              ...piece('IHDR', first),
              ...shared,
              ...mine.flatMap(x => piece('IDAT', x)),
              ...piece('IEND', new Uint8Array()),
            ],
            {
              type: 'image/png',
            },
          ),
      });
      // Those before the first of them are the picture shown where nothing moves: not one of these.
    } else if (type === 'IDAT') data?.push(body);
    else if (type === 'fdAT' && size > 4) data?.push(body.subarray(4));
    else if (type === 'IEND') return head && moves ? { width: d.getUint32(16), height: d.getUint32(20), parts } : null;
    if (parts.length > LIMITS.heavyFrames) return null;
    i = at + size + 4;
  }
  return null;
}
function readWebp(b: Bytes): Moving | null {
  const d = new DataView(b.buffer, b.byteOffset, b.length),
    u24 = (i: number): number => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16),
    parts: Part[] = [];
  if (word(b, 12) !== 'VP8X' || !(b[20] & 2)) return null;
  for (let i = 12; i + 8 <= b.length; ) {
    const size = d.getUint32(i + 4, true),
      at = i + 8;
    if (at + size > b.length) return null;
    if (word(b, i) === 'ANMF' && size > 24) {
      const flags = b[at + 15],
        inside = b.subarray(at + 16, at + size),
        // With its transparency apart, it needs a head that says so.
        head = new Uint8Array(word(inside, 0) === 'ALPH' ? 30 : 12);
      head.set(b.subarray(0, 4));
      new DataView(head.buffer).setUint32(4, head.length - 8 + inside.length, true);
      head.set(b.subarray(8, 12), 8);
      if (head.length > 12) {
        head.set(b.subarray(12, 16), 12);
        head[16] = 10;
        head[20] = 0x10;
        head.set(b.subarray(at + 6, at + 12), 24);
      }
      parts.push({
        x: 2 * u24(at),
        y: 2 * u24(at + 3),
        w: 1 + u24(at + 6),
        h: 1 + u24(at + 9),
        time: u24(at + 12),
        over: !(flags & 2),
        after: flags & 1 ? 'empty' : 'stays',
        image: () => new Blob([head, inside], { type: 'image/webp' }),
      });
      if (parts.length > LIMITS.heavyFrames) return null;
    }
    i = at + size + (size & 1);
  }
  return { width: 1 + u24(24), height: 1 + u24(27), parts };
}
/** An animated WebP or PNG; null for anything else, or when it does not move, or is not whole. */
export function readMoving(b: Uint8Array): Moving | null {
  const type = imageType(b),
    m = type === 'image/png' ? readPng(b as Bytes) : type === 'image/webp' && b.length > 30 ? readWebp(b as Bytes) : null;
  return m && m.parts.length > 1 ? m : null;
}
