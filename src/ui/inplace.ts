// What is changed where it is read, on a dream's page: a text opens in its own place, a choice in a small panel under it.
// Leaving it saves what was changed, or Enter on a single line; Escape gives back what was there; « Saved » offers to undo.
// « Save » is greyed out as long as nothing was; who sees it is saved by that button only. What is typed is kept
// until the server has it: in this browser, or for a locked dream in the memory of the open garden only, which seals it as it
// closes (garden/extras.ts). Refused, it stays there and says why; changed on another device meanwhile, both are shown.
// The page may be drawn again at any time: what is open lives here, and takes its place again.
import type { Dream } from '../../shared/api.ts';
import { refused } from './api.ts';
import { $, $$, esc, oops, toast } from './dom.ts';
import { dropDraft, keepDraft, readDraft } from './drafts.ts';
import { keepTyped, typedOn } from './garden/extras.ts';
import { mine, onClose } from './garden/open.ts';
import { Changed, inGarden } from './garden/source.ts';
import { h, tx } from './lang.ts';
import { redraw } from './nav.ts';
import { inTurn } from './steps.ts';

export interface Panel<V> {
  html: (v: V) => string;
  /** Once it is there; `changed`: what it holds was changed by a script. */
  bind?: (box: HTMLElement, changed: () => void) => void;
  /** Whenever something is chosen or typed in it. */
  sync?: (box: HTMLElement) => void;
  /** What it holds; undefined while it makes no sense, which the browser or the panel itself says. */
  read: (box: HTMLElement) => V | undefined;
  /** Whether what was just chosen, `on`, says it all: then it is saved at once. */
  whole?: (box: HTMLElement, on: Element) => boolean;
  /** One choice and nothing else: made, it is saved and closed, without a button. Gone through by the arrows, it is not made yet. */
  simple?: boolean;
  /** Changed, it is saved by its button only, never by leaving it. */
  asks?: boolean;
  /** What it holds, to tell whether it was changed, where what is read of it does not say it all; it changes nothing. */
  holds?: (box: HTMLElement) => string;
  /** What it needs before it is drawn. */
  ready?: () => Promise<void>;
}
/** Something that can be changed in place, named by `key` in the page: data-field. */
export interface Field<V = unknown> {
  key: string;
  /** What it is called. Plain text. */
  label: string;
  /** What the dream says of it; undefined once it is no longer there. */
  now: (d: Dream) => V | undefined;
  /** `was`: what it said when it was opened; `d`: the dream as it was then. */
  send: (v: V, was: V, d: Dream) => Promise<Dream>;
  text?: { max: number; many?: boolean; needed?: boolean; mode?: string };
  panel?: Panel<V>;
  /** How a value reads, to show what another device put there in `d`. Plain text. */
  says: (v: V, d: Dream) => string;
  /** A question to answer before it is sent: null gives it up. Another value may come of it. */
  ask?: (v: V, d: Dream) => Promise<V | null>;
  /** Whether « Undo » can take it back. */
  undo?: (v: V, was: V) => boolean;
  /** What else « Undo » puts back, of the dream as it was `before`. */
  back?: (d: Dream, before: Dream) => Promise<void>;
  /** Whether it goes into a locked category, or out of one: another dream is made of it, and nothing else may be typed meanwhile. */
  away?: (v: V, d: Dream) => boolean;
}
interface Page {
  d: Dream;
  fields: Field[];
  /** Shows the dream as it is now. */
  show: (d: Dream) => void;
  /** It has another address since: it went into a locked category, or out of it. */
  moved: (d: Dream) => void;
}
interface Open {
  f: Field;
  d: Dream;
  was: unknown;
  /** What its fields hold; null as long as nothing was changed. */
  raw: string | null;
  /** What it said when it was drawn, before anything was changed (holds). */
  base: string;
  box: HTMLElement | null;
  saving: boolean;
  /** Not saved, and why, in words: it waits for a button, and is not left by the arrows. */
  stuck: string;
  /** Asked once, and no answer came: it may be saved, so that even what was there before is worth asking. */
  asked: boolean;
  /** What another device put there meanwhile. */
  theirs?: { v: unknown; d: Dream };
  /** Where the keyboard was in it when the page was drawn again. */
  at: { id: string; from: number | null; to: number | null } | null;
  /** The last thing pressed was in it, but not to type there, and no key since: a focus that goes nowhere does not leave it. */
  held: boolean;
  /** What was last chosen in it was by the finger or the mouse, not from key to key. */
  pointed: boolean;
  /** An arrow is down: the choices are gone through. */
  browsing: boolean;
}

