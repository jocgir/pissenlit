// Who sees a dream. Only its owner ever changes it; the others only read.
//
// - « list »: whoever the whole list is shared with, and whoever holds the secret link;
// - « some »: only the groups, families and people chosen for that dream, never the secret link;
// - « private », to sort (inbox) or deleted: its owner alone.
// The journal is its owner's, unless a share says it is read too (« journal »), and then only the notes meant for that share
// (dream_note_readers). Someone reached by several shares reads what any one of them gives. Never through the secret link.
// Those who see a dream may talk about it, never by the secret link either (server/talk.ts).
//
// Pissenlit keeps only the ids it is shared with. Who is in a group or a family is read in Potluck's database at each
// request, so someone who leaves loses access, and a newcomer gains it.
import type {
  GuestView,
  JournalInput,
  JournalNote,
  Note,
  PartnerView,
  ShareGroup,
  ShareInput,
  ShareKind,
  ShareView,
} from '../shared/api.ts';
import { GUEST, LIMITS } from '../shared/dream.ts';
import { MINE, locale, type Lang } from 'descaps-common';
import { becameOf, guestOfMine, guestsOf, guestTargets } from './guests.ts';
import { fail, inJson, parseList } from './util.ts';
import type { Account } from './account.ts';
import type { Env } from './types.ts';

const KINDS: readonly ShareKind[] = ['group', 'family', 'member', 'guest'];
/** How a share's kind is written: the table knows no guest (migrations/0015); their id says it. */
export const written = (kind: ShareKind): ShareKind => (kind === 'guest' ? 'member' : kind);
export const kindOf = (r: Pick<ShareRow, 'kind' | 'target'>): ShareKind => (r.target.startsWith(GUEST) ? 'guest' : r.kind);
const uniq = (xs: string[]): string[] => [...new Set(xs)];

/** A row of dream_shares, without its owner. */
export interface ShareRow {
  dream_id: string;
  kind: ShareKind;
  target: string;
  group_id: string;
}
/** A share as asked for. `journal`: null for a journal kept private; `keep`: as it is now, never turned on by it. */
interface ShareWanted extends ShareRow {
  journal: JournalInput | null;
  /** Whether they see the priorities; undefined: as it is now. */
  ranks?: boolean;
}
/** Where someone stands in Potluck: their groups, their member rows, and every id a share may name for them, as a guest too. */
export interface Reach {
  groups: string[];
  members: string[];
  targets: string[];
}

async function reachOf(db: D1Database, ms: { id: string; group_id: string }[]): Promise<Reach> {
  const members = ms.map(m => m.id),
    groups = uniq(ms.map(m => m.group_id));
  const families = members.length
    ? (
        await db
          .prepare(`SELECT family_id FROM member_families WHERE member_id ${inJson}`)
          .bind(JSON.stringify(members))
          .all<{ family_id: string }>()
      ).results.map(f => f.family_id)
    : [];
  return { groups, members, targets: uniq([...groups, ...families, ...members]) };
}
export async function reach(env: Env, accountId: string): Promise<Reach> {
  if (!env.PL) return { groups: [], members: [], targets: [] };
  const ms = await env.PL.prepare(`SELECT m.id, m.group_id FROM members m WHERE m.active=1 AND ${MINE}`)
    .bind(accountId)
    .all<{ id: string; group_id: string }>();
  const [at, invited] = await Promise.all([reachOf(env.PL, ms.results), guestTargets(env, accountId)]);
  return { ...at, targets: [...at.targets, ...invited] };
}
/**
 * What a person of one of my groups reaches, for « See as… »: with their account, everywhere they belong; without one
 * yet, as that member alone. The same for a guest; one who has not accepted, as they would see it: whether the address has an
 * account is not said.
 */
