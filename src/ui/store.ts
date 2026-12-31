// The lists: mine, mine as someone sees it, one shared with me, one behind a secret link, a garden opened to me. All are
// drawn by the same views; only mine has buttons that change something. What is done with a dream of my garden goes to
// garden/source.ts, which encrypts it: nothing here sends it as it is.
import type { Dream, DreamInput, GuestView, ListView, NoteReaders, ShareGroup, Step, Time, TimeInput } from '../../shared/api.ts';
import { GUEST, isCategory, isLocked, sinceRank, stepsInOrder, yearless, type PhotoKind, type PlaceInput } from '../../shared/dream.ts';
import { api, refused, upload, writes, type ApiError } from './api.ts';
import { tx } from './lang.ts';
import { catOf, closedError, fresh, holder, mine, ofCat, old, readingAgain, theirs, whoOf } from './garden/open.ts';
import { learn, seenBy } from './garden/seen-by.ts';
import * as garden from './garden/source.ts';

/** `of`: on « See as… », the locked category of mine that is looked at: for that person, a page of its own (asOf). */
export type Place =
  { kind: 'mine' } | { kind: 'list' | 'link'; id: string } | { kind: 'as'; id: string; of?: string } | { kind: 'garden'; id: string };
export const MINE = { kind: 'mine' } as const satisfies Place;
const PARAM = { as: 'as', list: 'l', link: 's', garden: 'g' } as const;

/** The list a hash names (#as=…, #l=…, #s=…, #g=…, else mine). */
export function placeOf(q: URLSearchParams): Place {
  for (const kind of ['as', 'list', 'link', 'garden'] as const) {
    const id = q.get(PARAM[kind]);
    if (id) return { kind, id };
  }
  return MINE;
}
/** The address of a list, or of something in it: href(place, 'd', id); 'all': all of its dreams on one page. */
export function href(p: Place, key?: 'd' | 'c' | 'all', value = ''): string {
  const parts = [
    ...(p.kind === 'mine' ? [] : [PARAM[p.kind] + '=' + encodeURIComponent(p.id)]),
    ...(key ? [key === 'all' ? key : key + '=' + encodeURIComponent(value)] : []),
  ];
  return '#' + parts.join('&');
}

/** « See as… » someone: whoever has the secret link never reads anything of a garden. */
export const asSomeone = (p: Place): p is Place & { kind: 'as' } => p.kind === 'as' && p.id !== 'link';
/** The place, on « See as… », of a category or a dream: within the locked category it is, or is in, while mine are open. */
export function asOf(p: Place, { category, dream }: { category?: string; dream?: string }): Place {
  if (!asSomeone(p) || !mine()) return p;
  const g = dream ? holder(dream) : isLocked(category) ? ofCat(category!) : undefined;
  return g?.owner ? { ...p, of: catOf(g) } : p;
}
/** That category as its guest reads it; null when it is closed, or not open to this person. `list`: mine, as they see it. */
function asTheirs(p: Place & { kind: 'as' }, list: ListView): ListView | null {
  const g = seenBy(p.id)?.open.find(x => catOf(x) === p.of);
  return g ? garden.guestList(g, list.name) : null;
}

/** How long a list read is used again as is: moving from page to page is instant, and another device's changes come soon. */
const FRESH = 20_000;
let kept: { path: string; at: number; list: ListView; asked: number } | null = null;
/** The one being read. Forgotten meanwhile, its answer is not kept. */
let asking: { path: string; at: number; list: Promise<ListView> } | null = null;
/** How long its answer is waited for by whoever asks for the same; then it is asked again. And how long at most, in ms. */
const SOON = 5000;
const LONGEST = 30_000;
let groups: Promise<ShareGroup[]> | null = null;
/** Whether I have a garden, as my list last said. */
let owns: { at: number; garden: NonNullable<ListView['own']>['garden'] } | null = null;
export const forgetList = (): void => {
  kept = asking = groups = owns = null;
};
const past = (): boolean => !!kept && Date.now() - kept.at > FRESH;
/** Whether what is shown was read a while ago; a garden opened to me is read without any list. */
export const stale = (): boolean => past() || old();

