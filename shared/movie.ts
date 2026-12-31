// A photo that moves, made from a GIF too heavy to be kept: a JPEG, its first picture, with a short silent video right after its
// end, in the same bytes (as phones do for their own moving photos). What only knows photos shows the JPEG and never looks
// further: pages from before this, backups, other apps. The video is an MP4 as ours are and nothing else is let through: one
// track of H.264 pictures, no sound, no place for words. What the pictures themselves hold is the encoder's, and not read.
import { LIMITS } from './dream.ts';

export interface Movie {
  /** Where the photo ends and the video starts. */
  at: number;
  width: number;
  height: number;
  frames: number;
  /** In seconds. */
  lasts: number;
}
/** The place after a JPEG's end mark; 0 when it has none. */
export function jpegEnd(b: Uint8Array): number {
  if (b[0] !== 0xff || b[1] !== 0xd8) return 0;
  let i = 2;
  while (i + 1 < b.length) {
    if (b[i] !== 0xff) return 0;
    const m = b[i + 1];
    if (m === 0xff) {
      i++;
      continue;
    }
    if (m === 0xd9) return i + 2;
    if (i + 3 >= b.length) return 0;
    i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    // The picture itself: up to the next mark that is neither a filler nor a restart.
    if (m === 0xda) while (i + 1 < b.length && !(b[i] === 0xff && b[i + 1] !== 0 && !(b[i + 1] >= 0xd0 && b[i + 1] <= 0xd7))) i++;
  }
  return 0;
}

// ---- The video: how ours are written, and so how they are recognized ----

const u32 = (...n: number[]): number[] => n.flatMap(x => [(x >>> 24) & 255, (x >>> 16) & 255, (x >>> 8) & 255, x & 255]);
const u16 = (...n: number[]): number[] => n.flatMap(x => [(x >> 8) & 255, x & 255]);
const word = (s: string): number[] => [...s].map(c => c.charCodeAt(0));
const box = (type: string, ...parts: ArrayLike<number>[]): number[] => {
  const body = parts.flatMap(p => Array.from(p));
  return [...u32(body.length + 8), ...word(type), ...body];
};
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);
/** All there is to know of a video but its pictures. The times are in hundredths of a second. */
interface Head {
  width: number;
  height: number;
  /** The encoder's (avcC). */
  settings: Uint8Array;
  /** How long each stays, in the order they show; and how much later each shows than it is read. */
  lengths: number[];
  offsets: number[];
  /** Those drawn from nothing, counted from 1. */
  keys: number[];
  sizes: number[];
}
/** The numbers one after the other that are the same, as « so many of this ». */
const runs = (list: number[]): number[] => {
  const all: [number, number][] = [];
  for (const x of list) {
    const last = all.at(-1);
    if (last?.[1] === x) last[0]++;
    else all.push([1, x]);
  }
  return u32(all.length, ...all.flat());
};
/** What comes before the pictures. Those kept already are read by writing it again: a change here must still write them so. */
export function movieHead({ width, height, settings, lengths, offsets, keys, sizes }: Head): Uint8Array {
  const lasts = lengths.reduce((n, x) => n + x, 0),
    look = box(
      'avc1',
      u32(0),
      u16(0, 1),
      u32(0, 0, 0, 0),
      u16(width, height),
      u32(0x480000, 0x480000, 0),
      u16(1),
      new Uint8Array(32),
      u16(24, 0xffff),
      box('avcC', settings),
      // Its colours: BT.709 with the curve of sRGB, as pages have, 0 to 255 (lighter.ts).
      box('colr', word('nclx'), u16(1, 13, 1), [0x80]),
    );
  const moov = (start: number): number[] =>
    box(
      'moov',
      box('mvhd', u32(0, 0, 0, 100, lasts, 0x10000), u16(0x100, 0), u32(0, 0), MATRIX, u32(0, 0, 0, 0, 0, 0, 2)),
      box(
        'trak',
        box('tkhd', u32(3, 0, 0, 1, 0, lasts, 0, 0, 0, 0), MATRIX, u32(width << 16, height << 16)),
        box(
          'mdia',
          box('mdhd', u32(0, 0, 0, 100, lasts), u16(0x55c4, 0)),
          box('hdlr', u32(0, 0), word('vide'), u32(0, 0, 0), [0]),
          box(
            'minf',
            box('vmhd', u32(1, 0, 0)),
            box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))),
            box(
              'stbl',
              box('stsd', u32(0, 1), look),
              box('stts', u32(0), runs(lengths)),
              ...(offsets.some(Boolean) ? [box('ctts', u32(0x1000000), runs(offsets))] : []),
              box('stss', u32(0, keys.length, ...keys)),
              box('stsc', u32(0, 1, 1, sizes.length, 1)),
              box('stsz', u32(0, 0, sizes.length, ...sizes)),
              box('stco', u32(0, 1, start)),
            ),
          ),
        ),
      ),
    );
  const ftyp = box('ftyp', word('isom'), u32(0x200), word('isomavc1')),
    size = sizes.reduce((n, x) => n + x, 0);
  return new Uint8Array([...ftyp, ...moov(ftyp.length + moov(0).length + 8), ...u32(size + 8), ...word('mdat')]);
}

