// The dreams and their list: reading them (one's own, a list shared with me, a secret link), and changing one's own.
import type { Deleted, Dream, EraseInput, ListView, Note, ShareView, SharedList, Step } from '../shared/api.ts';
import {
  AUDIENCES,
  CATEGORIES,
  GARDEN_ID,
  isCategory,
  isDay,
  LIMITS,
  readSince,
  sinceAt,
  sinceFrom,
  sinceRank,
  STATUSES,
  UNKNOWN,
  type Audience,
  type Since,
  type Status,
} from '../shared/dream.ts';
import { imageType } from '../shared/image.ts';
import type { Lang } from 'descaps-common';
import { clip, fail, inJson, json, now, parseList, rid, safeUrl } from './util.ts';
import { displayName, needAccount, type Account } from './account.ts';
import {
  BY_LINK,
  chosenShares,
  partnersOf,
  reach,
  reachOfMember,
  shareOptions,
  shareStmts,
  shareViews,
  journalOf,
  visible,
} from './access.ts';
import { allCategories, countDreams, gardenPlace, orderIn, ownCategories, place, seenCategories, writeIn, type Own } from './categories.ts';
import { addPhoto, creditPhoto, isKind, orderPhotos, photoResponse, photosOf, removePhoto, webPhoto, type Photos } from './photos.ts';
import { readPage } from './page.ts';
import type { Body, DreamRow, Env, ListRow } from './types.ts';

const YEAR = 31_536_000;