export async function reachOfMember(env: Env, me: Account, memberId: string): Promise<Reach> {
  if (memberId.startsWith(GUEST)) {
    const account = await guestOfMine(env, me, memberId);
    return account ? await reach(env, account) : { groups: [], members: [], targets: [memberId] };
  }
  const { member, account } = await memberOfMine(env, me, memberId);
  const all = account ? await reach(env, account) : null;
  return all?.members.includes(member.id) ? all : reachOf(env.PL!, [member]);
}
/** An active person of one of my groups, and their account when they have one; 404 otherwise. */
export async function memberOfMine(
  env: Env,
  me: Account,
  memberId: string,
): Promise<{ member: { id: string; group_id: string }; account: string | null; email: string | null }> {
  const db = env.PL ?? fail(404, 'share.bad');
  const m = await db
    .prepare('SELECT id, group_id, email, account_id FROM members WHERE id=? AND active=1')
    .bind(memberId)
    .first<{ id: string; group_id: string; email: string | null; account_id: string | null }>();
  if (!m || !(await reach(env, me.id)).groups.includes(m.group_id)) return fail(404, 'share.bad');
  const byEmail = m.email
    ? await db.prepare('SELECT account_id FROM account_emails WHERE email=lower(?)').bind(m.email).first<{ account_id: string }>()
    : null;
  return { member: m, account: byEmail?.account_id ?? (m.email ? null : m.account_id), email: m.email?.toLowerCase() || null };
}

const SHOWN = 'd.inbox=0 AND d.deleted IS NULL';
/** The SQL condition « someone with these targets sees dream d », and its values. The owner is not a case of it. */
export function visible(targets: string[]): { where: string; binds: string[] } {
  const t = JSON.stringify(targets);
  const shared = (dream: string) =>
    `EXISTS (SELECT 1 FROM dream_shares s WHERE s.owner=d.owner AND s.dream_id=${dream} AND s.target ${inJson})`;
  return {
    where: `(${SHOWN} AND ((d.audience='list' AND ${shared("''")}) OR (d.audience='some' AND ${shared('d.id')})))`,
    binds: [t, t],
  };
}
/** Whether dream d is shared with anyone who signs in: with its own people, or with the list's; the secret link is none. */
export const SHARED = `(${SHOWN} AND d.audience<>'private' AND EXISTS (SELECT 1 FROM dream_shares s
  WHERE s.owner=d.owner AND s.dream_id=CASE d.audience WHEN 'list' THEN '' ELSE d.id END))`;
/** The same for whoever holds the list's secret link: what follows the list, nothing else. */
export const BY_LINK = `(${SHOWN} AND d.audience='list')`;

/** The shares dream d follows: the list's (''), its own, or none. */
const SCOPE = "CASE d.audience WHEN 'list' THEN '' WHEN 'some' THEN d.id END";
/** From the shares that read note n of dream d now. The owner's page and the readers' both go by it. */
const NOTE_SHARES = `FROM dream_note_readers r JOIN dream_shares s ON s.owner=d.owner AND s.dream_id=r.scope AND s.target=r.target
  WHERE r.note_id=n.id AND r.scope=${SCOPE} AND s.journal=1 AND n.alone=0 AND ${SHOWN}`;

/** My own notes, of the dreams d that `where` gives, by dream, the last one first; each with who reads it. */
export async function ownNotes(env: Env, where: string, binds: string[]): Promise<Map<string, Note[]>> {
  const rows =
    await env.DB.prepare(`SELECT n.dream_id, n.id, n.text, n.created, n.alone, (SELECT json_group_array(s.target) ${NOTE_SHARES}) readers
    FROM dream_notes n JOIN dreams d ON d.id=n.dream_id WHERE ${where} ORDER BY n.created DESC`)
      .bind(...binds)
      .all<{ dream_id: string; id: string; text: string; created: string; alone: number; readers: string }>();
  const out = new Map<string, Note[]>();
  for (const { dream_id, alone, readers, ...n } of rows.results)
    out.set(dream_id, [...(out.get(dream_id) ?? []), { ...n, alone: !!alone, readers: parseList<string>(readers) }]);
  return out;
}
/** The notes someone with these targets reads in an owner's dreams, by dream, the last one first. */
export async function sharedNotes(env: Env, owner: string, targets: string[]): Promise<Map<string, JournalNote[]>> {
  const { where, binds } = visible(targets);
  const rows = await env.DB.prepare(`SELECT n.dream_id, n.text, n.created FROM dream_notes n JOIN dreams d ON d.id=n.dream_id
    WHERE d.owner=? AND ${where} AND EXISTS (SELECT 1 ${NOTE_SHARES} AND s.target ${inJson}) ORDER BY n.created DESC`)
    .bind(owner, ...binds, JSON.stringify(targets))
    .all<JournalNote & { dream_id: string }>();
  const out = new Map<string, JournalNote[]>();
  for (const { dream_id, ...n } of rows.results) out.set(dream_id, [...(out.get(dream_id) ?? []), n]);
  return out;
}
/** Opens a note to those of these shares that read the journal now: the ones its owner had on screen, never another. */
export const readersStmt = (env: Env, dream: string, note: string, readers: string[]): D1PreparedStatement =>
  env.DB.prepare(`INSERT OR IGNORE INTO dream_note_readers (note_id, scope, target) SELECT n.id, s.dream_id, s.target
    FROM dream_notes n JOIN dreams d ON d.id=n.dream_id JOIN dream_shares s ON s.owner=d.owner AND s.dream_id=${SCOPE}
    WHERE d.id=? AND n.id=? AND n.alone=0 AND ${SHOWN} AND s.journal=1 AND s.target ${inJson}`).bind(dream, note, JSON.stringify(readers));

