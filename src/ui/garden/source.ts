// The open garden as a source of dreams: the lists' pages, a dream's page and the form show and change its entries as they do
// any dream (store.ts sends here what is the garden's). Nothing here is sent in clear, but what leaves the garden on purpose.
import { imageType } from '../../../shared/image.ts';
import { readyAnyhow } from '../photo.ts';
import type { CategoryView, Deleted, Dream, DreamInput, EraseInput, ListView, Step } from '../../../shared/api.ts';
import { GARDEN_ID, isLocked, LIMITS, sinceRank, type Drawing, type PhotoKind } from '../../../shared/dream.ts';
import { clip, safeUrl } from '../../../shared/text.ts';
import { api, upload } from '../api.ts';
import { aged } from '../birth.ts';
import { dropDraft } from '../drafts.ts';
import { tx } from '../lang.ts';
import { today } from '../words.ts';
import { ageless, clean, shotsOf, type Content, type Credit, type Shot } from './content.ts';
import { b64, newId, Unopened, type Bytes } from './crypto.ts';
import { during } from './lock.ts';
import {
  catOf,
  decrypt,
  decrypted,
  type Pic,
  garden,
  holder,
  isOpen,
  keepPicture,
  mine,
  nameOf,
  ofCat,
  pictureOf,
  ring,
  said,
  shown,
  theirs,
  whoOf,
} from './open.ts';
import { lossAccepted, lossOf } from './talk-loss.ts';
import { Conflict, Damaged, unsure, type Entry, type Garden } from './vault.ts';

/** Another device changed the same thing of a dream (or deleted it: null) since it was read here. */
export class Changed extends Error {
  theirs: Dream | null;
  constructor(theirs: Dream | null) {
    super(tx(theirs ? 'garden.changedElsewhere' : 'garden.binGone'));
    this.theirs = theirs;
  }
}

/** Every entry this page has seen, open or not: what is done with one must never go to the server as for a dream in clear. */
const seen = new Set<string>();
export const isEntry = (id: string): boolean => seen.has(id);
export const inGarden = (d: Pick<Dream, 'custom'>): boolean => isLocked(d.custom?.id);

export function toDream({ id, content: c }: Entry, g: Garden): Dream {
  seen.add(id);
  const photos = (memory: boolean): Dream['photos'] =>
    c.photos
      .filter(p => c.memoryPhotos.includes(p) === memory)
      .map(p => ({ id: p, url: pictureOf(g, p), ...(c.credits[p] ?? { author: null, license: null, source: null }) }));
  return {
    id,
    title: c.title,
    // The app's own that it would go by: never shown.
    category: 'joy',
    custom: { id: catOf(g), drawing: g.drawing },
    since: g.owner ? aged(c.since) : c.since,
    why: c.text || null,
    url: c.url,
    status: c.status,
    due: c.due,
    dueOn: g.owner ? aged(c.dueOn) : c.dueOn,
    doneOn: c.doneOn,
    thanks: c.thanks,
    memory: c.memory,
    steps: c.steps.map(s => ({ ...s })),
    photos: photos(false),
    memoryPhotos: photos(true),
    created: c.created,
    ...(g.owner ? { own: { audience: 'private', shares: [], inbox: false, notes: c.notes, updated: c.updated } } : {}),
  };
}
const oldest = (ds: Dream[]): Dream[] =>
  ds.sort((a, b) => sinceRank(a.since).localeCompare(sinceRank(b.since)) || a.created.localeCompare(b.created));

/**
 * My list with the locked categories among the others, and their dreams, when they are open; closed, only one that says
 * neither what they are nor how many. `settings`: the categories only, and even when that one is hidden.
 */