const sinceOf = (d: DreamRow): Since => (d.since_known ? sinceFrom(d.since_kind, d.since_at) : UNKNOWN);
/** A dream as anyone who sees it gets it: never its audience, or that others see it. Its journal is added apart (`seen`), if it is shared. */
function view(d: DreamRow, categories: Own[], photos?: Photos): Dream {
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
    doneOn: d.done_on,
    thanks: d.thanks,
    memory: d.memory,
    steps: parseList<Step>(d.steps),
    photos: photos?.dream ?? [],
    memoryPhotos: photos?.memory ?? [],
    created: d.created,
  };
}
type NoteRow = Omit<Note, 'alone'> & { alone: number };
const noteOf = (n: NoteRow): Note => ({ ...n, alone: !!n.alone });
const ownView = (d: DreamRow, categories: Own[], photos?: Photos, shares: ShareView[] = [], notes: Note[] = []): Dream => ({
  ...view(d, categories, photos),
  own: { audience: d.audience, inbox: !!d.inbox, shares, notes, updated: d.updated },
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
  const notes = await env.DB.prepare('SELECT id, text, created, alone FROM dream_notes WHERE dream_id=? ORDER BY created DESC')
    .bind(id)
    .all<NoteRow>();
  const photos = (await photosOf(env, 'd.id=?', [id])).get(id);
  return json(
    ownView(
      await mine(env, me, id),
      await ownCategories(env, me.id),
      photos,
      (await shareViews(env, me.id, lang)).get(id),
      notes.results.map(noteOf),
    ),
  );
}

/** GET /api/list: my whole list. Dreams deleted more than 30 days ago are erased here. */
export async function listView(env: Env, req: Request, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req),
    list = await myList(env, me);
  const before = new Date(Date.now() - LIMITS.binDays * 86_400_000).toISOString(),
    old = 'SELECT id FROM dreams WHERE owner=? AND deleted<?';
  await env.DB.batch(
    [
      `DELETE FROM dream_images WHERE dream_id IN (${old})`,
      `DELETE FROM dream_photos WHERE dream_id IN (${old})`,
      `DELETE FROM dream_notes WHERE dream_id IN (${old})`,
      `DELETE FROM dream_shares WHERE dream_id IN (${old})`,
      'DELETE FROM dreams WHERE owner=? AND deleted<?',
    ].map(sql => env.DB.prepare(sql).bind(me.id, before)),
  );
  const rows = await env.DB.prepare('SELECT * FROM dreams WHERE owner=? AND deleted IS NULL').bind(me.id).all<DreamRow>();
  const notes = new Map<string, Note[]>();
  for (const { dream_id, ...n } of (
    await env.DB.prepare(`SELECT n.id, n.text, n.created, n.alone, n.dream_id FROM dream_notes n JOIN dreams d ON d.id=n.dream_id
      WHERE d.owner=? AND d.deleted IS NULL ORDER BY n.created DESC`)
      .bind(me.id)
      .all<NoteRow & { dream_id: string }>()
  ).results)
    notes.set(dream_id, [...(notes.get(dream_id) ?? []), noteOf(n)]);
  const shares = await shareViews(env, me.id, lang),
    photos = await photosOf(env, 'd.owner=? AND d.deleted IS NULL', [me.id]),
    categories = await ownCategories(env, me.id),
    all = allCategories(list, await countDreams(env, me.id, categories)),
    hidden = parseList<string>(list.hidden),
    garden = await env.DB.prepare('SELECT 1 FROM dream_gardens WHERE owner=? AND deleted IS NULL').bind(me.id).first();
  return json({
    name: list.name,
    dreams: oldest(rows.results).map(d => ownView(d, categories, photos.get(d.id), shares.get(d.id), notes.get(d.id))),
    categories: all,
    own: {
      shares: shares.get('') ?? [],
      hidden: hidden.filter(isCategory),
      link: list.link,
      follow: !!list.follow,
      garden: garden && { at: gardenPlace(list, all), hidden: hidden.includes(GARDEN_ID) },
    },
  } satisfies ListView);
}
/** PUT /api/list { shares?, hidden?, order?, hideGarden?, follow? } */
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
/** The journals someone with these targets reads in a list, by dream. */
async function journals(env: Env, owner: string, targets: string[]): Promise<Map<string, Note[]>> {
  const sees = visible(targets),
    reads = journalOf(targets),
    out = new Map<string, Note[]>();
  const rows = await env.DB.prepare(`SELECT n.id, n.text, n.created, n.dream_id FROM dream_notes n JOIN dreams d ON d.id=n.dream_id
    WHERE d.owner=? AND ${sees.where} AND ${reads.where} ORDER BY n.created DESC`)
    .bind(owner, ...sees.binds, ...reads.binds)
    .all<Note & { dream_id: string }>();
  for (const { dream_id, ...n } of rows.results) out.set(dream_id, [...(out.get(dream_id) ?? []), n]);
  return out;
}
/** What someone else sees of a list: its dreams, their photos, what they may read of the journals, and the categories they are in. */
async function seenBy(env: Env, list: ListRow, targets: string[]): Promise<ListView> {
  const { where, binds } = visible(targets),
    l = await seen(env, list, where, binds),
    notes = await journals(env, list.owner, targets);
  for (const d of l.dreams) if (notes.has(d.id)) d.journal = notes.get(d.id);
  return l;
}
/** What `where` lets someone else see of a list, journals apart. */
async function seen(env: Env, list: ListRow, where: string, binds: string[], base?: string): Promise<ListView> {
  const { owner } = list,
    only = `d.owner=? AND ${where}`,
    rows = await env.DB.prepare(`SELECT d.* FROM dreams d WHERE ${only}`)
      .bind(owner, ...binds)
      .all<DreamRow>(),
    photos = await photosOf(env, only, [owner, ...binds], base),
    own = await ownCategories(env, owner),
    dreams = oldest(rows.results).map(d => view(d, own, photos.get(d.id)));
  return { name: list.name, dreams, categories: seenCategories(allCategories(list, own), dreams) };
}
/** GET /api/list/as/:member (« link » for the secret link): my list as that person sees it. */
export async function listAs(env: Env, req: Request, who: string): Promise<Response> {
  const me = await needAccount(env, req),
    list = await myList(env, me);
  return json(who === 'link' ? await seen(env, list, BY_LINK, []) : await seenBy(env, list, (await reachOfMember(env, me, who)).targets));
}

