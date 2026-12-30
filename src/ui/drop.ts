// Photos dropped on a page or pasted into it, by the keyboard or by a button of their own (a phone has no other way), wherever a
// button adds some. They go through that button's own input, so what
// follows is the same: made lighter in the page, sent one by one. The button stays, for the keyboard and screen readers.
import { $, $$, toast, warn } from './dom.ts';
import { download } from './api.ts';
import { device, isIpad } from './device.ts';
import { addressIn } from '../../shared/address.ts';
import { h, tx, type MessageKey } from './lang.ts';
import { imageType, readGif } from '../../shared/image.ts';
import { moves } from './moving.ts';
import { isHeic, mayLighten, readable } from './photo.ts';

interface Zone {
  /** The button's input: it may be drawn again, so it is looked for each time. */
  input: string;
  /** The photos wait in the input until the form is sent: more of them add up, and one that does not open is said at once. */
  waits: boolean;
  /** An image from another site may come as an address only, which the server then reads. Never by itself for the garden. */
  web: () => boolean;
  /** What the photos are for, where a same page may turn to something else: they never go there instead. */
  of: string;
}
const zones = new WeakMap<Element, Zone>();
/** Says, on a computer or an iPad only, that photos may be dropped or pasted; and everywhere, that a site may then be asked. */
export const dropHint = (): string =>
  `<p class="hint ${isIpad() ? '' : 'computer'}">${h('drop.hint')}</p><p class="hint asks">${h('paste.asks')}</p>`;
/** « Paste a photo », beside a button that adds some: only where the browser can read a picture that was copied. */
export const pastePhoto = (): string =>
  // Not everywhere, whatever the types say.
  (navigator.clipboard as Partial<Clipboard> | undefined)?.read
    ? `<button type="button" class="btn ghost" data-paste>${h('paste.photo')}</button>`
    : '';
/** Makes an element take the photos dropped on it, or pasted while it is on screen. */
export function takePhotos(el: HTMLElement, input: string, { waits = false, web = (): boolean => true, of = '' } = {}): void {
  zones.set(el, { input, waits, web, of });
  el.dataset.drop = tx('drop.here');
  if (waits) $(input, el).addEventListener('change', e => void check(el, e.target as HTMLInputElement));
  for (const b of $$('[data-paste]', el)) b.onclick = () => void pasteInto(el, zones.get(el)!);
}

