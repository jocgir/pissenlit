// Photos dropped on a page or pasted into it, by the keyboard or by a button of their own (a phone has no other way), wherever a
// button adds some. They go through that button's own input, so what
// follows is the same: made lighter in the page, sent one by one. The button stays, for the keyboard and screen readers.
import { $, $$, toast, warn } from './dom.ts';
import { download } from './api.ts';
import { device, isIpad } from './device.ts';
import { addressIn } from '../../shared/address.ts';
import { h, tx, type MessageKey } from './lang.ts';
import { isHeic, readable } from './photo.ts';

interface Zone {
  /** The button's input: it may be drawn again, so it is looked for each time. */
  input: string;
  /** The photos wait in the input until the form is sent: more of them add up, and one that does not open is said at once. */
  waits: boolean;
  /** An image dragged from another site may come as an address only, which the server then reads. Never for the garden. */
  web: () => boolean;
}
const zones = new WeakMap<Element, Zone>();
/** Says, on a computer or an iPad only, that photos may be dropped or pasted. */
export const dropHint = (): string => `<p class="hint ${isIpad() ? '' : 'computer'}">${h('drop.hint')}</p>`;
/** « Paste a photo », beside a button that adds some: only where the browser can read a picture that was copied. */
export const pastePhoto = (): string =>
  // Not everywhere, whatever the types say.
  (navigator.clipboard as Partial<Clipboard> | undefined)?.read
    ? `<button type="button" class="btn ghost" data-paste>${h('paste.photo')}</button>`
    : '';
/** Makes an element take the photos dropped on it, or pasted while it is on screen. */
export function takePhotos(el: HTMLElement, input: string, { waits = false, web = (): boolean => true } = {}): void {
  zones.set(el, { input, waits, web });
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

/** The address of the first image of what is dragged, when it came from a page: its HTML is read, never shown. */
function imageIn(d: DataTransfer): string | null {
  const src = new DOMParser().parseFromString(d.getData('text/html'), 'text/html').querySelector('img')?.src ?? '';
  return /^https?:/.test(src) ? src : null;
}
async function fromWeb(el: HTMLElement, z: Zone, url: string): Promise<void> {
  try {
    if (!z.web()) throw new Error();
    const b = await download('/photo', { url });
    if (el.isConnected) give(el, z, [new File([b], 'photo', { type: b.type })]);
  } catch {
    if (el.isConnected) warn(el, tx(device() === 'computer' ? 'drop.webRefused' : 'paste.photoAddress'));
  }
}
/** Takes the photos of a drop or a paste; false when there is none in it. What it holds is read before anything is awaited. */
function take(el: HTMLElement, z: Zone, d: DataTransfer): boolean {
  const files = [...d.files],
    // Without a type, only its content says what it is.
    photos = files.filter(f => f.size && (!f.type || f.type.startsWith('image/'))),
    url = photos.length ? null : imageIn(d);
  if (photos.length) give(el, z, photos);
  else if (url) void fromWeb(el, z, url);
  // Some apps, Photos among them, only promise a file, and not every browser waits for it.
  else if (d.types.includes('Files'))
    warn(el, tx(files.some(f => f.size) ? 'drop.notPhoto' : device() === 'computer' ? 'drop.notReceived' : 'paste.photoRefused'));
  else return false;
  return true;
}

/** What was copied, one thing of it: its picture; or why there is none. Nothing is asked of any site. */
async function pictureOf(item: ClipboardItem): Promise<Blob | MessageKey> {
  const read = async (type: string): Promise<string> => (item.types.includes(type) ? (await item.getType(type)).text() : ''),
    images = item.types.filter(t => t.startsWith('image/')),
    // One that may move, else a photo rather than a drawing, when there are several.
    type = ['image/gif', 'image/jpeg', 'image/png'].find(t => images.includes(t)) ?? images[0];
  try {
    if (type) return await item.getType(type);
    // A page's words, with the picture itself in them or only where it is.
    const src = new DOMParser().parseFromString(await read('text/html'), 'text/html').querySelector('img')?.src ?? '';
    if (/^(data:image\/|blob:)/.test(src)) return await (await fetch(src)).blob();
    return src || addressIn((await read('text/uri-list')) || (await read('text/plain'))) ? 'paste.photoAddress' : 'paste.photoNone';
  } catch {
    return 'paste.photoRefused';
  }
}
/** Reads what was copied, on the tap: iOS then asks by itself, and only when nothing was awaited before. */
async function pasteInto(el: HTMLElement, z: Zone): Promise<void> {
  const found = await navigator.clipboard.read().then(
    items => Promise.all(items.map(pictureOf)),
    (): MessageKey[] => ['paste.photoRefused'],
  );
  // Left, closed or sent meanwhile.
  if (!el.isConnected || zoneAt(el) !== el) return;
  const files = found.flatMap(x => (x instanceof Blob && x.size ? [new File([x], 'photo', { type: x.type })] : []));
  if (files.length) give(el, z, files);
  else warn(el, tx((found.find(x => typeof x === 'string' && x !== 'paste.photoNone') as MessageKey | undefined) ?? 'paste.photoNone'));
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
    // Text copied with its picture (a spreadsheet, a document) is text for a text field.
    if (d.types.includes('text/plain') ? writable(e.target) || !d.files.length : writable(e.target) && !d.files.length) return;
    const el = zoneAt((open ?? document).querySelector('[data-drop]') ?? open ?? null);
    if (el && take(el, zones.get(el)!, d)) e.preventDefault();
  });
}
