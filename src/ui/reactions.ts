// Reactions: the pills (an emoji and how many), who they are from, and the row one chooses from. It knows neither the server
// nor where it is: what to show and what to do are given to it, so that any discussion may have them.
import type { Reaction } from '../../shared/api.ts';
import { ME_TOO, MORE, QUICK } from '../../shared/reactions.ts';
import { locale } from 'descaps-common/i18n';
import { $, $$, busy, copy, esc } from './dom.ts';
import { h, lang, tx } from './lang.ts';

export interface Reactions {
  /** What it is on, unlike any other on the page. */
  key: string;
  /** In the order they came. */
  list: Reaction[];
  /** Who will see one's reaction, said where one chooses it. */
  note: string;
  /** Chooses an emoji, or takes one's own away (null); absent where one cannot react. */
  choose?: (emoji: string | null) => Promise<void>;
  /** Takes one away for good; `mayDrop`: which ones. */
  drop: (r: Reaction) => Promise<void>;
  mayDrop: (r: Reaction) => boolean;
  /** Where the button goes; without it, after the pills. */
  button?: HTMLElement;
  /** What a long press opens the row from, and the words it then lets one copy. */
  press?: { on: HTMLElement; text: string };
}
/** How long a finger stays, and how far it may move meanwhile. */
const PRESS = 450;
const SLOP = 10;
const FACE =
  '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M20.3 11a8.5 8.5 0 1 1-7.3-7.3"/><path d="M8 14a4.3 4.3 0 0 0 7 0"/><path d="M8.7 9.6v.2M14.3 9.6v.2M19 2.5v6M16 5.5h6"/></svg>';
const whose = (r: Reaction): string => (r.mine ? tx('talk.you') : r.name);
const names = (l: Reaction[]): string => new Intl.ListFormat(locale(lang())).format(l.map(whose));

/** The one open, over the page. */
let over: { el: HTMLElement; from: HTMLElement; close: (back?: boolean) => void } | null = null;
/** Closes it: what it is about is drawn anew, or gone. */
export const closeReactions = (): void => over?.close();
/** What waits for it to be closed: what is around it is not drawn anew meanwhile. */
const waiting: (() => void)[] = [];
/** Until the one that is open is closed; null when none is. */
export const reacting = (): Promise<void> | null => (over?.el.isConnected ? new Promise(r => waiting.push(r)) : null);
addEventListener('hashchange', closeReactions);
/** After the keyboard was used in it: back to the pill or the button, on what is drawn by now; else to the page. */
function focusBack(key: string, emoji = ''): void {
  if (document.activeElement && document.activeElement !== document.body) return;
  const host = $(`[data-reacts-of="${CSS.escape(key)}"]`),
    to = (emoji && host && $(`[data-who="${emoji}"]`, host)) || $(`[data-react-to="${CSS.escape(key)}"]`) || $('main');
  if (to?.matches('main')) to.tabIndex = -1;
  to?.focus({ preventScroll: true });
}
/** Opens a small panel beside `from`, closed by a touch elsewhere, Escape, or the focus that goes elsewhere; and gives what closes it. */
function float(from: HTMLElement, label: string, html: string): { el: HTMLElement; close: () => void } {
  over?.close();
  const el = document.createElement('div'),
    stop = new AbortController(),
    { signal } = stop;
  el.className = 'reacting';
  el.popover = 'manual';
  el.tabIndex = -1;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', label);
  el.innerHTML = html;
  (from.closest('main') ?? document.body).append(el);
  el.showPopover?.();
  const close = (back = false): void => {
    if (over?.el !== el) return;
    over = null;
    for (const then of waiting.splice(0)) then();
    stop.abort();
    el.remove();
    if (from.hasAttribute('aria-expanded')) from.setAttribute('aria-expanded', 'false');
    if (back) from.focus({ preventScroll: true });
  };
  /** Its own button, which closes it by itself. */
  const again = (t: Node): boolean => from.matches('button') && from.contains(t);
  over = { el, from, close };
  if (from.hasAttribute('aria-expanded')) from.setAttribute('aria-expanded', 'true');
  place();
  // The keyboard of a phone that goes away changes the window too: it follows what it is about.
  addEventListener('resize', place, { signal });
  addEventListener(
    'pointerdown',
    e => {
      const t = e.target as Element;
      if (!el.contains(t) && !again(t)) close();
    },
    { signal, capture: true },
  );
  addEventListener(
    'keydown',
    e => {
      if (e.key !== 'Escape' || !el.isConnected) return;
      e.preventDefault();
      e.stopPropagation();
      close(true);
    },
    { signal, capture: true },
  );
  el.addEventListener('focusout', e => {
    const to = e.relatedTarget as Node | null;
    // On an iPad or an iPhone, a button that is touched does not get the focus: it goes nowhere, or to the page around.
    if (to && !to.contains(el) && !el.contains(to) && !again(to)) close();
  });
  return { el, close: () => close() };
}
/** Above what it is about, or below it where there is no room. */
function place(): void {
  if (!over) return;
  const { el, from } = over,
    at = from.getBoundingClientRect(),
    { offsetWidth: w, offsetHeight: t } = el,
    wide = document.documentElement.clientWidth,
    y = at.top - t - 6 >= 8 ? at.top - t - 6 : Math.min(at.bottom + 6, Math.max(8, innerHeight - t - 8));
  el.style.left = `${Math.max(8, Math.min(at.left, wide - w - 8)) + scrollX}px`;
  el.style.top = `${y + scrollY}px`;
}

