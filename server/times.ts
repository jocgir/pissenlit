// The times a dream came true. The first one is in the dream's own columns (done_on, thanks, memory, and the photos without a
// `time`), where it always was: a page from before knows no other, and changes only that one. The others are in dream_times.
// Each has an id; when the first is removed, the next one added takes its place, with its id (dreams.first_time). Whoever
// sees the dream sees all of its times: they are read with the same condition as the dream itself (dreams.ts).
import type { Time } from '../shared/api.ts';
import { FIRST, isWhen, latestFirst, LIMITS } from '../shared/dream.ts';
import type { Photos } from './photos.ts';
import type { Body, DreamRow, Env } from './types.ts';
import { clip, fail, now, rid } from './util.ts';

export interface TimeRow {
  id: string;
  dream_id: string;
  done_on: string;
  thanks: string | null;
  memory: string | null;
}
/** The times, but the first, of the dreams « d » that `where` keeps, by dream, as they were added. */
export async function timesOf(env: Env, where: string, binds: string[]): Promise<Map<string, TimeRow[]>> {
  const rows = await env.DB.prepare(`SELECT t.id, t.dream_id, t.done_on, t.thanks, t.memory
    FROM dream_times t JOIN dreams d ON d.id=t.dream_id WHERE ${where} ORDER BY t.created, t.id`)
    .bind(...binds)
    .all<TimeRow>();
  const of = new Map<string, TimeRow[]>();
  for (const t of rows.results) of.set(t.dream_id, [...(of.get(t.dream_id) ?? []), t]);
  return of;
}
export const firstOf = (d: Pick<DreamRow, 'first_time'>): string => d.first_time ?? FIRST;
/** All the times of a dream, the latest first. */
export function timesView(d: DreamRow, others: TimeRow[] = [], photos?: Photos): Time[] {
  const first: Time[] =
    d.done_on || d.status === 'done'
      ? [{ id: firstOf(d), on: d.done_on ?? '', thanks: d.thanks, memory: d.memory, photos: photos?.memory ?? [] }]
      : [];
  return latestFirst([
    ...first,
    ...others.map(t => ({ id: t.id, on: t.done_on, thanks: t.thanks, memory: t.memory, photos: photos?.times[t.id] ?? [] })),
  ]);
}
/**
 * Whether a request means the time in the dream's own columns, by its id. A page from before says none: it means the one that was
 * always there, and is refused once another is in its place, which it would write over.
 */
export function checkFirst(d: DreamRow, said: unknown): void {
  if ((said ?? FIRST) !== firstOf(d)) fail(409, 'dream.changed');
}

const words = (b: Body): { thanks?: string | null; memory?: string | null } => ({
  ...(b.thanks === undefined ? {} : { thanks: clip(b.thanks, LIMITS.thanks) }),
  ...(b.memory === undefined ? {} : { memory: clip(b.memory, LIMITS.memory) }),
});
const day = (x: unknown): string => (isWhen(x) ? x : fail(400, 'dream.bad'));
const touched = (env: Env, dream: string): D1PreparedStatement =>
  env.DB.prepare('UPDATE dreams SET updated=? WHERE id=?').bind(now(), dream);

/** The other times that a new dream comes with, checked. */
export function newTimes(raw: unknown): Omit<TimeRow, 'dream_id'>[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > LIMITS.times - 1) return fail(400, 'dream.bad');
  return raw.map((t: Body | null) => ({ id: rid(), done_on: day(t?.on), thanks: null, memory: null, ...words(t ?? {}) }));
}
/** Writes them, if the dream is there. They keep their order: `created` is what gives it. */
export const timesStmt = (env: Env, dream: string, times: Omit<TimeRow, 'dream_id'>[], at: string): D1PreparedStatement =>
  env.DB.prepare(`INSERT INTO dream_times (id, dream_id, done_on, thanks, memory, created)
    SELECT value->>'id', ?1, value->>'done_on', value->>'thanks', value->>'memory', ?3 || '/' || printf('%03d', key)
    FROM json_each(?2) WHERE EXISTS (SELECT 1 FROM dreams WHERE id=?1)`).bind(dream, JSON.stringify(times), at);

