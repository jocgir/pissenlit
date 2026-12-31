// The open garden as a source of dreams: the lists' pages, a dream's page and the form show and change its entries as they do
// any dream (store.ts sends here what is the garden's). Nothing here is sent in clear, but what leaves the garden on purpose.
import { imageType } from '../../../shared/image.ts';
import { readyAnyhow } from '../photo.ts';
import type {
  CategoryView,
  Deleted,
  Dream,
  DreamInput,
  EraseInput,
  ListView,
  Photo,
  Step,
  Time,
  TimeInput,
  TalkView,
} from '../../../shared/api.ts';
import {
  compareRanks,
  FIRST,
  GARDEN_ID,
  isLocked,
  latestFirst,
  LIMITS,
  placeBeside,
  rankAt,
  rankOf,
  readOdds,
  sinceRank,
  yearless,
  type Drawing,
  type PhotoKind,
  type PlaceInput,
} from '../../../shared/dream.ts';
import { clip, safeUrl } from '../../../shared/text.ts';
import { api, upload } from '../api.ts';
import { aged } from '../birth.ts';
import { dropDraft, readDraft } from '../drafts.ts';
import { tx } from '../lang.ts';
import { photosOf, today } from '../words.ts';
import { ageless, clean, forGuest, shotsOf, toldOf, type Again, type Content, type Credit, type Shot } from './content.ts';
import { b64, newId, Unopened, type Bytes } from './crypto.ts';
import { during } from './lock.ts';
import {
  catOf,
  decrypt,
  decrypted,
  draftOf,
  dropSecret,
  type Pic,
  garden,
  holder,
  isOpen,
  keepPicture,
  keepSecret,
  type Kept,
  mine,
  nameOf,
  ofCat,
  pictureOf,
  ring,
  said,
  shown,
} from './open.ts';
import { lastAccepted, lastReaction, lossAccepted, lossOf, reactionsAccepted, reader, whatAsked, type Asked } from './talk-loss.ts';
import { Conflict, Damaged, unsure, type Entry, type Garden, type Heard, type Leaving } from './vault.ts';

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
/**
 * The dreams of a list that go together, wherever they are shown so: the home page, searches, « All my dreams », and from one to
 * the next. Not those to sort; those of the locked categories only while they are open, even in a list read before they closed.
 */
export const together = (list: ListView): Dream[] => list.dreams.filter(d => !d.own?.inbox && (!inGarden(d) || !!garden()));

