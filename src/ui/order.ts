// Things put in order by picking one up and dropping it in its place, with a mouse or a finger: a list, a grid, or several of
// them, from one to another. A finger presses a short moment first: before that, it scrolls the page. The place where it would
// land shows all along, and the page scrolls near its edges. Not the browser's own drag, which a finger does not always have,
// nor what receives photos from elsewhere (drop.ts). The keyboard and screen readers have buttons, beside (`moves`).
import { $$, esc } from './dom.ts';
import { h } from './lang.ts';
import { reducedMotion } from './rotate.ts';

/** How long a finger presses before it picks up, and how far it may move meanwhile. */
const PRESS = 250;
const SLOP = 8;
/** How far a mouse goes before it picks up: less is a click. */
const START = 5;
/** How near the top or the bottom of the window the page scrolls, and how much at most, each time it is drawn. */
const EDGE = 80;
const SPEED = 14;
/** What does something of its own when pressed. */
const OWN = 'button, a, input, select, textarea';

/** What was moved: from a list to a list (often the same one), and its place in each. */
export interface Moved {
  item: HTMLElement;
  from: HTMLElement;
  to: HTMLElement;
  was: number;
  at: number;
}
interface Held {
  item: HTMLElement;
  /** What keeps its place among the others: a copy of it, of the same size, empty. */
  place: HTMLElement;
  lists: () => HTMLElement[];
  moved: (m: Moved) => void;
  from: HTMLElement;
  was: number;
  /** Where the pointer is, and where in the thing it holds. */
  x: number;
  y: number;
  dx: number;
  dy: number;
  /** Where the thing is drawn when it is not shifted. */
  left: number;
  top: number;
  release: () => void;
}
let held: Held | null = null,
  hand: Promise<void> = Promise.resolve();
/** Once nothing is held: what draws a list again waits for it, or it would take the thing out of the hand. */
export const free = (): Promise<void> => hand;

/** Says that a thing can be picked up. */
export const GRIP =
  '<svg class="grip" viewBox="0 0 10 16" aria-hidden="true"><path d="M2 2h.01M8 2h.01M2 8h.01M8 8h.01M2 14h.01M8 14h.01" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
/** What says how, under a title. */
export const orderHint = (): string => h('order.hint');
/** The buttons that do the same without the gesture, out of sight until the keyboard is on them. */
export const moves = (buttons: { what: string; id: string; label: string; says: string; off: boolean }[]): string =>
  `<div class="moves">${buttons
    .map(
      b =>
        `<button type="button" class="x" data-do="${b.what}" data-id="${esc(b.id)}" aria-label="${esc(b.says)}" ${b.off ? 'disabled' : ''}>${b.label}</button>`,
    )
    .join('')}</div>`;

/** Where something is on screen, but for what moves it for a moment. Its list is what it is placed in (style.css). */
function rest(e: HTMLElement): { x: number; y: number } {
  const p = e.offsetParent!,
    r = p.getBoundingClientRect();
  return { x: r.left + p.clientLeft + e.offsetLeft, y: r.top + p.clientTop + e.offsetTop };
}
/** Slides something from where it was seen to its place. */
function slide(e: HTMLElement, from: { x: number; y: number }): void {
  for (const a of e.getAnimations()) if (a.id === 'order') a.cancel();
  if (reducedMotion().matches) return;
  const to = rest(e),
    x = from.x - to.x,
    y = from.y - to.y;
  if (x || y)
    e.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], { id: 'order', duration: 160, easing: 'ease-out' });
}
const others = (list: HTMLElement): HTMLElement[] => ([...list.children] as HTMLElement[]).filter(e => e !== held?.item);

