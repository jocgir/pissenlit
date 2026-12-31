// The discussion of a dream in a locked category. The browser encrypts each message with the category's data key
// (src/ui/garden/said.ts): here are only who wrote it, on which entry, when, and its size to the kilobyte. A reaction is kept as a
// message: nothing here tells one from the other, and what is said below of messages is true of both.
//
// Who may do what:
// - the owner, and the guest once their access is accepted, read. A guest gets nothing of a deleted entry;
// - both write, with their token, as long as someone else reads: never on a deleted entry, nor in a discussion that is closed.
//   Who wrote a message is told by the token shown, never by the page;
// - each erases their own messages, and the owner any;
// - the owner closes a discussion, opens it again, and brings messages with a dream that moves or from a backup;
// - for anyone else, 404. A guest changes nothing else.
//
// The end of an access stops the writing at once: the messages are then copied under the next data key with everything else
// (garden.ts, finishRotation).
import type { IncomingView, SealedMessage, TalkPage } from '../shared/garden.ts';
import { GARDEN } from '../shared/garden.ts';
import { needAccount } from './account.ts';
import {
  ACCEPTED,
  bad,
  bytes,
  count,
  gardenId,
  knows,
  list,
  LIVE,
  MAIL,
  none,
  only,
  opened,
  openedByEither,
  out,
  readable,
  sealedText,
  sees,
  type Blob,
  type GuestRow,
  type Live,
} from './garden.ts';
import type { Body, Env } from './types.ts';
import { fail, inJson, json, now } from './util.ts';

type Row = Omit<SealedMessage, 'data'> & { data: Blob };

/** Whoever has access to a garden now, accepted and not over; null: nobody, and nobody writes. */
async function present(env: Env, g: Pick<Live, 'id' | 'gen' | 'whose'>): Promise<GuestRow | null> {
  const u = await env.DB.prepare(`SELECT * FROM dream_garden_guests WHERE garden=? AND gen=? AND ${ACCEPTED}`)
    .bind(g.id, g.gen)
    .first<GuestRow>();
  return u && (await sees(env, g.whose, u)) ? u : null;
}

/** GET /api/garden/:id/messages?after=<pos> */
export async function messagesView(env: Env, req: Request, id: string): Promise<Response> {
  const { g, mine } = await readable(env, req, id),
    from = Number(new URL(req.url).searchParams.get('after') ?? 0),
    after = Number.isSafeInteger(from) && from >= 0 ? from : bad(),
    entries = `SELECT id FROM dream_garden_entries WHERE garden=?1 AND gen=?2 ${mine ? '' : 'AND deleted IS NULL'}`,
    seen = `garden=?1 AND gen=?2 AND entry IN (${entries})`;
  const [now, rows, all, closed, reads] = await env.DB.batch([
    env.DB.prepare('SELECT gen FROM dream_gardens WHERE id=?').bind(id),
    env.DB.prepare(`SELECT id, entry, pos, guest, since, how, created, data FROM dream_garden_messages WHERE ${seen} AND pos>?3
      ORDER BY pos LIMIT ${GARDEN.talkPage + 1}`).bind(id, g.gen, after),
    env.DB.prepare(`SELECT pos FROM dream_garden_messages WHERE ${seen} ORDER BY pos`).bind(id, g.gen),
    env.DB.prepare(`${entries} AND closed=1`).bind(id, g.gen),
    env.DB.prepare('SELECT data FROM dream_garden_reads WHERE garden=? AND guest=?').bind(id, Number(!mine)),
  ]);
  // The key changed since: what is under the one before is gone, which must not read as « nothing was said ».
  if ((now.results as { gen: number }[])[0]?.gen !== g.gen) fail(409, 'garden.changed');
  const found = rows.results as unknown as Row[],
    messages: Row[] = [];
  let size = 0;
  for (const m of found.slice(0, GARDEN.talkPage)) {
    size += new Uint8Array(m.data).length;
    if (messages.length && size > GARDEN.talkPageBytes) break;
    messages.push(m);
  }
  const more = found.length > messages.length,
    is = (reads.results as { data: Blob }[])[0];
  return json({
    gen: g.gen,
    shared: !mine || !!(await present(env, g)),
    messages: messages.map(m => ({ ...m, data: out(m.data) })),
    more,
    there: more ? [] : (all.results as { pos: number }[]).map(m => m.pos),
    closed: more ? [] : (closed.results as { id: string }[]).map(e => e.id),
    reads: is ? out(is.data) : null,
  } satisfies TalkPage);
}