export function withGarden(list: ListView, settings = false): ListView {
  const at = list.own?.garden,
    all = ring();
  if (!at || (at.hidden && !all && !settings)) return list;
  const closed: CategoryView = { id: GARDEN_ID, name: tx('garden.tile'), drawing: 'sprout', locked: true },
    categories = all
      ? all.among(list.categories, at.at, g => ({ id: catOf(g), name: nameOf(g), drawing: g.drawing, count: g.entries.size }))
      : [...list.categories.slice(0, at.at), closed, ...list.categories.slice(at.at)];
  const more = settings ? [] : (all?.all ?? []).flatMap(g => [...g.entries.values()].map(e => toDream(e, g)));
  return { ...list, categories, dreams: more.length ? oldest([...list.dreams, ...more]) : list.dreams };
}
/** The garden opened to me, as a list of one category. */
export function guestList(id: string): ListView {
  const g = theirs(id)!,
    who = whoOf(g);
  return {
    name: who,
    categories: [{ id: GARDEN_ID, name: g.name ?? tx('garden.of', { name: who }), drawing: g.drawing }],
    dreams: oldest([...g.entries.values()].map(e => toDream(e, g))),
  };
}
/** The locked category an entry is in. */
export const categoryOf = (id: string): string | undefined => {
  const g = holder(id);
  return g && catOf(g);
};
/** A dream of the open garden, as it is now. */
export function dreamNow(id: string): Dream | null {
  const g = holder(id),
    e = g?.entries.get(id);
  return e ? toDream(e, g!) : null;
}
/** The first photo of each dream first, then the others. */
async function decryptAll(of: Garden[], coversOnly: boolean): Promise<boolean> {
  const all = of.flatMap(g => [...g.entries.values()].map(e => [g, e.content] as const)),
    covers = all.flatMap(([g, c]): Pic[] => {
      const id = (c.status === 'done' && c.memoryPhotos[0]) || c.photos[0];
      return id ? [[g, id]] : [];
    });
  if (coversOnly) return decrypt(covers, true);
  const first = new Set(covers.map(([g, id]) => `${g.id}/${id}`));
  return decrypt([...covers, ...all.flatMap(([g, c]) => c.photos.filter(p => !first.has(`${g.id}/${p}`)).map((p): Pic => [g, p]))]);
}
/** Calls `draw` as the photos of my open garden (`of`: or of this one) open: those that stand for its dreams, then all of them. */
export async function asTheyOpen(draw: () => void, of?: Garden): Promise<void> {
  const g = garden()?.g;
  if (!g) return;
  for (const covers of [true, false]) {
    const all = of ? [of] : shown(),
      shots = all.flatMap(x => [...x.entries.values()].flatMap(e => e.content.photos.map((p): Pic => [x, p]))),
      before = shots.filter(p => decrypted([p])).length;
    await decryptAll(all, covers);
    if (garden()?.g !== g || (of && !isOpen(of))) return;
    if (shots.filter(p => decrypted([p])).length > before) draw();
  }
}
/** The entries deleted lately, for the bin. */
export const binned = (): Deleted[] =>
  (ring()?.every ?? []).flatMap(g =>
    [...g.bin.values()].map(e => {
      seen.add(e.id);
      return { id: e.id, title: e.content.title, deleted: e.deleted! };
    }),
  );

/** Runs a change on one of my open gardens, which does not close meanwhile. Closed right after, nothing of it is given back. */
async function doing<T>(g: Garden | undefined, fn: (g: Garden) => Promise<T>): Promise<T> {
  let r: T;
  try {
    // One opened to me is only read.
    if (!mine() || g?.owner === false) throw new Unopened();
    // Its category is open, and it is no longer there: deleted for long, or its category turned off elsewhere.
    if (!g) throw new Changed(null);
    r = await during(() => fn(g));
    if (!isOpen(g)) throw new Unopened();
  } catch (e) {
    throw said(e, 'garden.closed');
  }
  return r;
}
/**
 * Keeps the order of my categories as they are shown (by their ids here). The server gets that of those in clear, where one
 * stands for all the locked ones; the rest is encrypted.
 */
