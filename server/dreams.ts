// The dreams and their list: reading them (one's own, a list shared with me, a secret link), and changing one's own.
import type { Deleted, Dream, EraseInput, JournalNote, ListView, Note, ShareView, SharedList, Step } from '../shared/api.ts';
import {
  GUEST,
  AUDIENCES,
  CATEGORIES,
  GARDEN_ID,
  isCategory,
  isOddsTheme,
  ODDS_THEMES,
  readOdds,
  isWhen,
  lastRank,
  LIMITS,
  compareRanks,
  placeBeside,
  placeIn,
  rankOf,
  readDue,
  readSince,
  sinceAt,
  sinceFrom,
  sinceRank,
  STATUSES,
  UNKNOWN,
  whenDay,
  yearless,
  yearOfAge,
  type Audience,
  type Since,
  type Status,
  stepsInOrder,
  toCome,
} from '../shared/dream.ts';
import { imageType } from '../shared/image.ts';
import type { Lang } from 'descaps-common';
import { clip, fail, inJson, json, now, parseList, rid, safeUrl } from './util.ts';
import { displayName, needAccount, type Account } from './account.ts';
import {
  BY_LINK,
  chosenShares,
  ownNotes,
  partnersOf,
  reach,
  reachOfMember,
  readersStmt,
  seesRanks,
  sharedNotes,
  shareOptions,
  shareStmts,
  shareViews,
  visible,
} from './access.ts';
import { birthDate, saveYears, withYears } from './ages.ts';
import { becameOf, guestLists, sweepGuests } from './guests.ts';
import { allCategories, countDreams, gardenPlace, orderIn, ownCategories, place, seenCategories, writeIn, type Own } from './categories.ts';
import { TooBig } from './web.ts';
import { addPhoto, creditPhoto, isKind, orderPhotos, photoResponse, photosOf, removePhoto, webPhoto, type Photos } from './photos.ts';
import { readPage } from './page.ts';
import {
  checkFirst,
  deleteTime,
  firstOf,
  insertTime,
  newTimes,
  stillSo,
  timesOf,
  timesStmt,
  timesView,
  updateTime,
  type TimeRow,
} from './times.ts';
import { noReactionSince } from './reacted.ts';
import { nothingSaidSince, talkStates, unread } from './talk.ts';
import type { Body, DreamRow, Env, ListRow } from './types.ts';

const YEAR = 31_536_000;

const sinceOf = (d: DreamRow): Since =>
  !d.since_known ? UNKNOWN : d.since_age ? { kind: 'age', at: d.since_at, age: d.since_age } : sinceFrom(d.since_kind, d.since_at);
/** A dream as anyone who sees it gets it: never its audience, that others see it, or its place. Its journal and how likely it is are added apart (seen). */
function view(d: DreamRow, categories: Own[], photos?: Photos, times?: TimeRow[]): Dream {
  const c = categories.find(x => x.id === d.custom);
  return {
    id: d.id,
    title: d.title,
    category: d.category,
    custom: c ? { id: c.id, drawing: c.drawing } : null,
    since: sinceOf(d),
    why: d.why,
    url: d.url,
    status: d.status,
    due: d.due,
    dueOn: readDue({ kind: d.due_kind, at: d.due_at, age: d.due_age }),
    doneOn: d.done_on && whenDay(d.done_on),
    thanks: d.thanks,
    memory: d.memory,
    times: timesView(d, times, photos),
    first: firstOf(d),
    again: !!d.again,
    steps: parseList<Step>(d.steps),
    photos: photos?.dream ?? [],
    memoryPhotos: photos?.memory ?? [],
    created: d.created,
  };
}
/** How likely it is, for someone else: only when its owner shows it, and nothing says that there is more. */
function told(d: DreamRow): Pick<Dream, 'odds'> {
  const odds = d.odds_shown && toCome({ status: d.status, again: !!d.again }) ? readOdds({ level: d.odds, theme: d.odds_theme }) : null;
  return odds ? { odds } : {};
}
const ownView = (
  d: DreamRow,
  categories: Own[],
  photos?: Photos,
  times?: TimeRow[],
  shares: ShareView[] = [],
  notes: Note[] = [],
): Dream => ({
  ...view(d, categories, photos, times),
  own: {
    audience: d.audience,
    inbox: !!d.inbox,
    shares,
    notes,
    updated: d.updated,
    odds: readOdds({ level: d.odds, theme: d.odds_theme }),
    oddsShown: !!d.odds_shown && d.odds !== null,
    rank: rankOf(d),
  },
});
const oldest = (rows: DreamRow[]): DreamRow[] =>
  rows.sort((a, b) => sinceRank(sinceOf(a)).localeCompare(sinceRank(sinceOf(b))) || a.created.localeCompare(b.created));

