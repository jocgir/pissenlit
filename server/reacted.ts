// The reactions to a dream and to its messages, as they are read, and as they go with a dream. Who reads them is checked before
// (server/talk.ts); who reacts, in server/reactions.ts.
import type { Reaction } from '../shared/api.ts';
import type { Account } from './account.ts';
import type { Env } from './types.ts';

/** Whether reaction x, of dream d, is meant for this account (its two values) and someone else's: on my dream, or on my message. */
const FOR_ME = `x.account<>? AND CASE WHEN x.message_id IS NULL THEN d.owner
  ELSE (SELECT t.author FROM dream_messages t WHERE t.id=x.message_id) END=?`;
const SEEN = 'COALESCE((SELECT s.seen FROM dream_reaction_reads s WHERE s.dream_id=d.id AND s.account=?), 0)';

/** Those of a dream, the oldest first: on the dream itself (''), and by message. */
export async function reactionsOf(env: Env, me: Account, id: string): Promise<Map<string, Reaction[]>> {
  const rows = await env.DB.prepare(`SELECT x.id, x.message_id "on", x.emoji, x.name, x.account=? mine, (${FOR_ME} AND x.pos>${SEEN}) news
    FROM dream_reactions x JOIN dreams d ON d.id=x.dream_id WHERE d.id=? ORDER BY x.pos`)
    .bind(me.id, me.id, me.id, me.id, id)
    .all<{ id: string; on: string | null; emoji: string; name: string; mine: number; news: number }>();
  const out = new Map<string, Reaction[]>();
  for (const { on, mine, news, ...r } of rows.results)
    out.set(on ?? '', [...(out.get(on ?? '') ?? []), { ...r, mine: !!mine, ...(news ? { news: true } : {}) }]);
  return out;
}
/** The SQL condition « dream d has a reaction meant for me that I have not seen », and its values. */
export const reactionNews = (me: Account): { where: string; binds: string[] } => ({
  where: `EXISTS (SELECT 1 FROM dream_reactions x WHERE x.dream_id=d.id AND ${FOR_ME} AND x.pos>${SEEN})`,
  binds: [me.id, me.id, me.id],
});
/** How many each of my dreams has, on it and on its messages, and the last one. */
export async function reactionStates(env: Env, owner: string): Promise<Map<string, { count: number; last: string }>> {
  const rows = await env.DB.prepare(`SELECT x.dream_id, COUNT(*) count, MAX(x.pos), x.id last
    FROM dream_reactions x JOIN dreams d ON d.id=x.dream_id WHERE d.owner=? AND d.deleted IS NULL GROUP BY x.dream_id`)
    .bind(owner)
    .all<{ dream_id: string; count: number; last: string }>();
  return new Map(rows.results.map(({ dream_id, count, last }) => [dream_id, { count, last }]));
}
/** The SQL condition « dream ?1 has no reaction after `last` (a parameter) », the last one its owner accepted to lose; null: none. */
export const noReactionSince = (last: string): string =>
  `NOT EXISTS (SELECT 1 FROM dream_reactions WHERE dream_id=?1
    AND pos > COALESCE((SELECT pos FROM dream_reactions WHERE id=${last} AND dream_id=?1), 0))`;
