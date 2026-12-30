// « Manage », one thing at a time: a menu without any field, and behind each of its links a step with an address of its own
// (#garden&step=…), so that the browser's « back » and a reload do what they say. A step that comes after a secret is reached
// from the one that asks for it, and only from there: by its address alone, that first one is drawn.
// The secret typed is in this module's memory only, until the change is made, the page changes or the garden closes.
import { $, $$, app, esc, toast, val } from '../dom.ts';
import { h, tx, type MessageKey } from '../lang.ts';
import { redraw } from '../nav.ts';
import { known } from '../session.ts';
import { Unopened } from './crypto.ts';
import { frame, passField, passForm } from './door.ts';
import { attempt, garden, onClose, theirs } from './open.ts';
import { SECRET } from './reveal.ts';
import { unsure, type Wire } from './vault.ts';
import { wire } from './wire.ts';

const asked = (): URLSearchParams => new URLSearchParams(location.hash.slice(1));
export const stepOf = (): string => asked().get('step') ?? '';
/** The address of a step of the page one is on, or of its menu. */
export const at = (step = ''): string => {
  const which = asked().get('garden');
  return `#garden${which ? '=' + encodeURIComponent(which) : ''}${step && '&step=' + step}`;
};
/** What a step comes after. */
const AFTER: Record<string, string> = {
  'pass-new': 'pass',
  'code-new': 'code',
  'forgot-new': 'forgot',
  'device-name': 'device-add',
  'move-mine': 'move',
};
/** Draws the step of the address; one that is not of this page, or that lacks what comes before it, gives way to the first. */
export function drawStep(steps: Record<string, () => void>): void {
  const step = stepOf();
  if (Object.hasOwn(steps, step)) steps[step]();
  else location.replace(at(Object.hasOwn(AFTER, step) ? AFTER[step] : ''));
}

// ---- What is typed, and what is said when the garden closes on it ----

/** How long a secret typed on a step waits for what comes next, whatever the garden's own delay: it may be « until the app closes ». */
const KEPT = 15 * 60_000;
let held: string | null = null,
  /** When it is to be forgotten, or what is typed on a step that has nothing before it; 0: nothing is. */
  until = 0,
  /** What the first step says then, at its address. */
  tooLate: { hash: string; says: string } | null = null;
/** The secret given on the step before. */
const secret = (): string => {
  if (held === null) throw new Unopened();
  return held;
};
/** A step under way. */
export interface Under {
  /** What the door says should the garden close on it now. */
  says: string;
  /** Something it asked for is on its way: the step stays until it ends. */
  going: boolean;
  /** What stays on the device though nothing was changed. */
  left?: string;
  /** Whose step it is: the garden it is about, and the account. */
  garden: string;
  who: string | null;
}
/** What the garden closed on, until a door of the same garden and the same account has said it, soon after. */
interface Note {
  u: Under;
  said: boolean;
  at: number;
  /** Which garden the address named. */
  asked: string | null;
}
let under: Under | null = null,
  note: Note | null = null;
const account = (): string | null => known()?.email ?? null;
export const underWay = (): Under | null => under;
const late = (says: string): string => `<p class="notice mt" role="status" id="gLate">${esc(says)}</p>`;
/** The secret waited for too long: back to where it is typed, whose fields are empty. True when it did. */
export function expired(): boolean {
  if (!until || Date.now() < until || under?.going) return false;
  const says = [tx('garden.heldLate'), under?.left].filter(Boolean).join(' '),
    first = AFTER[stepOf()];
  held = null;
  until = 0;
  if (first) {
    tooLate = { hash: at(first), says };
    location.replace(at(first));
    return true;
  }
  const typed = $$<HTMLInputElement>(TYPED);
  for (const i of typed) i.value = '';
  $('#gLate')?.remove();
  typed[0]?.closest('.card')?.insertAdjacentHTML('beforebegin', late(says));
  return true;
}
/** The secrets of a step: never those of a door, which may be over it. */
const TYPED = `main :is([${SECRET}], #gCode)`;
for (const e of ['input', 'change'])
  addEventListener(e, ({ target }) => {
    if (under && !AFTER[stepOf()] && (target as Element).matches?.(TYPED)) until = Date.now() + KEPT;
  });
