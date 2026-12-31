// The garden open on this page, mine (with all my locked categories, ring.ts, and beside them those of others that it opens, to
// read only) or one opened to me: a door, behind which it is a category like the others (source.ts).
// Its keys, its words, its photos and what is being written in it live in this module's memory only, from the moment it opens
// to the moment it closes: by the open padlock, after a while (lock.ts), or when the page is left. Closing takes all of it off
// the screen at once, whatever the page. Any page that shows something of it carries `data-garden`.
import { imageType } from '../../../shared/image.ts';
import { addressOf, forget } from '../gif.ts';
import type { Dream } from '../../../shared/api.ts';
import { $, $$, app, busy, toast } from '../dom.ts';
import type { Draft } from '../drafts.ts';
import { h, tx, type MessageKey } from '../lang.ts';
import { redraw } from '../nav.ts';
import { drawing } from '../scenes.ts';
import { newId, Unopened, type Bytes } from './crypto.ts';
import { during, unwatch, watch } from './lock.ts';
import { Ring } from './ring.ts';
import { Conflict, Damaged, Older, openTheirs, readGardens, type Garden } from './vault.ts';
import { seen, wire } from './wire.ts';
import { GARDEN_ID } from '../../../shared/dream.ts';

interface Opened {
  /** Mine: the first one, which opens the others. */
  g: Garden;
  /** For a guest: whose garden it is. */
  who: string;
  /** For its owner: all of them. */
  ring: Ring | null;
  /** With mine: those opened to me that are open too, and whose they are. In no list, share nor backup of mine. */
  guests: Map<string, { g: Garden; who: string }>;
  /** When it was last read. */
  at: number;
}
let now: Opened | null = null;
export const garden = (): Opened | null => now;
/** My garden, while it is open. */
export const mine = (): Garden | null => (now?.g.owner ? now.g : null);
/** The one opened to me that has this id, while it is open. */
export const theirs = (id: string): Garden | null => now?.guests.get(id)?.g ?? (now && !now.g.owner && now.g.id === id ? now.g : null);
/** My locked categories, while they are open. */
export const ring = (): Ring | null => now?.ring ?? null;
/** Those open, whether or not they are a category. */
const every = (): Garden[] => (now ? [...(now.ring?.every ?? [now.g]), ...[...now.guests.values()].map(x => x.g)] : []);
/** The open gardens that are categories, in order: all of mine, or the one opened to me. */
export const shown = (): Garden[] => now?.ring?.all ?? (now ? [now.g] : []);
export const isOpen = (g: Garden | null | undefined): boolean => !!g && every().includes(g);
/** The one that holds an entry, deleted or not. */
export const holder = (entry: string): Garden | undefined => every().find(g => g.entries.has(entry) || g.bin.has(entry));
/** Whom one of mine is open to; for a guest, whose it is. */
export const whoOf = (g: Garden): string => now?.guests.get(g.id)?.who ?? (now?.ring ? (now.ring.who.get(g.id) ?? '') : (now?.who ?? ''));
/** The same, empty when it was read under another data key than the one in use: it may be someone else by now. */
export const whoNow = (g: Garden): string => (g.owner && now?.ring && !now.ring.knows(g) ? '' : whoOf(g));
/** Names of this page's own: the history says neither which category was seen nor, from one visit to another, how many. */
const aliases = new Map<string, string>();
export function catOf(g: Garden): string {
  if (!now?.ring || g === now.ring.root || !g.owner) return GARDEN_ID;
  if (!aliases.has(g.id)) aliases.set(g.id, `${GARDEN_ID}:${newId().slice(0, 8)}`);
  return aliases.get(g.id)!;
}
/** The category of this page's list that has this name: never one opened to me while mine is open. */
export const ofCat = (id: string): Garden | undefined => (now?.ring?.every ?? shown()).find(g => catOf(g) === id);
export const nameOf = (g: Garden): string => g.name ?? tx('garden.title');

// ---- What went wrong, in words ----