/** SQL conditions: room for `n` more bytes, among the messages of one person's gardens (a parameter: them) and everyone's. */
const room = (
  n: number,
  whose: string,
): string => `(SELECT COALESCE(SUM(m.bytes), 0) FROM dream_gardens o LEFT JOIN dream_gardens r ON r.id=o.root
    JOIN dream_garden_messages m ON m.garden=o.id AND m.gen=o.gen WHERE COALESCE(r.owner, o.owner)=${whose}) <= ${GARDEN.talkBytes - n}
  AND (SELECT COALESCE(SUM(bytes), 0) FROM dream_garden_messages) <= ${GARDEN.allTalkBytes - n}`;
const isRoom = async (env: Env, n: number, whose: string): Promise<boolean> =>
  !!(await env.DB.prepare(`SELECT 1 WHERE ${room(n, '?1')}`)
    .bind(whose)
    .first());

/**
 * Whose sends these are in `dream_sends`: apart from the same person's in readable discussions, so that neither uses up the other's
 * limit. An account's id is base64url (newToken, descaps-common), so never has « : ». They go after a day, as all of that table.
 */
const sender = (account: string): string => `garden:${account}`;

/** POST /api/garden/:id/messages: sent again after a lost answer, it is there once. */
export async function say(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const x = only(b, ['format', 'gen', 'id', 'entry', 'data']);
  knows(x.format);
  const message = gardenId(x.id),
    entry = gardenId(x.entry),
    gen = count(x.gen),
    data = sealedText(x.data, GARDEN.messageBytes),
    me = await needAccount(env, req),
    { guest, who, ask } = await openedByEither(env, req, id),
    { g } = await readable(env, req, id),
    at = now(),
    ago = (ms: number): string => new Date(Date.parse(at) - ms).toISOString(),
    // Asked last: the groups are in another database, and cannot be part of what follows.
    other = await present(env, g);
  const lately = 'SELECT COUNT(*) FROM dream_sends WHERE account=? AND at>?',
    here = 'garden=g.id AND gen=g.gen',
    // Those of a guest since their access began: not what someone else had said before. What was copied has its own bound (copies).
    theirs = `AND how=0 ${guest ? 'AND since=gen' : ''}`;
  if (other && gen === g.gen) {
    const [r] = await env.DB.batch([
      // All checked as it is written: closed, deleted, or an access over a moment before, nothing goes in.
      env.DB.prepare(`INSERT INTO dream_garden_messages (garden, gen, id, entry, pos, guest, since, how, created, bytes, data)
        SELECT g.id, g.gen, ?, e.id, g.said+1, ?, g.gen, 0, ?, ?, ? FROM ${LIVE} g JOIN dream_garden_entries e ON e.garden=g.id AND e.gen=g.gen
        WHERE g.id=? AND g.gen=? AND e.id=? AND e.deleted IS NULL AND e.closed=0 AND ${who}
          AND EXISTS (SELECT 1 FROM dream_garden_guests WHERE ${here} AND account=? AND ${ACCEPTED})
          AND (SELECT COUNT(*) FROM dream_garden_messages WHERE ${here} AND entry=e.id AND guest=? ${theirs}) < ${GARDEN.messages}
          AND (${lately}) < ${GARDEN.sendsMinute} AND (${lately}) < ${GARDEN.sendsDay}
          AND ${room(data.length, 'g.whose')}
        ON CONFLICT DO NOTHING`).bind(
        message,
        Number(guest),
        at,
        data.length,
        data,
        id,
        gen,
        entry,
        ...ask,
        other.account,
        Number(guest),
        sender(me.id),
        ago(60_000),
        sender(me.id),
        ago(86_400_000),
      ),
      env.DB.prepare(`INSERT INTO dream_sends (account, at) SELECT ?, created FROM dream_garden_messages
        WHERE garden=? AND gen=? AND id=? AND created=?`).bind(sender(me.id), id, gen, message, at),
      env.DB.prepare(`UPDATE dream_gardens SET said=MAX(said, COALESCE((SELECT pos FROM dream_garden_messages WHERE garden=?1 AND gen=?2 AND id=?3), 0))
        WHERE id=?1`).bind(id, gen, message),
      env.DB.prepare('DELETE FROM dream_sends WHERE at<?').bind(ago(86_400_000)),
    ]);
    if (r.meta.changes) return json({ ok: true });
  }
  // Why not: it is there already, or one of the conditions says no.
  const there = await env.DB.prepare('SELECT entry, guest, data FROM dream_garden_messages WHERE garden=? AND gen=? AND id=?')
    .bind(id, g.gen, message)
    .first<{ entry: string; guest: number; data: Blob }>();
  if (there && there.entry === entry && !!there.guest === guest && out(there.data) === x.data) return json({ ok: true });
  if (there || gen !== g.gen) fail(409, 'garden.changed');
  const e =
    await env.DB.prepare(`SELECT closed, (SELECT COUNT(*) FROM dream_garden_messages WHERE garden=?1 AND gen=?2 AND entry=?3 AND guest=?4 ${theirs}) n
    FROM dream_garden_entries WHERE garden=?1 AND gen=?2 AND id=?3 AND deleted IS NULL`)
      .bind(id, gen, entry, Number(guest))
      .first<{ closed: number; n: number }>();
  if (!e) return fail(409, 'garden.changed');
  if (!other) fail(409, 'talk.notShared');
  if (e.closed) fail(409, 'talk.closed');
  if (e.n >= GARDEN.messages) fail(400, 'talk.full', { max: GARDEN.messages });
  const n = await env.DB.prepare(`SELECT (${lately}) minute, (${lately}) day`)
    .bind(sender(me.id), ago(60_000), sender(me.id), ago(86_400_000))
    .first<{ minute: number; day: number }>();
  if (n!.day >= GARDEN.sendsDay) fail(429, 'garden.talkDay');
  if (n!.minute >= GARDEN.sendsMinute) fail(429, 'garden.talkFast');
  // Last: it reads the size of every message there is.
  if (!(await isRoom(env, data.length, g.whose))) fail(413, 'garden.talkFull');
  return fail(409, 'garden.changed');
}