setInterval(expired, 5000);
// The timers of a device that sleeps are stopped.
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) expired();
});
onClose(() => {
  note = under && { u: under, said: false, at: Date.now(), asked: asked().get('garden') };
  held = under = null;
  until = 0;
  tooLate = null;
});
addEventListener('hashchange', () => {
  held = under = null;
  until = 0;
  if (note?.said) note = null;
  if (tooLate?.hash !== location.hash) tooLate = null;
});
/** At the door of `garden`: what came of the step it closed on. Null: a page in the place of that door, which does not know it. */
export function doorNote(garden: string | null): string {
  if (note && (note.u.who !== account() || Date.now() - note.at > KEPT)) note = null;
  if (!note || (garden === null ? note.asked !== asked().get('garden') : note.u.garden !== garden)) return '';
  if (garden !== null) note.said = true;
  return `<p class="notice mt" role="status" id="gMid">${esc(note.u.says)}</p>`;
}
/** What came of it, said by the door if the garden closed meanwhile or does so now. True when it is on the page. */
export function toldAtDoor(u: Under | null, says: string): boolean {
  if (!u) return false;
  u.says = says;
  if (note?.u !== u) return false;
  note.at = Date.now();
  note.said = false;
  if (!$('#gMid')) return false;
  // Drawn again: what opens the garden may have changed too.
  void redraw();
  return true;
}
/** Where one was: a button that was off while it worked has lost the focus. */
export function focusIn(form: HTMLElement): void {
  const on = document.activeElement ?? document.body;
  if (!form.isConnected || (on !== document.body && (!form.contains(on) || on.matches('input')))) return;
  ($('input:not([hidden]):not([type=file])', form) ?? $('.btn', form)).focus({ preventScroll: true });
}

// ---- Pages ----

/** A form drawn later on the page goes by its title too. */
export const titled = (form: HTMLElement): void => form.setAttribute('aria-labelledby', 'gTitle');

/**
 * `back`: the page it comes from. `of`: what it is about, when there are several. `begun`: something is under way, which the
 * garden may close on.
 */
export function page(title: string, back: string, inner: string, { of = '', begun = false } = {}): void {
  const which = (theirs(asked().get('garden') ?? '') ?? garden()!.g).id;
  under = begun ? { says: tx('garden.midNothing'), going: false, garden: which, who: account() } : null;
  held = null;
  until = 0;
  if (note?.u.garden === which) note = null;
  // Not on a page that only waits for the step.
  const why = begun && tooLate ? late(tooLate.says) : '';
  if (begun) tooLate = null;
  app.innerHTML = frame(
    title,
    `${of ? `<p class="soft">${of}</p>` : ''}<p><a href="${back}">‹ ${h('garden.back')}</a></p>${why}${inner}`,
    true,
  );
  const h1 = $('h1'),
    form = $<HTMLFormElement>('main form'),
    first = form && $<HTMLInputElement>('input:not([hidden])', form);
  h1.id = 'gTitle';
  h1.tabIndex = -1;
  // Named after the title, the form says it when one of its fields takes the focus.
  if (form) titled(form);
  (first && first.type !== 'file' ? first : h1).focus({ preventScroll: true });
}
export const card = (inner: string, title = '', id = ''): string =>
  `<section class="card mt" ${id && `id="${id}"`}>${title && `<h2>${title}</h2>`}${inner}</section>`;
/** Goes on to what comes after, with what was typed: an address without the event that would draw it from nothing. */
export function goOnTo(step: string, typed: string | null, draw: () => void): void {
  history.pushState(null, '', at(step));
  scrollTo(0, 0);
  draw();
  held = typed;
  until = Date.now() + KEPT;
}