/** My list's row, made at the first visit; its name follows mine in the groups. */
async function myList(env: Env, me: Account): Promise<ListRow> {
  const name = await displayName(env, me);
  await env.DB.prepare(`INSERT INTO dream_lists (owner, id, name, created) VALUES (?,?,?,?)
    ON CONFLICT (owner) DO UPDATE SET name=excluded.name WHERE name<>excluded.name`)
    .bind(me.id, rid(), name, now())
    .run();
  return (await env.DB.prepare('SELECT * FROM dream_lists WHERE owner=?').bind(me.id).first<ListRow>())!;
}
/** One of my dreams (deleted ones apart, unless asked for), or 404. */
const mine = async (env: Env, me: Account, id: string, deleted = false): Promise<DreamRow> =>
  (await env.DB.prepare(`SELECT * FROM dreams WHERE id=? AND owner=? AND deleted IS ${deleted ? 'NOT ' : ''}NULL`)
    .bind(id, me.id)
    .first<DreamRow>()) || fail(404, 'dream.notFound');
/** One of my dreams as I see it, after a change. */
async function answer(env: Env, me: Account, id: string, lang: Lang): Promise<Response> {
  const notes = (await ownNotes(env, 'd.id=?', [id])).get(id),
    photos = (await photosOf(env, 'd.id=?', [id])).get(id),
    times = (await timesOf(env, 'd.id=?', [id])).get(id);
  return json(
    ownView(await mine(env, me, id), await ownCategories(env, me.id), photos, times, (await shareViews(env, me.id, lang)).get(id), notes),
  );
}

/** GET /api/list: my whole list. Dreams deleted more than 30 days ago are erased here. */
export async function listView(env: Env, req: Request, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req),
    list = await myList(env, me);
  await sweepGuests(env);
  const before = new Date(Date.now() - LIMITS.binDays * 86_400_000).toISOString(),
    old = 'SELECT id FROM dreams WHERE owner=? AND deleted<?';
  await env.DB.batch([
    ...[
      `DELETE FROM dream_images WHERE dream_id IN (${old})`,
      `DELETE FROM dream_photos WHERE dream_id IN (${old})`,
      `DELETE FROM dream_times WHERE dream_id IN (${old})`,
      `DELETE FROM dream_notes WHERE dream_id IN (${old})`,
      `DELETE FROM dream_shares WHERE dream_id IN (${old})`,
      `DELETE FROM dream_messages WHERE dream_id IN (${old})`,
      `DELETE FROM dream_reads WHERE dream_id IN (${old})`,
      `DELETE FROM dream_reactions WHERE dream_id IN (${old})`,
      `DELETE FROM dream_reaction_reads WHERE dream_id IN (${old})`,
      'DELETE FROM dreams WHERE owner=? AND deleted<?',
    ].map(sql => env.DB.prepare(sql).bind(me.id, before)),
    // When people sent a message, or reacted, is only kept for a day, see addMessage and react.
    ...['dream_sends', 'dream_reaction_sends'].map(t =>
      env.DB.prepare(`DELETE FROM ${t} WHERE at<?`).bind(new Date(Date.now() - 86_400_000).toISOString()),
    ),
  ]);
  const rows = await env.DB.prepare('SELECT * FROM dreams WHERE owner=? AND deleted IS NULL').bind(me.id).all<DreamRow>();
  const notes = await ownNotes(env, 'd.owner=? AND d.deleted IS NULL', [me.id]);
  const shares = await shareViews(env, me.id, lang),
    photos = await photosOf(env, 'd.owner=? AND d.deleted IS NULL', [me.id]),
    times = await timesOf(env, 'd.owner=? AND d.deleted IS NULL', [me.id]),
    categories = await ownCategories(env, me.id),
    all = allCategories(list, await countDreams(env, me.id, categories)),
    hidden = parseList<string>(list.hidden),
    garden = await env.DB.prepare('SELECT 1 FROM dream_gardens WHERE owner=? AND deleted IS NULL').bind(me.id).first();
  const talks = await talkStates(env, me.id),
    dreams = oldest(await withYears(env, req, me.id, rows.results)).map(d =>
      ownView(d, categories, photos.get(d.id), times.get(d.id), shares.get(d.id), notes.get(d.id)),
    );
  for (const d of dreams) if (talks.has(d.id)) d.own!.talk = talks.get(d.id);
  await markUnread(env, me, dreams, 'd.owner=? AND d.deleted IS NULL', [me.id]);
  return json({
    name: list.name,
    dreams,
    categories: all,
    own: {
      shares: shares.get('') ?? [],
      hidden: hidden.filter(isCategory),
      link: list.link,
      follow: !!list.follow,
      oddsTheme: isOddsTheme(list.odds_theme) ? list.odds_theme : ODDS_THEMES[0],
      garden: garden && { at: gardenPlace(list, all), hidden: hidden.includes(GARDEN_ID) },
    },
  } satisfies ListView);
}
/** PUT /api/list { shares?, hidden?, order?, hideGarden?, follow?, oddsTheme? } */
export async function saveList(env: Env, req: Request, b: Body): Promise<Response> {
  const me = await needAccount(env, req),
    list = await myList(env, me);
  const stmts: D1PreparedStatement[] = [];
  if (b.shares !== undefined) stmts.push(...shareStmts(env, me.id, '', await chosenShares(env, me, '', b.shares)));
  // The garden's is said apart: a page from before it could be hidden must not show it again.
  if (Array.isArray(b.hidden) || typeof b.hideGarden === 'boolean') {
    const was = parseList<string>(list.hidden),
      now = Array.isArray(b.hidden) ? (b.hidden as unknown[]) : was,
      garden = typeof b.hideGarden === 'boolean' ? b.hideGarden : was.includes(GARDEN_ID),
      hidden = [...CATEGORIES.filter(c => now.includes(c)), ...(garden ? [GARDEN_ID] : [])];
    stmts.push(env.DB.prepare('UPDATE dream_lists SET hidden=? WHERE owner=?').bind(JSON.stringify(hidden), me.id));
  }
  if (Array.isArray(b.order))
    stmts.push(env.DB.prepare('UPDATE dream_lists SET category_order=? WHERE owner=?').bind(await orderIn(env, list, b.order), me.id));
  // For the dreams to come only: no dream there is changes.
  if (typeof b.follow === 'boolean')
    stmts.push(env.DB.prepare('UPDATE dream_lists SET follow=? WHERE owner=?').bind(b.follow ? 1 : 0, me.id));
  // For the dreams not answered yet.
  if (b.oddsTheme !== undefined)
    stmts.push(
      env.DB.prepare('UPDATE dream_lists SET odds_theme=? WHERE owner=?').bind(
        isOddsTheme(b.oddsTheme) ? b.oddsTheme : fail(400, 'dream.bad'),
        me.id,
      ),
    );
  if (stmts.length) await env.DB.batch(stmts);
  return json({ ok: true });
}
/** PUT /api/list/open { ids }: those of my private dreams follow my list from now on. Any other is left as it is. */
export async function openDreams(env: Env, req: Request, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  if (!Array.isArray(b.ids) || b.ids.length > LIMITS.dreams || b.ids.some(x => typeof x !== 'string')) fail(400, 'dream.bad');
  const r = await env.DB.prepare(`UPDATE dreams SET audience='list', updated=?
    WHERE owner=? AND audience='private' AND inbox=0 AND deleted IS NULL AND id ${inJson}`)
    .bind(now(), me.id, JSON.stringify(b.ids))
    .run();
  return json({ opened: r.meta.changes });
}
/** PUT /api/list/link { on }: makes the secret link (a new one each time), or ends it. */
export async function saveLink(env: Env, req: Request, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  await myList(env, me);
  const link = b.on === true ? rid(24) : null;
  await env.DB.prepare('UPDATE dream_lists SET link=? WHERE owner=?').bind(link, me.id).run();
  return json({ link });
}
/**
 * My priorities as someone else sees them: each dream's position in its category, among those that they see and that are still
 * to come. Never the rank itself, whose gaps would tell of the others.
 */
