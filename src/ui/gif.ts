// The GIFs that move: played by the browser, which only draws those on screen, and shown by their first frame wherever nothing
// is to move: less motion or less data asked of the device, the settings on « stopped », photos paused on a dream's page, or an
// element marked [data-still]. That frame is made here, in memory: it is neither sent nor kept, and goes with its photo.
import { readGif } from '../../shared/image.ts';
import { readMovie } from '../../shared/movie.ts';
import { reducedMotion, still } from './rotate.ts';

/** Those with an address of this page only (the garden's, one just chosen), and whether they may move. */
const own = new Map<string, boolean>();
const stills = new Map<string, { frame: Promise<string>; url?: string }>();
/** The images that show something else than their GIF. */
const swapped = new WeakMap<HTMLImageElement, { gif: string; shown: string }>();
/** Until its first frame is there: nothing, rather than a movement. */
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';

/** The server says so in the address of a photo (server/photos.ts). */
const isGif = (url: string): boolean => url.endsWith('?gif') || own.has(url);
/** An address for an image's bytes, of the type they really are; `forget` ends it. */
export function addressOf(bytes: Uint8Array<ArrayBuffer>, type: string): string {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  if (type === 'image/gif') own.set(url, !!readGif(bytes)?.fits);
  else if (type === 'image/jpeg' && readMovie(bytes)) films.add(url);
  return url;
}
export function forget(url: string): void {
  URL.revokeObjectURL(url);
  own.delete(url);
  if (films.delete(url)) {
    for (const [img, p] of playing) if (p.of === url) stop(img);
    letGo(url);
  }
  const s = stills.get(url);
  stills.delete(url);
  if (s?.url) URL.revokeObjectURL(s.url);
}

const frozen = (img: Element, url: string): boolean => still() || own.get(url) === false || !!img.closest('[data-still]');

async function firstFrame(gif: string): Promise<string> {
  const r = await fetch(gif, { credentials: 'same-origin' });
  if (!r.ok) throw new Error(String(r.status));
  const img = await createImageBitmap(await r.blob()),
    c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  c.getContext('2d')!.drawImage(img, 0, 0);
  img.close();
  const b = await new Promise<Blob | null>(res => c.toBlob(res));
  if (!b) throw new Error('no frame');
  return URL.createObjectURL(b);
}
/** The address of a GIF's first frame, made once. */
function stillOf(gif: string): Promise<string> {
  const there = stills.get(gif);
  if (there) return there.frame;
  const s: { frame: Promise<string>; url?: string } = { frame: firstFrame(gif) };
  stills.set(gif, s);
  s.frame.then(
    url => {
      // Its photo went away meanwhile, as the garden closed.
      if (stills.get(gif) !== s) {
        URL.revokeObjectURL(url);
        return;
      }
      s.url = url;
      refresh();
    },
    () => {
      // Perhaps the connection: asked for again the next time something is drawn.
      if (stills.get(gif) === s) stills.delete(gif);
    },
  );
  return s.frame;
}
function swap(img: HTMLImageElement, gif: string, shown: string): void {
  swapped.set(img, { gif, shown });
  img.src = shown;
}
/** Each GIF of the page moves or not, as it should now. */
function refresh(): void {
  for (const img of document.images) {
    const src = img.getAttribute('src') ?? '';
    film(img, src);
    let s = swapped.get(img);
    // Something else was put in it since.
    if (s && s.shown !== src) {
      swapped.delete(img);
      s = undefined;
    }
    const gif = s?.gif ?? src;
    if (!isGif(gif)) continue;
    if (!frozen(img, gif)) {
      if (s) {
        swapped.delete(img);
        img.src = gif;
      }
      continue;
    }
    if (s && s.shown !== BLANK) continue;
    const url = stills.get(gif)?.url;
    if (url) swap(img, gif, url);
    else {
      if (!s && !img.complete) swap(img, gif, BLANK);
      stillOf(gif).catch(() => {});
    }
  }
  // Those that left the page.
  for (const img of [...playing.keys()]) if (!img.isConnected) stop(img);
}

// ---- Those too heavy for that, made short videos (lighter.ts): a photo, with its video after it in the same bytes ----
// The photo is what every page draws; the video plays right over it where it may move, and only while it is on screen.

