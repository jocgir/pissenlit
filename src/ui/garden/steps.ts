// « Manage », one thing at a time: a menu without any field, and behind each of its links a step with an address of its own
// (#garden&step=…), so that the browser's « back » and a reload do what they say. A step that comes after a secret is reached
// from the one that asks for it, and only from there: by its address alone, that first one is drawn.
// The secret typed is in this module's memory only, until the change is made, the page changes or the garden closes.
import { $, app, esc, toast, val } from '../dom.ts';
import { h, tx, type MessageKey } from '../lang.ts';
import { redraw } from '../nav.ts';
import { Unopened } from './crypto.ts';
import { frame, passField, passForm } from './door.ts';
import { attempt, onClose } from './open.ts';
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

let held: string | null = null;
/** The secret given on the step before. */
const secret = (): string => {
  if (held === null) throw new Unopened();
  return held;
};
/** A step under way, and what the door says should the garden close on it now. */
export interface Under {
  says: MessageKey;
}
let under: Under | null = null,
  closedOn: Under | null = null,
  note: MessageKey | null = null;
export const underWay = (): Under | null => under;
const forget = (): void => {
  held = under = closedOn = note = null;
};
onClose(() => {
  closedOn = under;
  note = under?.says ?? null;
  held = under = null;
});
addEventListener('hashchange', forget);
/** On the door: what came of the step the garden closed on. */
export const doorNote = (): string => (note ? `<p class="notice mt" role="status" id="gMid">${h(note)}</p>` : '');
/** What came of it once closed: true when the door is there to say it. */
export function toldAtDoor(u: Under | null, says: MessageKey): boolean {
  if (!u || closedOn !== u) return false;
  note = says;
  // Drawn again: what opens the garden may have changed too.
  void redraw();
  return true;
}

// ---- Pages ----

/** A form drawn later on the page goes by its title too. */
export const titled = (form: HTMLElement): void => form.setAttribute('aria-labelledby', 'gTitle');

/**
 * `back`: the page it comes from. `of`: what it is about, when there are several. `begun`: something is under way, which the
 * garden may close on.
 */
export function page(title: string, back: string, inner: string, { of = '', begun = false } = {}): void {
  under = begun ? { says: 'garden.midNothing' } : null;
  if (!begun) held = null;
  closedOn = note = null;
  app.innerHTML = frame(title, `${of ? `<p class="soft">${of}</p>` : ''}<p><a href="${back}">‹ ${h('garden.back')}</a></p>${inner}`, true);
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
    void attempt(
      $<HTMLButtonElement>('.btn', f),
      async () => {
        const typed = val('#' + field);
        await o.check(typed);
        if (f.isConnected) goOnTo(o.next, o.keep === false ? null : typed, () => o.draw(secret));
        else o.left?.();
      },
      unopened,
    );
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
      if (u) u.says = 'garden.midSent';
      try {
        await work(w);
      } catch (e) {
        if (sent && unsure(e) && !(e instanceof Unopened)) {
          if (u) u.says = o.lost;
          if (toldAtDoor(u, o.lost)) return;
          if (!form.isConnected) return toast(tx(o.lost), 12_000, true);
          held = null;
          const host = form.closest<HTMLElement>('.card')!;
          host.innerHTML = `<p class="notice" role="alert" tabindex="-1">${h(o.lost)}</p>`;
          $('p', host).focus();
          return;
        }
        if (u) u.says = 'garden.midNothing';
        toldAtDoor(u, 'garden.midNothing');
        // What was given before no longer opens it: asked for again.
        if (e instanceof Unopened && form.isConnected) location.replace(at(AFTER[stepOf()] ?? stepOf()));
        throw e;
      }
      if (toldAtDoor(u, o.done)) return;
      if (form.isConnected) location.replace(at());
      toast(tx(o.done));
    },
    o.unopened,
  );
}

/** A menu: links, each with a line that says what is behind. */
export type Choice = [href: string, title: string, line: string];
export const menu = (choices: Choice[], label: string): string =>
  `<nav aria-label="${label}"><ul class="choices">${choices
    .map(([to, title, line]) => `<li><a href="${esc(to)}"><span><b>${title}</b>${line ? `<small>${line}</small>` : ''}</span></a></li>`)
    .join('')}</ul></nav>`;
