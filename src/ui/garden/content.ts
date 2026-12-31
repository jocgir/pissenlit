// What an entry of the garden holds: a dream, as any other. It is encrypted as a whole (vault.ts). An entry from before it
// held all of this is read as it is, with nothing in what it lacks. Any new field: raise GARDEN.format, so that a page left
// open since before does not save an entry without it.
import type { Note, Step, Time } from '../../../shared/api.ts';
import {
  FIRST,
  isWhen,
  LIMITS,
  readOdds,
  readDue,
  readSince,
  STATUSES,
  toCome,
  UNKNOWN,
  yearless,
  type Due,
  type Odds,
  type Since,
  type Status,
} from '../../../shared/dream.ts';
import { safeUrl } from '../../../shared/text.ts';
import type { Bytes } from './crypto.ts';

export interface Credit {
  author: string | null;
  license: string | null;
  source: string | null;
}
/** One of the times it came true, but the first; its photos are said apart. */
export type Again = Omit<Time, 'photos'>;
export interface Content {
  title: string;
  /** Why this dream. */
  text: string;
  since: Since;
  status: Status;
  url: string | null;
  due: string | null;
  dueOn: Due | null;
  doneOn: string | null;
  thanks: string | null;
  memory: string | null;
  /** The other times it came true, as they were added. The first one is the three above, `first` being its id once another took its place. */
  times?: Again[];
  first?: string;
  /** Only when true: see Dream.again. */
  again?: boolean;
  steps: Step[];
  /** The journal: under a key of its owner's, within the entry. A guest gets none of it. */
  notes: Note[];
  /** The ids of all its photos, in order: those of the dream, then those of the times it came true. */
  photos: string[];
  /** Which of them are of those times. */
  memoryPhotos: string[];
  /** Which time, by the photo's id; those that are not there are of the first. */
  timed?: Record<string, string>;
  /** Whose photo it is, by the photo's id. */
  credits: Record<string, Credit>;
  created: string;
  updated: string;
  /** How likely it is, and its place among my priorities (rankOf): like the journal, a guest gets none of it, unless `oddsShown`. */
  odds?: Odds;
  /** Only when true: those who see the dream read how likely it is. */
  oddsShown?: boolean;
  rank?: string;
  /** For one brought back from a backup: where it comes from, so that it comes back once. */
  origin?: string;
  /** For one that was a dream in clear: which one, so that it is moved once. */
  moved?: string;
}
/** What is given to save an entry: its photos are apart. */
export type Words = Pick<Content, 'title'> & Partial<Omit<Content, 'photos' | 'memoryPhotos' | 'timed' | 'credits' | 'updated'>>;
/** A photo of an entry being saved. `is`: the id of one it has already, or a new one. */
export interface Shot {
  is: string | Bytes;
  memory?: boolean;
  /** Of a memory: the time it is of, unless it is the first. */
  time?: string;
  credit?: Credit;
}
export type PhotoItem = string | Bytes | Shot;
export const asShot = (p: PhotoItem): Shot => (typeof p === 'string' || p instanceof Uint8Array ? { is: p } : p);

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const orNull = (v: unknown): string | null => text(v) || null;
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strings = (v: unknown): string[] => list(v).filter(p => typeof p === 'string');
/** One made sure of before is longer than what was typed, once its accents are encoded: it is not cut again. */
const address = (v: unknown): string | null => safeUrl(v, 10 * LIMITS.url);
/** The most a place takes, which only grows when it is put again and again in the same gap. */
const RANK = 200;
/** An entry as it was decrypted, made sure of: a backup may come from someone else. */
export function clean(x: Partial<Content>): Content {
  const photos = strings(x.photos),
    memory = new Set(strings(x.memoryPhotos)),
    credits: Content['credits'] = {},
    ids = new Set<string>([text(x.first) || FIRST]),
    times = list(x.times).flatMap((t): Again[] => {
      const { id, on, thanks, memory: said } = (t ?? {}) as Partial<Again>;
      if (!text(id) || ids.has(id!)) return [];
      ids.add(id!);
      return [{ id: id!, on: isWhen(on) ? on : '', thanks: orNull(thanks), memory: orNull(said) }];
    }),
    // One of a time that is not there is of the first: it is not lost.
    timed = Object.fromEntries(
      photos.flatMap(p => {
        const t = memory.has(p) && Object.hasOwn(x.timed ?? {}, p) ? x.timed![p] : '';
        return times.some(y => y.id === t) ? [[p, t]] : [];
      }),
    );
  for (const id of photos) {
    const c = Object.hasOwn(x.credits ?? {}, id) ? x.credits![id] : null,
      credit = { author: orNull(c?.author), license: orNull(c?.license), source: address(c?.source) };
    if (credit.author || credit.license || credit.source) credits[id] = credit;
  }
  return {
    title: text(x.title),
    text: text(x.text),
    since: readSince(x.since) ?? UNKNOWN,
    status: STATUSES.includes(x.status as Status) ? (x.status as Status) : 'someday',
    url: address(x.url),
    due: orNull(x.due),
    dueOn: readDue(x.dueOn),
    doneOn: isWhen(x.doneOn) ? x.doneOn : null,
    thanks: orNull(x.thanks),
    memory: orNull(x.memory),
    // Nothing more is written when there is only one: the longest entry from before still fits.
    ...(times.length ? { times } : {}),
    ...(text(x.first) && x.first !== FIRST ? { first: x.first } : {}),
    ...(x.again === true ? { again: true } : {}),
    steps: list(x.steps).flatMap(s => {
      const t = text((s as Step | null)?.text);
      return t ? [{ text: t, done: (s as Step).done === true }] : [];
    }),
    notes: list(x.notes).flatMap(n => {
      const { id, text: t, created } = (n ?? {}) as Partial<Note>;
      return text(t) ? [{ id: text(id), text: text(t), created: text(created) }] : [];
    }),
    photos: [...photos.filter(p => !memory.has(p)), ...photos.filter(p => memory.has(p))],
    memoryPhotos: photos.filter(p => memory.has(p)),
    ...(Object.keys(timed).length ? { timed } : {}),
    credits,
    created: text(x.created),
    updated: text(x.updated),
    ...(readOdds(x.odds) ? { odds: readOdds(x.odds)!, ...(x.oddsShown === true ? { oddsShown: true } : {}) } : {}),
    ...(text(x.rank) ? { rank: text(x.rank).slice(0, RANK) } : {}),
    ...(x.origin ? { origin: text(x.origin) } : {}),
    ...(x.moved ? { moved: text(x.moved) } : {}),
  };
}
/** Without the years worked out from an age: they follow the date of birth, and are nobody's words. */
export function ageless(c: Content): Content {
  return { ...c, since: yearless(c.since), dueOn: yearless(c.dueOn) };
}
export const same = (a: Content, b: Content): boolean =>
  JSON.stringify({ ...clean(a), updated: '' }) === JSON.stringify({ ...clean(b), updated: '' });