/** Its place among the priorities. */
export const placeOf = (id: string, { created, rank }: Content): string => rankOf({ id, created, rank });
/** `guest`: as whoever it is open to reads it, even when its owner asks. */
export function toDream({ id, content }: Entry, g: Garden, guest = !g.owner): Dream {
  seen.add(id);
  const c = guest ? forGuest(content) : content;
  // The same as the guest is sent, so that « See as… » shows it when they see it, and only then.
  const place = guest ? g.placeOf(id) : undefined;
  const photos = (memory: boolean, time?: string): Photo[] =>
    c.photos
      .filter(p => c.memoryPhotos.includes(p) === memory && c.timed?.[p] === time)
      .map(p => ({ id: p, url: pictureOf(g, p), ...(c.credits[p] ?? { author: null, license: null, source: null }) }));
  const first = c.first ?? FIRST,
    was: Time[] =
      c.doneOn || c.status === 'done' ? [{ id: first, on: c.doneOn ?? '', thanks: c.thanks, memory: c.memory, photos: photos(true) }] : [];
  return {
    id,
    title: c.title,
    // The app's own that it would go by: never shown.
    category: 'joy',
    custom: { id: catOf(g), drawing: g.drawing },
    // Years worked out from my date of birth as it is now are for me alone: a guest reads those that were saved.
    since: guest ? c.since : aged(c.since),
    why: c.text || null,
    url: c.url,
    status: c.status,
    due: c.due,
    dueOn: guest ? c.dueOn : aged(c.dueOn),
    doneOn: c.doneOn,
    thanks: c.thanks,
    memory: c.memory,
    times: latestFirst([...was, ...(c.times ?? []).map(t => ({ ...t, photos: photos(true, t.id) }))]),
    first,
    again: !!c.again,
    steps: c.steps.map(s => ({ ...s })),
    photos: photos(false),
    memoryPhotos: photos(true),
    created: c.created,
    // For whoever is here, never on « See as… ».
    ...(guest === !g.owner && g.hasTalk && g.talkOf(id).unread ? { unread: true } : {}),
    ...(!guest
      ? {
          own: {
            audience: 'private',
            shares: [],
            inbox: false,
            notes: c.notes,
            updated: c.updated,
            odds: c.odds ?? null,
            oddsShown: !!c.oddsShown,
            rank: placeOf(id, c),
          },
        }
      : { ...(toldOf(c) ? { odds: toldOf(c) } : {}), ...(place ? { place } : {}) }),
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
/**
 * One opened to someone, as a list of one category: what its guest reads, and what « See as… » shows its owner of it, so that the
 * two are the same. `who`: its owner, by name.
 */
export const guestList = (g: Garden, who: string): ListView => ({
  name: who,
  categories: [{ id: catOf(g), name: g.name ?? tx('garden.of', { name: who }), drawing: g.drawing }],
  dreams: oldest([...g.entries.values()].map(e => toDream(e, g, true))),
});
/** The locked category an entry is in. */
export const categoryOf = (id: string): string | undefined => {
  const g = holder(id);
  return g && catOf(g);
};
/** A dream of the open garden, as it is now. `guest`: see toDream. */
export function dreamNow(id: string, guest?: boolean): Dream | null {
  const g = holder(id),
    e = g?.entries.get(id);
  return e ? toDream(e, g!, guest) : null;
}
/** The first photo of each dream first, then the others. */
async function decryptAll(of: Garden[], coversOnly: boolean): Promise<boolean> {
  const all = of.flatMap(g => [...g.entries.values()].map(e => [g, e.content] as const)),
    covers = of.flatMap(g =>
      [...g.entries.values()].flatMap((e): Pic[] => {
        const first = photosOf(toDream(e, g))[0];
        return first ? [[g, first.id]] : [];
      }),
    );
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
  if (b.again !== undefined) n.again = b.again;
  if (n.status !== 'done') n.again = undefined;
  if (b.doneOn !== undefined) n.doneOn = b.doneOn || null;
  if (b.odds !== undefined) n.odds = readOdds(b.odds) ?? undefined;
  if (b.oddsShown !== undefined) n.oddsShown = b.oddsShown;
  if (b.steps !== undefined) {
    // Two that were put together say so, and nothing is cut.
    if (b.steps.length > LIMITS.steps || b.steps.some(s => s.text.trim().length > LIMITS.step)) throw tooLong();
    n.steps = b.steps.flatMap(s => (clip(s.text, LIMITS.step) ? [{ text: clip(s.text, LIMITS.step)!, done: s.done }] : []));
  }
  return clean(n);
}
const saidIn = (x: unknown): string => J(yearless(x));
/** Whether `b` says something of the first time a dream came true. */
const ofFirst = (b: DreamInput): boolean => b.doneOn !== undefined || b.thanks !== undefined || b.memory !== undefined;
/** Whether `b` names the time it speaks of, and another is now in its place: never written over, even when asked to. */
const replaced = (is: Dream, b: DreamInput): boolean => ofFirst(b) && b.first !== undefined && b.first !== is.first;
const SAID = ['title', 'since', 'why', 'url', 'due', 'dueOn', 'thanks', 'memory', 'status', 'doneOn', 'again', 'steps'] as const;
/** What a form is begun on, to keep with its draft and to read again (`begunFrom`): what is compared below, and nothing else. */
export const begunAs = (d: Dream): string =>
  J({
    ...Object.fromEntries([...SAID, 'first' as const].map(k => [k, d[k]])),
    // Its first time as it says it: a month or a year stays one.
    time: d.times.filter(t => t.id === d.first).map(({ on, thanks, memory }) => ({ on, thanks, memory }))[0],
    own: { odds: d.own?.odds, oddsShown: d.own?.oddsShown },
  });
/** `d` as it was then; when that is not known (a draft from before it was kept), anything that differs counts as changed since. */
export function begunFrom(d: Dream, was: unknown): Dream {
  const none = Object.fromEntries(SAID.map(k => [k, undefined])),
    { time, ...is }: Partial<Dream> & { time?: Partial<Time> } =
      typeof was === 'string' ? { ...none, ...(JSON.parse(was) as Partial<Dream>) } : none,
    times = d.times.map(t => (time && t.id === is.first ? { ...t, ...time } : t));
  return { ...d, ...is, times, own: { ...d.own!, odds: undefined, oddsShown: undefined, ...is.own } } as Dream;
}
/** Whether another device changed the very fields that `b` changes, since `base` was read, or put another time in the first's place. */
const clash = (is: Dream, b: DreamInput, base: Dream): boolean =>
  (ofFirst(b) && is.first !== base.first) ||
  (['odds', 'oddsShown'] as const).some(k => b[k] !== undefined && J(is.own?.[k]) !== J(base.own?.[k]) && J(is.own?.[k]) !== J(b[k])) ||
  SAID.some(k => b[k] !== undefined && saidIn(is[k]) !== saidIn(base[k]) && saidIn(is[k]) !== saidIn(b[k]));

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
    await g.save(id, 0, patched(clean({ created, rank: endOf(g, id, created) }), b), []);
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
        const is = toDream(e, g),
          several = !!b.status && b.status !== 'done' && is.status === 'done' && !!e.content.times?.length;
        // Come true again on another device: it is not taken back with all of its times.
        if (several || replaced(is, b) || (base && clash(is, b, base))) throw new Changed(is);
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
    if (c.notes.length >= LIMITS.notes || text.trim().length > LIMITS.note) throw tooLong();
    return { what: { ...c, notes: [note, ...c.notes.filter(n => n.id !== note.id)] }, shots: shotsOf(c) };
  });
}
/** `was`: its words as they were read here; what another device changed since is not written over. */
export const editNote = (id: string, note: string, text: string, was: string): Promise<Dream> =>
  doing(holder(id), async g => {
    const e = await change(g, id, x => {
      const { content: c } = x,
        is = c.notes.find(n => n.id === note)?.text,
        now = clip(text, LIMITS.note);
      if (!now || is === undefined || (is !== was && is !== now)) throw new Changed(toDream(x, g));
      return { what: { ...c, notes: c.notes.map(n => (n.id === note ? { ...n, text: now } : n)) }, shots: shotsOf(c) };
    });
    return toDream(e, g);
  });
