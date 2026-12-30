// « Who sees what »: the visibility of several of my dreams changed at once, and put back as it was. Each dream is named as the
// page read it (`updated`): one changed elsewhere since, gone, or put back to sort, is left as it is, and the page is told which
// ones were done. Whom they are shared with is all right or nothing changes.
import type { AudienceResult, JournalInput, ShareInput, ShareKind } from '../shared/api.ts';
import { AUDIENCES, LIMITS, type Audience } from '../shared/dream.ts';
import type { Lang } from 'descaps-common';
import { needAccount } from './account.ts';
import { kindOf, shareViews, sharesAsked, targetsOfMine, written } from './access.ts';
import type { Body, Env } from './types.ts';
import { fail, json, now, parseList } from './util.ts';

/** One of a dream's own shares before the change; of the last statement, only the id. */
interface Row {
  id: string;
  kind: ShareKind;
  target: string;
  journal: number;
  notes: string;
}
/** These dreams get this visibility, and these shares when it is « some ». */
interface AudienceSet {
  audience: Audience;
  dreams: { id: string; updated: string }[];
  shares: { kind: ShareKind; target: string; group_id: string; journal: JournalInput | null }[];
  /** To follow my list: every target it had when it was checked, and whether its secret link was told of. */
  known?: string[];
  link?: boolean;
}
const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every(y => typeof y === 'string');

async function setsIn(env: Env, me: Parameters<typeof targetsOfMine>[1], raw: unknown): Promise<AudienceSet[]> {
  if (!Array.isArray(raw) || raw.length > LIMITS.dreams) return fail(400, 'dream.bad');
  const seen = new Set<string>(),
    wanted = new Map<string, ShareKind>();
  const sets = (raw as (Record<string, unknown> | null)[]).map(s => {
    const audience = s?.audience as Audience;
    if (!AUDIENCES.includes(audience) || !Array.isArray(s?.dreams)) return fail(400, 'dream.bad');
    const dreams = (s.dreams as ({ id?: unknown; updated?: unknown } | null)[]).map(d => {
      if (typeof d?.id !== 'string' || typeof d.updated !== 'string' || seen.has(d.id)) return fail(400, 'dream.bad');
      seen.add(d.id);
      return { id: d.id, updated: d.updated };
    });
    const shares = audience === 'some' ? sharesAsked(s.shares) : [];
    for (const x of shares) {
      if (wanted.has(x.id) && wanted.get(x.id) !== x.kind) fail(400, 'share.bad');
      wanted.set(x.id, x.kind);
    }
    return { audience, dreams, shares };
  });
  if (seen.size > LIMITS.dreams) fail(400, 'dream.bad');
  const groups = await targetsOfMine(env, me, wanted);
  // Dropped in silence, someone no longer in Potluck would be believed to see them.
  if (groups.size < wanted.size) fail(409, 'share.changed');
  return sets.map(s => ({
    ...s,
    shares: s.shares.map(x => ({ kind: written(x.kind), target: x.id, group_id: groups.get(x.id)!, journal: x.journal })),
  }));
}

/** ?1: the owner; ?2: the sets, in JSON. The dreams asked for that are still as the page read them, `x`, in their set `s`.
 *  None follows a list opened to someone more since it was checked, a moment before.
 *  CROSS JOIN: SQLite then goes through the sets once, rather than once per dream of mine. */
const ASKED = `json_each(?2) s, json_each(s.value, '$.dreams') j
  CROSS JOIN dreams x ON x.id=j.value->>'id' AND x.updated=j.value->>'updated' AND x.owner=?1 AND x.inbox=0 AND x.deleted IS NULL
    AND (s.value->>'audience'<>'list' OR NOT (
      EXISTS (SELECT 1 FROM dream_shares l WHERE l.owner=?1 AND l.dream_id='' AND l.target NOT IN (SELECT value FROM json_each(s.value, '$.known')))
      OR EXISTS (SELECT 1 FROM dream_lists l WHERE l.owner=?1 AND l.link IS NOT NULL AND NOT s.value->>'link')))`;
const CHOSEN = `SELECT x.id FROM ${ASKED}`;
/** The shares they are to have, `w`: (dream, target) for those whose journal is so. */
const wantedShares = (journal = 'TRUE'): string =>
  `SELECT x.id, w.value->>'target' FROM ${ASKED}, json_each(s.value, '$.shares') w WHERE ${journal}`;
const KEEP = "w.value->>'journal'='keep'";
/** Read through my list until now: the same person or group goes on reading the same notes, by the dream's own share. */
const CARRIED = `${KEEP} AND x.audience='list'
  AND EXISTS (SELECT 1 FROM dream_shares l WHERE l.owner=?1 AND l.dream_id='' AND l.target=w.value->>'target' AND l.journal=1)`;
const OPENED = "json_type(w.value, '$.journal')='object'";

