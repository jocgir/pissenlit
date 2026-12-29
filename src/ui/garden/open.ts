// The garden open on this page, mine or one opened to me: a door, behind which it is a category like the others (source.ts).
// Its keys, its words, its photos and what is being written in it live in this module's memory only, from the moment it opens
// to the moment it closes: by the open padlock, after a while (lock.ts), or when the page is left. Closing takes all of it off
// the screen at once, whatever the page. Any page that shows something of it carries `data-garden`.
import type { Dream } from '../../../shared/api.ts';
import { $, $$, app, busy, toast } from '../dom.ts';
import type { Draft } from '../drafts.ts';
import { h, tx, type MessageKey } from '../lang.ts';
import { redraw } from '../nav.ts';
import { drawing } from '../scenes.ts';
import { Unopened, type Bytes } from './crypto.ts';
import { during, unwatch, watch } from './lock.ts';
import { Conflict, Damaged, Older, type Garden } from './vault.ts';

interface Opened {
  g: Garden;
  /** For a guest: whose garden it is. For its owner: whom it is open to, if anyone. */
  who: string;
  /** When it was last read. */
  at: number;
}
let now: Opened | null = null;
export const garden = (): Opened | null => now;
/** My garden, while it is open. */
export const mine = (): Garden | null => (now?.g.owner ? now.g : null);
/** The one opened to me that has this id, while it is open. */
export const theirs = (id: string): Garden | null => (now && !now.g.owner && now.g.id === id ? now.g : null);
export const setGuest = (name: string): void => {
  if (now?.g.owner) now.who = name;
};

// ---- What went wrong, in words ----

export const said = (e: unknown, unopened: MessageKey): Error => {
  if (e instanceof Unopened) return new Error(tx(unopened));
  if (e instanceof Older) return new Error(tx('garden.older'));
  if (e instanceof Conflict) return new Error(tx(e.theirs ? 'garden.changedElsewhere' : 'garden.binGone'));
  // Once closed, nothing is named any more.
  if (e instanceof Damaged) return new Error(e.message && now ? tx('garden.damaged', { title: e.message }) : tx('garden.damagedAny'));
  if ((e as { code?: string })?.code === 'garden.tooLong') return new Error(tx('garden.tooLong'));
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

/** By id: addresses that mean something to this page only. */
const pictures = new Map<string, string>();
const asked = new Map<string, Promise<void>>();
let queue: (() => Promise<void>)[] = [],
  running = 0;
/** Until it is there: the garden's drawing. */
export const pictureOf = (id: string): string => pictures.get(id) ?? drawing('sprout');
export function keepPicture(id: string, bytes: Blob | Bytes): void {
  if (!pictures.has(id)) pictures.set(id, URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })));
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
export async function decrypt(ids: string[], first = false): Promise<boolean> {
  const at = now;
  if (!at) return false;
  const jobs = ids
    .filter(id => !pictures.has(id) && (first || !asked.has(id)))
    .map(id => {
      let resolve = (): void => {};
      asked.set(id, new Promise<void>(r => (resolve = r)));
      return async () => {
        try {
          if (now === at && !pictures.has(id)) {
            const bytes = await at.g.photo(id);
            if (now === at) keepPicture(id, bytes);
          }
        } catch {
          asked.delete(id);
        } finally {
          resolve();
        }
      };
    });
  queue = first ? [...jobs, ...queue] : [...queue, ...jobs];
  next();
  await Promise.all(ids.map(id => asked.get(id)));
  return now === at && ids.every(id => pictures.has(id));
}
export const decrypted = (ids: string[]): boolean => ids.every(id => pictures.has(id));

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
  if (!g.owner || !drafts.size) return;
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
async function takeBack(g: Garden): Promise<void> {
  for (const s of g.owner ? sealed.filter(y => y.garden === g.id) : [])
    try {
      const { draft, photos } = await g.openDraft<Sealed>(await s.data);
      for (const [key, { types, ...d }] of draft) {
        const files = types.map(type => new File([photos.shift()!], 'photo', { type }));
        keepSecret(drafts.has(key) ? `${key}~${drafts.size}` : key, { ...d, files });
      }
      sealed = sealed.filter(y => y !== s);
    } catch (e) {
      // It stays, for the next time.
      console.error(e);
    }
}

// ---- Opening and closing ----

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

/** The garden's name where a page that shows nothing else of it says it: a menu of categories. */
const named = (name: string): void => {
  for (const e of $$('[data-garden-name]')) e.textContent = name;
};
/** A garden just opened takes its place here, with what was being written in it. */
export async function opened(g: Garden, who = ''): Promise<void> {
  await takeBack(g);
  // Opened another way meanwhile.
  if (now?.g.id === g.id) {
    g.close();
    return;
  }
  closeGarden();
  now = { g, who, at: Date.now() };
  left = null;
  watch(() => closeGarden(true));
  // A refusal shown a moment ago (the wrong passphrase) has been answered.
  $('#toast').classList.remove('on');
  drawPadlock();
  if (g.owner) named(g.name ?? tx('garden.title'));
}
/** Forgets the keys and everything shown. What was being written stays, encrypted. */
export function closeGarden(say = false): void {
  if (!now) return;
  const { g } = now;
  putAside(g);
  g.close();
  now = null;
  unwatch();
  for (const url of pictures.values()) URL.revokeObjectURL(url);
  pictures.clear();
  asked.clear();
  queue = [];
  for (const f of closers) f();
  // A message may name a dream.
  $('#toast').classList.remove('on');
  $('#toast').textContent = '';
  drawPadlock();
  named(tx('garden.title'));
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
/** Reads it again when another device may have changed it. */
export async function fresh(): Promise<void> {
  const at = now;
  if (!at || !old()) return;
  at.at = Date.now();
  try {
    await during(() => at.g.load());
  } catch (e) {
    // No answer: what was read is still good. Otherwise it is no longer open to me.
    const out = (e as { status?: number }).status === 401;
    if (!out && !(e instanceof Unopened) && (e as { code?: string }).code !== 'garden.notFound') return;
    if (now !== at) return;
    // Signed out, in another tab or by the server.
    closeGarden(out);
    if (out) return;
    toast(tx('garden.gone'), 6000, true);
  }
}
addEventListener('hashchange', () => {
  left = null;
  // A device being turned on is given up when the page changes.
  now?.g.dropKey();
});
addEventListener('pagehide', () => closeGarden());
addEventListener('pageshow', e => {
  if (e.persisted) void redraw();
});
addEventListener('beforeunload', e => {
  if (drafts.size || sealed.length) e.preventDefault();
});