export const said = (e: unknown, unopened: MessageKey): Error => {
  if (e instanceof Unopened) return new Error(tx(unopened));
  if (e instanceof Older) return new Error(tx('garden.older'));
  if (e instanceof Conflict) return new Error(tx(e.theirs ? 'garden.changedElsewhere' : 'garden.binGone'));
  // Once closed, nothing is named any more.
  if (e instanceof Damaged) return new Error(e.message && now ? tx('garden.damaged', { title: e.message }) : tx('garden.damagedAny'));
  if ((e as { code?: string })?.code === 'garden.tooLong') return new Error(tx('garden.tooLong'));
  // Said by the page itself, the server not having been asked: without words.
  if ((e as { code?: string })?.code === 'garden.changed' && !(e as Error).message)
    return Object.assign(new Error(tx('garden.changed')), { code: 'garden.changed' });
  return e as Error;
};
export const closedError = (): Error => new Error(tx('garden.closed'));
/** Runs what a button asks for; `unopened`: what to say when the passphrase or the code is not the right one. */
export const attempt = (b: HTMLButtonElement | null, fn: () => Promise<void>, unopened: MessageKey = 'garden.closed'): Promise<void> =>
  busy(b, () =>
    during(fn).catch(e => {
      throw said(e, unopened);
    }),
  );

// ---- The photos: each asked for, decrypted, and kept while the garden is open ----

/** A photo, and the garden that says it holds it: never by its id alone, which another garden could say too. */
export type Pic = readonly [g: Garden, photo: string];
const shot = ([g, id]: Pic): string => `${g.id}/${id}`;
/** By garden and id: addresses that mean something to this page only. */
const pictures = new Map<string, string>();
const asked = new Map<string, Promise<void>>();
/** Those being downloaded or decrypted now: asked for again, even first, they are waited for. */
const coming = new Set<Promise<void>>();
let queue: (() => Promise<void>)[] = [],
  running = 0;
/** Until it is there: the garden's drawing. */
export const pictureOf = (g: Garden, id: string): string => pictures.get(shot([g, id])) ?? drawing('sprout');
export function keepPicture(g: Garden, id: string, bytes: Bytes): void {
  const key = shot([g, id]);
  if (!pictures.has(key)) pictures.set(key, addressOf(bytes, imageType(bytes) ?? 'image/jpeg'));
}
/** Those of a garden that is no longer open to me. */
function dropPictures(garden: string): void {
  for (const all of [pictures, asked])
    for (const key of [...all.keys()].filter(k => k.startsWith(garden + '/'))) {
      if (all === pictures) forget(pictures.get(key)!);
      all.delete(key);
    }
}
const next = (): void => {
  while (running < 5 && queue.length) {
    running++;
    void queue.shift()!().finally(() => {
      running--;
      next();
    });
  }
};
/** Decrypts these, before those that wait. One that does not open keeps the drawing: true when all of them opened. */
export async function decrypt(shots: Pic[], first = false): Promise<boolean> {
  const at = now;
  if (!at) return false;
  const jobs = shots
    .filter(x => {
      const its = asked.get(shot(x));
      return !pictures.has(shot(x)) && (!its || (first && !coming.has(its)));
    })
    .map(x => {
      const [g, id] = x;
      let resolve = (): void => {};
      const its = new Promise<void>(r => (resolve = r));
      asked.set(shot(x), its);
      return async () => {
        coming.add(its);
        try {
          if (now === at && !pictures.has(shot(x))) {
            const bytes = await g.photo(id);
            if (now === at && isOpen(g)) keepPicture(g, id, bytes);
          }
        } catch {
          asked.delete(shot(x));
        } finally {
          coming.delete(its);
          resolve();
        }
      };
    });
  queue = first ? [...jobs, ...queue] : [...queue, ...jobs];
  next();
  await Promise.all(shots.map(x => asked.get(shot(x))));
  return now === at && decrypted(shots);
}
export const decrypted = (shots: Pic[]): boolean => shots.every(x => pictures.has(shot(x)));
/** The same for some photos of one entry. */
export function decryptOf(entry: string, photos: { id: string }[], first = false): Promise<boolean> {
  const g = holder(entry);
  return g
    ? decrypt(
        photos.map(p => [g, p.id] as const),
        first,
      )
    : Promise.resolve(false);
}