export async function saveOrder(ids: string[]): Promise<void> {
  const all = ring(),
    order: string[] = [];
  for (const id of ids)
    if (!isLocked(id)) order.push(id);
    else if (!order.includes(GARDEN_ID)) order.push(GARDEN_ID);
  await api('PUT', '/list', { order });
  if (!all?.others.length) return;
  const keys = ids.flatMap(id => {
    const g = isLocked(id) ? ofCat(id) : null;
    return g ? [all.keyOf(g)] : g === null ? [id] : [];
  });
  await during(() => all.saveOrder(keys, order.indexOf(GARDEN_ID)));
}
/** Gives a locked category another name and another drawing, encrypted like the rest. */
export const describe = (cat: string, name: string, drawing: Drawing): Promise<void> =>
  doing(ofCat(cat), g => {
    const is = clip(name, LIMITS.category);
    return g.describe({ name: is === tx('garden.title') ? null : is, drawing });
  });
const J = JSON.stringify;
const tooLong = (): Error => Object.assign(new Error(), { code: 'garden.tooLong' });
const address = (x: string | null | undefined): string | null => {
  const u = clip(x, LIMITS.url) && safeUrl(x);
  if (clip(x, 1) && !u) throw new Error(tx('garden.badUrl'));
  return u || null;
};
/** An entry with what a form or a page changes: the server's checks, made here since it cannot read it. */
function patched(c: Content, b: DreamInput): Content {
  const n = { ...c };
  if (b.title !== undefined) n.title = clip(b.title, LIMITS.title) ?? c.title;
  if (b.since !== undefined) n.since = b.since;
  if (b.why !== undefined) n.text = clip(b.why, LIMITS.why) ?? '';
  if (b.url !== undefined) n.url = address(b.url);
  for (const k of ['due', 'thanks', 'memory'] as const) if (b[k] !== undefined) n[k] = clip(b[k], LIMITS[k]);
  if (b.dueOn !== undefined) n.dueOn = b.dueOn;
  if (b.status !== undefined) n.status = b.status;
  if (b.doneOn !== undefined) n.doneOn = b.doneOn || null;
  if (b.steps !== undefined) {
    if (b.steps.length > LIMITS.steps) throw tooLong();
    n.steps = b.steps.flatMap(s => (clip(s.text, LIMITS.step) ? [{ text: clip(s.text, LIMITS.step)!, done: s.done }] : []));
  }
  return clean(n);
}
/** What a field says, but for the year worked out from an age: it follows the date of birth, and is nobody's change. */
const saidIn = (x: unknown): string => J(x && (x as { kind?: string }).kind === 'age' ? { ...x, at: null } : x);
/** Whether another device changed the very fields that `b` changes, since `base` was read. */
const clash = (is: Dream, b: DreamInput, base: Dream): boolean =>
  (['title', 'since', 'why', 'url', 'due', 'dueOn', 'thanks', 'memory', 'status', 'doneOn', 'steps'] as const).some(
    k => b[k] !== undefined && saidIn(is[k]) !== saidIn(base[k]) && saidIn(is[k]) !== saidIn(b[k]),
  );

type Next = { what: Content; shots: Shot[] };
/** Changes an entry as it is now; changed on another device meanwhile, the change is made again on that. */
async function change(g: Garden, id: string, make: (e: Entry) => Next): Promise<Entry> {
  for (let i = 1; ; i++) {
    const e = g.entries.get(id);
    if (!e) throw new Changed(null);
    const { what, shots } = make(e);
    try {
      await g.save(id, e.version, what, shots);
    } catch (x) {
      if (!(x instanceof Conflict)) throw x;
      if (x.theirs && i < 4) continue;
      throw new Changed(x.theirs && toDream(x.theirs, g));
    }
    const saved = g.entries.get(id);
    if (!saved) throw new Unopened();
    return saved;
  }
}
const edit = (id: string, make: (e: Entry) => Next): Promise<Dream> => doing(holder(id), async g => toDream(await change(g, id, make), g));

