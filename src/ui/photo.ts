// Photos, made lighter in the page before they are sent, one by one: each is saved or refused on its own. Drawn again,
// they also lose where they were taken (EXIF). A GIF that moves is not drawn again, which would stop it: it only loses what it
// says besides its pictures; too heavy for that, it becomes a short video (lighter.ts). An
// animated WebP or PNG always does.
import type { Dream } from '../../shared/api.ts';
import { LIMITS, type PhotoKind } from '../../shared/dream.ts';
import { imageType, readGif } from '../../shared/image.ts';
import { jpegEnd, readMovie } from '../../shared/movie.ts';
import { $, toast } from './dom.ts';
import { during } from './garden/lock.ts';
import { onClose } from './garden/open.ts';
import { h, tx } from './lang.ts';
import { readMoving, saysMoving } from './moving.ts';
import { setPhoto } from './store.ts';

/** From the finest to the lightest: the longest side, and the JPEG quality. */
const TRIES = [
  [1600, 0.82],
  [1600, 0.7],
  [1280, 0.7],
  [1280, 0.58],
  [1024, 0.6],
] as const;
/** iPhone's format, which only some browsers read; its type may be missing, its first bytes are not. */
export const isHeic = async (f: Blob): Promise<boolean> =>
  /^ftyp(hei|hev|mif1|msf1)/.test(
    await f
      .slice(4, 12)
      .text()
      .catch(() => ''),
  );
interface Opened {
  image: ImageBitmap | HTMLImageElement;
  width: number;
  height: number;
  close: () => void;
}
/** An image, opened. A very large one is not drawn whole first, which takes more memory than a phone has. */
async function opened(f: Blob): Promise<Opened> {
  const img = new Image(),
    url = URL.createObjectURL(f);
  try {
    await new Promise((yes, no) => {
      img.onload = yes;
      img.onerror = no;
      img.src = url;
    });
    const { naturalWidth: width, naturalHeight: height } = img;
    if (width * height <= LIMITS.photoWhole) {
      const image = await createImageBitmap(f, { imageOrientation: 'from-image' });
      return { image, width: image.width, height: image.height, close: () => image.close() };
    }
    // Opened this way, one that is cut would pass, with a part missing.
    const b = new Uint8Array(await f.arrayBuffer());
    if (width * height > LIMITS.photoPixels || (imageType(b) === 'image/jpeg' && !jpegEnd(b))) throw new Error('cut or endless');
    return { image: img, width, height, close: () => img.removeAttribute('src') };
  } catch {
    throw new Error(tx((await isHeic(f)) ? 'photo.heic' : 'photo.unreadable'));
  } finally {
    URL.revokeObjectURL(url);
  }
}
/** Whether this browser opens an image. */
export const readable = (f: Blob): Promise<boolean> =>
  opened(f).then(
    i => {
      i.close();
      return true;
    },
    () => false,
  );
/** Something was drawn on it. */
const drawnOn = (x: CanvasRenderingContext2D): boolean =>
  x.getImageData(0, 0, x.canvas.width, x.canvas.height).data.some((v, i) => i % 4 === 3 && v);
/**
 * A canvas left empty by a device short of memory, which is no photo: rather than by an image that is transparent all over, which a
 * JPEG never is, and which is so in small too.
 */
