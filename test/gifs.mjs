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