let following = false;
/**
 * The date of birth has changed since: the years are written again in the entries that say an age, for whom they are open to and
 * for a backup. My own page works them out as it shows them. What does not go through is done at the next visit.
 */
export async function followBirth(): Promise<void> {
  if (following || !ring()) return;
  following = true;
  try {
    for (const g of ring()!.every)
      for (const { id, content: c } of [...g.entries.values()])
        if (J([aged(c.since), aged(c.dueOn)]) !== J([c.since, c.dueOn]))
          await edit(id, e => ({
            what: { ...e.content, since: aged(e.content.since), dueOn: aged(e.content.dueOn) },
            shots: shotsOf(e.content),
          }));
  } catch {
    // Closed meanwhile, or no answer.
  } finally {
    following = false;
  }
}

/**
 * The last one that could not be made, or not be seen made, the garden closing meanwhile: tried again as it was, it is there
 * once. `key` tells what it was, without a word of it: it outlives the open garden.
 */
let trying: { key: string; id: string; created: string } | null = null;
const salt = newId();
export const create = (b: DreamInput): Promise<Dream> =>
  doing(ofCat(b.category!), async g => {
    const key = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(J([salt, g.id, b])))));
    if (trying?.key !== key) trying = { key, id: newId(), created: new Date().toISOString() };
    const { id, created } = trying;
    await g.save(id, 0, patched(clean({ created }), b), []);
    const e = g.entries.get(id);
    if (!e || !isOpen(g)) throw new Unopened();
    trying = null;
    return toDream(e, g);
  });
/** `base`: the dream as it was read here. Without it, the fields changed are written over whatever they say now. */
export const update = (id: string, b: DreamInput, base?: Dream): Promise<Dream> =>
  doing(holder(id), async g =>
    toDream(
      await change(g, id, e => {
        if (base && clash(toDream(e, g), b, base)) throw new Changed(toDream(e, g));
        return { what: patched(e.content, b), shots: shotsOf(e.content) };
      }),
      g,
    ),
  );
export const changeSteps = (id: string, make: (steps: Step[]) => Step[]): Promise<Dream> =>
  edit(id, ({ content: c }) => ({ what: patched(c, { steps: make(c.steps) }), shots: shotsOf(c) }));
export function addNote(id: string, text: string): Promise<Dream> {
  const note = { id: newId(), text: clip(text, LIMITS.note)!, created: new Date().toISOString() };
  return edit(id, ({ content: c }) => {
    if (c.notes.length >= LIMITS.notes) throw tooLong();
    return { what: { ...c, notes: [note, ...c.notes.filter(n => n.id !== note.id)] }, shots: shotsOf(c) };
  });
}
export const removeNote = (id: string, note: string): Promise<Dream> =>
  edit(id, ({ content: c }) => ({ what: { ...c, notes: c.notes.filter(n => n.id !== note) }, shots: shotsOf(c) }));

const withShots = (id: string, make: (shots: Shot[]) => Shot[]): Promise<Dream> =>
  edit(id, ({ content: c }) => ({ what: c, shots: make(shotsOf(c)) }));