/** POST /api/garden/:id/messages/erase { ids }: mine, or any for the owner; under the next data key too. Gone already is fine. */
export async function erase(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const { guest, who, ask } = await openedByEither(env, req, id),
    ids = JSON.stringify(list(only(b, ['ids']).ids, 5000, gardenId));
  await env.DB.prepare(
    `DELETE FROM dream_garden_messages WHERE garden=? AND id ${inJson} AND ${who} ${
      // Theirs: written, or copied as theirs, since the present data key; and seen by them.
      guest
        ? `AND guest=1 AND since=(SELECT gen FROM dream_gardens WHERE id=dream_garden_messages.garden) AND EXISTS (SELECT 1 FROM dream_garden_entries e
          WHERE e.garden=dream_garden_messages.garden AND e.gen=dream_garden_messages.gen AND e.id=dream_garden_messages.entry AND e.deleted IS NULL)`
        : ''
    }`,
  )
    .bind(id, ids, ...ask)
    .run();
  return json({ ok: true });
}
/** PUT /api/garden/:id/entries/:entry/talk { closed }: for its owner alone. */
export async function close(env: Env, req: Request, id: string, entry: string, b: Body): Promise<Response> {
  const { g } = await opened(env, req, id),
    { closed } = only(b, ['closed']);
  if (typeof closed !== 'boolean') bad();
  const r = await env.DB.prepare(`UPDATE dream_garden_entries SET closed=? WHERE garden=? AND id=? AND deleted IS NULL
    AND gen=(SELECT gen FROM dream_gardens WHERE id=? AND token=?)`)
    .bind(Number(closed), g.id, entry, g.id, g.token)
    .run();
  if (!r.meta.changes) none();
  return json({ ok: true });
}
/** PUT /api/garden/:id/reads: how far I have read, on what it was: another of my devices may have read further. */
export async function saveReads(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const { guest, who, ask } = await openedByEither(env, req, id),
    x = only(b, ['was', 'data']),
    data = sealedText(x.data, GARDEN.readsBytes),
    was = x.was === null ? null : bytes(x.was);
  const r = await env.DB.prepare(
    was
      ? `UPDATE dream_garden_reads SET data=? WHERE garden=? AND guest=? AND ${who} AND data=?`
      : `INSERT INTO dream_garden_reads (data, garden, guest) SELECT ?,?,? WHERE ${who} ON CONFLICT DO NOTHING`,
  )
    .bind(data, id, Number(guest), ...ask, ...(was ? [was] : []))
    .run();
  if (!r.meta.changes) fail(409, 'garden.changed');
  return json({ ok: true });
}