export const removeNote = (id: string, note: string): Promise<Dream> =>
  edit(id, ({ content: c }) => ({ what: { ...c, notes: c.notes.filter(n => n.id !== note) }, shots: shotsOf(c) }));

const withShots = (id: string, make: (shots: Shot[]) => Shot[]): Promise<Dream> =>
  edit(id, ({ content: c }) => ({ what: c, shots: make(shotsOf(c)) }));

// ---- The times it came true ----

const says = (t: TimeInput): Partial<Omit<Again, 'id'>> => ({
  ...(t.on === undefined ? {} : { on: t.on }),
  ...(t.thanks === undefined ? {} : { thanks: clip(t.thanks, LIMITS.thanks) }),
  ...(t.memory === undefined ? {} : { memory: clip(t.memory, LIMITS.memory) }),
});
/** Asked again with the same id, it is the same one. */
export function addTime(id: string, t: TimeInput): Promise<Dream> {
  const at = t.id ?? newId();
  return doing(holder(id), async g => {
    const e = await change(g, id, x => {
      const { content: c } = x,
        others = (c.times ?? []).filter(y => y.id !== at);
      if (c.status !== 'done') throw new Changed(toDream(x, g));
      if (at === c.first) {
        const { on, ...words } = says(t);
        return { what: { ...c, ...words, doneOn: on || c.doneOn }, shots: shotsOf(c) };
      }
      if (others.length >= LIMITS.times - 1) throw new Error(tx('time.max', { max: LIMITS.times }));
      return { what: { ...c, times: [...others, { id: at, on: '', thanks: null, memory: null, ...says(t) }] }, shots: shotsOf(c) };
    });
    return toDream(e, g);
  });
}
/** `was`: that time as it was read here; what another device changed in it since is not written over. */
export const saveTime = (id: string, time: string, t: TimeInput, was: Time): Promise<Dream> =>
  doing(holder(id), async g => {
    const e = await change(g, id, x => {
      const { content: c } = x,
        d = toDream(x, g),
        is = d.times.find(y => y.id === time),
        b = says(t);
      if (!is || (Object.keys(b) as (keyof typeof b)[]).some(k => is[k] !== was[k] && is[k] !== b[k])) throw new Changed(d);
      if (time !== d.first) return { what: { ...c, times: c.times!.map(y => (y.id === time ? { ...y, ...b } : y)) }, shots: shotsOf(c) };
      const { on, ...words } = b;
      return { what: { ...c, ...words, ...(on === undefined ? {} : { doneOn: on || null }) }, shots: shotsOf(c) };
    });
    return toDream(e, g);
  });
/** One time goes with its photos, never the only one. In the place of the first comes the next one added, as on the server. */
export const dropTime = (id: string, time: string): Promise<Dream> =>
  doing(holder(id), async g => {
    const e = await change(g, id, x => {
      const { content: c } = x,
        [next, ...rest] = c.times ?? [],
        shots = shotsOf(c);
      if (time !== (c.first ?? FIRST))
        return { what: { ...c, times: c.times?.filter(y => y.id !== time) }, shots: shots.filter(s => s.time !== time) };
      if (!next) throw new Changed(toDream(x, g));
      return {
        what: { ...c, doneOn: next.on || null, thanks: next.thanks, memory: next.memory, first: next.id, times: rest },
        shots: shots.filter(s => !s.memory || s.time).map(s => (s.time === next.id ? { ...s, time: undefined } : s)),
      };
    });
    return toDream(e, g);
  });