export async function setPhoto(id: string, kind: PhotoKind, b: Blob): Promise<Dream> {
  const bytes = new Uint8Array(await b.arrayBuffer()),
    memory = kind === 'memory';
  let before: string[] = [];
  return doing(holder(id), async g => {
    const e = await change(g, id, ({ content: c }) => {
      const shots = shotsOf(c);
      if (shots.filter(s => s.memory === memory).length >= LIMITS.photos) throw new Error(tx('garden.photosMax', { max: LIMITS.photos }));
      before = c.photos;
      return { what: c, shots: [...shots, { is: bytes, memory }] };
    });
    const added = e.content.photos.filter(p => !before.includes(p));
    if (added.length === 1) keepPicture(g, added[0], bytes);
    return toDream(e, g);
  });
}
export const dropPhoto = (id: string, photo: string): Promise<Dream> => withShots(id, l => l.filter(s => s.is !== photo));
export function creditPhoto(id: string, photo: string, c: { author: string; license: string; source: string }): Promise<Dream> {
  return withShots(id, l => {
    const credit: Credit = { author: clip(c.author, LIMITS.credit), license: clip(c.license, LIMITS.credit), source: address(c.source) };
    return l.map(s => (s.is === photo ? { ...s, credit } : s));
  });
}
/** These first, in this order; any other stays after them. */
export function sortPhotos(id: string, order: string[]): Promise<Dream> {
  const rank = (s: Shot): number => (order.includes(s.is as string) ? order.indexOf(s.is as string) : order.length);
  return withShots(id, l => l.sort((a, b) => rank(a) - rank(b)));
}
export const remove = (id: string): Promise<void> => doing(holder(id), g => g.remove(id, g.entries.get(id)?.version ?? 0));
export const restore = (id: string): Promise<void> => doing(holder(id), g => g.restore(id));
/** What could not be saved over another device's change, beside it. Gives the new dream, and how many photos are gone. */
/** `at`: its id, the same when it is tried again. */
export const saveCopy = (base: Dream, b: DreamInput, at: string): Promise<{ dream: Dream; missing: number }> =>
  doing(holder(base.id) ?? ofCat(base.custom!.id), async g => {
    const { what, shots } = fromDream(base);
    // Tried before without an answer: it may be there.
    await g.load();
    const missing = g.entries.has(at) ? 0 : (await g.saveCopy(patched(what, b), shots, at)).missing,
      e = g.entries.get(at);
    if (!e) throw new Unopened();
    return { dream: toDream(e, g), missing };
  });

/** What an entry says, from a dream; its photos by their ids. */
function fromDream(d: Dream): Next {
  const shot = (p: Dream['photos'][number], memory: boolean): Shot => ({
    is: p.id,
    memory,
    ...(p.author || p.license || p.source ? { credit: { author: p.author, license: p.license, source: p.source } } : {}),
  });
  return {
    what: clean({ ...d, text: d.why ?? '', photos: [], memoryPhotos: [], notes: d.own?.notes ?? [] }),
    shots: [...d.photos.map(p => shot(p, false)), ...d.memoryPhotos.map(p => shot(p, true))],
  };
}

// ---- Into the garden, and out of it ----

const at = (id: string): string => '/dreams/' + encodeURIComponent(id);
/** My dreams in clear, as the server has them now. */
const inClear = async (): Promise<Dream[]> => (await api<ListView>('GET', '/list')).dreams;
/** Erases a dream in clear, only as it was read; true when it is gone. */
async function erase(d: Dream): Promise<boolean> {
  const b: EraseInput = {
    updated: d.own!.updated,
    notes: d.own!.notes.map(n => n.id),
    photos: [...d.photos, ...d.memoryPhotos].map(p => p.id),
    talk: lossOf(d),
  };
  try {
    await api('POST', at(d.id) + '/erase', b);
  } catch (e) {
    // Changed since, or erased by another tab.
    if ((e as { code?: string }).code === 'dream.changed') return !(await inClear()).some(x => x.id === d.id);
    // No answer, or erased already: is it there?
    if ((await inClear()).some(x => x.id === d.id)) throw e;
  }
  return true;
}
/** Whether an entry is this one, as the server gives it back: its words, its photos, in order, and whose they are. */
async function whole(g: Garden, e: Entry | undefined, what: Content, shots: Shot[]): Promise<boolean> {
  if (!e || words(e.content) !== words(what) || e.content.photos.length !== shots.length) return false;
  const there = shotsOf(e.content);
  for (const [n, s] of shots.entries()) {
    if (!!there[n].memory !== !!s.memory || J(there[n].credit) !== J(s.credit)) return false;
    if (b64(await g.photo(e.content.photos[n])) !== b64(s.is as Uint8Array)) return false;
  }
  return true;
}
/** Saves an entry that comes from elsewhere (`what.moved`: from what), and reads it again; there already, whole, it is that one. */
async function comeIn(g: Garden, what: Content, shots: Shot[]): Promise<Entry> {
  await g.load();
  // From a time it stopped before the other was erased.
  let there: string | undefined;
  for (const e of g.entries.values()) if (e.content.moved === what.moved && (await whole(g, e, what, shots))) there = e.id;
  if (!there) {
    there = await g.save(null, 0, what, shots);
    // As the server gives it back, and not as it was sent.
    await g.load();
    if (!(await whole(g, g.entries.get(there), what, shots))) throw new Damaged();
  }
  const made = g.entries.get(there);
  if (!made) throw new Unopened();
  return made;
}
const words = (c: Content): string => J({ ...clean({ ...ageless(c), photos: [], memoryPhotos: [], credits: {} }), updated: '' });

