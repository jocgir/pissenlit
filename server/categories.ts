// The categories of a list: the app's, maybe under another name, and the owner's own, in the owner's order.
//
// A dream in one of the owner's own also keeps one of the app's (dreams.category), so it always has a place: when its
// category is gone, it is found there. Someone else is told only of the categories that hold a dream they see.
import type { CategoryView, Dream } from '../shared/api.ts';
import { baseOf, CATEGORIES, GARDEN_ID, isCategory, isDrawing, LIMITS, placeIn, type Category, type Drawing } from '../shared/dream.ts';
import { needAccount } from './account.ts';
import type { Body, Env, ListRow } from './types.ts';
import { clip, fail, json, now, parseList, rid } from './util.ts';

export interface Own {
  id: string;
  name: string;
  drawing: Drawing;
}
/** An owner's own categories, the oldest first. */
export async function ownCategories(env: Env, owner: string): Promise<Own[]> {
  const rows = await env.DB.prepare('SELECT id, name, drawing FROM dream_categories WHERE owner=? ORDER BY created, id')
    .bind(owner)
    .all<Own>();
  // A drawing the app no longer has.
  return rows.results.map(c => ({ ...c, drawing: isDrawing(c.drawing) ? c.drawing : 'sprout' }));
}
/** How many dreams each of them holds, those to sort and those in the bin included. */
export async function countDreams(env: Env, owner: string, own: Own[]): Promise<(Own & { count: number })[]> {
  if (!own.length) return [];
  const rows = await env.DB.prepare('SELECT custom id, COUNT(*) n FROM dreams WHERE owner=? AND custom IS NOT NULL GROUP BY custom')
    .bind(owner)
    .all<{ id: string; n: number }>();
  return own.map(c => ({ ...c, count: rows.results.find(r => r.id === c.id)?.n ?? 0 }));
}
const namesOf = (list: ListRow): Record<string, unknown> => {
  try {
    return JSON.parse(list.names) ?? {};
  } catch {
    return {};
  }
};
/** All of them, in order, for the owner. */
export function allCategories(list: ListRow, own: Own[]): CategoryView[] {
  const names = namesOf(list),
    order = parseList<string>(list.category_order),
    rank = (id: string): number => (order.includes(id) ? order.indexOf(id) : order.length);
  return [...CATEGORIES.map(id => ({ id, name: clip(names[id], LIMITS.category), drawing: null })), ...own].sort(
    (a, b) => rank(a.id) - rank(b.id),
  );
}
/** Where the garden stands among them, for its owner: the last one until it is moved. */
export function gardenPlace(list: ListRow, all: CategoryView[]): number {
  const order = parseList<string>(list.category_order),
    at = order.indexOf(GARDEN_ID);
  return at < 0 ? all.length : all.filter(c => order.includes(c.id) && order.indexOf(c.id) < at).length;
}
/** Those that hold one of these dreams, for someone else: no other name is said, nor how many dreams each holds. */
export const seenCategories = (all: CategoryView[], dreams: Dream[]): CategoryView[] => {
  const used = new Set(dreams.map(d => placeIn(all, d)));
  return all.filter(c => used.has(c.id)).map(({ id, name, drawing }) => ({ id, name, drawing }));
};

/** Where a request puts a dream: the columns for one of the app's categories, or for one of the owner's own. */
export async function place(env: Env, owner: string, id: unknown): Promise<{ category: Category; custom: string | null }> {
  if (isCategory(id)) return { category: id, custom: null };
  if (typeof id !== 'string') return fail(400, 'dream.bad');
  const c = (await ownCategories(env, owner)).find(x => x.id === id) || fail(404, 'category.notFound');
  return { category: baseOf(c.drawing), custom: c.id };
}
/**
 * Writes all of it or nothing, with dreams put in `custom`: nothing when that category is gone by then, removed on another
 * device since place() read it. The last statement then fails, which takes back those before it.
 */
