// Makes a GIF that is too heavy, or an animated WebP or PNG, a short silent video, here in the page, for photo.ts, which loads this
// only then: read one picture
// at a time, since all of them at once would fill a phone's memory; made smaller, encoded in H.264 by the browser, and put after its
// first picture as a JPEG (shared/movie.ts). No other server, no library.
import { LIMITS } from '../../shared/dream.ts';
import { imageType } from '../../shared/image.ts';
import { movieHead, readMovie, readSettings } from '../../shared/movie.ts';
import { readMoving, type Moving } from './moving.ts';

export { readMoving };
/** Why it cannot be done; the still picture is then offered. */
export class Unable extends Error {}

// ---- Reading a GIF ----

export interface Picture {
  /** Lent: it changes with the next one. */
  rgba: Uint8ClampedArray<ArrayBuffer>;
  /** How long it stays, in hundredths of a second. */
  time: number;
}
/** The size of a GIF's screen. */
export const sizeOf = (b: Uint8Array): [number, number] => [b[6] | (b[7] << 8), b[8] | (b[9] << 8)];
/** Each picture of a GIF, drawn over those before as it says. One that is cut or broken ends it there. */
export function* pictures(b: Uint8Array): Generator<Picture> {
  const u16 = (i: number): number => b[i] | (b[i + 1] << 8),
    [W, H] = sizeOf(b),
    rgba = new Uint8ClampedArray(W * H * 4),
    screen = new Uint32Array(rgba.buffer),
    prefix = new Uint16Array(4096),
    suffix = new Uint8Array(4096),
    stack = new Uint8Array(4097);
  const table = (i: number, flags: number): Uint32Array => {
    const n = flags & 0x80 ? 2 << (flags & 7) : 0,
      t = new Uint32Array(256);
    for (let c = 0; c < n; c++) t[c] = (0xff000000 | (b[i + c * 3 + 2] << 16) | (b[i + c * 3 + 1] << 8) | b[i + c * 3]) >>> 0;
    return t;
  };
  const common = table(13, b[10]);
  let i = 13 + (b[10] & 0x80 ? 3 << ((b[10] & 7) + 1) : 0),
    time = 10,
    clear = -1,
    after = 0,
    indexes = new Uint8Array(0);
  while (i < b.length && b[i] !== 0x3b) {
    if (b[i] === 0x21) {
      if (b[i + 1] === 0xf9) {
        // As browsers do: a time too short to be meant is a tenth of a second.
        time = u16(i + 4) <= 1 ? 10 : u16(i + 4);
        clear = b[i + 3] & 1 ? b[i + 6] : -1;
        after = (b[i + 3] >> 2) & 7;
      }
      i += 2;
      while (b[i]) i += b[i] + 1;
      i++;
      continue;
    }
    if (b[i] !== 0x2c) return;
    const x = u16(i + 1),
      y = u16(i + 3),
      w = u16(i + 5),
      h = u16(i + 7),
      flags = b[i + 9],
      colours = flags & 0x80 ? table(i + 10, flags) : common,
      total = w * h;
    // Larger than its own screen: nothing honest makes one, and it could ask for any memory.
    if (x + w > W || y + h > H || !total) return;
    i += 10 + (flags & 0x80 ? 3 << ((flags & 7) + 1) : 0);
    if (indexes.length < total) indexes = new Uint8Array(total);
    const least = b[i++];
    if (least < 1 || least > 11) return;
    // The codes, in pieces of at most 255 bytes.
    const wipe = 1 << least;
    let size = least + 1,
      next = wipe + 2,
      old = -1,
      first = 0,
      bits = 0,
      held = 0,
      left = 0,
      out = 0;
    for (let c = 0; c < wipe; c++) suffix[c] = c;
    while (out < total) {
      while (held < size) {
        if (!left) {
          left = b[i++] ?? 0;
          if (!left) break;
        }
        bits |= b[i++] << held;
        held += 8;
        left--;
      }
      if (held < size) {
        // The end of its pieces, too soon.
        i--;
        break;
      }
      let code = bits & ((1 << size) - 1);
      bits >>>= size;
      held -= size;
      if (code === wipe) {
        size = least + 1;
        next = wipe + 2;
        old = -1;
        continue;
      }
      if (code === wipe + 1 || code > next || (code === next && old < 0)) break;
      const is = code;
      let n = 0;
      if (code === next) {
        stack[n++] = first;
        code = old;
      }
      while (code >= wipe + 2) {
        stack[n++] = suffix[code];
        code = prefix[code];
      }
      first = suffix[code];
      stack[n++] = first;
      while (n && out < total) indexes[out++] = stack[--n];
      if (old >= 0 && next < 4096) {
        prefix[next] = old;
        suffix[next++] = first;
        if (next === 1 << size && size < 12) size++;
      }
      old = is;
    }
    i += left;
    while (b[i]) i += b[i] + 1;
    i++;
    if (i > b.length + 1) return;
    const before = after === 3 ? screen.slice() : null;
    // A row at a time, in the order it says.
    let row = 0,
      pass = flags & 0x40 ? 0 : 4;
    const START = [0, 4, 2, 1, 0],
      STEP = [8, 8, 4, 2, 1];
    for (let n = 0; n < h; n++) {
      while (row >= h) row = START[++pass];
      let to = (y + row) * W + x,
        from = n * w;
      const end = Math.min(from + w, out);
      for (; from < end; from++, to++) if (indexes[from] !== clear) screen[to] = colours[indexes[from]];
      row += STEP[pass];
    }
    yield { rgba, time };
    if (before) screen.set(before);
    else if (after === 2) for (let n = y; n < y + h; n++) screen.fill(0, n * W + x, n * W + x + w);
    time = 10;
    clear = -1;
    after = 0;
  }
}