/** GET /api/shared: the lists someone shares with me, whole or in part. */
export async function sharedLists(env: Env, req: Request): Promise<Response> {
  const me = await needAccount(env, req),
    { where, binds } = visible((await reach(env, me.id)).targets);
  const rows = await env.DB.prepare(`SELECT l.id, l.name, COUNT(*) count FROM dreams d JOIN dream_lists l ON l.owner=d.owner
    WHERE d.owner<>? AND ${where} GROUP BY l.id ORDER BY l.name`)
    .bind(me.id, ...binds)
    .all<SharedList>();
  return json(rows.results);
}
/** GET /api/shared/:id: what I see of someone's list; 404 when it is nothing. */
export async function sharedList(env: Env, req: Request, id: string): Promise<Response> {
  const me = await needAccount(env, req);
  const list = (await env.DB.prepare('SELECT * FROM dream_lists WHERE id=?').bind(id).first<ListRow>()) || fail(404, 'list.notFound');
  const l = await seenBy(env, list, (await reach(env, me.id)).targets);
  if (!l.dreams.length) fail(404, 'list.notFound');
  return json(l);
}
const byLink = async (env: Env, token: string): Promise<ListRow> =>
  (await env.DB.prepare('SELECT * FROM dream_lists WHERE link=?').bind(token).first<ListRow>()) || fail(404, 'list.noLink');