function journalWanted(x: unknown): JournalInput | null {
  if (x === undefined || x === null) return null;
  if (x === 'keep') return x;
  const notes = (x as { notes?: unknown }).notes;
  return Array.isArray(notes) && notes.every(n => typeof n === 'string') ? { notes } : fail(400, 'share.bad');
}
/** The shares a request asks for, each once; not yet whether one may share with them. */
type Asked = { kind: ShareKind; id: string; journal: JournalInput | null; ranks?: boolean };
export function sharesAsked(raw: unknown): Asked[] {
  if (!Array.isArray(raw) || raw.length > LIMITS.shares) return fail(400, 'share.bad');
  const out = new Map<string, Asked>();
  for (const x of raw as (Partial<ShareInput> | null)[]) {
    if (!x || typeof x.id !== 'string' || !x.id || !KINDS.includes(x.kind as ShareKind)) return fail(400, 'share.bad');
    if (x.ranks !== undefined && typeof x.ranks !== 'boolean') return fail(400, 'share.bad');
    out.set(x.id, { kind: x.kind as ShareKind, id: x.id, journal: journalWanted(x.journal), ranks: x.ranks });
  }
  return [...out.values()];
}
/**
 * The group each of these is in: one of my groups, or a family or an active person of one; or none, for a guest of mine. Anything in a group that is not
 * mine is refused; a family or a person no longer in Potluck is left out.
 */
export async function targetsOfMine(env: Env, me: Account, wanted: Map<string, ShareKind>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!wanted.size) return out;
  const db = env.PL ?? fail(403, 'share.notMine'),
    mine = (await reach(env, me.id)).groups;
  const ids = (k: ShareKind) => [...wanted].filter(([, kind]) => kind === k).map(([id]) => id);
  const add = (target: string, group_id: string): void => {
    if (!mine.includes(group_id)) fail(403, 'share.notMine');
    out.set(target, group_id);
  };
  for (const g of ids('group')) add(g, g);
  if (ids('guest').length) {
    const guests = await guestsOf(env, me.id);
    // One who left, or whose invitation is over, is left out like a person no longer in Potluck.
    for (const id of ids('guest')) if (guests.has(id)) out.set(id, GUEST);
  }
  for (const [kind, sql] of [
    ['family', 'SELECT id, group_id FROM families WHERE id'],
    ['member', 'SELECT id, group_id FROM members WHERE active=1 AND in_memory=0 AND id'],
  ] as const) {
    const list = ids(kind);
    if (!list.length) continue;
    const found = await db.prepare(`${sql} ${inJson}`).bind(JSON.stringify(list)).all<{ id: string; group_id: string }>();
    for (const x of found.results) add(x.id, x.group_id);
  }
  return out;
}
/** The shares chosen for the list (dreamId '') or a dream, checked (targetsOfMine). */
export async function chosenShares(env: Env, me: Account, dreamId: string, raw: unknown): Promise<ShareWanted[]> {
  const read = sharesAsked(raw),
    became = read.some(x => x.kind === 'guest') ? await becameOf(env, me.id) : new Map<string, string>(),
    // A guest who became another since the page was read: that one, unless it is chosen too.
    asked = read.flatMap(x => {
      const id = became.get(x.id) ?? x.id;
      return id !== x.id && read.some(y => y !== x && (became.get(y.id) ?? y.id) === id && (y.id === id || y.id < x.id))
        ? []
        : [{ ...x, id }];
    }),
    groups = await targetsOfMine(env, me, new Map(asked.map(x => [x.id, x.kind])));
  // « As it is » was said of another journal than the one they read now, which may have more notes opened.
  if (read.some(x => x.journal === 'keep' && became.has(x.id) && !read.some(y => y.id === became.get(x.id)))) fail(409, 'share.changed');
  return asked.flatMap(({ kind, id, journal, ranks }) =>
    groups.has(id) ? [{ dream_id: dreamId, kind: written(kind), target: id, group_id: groups.get(id)!, journal, ranks }] : [],
  );
}
/**
 * The statements that make the list's (dreamId '') or a dream's shares exactly these rows. A journal no longer shared, or
 * shared anew, takes back every note it had opened; then a new one opens those chosen, if they are of a dream it reaches.
 */