// ---- Writing a video ----

interface Sample {
  data: Uint8Array;
  key: boolean;
  /** When it shows, in hundredths of a second. */
  at: number;
}
/** Only what draws: no words of the encoder's (SEI), nor what the settings already say. */
function drawing(data: Uint8Array): Uint8Array {
  const kept: Uint8Array[] = [];
  for (let i = 0; i + 4 < data.length; ) {
    const n = 4 + ((data[i] << 24) | (data[i + 1] << 16) | (data[i + 2] << 8) | data[i + 3]);
    if (n < 5) break;
    if ([1, 5].includes(data[i + 4] & 31)) kept.push(data.subarray(i, i + n));
    i += n;
  }
  return joined(kept);
}
function joined(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let to = 0;
  for (const p of parts) {
    all.set(p, to);
    to += p.length;
  }
  return all;
}
function mp4(samples: Sample[], w: number, h: number, lasts: number, settings: Uint8Array): Uint8Array {
  // In the order they are read; an encoder may send one before another that shows first.
  const shows = samples.map(s => s.at).sort((a, b) => a - b),
    head = movieHead({
      width: w,
      height: h,
      settings,
      lengths: shows.map((t, i) => (shows[i + 1] ?? lasts) - t),
      offsets: samples.map((s, i) => s.at - shows[i]),
      keys: samples.flatMap((s, i) => (s.key ? [i + 1] : [])),
      sizes: samples.map(s => s.data.length),
    });
  return joined([head, ...samples.map(s => s.data)]);
}

// ---- One from the other ----

/** Without a picture for so long, an encoder will give none. */
const STUCK = 15_000;
/** Room for others: the page answers. Not a timer, which waits a second in a page left behind. */
const breath = (): Promise<void> =>
  new Promise(r => {
    const c = new MessageChannel();
    c.port1.onmessage = () => {
      c.port1.close();
      r();
    };
    c.port2.postMessage(0);
  });