/**
 * The size an encoder's settings (avcC) say, and the same settings naming the colours where they said « not told »: Safari's do, and
 * others then guess wrong. Null when they are not one set of each kind, in the simple form ours have.
 */
export function readSettings(b: Uint8Array): { width: number; height: number; named: Uint8Array } | null {
  const n = (b[6] << 8) | b[7],
    p = 8 + n;
  // Version, sizes in four bytes, one set (SPS); then one more (PPS), and for « High » four bytes on its colours.
  if (b[0] !== 1 || b[4] !== 0xff || b[5] !== 0xe1 || n < 8 || n > 128 || (b[8] & 0x9f) !== 7 || b[1] !== b[9] || b[3] !== b[11])
    return null;
  const q = (b[p + 1] << 8) | b[p + 2],
    end = p + 3 + q;
  if (b[p] !== 1 || q < 2 || q > 64 || (b[p + 3] & 0x9f) !== 8 || (b.length !== end && b.length !== end + 4)) return null;
  if (b.length > end && (b[end] !== 0xfd || b[end + 1] !== 0xf8 || b[end + 2] !== 0xf8 || b[end + 3])) return null;
  // The bits, without the 3 that keeps two zeros from being taken for a start.
  const where: number[] = [];
  for (let i = 9; i < 8 + n; i++) if (!(b[i] === 3 && i > 10 && !b[i - 1] && !b[i - 2])) where.push(i);
  let at = 24;
  const bit = (): number => {
      const i = where[at >> 3];
      if (i === undefined) throw new Error('short');
      return (b[i] >> (7 - (at++ & 7))) & 1;
    },
    bits = (k: number): number => {
      let v = 0;
      while (k--) v = v * 2 + bit();
      return v;
    },
    ue = (): number => {
      let k = 0;
      while (!bit()) if (++k > 20) throw new Error('long');
      return 2 ** k - 1 + bits(k);
    };
  try {
    ue();
    // High: 4:2:0 in eight bits, no table of its own.
    if (b[9] === 100 && (ue() !== 1 || ue() || ue() || bits(2))) return null;
    ue();
    const order = ue();
    if (order === 0) ue();
    else if (order !== 2) return null;
    ue();
    bit();
    const w = (ue() + 1) * 16,
      h = (ue() + 1) * 16;
    // Whole pictures, not one line in two.
    if (!bit()) return null;
    bit();
    const cut = bit() ? [ue(), ue(), ue(), ue()] : [0, 0, 0, 0],
      named = b.slice();
    if (bit()) {
      if (bit() && bits(8) === 255) bits(32);
      if (bit()) bit();
      // Video: its kind and all of the range or not, in 4 bits, then the three colours in 8 bits each: 2 is « not told ».
      if (bit() && bits(5) & 1) {
        const from = at;
        if (bits(24) === 0x020202)
          for (let k = 0; k < 24; k++) {
            const i = where[(from + k) >> 3],
              mask = 128 >> ((from + k) & 7);
            named[i] = (0x010d01 >> (23 - k)) & 1 ? named[i] | mask : named[i] & ~mask;
          }
      }
    }
    return { width: w - 2 * (cut[0] + cut[1]), height: h - 2 * (cut[2] + cut[3]), named };
  } catch {
    return null;
  }
}