// ---- What is being written: in clear while the garden is open, encrypted in memory once it closes, never kept elsewhere ----

export interface Kept {
  fields: Draft;
  /** The photos chosen and not sent yet. */
  files: Blob[];
  /** The dream as it was when it was begun. */
  base?: Dream;
  /** The address of the form it was typed in. */
  at?: string;
}
const drafts = new Map<string, Kept>();
let sealed: { garden: string; data: Promise<Bytes[]> }[] = [];
export const draftOf = (key: string): Kept | undefined => drafts.get(key);
export const keepSecret = (key: string, d: Kept): void => void drafts.set(key, d);
export const dropSecret = (key: string): void => void drafts.delete(key);
/** The forms not saved, by key; those of a dream's page (`page:…`) come back there by themselves. */
export const pending = (): string[] => [...drafts.keys()].filter(k => !k.startsWith('page:'));
/** Whether something waits behind the door. */
export const waits = (id: string): boolean => sealed.some(s => s.garden === id);
/** What waited under this name steps aside: another form takes it. */
export function setAside(key: string): void {
  const d = drafts.get(key);
  if (!d) return;
  drafts.delete(key);
  drafts.set(`${key}~${Date.now()}`, d);
}
/** Opens again one that stepped aside. */
export function resume(key: string): void {
  const d = drafts.get(key),
    name = key.split('~')[0];
  if (!d || name === key) return;
  drafts.delete(key);
  setAside(name);
  drafts.set(name, d);
}
export const forgetDrafts = (): void => {
  drafts.clear();
  sealed = [];
};
type Sealed = [key: string, d: Omit<Kept, 'files'> & { types: string[] }][];
function putAside(g: Garden): void {
  if (!drafts.size) return;
  const all = [...drafts];
  drafts.clear();
  const x: Sealed = all.map(([k, { files, ...d }]) => [k, { ...d, types: files.map(f => f.type) }]);
  // Begun with the garden's key in hand, before it is forgotten.
  const data = g.sealDraft(
    Promise.all(all.flatMap(([, d]) => d.files).map(async f => new Uint8Array(await f.arrayBuffer()))).then(photos => ({ x, photos })),
  );
  data.catch(() => {});
  sealed.push({ garden: g.id, data });
}
/** Opens what waits for this one; what it gives puts it back in the forms, at once: only when that garden is the open one. */
async function waiting(g: Garden): Promise<() => void> {
  const back: (() => void)[] = [];
  for (const s of sealed.filter(y => y.garden === g.id))
    try {
      const { draft, photos } = await g.openDraft<Sealed>(await s.data);
      back.push(() => {
        // Given back already, or forgotten since.
        if (!sealed.includes(s)) return;
        for (const [key, { types, ...d }] of draft) {
          const files = types.map(type => new File([photos.shift()!], 'photo', { type }));
          keepSecret(drafts.has(key) ? `${key}~${drafts.size}` : key, { ...d, files });
        }
        sealed = sealed.filter(y => y !== s);
      });
    } catch (e) {
      // It stays, for the next time.
      console.error(e);
    }
  return () => {
    for (const f of back) f();
  };
}

// ---- Opening and closing ----

/** The address the page closed on named one of several: it is there again once they are open. */
let named: { plain: string; was: string } | null = null;
export const cameFrom = (here: string): string | null => (named?.plain === here ? named.was : null);
let left: string | null = null;
/** Whether the page now asked for was closed while it was read or written: the door is drawn in its place. */
export const closedHere = (): boolean => left === location.hash;
const closers: (() => void)[] = [];
/** What a module forgets too when the garden closes. */
export const onClose = (fn: () => void): void => void closers.push(fn);