function lost(image: Opened['image'], jpeg: boolean): boolean {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  x.drawImage(image, 0, 0, 64, 64);
  return jpeg || drawnOn(x);
}
/** A photo made lighter: the finest that fits in LIMITS.photoTarget, or the lightest when none does. */
export async function shrink(file: Blob): Promise<Blob> {
  const { image, width, height, close } = await opened(file),
    c = document.createElement('canvas'),
    jpeg = imageType(new Uint8Array(await file.slice(0, 16).arrayBuffer())) === 'image/jpeg';
  let best: Blob | null = null;
  try {
    for (const [side, quality] of TRIES) {
      const scale = Math.min(1, side / Math.max(width, height));
      c.width = Math.max(1, Math.round(width * scale));
      c.height = Math.max(1, Math.round(height * scale));
      const x = c.getContext('2d')!;
      x.drawImage(image, 0, 0, c.width, c.height);
      if (!drawnOn(x) && lost(image, jpeg)) throw new Error(tx('photo.unreadable'));
      // White behind what is transparent, which a JPEG would make black.
      x.globalCompositeOperation = 'destination-over';
      x.fillStyle = '#fff';
      x.fillRect(0, 0, c.width, c.height);
      const b = await new Promise<Blob | null>(res => c.toBlob(res, 'image/jpeg', quality));
      if (b && (!best || b.size < best.size)) best = b;
      if (best && best.size <= LIMITS.photoTarget) break;
    }
  } finally {
    close();
    // Safari keeps a canvas's memory until it is small.
    c.width = c.height = 0;
  }
  if (!best || best.size > LIMITS.photoBytes) throw new Error(tx('photo.tooBig'));
  return best;
}

/** Whether an image that moves may be made a video here: not in every browser. */
export const mayLighten = (bytes: number): boolean => typeof VideoEncoder !== 'undefined' && bytes <= LIMITS.heavyBytes;
/** Back on the page: what the browser does for it may have been taken away in the background. */
const shown = (stop: AbortSignal): Promise<void> =>
  new Promise(r => {
    const on = (): void => {
      if (document.hidden && !stop.aborted) return;
      document.removeEventListener('visibilitychange', on);
      r();
    };
    document.addEventListener('visibilitychange', on);
    stop.addEventListener('abort', on);
    on();
  });
/** The locked category closed meanwhile: nothing of what was in it goes on. */
class Shut extends Error {}
let making: AbortController | undefined;
onClose(() => making?.abort(new Shut(tx('garden.closed'))));
/** Made lighter, saying how far it is, over everything; Heavy when it cannot be, or is given up. */
async function lightened(gif: Uint8Array, kind: 'gif' | 'other'): Promise<Blob> {
  if (!mayLighten(gif.length)) throw new Heavy(kind);
  const stop = (making = new AbortController()),
    g = document.createElement('dialog');
  g.innerHTML = `<p role="status">${h('photos.lightening')}</p><progress max="1" value="0" aria-label="${h('photos.lightening')}"></progress><div class="row mt"><button type="button" class="btn ghost">${h('common.cancel')}</button></div>`;
  $('button', g).onclick = () => stop.abort();
  g.oncancel = e => {
    e.preventDefault();
    stop.abort();
  };
  document.body.append(g);
  // Not for what takes no time.
  const late = setTimeout(() => g.isConnected && g.showModal(), 300);
  let away = document.hidden;
  const left = (): void => {
    away ||= document.hidden;
  };
  document.addEventListener('visibilitychange', left);
  try {
    const { lighter } = await import('./lighter.ts');
    const go = async (): Promise<Blob> =>
      new Blob([await lighter(gif, stop.signal, done => ($<HTMLProgressElement>('progress', g).value = done))], { type: 'image/jpeg' });
    try {
      return await go();
    } catch (e) {
      if (!away || stop.signal.aborted) throw e;
      await shown(stop.signal);
      return await go();
    }
  } catch (e) {
    if (e instanceof Shut) throw e;
    console.info('moving:', (e as Error).message);
    throw new Heavy(kind);
  } finally {
    clearTimeout(late);
    document.removeEventListener('visibilitychange', left);
    g.close();
    g.remove();
  }
}