export async function writeIn(
  env: Env,
  owner: string,
  custom: string | null | undefined,
  stmts: D1PreparedStatement[],
): Promise<D1Result[]> {
  if (!custom) return env.DB.batch(stmts);
  const there = env.DB.prepare(
    "SELECT CASE WHEN EXISTS (SELECT 1 FROM dream_categories WHERE id=?1 AND owner=?2) THEN 1 ELSE json('gone ' || ?1) END",
  ).bind(custom, owner);
  try {
    return await env.DB.batch([...stmts, there]);
  } catch (e) {
    if (/malformed JSON/i.test((e as Error).message)) return fail(404, 'category.notFound');
    throw e;
  }
}
const nameIn = (b: Body): string => clip(b.name, LIMITS.category) || fail(400, 'category.nameRequired');
const drawingIn = (b: Body): Drawing => (isDrawing(b.drawing) ? b.drawing : fail(400, 'dream.bad'));

/** POST /api/categories { name, drawing } */
export async function createCategory(env: Env, req: Request, b: Body): Promise<Response> {
  const me = await needAccount(env, req),
    c = { id: rid(), name: nameIn(b), drawing: drawingIn(b) };
  const r = await env.DB.prepare(`INSERT INTO dream_categories (id, owner, name, drawing, created) SELECT ?,?,?,?,?
    WHERE (SELECT COUNT(*) FROM dream_categories WHERE owner=?) < ${LIMITS.categories}`)
    .bind(c.id, me.id, c.name, c.drawing, now(), me.id)
    .run();
  if (!r.meta.changes) fail(400, 'category.tooMany', { max: LIMITS.categories });
  return json({ ...c, count: 0 } satisfies CategoryView);
}
/** PUT /api/categories/:id { name, drawing }; one of the app's: { name }, null for its own name again. */
export async function saveCategory(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  if (isCategory(id)) {
    // The id is one of the app's: safe in a JSON path. One name at a time, so that two devices lose nothing.
    const name = b.name === null || b.name === '' ? null : nameIn(b),
      at = `$.${id}`;
    await (name
      ? env.DB.prepare('UPDATE dream_lists SET names=json_set(names, ?, ?) WHERE owner=?').bind(at, name, me.id)
      : env.DB.prepare('UPDATE dream_lists SET names=json_remove(names, ?) WHERE owner=?').bind(at, me.id)
    ).run();
    return json({ ok: true });
  }
  const name = nameIn(b),
    drawing = drawingIn(b);
  const [r] = await env.DB.batch([
    env.DB.prepare('UPDATE dream_categories SET name=?, drawing=? WHERE id=? AND owner=?').bind(name, drawing, id, me.id),
    env.DB.prepare('UPDATE dreams SET category=? WHERE owner=? AND custom=?').bind(baseOf(drawing), me.id, id),
  ]);
  if (!r.meta.changes) fail(404, 'category.notFound');
  return json({ ok: true });
}
/**
 * POST /api/categories/:id/remove { to }: its dreams, those to sort and in the bin included, go to another category, then it
 * is removed, both or neither. Without `to`, only an empty one is.
 */
export async function removeCategory(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const me = await needAccount(env, req);
  if (!(await ownCategories(env, me.id)).some(c => c.id === id)) fail(404, 'category.notFound');
  if (b.to === id) fail(400, 'dream.bad');
  const to = b.to ? await place(env, me.id, b.to) : null;
  const done = await writeIn(env, me.id, to?.custom, [
    ...(to
      ? [
          // After those already there, in the order they had.
          env.DB.prepare(`UPDATE dreams SET category=?, custom=?, rank=? || ' ' || COALESCE(rank, created || ' ' || id)
            WHERE owner=? AND custom=?`).bind(to.category, to.custom, now(), me.id, id),
        ]
      : []),
    env.DB.prepare(`DELETE FROM dream_categories WHERE id=?1 AND owner=?2
      AND NOT EXISTS (SELECT 1 FROM dreams WHERE owner=?2 AND custom=?1)`).bind(id, me.id),
  ]);
  if (!done[to ? 1 : 0].meta.changes) fail(409, 'category.notEmpty');
  return json({ ok: true });
}
/** The order a request asks for: ids that are mine or the app's, each once. One that does not know the garden leaves it where it was. */
export async function orderIn(env: Env, list: ListRow, raw: unknown[]): Promise<string> {
  const known = new Set<unknown>([...CATEGORIES, GARDEN_ID, ...(await ownCategories(env, list.owner)).map(c => c.id)]),
    order = [...new Set(raw)].filter(id => known.has(id)),
    was = parseList<string>(list.category_order).indexOf(GARDEN_ID);
  if (was >= 0 && !order.includes(GARDEN_ID)) order.splice(was, 0, GARDEN_ID);
  return JSON.stringify(order);
}