/** GET /api/link/:token: the list behind a secret link, for anyone who has it. */
export async function linkedList(env: Env, token: string): Promise<Response> {
  const list = await byLink(env, token);
  return json(await seen(env, list, BY_LINK, [], `/api/link/${encodeURIComponent(token)}`));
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
async function columns(env: Env, me: Account, b: Body): Promise<Partial<DreamRow>> {
  const c: Partial<DreamRow> = {};
  if (b.title !== undefined) c.title = clip(b.title, LIMITS.title) || fail(400, 'dream.titleRequired');
  if (b.category !== undefined) Object.assign(c, await place(env, me.id, b.category));
  if (b.since !== undefined) {
    const s = readSince(b.since) || fail(400, 'dream.badSince');
    c.since_known = s.kind === 'unknown' ? 0 : 1;
    c.since_kind = s.kind === 'unknown' ? 'year' : s.kind;
    c.since_at = sinceAt(s);
  }
  for (const k of ['why', 'due', 'thanks', 'memory'] as const) if (b[k] !== undefined) c[k] = clip(b[k], LIMITS[k]);
  if (b.url !== undefined) c.url = clip(b.url, LIMITS.url) && (safeUrl(b.url) || fail(400, 'link.badUrl'));
  if (b.status !== undefined) c.status = oneOf<Status>(STATUSES, b.status);
  if (b.doneOn !== undefined) c.done_on = b.doneOn === null ? null : isDay(b.doneOn) ? b.doneOn : fail(400, 'dream.bad');
  if (b.steps !== undefined) c.steps = steps(b.steps);
  if (b.audience !== undefined) c.audience = oneOf<Audience>(AUDIENCES, b.audience);
  if (typeof b.inbox === 'boolean') c.inbox = b.inbox ? 1 : 0;
  if (c.status === 'done' && !c.done_on) fail(400, 'dream.bad');
  return c;
}

const pastTime = (x: unknown, at: string): string =>
  typeof x === 'string' && /^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(x) && !Number.isNaN(Date.parse(x)) && x <= at ? x : at;
/** The journal a new dream comes with. It was written in a locked category, for its owner: each note stays so until they say otherwise. */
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
    c = { audience: 'private', ...(await columns(env, me, b)), id, owner: me.id, created: at, updated: at };
  if (b.created !== undefined) c.created = pastTime(b.created, at);
  const shares = b.shares === undefined ? [] : await chosenShares(env, me, id, b.shares),
    notes = journal(b.notes, at);
  const names = Object.keys(c);
  const [added] = await writeIn(env, me.id, c.custom, [
    env.DB.prepare(`INSERT INTO dreams (${names.join(', ')}) SELECT ${names.map(() => '?').join(', ')}
      WHERE (SELECT COUNT(*) FROM dreams WHERE owner=?) < ${LIMITS.dreams}`).bind(...Object.values(c), me.id),
    ...shareStmts(env, me.id, id, shares),
    ...(notes.length
      ? [
          env.DB.prepare(`INSERT INTO dream_notes (id, dream_id, text, created, alone)
            SELECT value->>'id', ?1, value->>'text', value->>'created', 1 FROM json_each(?2) WHERE EXISTS (SELECT 1 FROM dreams WHERE id=?1)`).bind(
            id,
            JSON.stringify(notes),
          ),
        ]
      : []),
  ]);
  if (!added.meta.changes) fail(400, 'dream.tooMany', { max: LIMITS.dreams });
  // Its page's photo; without it, the dream is kept all the same.
  const bytes = b.photoUrl ? await webPhoto(b.photoUrl) : null;
  if (bytes) await addPhoto(env, { id, owner: me.id }, 'dream', bytes).catch(e => console.log('photo:', (e as Error).message));
  return answer(env, me, id, lang);
}
/** PUT /api/dreams/:id: changes what is given, and nothing else. */
export async function updateDream(env: Env, req: Request, id: string, b: Body, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  const is = await mine(env, me, id);
  // A page from before there were categories of one's own knows only the app's it goes by, and sends it with the rest: that
  // is no wish to leave. Today's page says `custom: null` for one.
  const { category, ...rest } = b,
    stays = is.custom && category === is.category && b.custom !== null;
  const c = { ...(await columns(env, me, stays ? rest : b)), updated: now() };
  const stmts = [
    env.DB.prepare(
      `UPDATE dreams SET ${Object.keys(c)
        .map(k => k + '=?')
        .join(', ')} WHERE id=? AND owner=?`,
    ).bind(...Object.values(c), id, me.id),
  ];
  if (b.shares !== undefined) stmts.push(...shareStmts(env, me.id, id, await chosenShares(env, me, id, b.shares)));
  await writeIn(env, me.id, c.custom, stmts);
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
  const { updated, notes, photos } = b as Partial<Record<keyof EraseInput, unknown>>,
    ids = (x: unknown): string => (Array.isArray(x) && x.every(y => typeof y === 'string') ? JSON.stringify(x) : fail(400, 'dream.bad')),
    // No date is that old: it marks the one to erase, within the batch.
    MARK = '0';
  const other = (table: string, list: string): string =>
    `NOT EXISTS (SELECT 1 FROM ${table} WHERE dream_id=?1 AND id NOT IN (SELECT value FROM json_each(${list})))`;
  const chosen = 'SELECT id FROM dreams WHERE id=? AND owner=? AND deleted=?';
  const [r] = await env.DB.batch([
    env.DB.prepare(`UPDATE dreams SET deleted=?6 WHERE id=?1 AND owner=?2 AND deleted IS NULL AND updated=?3
      AND ${other('dream_notes', '?4')} AND ${other('dream_images', '?5')}`).bind(
      id,
      me.id,
      String(updated),
      ids(notes),
      ids(photos),
      MARK,
    ),
    ...['dream_images', 'dream_photos', 'dream_notes', 'dream_shares'].map(t =>
      env.DB.prepare(`DELETE FROM ${t} WHERE dream_id IN (${chosen})`).bind(id, me.id, MARK),
    ),
    env.DB.prepare('DELETE FROM dreams WHERE id=? AND owner=? AND deleted=?').bind(id, me.id, MARK),
  ]);
  if (!r.meta.changes) fail(409, 'dream.changed');
  return json({ ok: true });
}
export async function restoreDream(env: Env, req: Request, id: string, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  await mine(env, me, id, true);
  await env.DB.prepare('UPDATE dreams SET deleted=NULL WHERE id=?').bind(id).run();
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

/**
 * POST /api/dreams/:id/notes { text, alone? }. `alone: false` is said by a page that showed who would read it. From one that did
 * not, or could not know, a note stays its owner's as soon as a journal of theirs is shared.
 */
export async function addNote(env: Env, req: Request, id: string, b: Body, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  await mine(env, me, id);
  const text = clip(b.text, LIMITS.note) || fail(400, 'dream.bad');
  const r = await env.DB.prepare(`INSERT INTO dream_notes (id, dream_id, text, created, alone)
    SELECT ?1, ?2, ?3, ?4, COALESCE(?5, EXISTS (SELECT 1 FROM dream_shares WHERE owner=?6 AND journal IS NOT NULL))
    WHERE (SELECT COUNT(*) FROM dream_notes WHERE dream_id=?2) < ${LIMITS.notes}`)
    .bind(rid(), id, text, now(), typeof b.alone === 'boolean' ? Number(b.alone) : null, me.id)
    .run();
  if (!r.meta.changes) fail(400, 'dream.tooManyNotes', { max: LIMITS.notes });
  return answer(env, me, id, lang);
}
/** PUT /api/dreams/:id/notes/:note { alone } */
export async function keepNote(env: Env, req: Request, id: string, note: string, b: Body, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  await mine(env, me, id);
  if (typeof b.alone !== 'boolean') fail(400, 'dream.bad');
  await env.DB.prepare('UPDATE dream_notes SET alone=? WHERE id=? AND dream_id=?')
    .bind(b.alone ? 1 : 0, note, id)
    .run();
  return answer(env, me, id, lang);
}
export async function deleteNote(env: Env, req: Request, id: string, note: string, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  await mine(env, me, id);
  await env.DB.prepare('DELETE FROM dream_notes WHERE id=? AND dream_id=?').bind(note, id).run();
  return answer(env, me, id, lang);
}

/** PUT /api/dreams/:id/photo/:kind: one more photo, its bytes as the body. */
export async function putPhoto(env: Env, req: Request, id: string, kind: string, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req),
    d = await mine(env, me, id);
  if (!isKind(kind)) return fail(404, 'request.notFound');
  if (Number(req.headers.get('content-length') || 0) > LIMITS.photoBytes) fail(413, 'photo.tooBig');
  await addPhoto(env, d, kind, new Uint8Array(await req.arrayBuffer()));
  return answer(env, me, id, lang);
}
/** PUT /api/dreams/:id/photos { order: ids }: those of the dream or of the memory, the main one first. */
export async function sortPhotos(env: Env, req: Request, id: string, b: Body, lang: Lang): Promise<Response> {
  const me = await needAccount(env, req);
  await mine(env, me, id);
  await orderPhotos(env, id, b.order);
  return answer(env, me, id, lang);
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
export async function readLink(env: Env, req: Request, b: Body): Promise<Response> {
  await needAccount(env, req);
  return json(await readPage(req, b.url));
}
/** POST /api/photo { url }: an image dragged from another site, for the page to make lighter. */
export async function readPhoto(env: Env, req: Request, b: Body): Promise<Response> {
  await needAccount(env, req);
  const bytes = (await webPhoto(b.url, LIMITS.webPhotoBytes)) || fail(404, 'photo.none');
  return new Response(bytes, {
    headers: { 'content-type': imageType(bytes)!, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
}
export const partners = async (env: Env, req: Request): Promise<Response> => json(await partnersOf(env, await needAccount(env, req)));
export const options = async (env: Env, req: Request, lang: Lang): Promise<Response> =>
  json(await shareOptions(env, await needAccount(env, req), lang));