function setPlaces(rows: DreamRow[], dreams: Dream[], categories: ListView['categories']): void {
  const ranks = new Map(rows.map(d => [d.id, rankOf(d)])),
    count = new Map<string, number>();
  for (const d of dreams.filter(toCome).sort((a, b) => compareRanks(ranks.get(a.id)!, ranks.get(b.id)!))) {
    const c = placeIn(categories, d);
    d.place = (count.get(c) ?? 0) + 1;
    count.set(c, d.place);
  }
}
/** Whose eyes a list is seen with: someone with these targets, or whoever has its secret link, at `base`. */
type Eyes = { targets: string[] } | { base?: string };
/** What someone else sees of a list: its dreams, their photos and the times they came true, their journal if it is shared with them, and the categories they are in. */
async function seen(env: Env, list: ListRow, eyes: Eyes): Promise<ListView> {
  const targets = 'targets' in eyes ? eyes.targets : null,
    base = 'targets' in eyes ? undefined : eyes.base,
    { where, binds } = targets ? visible(targets) : { where: BY_LINK, binds: [] },
    { owner } = list,
    only = `d.owner=? AND ${where}`,
    rows = await env.DB.prepare(`SELECT d.* FROM dreams d WHERE ${only}`)
      .bind(owner, ...binds)
      .all<DreamRow>(),
    photos = await photosOf(env, only, [owner, ...binds], base),
    times = await timesOf(env, only, [owner, ...binds]),
    own = await ownCategories(env, owner),
    // The secret link never gives the journal, nor how likely a dream is.
    notes = targets ? await sharedNotes(env, owner, targets) : new Map<string, JournalNote[]>(),
    dreams = oldest(rows.results).map(d => {
      const journal = notes.get(d.id);
      return { ...view(d, own, photos.get(d.id), times.get(d.id)), ...(targets ? told(d) : {}), ...(journal ? { journal } : {}) };
    });
  const categories = seenCategories(allCategories(list, own), dreams);
  if (targets && (await seesRanks(env, owner, targets))) setPlaces(rows.results, dreams, categories);
  return { name: list.name, dreams, categories };
}
/** GET /api/list/as/:member (« link » for the secret link): my list as that person sees it. */
export async function listAs(env: Env, req: Request, who: string): Promise<Response> {
  const me = await needAccount(env, req),
    list = await myList(env, me);
  return json(await seen(env, list, who === 'link' ? {} : { targets: (await reachOfMember(env, me, who)).targets }));
}

