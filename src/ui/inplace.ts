// What is changed where it is read, on a dream's page: a text opens in its own place, a choice in a small panel under it.
// Leaving it saves, or Enter on a single line; Escape gives back what was there; « Saved » offers to undo. What is typed is kept
// until the server has it: in this browser, or for a locked dream in the memory of the open garden only, which seals it as it
// closes (garden/extras.ts). Refused, it stays there and says why; changed on another device meanwhile, both are shown.
// The page may be drawn again at any time: what is open lives here, and takes its place again.
import type { Dream } from '../../shared/api.ts';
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
  /** Whether what was just chosen says it all: then it is saved at once. */
  whole?: (box: HTMLElement) => boolean;
  /** Saved by its button only, never by leaving it. */
  asks?: boolean;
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
  /** How a value reads, to show what another device put there. Plain text. */
  says: (v: V) => string;
  /** A question to answer before it is sent: null gives it up. Another value may come of it. */
  ask?: (v: V, d: Dream) => Promise<V | null>;
  /** Whether « Undo » can take it back. */
  undo?: (v: V, was: V) => boolean;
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
  /** What its fields hold; null as long as nothing was typed. */
  raw: string | null;
  box: HTMLElement | null;
  saving: boolean;
  /** Not saved, and why, in words: it waits for a button, and is not left by the arrows. */
  stuck: string;
  /** What another device put there meanwhile. */
  theirs?: { v: unknown };
  /** Where the keyboard was in it when the page was drawn again. */
  at: { id: string; from: number | null; to: number | null } | null;
  /** The finger or the mouse is on it, so that it is not being left. */
  held: boolean;
  /** What was last chosen in it was by the finger or the mouse, not from key to key. */
  pointed: boolean;
}

const J = JSON.stringify;
const DRAFT = 'in:';
let page: Page | null = null;
let live: Open[] = [];
/** Nothing of a garden stays here once it is closed: what was typed is sealed with it. */
onClose(() => {
  live = live.filter(e => !inGarden(e.d));
  if (page && inGarden(page.d)) page = null;
});

// ---- The page ----

const PEN =
  '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>';