export function shareStmts(env: Env, owner: string, dreamId: string, rows: ShareWanted[]): D1PreparedStatement[] {
  const targets = (l: ShareWanted[]): string => JSON.stringify(l.map(s => s.target)),
    fresh = rows.filter(s => s.journal && s.journal !== 'keep');
  return [
    env.DB.prepare(`DELETE FROM dream_shares WHERE owner=? AND dream_id=? AND target NOT ${inJson}`).bind(owner, dreamId, targets(rows)),
    env.DB.prepare(`UPDATE dream_shares SET journal=0 WHERE owner=? AND dream_id=? AND target NOT ${inJson}`).bind(
      owner,
      dreamId,
      targets(rows.filter(s => s.journal === 'keep')),
    ),
    env.DB.prepare(`DELETE FROM dream_note_readers WHERE scope=?2
      AND note_id IN (SELECT n.id FROM dream_notes n JOIN dreams d ON d.id=n.dream_id WHERE d.owner=?1)
      AND target NOT IN (SELECT target FROM dream_shares WHERE owner=?1 AND dream_id=?2 AND journal=1)`).bind(owner, dreamId),
    ...rows.map(s =>
      env.DB.prepare(`INSERT INTO dream_shares (owner, dream_id, kind, target, group_id) VALUES (?,?,?,?,?)
        ON CONFLICT (owner, dream_id, target) DO UPDATE SET kind=excluded.kind, group_id=excluded.group_id`).bind(
        owner,
        dreamId,
        s.kind,
        s.target,
        s.group_id,
      ),
    ),
    // The priorities are the list's: a dream shared by itself has no choice of its own.
    ...[true, false].flatMap(on => {
      const said = dreamId ? [] : rows.filter(s => s.ranks === on);
      return said.length
        ? [
            env.DB.prepare(`UPDATE dream_shares SET ranks=? WHERE owner=? AND dream_id='' AND target ${inJson}`).bind(
              Number(on),
              owner,
              targets(said),
            ),
          ]
        : [];
    }),
    ...(fresh.length
      ? [
          env.DB.prepare(`UPDATE dream_shares SET journal=1 WHERE owner=? AND dream_id=? AND target ${inJson}`).bind(
            owner,
            dreamId,
            targets(fresh),
          ),
        ]
      : []),
    ...fresh.flatMap(s => {
      const notes = (s.journal as { notes: string[] }).notes;
      return notes.length
        ? [
            env.DB.prepare(`INSERT OR IGNORE INTO dream_note_readers (note_id, scope, target) SELECT n.id, ?2, ?3
              FROM dream_notes n JOIN dreams d ON d.id=n.dream_id WHERE d.owner=?1 AND ${SCOPE}=?2 AND ${SHOWN} AND n.alone=0
                AND n.id IN (SELECT value FROM json_each(?4))`).bind(owner, dreamId, s.target, JSON.stringify(notes)),
          ]
        : [];
    }),
  ];
}