/** Says which of these dreams, those that `where` gives, have a message I have not seen, or a reaction meant for me. */
async function markUnread(env: Env, me: Account, dreams: Dream[], where: string, binds: string[]): Promise<void> {
  const ids = new Set((await unread(env, me, where, binds)).map(x => x.id));
  for (const d of dreams) if (ids.has(d.id)) d.unread = true;
}
/** GET /api/shared: the lists someone shares with me, whole or in part. */
export async function sharedLists(env: Env, req: Request): Promise<Response> {
  const me = await needAccount(env, req),
    { where, binds } = visible((await reach(env, me.id)).targets);
  const rows = await env.DB.prepare(`SELECT l.id, l.name, COUNT(*) count FROM dreams d JOIN dream_lists l ON l.owner=d.owner
    WHERE d.owner<>? AND ${where} GROUP BY l.id ORDER BY l.name`)
    .bind(me.id, ...binds)
    .all<SharedList>();
  const said = new Set((await unread(env, me, `d.owner<>? AND ${where}`, [me.id, ...binds])).map(x => x.list)),
    invited = await guestLists(env, me.id);
  return json(
    rows.results.map(l => ({
      ...l,
      ...(invited.has(l.id) ? { guest: invited.get(l.id) } : {}),
      ...(said.has(l.id) ? { unread: true } : {}),
    })),
  );
}
/** GET /api/shared/:id: what I see of someone's list; 404 when it is nothing. */
export async function sharedList(env: Env, req: Request, id: string): Promise<Response> {
  const me = await needAccount(env, req),
    { targets } = await reach(env, me.id);
  const list = (await env.DB.prepare('SELECT * FROM dream_lists WHERE id=?').bind(id).first<ListRow>()) || fail(404, 'list.notFound');
  const l = await seen(env, list, { targets });
  if (!l.dreams.length) fail(404, 'list.notFound');
  const { where, binds } = visible(targets);
  await markUnread(env, me, l.dreams, `d.owner=? AND ${where}`, [list.owner, ...binds]);
  return json(l);
}
const byLink = async (env: Env, token: string): Promise<ListRow> =>
  (await env.DB.prepare('SELECT * FROM dream_lists WHERE link=?').bind(token).first<ListRow>()) || fail(404, 'list.noLink');
/** GET /api/link/:token: the list behind a secret link, for anyone who has it. */
export async function linkedList(env: Env, token: string): Promise<Response> {
  const list = await byLink(env, token);
  return json(await seen(env, list, { base: `/api/link/${encodeURIComponent(token)}` }));
}

const oneOf = <T extends string>(all: readonly T[], x: unknown): T => (all.includes(x as T) ? (x as T) : fail(400, 'dream.bad'));
function steps(raw: unknown): string {
  if (!Array.isArray(raw) || raw.length > LIMITS.steps) return fail(400, 'dream.bad');
  return JSON.stringify(
    raw.flatMap((s: Partial<Step> | null) => {
      const text = clip(s?.text, LIMITS.step);
      return text ? [{ text, done: s?.done === true }] : [];
    }),
  );
}
/** The columns a request changes, checked. */
async function columns(env: Env, req: Request, me: Account, b: Body): Promise<Partial<DreamRow>> {
  const c: Partial<DreamRow> = {};
  if (b.title !== undefined) c.title = clip(b.title, LIMITS.title) || fail(400, 'dream.titleRequired');
  if (b.category !== undefined) Object.assign(c, await place(env, me.id, b.category));
  if (b.since !== undefined) {
    const s = readSince(b.since) || fail(400, 'dream.badSince');
    // The year is worked out here, whatever the page says it is.
    if (s.kind === 'age') s.at = yearOfAge(await birthDate(env, req), s.age!);
    c.since_known = s.kind === 'unknown' ? 0 : 1;
    c.since_kind = s.kind === 'unknown' ? 'year' : s.kind === 'age' ? 'childhood' : s.kind;
    c.since_age = s.age ?? null;
    c.since_at = sinceAt(s);
  }
  for (const k of ['why', 'due', 'thanks', 'memory'] as const) if (b[k] !== undefined) c[k] = clip(b[k], LIMITS[k]);
  if (b.dueOn !== undefined) {
    const on = b.dueOn === null ? null : readDue(b.dueOn) || fail(400, 'dream.bad');
    if (on?.kind === 'age') on.at = yearOfAge(await birthDate(env, req), on.age);
    c.due_kind = on?.kind ?? null;
    c.due_age = on?.age ?? null;
    c.due_at = on?.at ?? null;
  }
  if (b.url !== undefined) c.url = clip(b.url, LIMITS.url) && (safeUrl(b.url) || fail(400, 'link.badUrl'));
  if (b.status !== undefined) c.status = oneOf<Status>(STATUSES, b.status);
  if (b.doneOn !== undefined) c.done_on = b.doneOn === null ? null : isWhen(b.doneOn) ? b.doneOn : fail(400, 'dream.bad');
  if (b.odds !== undefined) {
    const o = b.odds === null ? null : readOdds(b.odds) || fail(400, 'dream.bad');
    c.odds = o?.level ?? null;
    c.odds_theme = o?.theme ?? null;
    // Said again later, it is shown only if that is said again too.
    if (!o) c.odds_shown = 0;
  }
  if (b.steps !== undefined) c.steps = steps(b.steps);
  if (b.audience !== undefined) c.audience = oneOf<Audience>(AUDIENCES, b.audience);
  if (typeof b.again === 'boolean') c.again = b.again ? 1 : 0;
  // Taken back, it is to come anyway; the next time, that is asked anew.
  if (c.status && c.status !== 'done') c.again = 0;
  if (typeof b.inbox === 'boolean') c.inbox = b.inbox ? 1 : 0;
  if (c.status === 'done' && !c.done_on) fail(400, 'dream.bad');
  return c;
}