/** Without its place, nor whether it shows how likely it is: neither is something it says. */
export const unplaced = (c: Content): Content => ({ ...c, rank: undefined, oddsShown: undefined });
/** How likely it is, for a guest: only when its owner shows it, and it is still to come. */
export const toldOf = (c: Content): Odds | undefined => (c.oddsShown && toCome(c) ? c.odds : undefined);
/** What a guest reads of it: they are sent the rest encrypted by a key that they do not have (vault.ts, openEntries). */
export const forGuest = (c: Content): Content =>
  clean({ ...c, notes: [], origin: undefined, moved: undefined, rank: undefined, odds: toldOf(c) });
/** Whether a guest reads the same thing in both: only what is said to the owner alone differs, at most. */
export const alike = (a: Content, b: Content): boolean => same({ ...unplaced(a), odds: toldOf(a) }, { ...unplaced(b), odds: toldOf(b) });
/** An entry's photos, to save it again with them. */
export const shotsOf = (c: Content): Shot[] =>
  c.photos.map(is => ({
    is,
    memory: c.memoryPhotos.includes(is),
    ...(c.timed?.[is] ? { time: c.timed[is] } : {}),
    ...(c.credits[is] ? { credit: c.credits[is] } : {}),
  }));
/** An entry with these photos, once each has its id. */
export function withPhotos(what: Words, photos: (Omit<Shot, 'is'> & { id: string })[], updated: string): Content {
  return clean({
    ...what,
    photos: photos.map(p => p.id),
    memoryPhotos: photos.filter(p => p.memory).map(p => p.id),
    timed: Object.fromEntries(photos.flatMap(p => (p.time ? [[p.id, p.time]] : []))),
    credits: Object.fromEntries(photos.flatMap(p => (p.credit ? [[p.id, p.credit]] : []))),
    updated,
  });
}
