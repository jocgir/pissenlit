// From one dream to the next, on their pages: in the order of the list one came from, a category, a search or the whole list, with
// two buttons, the arrow keys, Home and End, or a finger that slides anywhere but on the photos, which have their own slide.
// Those of a locked category are among the others while it is open; closed, nothing leads to them nor counts them. « Back » leads to the list, where it was left.
import type { Dream, ListView } from '../../shared/api.ts';
import { placeIn } from '../../shared/dream.ts';
import { $, $$, esc, toast } from './dom.ts';
import { onClose } from './garden/open.ts';
import { inGarden, isEntry, together } from './garden/source.ts';
import { h, tx } from './lang.ts';
import { reducedMotion } from './rotate.ts';
import { href, type Place } from './store.ts';

/** The last list shown: whose, its address, its dreams in order, and how far it was scrolled. */
let trail: { place: string; from: string; ids: string[]; y: number } | null = null;
/** The dream just asked for, which may be gone. */
let asked: { id: string; way: number } | null = null;
/** The dream's page now there, and its sequence. */
let here: { p: Place; d: Dream; list: ListView; ids: string[] } | null = null;
/** Another page is asked for: this one, still there until that one is read, no longer takes the keys. */
let leaving = false;
/** What a key asks of that page. */
let leave: (id: string | undefined, way: number) => boolean = () => false;
/** What a screen reader is told of a dream that a key or a finger brought. */
const told = document.body.appendChild(document.createElement('div'));
told.className = 'unseen';
told.setAttribute('aria-live', 'polite');
onClose(() => {
  told.textContent = '';
  if (trail) trail.ids = trail.ids.filter(id => !isEntry(id));
  if (!here) return;
  if (inGarden(here.d)) {
    here = null;
    return;
  }
  // An ordinary dream's page stays: its place is said again, without those of the garden.
  here.list = { ...here.list, dreams: here.list.dreams.filter(d => !inGarden(d)) };
  const nav = $('.ways');
  if (!nav) return;
  const at = nav.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.way : null;
  nav.outerHTML = steps(here.p, here.d, here.list);
  bindButtons();
  if (at) $(`[data-way="${at}"]:not(:disabled)`)?.focus({ preventScroll: true });
});
addEventListener('hashchange', () => {
  told.textContent = '';
  leaving = true;
});

/** A list is shown: these are its dreams, in order. */
export function follow(p: Place, ds: Dream[]): void {
  const from = location.hash,
    y = trail?.from === from ? trail.y : 0;
  trail = { place: href(p), from, ids: ds.map(d => d.id), y };
}
addEventListener(
  'scroll',
  () => {
    // Only while the list itself is there: its address comes a moment before it.
    if (trail && location.hash === trail.from && $('#results')) trail.y = scrollY;
  },
  { passive: true },
);
/** Whether this dream was reached from « All my dreams » (all.ts), or from one that was. */
export const fromAll = (p: Place, id: string): boolean =>
  !!trail && trail.place === href(p) && trail.from === href(p, 'all') && trail.ids.includes(id);
/** From a dream's page to the list it came from: what puts it back where it was, once it is drawn. */
export function backTo(from: string): (() => void) | null {
  const t = trail,
    id = new URLSearchParams(from.slice(1)).get('d');
  if (!t || !id || location.hash !== t.from) return null;
  const { y } = t;
  return () => {
    if (location.hash !== t.from) return;
    scrollTo(0, y);
    // The last one seen may be further down than the one the list was left by.
    const card = $$('#results a').find(a => a.getAttribute('href')?.endsWith('d=' + encodeURIComponent(id))),
      at = card?.getBoundingClientRect();
    if (at && (at.top < 0 || at.bottom > innerHeight)) card!.scrollIntoView({ block: 'center' });
  };
}