/** One that moves, and cannot be kept so: a GIF too heavy, or one of the others. */
class Heavy extends Error {}
/** What is sent of an image: a GIF that moves as it is, or as a short video; or else a lighter photo. */
async function ready(f: Blob): Promise<Blob> {
  const type = imageType(new Uint8Array(await f.slice(0, 16).arrayBuffer()));
  // One already made so: it goes as it is.
  if (type === 'image/jpeg' && f.size <= LIMITS.photoBytes && readMovie(new Uint8Array(await f.arrayBuffer()))) return f;
  // One of the others that says it moves, near its start.
  if (saysMoving(new Uint8Array(await f.slice(0, 1_000_000).arrayBuffer()))) {
    if (f.size > LIMITS.heavyBytes) throw new Heavy('other');
    const b = new Uint8Array(await f.arrayBuffer()),
      m = readMoving(b);
    if (m === 'unread') throw new Heavy('other');
    if (m) return lightened(b, 'other');
  }
  // Only what may move is read whole.
  if (type !== 'image/gif') return shrink(f);
  if (f.size > LIMITS.heavyBytes) throw new Heavy('gif');
  const gif = readGif(new Uint8Array(await f.arrayBuffer()));
  if (!gif || gif.frames < 2) return shrink(f);
  if (!gif.fits) return lightened(gif.bytes, 'gif');
  return new Blob([gif.bytes], { type: 'image/gif' });
}
const stillInstead = (all: Heavy[]): boolean =>
  confirm(tx(all.every(e => e.message === 'gif') ? 'photos.gifHeavy' : 'photos.cannotMove', { n: all.length }));
/** The same for one alone; null when it was too heavy to move, and its first frame is not wanted. */
export const readyOne = (f: Blob): Promise<Blob | null> =>
  ready(f).catch(e => {
    if (!(e instanceof Heavy)) throw e;
    return stillInstead([e]) ? shrink(f) : null;
  });
/** The same without asking: its first frame when it cannot move. */
export const readyAnyhow = (f: Blob): Promise<Blob> => ready(f).catch(e => (e instanceof Heavy ? shrink(f) : Promise.reject(e)));

/**
 * Sends photos to a dream (`time`: to one of the times it came true), one after the other, and says how far it is; one that fails does not stop the others. Gives the
 * dream with those that made it (undefined when none did), and what to say of those that did not.
 */
export async function sendPhotos(
  id: string,
  kind: PhotoKind,
  files: Blob[],
  sent?: (f: Blob) => void,
  time?: string,
): Promise<{ dream?: Dream; failed: string }> {
  // The garden does not close by itself between two of them.
  return during(() => sendAll(id, kind, files, sent, time));
}
async function sendAll(
  id: string,
  kind: PhotoKind,
  files: Blob[],
  sent?: (f: Blob) => void,
  time?: string,
): Promise<{ dream?: Dream; failed: string }> {
  let dream: Dream | undefined,
    lost = 0,
    shut: Shut | undefined,
    why = '';
  const heavy = new Map<Blob, Heavy>();
  let n = 0;
  const send = async (f: Blob, make: (f: Blob) => Promise<Blob>): Promise<void> => {
    if (files.length > 1) toast(tx('photos.sending', { n: ++n, total: files.length }), 60_000);
    try {
      if (shut) throw shut;
      dream = await setPhoto(id, kind, await make(f), time);
      sent?.(f);
    } catch (e) {
      if (e instanceof Heavy) {
        n--;
        heavy.set(f, e);
        return;
      }
      if (e instanceof Shut) shut = e;
      lost++;
      why ||= (e as Error).message;
    }
  };
  for (const f of files) await send(f, ready);
  // Asked once the others are sent: they do not wait for the answer.
  const stills = heavy.size && stillInstead([...heavy.values()]) ? [...heavy.keys()] : [];
  for (const f of stills) await send(f, shrink);
  // Not wanted: it is not left to send either.
  if (!stills.length) for (const f of heavy.keys()) sent?.(f);
  if (files.length > 1) toast(tx('photos.added', { n: n - lost }));
  return { dream, failed: lost ? tx('photos.failed', { n: lost, why }) : '' };
}
export const filesOf = (i: HTMLInputElement | null): File[] => [...(i?.files ?? [])];
