// The messages of a locked category's discussions, encrypted and opened. Nothing here touches the page.
//
// A reaction is a message too: its text is an emoji, and `on`, encrypted with it, says what it is on. The server is not told. A
// page that does not know `on` shows the emoji as a message: nothing is unreadable, nothing is lost.
//
// Each is encrypted by the data key, bound to its category, data key, dream, id, author (the owner or the guest), to the data
// key it was first written under, and to how it came here. Moved, given to someone else or taken for another, it does not open.
//
// What that does not prove: both people hold the data key, and the server alone tells whose token wrote a message. With its
// help, either could pass one off as the other's. And the owner's page encrypts every message again when the data key changes,
// and those it copies: alone, an owner can change what a guest is shown to have said. A guest cannot do that to the owner.
// The server can hide a message, change their order, or give back an erased one until the data key changes.
import { LIMITS } from '../../../shared/dream.ts';
import { isGardenId, type SealedMessage } from '../../../shared/garden.ts';
import { isReaction } from '../../../shared/reactions.ts';
import { b64, sealJson, unb64, Unopened, unsealJson, type Bytes, type Place } from './crypto.ts';

/** What of a message is bound to it, without being hidden. */
export type Bound = Pick<SealedMessage, 'id' | 'entry' | 'guest' | 'since' | 'how'>;
export interface Words {
  text: string;
  /** When it was first written, by its author's clock. */
  at: string;
  /** Of a reaction: the message it is on, '' for the dream; absent from a message. */
  on?: string;
}
export interface Said extends Bound, Words {
  /** Their order; `at` is only what a clock said. */
  pos: number;
  /** When it came to the server, by its clock. */
  created: string;
}
/** A message to copy: with a dream that moves, or from a backup. `from`: its id there. */
export interface Heard extends Words {
  from: string;
  guest: 0 | 1;
  /** Which state of it: a readable reaction keeps its id when another emoji is chosen. */
  state?: string;
}
/** The discussion of an entry at one moment, to go elsewhere with it. */
export interface Leaving {
  messages: Heard[];
  /** `on`: the message's id there. */
  reactions: Heard[];
  /** The ids of those that do not open: they cannot be copied. */
  mute: string[];
  /** The pos of the last one of either; 0 for none. Something said later is after it. */
  last: number;
  closed: boolean;
}
/** Someone is invited where there are messages, and the owner was not told that they will read them. */
export class Untold extends Error {}
/** Messages that do not open: they stay in the way of a change of data key until their owner gives them up, by their ids. */
export class Unheard extends Error {
  ids: string[];
  constructor(ids: string[]) {
    super('unheard');
    this.ids = ids;
  }
}

const placeOf = (garden: string, gen: number, m: Bound): Place => [
  'message',
  garden,
  gen,
  m.entry,
  m.id,
  m.guest ? 'guest' : 'owner',
  m.since,
  m.how,
];
const DATE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d{1,3})?Z$/;
export const sealSaid = async (key: CryptoKey, garden: string, gen: number, m: Bound, { text, at, on }: Words): Promise<string> =>
  b64(await sealJson(key, placeOf(garden, gen, m), { text, at, on }));
/** Opened and checked: whoever wrote it holds the key, and may have put anything there. Unopened otherwise. */
export async function openSaid(key: CryptoKey, garden: string, gen: number, m: SealedMessage): Promise<Said> {
  const { id, entry, pos, guest, since, how, created } = m;
  let x: Partial<Words> | null;
  try {
    x = await unsealJson<Partial<Words> | null>(key, placeOf(garden, gen, m), unb64(m.data), true);
  } catch {
    throw new Unopened();
  }
  if (typeof x?.text !== 'string' || typeof x.at !== 'string' || !DATE.test(x.at) || Number.isNaN(Date.parse(x.at))) throw new Unopened();
  // Never longer than what a page lets write, nor empty.
  if (!x.text.trim() || x.text.length > LIMITS.message) throw new Unopened();
  // What no page writes stays a message, that one sees and may erase: held for damaged, it would be in the way of a change of key.
  const { on } = x,
    reaction = typeof on === 'string' && (!on || isGardenId(on)) && isReaction(x.text);
  return { id, entry, pos, guest, since, how, created, text: x.text, at: x.at, ...(reaction ? { on } : {}) };
}
/** What was said of each entry, in order. */
export function byEntry(said: Said[]): [string, Said[]][] {
  const all = new Map<string, Said[]>();
  for (const m of [...said].sort((a, b) => a.pos - b.pos)) all.set(m.entry, [...(all.get(m.entry) ?? []), m]);
  return [...all];
}
/** Whose reactions stand for one another: the owner's, or those of one guest. Put back from a backup, nothing says which guest. */
export const sameHand = (a: Bound, b: Bound): boolean =>
  a.guest === b.guest && (!a.guest || (a.since ? a.since === b.since : a.id === b.id));
/**
 * Of what was said of one entry, in order: its messages, and the reactions that count, one for each person on each thing, the last
 * one. `spent`: the others, that are never shown: another came after, or what they were on is erased. One on a message that does
 * not open is in neither. Pages erase those that are spent (vault.ts): a later meaning of `on` needs another name, or a page of
 * today would take it for a reaction to nothing.
 */
export function standing<M extends Bound & Pick<Words, 'on'>>(
  said: M[],
  mute: readonly string[],
): { messages: M[]; reactions: M[]; spent: string[] } {
  const messages = said.filter(m => m.on === undefined),
    there = new Set(messages.map(m => m.id)),
    reactions: M[] = [],
    spent: string[] = [];
  for (const m of said) {
    if (m.on === undefined || mute.includes(m.on)) continue;
    // Its owner does not react to their own dream.
    if (m.on ? !there.has(m.on) : !m.guest) spent.push(m.id);
    else {
      // It takes the place of the one before.
      const i = reactions.findIndex(r => r.on === m.on && sameHand(r, m));
      if (i < 0) reactions.push(m);
      else spent.push(reactions.splice(i, 1, m)[0].id);
    }
  }
  return { messages, reactions, spent };
}
/** Those that open, and the ids of those that do not. */
export async function openAll(
  key: CryptoKey,
  garden: string,
  gen: number,
  sealed: SealedMessage[],
): Promise<{ said: Said[]; mute: string[] }> {
  const mute: string[] = [],
    said = await Promise.all(
      sealed.map(m =>
        openSaid(key, garden, gen, m).catch(() => {
          mute.push(m.id);
          return null;
        }),
      ),
    );
  return { said: said.filter(m => m !== null), mute };
}

/**
 * The id of a message copied to an entry: always the same for the same one, so that done again it is there once. Made with the
 * owner's token, which no guest has: nobody can take its place beforehand.
 */
export async function copyId(token: string, garden: string, entry: string, source: string[], from: string): Promise<string> {
  const what: Bytes = new TextEncoder().encode(JSON.stringify(['pissenlit-copy', token, garden, entry, ...source, from]));
  return b64(new Uint8Array(await crypto.subtle.digest('SHA-256', what)).subarray(0, 12));
}

/** How far someone has read, by entry: the pos of the last message seen. */
export type Reads = Record<string, number>;
export const cleanReads = (x: unknown): Reads =>
  Object.fromEntries(
    Object.entries(x && typeof x === 'object' ? x : {}).filter((e): e is [string, number] => Number.isSafeInteger(e[1]) && e[1] > 0),
  );
/** Of two, the furthest of each. */
export const furthest = (a: Reads, b: Reads): Reads => {
  const all = { ...a };
  for (const [e, pos] of Object.entries(b)) all[e] = Math.max(all[e] ?? 0, pos);
  return all;
};
