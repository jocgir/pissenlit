// Photos, made lighter in the page before they are sent, one by one: each is saved or refused on its own. Drawn again,
// they also lose where they were taken (EXIF). A GIF that moves is not drawn again, which would stop it: it only loses what it
// says besides its pictures. An animated PNG or WebP is, and stays on its first frame.
import type { Dream } from '../../shared/api.ts';
import { LIMITS, type PhotoKind } from '../../shared/dream.ts';
import { imageType, readGif } from '../../shared/image.ts';
import { toast } from './dom.ts';
import { during } from './garden/lock.ts';
import { tx } from './lang.ts';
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
/** Whether this browser opens an image. */
export const readable = (f: Blob): Promise<boolean> =>
  createImageBitmap(f).then(
    i => {
      i.close();
      return true;
    },
    () => false,
  );
/** A photo made lighter: the finest that fits in LIMITS.photoTarget, or the lightest when none does. */
export async function shrink(file: Blob): Promise<Blob> {
  const img = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(async () => {
    throw new Error(tx((await isHeic(file)) ? 'photo.heic' : 'photo.unreadable'));
  });
  const c = document.createElement('canvas');
  let best: Blob | null = null;
  for (const [side, quality] of TRIES) {
    const scale = Math.min(1, side / Math.max(img.width, img.height));
    c.width = Math.max(1, Math.round(img.width * scale));
    c.height = Math.max(1, Math.round(img.height * scale));
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    const b = await new Promise<Blob | null>(res => c.toBlob(res, 'image/jpeg', quality));
    if (b && (!best || b.size < best.size)) best = b;
    if (best && best.size <= LIMITS.photoTarget) break;
  }
  img.close();
  if (!best || best.size > LIMITS.photoBytes) throw new Error(tx('photo.tooBig'));
  return best;
}

/** A GIF that moves, too heavy to be kept so. */
class Heavy extends Error {}
/** What is sent of an image: a GIF that moves as it is, or else a lighter photo. */
async function ready(f: Blob): Promise<Blob> {
  // Only a GIF is read whole.
  if (imageType(new Uint8Array(await f.slice(0, 16).arrayBuffer())) !== 'image/gif') return shrink(f);
  const gif = readGif(new Uint8Array(await f.arrayBuffer()));
  if (!gif || gif.frames < 2) return shrink(f);
  if (!gif.fits) throw new Heavy();
  return new Blob([gif.bytes], { type: 'image/gif' });
}
const stillInstead = (n: number): boolean => confirm(tx('photos.gifHeavy', { n }));
/** The same for one alone; null when it was too heavy to move, and its first frame is not wanted. */
export const readyOne = (f: Blob): Promise<Blob | null> =>
  ready(f).catch(e => {
    if (!(e instanceof Heavy)) throw e;
    return stillInstead(1) ? shrink(f) : null;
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
    why = '';
  const heavy: Blob[] = [];
  let n = 0;
  const send = async (f: Blob, make: (f: Blob) => Promise<Blob>): Promise<void> => {
    if (files.length > 1) toast(tx('photos.sending', { n: ++n, total: files.length }), 60_000);
    try {
      dream = await setPhoto(id, kind, await make(f), time);
      sent?.(f);
    } catch (e) {
      if (e instanceof Heavy) {
        n--;
        heavy.push(f);
        return;
      }
      lost++;
      why ||= (e as Error).message;
    }
  };
  for (const f of files) await send(f, ready);
  // Asked once the others are sent: they do not wait for the answer.
  const stills = heavy.length && stillInstead(heavy.length) ? heavy : [];
  for (const f of stills) await send(f, shrink);
  // Not wanted: it is not left to send either.
  if (!stills.length) for (const f of heavy) sent?.(f);
  if (files.length > 1) toast(tx('photos.added', { n: n - lost }));
  return { dream, failed: lost ? tx('photos.failed', { n: lost, why }) : '' };
}
export const filesOf = (i: HTMLInputElement | null): File[] => [...(i?.files ?? [])];