/** The dreams this one is among, in order: those of the list one came from that can still be seen, else its category's. */
function among(p: Place, d: Dream, list: ListView): string[] {
  // Still to sort, it is in no list.
  if (d.own?.inbox) return [];
  const all = together(list);
  if (trail?.place === href(p) && trail.ids.includes(d.id)) {
    const there = new Set(all.map(x => x.id));
    return trail.ids.filter(id => there.has(id));
  }
  const category = placeIn(list.categories, d);
  return all.filter(x => placeIn(list.categories, x) === category).map(x => x.id);
}
/** Goes to another dream in the place of this one: « back » does not go through each of them. */
function to(p: Place, id: string, way: number): void {
  asked = { id, way };
  location.replace(href(p, 'd', id));
}
/** The dream asked for is no longer there: goes on to the one after it, the same way. False when it was not asked for so. */
export function skip(p: Place, id: string, list: ListView): boolean {
  if (asked?.id !== id || trail?.place !== href(p)) return false;
  const { way } = asked,
    { ids } = trail,
    there = new Set(together(list).map(d => d.id)),
    at = ids.indexOf(id),
    on = [...(way > 0 ? ids.slice(at + 1) : ids.slice(0, Math.max(at, 0)).reverse())].find(x => there.has(x));
  asked = null;
  if (at < 0) return false;
  if (on) to(p, on, way);
  else {
    location.replace(trail.from || '#');
    toast(tx('dream.gone'));
  }
  return true;
}

/** The arrows follow the way one reads. */
const rtl = (): boolean => getComputedStyle(document.documentElement).direction === 'rtl';
/** The buttons, and where this dream is among the others; nothing when it is alone. */
export function steps(p: Place, d: Dream, list: ListView): string {
  const ids = among(p, d, list),
    i = ids.indexOf(d.id);
  here = { p, d, list, ids };
  if (i < 0 || ids.length < 2) return '';
  const button = (way: number, label: string): string => {
    const left = way < 0 !== rtl();
    return `<button type="button" class="btn ghost sm" data-way="${way}" data-to="${esc(ids[i + way] ?? '')}" aria-describedby="where" aria-keyshortcuts="${left ? 'ArrowLeft' : 'ArrowRight'}" title="${h(way < 0 ? 'dream.beforeKeys' : 'dream.afterKeys', { key: left ? '←' : '→' })}" ${ids[i + way] ? '' : 'disabled'}>${label}</button>`;
  };
  return `<nav class="ways" aria-label="${h('dream.ways')}">${button(-1, `‹ ${h('dream.before')}`)}<span id="where">${h('dream.place', { n: i + 1, total: ids.length })}<span class="unseen"> · ${esc(d.title)}</span></span>${button(1, `${h('dream.after')} ›`)}</nav>`;
}

/** Where the keys are something else's: a field's (not a box to tick), a menu's, those of what is being put in order. */
const TYPED =
  'input:not([type="checkbox"], [type="file"]), textarea, select, [contenteditable], [role="menu"], [role="combobox"], [data-grip], .moves, .inplace';