const face = (emoji: string, mine: string | undefined): string => {
  const said = emoji === ME_TOO ? ` title="${h('react.meToo')}" aria-label="${emoji} ${h('react.meToo')}"` : '';
  return `<button type="button" data-emoji="${emoji}" aria-pressed="${emoji === mine}"${said}>${emoji}</button>`;
};
/** The row to choose from; `held`: opened by a long press, which would otherwise have chosen the words. */
function choice(r: Reactions, from: HTMLElement, held = false): void {
  const mine = r.list.find(x => x.mine)?.emoji,
    more = !!mine && MORE.includes(mine),
    { el, close } = float(
      from,
      tx('react.add'),
      `<div class="faces">${QUICK.map(e => face(e, mine)).join('')}<button type="button" data-more aria-expanded="${more}" aria-label="${h('react.more')}" title="${h('react.more')}">+</button></div>
      <div class="faces" data-all ${more ? '' : 'hidden'}>${MORE.map(e => face(e, mine)).join('')}</div>${
        held ? `<button type="button" class="link" data-copy>${h('react.copy')}</button>` : ''
      }<p class="hint">${esc(r.note)}</p>`,
    ),
    all = $('[data-all]', el),
    plus = $('[data-more]', el);
  plus.onclick = () => {
    all.hidden = !all.hidden;
    plus.setAttribute('aria-expanded', String(!all.hidden));
    place();
    if (!all.hidden) $('button', all).focus({ preventScroll: true });
  };
  if (held)
    $('[data-copy]', el).onclick = () => {
      close();
      void copy(r.press!.text, tx('react.copied'));
    };
  for (const b of $$<HTMLButtonElement>('[data-emoji]', el))
    b.onclick = e => {
      // By the keyboard: it goes back to where it was, on what is drawn anew.
      const keys = !e.detail,
        { emoji } = b.dataset;
      void busy(b, async () => {
        try {
          await r.choose!(emoji === mine ? null : emoji!);
        } finally {
          close();
          if (keys) focusBack(r.key);
        }
      });
    };
  ($('[aria-pressed="true"]', el) ?? $('button', el)).focus({ preventScroll: true });
}
/** Who chose this emoji. */
function who(r: Reactions, emoji: string, from: HTMLElement): void {
  const l = r.list.filter(x => x.emoji === emoji),
    title = emoji === ME_TOO ? `${emoji} ${tx('react.meToo')}` : emoji;
  const { el, close } = float(
    from,
    `${title} ${names(l)}`,
    `<p><b>${esc(title)}</b></p><ul>${l
      .map(
        x =>
          `<li><span>${esc(whose(x))}</span>${
            r.mayDrop(x)
              ? `<button type="button" class="x" data-unreact="${esc(x.id)}" aria-label="${x.mine ? h('react.removeMine') : h('react.remove', { name: x.name })}">×</button>`
              : ''
          }</li>`,
      )
      .join('')}</ul>`,
  );
  for (const b of $$<HTMLButtonElement>('[data-unreact]', el))
    b.onclick = e =>
      busy(b, () =>
        r.drop(l.find(x => x.id === b.dataset.unreact)!).finally(() => {
          close();
          if (!e.detail) focusBack(r.key, emoji);
        }),
      );
  el.focus({ preventScroll: true });
}