/** The one way the passphrase in use is asked for: alone on its page, right before what needs it, and tried at once. */
export function askPresent(
  title: string,
  o: {
    /** What a password manager keeps it under: the garden's name, never the account's. */
    who: string;
    of?: string;
    why?: string;
    back?: string;
    /** What to do without it. */
    forgot: string;
    /** Says no when it is not the right one. */
    check: (typed: string) => Promise<unknown>;
    /** The page was left while it was tried. */
    left?: () => void;
    /** False: what comes after has no use for it. */
    keep?: boolean;
    next: string;
    draw: (typed: () => string) => void;
  },
): void {
  page(
    title,
    o.back ?? at(),
    card(
      `${o.why ? `<p class="soft mt">${o.why}</p>` : ''}<p class="mt">${h('garden.nowFirst')}</p>${passForm('gPresent', passField('gNow', 'garden.passNow'), h('garden.next'), { who: o.who })}${o.forgot}`,
    ),
    { of: o.of, begun: true },
  );
  tried('gPresent', 'gNow', o, 'garden.wrong');
}
/** Tries what was typed in a form of one secret, then goes on with it. */
export function tried(
  id: string,
  field: string,
  o: { check: (typed: string) => Promise<unknown>; left?: () => void; keep?: boolean; next: string; draw: (typed: () => string) => void },
  unopened: MessageKey,
): void {
  const f = $<HTMLFormElement>('#' + id);
  f.onsubmit = e => {
    e.preventDefault();
    if (expired()) return;
    const u = under;
    if (u) u.going = true;
    void attempt(
      $<HTMLButtonElement>('.btn', f),
      async () => {
        const typed = val('#' + field);
        await o.check(typed);
        if (f.isConnected) goOnTo(o.next, o.keep === false ? null : typed, () => o.draw(secret));
        else o.left?.();
      },
      unopened,
    ).then(() => {
      if (u) u.going = false;
      focusIn(f);
    });
  };
}

/**
 * Makes a change, once confirmed in `form`. Whatever happens to the page or to the garden meanwhile, what came of it is said:
 * done, nothing changed, or, without an answer from the server, that it may be (`lost`).
 */
export function commit(
  form: HTMLElement,
  b: HTMLButtonElement | null,
  work: (w: Wire) => Promise<unknown>,
  o: { done: MessageKey; lost: MessageKey; unopened: MessageKey },
): Promise<void> {
  const u = under;
  if (expired()) return Promise.resolve();
  let stays = false;
  return attempt(
    b,
    async () => {
      let sent = false;
      const w: Wire = {
        ...wire,
        call: (method, ...rest) => {
          if (method !== 'GET') sent = true;
          return wire.call(method, ...rest);
        },
      };
      if (u) {
        u.says = tx('garden.midSent');
        u.going = true;
      }
      try {
        await work(w);
      } catch (e) {
        if (sent && unsure(e) && !(e instanceof Unopened)) {
          if (toldAtDoor(u, tx(o.lost))) return;
          if (!form.isConnected) return toast(tx(o.lost), 12_000, true);
          held = null;
          until = 0;
          const host = form.closest<HTMLElement>('.card')!;
          host.innerHTML = `<p class="notice" role="alert" tabindex="-1">${h(o.lost)}</p>`;
          $('p', host).focus();
          return;
        }
        toldAtDoor(u, tx('garden.midNothing'));
        // What was given before no longer opens it: asked for again.
        if (e instanceof Unopened && form.isConnected) location.replace(at(AFTER[stepOf()] ?? stepOf()));
        else stays = true;
        throw e;
      } finally {
        if (u) u.going = false;
      }
      // Said by the door too, should the garden close as soon as this ends.
      if (toldAtDoor(u, tx(o.done))) return;
      if (form.isConnected) location.replace(at());
      toast(tx(o.done));
    },
    o.unopened,
  ).then(() => {
    if (stays) focusIn(form);
  });
}

/** A menu: links, each with a line that says what is behind. */
export type Choice = [href: string, title: string, line: string];
export const menu = (choices: Choice[], label: string): string =>
  `<nav aria-label="${label}"><ul class="choices">${choices
    .map(([to, title, line]) => `<li><a href="${esc(to)}"><span><b>${title}</b>${line ? `<small>${line}</small>` : ''}</span></a></li>`)
    .join('')}</ul></nav>`;