/** One more time, for a dream that already came true. Asked again with the same id, it is the same one. */
export async function insertTime(env: Env, d: DreamRow, b: Body): Promise<void> {
  if (d.status !== 'done') fail(409, 'dream.changed');
  const id = b.id === undefined ? rid() : typeof b.id === 'string' && /^[\w-]{10,40}$/.test(b.id) ? b.id : fail(400, 'dream.bad'),
    t = { on: day(b.on), thanks: null, memory: null, ...words(b) };
  // Asked again, once it took the place of the first.
  if (id === firstOf(d)) return updateTime(env, d, id, t);
  const [r] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO dream_times (id, dream_id, done_on, thanks, memory, created) SELECT ?1, ?2, ?3, ?4, ?5, ?6
      WHERE EXISTS (SELECT 1 FROM dreams WHERE id=?2 AND status='done' AND first_time IS NOT ?1)
        AND ((SELECT COUNT(*) FROM dream_times WHERE dream_id=?2) < ${LIMITS.times - 1}
          OR EXISTS (SELECT 1 FROM dream_times WHERE dream_id=?2 AND id=?1))
      ON CONFLICT (id) DO UPDATE SET done_on=excluded.done_on, thanks=excluded.thanks, memory=excluded.memory
        WHERE dream_id=excluded.dream_id`).bind(id, d.id, t.on, t.thanks, t.memory, now()),
    touched(env, d.id),
  ]);
  if (r.meta.changes) return;
  const all = await env.DB.prepare('SELECT COUNT(*) n FROM dream_times WHERE dream_id=?').bind(d.id).first<{ n: number }>();
  if (all && all.n >= LIMITS.times - 1) fail(400, 'dream.tooManyTimes', { max: LIMITS.times });
  fail(409, 'dream.changed');
}
/**
 * Stops the batch it is in, when a change of the dream no longer holds: `first`, its first time is not the one that was read;
 * `undone`, it came true several times, which only a page that does not know it takes back.
 */
export const stillSo = (env: Env, d: DreamRow, first: boolean, undone: boolean, untouched = false): D1PreparedStatement =>
  env.DB.prepare(`SELECT CASE WHEN (?3=0 OR EXISTS (SELECT 1 FROM dreams WHERE id=?1 AND first_time IS ?2))
    AND (?4=0 OR NOT EXISTS (SELECT 1 FROM dream_times t JOIN dreams d ON d.id=t.dream_id WHERE d.id=?1 AND d.status='done'))
    AND (?5=0 OR EXISTS (SELECT 1 FROM dreams WHERE id=?1 AND updated=?6)) THEN 1 ELSE json('changed ' || ?1) END`).bind(
    d.id,
    d.first_time,
    first ? 1 : 0,
    undone ? 1 : 0,
    untouched ? 1 : 0,
    d.updated,
  );
/** Changes what is given of one time, and nothing else; with `was`, only if that is still what it says. */
export async function updateTime(env: Env, d: DreamRow, time: string, b: Body): Promise<void> {
  if (b.was !== undefined && (typeof b.was !== 'object' || !b.was)) fail(400, 'dream.bad');
  const c = { ...(b.on === undefined ? {} : { done_on: day(b.on) }), ...words(b) },
    keys = Object.keys(c),
    read = (b.was ?? {}) as Partial<Record<string, unknown>>,
    told = keys.filter(k => (k === 'done_on' ? 'on' : k) in read),
    still = told.map(k => ` AND (${k} IS ? OR ${k} IS ?)`).join(''),
    stays = told.flatMap(k => [String(read[k === 'done_on' ? 'on' : k] ?? '') || null, c[k as keyof typeof c] ?? null]);
  if (!keys.length) return;
  const set = keys.map(k => k + '=?').join(', '),
    [r] = await env.DB.batch([
      time === firstOf(d)
        ? // Only while it is still the one there.
          env.DB.prepare(`UPDATE dreams SET ${set} WHERE id=? AND first_time IS ?${still}`).bind(
            ...Object.values(c),
            d.id,
            d.first_time,
            ...stays,
          )
        : env.DB.prepare(`UPDATE dream_times SET ${set} WHERE dream_id=? AND id=?${still}`).bind(...Object.values(c), d.id, time, ...stays),
      touched(env, d.id),
    ]);
  if (!r.meta.changes) fail(409, 'dream.changed');
}
/** Removes one time with its photos, never the only one. In the place of the first comes the next one added, whole. */
export async function deleteTime(env: Env, d: DreamRow, time: string): Promise<void> {
  if (time !== firstOf(d)) {
    const [, r] = await env.DB.batch([
      env.DB.prepare('DELETE FROM dream_images WHERE dream_id=? AND time=?').bind(d.id, time),
      env.DB.prepare('DELETE FROM dream_times WHERE dream_id=? AND id=?').bind(d.id, time),
      touched(env, d.id),
    ]);
    if (!r.meta.changes) fail(409, 'dream.changed');
    return;
  }
  const next =
    (await env.DB.prepare('SELECT id FROM dream_times WHERE dream_id=? ORDER BY created, id LIMIT 1').bind(d.id).first<{ id: string }>()) ||
    fail(400, 'dream.bad');
  // It has taken the place, and is not yet gone from where it was: true within this batch only.
  const moving = 'EXISTS (SELECT 1 FROM dreams d JOIN dream_times t ON t.dream_id=d.id AND t.id=d.first_time WHERE d.id=?1 AND t.id=?2)';
  const [r] = await env.DB.batch([
    env.DB.prepare(`UPDATE dreams SET (done_on, thanks, memory, first_time, updated) =
        (SELECT done_on, thanks, memory, id, ?4 FROM dream_times WHERE id=?2)
      WHERE id=?1 AND first_time IS ?3 AND EXISTS (SELECT 1 FROM dream_times WHERE id=?2 AND dream_id=?1)`).bind(
      d.id,
      next.id,
      d.first_time,
      now(),
    ),
    // From before there could be several photos: it would follow in dream_images.
    env.DB.prepare(`DELETE FROM dream_photos WHERE dream_id=?1 AND kind='memory' AND ${moving}`).bind(d.id, next.id),
    env.DB.prepare(`DELETE FROM dream_images WHERE dream_id=?1 AND kind='memory' AND time IS NULL AND ${moving}`).bind(d.id, next.id),
    env.DB.prepare(`UPDATE dream_images SET time=NULL WHERE dream_id=?1 AND time=?2 AND ${moving}`).bind(d.id, next.id),
    env.DB.prepare(`DELETE FROM dream_times WHERE dream_id=?1 AND id=?2 AND ${moving}`).bind(d.id, next.id),
  ]);
  if (!r.meta.changes) fail(409, 'dream.changed');
}