/** The finest the browser can encode, for this size; undefined when it cannot. */
async function able(width: number, height: number, bitrate: number, framerate: number): Promise<VideoEncoderConfig | undefined> {
  if (typeof VideoEncoder === 'undefined') return undefined;
  for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028']) {
    const config: VideoEncoderConfig = { codec, width, height, bitrate, framerate, avc: { format: 'avc' } };
    if (
      await VideoEncoder.isConfigSupported(config).then(
        s => s.supported,
        () => false,
      )
    )
      return config;
  }
  return undefined;
}
/**
 * The picture as videos hold it: light apart from colour, colour at half the size (BT.709 with the curve of sRGB, 0 to 255). Done here and written in the
 * file, since each browser has its own way and some do not say which: the greens then change from one to the other.
 */
function yuv(rgba: Uint8ClampedArray, w: number, h: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array((w * h * 3) / 2),
    U = w * h,
    V = U + U / 4;
  for (let y = 0, i = 0, o = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4, o++) out[o] = 0.5 + 0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2];
  for (let y = 0, o = 0; y < h; y += 2)
    for (let x = 0; x < w; x += 2, o++) {
      const i = (y * w + x) * 4,
        j = i + w * 4,
        r = rgba[i] + rgba[i + 4] + rgba[j] + rgba[j + 4],
        g = rgba[i + 1] + rgba[i + 5] + rgba[j + 1] + rgba[j + 5],
        b = rgba[i + 2] + rgba[i + 6] + rgba[j + 2] + rgba[j + 6];
      out[U + o] = Math.min(255, 128.5 + (-0.11457 * r - 0.38543 * g + 0.5 * b) / 4);
      out[V + o] = Math.min(255, 128.5 + (0.5 * r - 0.45415 * g - 0.04585 * b) / 4);
    }
  return out;
}
const COLOURS: VideoColorSpaceInit = { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'bt709', fullRange: true };
/** The encoder has as much room as asked; not for ever: one that stopped answering, or that nobody waits for any more, is left. */
function room(encoder: VideoEncoder, most: number, stop: AbortSignal | undefined): Promise<void> {
  return new Promise((yes, no) => {
    let left = encoder.encodeQueueSize,
      since = performance.now();
    const look = (): void => {
      const now = encoder.encodeQueueSize;
      if (now < left) [left, since] = [now, performance.now()];
      const stuck = performance.now() - since > STUCK;
      if (now > most && !stop?.aborted && !stuck && encoder.state === 'configured') return;
      clearInterval(timer);
      encoder.removeEventListener('dequeue', look);
      stop?.removeEventListener('abort', look);
      if (stop?.aborted) no(stop.reason);
      else if (stuck) no(new Unable('stuck'));
      else yes();
    };
    const timer = setInterval(look, 50);
    encoder.addEventListener('dequeue', look);
    stop?.addEventListener('abort', look);
    look();
  });
}
/** Its last pictures, within the same time. */
function emptied(encoder: VideoEncoder, stop: AbortSignal | undefined): Promise<void> {
  return new Promise((yes, no) => {
    const late = setTimeout(() => no(new Unable('stuck')), STUCK),
      given = (): void => no(stop!.reason);
    stop?.addEventListener('abort', given);
    if (stop?.aborted) given();
    encoder
      .flush()
      .then(yes, no)
      .finally(() => {
        clearTimeout(late);
        stop?.removeEventListener('abort', given);
      });
  });
}
const even = (n: number): number => Math.max(2, 2 * Math.round(n / 2));