const PADLOCK =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="11" width="15" height="9.5" rx="2.5"/><path d="M8 11V7.5a4 4 0 0 1 7.6-1.8"/><path d="M12 15v2"/></svg>';
/** The open padlock of the top bar, on every page: a touch closes the garden. */
export const padlock = (): string =>
  `<span class="padlock">${now ? `<button type="button" data-shut aria-label="${h('garden.shut')}" title="${h('garden.shut')}">${PADLOCK}</button>` : ''}</span>`;
const drawPadlock = (): void => {
  const p = $('.padlock');
  if (p) p.outerHTML = padlock();
};
app.addEventListener('click', e => {
  if ((e.target as Element).closest('[data-shut]')) closeGarden();
});

/** The locked categories in the menus of a page: one that says nothing while closed; each of them once open. */
function offer(): void {
  const all = now?.ring?.all.map(g => [catOf(g), nameOf(g)]) ?? [[GARDEN_ID, tx('garden.tile')]];
  for (const menu of $$<HTMLSelectElement>('select')) {
    const old = $$<HTMLOptionElement>('[data-garden-name]', menu);
    if (!old.length) continue;
    const on = old.find(o => o.selected)?.value;
    old[0].before(
      ...all.map(([id, name]) => {
        const o = new Option(name, id);
        o.dataset.gardenName = '';
        return o;
      }),
    );
    for (const o of old) o.remove();
    if (on !== undefined) menu.value = all.some(([id]) => id === on) ? on : (all[0]?.[0] ?? menu.options[0].value);
  }
}
/** How long the discussions are waited for: without them, a list has no mark of what is new, and a dream's page asks again. */
const HEARD = 3000;
const hear = (all: Garden[]): Promise<unknown> => {
  // « See as… » only looks.
  const tidy = !new URLSearchParams(location.hash.slice(1)).has('as');
  return Promise.race([Promise.all(all.map(g => g.loadTalk(tidy).catch(() => {}))), new Promise(r => setTimeout(r, HEARD))]);
};
/** What « no longer open to me » looks like. */
const over = (e: unknown): boolean => e instanceof Unopened || (e as { code?: string }).code === 'garden.notFound';
let besides: Promise<void> | null = null;
/** Opens, beside mine, the gardens of others that it opens. One that no longer does is left out. */
export function beside(): Promise<void> {
  const at = now;
  if (!at?.ring) return Promise.resolve();
  const mine = (besides ??= (async () => {
    const { others } = await readGardens(wire);
    await Promise.all(
      others.map(async o => {
        if (o.mine?.garden !== at.g.id || at.guests.has(o.id)) return;
        try {
          const g = await openTheirs(wire, seen, o, { mine: at.g });
          await hear([g]);
          const back = await waiting(g);
          if (now !== at || at.guests.has(o.id)) g.close();
          else {
            at.guests.set(o.id, { g, who: o.name });
            back();
          }
        } catch (e) {
          if (!over(e)) throw e;
        }
      }),
    );
  })().finally(() => {
    if (besides === mine) besides = null;
  }));
  return mine;
}
/** A garden just opened takes its place here, with what was being written in it. */
export async function opened(g: Garden, who = ''): Promise<void> {
  // One opened to me, while mine is open: beside it.
  if (!g.owner && now?.ring) {
    const at = now;
    await hear([g]);
    const back = await waiting(g);
    if (now !== at) return g.close();
    at.guests.get(g.id)?.g.close();
    at.guests.set(g.id, { g, who });
    back();
    left = null;
    return;
  }
  let all: Ring | null = null,
    back: () => void;
  try {
    all = g.owner ? await Ring.open(g) : null;
    [back] = await Promise.all([waiting(g), hear(all?.every ?? [g])]);
  } catch (e) {
    if (all) all.close();
    else g.close();
    throw e;
  }
  // Opened another way meanwhile.
  if (now?.g.id === g.id) {
    if (all) all.close();
    else g.close();
    return;
  }
  const guests: Opened['guests'] = new Map();
  if (all && now && !now.ring) {
    // Mine, while one opened to me is open: that one stays, beside it.
    guests.set(now.g.id, { g: now.g, who: now.who });
    now = null;
  }
  closeGarden();
  besides = null;
  now = { g, who, ring: all, guests, at: Date.now() };
  // Once the one before has sealed its own: what is typed in one never goes with another.
  back();
  left = null;
  watch(() => closeGarden(true));
  // A refusal shown a moment ago (the wrong passphrase) has been answered.
  $('#toast').classList.remove('on');
  drawPadlock();
  if (!g.owner) return;
  offer();
  // Without waiting: the page of one of them does (door.ts).
  void beside().catch(() => {});
}
/** Forgets the keys and everything shown. What was being written stays, encrypted. */
export function closeGarden(say = false): void {
  if (!now) return;
  const { g, ring: all, guests } = now;
  putAside(g);
  for (const x of guests.values()) x.g.close();
  if (all) all.close();
  else g.close();
  now = null;
  unwatch();
  for (const url of pictures.values()) forget(url);
  pictures.clear();
  asked.clear();
  queue = [];
  for (const f of closers) f();
  // A message may name a dream.
  $('#toast').classList.remove('on');
  $('#toast').textContent = '';
  drawPadlock();
  if (all) offer();
  // The closed tile's own address: that name says that there are others.
  const was = location.hash,
    plain = was.replace(/\bgarden(?::|%3A)[\w-]+/i, GARDEN_ID);
  if (plain !== was) {
    history.replaceState(history.state, '', plain);
    named = { plain, was };
  }
  // A page that shows nothing of it stays as it is, with what is being typed there.
  if ($('[data-garden]')) {
    for (const d of $$<HTMLDialogElement>('dialog')) d.remove();
    app.replaceChildren();
    left = location.hash;
    void redraw();
  }
  if (say) toast(tx('garden.closed'), 5000);
}
/** Whether another device may have changed it since it was read. */
export const old = (): boolean => !!now && Date.now() - now.at > 20_000;
/** The reading that is not over yet, if any. */
let reading: Promise<void> | null = null;
export const readingAgain = (): Promise<void> | null => reading;
/** Reads it again when another device may have changed it. */
export async function fresh(): Promise<void> {
  if (!now || !old()) return;
  const its = readAgain(now).finally(() => {
    if (reading === its) reading = null;
  });
  reading = its;
  await its;
}
async function readAgain(at: Opened): Promise<void> {
  at.at = Date.now();
  try {
    await during(async () => {
      // One turned off on another device is no longer among them.
      await at.ring?.read();
      await Promise.all([
        ...(at.ring?.every ?? [at.g]).map(g => g.load()),
        ...[...at.guests].map(([id, { g }]) =>
          g.load().catch(e => {
            // No answer: what was read is still good. An access that ended takes nothing of mine with it.
            if (!over(e)) return;
            g.close();
            at.guests.delete(id);
            dropPictures(id);
          }),
        ),
      ]);
      await hear([...(at.ring?.every ?? [at.g]), ...[...at.guests.values()].map(x => x.g)]);
    });
  } catch (e) {
    // No answer: what was read is still good. Otherwise it is no longer open to me.
    const out = (e as { status?: number }).status === 401;
    if (!out && !over(e)) return;
    if (now !== at) return;
    // Signed out, in another tab or by the server.
    closeGarden(out);
    if (out) return;
    // What a guest was writing there has nobody to go to.
    if (!at.g.owner) sealed = sealed.filter(s => s.garden !== at.g.id);
    toast(tx('garden.gone'), 6000, true);
  }
}
addEventListener('hashchange', () => {
  // Closed right after going there, the event comes late.
  if (left !== location.hash) left = null;
  if (named?.plain !== location.hash) named = null;
  // A device being turned on is given up when the page changes.
  for (const g of every()) g.dropKey();
});
addEventListener('pagehide', () => closeGarden());
addEventListener('pageshow', e => {
  if (e.persisted) void redraw();
});
addEventListener('beforeunload', e => {
  if (drafts.size || sealed.length) e.preventDefault();
});
