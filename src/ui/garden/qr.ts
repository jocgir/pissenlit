// A QR code made here, never by a service of someone else: what it holds is a secret. Only what an address needs: bytes, the
// error correction M (15 %), up to version 10 (213 bytes). ISO/IEC 18004; checked against another encoder's (test/qr.test.ts).

/** By version, from 1: the error correction bytes of each block, and how many blocks. */
const EACH = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26],
  BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5],
  /** The bytes that a version holds, with those of the correction. */
  ALL = [26, 44, 70, 100, 134, 172, 196, 242, 292, 346],
  /** The centres of the small squares. */
  ALIGN = [[], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

/** The product of two bytes, in the field that Reed-Solomon uses here. */
function times(a: number, b: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) z = (z << 1) ^ ((z >>> 7) * 0x11d) ^ (((b >>> i) & 1) * a);
  return z;
}
/** What corrects a block: the rest of its division by the product of (x - 2^i). */
function correction(data: number[], n: number): number[] {
  const by = [...Array(n - 1).fill(0), 1];
  let root = 1;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) by[j] = times(by[j], root) ^ (by[j + 1] ?? 0);
    root = times(root, 2);
  }
  const rest: number[] = Array(n).fill(0);
  for (const b of data) {
    const f = b ^ rest.shift()!;
    rest.push(0);
    by.forEach((c, i) => {
      rest[i] ^= times(c, f);
    });
  }
  return rest;
}
const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_, y) => y % 2 === 0,
  x => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** The bytes in the order they are drawn: cut into blocks, each with its correction, one byte of each in turn. */
function codewords(bytes: Uint8Array, v: number): number[] {
  const each = EACH[v - 1],
    blocks = BLOCKS[v - 1],
    room = ALL[v - 1] - each * blocks,
    bits: number[] = [],
    put = (x: number, n: number): void => {
      for (let i = n - 1; i >= 0; i--) bits.push((x >>> i) & 1);
    };
  put(4, 4);
  put(bytes.length, v < 10 ? 8 : 16);
  for (const b of bytes) put(b, 8);
  put(0, Math.min(4, room * 8 - bits.length));
  put(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < room * 8; pad ^= 0xec ^ 0x11) put(pad, 8);
  const data = Array.from({ length: room }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((n, b) => n * 2 + b, 0)),
    short = Math.floor(room / blocks),
    long = room % blocks,
    cut = Array.from({ length: blocks }, (_, i) => data.splice(0, short + Number(i >= blocks - long))),
    fix = cut.map(b => correction(b, each)),
    turn = (all: number[][]): number[] =>
      Array.from({ length: Math.max(...all.map(b => b.length)) }, (_, i) => all.flatMap(b => (i < b.length ? [b[i]] : []))).flat();
  return [...turn(cut), ...turn(fix)];
}
/** How hard a drawing is to read: the lowest of the eight masks is taken. */
function penalty(m: boolean[][]): number {
  const n = m.length;
  let sum = 0,
    dark = 0;
  for (const get of [(a: number, b: number) => m[a][b], (a: number, b: number) => m[b][a]])
    for (let a = 0; a < n; a++) {
      let line = '',
        run = 1;
      for (let b = 0; b < n; b++) {
        line += get(a, b) ? '1' : '0';
        if (b && get(a, b) === get(a, b - 1)) run++;
        else run = 1;
        if (run === 5) sum += 3;
        else if (run > 5) sum++;
      }
      for (let b = 0; b + 11 <= n; b++) if (/^(10111010000|00001011101)/.test(line.slice(b, b + 11))) sum += 40;
    }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (m[y][x]) dark++;
      if (x && y && m[y][x] === m[y][x - 1] && m[y][x] === m[y - 1][x] && m[y][x] === m[y - 1][x - 1]) sum += 3;
    }
  return sum + Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
}