/** The present guest, when messages can be theirs across a move: someone of the owner's groups. An owner never learns which account an address is. */
const known = async (env: Env, g: Live): Promise<string> => {
  const u = await present(env, g);
  return u && u.member !== MAIL ? u.account : '';
};
/** Another of my gardens, in use, whose dream moves. */
const sourceOf = async (env: Env, g: Live, id: string): Promise<Live> => {
  const from = await env.DB.prepare(`SELECT * FROM ${LIVE} WHERE id=? AND whose=?`).bind(id, g.whose).first<Live>();
  return from && from.id !== g.id ? from : none();
};
/**
 * GET /api/garden/:id/incoming?dream=… or ?garden=…&of=…: whether what was said of a dream can come with it into this garden.
 * Only when all of it is its owner's, or its present guest's: nobody else's words are kept where they did not write them.
 */
export async function incoming(env: Env, req: Request, id: string): Promise<Response> {
  const { me, g } = await opened(env, req, id),
    q = new URL(req.url).searchParams,
    them = await known(env, g);
  if (q.has('dream')) {
    const dream = await env.DB.prepare('SELECT id, talk_closed closed FROM dreams WHERE id=? AND owner=? AND deleted IS NULL')
      .bind(q.get('dream'), me.id)
      .first<{ id: string; closed: number }>();
    if (!dream) return fail(404, 'dream.notFound');
    const [said, reacted] = await env.DB.batch([
        env.DB.prepare('SELECT id, author, text, created FROM dream_messages WHERE dream_id=? ORDER BY pos').bind(dream.id),
        env.DB.prepare('SELECT id, message_id "on", account, emoji, created FROM dream_reactions WHERE dream_id=? ORDER BY pos').bind(
          dream.id,
        ),
      ]),
      results = said.results as { id: string; author: string; text: string; created: string }[],
      reactions = reacted.results as { id: string; on: string | null; account: string; emoji: string; created: string }[],
      ours = (who: string): boolean => who === me.id || (!!them && who === them),
      kept = results.every(m => ours(m.author)),
      all = kept && reactions.every(r => ours(r.account));
    return json({
      count: results.length,
      kept,
      last: results.at(-1)?.id ?? null,
      closed: !!dream.closed,
      touched: null,
      messages: kept ? results.map(({ author, ...m }) => ({ ...m, guest: author === me.id ? 0 : 1 })) : [],
      reactions: {
        count: reactions.length,
        kept: all,
        last: reactions.at(-1)?.id ?? null,
        all: all ? reactions.map(({ account, ...r }) => ({ ...r, guest: account === me.id ? 0 : 1 })) : [],
      },
    } satisfies IncomingView);
  }
  const from = await sourceOf(env, g, q.get('garden') ?? ''),
    same = !!them && them === (await known(env, from)),
    of = [from.id, from.gen, q.get('of')];
  const r = await env.DB.prepare(`SELECT COUNT(*) count, MAX(pos) last, COUNT(CASE WHEN guest=1 AND NOT (? AND since=gen) THEN 1 END) others
    FROM dream_garden_messages WHERE garden=? AND gen=? AND entry=?`)
      .bind(Number(same), ...of)
      .first<{ count: number; last: number | null; others: number }>(),
    e = await env.DB.prepare('SELECT closed, updated FROM dream_garden_entries WHERE garden=? AND gen=? AND id=?')
      .bind(...of)
      .first<{ closed: number; updated: string }>();
  return json({
    count: r!.count,
    kept: !r!.others,
    last: r!.last,
    closed: !!e?.closed,
    touched: e?.updated ?? null,
    messages: [],
    reactions: null,
  } satisfies IncomingView);
}