/**
 * A dream goes into the garden: encrypted and saved, then read again from the server and compared, words and photos; only then
 * is the one in clear erased, for good. Stopped anywhere, one of the two is whole, and doing it again finishes it.
 */
export const moveIn = (id: string, b: DreamInput, into = ofCat(b.category!)): Promise<Dream> =>
  doing(into, async g => {
    for (let i = 1; ; i++) {
      const d = (await inClear()).find(x => x.id === id);
      if (!d) throw new Error(tx('dream.gone'));
      if (!lossAccepted(d)) throw new Error(tx('talk.lossNew'));
      const from = fromDream(d);
      // Nothing of it may be cut short by what the garden makes sure of.
      const cut = (a: { source: string | null }, c?: Credit): boolean => a.source !== (c?.source ?? null);
      if (
        from.what.url !== d.url ||
        [...d.photos, ...d.memoryPhotos].some((p, n) =>
          cut(p, clean({ photos: ['x'], credits: from.shots[n].credit ? { x: from.shots[n].credit! } : {} }).credits.x),
        )
      )
        throw new Error(tx('garden.badUrl'));
      const what: Content = { ...patched(from.what, b), moved: id },
        urls = new Map([...d.photos, ...d.memoryPhotos].map(p => [p.id, p.url])),
        shots: Shot[] = [];
      for (const s of from.shots) {
        const r = await fetch(urls.get(s.is as string)!, { credentials: 'same-origin' });
        if (!r.ok) throw new Error(tx('common.serverDown'));
        shots.push({ ...s, is: new Uint8Array(await r.arrayBuffer()) });
      }
      const made = await comeIn(g, what, shots);
      let gone: boolean;
      try {
        gone = await erase(d);
      } catch (e) {
        throw new Error(tx('garden.moveHalf', { why: (e as Error).message }));
      }
      if (gone) {
        dropDraft(id);
        dropDraft('talk:' + id);
        // This browser kept its photos: asked for again, they are no longer there.
        for (const url of urls.values()) void fetch(url, { credentials: 'same-origin', cache: 'reload' }).catch(() => {});
        if (!isOpen(g)) throw new Unopened();
        for (const [n, s] of shots.entries()) keepPicture(g, made.content.photos[n], s.is as Bytes);
        return toDream(made, g);
      }
      // Changed on another device since it was read: what was made goes to the garden's bin, and it is done again.
      await g.remove(made.id, made.version);
      if (i === 3) throw new Changed(d);
    }
  });

/**
 * An entry goes from one locked category to another, each with its own key and its own guest: encrypted and saved there, read
 * again, and only then does the first go, to the bin of the category it was in.
 */