/** `time`: which one a memory's photo is of; the first without it. */
export async function setPhoto(id: string, kind: PhotoKind, b: Blob, time?: string): Promise<Dream> {
  const bytes = new Uint8Array(await b.arrayBuffer()),
    memory = kind === 'memory';
  let before: string[] = [];
  return doing(holder(id), async g => {
    const e = await change(g, id, x => {
      const { content: c } = x,
        shots = shotsOf(c),
        of = memory && time !== (c.first ?? FIRST) ? time : undefined;
      if (of ? !c.times?.some(t => t.id === of) : memory && !time && c.first) throw new Changed(toDream(x, g));
      if (shots.filter(s => s.memory === memory && s.time === of).length >= LIMITS.photos)
        throw new Error(tx('garden.photosMax', { max: LIMITS.photos }));
      before = c.photos;
      return { what: c, shots: [...shots, { is: bytes, memory, ...(of ? { time: of } : {}) }] };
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
export const remove = (id: string): Promise<void> => doing(holder(id), g => g.remove(id, g.entries.get(id)?.version ?? 0, null));
export const restore = (id: string): Promise<void> =>
  doing(holder(id), async g => {
    await g.restore(id);
    // It is back anyway; at the end if that goes through.
    await change(g, id, ({ content: c }) => ({ what: { ...c, rank: endOf(g, id) }, shots: shotsOf(c) })).catch(() => {});
  });
/** After every other one of its category, among the priorities. */
function endOf(g: Garden, id: string, now = new Date().toISOString()): string {
  const others = [...g.entries.values()]
    .filter(e => e.id !== id)
    .map(e => placeOf(e.id, e.content))
    .sort(compareRanks);
  return rankAt(others, others.length, id, now);
}
/** Puts it beside another one of its category, among the priorities: only this entry is written. The server sees that it was, not where it went. */
export const place = (id: string, where: PlaceInput): Promise<string> =>
  doing(holder(id), async g => {
    const e = await change(g, id, x => {
      const others = [...g.entries.values()]
          .filter(y => y.id !== id)
          .map(y => ({ id: y.id, created: y.content.created, rank: y.content.rank })),
        rank = placeBeside(others, where, id, new Date().toISOString());
      if (!rank) throw new Changed(toDream(x, g));
      return { what: { ...x.content, rank }, shots: shotsOf(x.content) };
    });
    return placeOf(id, e.content);
  });
/**
 * What could not be saved over another device's change, beside it. Gives the new dream, and how many photos are gone.
 * `at`: its id, the same when it is tried again. A readable dream's goes where it was to go, and that one stays as it is now.
 */
export const saveCopy = (base: Dream, b: DreamInput, at: string): Promise<{ dream: Dream; missing: number }> =>
  doing(inGarden(base) ? (holder(base.id) ?? ofCat(base.custom!.id)) : ofCat(b.category!), async g => {
    const { what, shots } = fromDream(base),
      asked = inGarden(base) ? undefined : whatAsked(base.id, g);
    let gone = 0;
    // Tried before without an answer: it may be there.
    await g.load();
    if (!g.entries.has(at)) {
      const there: Shot[] = inGarden(base) ? shots : [];
      if (!inGarden(base))
        for (const [n, { url }] of photosIn(base).entries()) {
          const r = await fetch(url, { credentials: 'same-origin' });
          if (r.ok) there.push({ ...shots[n], is: new Uint8Array(await r.arrayBuffer()) });
          else if (r.status === 404) gone++;
          else throw new Error(tx('common.serverDown'));
        }
      const next = { ...patched(what, b), rank: endOf(g, at) };
      gone += (await g.saveCopy(next, there, at, asked?.gen, asked && (() => stillAs(g, asked)))).missing;
    }
    const e = g.entries.get(at);
    if (!e) throw new Unopened();
    return { dream: toDream(e, g), missing: gone };
  });

/** The times of a dream but the first, as they were added, as far as it can tell. */
const others = (d: Dream): Time[] => d.times.filter(t => t.id !== d.first).reverse();
/** All of its photos: those of the dream, of its first time, then of the others. */
const photosIn = (d: Dream): Photo[] => [...d.photos, ...d.memoryPhotos, ...others(d).flatMap(t => t.photos)];
/** What an entry says, from a dream; its photos by their ids. Not that it shows how likely it is: others will see it there. */
function fromDream(d: Dream): Next {
  const shot = (p: Photo, memory: boolean, time?: string): Shot => ({
    is: p.id,
    memory,
    ...(time ? { time } : {}),
    ...(p.author || p.license || p.source ? { credit: { author: p.author, license: p.license, source: p.source } } : {}),
  });
  return {
    what: clean({
      ...d,
      // As it was said: a dream in clear gives a day for a month or a year.
      doneOn: d.times.find(t => t.id === d.first)?.on || null,
      times: others(d),
      text: d.why ?? '',
      photos: [],
      memoryPhotos: [],
      notes: d.own?.notes ?? [],
      odds: d.own?.odds ?? undefined,
    }),
    shots: [
      ...d.photos.map(p => shot(p, false)),
      ...d.memoryPhotos.map(p => shot(p, true)),
      ...others(d).flatMap(t => t.photos.map(p => shot(p, true, t.id))),
    ],
  };
}

// ---- Into the garden, and out of it ----

const at = (id: string): string => '/dreams/' + encodeURIComponent(id);
/** My dreams in clear, as the server has them now. */
const inClear = async (): Promise<Dream[]> => (await api<ListView>('GET', '/list')).dreams;
/** Erases a dream in clear, only as it was read; true when it is gone. `talk`, `reactions`: its last message and its last reaction, lost or copied; `reacted`: as in EraseInput. */
async function erase(d: Dream, talk = lossOf(d), reactions = lastReaction(d), reacted: string | null = null): Promise<boolean> {
  const b: EraseInput = {
    updated: d.own!.updated,
    notes: d.own!.notes.map(n => n.id),
    photos: photosIn(d).map(p => p.id),
    times: others(d).map(t => t.id),
    talk,
    reactions,
    reacted,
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
    if (!!there[n].memory !== !!s.memory || there[n].time !== s.time || J(there[n].credit) !== J(s.credit)) return false;
    if (b64(await g.photo(e.content.photos[n])) !== b64(s.is as Uint8Array)) return false;
  }
  return true;
}
/**
 * Refuses when someone reads there, or will, whom the question did not name: the first one comes in under the key there was. Not
 * « garden.changed », which is tried again. The server is not told what was said: one who comes in at that very instant reads it.
 */
async function stillAs(g: Garden, { who }: Asked): Promise<void> {
  const all = ring();
  if (!all) throw new Unopened();
  const v = await all.root.rings(),
    now = reader(g === all.root ? v.guest : v.others.find(o => o.id === g.id)?.guest);
  if (now && now !== who) throw Object.assign(new Error(tx('garden.changed')), { code: 'garden.reader' });
}
/**
 * Saves an entry that comes from elsewhere (`what.moved`: from what), and reads it again; there already, whole, it is that one.
 * `asked`: what was said of who reads it. `is`: whether one that is there was made by a try that stopped, when what it
 * was made from may also have come back since. `into`: one that is there and stays, brought to what it is made from.
 */
async function comeIn(
  g: Garden,
  what: Content,
  shots: Shot[],
  asked: Asked | undefined,
  is: (id: string) => Promise<boolean> = async () => true,
  into?: Entry | null,
): Promise<{ made: Entry; again: boolean }> {
  await g.load();
  // Opened to someone else since the question.
  if (asked && g.gen !== asked.gen) throw refused('garden.changed');
  // From a time it stopped before the other was erased.
  let there = into?.id;
  for (const e of into ? [] : g.entries.values())
    if (e.content.moved === what.moved && (await whole(g, e, what, shots)) && (await is(e.id))) there = e.id;
  const again = !!there,
    last = asked && (() => stillAs(g, asked));
  if (!there || (into && !(await whole(g, g.entries.get(there), what, shots)))) {
    there = await g.save(there ?? null, into?.version ?? 0, what, shots, asked?.gen, last);
    // As the server gives it back, and not as it was sent.
    await g.load();
    if (!(await whole(g, g.entries.get(there), what, shots))) throw new Damaged();
  } else await last?.();
  const made = g.entries.get(there);
  if (!made) throw new Unopened();
  return { made, again };
}
/**
 * What was made is not to be: it goes to the bin. False when it stays, something having been written there, or nothing saying
 * that none was: the server refuses it for one that came since it was read.
 */
async function undo(g: Garden, { id, version }: Entry): Promise<boolean> {
  try {
    for (let i = 1; ; i++) {
      const { last } = await g.leaving(id);
      if (g.wroteIn(id)) return false;
      try {
        await g.remove(id, version, last);
        return true;
      } catch (e) {
        if (i === 3 || (e as { code?: string }).code !== 'garden.talkNew') throw e;
      }
    }
  } catch {
    return false;
  }
}
/**
 * What was said goes with a dream to the entry just made: exactly that, `all` being empty when its owner accepted to lose it. One
 * that an earlier try left there (`again`) loses what is not among them, but nothing that was written there. Closed on either
 * side, it stays so.
 */
async function talkTo(
  g: Garden,
  entry: string,
  again: boolean,
  source: { dream: string } | { garden: string; of: string },
  all: Heard[],
  closed: boolean,
  gen: number | undefined,
): Promise<void> {
  if (again || all.length) await g.bringSaid(entry, source, all, gen);
  if (closed && !g.talkOf(entry).closed) await g.closeTalk(entry, true);
}
/** All that an entry says but its photos, in a form to compare: the ids of its times are not the same in clear, nor their order. */
const words = (c: Content): string => {
  const { times = [], first: _, ...x } = clean({ ...ageless(c), photos: [], memoryPhotos: [], timed: {}, credits: {}, rank: undefined });
  return J({ ...x, updated: '', times: times.map(sayOf).sort() });
};
const sayOf = (t: Again | Time): string => J([t.on, t.thanks, t.memory]);

/** Said by the page itself: with a code, so that it is not taken for the absence of an answer. */
const refused = (key: 'talk.lossNew' | 'garden.moveMute' | 'garden.changed', params = {}): Error =>
  Object.assign(new Error(tx(key, params)), { code: key });
/** What was said of a dream in clear, and the reactions, to come along with it: not what its owner accepted to lose. */
async function comingWith(
  g: Garden,
  d: Dream,
): Promise<{ all: Heard[]; last: string | null; reacted: string | null; chosen: string | null; closed: boolean }> {
  const { kept, messages, last, closed, reactions } = await g.incoming({ dream: d.id }),
    lost = lossAccepted(d),
    without = reactionsAccepted(d);
  // Someone else wrote or reacted since the question; or the messages they are on do not come along.
  if ((!lost && !kept) || (!without && (!reactions?.kept || (lost && lossOf(d))))) throw refused('talk.lossNew');
  return {
    all: [
      ...(lost ? [] : messages).map(m => ({ from: m.id, guest: m.guest, text: m.text, at: m.created })),
      ...(without ? [] : reactions!.all).map(r => ({
        from: r.id,
        guest: r.guest,
        text: r.emoji,
        at: r.created,
        on: r.on ?? '',
        state: `${r.created}/${r.emoji}`,
      })),
    ],
    last: lost ? lossOf(d) : (last as string | null),
    reacted: without ? lastReaction(d) : reactions!.last,
    chosen: without
      ? null
      : (reactions!.all
          .map(r => r.created)
          .sort()
          .at(-1) ?? null),
    closed,
  };
}
/**
 * The same for an entry, all read at one moment; `along` is false when its owner accepted to lose it. Back in clear (no `to`), no
 * message ever goes along: what was not accepted stops it.
 */
async function leavingWith(from: Garden, id: string, to?: Garden): Promise<Leaving & { along: boolean }> {
  const talk = await from.leaving(id);
  if (lastAccepted(id, talk)) return { ...talk, along: false };
  if (!to || !(await to.incoming({ garden: from.id, of: id })).kept) throw refused('talk.lossNew');
  if (talk.mute.length) throw refused('garden.moveMute', { n: talk.mute.length });
  return { ...talk, along: true };
}
/** For a message begun for someone else, or for nobody known: no reader is ever said so, and it is asked for whom before it goes (talk.ts). */
const NOBODY = ' ';
/**
 * What is begun on a page goes where its dream does, encrypted like the rest, after what is begun there already. `talkTo`: for
 * whom its message was. Sent without an answer there, it is not « sent » here: its place among the messages is another.
 */
function typedToo(to: string, { fields, files, base }: Kept, talkTo: string): void {
  const is = draftOf('page:' + to),
    all = { ...fields, ...Object.fromEntries(Object.entries(is?.fields ?? {}).filter(([, v]) => v)) };
  for (const k of ['talk', 'addNote', 'addStep']) {
    const [a, b] = [is?.fields[k], fields[k]];
    if (a && b && a !== b) all[k] = [a, b].join(k === 'addStep' ? ' ' : '\n\n');
  }
  if (fields.talk) Object.assign(all, { talkTo: is?.fields.talk ? NOBODY : talkTo, talkTried: '' });
  const begun = is?.base ?? base;
  if (Object.values(all).some(Boolean))
    keepSecret('page:' + to, { fields: all, files: [...(is?.files ?? []), ...files], ...(begun ? { base: begun } : {}) });
}
/** The same of an entry, whose photos have other ids there (`at`). */
function followed({ fields, files, base }: Kept, made: Dream, at: Map<string, string>): Kept {
  const same = (id: string): string => at.get(id) ?? id,
    there = (l: Photo[]): Photo[] => l.map(p => ({ ...p, id: same(p.id) }));
  return {
    fields: { ...fields, ...(fields.cPhoto ? { cPhoto: same(String(fields.cPhoto)) } : {}) },
    files,
    ...(base && {
      base: {
        ...base,
        id: made.id,
        custom: made.custom,
        photos: there(base.photos),
        memoryPhotos: there(base.memoryPhotos),
        times: base.times.map(t => ({ ...t, photos: there(t.photos) })),
      },
    }),
  };
}

/**
 * A dream goes into the garden: encrypted and saved, then read again from the server and compared, words and photos, and its
 * messages when they come along; only then is the one in clear erased, for good. Stopped anywhere, one of the two is whole, and
 * doing it again finishes it. `base`: as it was read here; `asked`: what was said of who reads it there.
 */
export const moveIn = (
  id: string,
  b: DreamInput,
  base?: Dream,
  into = ofCat(b.category!),
  asked = into && whatAsked(id, into),
): Promise<Dream> =>
  doing(into, async g => {
    const halfway = (e: unknown): Error => new Error(tx('garden.moveHalf', { why: said(e, 'garden.closed').message }));
    /** What an earlier try made, where something was written since: it stays, and the dream goes into it. */
    let keep: Entry | null = null;
    const ready = async (d: Dream) => {
      if (replaced(d, b) || (base && clash(d, b, base))) throw new Changed(d);
      const talk = await comingWith(g, d),
        from = fromDream(d);
      // Nothing of it may be cut short by what the garden makes sure of.
      const cut = (a: { source: string | null }, c?: Credit): boolean => a.source !== (c?.source ?? null);
      if (
        from.what.url !== d.url ||
        photosIn(d).some((p, n) =>
          cut(p, clean({ photos: ['x'], credits: from.shots[n].credit ? { x: from.shots[n].credit! } : {} }).credits.x),
        )
      )
        throw new Error(tx('garden.badUrl'));
      const what: Content = { ...patched(from.what, b), rank: endOf(g, id), moved: id },
        urls = new Map(photosIn(d).map(p => [p.id, p.url])),
        shots: Shot[] = [];
      for (const s of from.shots) {
        const r = await fetch(urls.get(s.is as string)!, { credentials: 'same-origin' });
        if (!r.ok) throw new Error(tx('common.serverDown'));
        shots.push({ ...s, is: new Uint8Array(await r.arrayBuffer()) });
      }
      return { talk, urls, shots, ...(await comeIn(g, what, shots, asked, undefined, keep)) };
    };
    for (let i = 1; ; i++) {
      const d = (await inClear()).find(x => x.id === id);
      // Deleted on another device: what was typed can still be kept.
      if (!d) throw keep ? halfway(new Changed(null)) : new Changed(null);
      const { talk, urls, shots, made, again } = await ready(d).catch((e: unknown) => {
        throw keep ? halfway(e) : e;
      });
      if (keep) keep = made;
      try {
        await talkTo(g, made.id, again, { dream: id }, talk.all, talk.closed, asked?.gen);
      } catch (e) {
        // Without an answer, they may be there: done again, it goes on from here.
        throw (unsure(e) && !(e instanceof Damaged)) || !(await undo(g, made)) ? halfway(e) : e;
      }
      // Whose the message being typed there is: asked while it still can be.
      const me = readDraft('talk:' + id)
        ? await api<TalkView>('GET', at(id) + '/talk').then(
            t => t.me,
            () => '',
          )
        : '';
      let gone: boolean;
      try {
        gone = await erase(d, talk.last, talk.reacted, talk.chosen);
      } catch (e) {
        throw halfway(e);
      }
      if (gone) {
        const left = readDraft('talk:' + id);
        // Never someone else's, who used this browser before. For whom it was is not known.
        if (left?.text && left.me === me) typedToo(made.id, { fields: { talk: left.text }, files: [] }, NOBODY);
        dropDraft(id);
        dropDraft('page:' + id);
        dropDraft('talk:' + id);
        // This browser kept its photos: asked for again, they are no longer there.
        for (const url of urls.values()) void fetch(url, { credentials: 'same-origin', cache: 'reload' }).catch(() => {});
        if (!isOpen(g)) throw new Unopened();
        for (const [n, s] of shots.entries()) keepPicture(g, made.content.photos[n], s.is as Bytes);
        return toDream(made, g);
      }
      // Only its discussion changed: what was made is the same dream, and only the rest is done again.
      const next = i < 3 && (await inClear()).find(x => x.id === id),
        but = (x: Dream): string => J({ ...x, unread: null, own: { ...x.own, talk: null } });
      if (next && but(next) === but(d)) {
        const no = await comingWith(g, next).then(
          () => null,
          (e: unknown) => e,
        );
        if (!no) continue;
        // What was said since cannot come along: its owner is asked again, and what was made does not stay beside it.
        throw unsure(no) || !(await undo(g, made)) ? halfway(no) : no;
      }
      // Changed on another device since it was read: what was made goes to the garden's bin, and it is done again.
      keep = (await undo(g, made)) ? null : made;
      if (i === 3) throw keep ? halfway(new Changed(d)) : new Changed(d);
    }
  });

/**
 * An entry goes from one locked category to another, each with its own key and its own guest: encrypted and saved there, read
 * again, with its messages when they come along, and only then does the first go, to the bin of the category it was in.
 */
export const moveBetween = (id: string, b: DreamInput, base?: Dream): Promise<Dream> =>
  doing(holder(id), async from => {
    const e = from.entries.get(id),
      to = ofCat(b.category!);
    if (!e || !to) throw new Changed(null);
    const is = toDream(e, from);
    if (replaced(is, b) || (base && clash(is, b, base))) throw new Changed(is);
    // Before anything is made there.
    await leavingWith(from, id, to);
    const source = { garden: from.id, of: id },
      asked = whatAsked(id, to),
      shots: Shot[] = [];
    for (const s of shotsOf(e.content)) shots.push({ ...s, is: await from.photo(s.is as string) });
    // Another one may read it there: how likely it is, is shown again only if one says so. Where it comes from, and which state of it: gone there and back, it is not taken for the one from before.
    const { made, again } = await comeIn(
      to,
      { ...patched(e.content, b), oddsShown: undefined, rank: endOf(to, id), moved: `${id}/${e.version}` },
      shots,
      asked,
      // Taken out of the bin since, it is not finishing that move: what came then stays as it is there.
      async there => {
        await to.loadTalk();
        const { messages, reactions } = to.talkOf(there),
          copies = [...messages, ...reactions].filter(m => m.how === 1);
        if (!copies.length) return true;
        const { touched } = await to.incoming(source);
        return !!touched && copies.every(m => m.created >= touched);
      },
    );
    try {
      for (let i = 1; ; i++) {
        const { messages, reactions, along, last, closed } = await leavingWith(from, id, to);
        await talkTo(to, made.id, again || i > 1, source, along ? [...messages, ...reactions] : [], closed, asked?.gen);
        try {
          await from.remove(id, e.version, last);
          break;
        } catch (x) {
          // Something was said meanwhile: it comes along too, or its owner is asked.
          if (i === 3 || (x as { code?: string }).code !== 'garden.talkNew') throw x;
        }
      }
    } catch (x) {
      // Without an answer, it may be in the bin already.
      if (unsure(x) && !(x instanceof Conflict)) await from.load();
      if (!from.bin.has(id)) {
        // Changed since on another device, or not removed: it stays where it was, once.
        const gone = await undo(to, made),
          why = x instanceof Conflict ? new Changed(x.theirs && toDream(x.theirs, from)) : x;
        throw gone ? why : new Error(tx('garden.moveTwice', { why: said(why, 'garden.closed').message }));
      }
    }
    if (!isOpen(to)) throw new Unopened();
    const left = draftOf('page:' + id),
      who = (g: Garden): string => (ring()!.sure(g.id) && ring()!.guests.get(g.id)?.member) || '';
    if (left) {
      const at = new Map(shots.map((_, n) => [e.content.photos[n], made.content.photos[n]]));
      // The same person of a group reads both: it is still for them.
      typedToo(
        made.id,
        followed(left, toDream(made, to), at),
        (who(to) && who(to) === who(from) && String(left.fields.talkTo || '')) || NOBODY,
      );
    }
    dropSecret('page:' + id);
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
 * garden's bin, with its messages: they never become readable. Stopped before, what was made in clear is erased.
 */
export const moveOut = (id: string, b: DreamInput, base?: Dream): Promise<Dream> =>
  doing(holder(id), async g => {
    const e = g.entries.get(id);
    if (!e) throw new Changed(null);
    const was = toDream(e, g);
    if (replaced(was, b) || (base && clash(was, b, base))) throw new Changed(was);
    const { last } = await leavingWith(g, id),
      // Every field, so that all of it is as the server will keep it.
      c = {
        ...patched(e.content, { ...was, times: undefined, category: undefined, custom: null, ...b }),
        oddsShown: undefined,
        times: (e.content.times ?? []).map(t => ({ id: t.id, on: t.on, thanks: null, memory: null, ...says(t) })),
      },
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
      doneOn: c.doneOn ?? (c.status === 'done' || c.times.length ? today() : null),
      thanks: c.thanks,
      memory: c.memory,
      // One that never said when, from a backup say, has to say something.
      times: c.times.map(({ on, thanks, memory }) => ({ on: on || today(), thanks, memory })),
      again: !!c.again,
      odds: c.odds ?? null,
      steps: c.steps,
      audience: 'private',
      created: c.created,
      notes,
    };
    /** Whether a dream in clear says all that this one does; its photos are counted apart. */
    const isIt = (is: Dream): boolean =>
      is.own?.audience === 'private' &&
      words({ ...fromDream(is).what, notes: [] }) ===
        words({
          ...c,
          notes: [],
          created: is.created,
          doneOn: body.doneOn!,
          times: c.times.map(t => ({ ...t, on: t.on || today() })),
          origin: undefined,
          moved: undefined,
        }) &&
      J(is.own.notes.map(n => n.text).sort()) === J(notes.map(n => n.text).sort());
    /** Which time of a dream in clear each of this one's is, by its id here: two that say the same are taken in order. */
    const timesIn = (is: Dream): Map<string, string> => {
      const left = others(is),
        at = new Map<string, string>();
      for (const t of c.times) {
        const n = left.findIndex(x => sayOf(x) === sayOf({ ...t, on: t.on || today() }));
        if (n >= 0) at.set(t.id, left.splice(n, 1)[0].id);
      }
      return at;
    };
    /** Whether the photos of a dream in clear are the first ones of this entry, byte for byte. */
    const within = async (is: Dream): Promise<boolean> => {
      const at = timesIn(is);
      for (const [there, memory, time] of [
        [is.photos, false, undefined],
        [is.memoryPhotos, true, undefined],
        ...others(is).map(t => [t.photos, true, t.id] as const),
      ] as const) {
        const here = photos.filter(p => !!p.shot.memory === memory && (p.shot.time && at.get(p.shot.time)) === time);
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
          d => !before.has(d.id) && (!b.category || (d.custom?.id ?? d.category) === b.category) && !photosIn(d).length && isIt(d),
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
      // What was begun there has no page any more, as its owner was told.
      dropSecret('page:' + id);
      return d;
    };
    const places = timesIn(d);
    try {
      for (const { blob, shot } of photos) {
        const kind: PhotoKind = shot.memory ? 'memory' : 'dream',
          time = shot.time && places.get(shot.time);
        if (shot.time && !time) throw new Error(tx('garden.outFailed'));
        d = await upload<Dream>(`${at(d.id)}/photo/${kind}${time ? '?time=' + encodeURIComponent(time) : ''}`, blob);
        const p = (time ? d.times.find(t => t.id === time)!.photos : shot.memory ? d.memoryPhotos : d.photos).at(-1)!;
        if (shot.credit) d = await api<Dream>('PUT', `${at(d.id)}/photos/${encodeURIComponent(p.id)}`, shot.credit);
      }
      const is = (await inClear()).find(x => x.id === d.id);
      const whole = is && isIt(is) && photosIn(is).length === photos.length;
      if (!whole) throw new Error(tx('garden.outFailed'));
      d = is!;
      removing = true;
      await g.remove(id, e.version, last);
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
