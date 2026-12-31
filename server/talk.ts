// The discussion of a shared dream, apart from the journal. Who reads it and writes in it: the dream's owner, and whoever
// signed in sees the dream (access.ts), checked at each request. Never by the secret link, nor on a dream that is private,
// to sort or in the bin; its owner alone still reads what was said on one that is no longer shared.
//
// Nobody learns who else sees the dream: only the names of those who wrote are sent, and never an account's id.
import type { Message, TalkState, TalkView } from '../shared/api.ts';
import { LIMITS } from '../shared/dream.ts';
import { reach, SHARED, shareViews, visible } from './access.ts';
import { displayName, needAccount, type Account } from './account.ts';
import { reactionNews, reactionsOf, reactionStates } from './reacted.ts';
import type { Body, Env } from './types.ts';
import { fail, json, now, rid } from './util.ts';

/** What a person may do with the discussion of dream d: as its owner, or as someone who sees it. */
export interface Access {
  owner: boolean;
  /** Whether someone else signed in may see the dream. */
  shared: boolean;
  closed: boolean;
}
/** The SQL condition « this account takes part in the discussion of dream d », and its values. */
export async function taking(env: Env, me: Account): Promise<{ where: string; binds: string[] }> {
  const { where, binds } = visible((await reach(env, me.id)).targets);
  return { where: `((d.owner=? AND ${SHARED}) OR (d.owner<>? AND ${where}))`, binds: [me.id, me.id, ...binds] };
}
/** 404 for whoever does not see the dream, whether it exists or not. */
export async function access(env: Env, me: Account, id: string): Promise<Access> {
  const { where, binds } = await taking(env, me);
  const d = await env.DB.prepare(
    `SELECT d.owner=? owner, ${where} shared, d.talk_closed closed, d.audience FROM dreams d WHERE d.id=? AND d.deleted IS NULL`,
  )
    .bind(me.id, ...binds, id)
    .first<{ owner: number; shared: number; closed: number; audience: string }>();
  if (!d || (!d.owner && !d.shared)) return fail(404, 'dream.notFound');
  let shared = !!d.shared;
  // Its owner is alone once everyone it was shared with has left: those rows stay, and reach nobody.
  if (d.owner && shared) shared = !!(await shareViews(env, me.id, 'fr')).get(d.audience === 'list' ? '' : id)?.length;
  return { owner: !!d.owner, shared, closed: !!d.closed };
}
/** An account on one dream's page, without its id: the page tells by it that another one has signed in since. */
export async function markOf(me: Account, id: string): Promise<string> {
  const sum = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`talk:${me.id}:${id}`));
  return [...new Uint8Array(sum).slice(0, 12)].map(x => x.toString(16).padStart(2, '0')).join('');
}
export async function view(env: Env, me: Account, id: string): Promise<TalkView> {
  const a = await access(env, me, id),
    reactions = await reactionsOf(env, me, id);
  const rows = await env.DB.prepare(`SELECT m.id, m.name, m.text, m.created, m.author=? mine
    FROM dream_messages m WHERE m.dream_id=? ORDER BY m.pos`)
    .bind(me.id, id)
    .all<Omit<Message, 'mine'> & { mine: number }>();
  return {
    messages: rows.results.map(m => ({ ...m, mine: !!m.mine, ...(reactions.has(m.id) ? { reactions: reactions.get(m.id) } : {}) })),
    reactions: reactions.get('') ?? [],
    shared: a.shared,
    closed: a.closed,
    me: await markOf(me, id),
    name: await displayName(env, me),
  };
}

/** GET /api/dreams/:id/talk */
export const readTalk = async (env: Env, req: Request, id: string): Promise<Response> =>
  json(await view(env, await needAccount(env, req), id));