const pathOf = (p: Exclude<Place, { kind: 'garden' }>): string => {
  const id = p.kind === 'mine' ? '' : encodeURIComponent(p.id);
  return { mine: '/list', as: '/list/as/' + id, list: '/shared/' + id, link: '/link/' + id }[p.kind];
};
/** A list as the server has it: without anything of a garden, open or not. */
export async function load(p: Exclude<Place, { kind: 'garden' }>): Promise<ListView> {
  const path = pathOf(p);
  if (kept?.path === path && !past()) return kept.list;
  if (asking?.path === path && Date.now() - asking.at < SOON) return asking.list;
  // Whom it is shared with may have changed with it, on another device or by a guest who accepted.
  if (p.kind === 'mine') groups = null;
  const mine: { path: string; at: number; list: Promise<ListView> } = {
    path,
    at: Date.now(),
    list: ask(path, () => asking === mine).finally(() => {
      if (asking === mine) asking = null;
    }),
  };
  asking = mine;
  return mine.list;
}
/** `wanted`: whether its answer is still to be kept. */
async function ask(path: string, wanted: () => boolean): Promise<ListView> {
  const asked = Date.now();
  for (let i = 0; ; i++) {
    const { over } = writes;
    let list: ListView;
    try {
      list = await api<ListView>('GET', path, undefined, { signal: AbortSignal.timeout(LONGEST) });
      // Cut on its way, it reads as nothing.
      if (!Array.isArray(list.dreams)) throw new Error(tx('common.serverDown'));
    } catch (e) {
      if ((e as Error).name === 'TimeoutError') throw new Error(tx('common.serverDown'));
      // No longer shared, or signed out: nothing is shown from the one before.
      if (wanted() && kept?.path === path && refused(e)) kept = null;
      throw e;
    }
    // Something was changed from here meanwhile: this may be from before, and it is not put over what the change gave.
    if (over !== writes.over && i < 3 && wanted()) continue;
    if (list.own) owns = { at: Date.now(), garden: list.own.garden };
    if (wanted()) kept = { path, at: over === writes.over ? Date.now() : 0, list, asked };
    return list;
  }
}
/** How long the list of someone else may be shown from what was read, while it is read again. */
const SHORTLY = 300_000;
/**
 * What « See as… » is to know of my garden besides that list. Open: whom each category is open to now. Closed: whether there is
 * one to speak of, which my own list says; asked for as it always is, when it is no longer fresh. After `see`, whose list it is about.
 */
export async function aboutGarden(p: Place): Promise<void> {
  if (!asSomeone(p)) return;
  await fresh();
  if (mine()) {
    const path = pathOf(p);
    await learn(p.id, asking?.path === path ? asking.at : kept?.path === path ? kept.asked : Date.now());
  } else if (!owns || Date.now() - owns.at > FRESH) await ask('/list', () => false).catch(() => {});
}
/**
 * Whether I have a garden, closed, that may be spoken of: hidden, nothing says that there is one. What was fresh enough not to be
 * asked again (aboutGarden) still is once the page is there: that takes LONGEST at most.
 */
export const closedGarden = (): boolean => !mine() && !!owns?.garden && !owns.garden.hidden && Date.now() - owns.at <= FRESH + LONGEST;
/** A list as it was last read, however long ago, to show at once what is then read again (behind); null when there is none. */
export function already(p: Place): ListView | null {
  if (p.kind === 'garden') {
    const g = theirs(p.id);
    return g && garden.guestList(g, whoOf(g));
  }
  if (kept?.path !== pathOf(p)) return null;
  if (p.kind === 'mine') return garden.withGarden(kept.list);
  if (Date.now() - kept.at >= SHORTLY) return null;
  return p.kind === 'as' && p.of ? asTheirs(p, kept.list) : kept.list;
}
/** Waits for the list of this place that is being read, if one is, whatever comes of it. */
export async function arriving(p: Place): Promise<void> {
  if (p.kind !== 'garden' && asking?.path === pathOf(p)) await asking.list.catch(() => {});
  // What waited for it before has its turn first.
  await new Promise(r => setTimeout(r));
}
/** Reads again what `already` gave: false when it had just been read. */
export async function behind(p: Place): Promise<boolean> {
  const garden = readingAgain();
  if (!stale() && !asking && !garden) return false;
  await Promise.all([see(p), garden]);
  return true;
}
/** A list as it is shown: mine has my garden among its categories, and its dreams while it is open. */
export async function see(p: Place): Promise<ListView> {
  if (p.kind === 'garden') {
    await fresh();
    const g = theirs(p.id);
    if (!g) throw closedError();
    return garden.guestList(g, whoOf(g));
  }
  if (p.kind === 'as' && p.of) {
    const [l] = await Promise.all([load(p), aboutGarden(p)]);
    return asTheirs(p, l) ?? l;
  }
  if (p.kind !== 'mine') return load(p);
  const [list] = await Promise.all([load(p), fresh()]);
  void garden.followBirth();
  return garden.withGarden(list);
}
/** My groups, to share with, then those I invited by an address, as if they were one more; asked again with my list. */
export const shareGroups = (): Promise<ShareGroup[]> => {
  groups ??= Promise.all([api<ShareGroup[]>('GET', '/share-options'), api<GuestView[]>('GET', '/guests')]).then(
    ([l, members]) => [...l, { id: GUEST, name: tx('whom.guests'), families: [], members }],
    e => {
      groups = null;
      throw e;
    },
  );
  return groups;
};

