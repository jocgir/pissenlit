// Reacting to a shared dream, or to a message of its discussion: one emoji per person on each, among those of the app
// (shared/reactions.ts). To the dream: whoever signed in sees it, never its owner. To a message: whoever may write in the
// discussion (talk.ts), while it is open. Never by the secret link. Whoever sees the dream sees them all, with names.
import type { TalkView } from '../shared/api.ts';
import { LIMITS } from '../shared/dream.ts';
import { isReaction } from '../shared/reactions.ts';
import { displayName, needAccount } from './account.ts';
import { access, markOf, taking, view } from './talk.ts';
import type { Body, Env } from './types.ts';
import { fail, inJson, json, now, rid } from './util.ts';

/** PUT /api/dreams/:id/reactions { on, emoji, me, name } (ReactionInput): signed as the page said it would be, or refused. */
export async function react(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const me = await needAccount(env, req),
    a = await access(env, me, id),
    { emoji } = b,
    on = b.on === null || typeof b.on === 'string' ? b.on : fail(400, 'dream.bad');
  if (b.me !== (await markOf(me, id))) fail(409, 'talk.otherName');
  if (emoji === null) {
    // One's own goes at any time, the discussion closed or not, as a message does.
    await env.DB.prepare('DELETE FROM dream_reactions WHERE dream_id=? AND account=? AND message_id IS ?').bind(id, me.id, on).run();
    return json((await view(env, me, id)) satisfies TalkView);
  }
  const name = await displayName(env, me);
  if (!isReaction(emoji) || (on === null && a.owner)) fail(400, 'dream.bad');
  if (b.name !== name) fail(409, 'talk.otherName');
  // Shared with someone who has left since: the condition below does not tell.
  if (!a.shared) fail(409, 'react.notShared');
  const { where, binds } = await taking(env, me),
    at = Date.now(),
    since = (ms: number): string => new Date(at - ms).toISOString(),
    lately = 'SELECT COUNT(*) FROM dream_reaction_sends WHERE account=? AND at>?',
    created = now();
  // All checked as it is written. Another emoji takes the place of the one before, and is no news.
  const [r] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO dream_reactions (id, dream_id, message_id, account, name, emoji, created)
      SELECT ?, d.id, ${on === null ? 'NULL' : 'm.id'}, ?, ?, ?, ? FROM dreams d ${on === null ? '' : 'JOIN dream_messages m ON m.dream_id=d.id AND m.id=?'}
      WHERE d.id=? AND ${on === null ? 'd.owner<>?' : 'd.talk_closed=0'} AND ${where}
        AND (${lately}) < ${LIMITS.reactionsMinute} AND (${lately}) < ${LIMITS.reactionsDay}
      ON CONFLICT ${on === null ? '(dream_id, account) WHERE message_id IS NULL' : '(message_id, account) WHERE message_id IS NOT NULL'}
      DO UPDATE SET emoji=excluded.emoji, name=excluded.name, created=excluded.created`).bind(
      rid(),
      me.id,
      name,
      emoji,
      created,
      ...(on === null ? [id, me.id] : [on, id]),
      ...binds,
      me.id,
      since(60_000),
      me.id,
      since(86_400_000),
    ),
    env.DB.prepare(`INSERT INTO dream_reaction_sends (account, at)
      SELECT account, created FROM dream_reactions WHERE dream_id=? AND account=? AND message_id IS ? AND created=?`).bind(
      id,
      me.id,
      on,
      created,
    ),
    env.DB.prepare('DELETE FROM dream_reaction_sends WHERE at<?').bind(since(86_400_000)),
  ]);
  if (!r.meta.changes) {
    const still = await access(env, me, id);
    if (!still.shared) fail(409, 'react.notShared');
    if (on !== null) {
      if (still.closed) fail(409, 'talk.closed');
      const there = await env.DB.prepare('SELECT 1 FROM dream_messages WHERE id=? AND dream_id=?').bind(on, id).first();
      if (!there) fail(404, 'react.gone');
    }
    fail(429, 'react.tooFast');
  }
  return json((await view(env, me, id)) satisfies TalkView);
}
/** DELETE /api/dreams/:id/reactions/:reaction: mine, or any on my own dream and its messages. */
export async function dropReaction(env: Env, req: Request, id: string, reaction: string): Promise<Response> {
  const me = await needAccount(env, req),
    a = await access(env, me, id);
  await env.DB.prepare('DELETE FROM dream_reactions WHERE id=? AND dream_id=? AND (account=? OR ?)')
    .bind(reaction, id, me.id, a.owner ? 1 : 0)
    .run();
  return json((await view(env, me, id)) satisfies TalkView);
}
/** PUT /api/dreams/:id/reactions/read { seen }: these were seen, and those before them. */
export async function markSeen(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  await access(env, me, id);
  if (!Array.isArray(b.seen) || b.seen.some(x => typeof x !== 'string')) fail(400, 'dream.bad');
  await env.DB.prepare(`INSERT INTO dream_reaction_reads (dream_id, account, seen)
    SELECT dream_id, ?, MAX(pos) FROM dream_reactions WHERE dream_id=? AND id ${inJson} GROUP BY dream_id
    ON CONFLICT (dream_id, account) DO UPDATE SET seen=MAX(seen, excluded.seen)`)
    .bind(me.id, id, JSON.stringify(b.seen))
    .run();
  return json({ ok: true });
}