const pastTime = (x: unknown, at: string): string =>
  typeof x === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(x) && !Number.isNaN(Date.parse(x)) && x <= at ? x : at;
/** The journal a new dream comes with. */
function journal(raw: unknown, at: string): Note[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > LIMITS.notes) return fail(400, 'dream.bad');
  return raw.flatMap((n: Partial<Note> | null) => {
    const text = clip(n?.text, LIMITS.note);
    return text ? [{ id: rid(), text, created: pastTime(n?.created, at) }] : [];
  });
}

/** POST /api/dreams */
export async function createDream(env: Env, req: Request, b: Body, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  if (b.title === undefined) fail(400, 'dream.titleRequired');
  if (b.category === undefined || b.since === undefined) fail(400, 'dream.bad');
  await myList(env, me);
  const id = rid(),
    at = now(),
    // Private unless it is said otherwise, whatever `follow` says: that one is for the form. The table's own default is another one, from before.
    c = { audience: 'private', ...(await columns(env, req, me, b)), id, owner: me.id, created: at, updated: at, rank: lastRank(id, at) };
  if (b.created !== undefined) c.created = pastTime(b.created, at);
  const shares = b.shares === undefined ? [] : await chosenShares(env, me, id, b.shares),
    notes = journal(b.notes, at),
    times = newTimes(b.times);
  if (times.length && !c.done_on) fail(400, 'dream.bad');
  const names = Object.keys(c);
  const [added] = await writeIn(env, me.id, c.custom, [
    env.DB.prepare(`INSERT INTO dreams (${names.join(', ')}) SELECT ${names.map(() => '?').join(', ')}
      WHERE (SELECT COUNT(*) FROM dreams WHERE owner=?) < ${LIMITS.dreams}`).bind(...Object.values(c), me.id),
    ...shareStmts(env, me.id, id, shares),
    ...(times.length ? [timesStmt(env, id, times, at)] : []),
    ...(notes.length
      ? [
          // For its owner alone: it comes out of a locked category, and was written there with that promise.
          env.DB.prepare(`INSERT INTO dream_notes (id, dream_id, text, created, alone)
            SELECT value->>'id', ?1, value->>'text', value->>'created', 1 FROM json_each(?2) WHERE EXISTS (SELECT 1 FROM dreams WHERE id=?1)`).bind(
            id,
            JSON.stringify(notes),
          ),
        ]
      : []),
  ]);
  if (!added.meta.changes) fail(400, 'dream.tooMany', { max: LIMITS.dreams });
  // Its page's photo, for pages from before they asked for it themselves (/photo); without it, the dream is kept all the same.
  const bytes = b.photoUrl ? await webPhoto(b.photoUrl) : null;
  if (bytes) await addPhoto(env, { id, owner: me.id }, 'dream', bytes).catch(e => console.log('photo:', (e as Error).message));
  return answer(env, me, id, lang);
}
/** What a page read of the fields it changes (`was`), against what they say now: refused when another device changed them since. */
function unchanged(d: Dream, b: Body): void {
  if (b.was === undefined) return;
  if (typeof b.was !== 'object' || !b.was) fail(400, 'dream.bad');
  const said = (x: unknown): string => JSON.stringify(yearless(x ?? null)),
    { audience, odds, oddsShown, updated } = d.own!,
    is: Record<string, unknown> = { ...d, category: d.custom?.id ?? d.category, audience, odds, oddsShown, updated };
  for (const [k, was] of Object.entries(b.was as object))
    if (said(is[k]) !== said(was) && said(is[k]) !== said(b[k])) fail(409, 'dream.changed');
}
/** PUT /api/dreams/:id { …, was? }: changes what is given, and nothing else; with `was`, only if that is still what it says. */
export async function updateDream(env: Env, req: Request, id: string, b: Body, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  const is = await mine(env, me, id);
  // A page from before there were categories of one's own knows only the app's it goes by, and sends it with the rest: that
  // is no wish to leave. Today's page says `custom: null` for one.
  const { category, ...rest } = b,
    stays = is.custom && category === is.category && b.custom !== null;
  // They are its first time's: only while it is the one meant.
  const first = b.doneOn !== undefined || b.thanks !== undefined || b.memory !== undefined;
  if (first) checkFirst(is, b.first);
  if (b.was !== undefined) unchanged(ownView(is, await ownCategories(env, me.id)), b);
  const c: Partial<DreamRow> = { ...(await columns(env, req, me, stays ? rest : b)), updated: now() },
    // Said again within the batch: another device may change it in between.
    still = stillSo(env, is, first, !!c.status && c.status !== 'done', b.was !== undefined);
  // A page from before the ages has no choice for one, and says « not specified » without being asked: the age stays.
  if (is.due_age && b.dueOn === null && !b.ages) for (const k of ['due_kind', 'due_at', 'due_age'] as const) delete c[k];
  // In another category, or sorted at last: after those already there.
  if ((c.category && ((c.custom ?? null) !== is.custom || (!c.custom && c.category !== is.category))) || (is.inbox && c.inbox === 0))
    c.rank = lastRank(id, now());
  if (typeof b.oddsShown === 'boolean' && c.odds !== null) c.odds_shown = b.oddsShown ? 1 : 0;
  const stmts = [
    still,
    env.DB.prepare(
      `UPDATE dreams SET ${Object.keys(c)
        // Taken back on another device meanwhile: there is nothing to show.
        .map(k => (k === 'odds_shown' && c.odds === undefined ? 'odds_shown=(? AND odds IS NOT NULL)' : k + '=?'))
        .join(', ')} WHERE id=? AND owner=?`,
    ).bind(...Object.values(c), id, me.id),
  ];
  if (b.shares !== undefined) stmts.push(...shareStmts(env, me.id, id, await chosenShares(env, me, id, b.shares)));
  try {
    await writeIn(env, me.id, c.custom, stmts);
  } catch (e) {
    // Nothing was written: this, or its category that is gone.
    await still.run().catch((x: Error) => /malformed JSON/i.test(x.message) && fail(409, 'dream.changed'));
    throw e;
  }
  return answer(env, me, id, lang);
}
/** DELETE /api/dreams/:id: to the bin, for 30 days. */
export async function deleteDream(env: Env, req: Request, id: string): Promise<Response> {
  const me = await needAccount(env, req);
  await mine(env, me, id);
  await env.DB.prepare('UPDATE dreams SET deleted=? WHERE id=?').bind(now(), id).run();
  return json({ ok: true });
}
/**
 * POST /api/dreams/:id/erase: for good and at once, for one that is now in the garden. Only as it was read (EraseInput):
 * what another device added since would be lost.
 */