/** Puts a dream just changed in the list kept, so that the next page shows it. */
function put(d: Dream): Dream {
  if (kept?.path !== '/list') return d;
  const at = kept.list.dreams.findIndex(x => x.id === d.id);
  // A new dream, or a « since when » changed: the server sorts, at the next read.
  // One in a category made on another device: the list is read again, with it.
  const elsewhere = d.custom && !kept.list.categories.some(c => c.id === d.custom!.id);
  if (at < 0 || elsewhere) kept = null;
  else {
    // Meanwhile it is good enough to go to the next one.
    if (sinceRank(kept.list.dreams[at].since) !== sinceRank(d.since)) kept.at = 0;
    kept.list.dreams[at] = d;
  }
  return d;
}
/** The discussion of a dream was read: its tile no longer says otherwise. */
export function seenTalk(id: string): void {
  delete kept?.list.dreams.find(d => d.id === id)?.unread;
}
const at = (id: string): string => '/dreams/' + encodeURIComponent(id);
/** Something moved between the list and the garden: the list is read again, even when it stopped on the way. */
const moving = async (d: Promise<Dream>): Promise<Dream> => {
  try {
    return await d;
  } finally {
    kept = null;
  }
};
export const create = async (b: DreamInput): Promise<Dream> =>
  isLocked(b.category) ? garden.create(b) : put(await api<Dream>('POST', '/dreams', b));
const J = JSON.stringify;
/** What a dream says of a field that is changed. */
const saidOf = (d: Dream, k: string): unknown =>
  k === 'category'
    ? (d.custom?.id ?? d.category)
    : ((k === 'shares' || k === 'odds' || k === 'oddsShown' || k === 'audience' ? d.own![k] : d[k as keyof Dream]) ?? null);
/**
 * Asks for a change that the server refuses when another device changed the same thing since `base` was read. `same`: whether what
 * is there now still says what `base` did: something else was changed at the same moment, and it is asked again from there.
 */
async function careful(id: string, base: Dream, ask: (base: Dream) => Promise<Dream>, same: (now: Dream) => boolean): Promise<Dream> {
  for (let from = base, i = 0; ; i++)
    try {
      return put(await ask(from));
    } catch (e) {
      const { status, code } = e as ApiError;
      if (code !== 'dream.changed' && !(status === 404 && code === 'dream.notFound')) throw e;
      kept = null;
      const now = (await load(MINE)).dreams.find(x => x.id === id) ?? null;
      if (!now || i === 3 || !same(now)) throw new garden.Changed(now);
      from = now;
    }
}
/**
 * Changes a dream, which moves into a locked category, out of it or to another when its category says so: its id is then another. `base`: as it
 * was read here; another change made to the same thing since is then refused (garden/source.ts, Changed).
 */
export const update = async (id: string, b: DreamInput, base?: Dream): Promise<Dream> => {
  if (garden.isEntry(id)) {
    const { category, ...more } = b;
    if (!category || category === garden.categoryOf(id)) return garden.update(id, more, base);
    return moving(isLocked(category) ? garden.moveBetween(id, b, base) : garden.moveOut(id, b, base));
  }
  if (isLocked(b.category)) return moving(garden.moveIn(id, b, base));
  // One of the app's is a choice here, even the one that a category of my own goes by.
  const c = { ...b, ...(isCategory(b.category) ? { custom: null } : {}), ...(b.dueOn === undefined ? {} : { ages: true }) };
  if (!base) return put(await api<Dream>('PUT', at(id), c));
  const keys = Object.keys(b).filter(k => k !== 'first'),
    // Who sees it is never changed over anything that this page has not read.
    was = (d: Dream): object => ({
      ...Object.fromEntries(keys.filter(k => k !== 'shares').map(k => [k, saidOf(d, k)])),
      ...(b.audience ? { updated: d.own!.updated } : {}),
    });
  return careful(
    id,
    base,
    d => api<Dream>('PUT', at(id), { ...c, was: was(d) }),
    now =>
      (b.first === undefined || b.first === now.first) && keys.every(k => J(yearless(saidOf(now, k))) === J(yearless(saidOf(base, k)))),
  );
};
/** Changes the steps of a dream: those it has now, whatever another device did to them since. */
export async function changeSteps(d: Dream, make: (steps: Step[]) => Step[]): Promise<Dream> {
  if (garden.isEntry(d.id)) return garden.changeSteps(d.id, make);
  for (let from = d, i = 0; ; i++)
    try {
      return await update(d.id, { steps: make(from.steps) }, from);
    } catch (e) {
      if (!(e instanceof garden.Changed) || !e.theirs || i === 3) throw e;
      from = e.theirs;
    }
}
/** Puts them in this order, those there are now, on this device or another. */
export const sortSteps = async (id: string, order: Step[]): Promise<Dream> =>
  garden.isEntry(id) ? garden.changeSteps(id, l => stepsInOrder(l, order)) : put(await api<Dream>('PUT', at(id) + '/steps', { order }));
