// Photos, made lighter in the page before they are sent, one by one: each is saved or refused on its own. Drawn again,
// they also lose where they were taken (EXIF).
import type { Dream } from '../../shared/api.ts';
import { LIMITS, type PhotoKind } from '../../shared/dream.ts';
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

/**
 * Sends photos to a dream, one after the other, and says how far it is; one that fails does not stop the others. Gives the
 * dream with those that made it (undefined when none did), and what to say of those that did not.
 */
export async function sendPhotos(
  id: string,
  kind: PhotoKind,
  files: Blob[],
  sent?: (f: Blob) => void,
): Promise<{ dream?: Dream; failed: string }> {
  // The garden does not close by itself between two of them.
  return during(() => sendAll(id, kind, files, sent));
}
async function sendAll(id: string, kind: PhotoKind, files: Blob[], sent?: (f: Blob) => void): Promise<{ dream?: Dream; failed: string }> {
  let dream: Dream | undefined,
    lost = 0,
    why = '';
  for (const [i, f] of files.entries()) {
    if (files.length > 1) toast(tx('photos.sending', { n: i + 1, total: files.length }), 60_000);
    try {
      dream = await setPhoto(id, kind, await shrink(f));
      sent?.(f);
    } catch (e) {
      lost++;
      why ||= (e as Error).message;
    }
  }
  if (files.length > 1) toast(tx('photos.added', { n: files.length - lost }));
  return { dream, failed: lost ? tx('photos.failed', { n: lost, why }) : '' };
}
export const filesOf = (i: HTMLInputElement | null): File[] => [...(i?.files ?? [])];