/** Puts files in an input, in the place of those it has. */
export const put = (input: HTMLInputElement, files: Iterable<File>): void => {
  const t = new DataTransfer();
  for (const f of files) t.items.add(f);
  input.files = t.files;
};
/** Those that do not open leave the input before the form is sent, however they came. */
async function check(el: HTMLElement, input: HTMLInputElement): Promise<void> {
  const bad = new Set<File>();
  let why = '';
  for (const f of input.files ?? []) {
    if (await readable(f)) continue;
    bad.add(f);
    why ||= tx((await isHeic(f)) ? 'photo.heic' : 'photo.unreadable');
  }
  if (!bad.size || !input.isConnected) return;
  put(
    input,
    [...(input.files ?? [])].filter(f => !bad.has(f)),
  );
  warn(el, tx('photos.failed', { n: bad.size, why }));
}
function give(el: HTMLElement, z: Zone, files: File[]): void {
  const input = $<HTMLInputElement>(z.input, el);
  if (!input) return;
  put(input, input.multiple ? [...(z.waits ? (input.files ?? []) : []), ...files] : files.slice(0, 1));
  if (z.waits && !el.closest('dialog')) toast(tx('drop.ready', { n: input.files!.length }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

/** The first image of a page's HTML, which is read, never shown: its address, or the picture itself (data:, blob:); else ''. */
const srcIn = (html: string): string => new DOMParser().parseFromString(html, 'text/html').querySelector('img')?.src ?? '';
const HERE = /^(data:image\/|blob:)/;
/** The address of the first image of what is dragged, when it came from a page. */
function imageIn(d: DataTransfer): string | null {
  const src = srcIn(d.getData('text/html'));
  return /^https?:/.test(src) ? src : null;
}
async function fromWeb(el: HTMLElement, z: Zone, url: string): Promise<void> {
  const page = location.hash;
  try {
    if (!z.web()) throw new Error();
    const b = await download('/photo', { url });
    const at = location.hash === page ? placeNow(el, z) : null;
    if (at) give(at, zones.get(at) ?? z, [new File([b], 'photo', { type: b.type })]);
    else notAdded(el, page);
  } catch (e) {
    if (!el.isConnected) notAdded(el, page);
    else if ((e as Error).message === '413') warn(el, tx('photo.tooBig'));
    else warn(el, tx(device() === 'computer' ? 'drop.webRefused' : 'paste.photoAddress'));
  }
}
/** Takes the photos of a drop or a paste; false when there is none in it. What it holds is read before anything is awaited. */
function take(el: HTMLElement, z: Zone, d: DataTransfer, pasted = false): boolean {
  const files = [...d.files],
    // Without a type, only its content says what it is.
    photos = files.filter(f => f.size && (!f.type || f.type.startsWith('image/'))),
    url = photos.length ? null : imageIn(d),
    src = pasted ? srcIn(d.getData('text/html')) || (d.getData('text/uri-list') && addressIn(d.getData('text/uri-list'))) || '' : '';
  if (photos.length) {
    if (photos.length > 1 || !src) give(el, z, photos);
    else void pastedOne(el, z, photos[0], src);
  } else if (pasted && src) void onlyAddress(el, z, src);
  else if (url) void fromWeb(el, z, url);
  // Some apps, Photos among them, only promise a file, and not every browser waits for it.
  else if (d.types.includes('Files'))
    warn(el, tx(files.some(f => f.size) ? 'drop.notPhoto' : device() === 'computer' ? 'drop.notReceived' : 'paste.photoRefused'));
  else return false;
  return true;
}

/*
 * A GIF copied from a site: the browser gives one still picture of it, most often with the address it came from. The original
 * is asked for there, through the server, and taken only if it moves. The picture pasted is never lost: it goes in the
 * original's place whatever happens, and at once when the form is sent or the page left before the answer.
 */
/** How long the answer is waited for: the server gives up on a site after ten seconds, then a heavy GIF has to come here. */
const WAIT = 30_000;
/** Search engines show a small still picture of their own: that one is what was copied, and no other site is guessed. */
const THUMB = /^https?:\/\/(encrypted-tbn\d*\.gstatic\.com|[^/]+\.mm\.bing\.net|(external-content|proxy)\.duckduckgo\.com)\//i;
const saysGif = (src: string): boolean => /\.gif(v|$|[?#&/])|[=/]gif\b/i.test(src);
/** The pictures still waiting for their original: what to do at once when this form is sent (or, without one, the page left). */
const waiting = new Set<(form?: Node) => void>();
export const settle = (form?: Node): void => {
  for (const now of [...waiting]) now(form);
};
// Before the form is read, or the page drawn again.
addEventListener('submit', e => settle(e.target as Node), true);
addEventListener('hashchange', () => settle(), true);

/** Said beside what was added: no error, the picture is there. */
const tell = (el: HTMLElement, say: MessageKey): void => {
  if (el.closest('dialog')) warn(el, tx(say));
  else toast(tx(say), 9000);
};
const kindOf = async (f: Blob): Promise<string | null> => imageType(new Uint8Array(await f.slice(0, 16).arrayBuffer()));
/** An image found where its address says: in what was copied, or through the server; null when there is none, or too late. `tell`: one too big is thrown. */
async function original(src: string, tell = false): Promise<Blob | null> {
  try {
    if (HERE.test(src)) return await (await fetch(src)).blob();
    return await Promise.race([download('/photo', { url: src }), new Promise<null>(r => setTimeout(() => r(null), WAIT))]);
  } catch (e) {
    if (tell && (e as Error).message === '413') throw e;
    return null;
  }
}
/** The original in the place of the still picture that was pasted, if it moves; and what to say otherwise. */
async function moving(src: string): Promise<{ gif: File } | { say: MessageKey | null }> {
  const b = await original(src),
    kind = b && (await kindOf(b));
  if (b && (kind === 'image/webp' || kind === 'image/png') && mayLighten(b.size) && moves(new Uint8Array(await b.arrayBuffer())))
    return { gif: new File([b], 'photo', { type: kind }) };
  if (b && kind === 'image/gif') {
    const g = readGif(new Uint8Array(await b.arrayBuffer()));
    if (g && g.frames > 1)
      return g.fits || mayLighten(b.size) ? { gif: new File([b], 'photo.gif', { type: 'image/gif' }) } : { say: 'paste.gifHeavy' };
    // One frame, as it is on its site: nothing is missing.
    if (g) return { say: null };
  }
  return { say: saysGif(src) || THUMB.test(src) ? 'paste.gifStill' : null };
}
/** The same place, drawn again meanwhile on the same page. */
const placeNow = (el: HTMLElement, z: Zone): HTMLElement | null =>
  el.isConnected ? el : ($$('[data-drop]').find(e => zones.get(e)?.input === z.input && zones.get(e)?.of === z.of) ?? null);
/** Its place is gone while it was waited for (turned to something else, or closed): said, unless one closed its dialog or left. */
function notAdded(el: HTMLElement, page: string): void {
  if (location.hash === page && !el.closest('dialog')) toast(tx('paste.photoRefused'), 9000);
}

/** One picture pasted, that says where it comes from. */
async function pastedOne(el: HTMLElement, z: Zone, still: File, src: string): Promise<void> {
  const local = HERE.test(src),
    page = location.hash;
  // In a locked category, asking tells the server which picture it is: never by itself, and not for nothing.
  const ask =
    still.type !== 'image/gif' && (local ? /^data:image\/gif/i.test(src) : z.web() || (saysGif(src) && confirm(tx('paste.askSite'))));
  if (!ask) {
    give(el, z, [still]);
    if (still.type !== 'image/gif' && !local && (saysGif(src) || THUMB.test(src))) tell(el, 'paste.gifStill');
    return;
  }
  let done = false;
  const end = (f: File, say: MessageKey | null = null): void => {
    if (done) return;
    done = true;
    waiting.delete(now);
    const at = placeNow(el, z);
    if (!at) {
      notAdded(el, page);
      return;
    }
    give(at, zones.get(at) ?? z, [f]);
    if (say) tell(at, say);
  };
  const now = (form?: Node): void => {
    const input = form && placeNow(el, z)?.querySelector(z.input);
    if (!form || (input && form.contains(input))) end(still);
  };
  waiting.add(now);
  if (!local) toast(tx('paste.asking'), WAIT);
  const r = await moving(src);
  if (done) return;
  if (location.hash !== page) return now();
  if (!local) toast('', 1);
  if ('gif' in r) end(r.gif);
  else end(still, r.say);
}
/** Only the address of an image came: the image there, when there is one. */
async function onlyAddress(el: HTMLElement, z: Zone, src: string): Promise<void> {
  const page = location.hash,
    b = HERE.test(src) || z.web() || confirm(tx('paste.askSite')) ? await original(src, true).catch(() => 'big' as const) : null,
    at = location.hash === page ? placeNow(el, z) : null;
  if (!at) notAdded(el, page);
  if (!at || at.closest('[inert]')) return;
  if (b === 'big') warn(at, tx('photo.tooBig'));
  else if (b && (await kindOf(b))) give(at, zones.get(at) ?? z, [new File([b], 'photo', { type: b.type })]);
  else warn(at, tx('paste.photoAddress'));
}

/** What was copied, one thing of it: its picture, and where it comes from; or why there is none. */
type Copied = { file?: File; src: string } | MessageKey;
async function pictureOf(item: ClipboardItem): Promise<Copied> {
  const read = async (type: string): Promise<string> =>
      item.types.includes(type)
        ? await item.getType(type).then(
            b => b.text(),
            () => '',
          )
        : '',
    images = item.types.filter(t => t.startsWith('image/')),
    // One that may move, else a photo rather than a drawing, when there are several.
    type = ['image/gif', 'image/jpeg', 'image/png'].find(t => images.includes(t)) ?? images[0];
  try {
    const src = srcIn(await read('text/html')) || addressIn(await read('text/uri-list')) || '';
    if (type) {
      const b = await item.getType(type);
      return b.size ? { file: new File([b], 'photo', { type: b.type }), src } : 'paste.photoNone';
    }
    const at = src || addressIn(await read('text/plain'));
    return at ? { src: at } : 'paste.photoNone';
  } catch {
    return 'paste.photoRefused';
  }
}
/** Reads what was copied, on the tap: iOS then asks by itself, and only when nothing was awaited before. */
async function pasteInto(el: HTMLElement, z: Zone): Promise<void> {
  const found = await navigator.clipboard.read().then(
    items => Promise.all(items.map(pictureOf)),
    (): Copied[] => ['paste.photoRefused'],
  );
  // Left, closed or sent meanwhile.
  if (!el.isConnected || zoneAt(el) !== el) return;
  const some = found.filter(x => typeof x !== 'string'),
    files = some.flatMap(x => x.file ?? []);
  if (files.length === 1 && some.length === 1 && some[0].src) void pastedOne(el, z, files[0], some[0].src);
  else if (files.length) give(el, z, files);
  else if (some.length) void onlyAddress(el, z, some[0].src);
  else warn(el, tx((found.find(x => x !== 'paste.photoNone') as MessageKey | undefined) ?? 'paste.photoNone'));
}

const zoneAt = (t: EventTarget | null): HTMLElement | null => {
  const el = t instanceof Element ? t.closest<HTMLElement>('[data-drop]') : null;
  const z = el && zones.get(el);
  // While a form is being sent, a photo added to it would be lost.
  return z && !el.closest('[inert]') && !$(z.input, el)?.closest('[inert]') ? el : null;
};
/** A field that takes text: neither a menu nor a date. */
const writable = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement &&
  (t.isContentEditable ||
    t.matches('textarea, input:is(:not([type]), [type=text], [type=search], [type=url], [type=email], [type=password])'));

let inside = false,
  lit: HTMLElement | null = null,
  timer: ReturnType<typeof setTimeout> | undefined;
const light = (el: HTMLElement | null): void => {
  if (lit !== el) {
    lit?.removeAttribute('data-over');
    // Not a class: a dialog's looks are for those without any.
    el?.setAttribute('data-over', '');
    lit = el;
  }
  clearTimeout(timer);
  // The drag that leaves the window, or is given up, says so in no way that all browsers share: it only stops moving.
  if (el) timer = setTimeout(() => light(null), 500);
};
/**
 * Whether this drag is ours to handle: a file, or an address, except one that a text field can write. Without its text, or on
 * a menu or a date, the browser would open it, and leave the page. Not one of this page's own.
 */
const ours = (e: DragEvent): boolean => {
  const types = e.dataTransfer?.types ?? [];
  return !inside && (types.includes('Files') || (types.includes('text/uri-list') && !(writable(e.target) && types.includes('text/plain'))));
};
/** Listens on the whole page: a photo dropped beside its place must not open instead of the page, and lose what is typed. */
export function startDrops(): void {
  document.addEventListener('dragstart', () => (inside = true));
  document.addEventListener('dragend', () => (inside = false));
  for (const on of ['dragenter', 'dragover'] as const)
    document.addEventListener(on, e => {
      if (!ours(e)) return;
      e.preventDefault();
      const el = zoneAt(e.target);
      e.dataTransfer!.dropEffect = el ? 'copy' : 'none';
      light(el);
    });
  document.addEventListener('drop', e => {
    light(null);
    if (!ours(e)) return;
    e.preventDefault();
    const el = zoneAt(e.target);
    if (el) take(el, zones.get(el)!, e.dataTransfer!);
  });
  document.addEventListener('paste', e => {
    const d = e.clipboardData,
      open = [...document.querySelectorAll('dialog[open]')].at(-1);
    if (!d || e.defaultPrevented) return;
    // An address alone, pasted beside the fields: the image there.
    const text = d.getData('text/plain').trim();
    if (text && !d.files.length && !writable(e.target) && !/\s/.test(text) && addressIn(text)) {
      const el = zoneAt((open ?? document).querySelector('[data-drop]') ?? open ?? null);
      if (el) {
        e.preventDefault();
        void onlyAddress(el, zones.get(el)!, srcIn(d.getData('text/html')) || addressIn(text)!);
      }
      return;
    }
    // Text copied with its picture (a spreadsheet, a document) is text for a text field.
    if (d.types.includes('text/plain') ? writable(e.target) || !d.files.length : writable(e.target) && !d.files.length) return;
    const el = zoneAt((open ?? document).querySelector('[data-drop]') ?? open ?? null);
    if (el && take(el, zones.get(el)!, d, true)) e.preventDefault();
  });
}