/** POST /api/garden/:id/messages/copies: with a dream that moved here, or from a backup. Done again, each is there once. */
export async function copies(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const { me, g } = await opened(env, req, id),
    x = only(b, ['format', 'gen', 'entry', 'source', 'messages']);
  knows(x.format);
  const gen = count(x.gen),
    entry = gardenId(x.entry),
    source = only(x.source, ['dream', 'garden', 'of', 'backup']),
    messages = list(x.messages, GARDEN.talkCopies, y => {
      const m = only(y, ['id', 'from', 'guest', 'data']);
      if (typeof m.from !== 'string' || !/^[\w-]{1,40}$/.test(m.from) || (m.guest !== 0 && m.guest !== 1)) bad();
      return {
        id: gardenId(m.id),
        from: m.from as string,
        guest: m.guest as 0 | 1,
        data: sealedText(m.data, GARDEN.messageBytes),
      };
    }),
    how = source.backup === true ? 2 : 1;
  if (!messages.length || new Set(messages.map(m => m.id)).size !== messages.length) bad();
  if (gen !== g.gen) fail(409, 'garden.changed');
  const them = await known(env, g),
    size = messages.reduce((n, m) => n + m.data.length, 0),
    binds: unknown[] = [],
    put = (v: unknown): string => `?${binds.push(v)}`;
  // Who wrote each, or reacted, is read where it is, and must be who the page sealed it as. `them`: '' is no account.
  let where: string;
  if (how === 2) where = '1';
  else if (typeof source.dream === 'string')
    where = `EXISTS (SELECT 1 FROM dreams d WHERE d.id=${put(source.dream)} AND d.deleted IS NULL AND d.owner=${put(me.id)}
      AND CASE x.guest WHEN 0 THEN d.owner ELSE ${put(them)} END IN (SELECT author FROM dream_messages WHERE id=x.source AND dream_id=d.id
        UNION ALL SELECT account FROM dream_reactions WHERE id=x.source AND dream_id=d.id))`;
  else {
    const from = await sourceOf(env, g, gardenId(source.garden)),
      same = !!them && them === (await known(env, from));
    where = `EXISTS (SELECT 1 FROM dream_garden_messages s WHERE s.garden=${put(from.id)} AND s.gen=${put(from.gen)} AND s.id=x.source
      AND s.entry=${put(gardenId(source.of))} AND s.guest=x.guest AND (s.guest=0 OR (s.since=s.gen AND ${same ? 1 : 0})))`;
  }
  // Those of the present guest only as long as they are. And all of them, or none.
  const to = [put(id), put(gen), put(entry), put(g.token)],
    still = `(x.guest=0 OR ${how}=2 OR EXISTS (SELECT 1 FROM dream_garden_guests WHERE garden=${to[0]} AND gen=${to[1]} AND account=${put(them)} AND ${ACCEPTED}))`,
    at = put(now()),
    // However they are shared out between its two people.
    full = `(SELECT COUNT(*) FROM dream_garden_messages WHERE garden=g.id AND gen=g.gen AND entry=e.id) <= ${GARDEN.talkEntry - messages.length}`,
    rows = messages.map((m, n) => `(${n + 1},${put(m.id)},${put(m.from)},${m.guest},${m.data.length},${put(m.data)})`).join(',');
  await env.DB.batch([
    env.DB.prepare(`WITH x(n, id, source, guest, bytes, data) AS (VALUES ${rows}),
        y AS (SELECT * FROM x WHERE ${where} AND ${still})
      INSERT INTO dream_garden_messages (garden, gen, id, entry, pos, guest, since, how, created, bytes, data)
      SELECT g.id, g.gen, y.id, e.id, g.said+y.n, y.guest, ${how === 2 ? '0' : 'g.gen'}, ${how}, ${at}, y.bytes, y.data
      FROM y JOIN ${LIVE} g JOIN dream_garden_entries e ON e.garden=g.id AND e.gen=g.gen
      WHERE g.id=${to[0]} AND g.gen=${to[1]} AND e.id=${to[2]} AND g.token=${to[3]} AND e.deleted IS NULL AND (SELECT COUNT(*) FROM y)=${messages.length}
        AND NOT EXISTS (SELECT 1 FROM dream_garden_messages WHERE garden=g.id AND gen=g.gen AND id=y.id)
        AND ${full} AND ${room(size, 'g.whose')} ORDER BY y.n`).bind(...binds),
    // Room left between two is nothing: only that none is given twice counts.
    env.DB.prepare(`UPDATE dream_gardens SET said=said+${messages.length} WHERE id=? AND gen=?`).bind(id, gen),
  ]);
  const { results } = await env.DB.prepare(
      `SELECT id, entry, guest, how FROM dream_garden_messages WHERE garden=? AND gen=? AND id ${inJson}`,
    )
      .bind(id, gen, JSON.stringify(messages.map(m => m.id)))
      .all<{ id: string; entry: string; guest: number; how: number }>(),
    there = new Map(results.map(m => [m.id, m]));
  // There already is done only when it is the same one.
  const missing = messages.filter(m => {
    const is = there.get(m.id);
    return is?.entry !== entry || is.guest !== m.guest || is.how !== how;
  });
  if (!missing.length) return json({ ok: true });
  if (!there.size && !(await isRoom(env, size, g.whose))) fail(413, 'garden.talkFull');
  const n = await env.DB.prepare('SELECT COUNT(*) n FROM dream_garden_messages WHERE garden=? AND gen=? AND entry=?')
    .bind(id, gen, entry)
    .first<{ n: number }>();
  if (n!.n > GARDEN.talkEntry - messages.length) fail(400, 'talk.full', { max: GARDEN.talkEntry });
  return fail(409, 'garden.changed');
}