/** What is read, and the way to change it; nothing said yet, a discreet « + … ». `says`: HTML with a [data-says] in it. */
export const editable = (f: Field, says: string, add = f.label): string =>
  `<div class="field" data-field="${esc(f.key)}">${says}${
    says
      ? // Never alone on a line: the last word goes with it.
        `<span class="join">&#8288;<button type="button" class="pen" data-edit aria-label="${h('inplace.edit', { name: f.label })}">${PEN}</button></span>`
      : `<button type="button" class="more" data-edit>+ ${esc(add)}</button>`
  }</div>`;
const placeOf = (key: string): HTMLElement | undefined => $$('main [data-field]').find(e => e.dataset.field === key);
/** A field of the page as it is drawn now: a step is known by its words, wherever it was put since. */
const fieldOf = (key: string): Field | undefined =>
  page?.fields.find(f => f.key === key) ??
  (key.startsWith('step:') ? page?.fields.find(f => f.key.startsWith('step:') && wordsOf(f.key) === wordsOf(key)) : undefined);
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
  live = live.filter(e => e.d.id === p.d.id);
  for (const e of live) {
    const f = fieldOf(e.f.key);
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
    const f = fieldOf(key);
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
    live.push(e);
    void build(e);
  }
}
/** Whether something here is still to save, that leaving the page by the arrows would set aside. */
export const unsaved = (): boolean => live.some(e => !!e.stuck || (!!e.f.panel?.asks && e.raw !== null));
/** The words of a step or a note that is no longer there: in the field of a new one, if it is free. */
function orphan(d: Dream, key: string, raw: string): void {
  const step = key.startsWith('step:'),
    f = $<HTMLInputElement>(step ? '#addStep input' : '#addNote textarea'),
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
const unkeep = (d: Dream, key: string): void => put(d, key, '');

// ---- One that is open ----

const made = (f: Field, d: Dream, was: unknown): Open => ({
  f,
  d,
  was,
  raw: null,
  box: null,
  saving: false,
  stuck: '',
  at: null,
  held: false,
  pointed: false,
});
const inputs = (box: HTMLElement): HTMLInputElement[] => $$<HTMLInputElement>('.edits :is(input, select, textarea)', box);
/** What its fields hold, as a text. */
function rawOf(e: Open): string | null {
  if (!e.box || e.raw === null) return e.raw;
  if (e.f.text) return $<HTMLTextAreaElement>('textarea', e.box).value;
  return J(
    Object.fromEntries(
      inputs(e.box).flatMap(i => (i.id ? [[i.id, i.type === 'radio' || i.type === 'checkbox' ? i.checked : i.value]] : [])),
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
    if (e.raw !== null) write(box, e.raw);
    panel.sync?.(box);
  } else if (e.raw !== null) $<HTMLTextAreaElement>('textarea', box).value = e.raw;
  if (text) grow(box);
  bind(e, box);
  tell(e);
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
    // The buttons too, which are under it.
    $('.saves', box).scrollIntoView({ block: 'nearest' });
  }
}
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
  e.raw = rawOf(e);
  put(e.d, e.f.key, J([e.raw, e.was]));
}
function bind(e: Open, box: HTMLElement): void {
  const { text, panel } = e.f;
  box.oninput = () => {
    if (text) grow(box);
    panel?.sync?.(box);
    typed(e);
  };
  box.onchange = () => {
    panel?.sync?.(box);
    typed(e);
    if (e.pointed && panel && !panel.asks && panel.whole?.(box)) void commit(e, true);
  };
  box.onpointerdown = () => {
    e.held = e.pointed = true;
  };
  // The keyboard stays in the field while a button beside it is pressed.
  $('.saves', box).onmousedown = ev => ev.preventDefault();
  box.onkeydown = ev => {
    e.pointed = false;
    if (ev.isComposing || ev.defaultPrevented) return;
    const on = ev.target as HTMLElement;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      cancel(e);
    } else if (ev.key === 'Enter' && !on.closest('button') && (!text?.many || ev.ctrlKey || ev.metaKey)) {
      ev.preventDefault();
      void commit(e, true);
    }
  };
  box.addEventListener('focusout', ev => {
    // Drawn again, or another window in front of this one: it is not left.
    if (e.box !== box || box.contains(ev.relatedTarget as Node | null) || box.contains(document.activeElement)) return;
    if (!e.held && !panel?.asks) void commit(e);
  });
  $('[data-save]', box).onclick = () => void commit(e, true);
  $('[data-no]', box).onclick = () => cancel(e);
}
/** Says why it is not saved, and what to do of it. */
function tell(e: Open): void {
  if (!e.box) return;
  const why = $('[data-why]', e.box),
    save = $('[data-save]', e.box);
  why.innerHTML = e.stuck
    ? `<p class="err">${esc(e.stuck)}</p>${e.theirs ? `<p class="text">${esc(e.f.says(e.theirs.v)) || '—'}</p>` : ''}`
    : '';
  save.textContent = tx(e.theirs ? 'garden.overwrite' : 'common.save');
  $('[data-no]', e.box).textContent = tx(e.theirs ? 'inplace.theirs' : 'common.cancel');
  e.box.toggleAttribute('data-stuck', !!e.stuck);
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
  await new Promise(r => setTimeout(r));
};

/** Saves it, if it says something else. `back`: by a key or a button, not by leaving it. */
async function commit(e: Open, back = false): Promise<void> {
  if (e.saving || !e.box) return;
  const { f, d } = e;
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
  if (e.theirs) e.was = e.theirs.v;
  if (!f.panel?.asks && J(v) === J(e.was)) {
    unkeep(d, f.key);
    await released();
    close(e, back);
    return;
  }
  const kept = e.raw,
    from = e.theirs ? (page?.d ?? d) : d;
  e.saving = true;
  e.stuck = '';
  e.theirs = undefined;
  tell(e);
  try {
    if (f.ask) {
      v = await f.ask(v, d);
      if (v === null) {
        e.saving = false;
        cancel(e);
        return;
      }
    }
    const x = await inTurn(() => f.send(v, e.was, from));
    if (!inGarden(d) || mine()) unkeep(d, f.key);
    await released();
    saved(e, x, v, kept, back);
  } catch (x) {
    e.saving = false;
    failed(e, x);
    if (back && e.box) inputs(e.box)[0]?.focus({ preventScroll: true });
  }
}
const here = (e: Open): boolean => page?.d.id === e.d.id && !!$('.dream');
function saved(e: Open, x: Dream, v: unknown, raw: string | null, back: boolean): void {
  const { f, was } = e;
  // Left and come back meanwhile: the same one is there again, as not saved.
  for (const twin of live.filter(y => y !== e && y.d.id === e.d.id && y.f.key === f.key && y.raw === raw)) close(twin, false);
  const there = here(e),
    inside = back || !!e.box?.contains(document.activeElement);
  close(e, false);
  if (there && x.id !== e.d.id) {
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
    void inTurn(() => f.send(was, v, x)).then(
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
    e.theirs = v === undefined ? undefined : { v };
    e.at = null;
    tell(e);
    // The rest of the page says what it is now, but for one that is gone, whose words are still here to take.
    if (x.theirs && v !== undefined) page!.show(x.theirs);
    return;
  }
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
const ups: (() => void)[] = [];
let press: { x: number; y: number; at: number; selected: boolean; touch: boolean; editing: boolean } | null = null;
const selecting = (): boolean => getSelection()?.isCollapsed === false;
addEventListener(
  'pointerdown',
  e => {
    down = true;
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
const up = (): void => {
  down = false;
  // After what it presses is told.
  setTimeout(() => {
    for (const e of live) e.held = false;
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
    place = on.closest<HTMLElement>('main [data-field]'),
    was = press;
  press = null;
  if (on.closest('.inplace')) return;
  // Some phones leave the keyboard in the field when something else is touched.
  for (const x of [...live]) if (x.box && !x.stuck && !x.f.panel?.asks) void commit(x);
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
  const says = on.closest('[data-says]') ?? $('[data-says]', place);
  // Between two of its lines, or after a short one, the words are not what is touched: what they take up is.
  const r = says?.getBoundingClientRect();
  if (!says || !r || e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) return;
  open(key, says.childElementCount ? undefined : caretAt(says, e.clientX, e.clientY));
});
// Before the next page is drawn (main.ts): what is typed goes on its way, and waits in its draft if it cannot.
addEventListener('hashchange', () => {
  for (const e of live) if (e.box && !e.stuck && !e.f.panel?.asks) void commit(e);
  live = [];
  page = null;
});
