// The discussion of a dream that goes into a locked category is erased with its readable version: it holds other people's
// words, which are not its owner's to keep there. Never without their owner having been told how many messages go, nor any that
// came since; nor the reactions: the server refuses then (server/dreams.ts, eraseDream).
import type { Dream, EraseInput, TalkState } from '../../../shared/api.ts';
import { tx } from '../lang.ts';

/** By dream, the last message and the last reaction its owner accepted to lose. */
const accepted = new Map<string, string>();
const lasts = (t: TalkState): string => JSON.stringify([t.last, t.reactions?.last]);
const sum = (ds: Dream[], of: (t: TalkState) => number | undefined): number =>
  ds.reduce((n, d) => n + ((d.own?.talk && of(d.own.talk)) || 0), 0);
/** How many messages, and how many reactions, go with these dreams; plain text, empty without any. */
export function lossText(ds: Dream[]): string {
  const messages = sum(ds, t => t.count),
    reactions = sum(ds, t => t.reactions?.count);
  return [messages && tx('talk.lossAsk', { n: messages }), reactions && tx('react.lossAsk', { n: reactions })].filter(Boolean).join(' ');
}
export function acceptLoss(ds: Dream[]): void {
  for (const d of ds) if (d.own?.talk) accepted.set(d.id, lasts(d.own.talk));
}
/** Whether its owner accepted to lose all there is; what is sent to the server then. */
export const lossAccepted = (d: Dream): boolean => !d.own?.talk || accepted.get(d.id) === lasts(d.own.talk);
export const lossOf = (d: Dream): Pick<EraseInput, 'talk' | 'reactions'> =>
  d.own?.talk && lossAccepted(d) ? { talk: d.own.talk.last, reactions: d.own.talk.reactions?.last } : {};