/** Draws them in `host`, hidden when there is nothing to show nor to do. */
export function showReactions(host: HTMLElement, r: Reactions): void {
  const by = new Map<string, Reaction[]>();
  for (const x of r.list) by.set(x.emoji, [...(by.get(x.emoji) ?? []), x]);
  host.classList.add('reacts');
  host.dataset.reactsOf = r.key;
  host.innerHTML = [...by]
    .map(
      ([emoji, l]) =>
        `<button type="button" class="pill${l.some(x => x.mine) ? ' mine' : ''}" data-who="${esc(emoji)}" aria-haspopup="dialog" aria-expanded="false" title="${esc(names(l))}" aria-label="${esc(`${emoji} ${l.length} (${names(l)})`)}">${esc(emoji)} <span>${l.length}</span></button>`,
    )
    .join('');
  for (const b of $$('[data-who]', host)) b.onclick = () => (over?.from === b ? over.close() : who(r, b.dataset.who!, b));
  if (r.choose) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'react';
    b.dataset.reactTo = r.key;
    b.title = tx('react.add');
    for (const [k, v] of Object.entries({ label: b.title, haspopup: 'dialog', expanded: 'false' })) b.setAttribute('aria-' + k, v);
    b.innerHTML = FACE;
    b.onclick = () => (over?.from === b ? over.close() : choice(r, b));
    (r.button ?? host).append(b);
    if (r.press) longPress(r.press.on, () => choice(r, r.press!.on, true));
  }
  host.hidden = !host.childElementCount;
}
function longPress(on: HTMLElement, then: () => void): void {
  let begun: { x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null,
    held = false;
  const end = (): void => {
    clearTimeout(begun?.timer);
    begun = null;
    delete on.dataset.pressed;
  };
  // Its words are not chosen meanwhile (style.css).
  on.dataset.press = '';
  on.addEventListener(
    'touchstart',
    e => {
      end();
      held = false;
      if (e.touches.length > 1 || (e.target as Element).closest('button')) return;
      on.dataset.pressed = '';
      const { clientX: x, clientY: y } = e.touches[0];
      begun = {
        x,
        y,
        timer: setTimeout(() => {
          held = true;
          then();
        }, PRESS),
      };
    },
    { passive: true },
  );
  on.addEventListener(
    'touchmove',
    e => {
      if (begun && Math.hypot(e.touches[0].clientX - begun.x, e.touches[0].clientY - begun.y) > SLOP) end();
    },
    { passive: true },
  );
  on.addEventListener('touchend', e => {
    // What is under the finger is not tapped as well.
    if (held) e.preventDefault();
    end();
  });
  on.addEventListener('touchcancel', end);
  // Android's own menu, which would take the finger away.
  on.addEventListener('contextmenu', e => {
    if (begun) e.preventDefault();
  });
}