/** An owner's shares with their names, by dream ('' for the list). One that no longer reaches anyone is left out. */
export async function shareViews(env: Env, owner: string, lang: Lang): Promise<Map<string, ShareView[]>> {
  const rows = (
    await env.DB.prepare('SELECT dream_id, kind, target, group_id, journal, ranks FROM dream_shares WHERE owner=?')
      .bind(owner)
      .all<ShareRow & { journal: number; ranks: number }>()
  ).results;
  const out = new Map<string, ShareView[]>();
  if (!rows.length || !env.PL) return out;
  const names = new Map<string, string>(),
    ids = JSON.stringify(uniq(rows.flatMap(r => [r.target, r.group_id])));
  for (const from of ['groups WHERE', 'families WHERE', 'members WHERE active=1 AND'])
    for (const x of (await env.PL.prepare(`SELECT id, name FROM ${from} id ${inJson}`).bind(ids).all<{ id: string; name: string }>())
      .results)
      names.set(x.id, x.name);
  const cmp = new Intl.Collator(locale(lang)).compare,
    guests = rows.some(r => r.target.startsWith(GUEST)) ? await guestsOf(env, owner) : new Map<string, GuestView>();
  for (const r of rows) {
    const guest = guests.get(r.target);
    if (guest)
      out.set(r.dream_id, [...(out.get(r.dream_id) ?? []), { kind: 'guest', group: '', journal: !!r.journal, ranks: !!r.ranks, ...guest }]);
    const name = names.get(r.target),
      group = names.get(r.group_id);
    if (name && group)
      out.set(r.dream_id, [
        ...(out.get(r.dream_id) ?? []),
        { kind: r.kind, id: r.target, name, group, journal: !!r.journal, ranks: !!r.ranks },
      ]);
  }
  for (const l of out.values()) l.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || cmp(a.name, b.name));
  return out;
}

/**
 * GET /api/partners: my partner, as the groups' organizers declared them (Potluck's `partners`, read at each request and never
 * written). Several only when my groups say different people. The answer holds nothing on anyone else's couple.
 */
export async function partnersOf(env: Env, me: Account): Promise<PartnerView[]> {
  const at = await reach(env, me.id);
  if (!at.members.length || !env.PL) return [];
  // The same person may be in several of my groups: by their account, or by their address until they have one.
  const people = (
    await env.PL.prepare(
      `SELECT m.id, m.name, g.name place, p.member_id IS NOT NULL mine,
        COALESCE(a.account_id, lower(NULLIF(m.email,'')), m.account_id, m.id) who
      FROM members m JOIN groups g ON g.id=m.group_id
        LEFT JOIN account_emails a ON a.email=lower(m.email)
        LEFT JOIN partners p ON p.partner_id=m.id AND p.member_id ${inJson}
      WHERE m.active=1 AND m.in_memory=0 AND m.group_id ${inJson} ORDER BY mine DESC, g.name, m.id`,
    )
      .bind(JSON.stringify(at.members), JSON.stringify(at.groups))
      .all<{ id: string; name: string; place: string; mine: number; who: string }>()
  ).results;
  const out = new Map<string, PartnerView>();
  for (const x of people) {
    const known = out.get(x.who);
    if (known) known.ids.push(x.id);
    else if (x.mine && x.who !== me.id && !at.members.includes(x.id)) out.set(x.who, { ids: [x.id], name: x.name, group: x.place });
  }
  return [...out.values()];
}

/** Whether someone with these targets sees an owner's priorities: a share of the list says so. */
export const seesRanks = async (env: Env, owner: string, targets: string[]): Promise<boolean> =>
  !!(await env.DB.prepare(`SELECT 1 FROM dream_shares WHERE owner=? AND dream_id='' AND ranks=1 AND target ${inJson}`)
    .bind(owner, JSON.stringify(targets))
    .first());

/** GET /api/share-options: my groups, each with its families and its active people (me apart), for the picker. */
export async function shareOptions(env: Env, me: Account, lang: Lang): Promise<ShareGroup[]> {
  const at = await reach(env, me.id);
  if (!at.groups.length || !env.PL) return [];
  const gs = JSON.stringify(at.groups),
    cmp = new Intl.Collator(locale(lang)).compare;
  type Row = { id: string; group_id: string; name: string };
  const [groups, families, people] = (
    await env.PL.batch<Row>([
      env.PL.prepare(`SELECT id, id group_id, name FROM groups WHERE id ${inJson}`).bind(gs),
      env.PL.prepare(`SELECT id, group_id, name FROM families WHERE group_id ${inJson} ORDER BY pos, name`).bind(gs),
      env.PL.prepare(`SELECT id, group_id, name FROM members WHERE active=1 AND in_memory=0 AND group_id ${inJson}`).bind(gs),
    ])
  ).map(r => r.results);
  const of = (list: Row[], g: string) => list.filter(x => x.group_id === g).map(x => ({ id: x.id, name: x.name }));
  return groups
    .map(g => ({
      id: g.id,
      name: g.name,
      families: of(families, g.id),
      members: of(
        people.filter(p => !at.members.includes(p.id)),
        g.id,
      ).sort((a, b) => cmp(a.name, b.name)),
    }))
    .sort((a, b) => cmp(a.name, b.name));
}
