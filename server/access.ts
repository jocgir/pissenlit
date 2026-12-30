// Who sees a dream. Only its owner ever changes it; the others only read.
//
// - « list »: whoever the whole list is shared with, and whoever holds the secret link;
// - « some »: only the groups, families and people chosen for that dream, never the secret link;
// - « private », to sort (inbox) or deleted: its owner alone.
// The journal goes to someone else only through a share that says so (`journalOf`), never by the secret link. When several shares
// reach the same person, one that gives it is enough.
//
// Pissenlit keeps only the ids it is shared with. Who is in a group or a family is read in Potluck's database at each
// request, so someone who leaves loses access, and a newcomer gains it.
import type { PartnerView, ShareGroup, ShareKind, ShareTarget, ShareView } from '../shared/api.ts';
import { LIMITS } from '../shared/dream.ts';
import { MINE, locale, type Lang } from 'descaps-common';
import { fail, inJson, now } from './util.ts';
import type { Account } from './account.ts';
import type { Env } from './types.ts';

const KINDS: readonly ShareKind[] = ['group', 'family', 'member'];
const uniq = (xs: string[]): string[] => [...new Set(xs)];

/** A row of dream_shares, without its owner. */
export interface ShareRow {
  dream_id: string;
  kind: ShareKind;
  target: string;
  group_id: string;
  /** As in dream_shares: null, an instant, or empty for the whole journal. */
  journal: string | null;
}
/** Where someone stands in Potluck: their groups, their member rows, and every id a share may name for them. */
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
  return reachOf(env.PL, ms.results);
}
/**
 * What a person of one of my groups reaches, for « See as… »: with their account, everywhere they belong; without one
 * yet, as that member alone.
 */
export async function reachOfMember(env: Env, me: Account, memberId: string): Promise<Reach> {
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
/**
 * The SQL condition « someone with these targets reads note n of dream d », for a dream they see (`visible`): through a share
 * that shows it to them, not kept for its owner alone, and written since the journal is shared there unless it is whole.
 */
export function journalOf(targets: string[]): { where: string; binds: string[] } {
  return {
    where: `(n.alone=0 AND d.audience IN ('list','some') AND EXISTS (SELECT 1 FROM dream_shares s WHERE s.owner=d.owner
      AND s.dream_id=CASE d.audience WHEN 'list' THEN '' ELSE d.id END AND s.target ${inJson}
      AND s.journal IS NOT NULL AND n.created>=s.journal))`,
    binds: [JSON.stringify(targets)],
  };
}
const SHOWN = 'd.inbox=0 AND d.deleted IS NULL';
/** The same for whoever holds the list's secret link: what follows the list, nothing else. */
export const BY_LINK = `(${SHOWN} AND d.audience='list')`;

/**
 * The shares chosen, checked: each one of my groups, or a family or an active person of one. Anything in a group that is
 * not mine is refused; a family or a person no longer in Potluck is dropped. The journal goes with one only when it is said.
 */
export async function chosenShares(env: Env, me: Account, dreamId: string, raw: unknown): Promise<ShareRow[]> {
  if (!Array.isArray(raw) || raw.length > LIMITS.shares) fail(400, 'share.bad');
  const wanted = new Map<string, ShareKind>(),
    journals = new Map<string, unknown>();
  for (const x of raw as (Partial<ShareTarget> | null)[]) {
    if (!x || typeof x.id !== 'string' || !x.id || !KINDS.includes(x.kind as ShareKind)) return fail(400, 'share.bad');
    wanted.set(x.id, x.kind as ShareKind);
    journals.set(x.id, x.journal);
  }
  if (!wanted.size) return [];
  const was = new Map(
    (
      await env.DB.prepare('SELECT target, journal FROM dream_shares WHERE owner=? AND dream_id=?')
        .bind(me.id, dreamId)
        .all<{ target: string; journal: string | null }>()
    ).results.map(r => [r.target, r.journal]),
  );
  const at = now(),
    journalFor = (id: string): string | null => {
      const j = journals.get(id);
      return j === 'all' ? '' : j === 'new' ? at : j === 'keep' ? (was.get(id) ?? null) : null;
    };
  const db = env.PL ?? fail(403, 'share.notMine'),
    mine = (await reach(env, me.id)).groups,
    out: ShareRow[] = [];
  const ids = (k: ShareKind) => [...wanted].filter(([, kind]) => kind === k).map(([id]) => id);
  const add = (kind: ShareKind, target: string, group_id: string): void => {
    if (!mine.includes(group_id)) fail(403, 'share.notMine');
    out.push({ dream_id: dreamId, kind, target, group_id, journal: journalFor(target) });
  };
  for (const g of ids('group')) add('group', g, g);
  for (const [kind, sql] of [
    ['family', 'SELECT id, group_id FROM families WHERE id'],
    ['member', 'SELECT id, group_id FROM members WHERE active=1 AND in_memory=0 AND id'],
  ] as const) {
    const list = ids(kind);
    if (!list.length) continue;
    const found = await db.prepare(`${sql} ${inJson}`).bind(JSON.stringify(list)).all<{ id: string; group_id: string }>();
    for (const x of found.results) add(kind, x.id, x.group_id);
  }
  return out;
}
/** The statements that make the list's (dreamId '') or a dream's shares exactly these rows. */
export const shareStmts = (env: Env, owner: string, dreamId: string, rows: ShareRow[]): D1PreparedStatement[] => [
  env.DB.prepare('DELETE FROM dream_shares WHERE owner=? AND dream_id=?').bind(owner, dreamId),
  ...rows.map(s =>
    env.DB.prepare('INSERT OR IGNORE INTO dream_shares (owner, dream_id, kind, target, group_id, journal) VALUES (?,?,?,?,?,?)').bind(
      owner,
      dreamId,
      s.kind,
      s.target,
      s.group_id,
      s.journal,
    ),
  ),
];

/** An owner's shares with their names, by dream ('' for the list). One that no longer reaches anyone is left out. */
export async function shareViews(env: Env, owner: string, lang: Lang): Promise<Map<string, ShareView[]>> {
  const rows = (
    await env.DB.prepare('SELECT dream_id, kind, target, group_id, journal FROM dream_shares WHERE owner=?').bind(owner).all<ShareRow>()
  ).results;
  const out = new Map<string, ShareView[]>();
  if (!rows.length || !env.PL) return out;
  const names = new Map<string, string>(),
    ids = JSON.stringify(uniq(rows.flatMap(r => [r.target, r.group_id])));
  for (const from of ['groups WHERE', 'families WHERE', 'members WHERE active=1 AND'])
    for (const x of (await env.PL.prepare(`SELECT id, name FROM ${from} id ${inJson}`).bind(ids).all<{ id: string; name: string }>())
      .results)
      names.set(x.id, x.name);
  const cmp = new Intl.Collator(locale(lang)).compare;
  for (const r of rows) {
    const name = names.get(r.target),
      group = names.get(r.group_id);
    if (name && group)
      out.set(r.dream_id, [
        ...(out.get(r.dream_id) ?? []),
        { kind: r.kind, id: r.target, name, group, journal: r.journal === '' ? 'all' : r.journal },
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