/** What it says while it works, from 0 to 1. */
export type Progress = (done: number) => void;
/** An image that moves, lighter: the photo and its video, in one. Throws Unable, or the reason of `stop`. */
export async function lighter(b: Uint8Array, stop?: AbortSignal, progress: Progress = () => {}): Promise<Uint8Array<ArrayBuffer>> {
  const m = imageType(b) === 'image/gif' ? null : readMoving(b);
  if (!m && imageType(b) !== 'image/gif') throw new Unable('does not move');
  const [W, H] = m ? [m.width, m.height] : sizeOf(b);
  if (b.length > LIMITS.heavyBytes || !W || !H || W * H > LIMITS.heavyScreen) throw new Unable('too big');
  // What it holds, first: how long, and how many pictures, without drawing them.
  const { times, whole } = m ? { times: timesIn(m), whole: true } : timesOf(b);
  if (!whole || times.length < 2 || times.length > LIMITS.heavyFrames || W * H * times.length > LIMITS.heavyPixels)
    throw new Unable('too long');
  const lasts = times.reduce((n, t) => n + t, 0) / 100;
  if (lasts > LIMITS.movieSeconds) throw new Unable('too long');
  const rate = Math.min(30, times.length / lasts);
  let budget = LIMITS.movieTarget;
  for (let go = 0; go < 3; go++) {
    const bits = (budget * 8) / lasts;
    // Fewer pixels rather than ugly ones.
    let scale = Math.min(1, LIMITS.moviePlenty / Math.max(W, H));
    while (Math.max(W, H) * scale > 320 && bits / (W * scale * H * scale * rate) < 0.05) scale *= 0.85;
    const w = even(W * scale),
      h = even(H * scale),
      bitrate = Math.round(Math.max(20_000, Math.min(bits, w * h * rate * 0.16)));
    const made = await film(m ? drawn(m, times) : drawnGif(b), W, H, w, h, bitrate, rate, times.length, stop, p =>
      progress((go + p) / (go + 1)),
    );
    if (made.length <= LIMITS.photoBytes) {
      // Exactly what the server will accept, or it is not sent.
      if (!readMovie(made)) throw new Unable('unread');
      return made;
    }
    budget *= Math.min(0.6, (LIMITS.movieTarget / made.length) * 0.8);
  }
  throw new Unable('still too heavy');
}
/** Draws the pictures one after the other on a canvas: how long each stays, and `draw` for those only drawn when they are wanted. */
type Drawn = (on: CanvasRenderingContext2D) => AsyncGenerator<{ time: number; draw?: () => void }>;
const drawnGif = (b: Uint8Array): Drawn =>
  async function* (on) {
    const [W, H] = sizeOf(b);
    for (const p of pictures(b)) yield { time: p.time, draw: () => on.putImageData(new ImageData(p.rgba, W, H), 0, 0) };
  };
/** In hundredths of a second, without drifting from what they are in all. As browsers do, one that says next to nothing stays a tenth. */
function timesIn(m: Moving): number[] {
  let real = 0,
    said = 0;
  return m.parts.map(p => {
    real += p.time <= 10 ? 100 : p.time;
    const t = Math.max(1, Math.round(real / 10) - said);
    said += t;
    return t;
  });
}
export const drawn = (m: Moving, times: number[]): Drawn =>
  async function* (on) {
    for (const [i, p] of m.parts.entries()) {
      if (!p.w || !p.h || p.x + p.w > m.width || p.y + p.h > m.height) throw new Unable('broken');
      const image = await createImageBitmap(p.image()),
        before = p.after === 'back' ? on.getImageData(p.x, p.y, p.w, p.h) : null;
      if (image.width !== p.w || image.height !== p.h) throw new Unable('broken');
      if (!p.over) on.clearRect(p.x, p.y, p.w, p.h);
      on.drawImage(image, p.x, p.y);
      image.close();
      yield { time: times[i] };
      if (before) on.putImageData(before, p.x, p.y);
      else if (p.after === 'empty') on.clearRect(p.x, p.y, p.w, p.h);
    }
  };