export async function eraseDream(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  await mine(env, me, id);
  const { updated, notes, photos, times, talk, reactions, reacted } = b as Partial<Record<keyof EraseInput, unknown>>,
    ids = (x: unknown): string => (Array.isArray(x) && x.every(y => typeof y === 'string') ? JSON.stringify(x) : fail(400, 'dream.bad')),
    // No date is that old: it marks the one to erase, within the batch.
    MARK = '0';
  const other = (table: string, list: string): string =>
    `NOT EXISTS (SELECT 1 FROM ${table} WHERE dream_id=?1 AND id NOT IN (SELECT value FROM json_each(${list})))`;
  const chosen = 'SELECT id FROM dreams WHERE id=? AND owner=? AND deleted=?';
  const [r] = await env.DB.batch([
    env.DB.prepare(`UPDATE dreams SET deleted=?6 WHERE id=?1 AND owner=?2 AND deleted IS NULL AND updated=?3
      AND ${other('dream_notes', '?4')} AND ${other('dream_images', '?5')}
      AND ${other('dream_times', '?7')} AND ${nothingSaidSince('?8')} AND ${noReactionSince('?9')}
      AND NOT EXISTS (SELECT 1 FROM dream_reactions WHERE dream_id=?1 AND created>?10)`).bind(
      id,
      me.id,
      String(updated),
      ids(notes),
      ids(photos),
      MARK,
      // A page from before there could be several, discussions or reactions, does not say: none is erased by it.
      ids(times ?? []),
      typeof talk === 'string' ? talk : null,
      typeof reactions === 'string' ? reactions : null,
      // Compared with null, nothing is later.
      typeof reacted === 'string' ? reacted : null,
    ),
    ...[
      'dream_images',
      'dream_photos',
      'dream_times',
      'dream_notes',
      'dream_shares',
      'dream_messages',
      'dream_reads',
      'dream_reactions',
      'dream_reaction_reads',
    ].map(t => env.DB.prepare(`DELETE FROM ${t} WHERE dream_id IN (${chosen})`).bind(id, me.id, MARK)),
    env.DB.prepare('DELETE FROM dreams WHERE id=? AND owner=? AND deleted=?').bind(id, me.id, MARK),
  ]);
  if (!r.meta.changes) fail(409, 'dream.changed');
  return json({ ok: true });
}
export async function restoreDream(env: Env, req: Request, id: string, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  await mine(env, me, id, true);
  await env.DB.prepare('UPDATE dreams SET deleted=NULL, rank=? WHERE id=?').bind(lastRank(id, now()), id).run();
  await saveYears(env, me.id, await birthDate(env, req));
  return answer(env, me, id, lang);
}
/** GET /api/bin */
export async function binView(env: Env, req: Request): Promise<Response> {
  const me = await needAccount(env, req);
  const rows = await env.DB.prepare('SELECT id, title, deleted FROM dreams WHERE owner=? AND deleted IS NOT NULL ORDER BY deleted DESC')
    .bind(me.id)
    .all<Deleted>();
  return json(rows.results);
}