/** POST /api/dreams/:id/talk { text, me, name }: signed as the page said it would be, or refused. */
export async function addMessage(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  const a = await access(env, me, id),
    name = await displayName(env, me);
  const text = typeof b.text === 'string' ? b.text.trim() : '';
  if (!text) fail(400, 'dream.bad');
  // Said, rather than cut short.
  if (text.length > LIMITS.message) fail(400, 'talk.tooLong', { max: LIMITS.message });
  if (b.me !== (await markOf(me, id)) || b.name !== name) fail(409, 'talk.otherName');
  if (a.closed) fail(409, 'talk.closed');
  if (!a.shared) fail(409, 'talk.notShared');
  const { where, binds } = await taking(env, me),
    message = rid(),
    at = Date.now(),
    since = (ms: number): string => new Date(at - ms).toISOString(),
    lately = 'SELECT COUNT(*) FROM dream_sends WHERE account=? AND at>?';
  // All checked as it is written: closed or no longer shared a moment before, nothing goes in.
  const [r] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO dream_messages (id, dream_id, author, name, text, created)
      SELECT ?, d.id, ?, ?, ?, ? FROM dreams d WHERE d.id=? AND d.talk_closed=0 AND ${where}
        AND (SELECT COUNT(*) FROM dream_messages WHERE dream_id=d.id) < ${LIMITS.messages}
        AND (${lately}) < ${LIMITS.messagesMinute} AND (${lately}) < ${LIMITS.messagesDay}`).bind(
      message,
      me.id,
      name,
      text,
      now(),
      id,
      ...binds,
      me.id,
      since(60_000),
      me.id,
      since(86_400_000),
    ),
    env.DB.prepare('INSERT INTO dream_sends (account, at) SELECT author, created FROM dream_messages WHERE id=?').bind(message),
    env.DB.prepare('DELETE FROM dream_sends WHERE at<?').bind(since(86_400_000)),
  ]);
  if (!r.meta.changes) {
    const still = await access(env, me, id);
    if (still.closed) fail(409, 'talk.closed');
    if (!still.shared) fail(409, 'talk.notShared');
    const n = await env.DB.prepare('SELECT COUNT(*) n FROM dream_messages WHERE dream_id=?').bind(id).first<{ n: number }>();
    if (n!.n >= LIMITS.messages) fail(400, 'talk.full', { max: LIMITS.messages });
    fail(429, 'talk.tooFast');
  }
  return json(await view(env, me, id));
}
/** DELETE /api/dreams/:id/talk/:message: one of mine, or any on my own dream. */
export async function deleteMessage(env: Env, req: Request, id: string, message: string): Promise<Response> {
  const me = await needAccount(env, req),
    a = await access(env, me, id);
  await env.DB.prepare('DELETE FROM dream_messages WHERE id=? AND dream_id=? AND (author=? OR ?)')
    .bind(message, id, me.id, a.owner ? 1 : 0)
    .run();
  return json(await view(env, me, id));
}
/** PUT /api/dreams/:id/talk { closed }: for its owner alone. */
export async function closeTalk(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  if (typeof b.closed !== 'boolean') fail(400, 'dream.bad');
  const r = await env.DB.prepare('UPDATE dreams SET talk_closed=? WHERE id=? AND owner=? AND deleted IS NULL')
    .bind(b.closed ? 1 : 0, id, me.id)
    .run();
  if (!r.meta.changes) fail(404, 'dream.notFound');
  return json(await view(env, me, id));
}
/** PUT /api/dreams/:id/talk/read { last }: this message was seen, and those before it. */
export async function markRead(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  await access(env, me, id);
  if (typeof b.last !== 'string') fail(400, 'dream.bad');
  await env.DB.prepare(`INSERT INTO dream_reads (dream_id, account, seen) SELECT dream_id, ?, pos FROM dream_messages WHERE id=? AND dream_id=?
    ON CONFLICT (dream_id, account) DO UPDATE SET seen=MAX(seen, excluded.seen)`)
    .bind(me.id, b.last, id)
    .run();
  return json({ ok: true });
}

/** Among the dreams d that `where` gives, those with a message of someone else's I have not seen, or a reaction meant for me, and the list each is in. */
export async function unread(env: Env, me: Account, where: string, binds: string[]): Promise<{ id: string; list: string }[]> {
  const news = reactionNews(me);
  const rows = await env.DB.prepare(`SELECT d.id, l.id list FROM dreams d JOIN dream_lists l ON l.owner=d.owner
    WHERE ${where} AND (EXISTS (SELECT 1 FROM dream_messages m WHERE m.dream_id=d.id AND m.author<>?
      AND m.pos > COALESCE((SELECT r.seen FROM dream_reads r WHERE r.dream_id=d.id AND r.account=?), 0)) OR ${news.where})`)
    .bind(...binds, me.id, me.id, ...news.binds)
    .all<{ id: string; list: string }>();
  return rows.results;
}
/** How many messages and reactions each of my dreams has, and the last of each: what its owner is told before they are erased with it. */
export async function talkStates(env: Env, owner: string): Promise<Map<string, TalkState>> {
  const rows = await env.DB.prepare(`SELECT m.dream_id, COUNT(*) count, MAX(m.pos), m.id last
    FROM dream_messages m JOIN dreams d ON d.id=m.dream_id WHERE d.owner=? AND d.deleted IS NULL GROUP BY m.dream_id`)
    .bind(owner)
    .all<{ dream_id: string; count: number; last: string }>();
  const out = new Map<string, TalkState>(rows.results.map(({ dream_id, count, last }) => [dream_id, { count, last }]));
  for (const [id, reactions] of await reactionStates(env, owner)) out.set(id, { ...(out.get(id) ?? { count: 0, last: null }), reactions });
  return out;
}
/** The SQL condition « dream ?1 has no message after `last` (a parameter) », the last one its owner accepted to lose; null: none. */
export const nothingSaidSince = (last: string): string =>
  `NOT EXISTS (SELECT 1 FROM dream_messages WHERE dream_id=?1
    AND pos > COALESCE((SELECT pos FROM dream_messages WHERE id=${last} AND dream_id=?1), 0))`;