/** The boxes that hold others. */
const PARENTS = ['moov', 'trak', 'mdia', 'minf', 'stbl'];
/**
 * Reads the video after a JPEG; null when there is none, or it is not light enough to play, or not exactly as ours are: what it
 * says is written again, and must be the same to the byte, so that nothing can be slipped anywhere in it.
 */
export function readMovie(b: Uint8Array): Movie | null {
  const at = jpegEnd(b);
  if (!at || b.length - at < 16) return null;
  const v = b.subarray(at),
    d = new DataView(v.buffer, v.byteOffset, v.length),
    found = new Map<string, number>();
  const walk = (from: number, to: number): boolean => {
    for (let i = from; i + 8 <= to; ) {
      const size = d.getUint32(i),
        type = String.fromCharCode(...v.subarray(i + 4, i + 8));
      if (size < 8 || i + size > to || found.has(type)) return false;
      found.set(type, i + 8);
      if (PARENTS.includes(type) && !walk(i + 8, i + size)) return false;
      i += size;
    }
    return true;
  };
  try {
    if (!walk(0, v.length)) return null;
    const u = (type: string, i: number): number => d.getUint32((found.get(type) ?? Number.NaN) + 4 * i),
      /** So many numbers, never more than a video may have pictures. */
      list = (type: string, i: number, n: number, sign = false): number[] => {
        if (n > 2 * LIMITS.movieFrames) throw new Error('too many');
        const from = (found.get(type) ?? Number.NaN) + 4 * i;
        return Array.from({ length: n }, (_, k) => (sign ? d.getInt32(from + 4 * k) : d.getUint32(from + 4 * k)));
      },
      spread = (type: string): number[] => {
        const all: number[] = [],
          said = list(type, 2, 2 * u(type, 1), true);
        for (let i = 0; i < said.length; i += 2) {
          if (said[i] < 1 || all.length + said[i] > LIMITS.movieFrames) throw new Error('too many');
          for (let k = said[i]; k; k--) all.push(said[i + 1]);
        }
        return all;
      },
      frames = u('stsz', 2),
      sizes = list('stsz', 3, frames),
      lengths = spread('stts'),
      look = found.get('stsd')! + 8,
      width = d.getUint16(look + 32),
      height = d.getUint16(look + 34),
      settings = d.getUint32(look + 86) - 8,
      lasts = lengths.reduce((n, x) => n + x, 0) / 100;
    if (!frames || frames > LIMITS.movieFrames || lengths.length !== frames || lengths.some(x => x < 1) || lasts > LIMITS.movieSeconds)
      return null;
    if (!width || !height || Math.max(width, height) > LIMITS.movieSide || !(settings > 0 && settings <= 512)) return null;
    const said = readSettings(v.slice(look + 94, look + 94 + settings)),
      keys = list('stss', 2, u('stss', 1)),
      offsets = found.has('ctts') ? spread('ctts') : [];
    if (said?.width !== width || said.height !== height) return null;
    if (keys[0] !== 1 || keys.some((x, i) => x > frames || (i && x <= keys[i - 1])) || offsets.some(x => Math.abs(x) > 1000)) return null;
    const head = movieHead({
      width,
      height,
      settings: v.slice(look + 94, look + 94 + settings),
      lengths,
      offsets,
      keys,
      sizes,
    });
    if (v.length !== head.length + sizes.reduce((n, x) => n + x, 0) || head.some((x, i) => x !== v[i])) return null;
    // Each picture, in the pieces it is made of: none that says something else.
    let i = head.length;
    for (const size of sizes) {
      const end = i + size;
      if (!size) return null;
      while (i < end) {
        const piece = d.getUint32(i),
          kind = v[i + 4] & 31;
        if (piece < 2 || i + 4 + piece > end || (kind !== 1 && kind !== 5)) return null;
        i += 4 + piece;
      }
    }
    return { at, width, height, frames, lasts };
  } catch {
    return null;
  }
}
/** A photo without the video after it, when that one is not of ours: a phone's has its sound, and may say where it was taken. */
export function trimmed(b: Uint8Array): Uint8Array {
  const at = jpegEnd(b);
  return at && at < b.length && String.fromCharCode(...b.subarray(at + 4, at + 8)) === 'ftyp' && !readMovie(b) ? b.subarray(0, at) : b;
}
