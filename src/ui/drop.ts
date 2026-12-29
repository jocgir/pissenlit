// Photos dropped on a page or pasted into it, wherever a button adds some. They go through that button's own input, so what
// follows is the same: made lighter in the page, sent one by one. The button stays, for the keyboard and screen readers.
import { $, toast, warn } from './dom.ts';
import { download } from './api.ts';
import { h, tx } from './lang.ts';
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
/** Says, on a computer only, that photos may be dropped or pasted. */
export const dropHint = (): string => `<p class="hint computer">${h('drop.hint')}</p>`;
/** Makes an element take the photos dropped on it, or pasted while it is on screen. */
export function takePhotos(el: HTMLElement, input: string, { waits = false, web = (): boolean => true } = {}): void {
  zones.set(el, { input, waits, web });
  el.dataset.drop = tx('drop.here');
  if (waits) $(input, el).addEventListener('change', e => void check(el, e.target as HTMLInputElement));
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
    if (el.isConnected) warn(el, tx('drop.webRefused'));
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
  else if (d.types.includes('Files')) warn(el, tx(files.some(f => f.size) ? 'drop.notPhoto' : 'drop.notReceived'));
  else return false;
  return true;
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