/** Who reads a note, as its owner was told: nobody when the request says nothing of it. */
async function readersIn(env: Env, me: Account, b: Body): Promise<string[]> {
  if (b.alone === true || b.readers === undefined) return [];
  const readers: string[] =
    Array.isArray(b.readers) && b.readers.length <= LIMITS.shares && b.readers.every(x => typeof x === 'string')
      ? b.readers
      : fail(400, 'dream.bad');
  if (!readers.some(x => x.startsWith(GUEST))) return readers;
  const became = await becameOf(env, me.id);
  return [...new Set(readers.map(x => became.get(x) ?? x))];
}
/** POST /api/dreams/:id/notes { text, alone?, readers? } */
export async function addNote(env: Env, req: Request, id: string, b: Body, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  await mine(env, me, id);
  const text = clip(b.text, LIMITS.note) || fail(400, 'dream.bad'),
    readers = await readersIn(env, me, b),
    note = rid();
  const [r] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO dream_notes (id, dream_id, text, created, alone) SELECT ?,?,?,?,?
      WHERE (SELECT COUNT(*) FROM dream_notes WHERE dream_id=?) < ${LIMITS.notes}`).bind(
      note,
      id,
      text,
      now(),
      b.alone === true ? 1 : 0,
      id,
    ),
    readersStmt(env, id, note, readers),
  ]);
  if (!r.meta.changes) fail(400, 'dream.tooManyNotes', { max: LIMITS.notes });
  return answer(env, me, id, lang);
}
/**
 * PUT /api/dreams/:id/notes/:note { alone, readers? }: kept for me alone, or shown to these shares and no other. Or { text, was }:
 * its words, only if they are still those the page read; who reads it does not change.
 */
export async function saveNote(env: Env, req: Request, id: string, note: string, b: Body, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  await mine(env, me, id);
  if (b.text !== undefined) {
    const text = clip(b.text, LIMITS.note) || fail(400, 'dream.bad');
    if (typeof b.was !== 'string') return fail(400, 'dream.bad');
    const there = 'id=?1 AND dream_id=?2 AND text IN (?3, ?4)',
      [, r] = await env.DB.batch([
        // As with the rest of the dream: it is not erased as it was read before (eraseDream).
        env.DB.prepare(`UPDATE dreams SET updated=?5 WHERE id=?2 AND EXISTS (SELECT 1 FROM dream_notes WHERE ${there})`).bind(
          note,
          id,
          b.was,
          text,
          now(),
        ),
        env.DB.prepare(`UPDATE dream_notes SET text=?4 WHERE ${there}`).bind(note, id, b.was, text),
      ]);
    if (!r.meta.changes) fail(409, 'dream.changed');
    return answer(env, me, id, lang);
  }
  if (typeof b.alone !== 'boolean') fail(400, 'dream.bad');
  const readers = await readersIn(env, me, b),
    its = 'SELECT id FROM dream_notes WHERE id=? AND dream_id=?';
  await env.DB.batch([
    env.DB.prepare('UPDATE dream_notes SET alone=? WHERE id=? AND dream_id=?').bind(b.alone ? 1 : 0, note, id),
    env.DB.prepare(`DELETE FROM dream_note_readers WHERE note_id IN (${its})`).bind(note, id),
    readersStmt(env, id, note, readers),
  ]);
  return answer(env, me, id, lang);
}
export async function deleteNote(env: Env, req: Request, id: string, note: string, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  await mine(env, me, id);
  await env.DB.prepare('DELETE FROM dream_notes WHERE id=? AND dream_id=?').bind(note, id).run();
  return answer(env, me, id, lang);
}

/** POST /api/dreams/:id/times: it came true again (TimeInput). */
export async function addTime(env: Env, req: Request, id: string, b: Body, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  await insertTime(env, await mine(env, me, id), b);
  return answer(env, me, id, lang);
}
export async function saveTime(env: Env, req: Request, id: string, time: string, b: Body, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  await updateTime(env, await mine(env, me, id), time, b);
  return answer(env, me, id, lang);
}
export async function removeTime(env: Env, req: Request, id: string, time: string, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  await deleteTime(env, await mine(env, me, id), time);
  return answer(env, me, id, lang);
}

/** PUT /api/dreams/:id/photo/:kind[?time=…]: one more photo, its bytes as the body; of its first time when it does not say. */
export async function putPhoto(env: Env, req: Request, id: string, kind: string, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req),
    d = await mine(env, me, id);
  if (!isKind(kind)) return fail(404, 'request.notFound');
  if (Number(req.headers.get('content-length') || 0) > LIMITS.photoBytes) fail(413, 'photo.tooBig');
  const said = kind === 'memory' ? new URL(req.url).searchParams.get('time') : null,
    time = said === null || said === firstOf(d) ? null : said;
  if (kind === 'memory' && !time) checkFirst(d, said);
  await addPhoto(env, d, kind, new Uint8Array(await req.arrayBuffer()), time);
  return answer(env, me, id, lang);
}
/** PUT /api/dreams/:id/photos { order: ids }: those of the dream or of the memory, the main one first. */
export async function sortPhotos(env: Env, req: Request, id: string, b: Body, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  await mine(env, me, id);
  await orderPhotos(env, id, b.order);
  return answer(env, me, id, lang);
}
/** PUT /api/dreams/:id/steps { order }: the steps there are now, in this order; those it does not name come last. */
export async function sortSteps(env: Env, req: Request, id: string, b: Body, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req),
    order = JSON.parse(steps(b.order)) as Step[];
  // Another device may change them between the reading and the writing: then again, from what it left.
  for (let i = 0; i < 5; i++) {
    const { steps: was } = await mine(env, me, id),
      r = await env.DB.prepare('UPDATE dreams SET steps=?, updated=? WHERE id=? AND owner=? AND steps IS ?')
        .bind(JSON.stringify(stepsInOrder(parseList<Step>(was), order)), now(), id, me.id, was)
        .run();
    if (r.meta.changes) return answer(env, me, id, lang);
  }
  return fail(409, 'dream.bad');
}
/**
 * PUT /api/dreams/:id/place { after } or { before }: its place among my priorities, beside another dream of its category. Those it
 * does not name keep theirs, so a page that is late loses none.
 */
export async function placeDream(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const me = await needAccount(env, req),
    { category, custom } = await mine(env, me, id),
    where = typeof b.after === 'string' ? { after: b.after } : typeof b.before === 'string' ? { before: b.before } : fail(400, 'dream.bad'),
    within = 'custom IS ? AND (custom IS NOT NULL OR category=?)';
  const others = await env.DB.prepare(`SELECT id, created, rank FROM dreams
      WHERE owner=? AND id<>? AND deleted IS NULL AND inbox=0 AND ${within}`)
    .bind(me.id, id, custom, category)
    .all<Pick<DreamRow, 'id' | 'created' | 'rank'>>();
  const rank = placeBeside(others.results, where, id, now()) ?? fail(409, 'dream.changed');
  // Not a change of the dream itself: `updated` stays.
  const r = await env.DB.prepare(`UPDATE dreams SET rank=? WHERE id=? AND owner=? AND ${within}`)
    .bind(rank, id, me.id, custom, category)
    .run();
  if (!r.meta.changes) fail(409, 'dream.changed');
  return json({ rank });
}
/** PUT /api/dreams/:id/photos/:photo { author, license, source } */
export async function putCredit(env: Env, req: Request, id: string, photo: string, b: Body, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  await mine(env, me, id);
  await creditPhoto(env, id, photo, b);
  return answer(env, me, id, lang);
}
export async function deletePhoto(env: Env, req: Request, id: string, photo: string, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  await mine(env, me, id);
  await removePhoto(env, id, photo);
  return answer(env, me, id, lang);
}
/** GET /api/dreams/:id/photos/:photo: for its owner, and whoever sees the dream. */
export async function getPhoto(env: Env, req: Request, id: string, photo: string): Promise<Response> {
  const me = await needAccount(env, req);
  const { where, binds } = visible((await reach(env, me.id)).targets);
  const seen = await env.DB.prepare(`SELECT 1 FROM dreams d WHERE d.id=? AND (d.owner=? OR ${where})`)
    .bind(id, me.id, ...binds)
    .first();
  if (!seen) fail(404, 'dream.notFound');
  return photoResponse(env, id, photo, YEAR);
}
/** GET /api/link/:token/dreams/:id/photos/:photo. Kept an hour only: the link can be ended. */
export async function linkedPhoto(env: Env, token: string, id: string, photo: string): Promise<Response> {
  const list = await byLink(env, token);
  const seen = await env.DB.prepare(`SELECT 1 FROM dreams d WHERE d.id=? AND d.owner=? AND ${BY_LINK}`).bind(id, list.owner).first();
  if (!seen) fail(404, 'dream.notFound');
  return photoResponse(env, id, photo, 3600);
}

/** POST /api/read { url } */
export async function readLink(env: Env, req: Request, b: Body, lang: Lang): Promise<Response> {
  await needAccount(env, req);
  return json(await readPage(b.url, lang));
}
/** POST /api/photo { url }: an image dragged from another site, for the page to make lighter. */
export async function readPhoto(env: Env, req: Request, b: Body): Promise<Response> {
  await needAccount(env, req);
  const got = await webPhoto(b.url, LIMITS.webPhotoBytes, true).catch(e =>
      e instanceof TooBig ? fail(413, 'photo.tooBig') : Promise.reject(e),
    ),
    bytes = got || fail(404, 'photo.none');
  return new Response(bytes, {
    headers: { 'content-type': imageType(bytes)!, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
}
export const partners = async (env: Env, req: Request): Promise<Response> => json(await partnersOf(env, await needAccount(env, req)));
export const options = async (env: Env, req: Request, lang: Lang): Promise<Response> =>
  json(await shareOptions(env, await needAccount(env, req), lang));
