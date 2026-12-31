// What becomes of a discussion when its dream changes place. Into a locked category it comes along when everyone who wrote is its
// owner or whoever that category is open to; otherwise it holds other people's words, which are not its owner's to keep there, and
// it is erased with what it came from. Out of one it is erased too: it never becomes readable. Never without its owner having
// been told how many messages go, nor any that came since. Its reactions come along on the same condition, and with the messages;
// otherwise they are told of, and accepted, apart from them. The server refuses what was not (server/dreams.ts, server/garden.ts).
import type { Dream, TalkView } from '../../../shared/api.ts';
import type { GardenGuest } from '../../../shared/garden.ts';
import { api } from '../api.ts';
import { tx } from '../lang.ts';
import { Unheard, type Garden, type Leaving } from './vault.ts';

/** By dream, or by entry, the last message its owner accepted to lose; and by dream, the last reaction. */
const accepted = new Map<string, string>();
const reacted = new Map<string, string>();
export const messagesOf = (ds: Dream[]): number => ds.reduce((n, d) => n + (d.own?.talk?.count ?? 0), 0);
/** That so many reactions are lost; plain text, empty without any. */
export const reactLoss = (n: number): string => (n ? tx('react.lossAsk', { n }) : '');
/** The same for those of these dreams, those on their messages included. */
export const reactText = (ds: Dream[]): string => reactLoss(ds.reduce((sum, d) => sum + (d.own?.talk?.reactions?.count ?? 0), 0));
export function acceptLoss(ds: Dream[]): void {
  for (const d of ds) if (d.own?.talk?.last) accepted.set(d.id, d.own.talk.last);
}
export function acceptReactions(ds: Dream[]): void {
  for (const d of ds) if (d.own?.talk?.reactions) reacted.set(d.id, d.own.talk.reactions.last);
}
/** Its messages come along, as its owner was told: one accepted to be lost, for another place, no longer is. */
export function keepTalk(ids: string[]): void {
  for (const id of ids) accepted.delete(id);
}
export function keepReactions(ids: string[]): void {
  for (const id of ids) reacted.delete(id);
}
/** What its owner was told of who reads a category: under which data key, and who (`reader`), or nobody: the first one comes in under the same key. */
export interface Asked {
  gen: number;
  who: string;
}
/** Who reads a category, or will once they accept; the server does not say who was invited by an address. Empty: nobody. */
export const reader = (u: GardenGuest | null | undefined): string =>
  u?.state === 'open' || u?.state === 'invited' ? (u.byMail ? 'mail' : u.member) : '';
/** By dream, or by entry, where its owner was asked to move it, and what was then said. */
const under = new Map<string, { garden: string; asked: Asked }>();
export const askedUnder = (id: string, { id: garden }: Garden, asked: Asked): void => void under.set(id, { garden, asked });
/** That, for this move only; undefined when nothing was asked. */
export function whatAsked(id: string, g: Garden): Asked | undefined {
  const is = under.get(id);
  return is?.garden === g.id ? is.asked : undefined;
}
/** Whether its owner accepted to lose all there is; what is sent to the server then. */
export const lossAccepted = (d: Dream): boolean => !d.own?.talk?.last || accepted.get(d.id) === d.own.talk.last;
export const lossOf = (d: Dream): string | null => (lossAccepted(d) ? (d.own?.talk?.last ?? null) : null);
/** The same for its reactions. */
export const reactionsAccepted = (d: Dream): boolean => {
  const last = d.own?.talk?.reactions?.last;
  return !last || reacted.get(d.id) === last;
};
export const lastReaction = (d: Dream): string | null => (reactionsAccepted(d) ? (d.own?.talk?.reactions?.last ?? null) : null);
/**
 * Those whose messages (`talk`), and those whose reactions (`react`), cannot come along. `g`: where they go; without it, a category
 * not made yet, which nobody else reads.
 */
export async function losing(ds: Dream[], g?: Garden): Promise<{ talk: Dream[]; react: Dream[] }> {
  const talk: Dream[] = [],
    react: Dream[] = [];
  for (const d of ds) {
    const { last, reactions } = d.own?.talk ?? {};
    if (!last && !reactions) continue;
    let kept: boolean, along: boolean;
    if (g) {
      const is = await g.incoming({ dream: d.id });
      kept = is.kept;
      along = !!is.reactions?.kept;
    } else {
      const is = await api<TalkView>('GET', `/dreams/${encodeURIComponent(d.id)}/talk`);
      kept = is.messages.every(m => m.mine);
      along = kept && [...is.reactions, ...is.messages.flatMap(m => m.reactions ?? [])].every(r => r.mine);
    }
    if (last && !kept) talk.push(d);
    if (reactions && !along) react.push(d);
  }
  return { talk, react };
}

/** How many messages these entries have, with those that do not open. */
export const saidIn = (g: Garden, ids: Iterable<string>): number =>
  [...ids].reduce((n, id) => n + g.talkOf(id).messages.length + g.talkOf(id).mute.length, 0);
export const reactedIn = (g: Garden, ids: Iterable<string>): number => [...ids].reduce((n, id) => n + g.talkOf(id).reactions.length, 0);
/** The same for entries, by the place of the last message or reaction, whether it opens or not: one before it was accepted too. */
export const acceptLast = (id: string, { last }: Pick<Leaving, 'last'>): void => void accepted.set(id, String(last));
export const lastAccepted = (id: string, { last }: Pick<Leaving, 'last'>): boolean => !last || Number(accepted.get(id)) >= last;

/**
 * Ends an access. Messages that do not open are in the way of the new key: they are given up only once their owner says so. The
 * access itself is over whatever is answered.
 */
export async function endAccess(g: Garden, progress?: (done: number, total: number) => void, from = g.gen): Promise<void> {
  for (;;)
    try {
      return await g.endAccess(progress, from);
    } catch (e) {
      if (!(e instanceof Unheard)) throw e;
      if (!confirm(tx('garden.talkEndAsk', { n: e.ids.length }))) throw new Error(tx('garden.talkEndLeft'));
      await g.eraseSaid(e.ids);
    }
}