const J = JSON.stringify;
/** The same whatever the order of its parts, and those that say nothing left out. */
const plain = (v: unknown): string =>
  J(v, (_, x: unknown) =>
    x && typeof x === 'object' && !Array.isArray(x)
      ? Object.fromEntries(
          Object.entries(x)
            .filter(([, y]) => y !== null && y !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : x,
  ) ?? '';
const DRAFT = 'in:';
let page: Page | null = null;
let live: Open[] = [];
/** The dreams on their way into a locked category or out of it: whatever draws their page, nothing is typed there. */
const leaving = new Set<string>();
/** Nothing of a garden stays here once it is closed: what was typed is sealed with it. */
onClose(() => {
  live = live.filter(e => !inGarden(e.d));
  if (page && inGarden(page.d)) page = null;
});

// ---- The page ----

const PEN =
  '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>';
/** What is read, and the way to change it; nothing said yet, a discreet « + … ». `says`: HTML with a [data-says] in it; `under`: what follows. */
export const editable = (f: Field, says: string, under = ''): string =>
  `<div class="field" data-field="${esc(f.key)}">${says}${
    says
      ? // Never alone on a line: the last word goes with it.
        `<span class="join">&#8288;<button type="button" class="pen" data-edit aria-label="${h('inplace.edit', { name: f.label })}">${PEN}</button></span>`
      : `<button type="button" class="more" data-edit>+ ${esc(f.label)}</button>`
  }${under}</div>`;
const placeOf = (key: string): HTMLElement | undefined => $$('main [data-field]').find(e => e.dataset.field === key);
/** A field of the page as it is drawn now: a step is known by its words, wherever it was put since. */
const fieldOf = (key: string): Field | undefined =>
  page?.fields.find(f => f.key === key) ??
  (key.startsWith('step:') ? page?.fields.find(f => f.key.startsWith('step:') && wordsOf(f.key) === wordsOf(key)) : undefined);
/** The same, only if it can be changed there: one of a dream come true meanwhile, say, has no place any more. */
const usable = (key: string, d: Dream): Field | undefined => {
  const f = fieldOf(key);
  return f && placeOf(f.key) && f.now(d) !== undefined ? f : undefined;
};
const wordsOf = (key: string): string => key.split(':').slice(2).join(':');

/** Before the page is drawn again: what is open leaves it, as it is. */
export function letGo(): void {
  for (const e of live) {
    if (!e.box) continue;
    const on = document.activeElement as HTMLInputElement | null;
    e.raw = rawOf(e);
    e.at = on && e.box.contains(on) ? { id: on.id, ...ends(on) } : null;
    const { box } = e;
    // First, or the browser says that it was left.
    e.box = null;
    box.remove();
  }
}
const ends = (i: HTMLInputElement): { from: number | null; to: number | null } =>
  i.matches('textarea, [type=text]') ? { from: i.selectionStart, to: i.selectionEnd } : { from: null, to: null };
/** Once it is drawn: what was open takes its place again, and what was not saved the last time comes back. */
export function bindInPlace(p: Page): void {
  page = p;
  if (leaving.has(p.d.id)) $('main').inert = true;
  live = live.filter(e => e.d.id === p.d.id);
  for (const e of live) {
    const f = usable(e.f.key, p.d);
    // Gone with what another device removed: it is kept below, as what was typed on a page left since.
    if (!f && !e.saving) live = live.filter(x => x !== e);
    if (!f) continue;
    e.f = f;
    void build(e);
  }
  for (const [key, said] of Object.entries(drafts(p.d))) {
    if (live.some(e => e.f.key === key)) continue;
    const [raw, was] = parsed(said);
    if (raw === undefined) continue;
    const f = usable(key, p.d);
    if (!f) {
      orphan(p.d, key, raw);
      continue;
    }
    const v = f.text ? textOf(f, raw) : undefined;
    // Saved just as the page was left; or a title erased, which is not one.
    if (f.text && (v === f.now(p.d) || (v === null && f.text.needed))) {
      unkeep(p.d, key);
      continue;
    }
    const e = made(f, p.d, was);
    e.raw = raw;
    e.stuck = tx('inplace.unsaved');
    // Changed elsewhere since it was typed: said now, and a button chooses.
    const v2 = f.now(p.d);
    if (J(v2) !== J(was)) {
      e.stuck = tx('garden.changedElsewhere');
      e.theirs = { v: v2, d: p.d };
    }
    live.push(e);
    void build(e).then(() => {
      // A choice that the server had just before the page was left.
      if (!f.panel || !e.box || plain(read(e)) !== plain(f.now(p.d))) return;
      unkeep(p.d, key);
      close(e, false);
    });
  }
}
/** Whether anything is being typed on the page, but for this one. */
const typing = (but: Open): boolean =>
  live.some(e => e !== but && (e.raw !== null || !!e.stuck)) ||
  $$<HTMLInputElement>('.add :is(input, textarea), #say textarea').some(i => i.type !== 'checkbox' && !!i.value.trim()) ||
  // What the form once began of it: its page says so.
  (!inGarden(but.d) && !!readDraft(but.d.id));
/** Whether something here is still to save, that leaving the page by the arrows would set aside. */
export const unsaved = (): boolean => live.some(e => !!e.stuck || (!!e.f.panel?.asks && e.raw !== null));
/** Whether anything is open here, typed in or not, or on its way, or about to be, under the finger: the page is not drawn again behind it. */
export const editing = (): boolean => live.length > 0 || down;
/** The words of a step, a note or a memory that is no longer there: in the field of a new one, if it is free;
 * for a step of a dream come true, which gets no new one, in that of a new note. A choice is dropped. */
function orphan(d: Dream, key: string, raw: string): void {
  if (!/^(step|note|memory|thanks):/.test(key)) {
    unkeep(d, key);
    return;
  }
  const step = key.startsWith('step:'),
    f = (step && $<HTMLInputElement>('#addStep input')) || $<HTMLInputElement>('#addNote textarea'),
    said = raw.trim();
  // Saved just as the page was left: a step has no other name than its words.
  if (!said || (step ? d.steps.some(s => s.text === said) : d.own?.notes.some(n => n.text === said))) {
    unkeep(d, key);
    return;
  }
  if (!f || f.value) return;
  f.value = raw;
  f.dispatchEvent(new Event('input', { bubbles: true }));
  unkeep(d, key);
  toast(tx('inplace.gone'), 8000, true);
}

// ---- What is typed, until it is saved ----

const drafts = (d: Dream): Record<string, string> =>
  Object.fromEntries(
    Object.entries((inGarden(d) ? typedOn(d) : readDraft('page:' + d.id)) ?? {}).flatMap(([k, v]) =>
      k.startsWith(DRAFT) && v ? [[k.slice(DRAFT.length), String(v)]] : [],
    ),
  );
function parsed(said: string): [string, unknown] | [undefined, undefined] {
  try {
    const [raw, was] = JSON.parse(said) as [unknown, unknown];
    return typeof raw === 'string' ? [raw, was] : [undefined, undefined];
  } catch {
    return [undefined, undefined];
  }
}
function put(d: Dream, key: string, said: string): void {
  if (inGarden(d)) {
    keepTyped(d, { [DRAFT + key]: said });
    return;
  }
  const { [DRAFT + key]: _, ...others } = readDraft('page:' + d.id) ?? {},
    all = said ? { ...others, [DRAFT + key]: said } : others;
  if (Object.keys(all).length) keepDraft('page:' + d.id, all);
  else dropDraft('page:' + d.id);
}
/** `raw`: only if that is still what it holds. */
const unkeep = (d: Dream, key: string, raw?: string | null): void => {
  const now = drafts(d)[key];
  if (now !== undefined && (raw === undefined || parsed(now)[0] === raw)) put(d, key, '');
};

// ---- One that is open ----

const made = (f: Field, d: Dream, was: unknown): Open => ({
  f,
  d,
  was,
  raw: null,
  base: '',
  box: null,
  saving: false,
  stuck: '',
  asked: false,
  at: null,
  held: false,
  pointed: false,
  browsing: false,
});
const inputs = (box: HTMLElement): HTMLInputElement[] => $$<HTMLInputElement>('.edits :is(input, select, textarea)', box);
/** What its fields hold, as a text. */
function rawOf(e: Open): string | null {
  if (!e.box || e.raw === null) return e.raw;
  if (e.f.text) return $<HTMLTextAreaElement>('textarea', e.box).value;
  return J(
    Object.fromEntries(
      // Of the choices, the one made: the others may be locked categories, which nothing here is to count.
      inputs(e.box).flatMap(i =>
        !i.id || (i.type === 'radio' && !i.checked) ? [] : [[i.id, i.type === 'radio' || i.type === 'checkbox' ? i.checked : i.value]],
      ),
    ),
  );
}
function write(box: HTMLElement, raw: string): void {
  let all: Record<string, unknown> = {};
  try {
    all = JSON.parse(raw) as Record<string, unknown>;
  } catch {}
  for (const i of inputs(box)) {
    const v = all[i.id];
    if (typeof v === 'boolean') i.checked = v;
    else if (typeof v === 'string') i.value = v;
  }
}
const textOf = (f: Field, raw: string): string | null => (f.text!.many ? raw : raw.replace(/\s+/g, ' ')).trim() || null;
/** What it says now; undefined when it cannot be saved so. */
function read(e: Open): unknown {
  if (e.f.text) {
    const v = textOf(e.f, $<HTMLTextAreaElement>('textarea', e.box!).value);
    return v === null && e.f.text.needed ? undefined : v;
  }
  return e.f.panel!.read(e.box!);
}

const holds = (e: Open): string => (e.f.panel?.holds ? e.f.panel.holds(e.box!) : plain(read(e)));
/** Whether it says something else than what was there; what makes no sense yet does, once it is touched. */
const changed = (e: Open): boolean => {
  const now = holds(e);
  return now !== e.base || (!now && e.raw !== null);
};
/** « Save » can be pressed once there is something to save. Greyed out, it is still found by a screen reader. */
const savable = (e: Open): boolean => changed(e) || !!e.theirs || e.asked || proposed(e);
/** A panel that offers something where nothing was said, today for a day not known, say: saved by a button or a key only, until touched. */
const proposed = (e: Open): boolean => !!e.f.panel && e.was === '' && holds(e) !== plain('');
function light(e: Open): void {
  if (e.box) $('[data-save]', e.box).setAttribute('aria-disabled', String(!savable(e)));
}

/** Puts it in the page. */
async function build(e: Open, caret: number | null = null): Promise<void> {
  const { text, panel } = e.f;
  if (panel?.ready) {
    try {
      await panel.ready();
    } catch (x) {
      live = live.filter(y => y !== e);
      oops(x);
      return;
    }
    if (!live.includes(e) || e.box) return;
  }
  const place = placeOf(e.f.key);
  if (!place) return;
  const shown = $('[data-says]', place),
    box = document.createElement('div');
  box.className = 'inplace';
  box.innerHTML = `<div class="edits">${
    text
      ? `<textarea rows="1" maxlength="${text.max}" ${text.mode ? `inputmode="${text.mode}" autocapitalize="off"` : ''} ${text.many ? '' : 'enterkeyhint="done"'} aria-label="${esc(e.f.label)}">${esc(e.was)}</textarea>`
      : `<div role="group" aria-label="${esc(e.f.label)}">${panel!.html(e.was)}</div>`
  }</div><div class="saves"><div data-why role="alert"></div><div class="row"><button type="button" class="btn sm" data-save>${h('common.save')}</button><button type="button" class="btn ghost sm" data-no>${h('common.cancel')}</button></div></div>`;
  if (inGarden(e.d)) for (const i of $$('input, textarea', box)) i.setAttribute('autocomplete', 'off');
  if (text && shown) box.style.font = getComputedStyle(shown).font;
  place.dataset.open = text ? 'text' : 'panel';
  place.append(box);
  e.box = box;
  if (panel) {
    panel.bind?.(box, () => typed(e));
    panel.sync?.(box);
  }
  e.base = holds(e);
  if (panel && e.raw !== null) {
    write(box, e.raw);
    panel.sync?.(box);
  } else if (e.raw !== null) $<HTMLTextAreaElement>('textarea', box).value = e.raw;
  if (text) grow(box);
  bind(e, box);
  tell(e);
  // What a panel brings back comes a moment later.
  queueMicrotask(() => light(e));
  if (e.at) {
    const { id, from, to } = e.at,
      field = (id && inputs(box).find(i => i.id === id)) || inputs(box)[0];
    e.at = null;
    field.focus({ preventScroll: true });
    if (from !== null) field.setSelectionRange(from, to);
  } else if (caret !== null) {
    const field = inputs(box).find(i => (text ? true : i.checked || i.type !== 'radio') && !i.disabled) ?? inputs(box)[0];
    field?.focus({ preventScroll: true });
    if (text) field.setSelectionRange(caret, caret);
    inSight(e);
  }
}
/**
 * What is open, with its buttons, above the keyboard of a phone and the message at the bottom of the page. A message that is
 * still over it goes.
 */
function inSight(e: Open): void {
  if (!e.box) return;
  const v = visualViewport,
    said = $('#toast.on'),
    start = v?.offsetTop ?? 0,
    end = Math.min(start + (v?.height ?? innerHeight), said?.getBoundingClientRect().top ?? Infinity),
    last = e.f.panel ? e.box : $('.saves', e.box),
    // Its beginning stays in sight.
    by = (): number => Math.min(last.getBoundingClientRect().bottom + 12 - end, e.box!.getBoundingClientRect().top - start - 12);
  if (by() > 0) scrollBy(0, by());
  if (said && last.getBoundingClientRect().bottom > said.getBoundingClientRect().top) said.classList.remove('on');
}
// The keyboard comes after the field is touched.
visualViewport?.addEventListener('resize', () => {
  for (const e of live) if (e.box?.contains(document.activeElement)) inSight(e);
});
/** As tall as what it holds. */
function grow(box: HTMLElement): void {
  const t = $<HTMLTextAreaElement>('textarea', box);
  t.style.height = '0';
  t.style.height = `${t.scrollHeight}px`;
}
addEventListener('resize', () => {
  for (const e of live) if (e.box && e.f.text) grow(e.box);
});
function typed(e: Open): void {
  if (!e.box) return;
  // From now on, it holds something else than what was there.
  e.raw ??= '';
  if (savable(e)) {
    e.raw = rawOf(e);
    put(e.d, e.f.key, J([e.raw, e.was]));
    light(e);
    return;
  }
  // Back to what was there: nothing to save any more, nor to say of it.
  e.raw = null;
  unkeep(e.d, e.f.key);
  e.stuck = '';
  tell(e);
}
function bind(e: Open, box: HTMLElement): void {
  const { text, panel } = e.f;
  if (panel?.simple) {
    // Also the one already made, touched again: it only closes.
    box.onclick = ev => {
      if ((ev.target as Element).matches('[type=radio]') && !e.browsing) void commit(e, true);
    };
    box.onkeyup = () => {
      e.browsing = false;
    };
  } else {
    box.oninput = () => {
      if (text) {
        grow(box);
        inSight(e);
      }
      panel?.sync?.(box);
      typed(e);
    };
    box.onchange = ev => {
      panel?.sync?.(box);
      typed(e);
      if (e.pointed && panel && !panel.asks && panel.whole?.(box, ev.target as Element)) void commit(e, true);
    };
  }
  // A name typed and not chosen yet, or taken away, is told to nobody (people.ts), and is something to lose.
  if (panel?.holds) for (const on of ['input', 'keydown', 'click']) box.addEventListener(on, () => setTimeout(() => light(e)), true);
  box.onpointerdown = () => {
    e.pointed = true;
  };
  // The keyboard stays in the field while a button beside it is pressed.
  $('.saves', box).onmousedown = ev => ev.preventDefault();
  box.onkeydown = ev => keyed(e, ev);
  box.addEventListener('focusout', ev => {
    const to = ev.relatedTarget as Node | null;
    // Drawn again, or another window in front of this one: it is not left.
    if (e.box !== box || box.contains(to) || box.contains(document.activeElement)) return;
    // On an iPad, a choice or a button that is touched takes the focus away and does not get it, once the finger is up; a menu
    // of the device does as it closes.
    if (e.held && (!to || to.contains(box))) return;
    leave(e, true);
  });
  $('[data-save]', box).onclick = () => {
    if (savable(e)) void commit(e, true);
  };
  $('[data-no]', box).onclick = () => cancel(e);
}
function keyed(e: Open, ev: KeyboardEvent): void {
  const { text, panel } = e.f;
  e.pointed = false;
  e.browsing = ev.key.startsWith('Arrow');
  if (ev.isComposing || ev.defaultPrevented) return;
  const on = ev.target as HTMLElement;
  if (ev.key === 'Escape') {
    ev.preventDefault();
    cancel(e);
  } else if (panel?.simple && ev.key === ' ' && on.matches(':checked')) {
    // The browser says nothing of a choice that the arrows are on already.
    ev.preventDefault();
    void commit(e, true);
  } else if (ev.key === 'Enter' && !on.closest('button') && !panel?.asks && (!text?.many || ev.ctrlKey || ev.metaKey)) {
    ev.preventDefault();
    void commit(e, true);
  }
}
/** What becomes of it when it is left, `keys`: by the focus; nothing while a question it asked is on screen. */
function leave(e: Open, keys = false): void {
  if ($('dialog[open]')) return;
  if (e.f.panel?.asks) {
    // Changed meanwhile, or come back to, as when what the focus was on is taken away: it stays.
    const idle = (): boolean => !!e.box && !e.stuck && !e.saving && !savable(e) && !(keys && e.box.contains(document.activeElement));
    if (idle()) void released().then(() => idle() && !$('dialog[open]') && close(e, false));
    return;
  }
  // Only gone through: no choice was made.
  if (e.f.panel?.simple) {
    if (!e.stuck && !e.saving) void released().then(() => e.stuck || e.saving || close(e, false));
  } else void commit(e);
}
/** Says why it is not saved, and what to do of it. */
function tell(e: Open): void {
  if (!e.box) return;
  const why = $('[data-why]', e.box),
    save = $('[data-save]', e.box);
  why.innerHTML = e.stuck
    ? `<p class="err">${esc(e.stuck)}</p>${e.theirs ? `<p class="text">${esc(e.f.says(e.theirs.v, e.theirs.d)) || '—'}</p>` : ''}`
    : '';
  save.textContent = tx(e.theirs ? 'garden.overwrite' : 'common.save');
  light(e);
  $('[data-no]', e.box).textContent = tx(e.theirs ? 'inplace.theirs' : 'common.cancel');
  e.box.toggleAttribute('data-stuck', !!e.stuck);
  $('.saves', e.box).hidden = !!e.f.panel?.simple && !e.stuck;
  e.box.inert = e.saving;
  e.box.setAttribute('aria-busy', String(e.saving));
}
/** Out of the page; `back`: the keyboard goes where it was opened from. */
function close(e: Open, back: boolean): void {
  live = live.filter(x => x !== e);
  const { box } = e,
    place = box?.parentElement;
  e.box = null;
  if (!box || !place) return;
  const inside = box.contains(document.activeElement);
  box.remove();
  delete place.dataset.open;
  if (back || inside) $('[data-edit]', place)?.focus({ preventScroll: true });
}
function cancel(e: Open): void {
  if (e.saving) return;
  unkeep(e.d, e.f.key);
  close(e, true);
}
/** Once the finger or the mouse is up: what is being pressed must not move under it. */
const released = async (): Promise<void> => {
  if (down) await new Promise<void>(r => ups.push(r));
  // Nor the word being composed, in Japanese say, in another field.
  while (composing?.isConnected) await new Promise(r => setTimeout(r, 50));
  await new Promise(r => setTimeout(r));
};

/** Whether anything can be done on the page of a dream, wherever it is drawn. */
function hold(id: string, on: boolean): void {
  if (on) leaving.add(id);
  else leaving.delete(id);
  if (page?.d.id === id && $('main')) $('main').inert = on;
}
/** Saves it, if it says something else. `back`: by a key or a button, not by leaving it. */
async function commit(e: Open, back = false): Promise<void> {
  if (e.saving || !e.box || !live.includes(e)) return;
  const { f, d } = e,
    shut = async (): Promise<void> => {
      unkeep(d, f.key);
      await released();
      close(e, back);
    };
  if (!savable(e) || (!back && e.raw === null && !changed(e) && !e.theirs && !e.asked)) return shut();
  let v = read(e);
  if (v === undefined) {
    if (f.text) e.stuck = tx('inplace.empty');
    else {
      const bad = inputs(e.box).find(i => !i.disabled && !i.checkValidity());
      e.stuck = bad?.validationMessage || e.stuck;
      if (back) bad?.focus();
    }
    tell(e);
    return;
  }
  // What another device put there is on screen: only a button chooses between the two.
  if (e.theirs && !back) return;
  if (e.theirs) {
    e.was = e.theirs.v;
    // What was there is no longer what it was drawn with: refused, it is still to save.
    e.base = '';
  }
  // The same as what another device put there.
  if (!f.panel?.asks && !e.asked && plain(v) === plain(e.was)) return shut();
  const away = !!f.away?.(v, d);
  if (away && typing(e)) {
    e.stuck = tx('dream.waitTyped');
    tell(e);
    return;
  }
  // A choice made at once is kept too, until the server has it; not a locked category's name.
  if (f.panel?.simple) {
    e.raw = '';
    e.raw = rawOf(e);
    if (!away) put(d, f.key, J([e.raw, e.was]));
  }
  const kept = e.raw,
    from = e.theirs ? (page?.d ?? d) : d;
  e.saving = true;
  e.stuck = '';
  e.theirs = undefined;
  tell(e);
  // Whatever would be typed there would stay behind, in clear.
  if (away) hold(d.id, true);
  try {
    if (f.ask) {
      v = await f.ask(v, d);
      if (v === null) {
        e.saving = false;
        if (away) hold(d.id, false);
        cancel(e);
        return;
      }
    }
    const x = await inTurn(() => f.send(v, e.was, from));
    if (!inGarden(d) || mine()) unkeep(d, f.key, kept);
    await released();
    saved(e, x, v, kept, back);
  } catch (x) {
    e.saving = false;
    failed(e, x);
    if (away) hold(d.id, false);
    if (back && e.box) inputs(e.box)[0]?.focus({ preventScroll: true });
  } finally {
    if (away) hold(d.id, false);
  }
}
const here = (e: Open): boolean => page?.d.id === e.d.id && !!$('.dream');
function saved(e: Open, x: Dream, v: unknown, raw: string | null, back: boolean): void {
  const { f, was } = e;
  // Left and come back meanwhile: the same one is there again, as not saved.
  for (const twin of live.filter(y => y !== e && y.d.id === e.d.id && y.f.key === f.key && y.raw === raw)) close(twin, false);
  // Something else was typed there since: it starts from what was just saved.
  for (const twin of live.filter(y => y !== e && y.d.id === x.id && y.f.key === f.key && y.raw !== null)) {
    twin.was = f.now(x) ?? twin.was;
    twin.theirs = undefined;
    // Drawn again below, from what was just saved.
    twin.base = '';
    typed(twin);
  }
  const there = here(e),
    inside = back || !!e.box?.contains(document.activeElement);
  close(e, false);
  if (there && x.id !== e.d.id) {
    // Those only opened: nothing more is sent of the dream it was.
    letGo();
    live = [];
    page!.moved(x);
    return;
  }
  if (there) {
    page!.show(x);
    if (inside && (document.activeElement === document.body || !document.activeElement))
      $('[data-edit]', placeOf(f.key) ?? document.createElement('i'))?.focus({ preventScroll: true });
  } else if ($('#results')) void redraw();
  if (x.id !== e.d.id || f.undo?.(v, was) === false) {
    toast(tx('inplace.saved'));
    return;
  }
  toast(tx('inplace.saved'), 0, false, () => {
    // From what the server made of it: a link gets its « https:// ».
    void inTurn(async () => {
      // A step has no other name than its words, which another may have too.
      const y = await f.send(was, f.key.startsWith('step:') ? v : (f.now(x) ?? v), x);
      await f.back?.(y, e.d).catch(() => {});
      return y;
    }).then(
      y => {
        if (here(e)) page!.show(y);
        else if ($('#results')) void redraw();
        toast(tx('inplace.undone'));
      },
      z => {
        if (z instanceof Changed && z.theirs && here(e)) page!.show(z.theirs);
        oops(z instanceof Changed ? new Error(tx('inplace.notUndone')) : z);
      },
    );
  });
}
function failed(e: Open, x: unknown): void {
  // Closed meanwhile, the garden has sealed what was typed, and says so.
  if (inGarden(e.d) && !mine()) return;
  const why = (x as Error).message;
  if (!here(e) || !live.includes(e)) {
    // Come back already: the one that is there has it.
    toast(tx('inplace.waits', { why }), 8000, true);
    return;
  }
  if (x instanceof Changed) {
    const v = x.theirs ? e.f.now(x.theirs) : undefined;
    e.stuck = tx(v === undefined ? 'inplace.gone' : 'garden.changedElsewhere');
    e.theirs = v === undefined ? undefined : { v, d: x.theirs! };
    e.at = null;
    tell(e);
    // The rest of the page says what it is now, but for one that is gone, whose words are still here to take.
    if (x.theirs && v !== undefined) page!.show(x.theirs);
    return;
  }
  e.asked = !refused(x);
  e.stuck = tx('inplace.failed', { why });
  tell(e);
}

/** Opens it; `caret`: where in its text, at the end without it. */
function open(key: string, caret?: number): void {
  const f = fieldOf(key);
  if (!page || !f || live.some(e => e.f.key === key)) return;
  const was = f.now(page.d);
  if (was === undefined) return;
  const e = made(f, { ...page.d }, was);
  live.push(e);
  void build(e, caret ?? (typeof was === 'string' ? was.length : 0));
}

// ---- The finger, the mouse, and leaving ----

/** How far a press may go, and how long it may last, and still be one: beyond, it scrolls, slides, or selects. */
const FAR = 10;
const LONG = 500;
let down = false;
/** What was last pressed, if it is in one of them. */
let touched: Open | undefined;
/** The field a word is being composed in. One that is taken away says no end. */
let composing: Element | null = null;
addEventListener(
  'compositionstart',
  e => {
    composing = e.target as Element;
  },
  true,
);
addEventListener(
  'compositionend',
  () => {
    composing = null;
  },
  true,
);
const ups: (() => void)[] = [];
let press: { x: number; y: number; at: number; selected: boolean; touch: boolean; editing: boolean } | null = null;
const selecting = (): boolean => getSelection()?.isCollapsed === false;
addEventListener(
  'pointerdown',
  e => {
    down = true;
    // Where one types keeps the focus once it is touched: gone after that, the keyboard was put away, which saves.
    const types = (e.target as Element).closest('textarea, [type=text], [type=number]');
    touched = live.find(x => x.box?.contains(e.target as Node));
    for (const x of live) x.held = !types && !!x.box?.contains(e.target as Node);
    press = {
      x: e.clientX,
      y: e.clientY,
      at: e.timeStamp,
      selected: selecting(),
      touch: e.pointerType !== 'mouse',
      editing: live.some(x => !x.stuck && !!x.box),
    };
  },
  true,
);
addEventListener(
  'keydown',
  () => {
    for (const e of live) e.held = false;
  },
  true,
);
// Safari gives the focus to nothing when a choice is touched: Escape and Enter are still for the box it is in.
document.addEventListener('keydown', e => {
  if (e.target !== document.body || !/^(Escape|Enter)$/.test(e.key) || $('dialog[open]')) return;
  if (touched?.box && live.includes(touched)) keyed(touched, e);
});
const up = (): void => {
  down = false;
  // After what it presses is told.
  setTimeout(() => {
    for (const f of ups.splice(0)) f();
  });
};
for (const what of ['pointerup', 'pointercancel', 'dragend', 'drop']) addEventListener(what, up, true);
/** Where in the text of an element a point is. */
function caretAt(el: Element, x: number, y: number): number | undefined {
  const at = document.caretPositionFromPoint?.(x, y);
  return at?.offsetNode.nodeType === Node.TEXT_NODE && at.offsetNode.parentElement === el ? at.offset : undefined;
}
document.addEventListener('click', e => {
  if (!page || e.defaultPrevented || !(e.target instanceof Element)) return;
  const on = e.target,
    // The line of a step is all its own, but for its box: beside a short one too, it is what is touched.
    line = on.closest('.steps .chk'),
    place = on.closest<HTMLElement>('main [data-field]') ?? (line && $('[data-field]', line)),
    was = press;
  press = null;
  // Where it was when it was pressed: what is touched may be gone since, as someone taken away.
  if (e.composedPath().some(x => x instanceof Element && x.matches('.inplace, dialog'))) return;
  // Some phones leave the keyboard in the field when something else is touched.
  for (const x of [...live]) if (x.box && !x.stuck) leave(x);
  if (!place) return;
  const key = place.dataset.field!;
  if (on.closest('[data-edit]')) {
    e.preventDefault();
    open(key);
    return;
  }
  if (on.closest('a, button, input, select, textarea, label') || selecting()) return;
  if (was) {
    // One that lets go of a selection, or that only leaves what is being typed on a phone.
    if (was.selected || (was.touch && was.editing)) return;
    if (Math.hypot(e.clientX - was.x, e.clientY - was.y) > FAR || e.timeStamp - was.at > LONG) return;
  }
  // Between two of its lines, or after a short one, the words are not what is touched: what they take up is.
  const says = on.closest('[data-says]') ?? $('[data-says]', place),
    r = says?.getBoundingClientRect();
  if (!says || !r) return;
  if (!line && !says.contains(on) && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) return;
  open(key, says.childElementCount ? undefined : caretAt(says, e.clientX, e.clientY));
});
// Before the next page is drawn (main.ts): what is typed goes on its way, and waits in its draft if it cannot.
addEventListener('hashchange', () => {
  for (const e of live) if (e.box && !e.stuck && !e.f.panel?.asks && !e.f.panel?.simple) void commit(e);
  live = [];
  page = null;
});