/** Those with an address of this page only. */
const films = new Set<string>();
const isFilm = (url: string): boolean => url.endsWith('?film') || films.has(url);
/** The videos alone, taken out of their photos, while something plays them. */
const reels = new Map<string, Promise<string>>();
const playing = new Map<HTMLImageElement, { of: string; video: HTMLVideoElement; there: boolean }>();
const watched = new WeakSet<Element>(),
  onScreen = new WeakSet<Element>();
/** The device refuses that a video starts by itself (Low Power Mode): the photos stay, until one touches the page or comes back. */
let refused = false;
/** Those whose video did not come: not tried again before the page is touched, come back to, or online again. */
const failed = new Set<Element>();
let sight: IntersectionObserver | undefined;

async function reelOf(url: string): Promise<string> {
  const r = await fetch(url, { credentials: 'same-origin' });
  if (!r.ok) throw new Error(String(r.status));
  const b = new Uint8Array(await r.arrayBuffer()),
    m = readMovie(b);
  if (!m) throw new Error('no video');
  return URL.createObjectURL(new Blob([b.subarray(m.at)], { type: 'video/mp4' }));
}
function letGo(url: string): void {
  const r = reels.get(url);
  reels.delete(url);
  r?.then(URL.revokeObjectURL, () => {});
}
function stop(img: HTMLImageElement): void {
  const p = playing.get(img);
  if (!p) return;
  playing.delete(img);
  p.video.remove();
  // Its memory now, not when it is thought of.
  p.video.removeAttribute('src');
  p.video.load();
  if (![...playing.values()].some(x => x.of === p.of)) letGo(p.of);
}
async function start(img: HTMLImageElement, url: string): Promise<void> {
  const video = document.createElement('video'),
    p = { of: url, video, there: false };
  playing.set(img, p);
  try {
    if (!reels.has(url)) reels.set(url, reelOf(url));
    const src = await reels.get(url)!;
    if (playing.get(img) !== p) return;
    video.className = 'film';
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.disableRemotePlayback = true;
    video.setAttribute('disablepictureinpicture', '');
    // The photo says what there is to say.
    video.setAttribute('aria-hidden', 'true');
    video.onplaying = () => video.classList.add('on');
    video.src = src;
    img.after(video);
    p.there = true;
    await video.play();
  } catch (e) {
    if (playing.get(img) !== p) return;
    if ((e as Error).name === 'NotAllowedError') refused = true;
    else failed.add(img);
    stop(img);
  }
}
/** A video plays over this image, or not, as it should now. */
function film(img: HTMLImageElement, src: string): void {
  const p = playing.get(img);
  // Something else is in it since, or one of the two was moved or taken away.
  if (p && (p.of !== src || (p.there && p.video.previousSibling !== img))) stop(img);
  if (!isFilm(src)) return;
  if (!watched.has(img)) {
    watched.add(img);
    sight ??= new IntersectionObserver(all => {
      for (const e of all)
        if (e.isIntersecting && e.intersectionRatio > 0) onScreen.add(e.target);
        else onScreen.delete(e.target);
      refresh();
    });
    sight.observe(img);
  }
  if (refused || failed.has(img) || !onScreen.has(img) || still() || img.closest('[data-still]')) stop(img);
  // While the photo turns, only the photo does.
  else if (!playing.has(img) && !img.closest('.turning')) void start(img, src);
}

/** Puts a photo in an image, moving or not, and waits until it can be drawn at once. */
export async function load(img: HTMLImageElement, url: string): Promise<void> {
  if (isGif(url) && frozen(img, url)) swap(img, url, await stillOf(url));
  else img.src = url;
  await img.decode().catch(e => {
    // Stopped, or set off again, as it was coming.
    if (!isGif(url) || img.getAttribute('src') === url) throw e;
  });
}
/** Watches the page: whatever draws a photo need not know that it moves. */
export function startGifs(): void {
  new MutationObserver(refresh).observe(document.body, { subtree: true, childList: true, attributeFilter: ['src', 'data-still'] });
  const again = (): void => {
    if (!(refused || failed.size) || document.hidden) return;
    refused = false;
    failed.clear();
    refresh();
  };
  document.addEventListener('pointerup', again);
  document.addEventListener('visibilitychange', again);
  addEventListener('online', again);
  // 'storage': the pace, chosen in another tab.
  addEventListener('storage', refresh);
  reducedMotion().addEventListener('change', refresh);
}