/** Puts it beside another dream of its category, among my priorities; gives its new place. */
export const place = async (id: string, where: PlaceInput): Promise<string> => {
  if (garden.isEntry(id)) return garden.place(id, where);
  const { rank } = await api<{ rank: string }>('PUT', at(id) + '/place', where),
    d = kept?.path === '/list' && kept.list.dreams.find(x => x.id === id);
  if (d) d.own!.rank = rank;
  return rank;
};
export const addNote = async (id: string, text: string, who: NoteReaders): Promise<Dream> =>
  garden.isEntry(id) ? garden.addNote(id, text) : put(await api<Dream>('POST', at(id) + '/notes', { text, ...who }));
/** Keeps a note for oneself alone, or lets those shares read it. */
export const keepNote = async (id: string, note: string, who: NoteReaders): Promise<Dream> =>
  put(await api<Dream>('PUT', `${at(id)}/notes/${encodeURIComponent(note)}`, who));
/** Changes the words of a note. `was`: as they were read here. */
export async function editNote(d: Dream, note: string, text: string, was: string): Promise<Dream> {
  if (garden.isEntry(d.id)) return garden.editNote(d.id, note, text, was);
  return careful(
    d.id,
    d,
    () => api<Dream>('PUT', `${at(d.id)}/notes/${encodeURIComponent(note)}`, { text, was }),
    now => now.own!.notes.some(n => n.id === note && n.text === was),
  );
}
export const removeNote = async (id: string, note: string): Promise<Dream> =>
  garden.isEntry(id) ? garden.removeNote(id, note) : put(await api<Dream>('DELETE', `${at(id)}/notes/${encodeURIComponent(note)}`));
const timeAt = (id: string, time: string): string => `${at(id)}/times/${encodeURIComponent(time)}`;
/** It came true again. */
export const addTime = async (id: string, t: TimeInput): Promise<Dream> =>
  garden.isEntry(id) ? garden.addTime(id, t) : put(await api<Dream>('POST', at(id) + '/times', t));
/** Changes what `t` says of one time. `was`: as it was read here; changed since, it is refused (garden/source.ts, Changed). */
export async function saveTime(d: Dream, time: string, t: TimeInput, was: Time): Promise<Dream> {
  if (garden.isEntry(d.id)) return garden.saveTime(d.id, time, t, was);
  const keys = Object.keys(t) as ('on' | 'thanks' | 'memory')[],
    told = Object.fromEntries(keys.map(k => [k, was[k]]));
  return careful(
    d.id,
    d,
    () => api<Dream>('PUT', timeAt(d.id, time), { ...t, was: told }),
    now => now.times.some(x => x.id === time && keys.every(k => x[k] === was[k])),
  );
}
export const dropTime = async (id: string, time: string): Promise<Dream> =>
  garden.isEntry(id) ? garden.dropTime(id, time) : put(await api<Dream>('DELETE', timeAt(id, time)));
/** `time`: which one a memory's photo is of. */
export const setPhoto = async (id: string, kind: PhotoKind, b: Blob, time?: string): Promise<Dream> =>
  garden.isEntry(id)
    ? garden.setPhoto(id, kind, b, time)
    : put(await upload<Dream>(`${at(id)}/photo/${kind}${time ? '?time=' + encodeURIComponent(time) : ''}`, b));
const photoAt = (id: string, photo: string): string => `${at(id)}/photos/${encodeURIComponent(photo)}`;
export const dropPhoto = async (id: string, photo: string): Promise<Dream> =>
  garden.isEntry(id) ? garden.dropPhoto(id, photo) : put(await api<Dream>('DELETE', photoAt(id, photo)));
export const creditPhoto = async (id: string, photo: string, c: { author: string; license: string; source: string }): Promise<Dream> =>
  garden.isEntry(id) ? garden.creditPhoto(id, photo, c) : put(await api<Dream>('PUT', photoAt(id, photo), c));
export const sortPhotos = async (id: string, order: string[]): Promise<Dream> =>
  garden.isEntry(id) ? garden.sortPhotos(id, order) : put(await api<Dream>('PUT', at(id) + '/photos', { order }));
export async function remove(id: string): Promise<void> {
  if (garden.isEntry(id)) return garden.remove(id);
  await api('DELETE', at(id));
  if (kept?.path === '/list') kept = { ...kept, at: 0, list: { ...kept.list, dreams: kept.list.dreams.filter(d => d.id !== id) } };
  else kept = null;
}
export async function restore(id: string): Promise<void> {
  if (garden.isEntry(id)) return garden.restore(id);
  await api('POST', at(id) + '/restore', {});
  kept = null;
}