/** The squares of the code, line by line; true: dark. `mask`: that one, instead of the best (for the tests). */
export function qr(text: string, mask?: number): boolean[][] {
  const bytes = new TextEncoder().encode(text),
    v = ALL.findIndex((all, i) => bytes.length + (i < 9 ? 2 : 3) <= all - EACH[i] * BLOCKS[i]) + 1;
  if (!v) throw new RangeError('too long for this QR code');
  const n = 17 + 4 * v,
    m: boolean[][] = Array.from({ length: n }, () => Array(n).fill(false)),
    /** What is not data. */
    fixed: boolean[][] = Array.from({ length: n }, () => Array(n).fill(false)),
    set = (x: number, y: number, dark: boolean): void => {
      if (x < 0 || y < 0 || x >= n || y >= n) return;
      m[y][x] = dark;
      fixed[y][x] = true;
    };
  for (let i = 0; i < n; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [
    [3, 3],
    [n - 4, 3],
    [3, n - 4],
  ])
    for (let y = -4; y <= 4; y++)
      for (let x = -4; x <= 4; x++) {
        const far = Math.max(Math.abs(x), Math.abs(y));
        set(cx + x, cy + y, far !== 2 && far !== 4);
      }
  const at = ALIGN[v - 1],
    last = at.length - 1;
  for (const [i, cx] of at.entries())
    for (const [j, cy] of at.entries()) {
      // Where the three large ones are.
      if ((!i && !j) || (!i && j === last) || (i === last && !j)) continue;
      for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) set(cx + x, cy + y, Math.max(Math.abs(x), Math.abs(y)) !== 1);
    }
  /** A number and what corrects it: the version, or the level with the mask. */
  const coded = (x: number, by: number, more: number): number => {
    let rest = x;
    for (let i = 0; i < more; i++) rest = (rest << 1) ^ ((rest >>> (more - 1)) * by);
    return (x << more) | rest;
  };
  const format = (k: number): void => {
    // The level M is 0.
    const bits = coded(k, 0x537, 10) ^ 0x5412,
      bit = (i: number): boolean => ((bits >>> i) & 1) === 1;
    for (let i = 0; i < 6; i++) set(8, i, bit(i));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
    set(8, n - 8, true);
  };
  format(0);
  if (v >= 7) {
    const bits = coded(v, 0x1f25, 12);
    for (let i = 0; i < 18; i++) {
      const a = n - 11 + (i % 3),
        b = Math.floor(i / 3);
      set(a, b, ((bits >>> i) & 1) === 1);
      set(b, a, ((bits >>> i) & 1) === 1);
    }
  }
  const data = codewords(bytes, v);
  let i = 0;
  // Two columns at a time from the right, up then down, around the vertical line of dots.
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right = 5;
    for (let k = 0; k < n; k++) {
      const y = up ? n - 1 - k : k;
      for (const x of [right, right - 1]) if (!fixed[y][x]) m[y][x] = ((data[i >>> 3] >>> (7 - (i++ & 7))) & 1) === 1;
    }
  }
  const flip = (k: number): void => {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fixed[y][x] && MASKS[k](x, y)) m[y][x] = !m[y][x];
  };
  const best =
    mask ??
    MASKS.map((_, k) => {
      flip(k);
      format(k);
      const p = penalty(m);
      flip(k);
      return p;
    }).reduce((a, p, k, all) => (p < all[a] ? k : a), 0);
  flip(best);
  format(best);
  return m;
}
/** The code as a picture: dark on white whatever the theme, with the white margin that readers need. */
export function qrPicture(text: string, label: string): string {
  const m = qr(text),
    n = m.length + 8,
    d = m.flatMap((l, y) => l.flatMap((dark, x) => (dark ? [`M${x + 4} ${y + 4}h1v1h-1z`] : []))).join('');
  return `<svg class="qr" viewBox="0 0 ${n} ${n}" role="img" aria-label="${label}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${d}"/></svg>`;
}
