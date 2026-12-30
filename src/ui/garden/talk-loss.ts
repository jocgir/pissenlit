// The discussion of a dream that goes into a locked category is erased with its readable version: it holds other people's
// words, which are not its owner's to keep there. Never without their owner having been told how many messages go, nor any that
// came since: the server refuses then (server/dreams.ts, eraseDream).
import type { Dream } from '../../../shared/api.ts';

/** By dream, the last message its owner accepted to lose. */
const accepted = new Map<string, string>();
export const messagesOf = (ds: Dream[]): number => ds.reduce((n, d) => n + (d.own?.talk?.count ?? 0), 0);
export function acceptLoss(ds: Dream[]): void {
  for (const d of ds) if (d.own?.talk) accepted.set(d.id, d.own.talk.last);
}
/** Whether its owner accepted to lose all there is; what is sent to the server then. */
export const lossAccepted = (d: Dream): boolean => !d.own?.talk || accepted.get(d.id) === d.own.talk.last;
export const lossOf = (d: Dream): string | null => (d.own?.talk && lossAccepted(d) ? d.own.talk.last : null);