export const moveBetween = (id: string, b: DreamInput, base?: Dream): Promise<Dream> =>
  doing(holder(id), async from => {
    const e = from.entries.get(id),
      to = ofCat(b.category!);
    if (!e || !to) throw new Changed(null);
    if (base && clash(toDream(e, from), b, base)) throw new Changed(toDream(e, from));
    const shots: Shot[] = [];
    for (const s of shotsOf(e.content)) shots.push({ ...s, is: await from.photo(s.is as string) });
    // Where it comes from, and which state of it: gone there and back, it is not taken for the one from before.
    const made = await comeIn(to, { ...patched(e.content, b), moved: `${id}/${e.version}` }, shots);
    try {
      await from.remove(id, e.version);
    } catch (x) {
      // Without an answer, it may be in the bin already.
      if (unsure(x) && !(x instanceof Conflict)) await from.load();
      if (!from.bin.has(id)) {
        // Changed since on another device, or not removed: it stays where it was, once.
        await to.remove(made.id, made.version);
        if (x instanceof Conflict) throw new Changed(x.theirs && toDream(x.theirs, from));
        throw x;
      }
    }
    if (!isOpen(to)) throw new Unopened();
    for (const [n, s] of shots.entries()) keepPicture(to, made.content.photos[n], s.is as Bytes);
    return toDream(made, to);
  });

/** It did not go, and what was made in clear may still be there: the one thing to say first (convert.ts). */
export class Half extends Error {}
const half = (x: unknown): Half => new Half(tx('garden.outHalf', { why: said(x, 'garden.closed').message }));
/** A photo as the server keeps it, byte for byte: only a GIF from before this, or from another app, is not so already. */
const outside = async (bytes: Bytes): Promise<Blob> => {
  const type = imageType(bytes) ?? 'image/jpeg',
    b = new Blob([bytes], { type });
  return type === 'image/gif' ? readyAnyhow(b) : b;
};
/**
 * An entry leaves the garden: a private dream is made with all of it, read again, and only then does the entry go, to the
 * garden's bin. Stopped before, what was made in clear is erased.
 */
