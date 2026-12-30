// What an entry of the garden holds: a dream, as any other. It is encrypted as a whole (vault.ts). An entry from before it
// held all of this is read as it is, with nothing in what it lacks. Any new field: raise GARDEN.format, so that a page left
// open since before does not save an entry without it.
import type { Note, Step } from '../../../shared/api.ts';
import { isDay, LIMITS, readDue, readSince, STATUSES, UNKNOWN, type Due, type Since, type Status } from '../../../shared/dream.ts';
import { safeUrl } from '../../../shared/text.ts';
import type { Bytes } from './crypto.ts';

export interface Credit {
  author: string | null;
  license: string | null;
  source: string | null;
}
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
  steps: Step[];
  /** The journal: under a key of its owner's, within the entry. A guest gets none of it. */
  notes: Note[];
  /** The ids of all its photos, in order: those of the dream, then those of the day it came true. */
  photos: string[];
  /** Which of them are of that day. */
  memoryPhotos: string[];
  /** Whose photo it is, by the photo's id. */
  credits: Record<string, Credit>;
  created: string;
  updated: string;
  /** For one brought back from a backup: where it comes from, so that it comes back once. */
  origin?: string;
  /** For one that was a dream in clear: which one, so that it is moved once. */
  moved?: string;
}
/** What is given to save an entry: its photos are apart. */
export type Words = Pick<Content, 'title'> & Partial<Omit<Content, 'photos' | 'memoryPhotos' | 'credits' | 'updated'>>;
/** A photo of an entry being saved. `is`: the id of one it has already, or a new one. */
export interface Shot {
  is: string | Bytes;
  memory?: boolean;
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
/** An entry as it was decrypted, made sure of: a backup may come from someone else. */
export function clean(x: Partial<Content>): Content {
  const photos = strings(x.photos),
    memory = new Set(strings(x.memoryPhotos)),
    credits: Content['credits'] = {};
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
    doneOn: isDay(x.doneOn) ? x.doneOn : null,
    thanks: orNull(x.thanks),
    memory: orNull(x.memory),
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
    credits,
    created: text(x.created),
    updated: text(x.updated),
    ...(x.origin ? { origin: text(x.origin) } : {}),
    ...(x.moved ? { moved: text(x.moved) } : {}),
  };
}
/** Without the years worked out from an age: they follow the date of birth, and are nobody's words. */
export function ageless(c: Content): Content {
  const bare = <T extends Since | Due | null>(x: T): T => (x?.kind === 'age' ? { ...x, at: null } : x);
  return { ...c, since: bare(c.since), dueOn: bare(c.dueOn) };
}
export const same = (a: Content, b: Content): boolean =>
  JSON.stringify({ ...clean(a), updated: '' }) === JSON.stringify({ ...clean(b), updated: '' });
/** An entry's photos, to save it again with them. */
export const shotsOf = (c: Content): Shot[] =>
  c.photos.map(is => ({ is, memory: c.memoryPhotos.includes(is), ...(c.credits[is] ? { credit: c.credits[is] } : {}) }));
/** An entry with these photos, once each has its id. */
export function withPhotos(what: Words, photos: (Omit<Shot, 'is'> & { id: string })[], updated: string): Content {
  return clean({
    ...what,
    photos: photos.map(p => p.id),
    memoryPhotos: photos.filter(p => p.memory).map(p => p.id),
    credits: Object.fromEntries(photos.flatMap(p => (p.credit ? [[p.id, p.credit]] : []))),
    updated,
  });
}