/** The strip's own arrows, when it has several photos to go through. */
const STRIP = '#big:has([data-go])';
/** Something is open over the page, or held. In the header, by its button: a closed menu may keep a branch of its own open. */
const TAKES = 'dialog[open], .top [aria-haspopup][aria-expanded="true"], html[data-holding]';
addEventListener('keydown', e => {
  const arrow = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
  if (!here || leaving || !(arrow || e.key === 'Home' || e.key === 'End') || !$('.ways')) return;
  if (e.defaultPrevented || e.isComposing || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  const on = e.target instanceof Element ? e.target : null;
  if (on?.closest(TYPED) || (arrow && on?.closest(STRIP)) || $(TAKES)) return;
  // At either end too: the page does not move for it.
  e.preventDefault();
  const { ids, d } = here,
    i = ids.indexOf(d.id),
    side = (e.key === 'ArrowLeft') !== rtl() ? -1 : 1,
    id = arrow ? ids[i + side] : e.key === 'Home' ? ids[0] : ids.at(-1),
    button = on?.closest<HTMLElement>('[data-way]');
  // One that is gone meanwhile gives way to the next, away from the end that was asked for.
  if (id !== d.id && leave(id, arrow ? side : e.key === 'Home' ? 1 : -1) && button) pressed = Number(button.dataset.way);
});

/** How near the edge a slide may not start: there, it is the browser's own « back ». */
const EDGE = 30;
/** How far a finger goes before it is known to slide, and before it changes the dream; and how fast it may do so sooner. */
const START = 10;
const FAR = 70;
const FAST = 0.5;
/** A finger that stays longer before it moves selects text, or opens a menu. */
const PRESS = 400;
/** Where a slide is something else's: the photos', those being put in order, a field's. */
const TAKEN = '[data-strip], [data-order=""], [data-grip], .steps-row, .marks, .inplace, input, textarea, select, [contenteditable]';

function bindButtons(): void {
  for (const b of $$<HTMLButtonElement>('[data-way]'))
    b.onclick = () => {
      const way = Number(b.dataset.way);
      if (leave(b.dataset.to, way)) pressed = way;
    };
}
/** What a dream's page does with them. `busy`: why it is not to be left now, if so. */
export function bindSteps(p: Place, busy: () => string): void {
  const main = $('main'),
    page = $('.dream', main),
    came = asked;
  asked = null;
  leaving = false;
  const button = (way: number): HTMLButtonElement | null => $(`[data-way="${way}"]`, main);
  if (!button(1)) return;
  /** False when the dream stays: there is none that way, or something would be lost. */
  leave = (id, way) => {
    if (!id) return false;
    const why = busy();
    if (why) {
      toast(why, 5000);
      return false;
    }
    to(p, id, way);
    return true;
  };
  bindButtons();
  // Pressed again and again, the button stays under the finger or the keyboard; at the end, the other one.
  if (pressed) (button(pressed)!.disabled ? button(-pressed) : button(pressed))!.focus({ preventScroll: true });
  // The focus on a button says it already.
  else if (came && here) told.textContent = `${here.d.title} · ${$('#where').firstChild!.textContent}`;
  pressed = 0;
  if (came && slid && !reducedMotion().matches)
    page.animate(
      [
        { transform: `translateX(${came.way * 60}px)`, opacity: 0 },
        { transform: 'none', opacity: 1 },
      ],
      {
        duration: 180,
        easing: 'ease-out',
      },
    );
  slid = false;

  let begun: { x: number; y: number; at: number; id: number } | null = null,
    sliding = false;
  const put = (x: number): void => {
    page.style.transform = x && !reducedMotion().matches ? `translateX(${x}px)` : '';
  };
  const end = (): void => {
    if (sliding && !reducedMotion().matches)
      page.animate([{ transform: page.style.transform || 'none' }, { transform: 'none' }], { duration: 160, easing: 'ease-out' });
    begun = null;
    sliding = false;
    put(0);
  };
  main.addEventListener(
    'touchstart',
    e => {
      // A second finger zooms.
      if (e.touches.length > 1) return end();
      const { clientX: x, clientY: y, identifier: id } = e.touches[0];
      if (x < EDGE || x > innerWidth - EDGE || (visualViewport?.scale ?? 1) > 1.01) return;
      if ((e.target as Element).closest(TAKEN) || getSelection()?.isCollapsed === false) return;
      begun = { x, y, at: e.timeStamp, id };
    },
    { passive: true },
  );
  main.addEventListener(
    'touchmove',
    e => {
      const t = begun && [...e.touches].find(f => f.identifier === begun!.id);
      if (!begun || !t) return;
      const x = t.clientX - begun.x,
        y = t.clientY - begun.y;
      if (!sliding) {
        if (Math.hypot(x, y) < START) return;
        // Down or up, the page scrolls.
        if (Math.abs(x) < 1.5 * Math.abs(y) || e.timeStamp - begun.at > PRESS || getSelection()?.isCollapsed === false) {
          begun = null;
          return;
        }
        sliding = true;
      }
      // At the end of the list it follows only a little.
      put(button(x < 0 ? 1 : -1)?.dataset.to ? x : x / 5);
    },
    { passive: true },
  );
  main.addEventListener('touchend', e => {
    const t = begun && [...e.changedTouches].find(f => f.identifier === begun!.id);
    if (!begun || !t) return;
    const x = t.clientX - begun.x,
      far = Math.abs(x) > FAR || (Math.abs(x) > FAR / 2 && Math.abs(x) / (e.timeStamp - begun.at) > FAST);
    // What is under the finger is not tapped as well.
    if (sliding) e.preventDefault();
    const way = x < 0 ? 1 : -1;
    if (sliding && far && leave(button(way)?.dataset.to, way)) {
      begun = null;
      slid = true;
      return;
    }
    end();
  });
  main.addEventListener('touchcancel', end);
}
/** Which button changed the dream, and whether a finger did, for the page that comes. */
let pressed = 0,
  slid = false;