/** PUT /api/garden/:id/rotation/messages: some messages under the next key. All but their bytes is copied from the present ones. */
export async function rotateMessages(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const { g } = await opened(env, req, id),
    x = only(b, ['format', 'rotation', 'messages']);
  knows(x.format);
  const rotation = typeof x.rotation === 'string' ? x.rotation : bad(),
    messages = list(x.messages, GARDEN.talkBatch, y => {
      const m = only(y, ['id', 'data']);
      return { id: gardenId(m.id), data: sealedText(m.data, GARDEN.messageBytes) };
    });
  if (!messages.length) bad();
  // Its size may change: whoever wrote it may have sealed it another way. What bounds each of them is above.
  const r = await env.DB.prepare(`WITH x(id, data) AS (VALUES ${messages.map(() => '(?,?)').join(',')})
    INSERT INTO dream_garden_messages (garden, gen, id, entry, pos, guest, since, how, created, bytes, data)
    SELECT m.garden, m.gen+1, m.id, m.entry, m.pos, m.guest, m.since, m.how, m.created, length(x.data), x.data
    FROM x JOIN dream_garden_messages m ON m.id=x.id JOIN dream_gardens g ON g.id=m.garden AND g.gen=m.gen
    WHERE g.id=? AND g.rotation=?
      AND EXISTS (SELECT 1 FROM dream_garden_entries e WHERE e.garden=m.garden AND e.gen=m.gen+1 AND e.id=m.entry)
    ON CONFLICT (garden, gen, id) DO UPDATE SET bytes=excluded.bytes, data=excluded.data`)
    .bind(...messages.flatMap(m => [m.id, m.data]), g.id, rotation)
    .run();
  if (r.meta.changes !== messages.length) fail(409, 'garden.changed');
  return json({ ok: true });
}