/** How long each picture stays, read without drawing any; `whole`: nothing is cut in it. */
function timesOf(b: Uint8Array): { times: number[]; whole: boolean } {
  const times: number[] = [],
    colours = (flags: number): number => (flags & 0x80 ? 3 << ((flags & 7) + 1) : 0);
  let i = 13 + colours(b[10]),
    time = 10;
  while (i < b.length && b[i] !== 0x3b) {
    if (b[i] === 0x2c) {
      times.push(time);
      time = 10;
      i += 11 + colours(b[i + 9]);
    } else if (b[i] === 0x21) {
      const t = b[i + 4] | (b[i + 5] << 8);
      if (b[i + 1] === 0xf9) time = t <= 1 ? 10 : t;
      i += 2;
    } else return { times, whole: false };
    while (b[i]) i += b[i] + 1;
    i++;
  }
  return { times, whole: i <= b.length };
}
async function film(
  source: Drawn,
  W: number,
  H: number,
  w: number,
  h: number,
  bitrate: number,
  rate: number,
  count: number,
  stop: AbortSignal | undefined,
  progress: Progress,
): Promise<Uint8Array<ArrayBuffer>> {
  const config = await able(w, h, bitrate, rate);
  if (!config) throw new Unable('no encoder');
  const full = document.createElement('canvas'),
    small = document.createElement('canvas');
  full.width = W;
  full.height = H;
  small.width = w;
  small.height = h;
  const from = full.getContext('2d', { willReadFrequently: true })!,
    to = small.getContext('2d', { alpha: false, willReadFrequently: true })!,
    samples: Sample[] = [];
  let settings: Uint8Array | undefined, broken: unknown;
  const encoder = new VideoEncoder({
    output: (chunk, about) => {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      const d = about?.decoderConfig?.description;
      if (d && !settings)
        settings = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
      samples.push({ data: drawing(data), key: chunk.type === 'key', at: Math.round(chunk.timestamp / 10_000) });
    },
    error: e => (broken = e),
  });
  try {
    encoder.configure(config);
    let still: Blob | null = null,
      at = 0,
      due = 0,
      n = 0,
      seen = performance.now();
    for await (const p of source(from)) {
      stop?.throwIfAborted();
      if (broken) throw new Unable(String(broken));
      n++;
      // At most thirty or so in a second: what is between two is not missed.
      if (at >= due) {
        p.draw?.();
        to.fillStyle = '#fff';
        to.fillRect(0, 0, w, h);
        to.imageSmoothingQuality = 'high';
        to.drawImage(full, 0, 0, w, h);
        still ??= await new Promise<Blob | null>(r => small.toBlob(r, 'image/jpeg', 0.8));
        const f = new VideoFrame(yuv(to.getImageData(0, 0, w, h).data, w, h), {
          format: 'I420',
          codedWidth: w,
          codedHeight: h,
          timestamp: at * 10_000,
          duration: p.time * 10_000,
          colorSpace: COLOURS,
        });
        encoder.encode(f, { keyFrame: !samples.length && at === 0 });
        f.close();
        due = at + 3;
        // Never many waiting: each holds its picture.
        if (encoder.encodeQueueSize > 3) await room(encoder, 3, stop);
      }
      at += p.time;
      if (performance.now() - seen > 12) {
        progress(n / count);
        await breath();
        seen = performance.now();
      }
    }
    // One that could not be read ends it: not half of it as if it were all.
    if (n !== count) throw new Unable('broken');
    await emptied(encoder, stop);
    if (broken || !still || !settings || samples.length < 2) throw new Unable(String(broken ?? 'nothing'));
    return joined([new Uint8Array(await still.arrayBuffer()), mp4(samples, w, h, at, readSettings(settings)?.named ?? settings)]);
  } catch (e) {
    throw stop?.aborted || e instanceof Unable ? e : new Unable(String(e));
  } finally {
    if (encoder.state !== 'closed') encoder.close();
    // Safari keeps a canvas's memory until it is small.
    full.width = full.height = small.width = small.height = 0;
  }
}
