// Made-up GIFs: plain frames, one colour each, with what real ones carry besides.
const u16 = n => [n & 255, n >> 8];
const text = s => [...Buffer.from(s, 'latin1')];
const pieces = b => {
  const out = [];
  for (let i = 0; i < b.length; i += 255) out.push(Math.min(255, b.length - i), ...b.slice(i, i + 255));
  return [...out, 0];
};
/** The pixels of a frame of one colour (0 to 3): codes of 3 bits, cleared often enough to stay so. */
function pixels(colour, n) {
  const out = [];
  let bits = 0,
    held = 0;
  const code = c => {
    bits |= c << held;
    held += 3;
    while (held >= 8) {
      out.push(bits & 255);
      bits >>= 8;
      held -= 8;
    }
  };
  for (let i = 0; i < n; i++) {
    if (i % 2 === 0) code(4);
    code(colour);
  }
  code(5);
  if (held) out.push(bits & 255);
  return [2, ...pieces(out)];
}
export const COMMENT = 'pris chez Fanny, 12 rue des Lilas';
export const XMP = '<x:xmpmeta>GPSLatitude 45,30N</x:xmpmeta>';
/** `size`: what it says of its canvas; `secrets`: a comment, an XMP block and words after its end; `weight`: bytes of comment. */
export function gif({ frames = 4, w = 40, h = 30, size = [w, h], secrets = false, weight = 0, end = true } = {}) {
  const b = [...text('GIF89a'), ...u16(size[0]), ...u16(size[1]), 0x81, 0, 0];
  b.push(230, 30, 30, 30, 200, 60, 40, 60, 230, 240, 220, 40);
  b.push(0x21, 0xff, 11, ...text('NETSCAPE2.0'), 3, 1, 0, 0, 0);
  if (secrets) b.push(0x21, 0xfe, ...pieces(text(COMMENT)), 0x21, 0xff, 11, ...text('XMP DataXMP'), ...pieces(text(XMP)));
  for (let i = 0; i < frames; i++) {
    b.push(0x21, 0xf9, 4, 0, ...u16(7), 0, 0, 0x2c, 0, 0, 0, 0, ...u16(w), ...u16(h), 0);
    // Pixels too many are left out by who draws it, and weigh all the same.
    for (const x of pixels(i % 4, w * h + weight)) b.push(x);
  }
  if (end) b.push(0x3b);
  if (secrets) b.push(...text(COMMENT));
  return new Uint8Array(b);
}

/** Codes as real encoders make them, with a table that grows to 12 bits and starts again. */
function lzw(indexes, least) {
  const out = [],
    wipe = 1 << least;
  let bits = 0,
    held = 0,
    size = least + 1,
    next = wipe + 2,
    table = new Map();
  const code = c => {
    bits |= c << held;
    held += size;
    while (held >= 8) {
      out.push(bits & 255);
      bits >>>= 8;
      held -= 8;
    }
  };
  code(wipe);
  let at = indexes[0];
  for (let i = 1; i < indexes.length; i++) {
    const key = at * 4096 + indexes[i];
    if (table.has(key)) {
      at = table.get(key);
      continue;
    }
    code(at);
    if (next < 4096) {
      table.set(key, next++);
      if (next > 1 << size && size < 12) size++;
    } else {
      code(wipe);
      table = new Map();
      next = wipe + 2;
      size = least + 1;
    }
    at = indexes[i];
  }
  code(at);
  code(wipe + 1);
  if (held) out.push(bits & 255);
  return [least, ...pieces(out)];
}
const ROWS = h => [[0, 8], [4, 8], [2, 4], [1, 2]].flatMap(([a, by]) => Array.from({ length: Math.ceil((h - a) / by) }, (_, i) => a + i * by)); // biome-ignore format: one line
/**
 * One made frame by frame, on a screen of w by h: { x, y, w, h, at(x, y) → colour 0 to 255, after (what becomes of it), clear (the
 * colour not drawn), rows (interlaced), own (its own colours), time }.
 */
export function gifOf(w, h, frames) {
  const colours = turn => Array.from({ length: 256 }, (_, i) => [(i * 7 + turn) & 255, (i * 13 + turn * 2) & 255, 255 - i]).flat(),
    b = [
      Buffer.from([
        ...text('GIF89a'),
        ...u16(w),
        ...u16(h),
        0xf7,
        0,
        0,
        ...colours(0),
        0x21,
        0xff,
        11,
        ...text('NETSCAPE2.0'),
        3,
        1,
        0,
        0,
        0,
      ]),
    ];
  frames.forEach((f, n) => {
    const { x = 0, y = 0, w: fw = w, h: fh = h, after = 0, clear = -1, rows = false, own = false, time = 10 } = f,
      order = rows ? ROWS(fh) : Array.from({ length: fh }, (_, i) => i),
      indexes = order.flatMap(r => Array.from({ length: fw }, (_, c) => f.at(c, r, n) & 255));
    b.push(
      Buffer.from([0x21, 0xf9, 4, (after << 2) | (clear >= 0 ? 1 : 0), ...u16(time), Math.max(0, clear), 0]),
      Buffer.from([0x2c, ...u16(x), ...u16(y), ...u16(fw), ...u16(fh), (own ? 0x87 : 0) | (rows ? 0x40 : 0), ...(own ? colours(90) : [])]),
      Buffer.from(lzw(indexes, 8)),
    );
  });
  return Buffer.concat([...b, Buffer.from([0x3b])]);
}
/** A number that looks like chance, the same each time. */
const chance = (x, y, n) => {
  let v = Math.imul(x + 1, 0x27d4eb2d) ^ Math.imul(y + 1, 0x165667b1) ^ Math.imul(n + 1, 0x9e3779b1);
  v = Math.imul(v ^ (v >>> 15), 0x85ebca6b);
  return (v ^ (v >>> 13)) >>> 0;
};
/** Too heavy to be kept: a grain that no GIF packs, over a colour that changes; `frames` of 320 by 240. */
export const heavy = (frames = 24, w = 320, h = 240) =>
  gifOf(
    w,
    h,
    Array.from({ length: frames }, (_, n) => ({ at: (x, y) => 20 + ((n * 40) % 160) + (chance(x, y, n) % 64) })),
  );