/**
 * PUT /api/list/audience { sets, list? }. `list`: whom the page said my list is shared with, needed to make a dream follow it:
 * shared with someone else since, nothing changes. The rules for the journal are those of one dream (access.ts, shareStmts).
 */
export async function saveAudience(env: Env, req: Request, b: Body, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req),
    sets = await setsIn(env, me, b.sets);
  if (sets.some(s => s.audience === 'list')) {
    const told = b.list as { shares?: unknown; link?: unknown } | undefined;
    if (!strings(told?.shares)) return fail(400, 'dream.bad');
    const shares = (await shareViews(env, me.id, lang)).get('') ?? [],
      row = await env.DB.prepare('SELECT link FROM dream_lists WHERE owner=?').bind(me.id).first<{ link: string | null }>();
    if (shares.some(s => !(told.shares as string[]).includes(s.id)) || (row?.link && told.link !== true)) fail(409, 'share.changed');
    const known = (
      await env.DB.prepare("SELECT target FROM dream_shares WHERE owner=? AND dream_id=''").bind(me.id).all<{ target: string }>()
    ).results.map(x => x.target);
    for (const s of sets) if (s.audience === 'list') Object.assign(s, { known, link: told.link === true });
  }
  const updated = now(),
    all = JSON.stringify(sets);
  const run = (sql: string): D1PreparedStatement => env.DB.prepare(sql).bind(me.id, all);
  // The dreams come last: until then they are still as the page read them, which is what chooses them.
  const steps = await env.DB.batch<Row>([
      // As they were, to come back to: read here, a note written a moment before is not forgotten.
      run(`SELECT x.id, o.kind, o.target, o.journal, (SELECT json_group_array(r.note_id) FROM dream_note_readers r
          JOIN dream_notes n ON n.id=r.note_id AND n.dream_id=x.id WHERE r.scope=x.id AND r.target=o.target) notes
        FROM ${ASKED} JOIN dream_shares o ON o.owner=?1 AND o.dream_id=x.id WHERE x.audience='some'`),
      run(`DELETE FROM dream_shares WHERE owner=?1 AND dream_id IN (${CHOSEN}) AND (dream_id, target) NOT IN (${wantedShares()})`),
      run(
        `UPDATE dream_shares SET journal=0 WHERE owner=?1 AND dream_id IN (${CHOSEN}) AND (dream_id, target) NOT IN (${wantedShares(KEEP)})`,
      ),
      run(`DELETE FROM dream_note_readers WHERE scope IN (${CHOSEN}) AND note_id IN (SELECT id FROM dream_notes WHERE dream_id IN (${CHOSEN}))
        AND (scope, target) NOT IN (SELECT dream_id, target FROM dream_shares WHERE owner=?1 AND journal=1)`),
      run(`INSERT INTO dream_shares (owner, dream_id, kind, target, group_id)
        SELECT ?1, x.id, w.value->>'kind', w.value->>'target', w.value->>'group_id' FROM ${ASKED}, json_each(s.value, '$.shares') w WHERE TRUE
        ON CONFLICT (owner, dream_id, target) DO UPDATE SET kind=excluded.kind, group_id=excluded.group_id`),
      run(`UPDATE dream_shares SET journal=1 WHERE owner=?1 AND (dream_id, target) IN (${wantedShares(OPENED)})`),
      run(`INSERT OR IGNORE INTO dream_note_readers (note_id, scope, target) SELECT n.id, x.id, w.value->>'target'
        FROM ${ASKED}, json_each(s.value, '$.shares') w, json_each(w.value, '$.journal.notes') k
          JOIN dream_notes n ON n.id=k.value AND n.dream_id=x.id WHERE ${OPENED} AND n.alone=0`),
      run(`UPDATE dream_shares SET journal=1 WHERE owner=?1 AND (dream_id, target) IN (${wantedShares(CARRIED)})`),
      run(`INSERT OR IGNORE INTO dream_note_readers (note_id, scope, target) SELECT n.id, x.id, r.target
        FROM ${ASKED}, json_each(s.value, '$.shares') w JOIN dream_notes n ON n.dream_id=x.id AND n.alone=0
          JOIN dream_note_readers r ON r.note_id=n.id AND r.scope='' AND r.target=w.value->>'target' WHERE ${CARRIED}`),
      env.DB.prepare(`UPDATE dreams SET audience=c.audience, updated=?3
        FROM (SELECT x.id, s.value->>'audience' audience FROM ${ASKED}) c WHERE dreams.id=c.id RETURNING dreams.id`).bind(
        me.id,
        all,
        updated,
      ),
    ]),
    was: AudienceResult['was'] = {};
  for (const x of steps[0].results)
    was[x.id] = [
      ...(was[x.id] ?? []),
      { kind: kindOf(x), id: x.target, ...(x.journal ? { journal: { notes: parseList<string>(x.notes) } } : {}) } satisfies ShareInput,
    ];
  return json({ updated, done: steps.at(-1)!.results.map(d => d.id), was } satisfies AudienceResult);
}