function pick(item: HTMLElement, x: number, y: number, lists: Held['lists'], moved: Held['moved']): void {
  const from = item.parentElement;
  if (held || !from || !item.isConnected) return;
  const r = item.getBoundingClientRect(),
    was = [...from.children].indexOf(item),
    place = item.cloneNode(true) as HTMLElement;
  place.dataset.place = '';
  place.inert = true;
  // It stays where it is in the page, or the finger on it would be lost; only its place goes about.
  item.after(place);
  item.dataset.held = '';
  Object.assign(item.style, { width: `${r.width}px`, height: `${r.height}px` });
  document.documentElement.dataset.holding = '';
  const zero = item.getBoundingClientRect();
  let release = (): void => {};
  hand = new Promise(ok => {
    release = ok;
  });
  held = { item, place, lists, moved, from, was, x, y, dx: x - r.left, dy: y - r.top, left: zero.left, top: zero.top, release };
  follow(x, y);
  navigator.vibrate?.(10);
  requestAnimationFrame(edges);
}
function follow(x: number, y: number): void {
  if (!held) return;
  const { item, dx, dy, left, top } = held;
  held.x = x;
  held.y = y;
  item.style.translate = `${x - dx - left}px ${y - dy - top}px`;
  seek();
}
/** Moves the place, and the others slide to theirs. */
function shift(change: () => void): void {
  const all = held!.lists().flatMap(others),
    were = all.map(e => e.getBoundingClientRect());
  change();
  all.forEach((e, i) => {
    if (e !== held!.place) slide(e, were[i]);
  });
}
/** Puts the place where the thing held would land. */
function seek(): void {
  const { place, lists, x, y, dx, dy, item } = held!,
    left = x - dx,
    top = y - dy,
    w = item.offsetWidth,
    high = item.offsetHeight,
    cx = left + w / 2,
    cy = top + high / 2,
    over = lists().find(l => {
      const r = l.getBoundingClientRect();
      return cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom;
    });
  if (over && over !== place.parentElement) shift(() => over.append(place));
  const all = others(place.parentElement!),
    at = all.indexOf(place),
    spots = all.map(e => ({ e, ...rest(e), w: e.offsetWidth, h: e.offsetHeight }));
  if (spots.every(s => Math.abs(s.x - spots[0].x) < 1)) {
    // One under the other, of any height: past the middle of another one, it takes its place.
    const up = spots.slice(0, at).find(s => top < s.y + s.h / 2),
      down = spots
        .slice(at + 1)
        .reverse()
        .find(s => top + high > s.y + s.h / 2);
    if (up) shift(() => up.e.before(place));
    else if (down) shift(() => down.e.after(place));
    return;
  }
  // A grid: the nearest place.
  const far = spots.map(s => Math.hypot(s.x + s.w / 2 - cx, s.y + s.h / 2 - cy)),
    to = far.indexOf(Math.min(...far));
  if (to < at) shift(() => all[to].before(place));
  else if (to > at) shift(() => all[to].after(place));
}
/** Near the top or the bottom, the page scrolls under what is held, faster the nearer. */
function edges(): void {
  if (!held) return;
  // Drawn again, or closed, meanwhile: there is nothing left to hold.
  if (!held.item.isConnected || !held.place.isConnected) {
    letGo(false);
    return;
  }
  const { y } = held,
    by = y < EDGE ? y - EDGE : Math.max(0, y - innerHeight + EDGE),
    was = scrollY;
  if (by) scrollBy({ top: Math.max(-1, Math.min(1, by / EDGE)) * SPEED, behavior: 'instant' });
  if (scrollY !== was) seek();
  requestAnimationFrame(edges);
}
/** Lets go of what is held: in its new place, or back in its own. */
function letGo(there: boolean): void {
  if (!held) return;
  const { item, place, from, was, moved, release } = held,
    seen = item.getBoundingClientRect(),
    whole = item.isConnected && place.isConnected,
    to = place.parentElement;
  if (whole && there) place.replaceWith(item);
  else place.remove();
  held = null;
  delete item.dataset.held;
  delete document.documentElement.dataset.holding;
  for (const p of ['width', 'height', 'translate']) item.style.removeProperty(p);
  if (whole) {
    slide(item, seen);
    const at = [...item.parentElement!.children].indexOf(item);
    if (there && to && (to !== from || at !== was)) moved({ item, from, to, was, at });
  }
  release();
}
addEventListener(
  'keydown',
  e => {
    if (!held || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    letGo(false);
  },
  true,
);
addEventListener('blur', () => letGo(false));

/**
 * Lets the things in `root` be put in order: what is in each [data-order] element, itself or in it, may go anywhere in any of
 * them, picked up anywhere on it, or only by its [data-grip] in a list marked [data-order="grip"]. On the page, the thing is already in its place when `moved` is called.
 */
export function orderable(root: HTMLElement, moved: (m: Moved) => void): void {
  const lists = (): HTMLElement[] => (root.matches('[data-order]') ? [root] : $$('[data-order]', root));
  const itemAt = (t: EventTarget | null): HTMLElement | null => {
    if (!(t instanceof Element) || t.closest(OWN)) return null;
    const list = t.closest<HTMLElement>('[data-order]');
    if (list?.dataset.order === 'grip' && !t.closest('[data-grip]')) return null;
    return ([...(list?.children ?? [])] as HTMLElement[]).find(e => e.contains(t)) ?? null;
  };

  let begun: { x: number; y: number; id: number; timer: ReturnType<typeof setTimeout> } | null = null;
  const end = (): void => {
    clearTimeout(begun?.timer);
    begun = null;
  };
  root.addEventListener(
    'touchstart',
    e => {
      end();
      // A second finger zooms.
      if (e.touches.length > 1) return letGo(false);
      const item = itemAt(e.target),
        { clientX: x, clientY: y, identifier: id } = e.touches[0];
      if (item) begun = { x, y, id, timer: setTimeout(() => pick(item, x, y, lists, moved), PRESS) };
    },
    { passive: true },
  );
  root.addEventListener(
    'touchmove',
    e => {
      const t = begun && [...e.touches].find(f => f.identifier === begun!.id);
      if (!begun || !t) return;
      if (held) {
        // The page stays under the finger.
        if (e.cancelable) e.preventDefault();
        follow(t.clientX, t.clientY);
      } else if (Math.hypot(t.clientX - begun.x, t.clientY - begun.y) > SLOP) end();
    },
    { passive: false },
  );
  root.addEventListener('touchend', e => {
    if (begun && held) {
      // What is under the finger is not tapped as well.
      e.preventDefault();
      letGo(true);
    }
    end();
  });
  root.addEventListener('touchcancel', () => {
    if (begun) letGo(false);
    end();
  });
  // A long press opens a menu on Android, which would take the finger away.
  root.addEventListener('contextmenu', e => {
    if (begun) e.preventDefault();
  });

  root.addEventListener('mousedown', e => {
    const item = e.button || held ? null : itemAt(e.target);
    if (!item) return;
    const { clientX: x, clientY: y } = e,
      stop = new AbortController(),
      { signal } = stop;
    let mine = false;
    const done = (there: boolean): void => {
      stop.abort();
      if (!mine || !held) return;
      letGo(there);
      // Nor is what is under the mouse clicked.
      const no = (c: Event): void => {
        c.preventDefault();
        c.stopPropagation();
      };
      addEventListener('click', no, { capture: true, once: true });
      setTimeout(() => removeEventListener('click', no, true));
    };
    addEventListener(
      'mousemove',
      m => {
        // Let go out of the window.
        if (!m.buttons) return done(true);
        if (!mine && Math.hypot(m.clientX - x, m.clientY - y) > START) {
          pick(item, x, y, lists, moved);
          mine = held?.item === item;
          if (!mine) return stop.abort();
        }
        if (mine) follow(m.clientX, m.clientY);
      },
      { signal },
    );
    addEventListener('mouseup', () => done(true), { signal });
  });
}