export const moveOut = (id: string, b: DreamInput, base?: Dream): Promise<Dream> =>
  doing(holder(id), async g => {
    const e = g.entries.get(id);
    if (!e) throw new Changed(null);
    const was = toDream(e, g);
    if (base && clash(was, b, base)) throw new Changed(was);
    const // Every field, so that all of it is as the server will keep it.
      c = patched(e.content, { ...was, category: undefined, custom: null, ...b }),
      notes = c.notes.flatMap(({ text, created: when }) => (text.trim() ? [{ text: text.trim(), created: when }] : [])),
      photos: { blob: Blob; shot: Shot }[] = [];
    // All of them open, or nothing is made.
    for (const shot of shotsOf(e.content)) photos.push({ shot, blob: await outside(await g.photo(shot.is as string)) });
    // An address longer than the server keeps: it stays whole, in the garden.
    if ((b.url === undefined && c.url !== e.content.url) || photos.some(p => (p.shot.credit?.source?.length ?? 0) > LIMITS.url))
      throw new Error(tx('garden.outFailed'));
    const body: DreamInput = {
      title: c.title,
      category: b.category,
      since: c.since,
      why: c.text || null,
      url: c.url,
      status: c.status,
      due: c.due,
      dueOn: c.dueOn,
      doneOn: c.doneOn ?? (c.status === 'done' ? today() : null),
      thanks: c.thanks,
      memory: c.memory,
      steps: c.steps,
      audience: 'private',
      created: c.created,
      notes,
    };
    /** Whether a dream in clear says all that this one does; its photos are counted apart. */
    const isIt = (is: Dream): boolean =>
      is.own?.audience === 'private' &&
      words({ ...fromDream(is).what, notes: [] }) ===
        words({ ...c, notes: [], created: is.created, doneOn: body.doneOn!, origin: undefined, moved: undefined }) &&
      J(is.own.notes.map(n => n.text).sort()) === J(notes.map(n => n.text).sort());
    /** Whether the photos of a dream in clear are the first ones of this entry, byte for byte. */
    const within = async (is: Dream): Promise<boolean> => {
      for (const [there, memory] of [
        [is.photos, false],
        [is.memoryPhotos, true],
      ] as const) {
        const here = photos.filter(p => !!p.shot.memory === memory);
        for (const [n, p] of there.entries()) {
          if (!here[n]) return false;
          const credit = here[n].shot.credit;
          // Cut before its credit was given back, it has none: nothing is lost with it.
          if ((['author', 'license', 'source'] as const).some(k => p[k] && p[k] !== credit?.[k])) return false;
          const r = await fetch(p.url, { credentials: 'same-origin', cache: 'no-store' });
          if (!r.ok || b64(new Uint8Array(await r.arrayBuffer())) !== b64(new Uint8Array(await here[n].blob.arrayBuffer()))) return false;
        }
      }
      return true;
    };
    const clear = await inClear(),
      // Perhaps of a time it was cut: made in clear in that category, and the entry still here. Its photos will tell.
      cut = clear.filter(d => g.about.leaving && d.custom?.id === g.about.leaving && d.created === c.created && isIt(d)),
      before = new Set(clear.map(d => d.id)),
      // The title alone could be that of one written meanwhile on another device.
      made = async (): Promise<Dream[]> =>
        (await inClear()).filter(
          d =>
            !before.has(d.id) &&
            (!b.category || (d.custom?.id ?? d.category) === b.category) &&
            !d.photos.length &&
            !d.memoryPhotos.length &&
            isIt(d),
        );
    let d = await api<Dream>('POST', '/dreams', body).catch(async x => {
      if (!unsure(x)) throw x;
      // No answer: is it there?
      const all = await made().catch(() => {
          throw half(x);
        }),
        is = all.find(d => d.created === c.created);
      if (is) return is;
      // The server changes a date ahead of its clock: likely this one, but not surely. It is left, and said.
      throw all.length ? half(x) : x;
    });
    let removing = false;
    const done = async (): Promise<Dream> => {
      // One that holds anything else, a photo added since say, stays: twice is better than lost.
      for (const x of cut)
        await within(x)
          .then(yes => yes && erase(x))
          .catch(() => false);
      return d;
    };
    try {
      for (const { blob, shot } of photos) {
        const kind: PhotoKind = shot.memory ? 'memory' : 'dream';
        d = await upload<Dream>(`${at(d.id)}/photo/${kind}`, blob);
        const p = (shot.memory ? d.memoryPhotos : d.photos).at(-1)!;
        if (shot.credit) d = await api<Dream>('PUT', `${at(d.id)}/photos/${encodeURIComponent(p.id)}`, shot.credit);
      }
      const is = (await inClear()).find(x => x.id === d.id);
      const whole = is && isIt(is) && is.photos.length + is.memoryPhotos.length === photos.length;
      if (!whole) throw new Error(tx('garden.outFailed'));
      d = is!;
      removing = true;
      await g.remove(id, e.version);
    } catch (x) {
      // Without an answer, the entry may be in the bin already. As long as it is not known, nothing is erased.
      if (removing && unsure(x) && !(x instanceof Conflict) && !(x instanceof Unopened))
        await g.load().catch(() => {
          throw half(x);
        });
      // Not left in clear, unless the entry did go.
      // Gone by another device's doing before this one was whole: the other one stays too.
      if (g.bin.has(id)) return removing ? done() : d;
      const is = await inClear()
        .then(l => l.find(y => y.id === d.id))
        .catch(() => d);
      // What was added to it meanwhile, from the list say, is nowhere else: it stays, and that is said.
      const gone = !is || (isIt(is) && (await within(is).catch(() => false)) && (await erase(is).catch(() => false)));
      if (!gone) throw half(x);
      if (x instanceof Conflict) throw new Changed(x.theirs && toDream(x.theirs, g));
      throw x;
    }
    return done();
  });
