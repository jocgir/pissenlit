// The photos: up to twelve of the dream and twelve of the day it came true, in order, the main one first; each may have
// a credit. They are kept in the database, in a table of their own; only this module reads or writes them, so they could
// move elsewhere (R2) without touching the rest. The page shrinks a photo before sending it; one from the web is kept as
// is, and skipped when too big. The type is read from the bytes, never from what the sender says. A photo never changes
// at its address, so each is cached long. Who may see one is checked by the callers: whoever sees its dream.
import type { Photo } from '../shared/api.ts';
import { LIMITS, type PhotoKind } from '../shared/dream.ts';
import { clip, fail, rid, safeUrl } from './util.ts';
import type { Body, DreamRow, Env } from './types.ts';

export const isKind = (x: unknown): x is PhotoKind => x === 'dream' || x === 'memory';

export type Photos = Record<PhotoKind, Photo[]>;
interface PhotoRow extends Omit<Photo, 'url'> {
  dream_id: string;
  kind: PhotoKind;
}
/**
 * The photos of the dreams « d » that `where` keeps, by dream: their addresses and credits, never their bytes. `base`: what
 * the addresses start with (the API's, or a secret link's).
 */
export async function photosOf(env: Env, where: string, binds: string[], base = '/api'): Promise<Map<string, Photos>> {
  const rows = await env.DB.prepare(`SELECT p.id, p.dream_id, p.kind, p.author, p.license, p.source
    FROM dream_images p JOIN dreams d ON d.id=p.dream_id WHERE ${where} ORDER BY p.dream_id, p.kind, p.pos, p.id`)
    .bind(...binds)
    .all<PhotoRow>();
  const of = new Map<string, Photos>();
  for (const { dream_id, kind, id, ...credit } of rows.results) {
    if (!of.has(dream_id)) of.set(dream_id, { dream: [], memory: [] });
    of.get(dream_id)![kind].push({
      id,
      url: `${base}/dreams/${encodeURIComponent(dream_id)}/photos/${encodeURIComponent(id)}`,
      ...credit,
    });
  }
  return of;
}

/** The image type of some bytes: JPEG, PNG, WebP or GIF, else null. */
export function imageType(b: Uint8Array): string | null {
  const s = (i: number, n: number) => String.fromCharCode(...b.subarray(i, i + n));
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (s(0, 8) === '\x89PNG\r\n\x1a\n') return 'image/png';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'image/webp';
  if (s(0, 4) === 'GIF8') return 'image/gif';
  return null;
}

const COUNT = '(SELECT COUNT(*) FROM dream_images WHERE dream_id=?1 AND kind=?2)',
  USED = '(SELECT COALESCE(SUM(p.bytes), 0) FROM dream_images p JOIN dreams d ON d.id=p.dream_id WHERE d.owner=?3)',
  ALL = '(SELECT COALESCE(SUM(bytes), 0) FROM dream_images)';
/** Adds a photo after those there are. The limits are checked as it is written: two sent at once cannot both pass. */
export async function addPhoto(env: Env, d: Pick<DreamRow, 'id' | 'owner'>, kind: PhotoKind, bytes: Uint8Array): Promise<void> {
  if (!bytes.length) fail(400, 'photo.badType');
  if (bytes.length > LIMITS.photoBytes) fail(413, 'photo.tooBig');
  const type = imageType(bytes) || fail(415, 'photo.badType'),
    n = bytes.length;
  const added = await env.DB.prepare(`INSERT INTO dream_images (id, dream_id, kind, pos, type, bytes, data)
    SELECT ?4, ?1, ?2, (SELECT COALESCE(MAX(pos) + 1, 0) FROM dream_images WHERE dream_id=?1 AND kind=?2), ?5, ?6, ?7
    WHERE ${COUNT} < ${LIMITS.photos} AND ${USED} + ?6 <= ${LIMITS.accountBytes} AND ${ALL} + ?6 <= ${LIMITS.allBytes}`)
    .bind(d.id, kind, d.owner, rid(), type, n, bytes)
    .run();
  if (added.meta.changes) return;
  const is = (await env.DB.prepare(`SELECT ${COUNT} count, ${USED} used`)
    .bind(d.id, kind, d.owner)
    .first<{ count: number; used: number }>())!;
  if (is.count >= LIMITS.photos) fail(400, 'photo.tooMany', { max: LIMITS.photos });
  fail(413, is.used + n > LIMITS.accountBytes ? 'photo.full' : 'photo.noRoom');
}
/** Removes one, and what dream_photos may still have of it. */
export async function removePhoto(env: Env, dream: string, id: string): Promise<void> {
  const [gone] = await env.DB.batch([
    env.DB.prepare('DELETE FROM dream_images WHERE dream_id=? AND id=?').bind(dream, id),
    env.DB.prepare("DELETE FROM dream_photos WHERE dream_id=? AND dream_id || '-' || kind=?").bind(dream, id),
  ]);
  if (!gone.meta.changes) fail(404, 'photo.none');
}
/** Its dream has changed: one read before is no longer erased as it was (dreams.ts, eraseDream). */
const touched = (env: Env, dream: string): D1PreparedStatement =>
  env.DB.prepare('UPDATE dreams SET updated=? WHERE id=?').bind(new Date().toISOString(), dream);
/** Puts these first, in this order; any other (added meanwhile on another device) stays after them. */
export async function orderPhotos(env: Env, dream: string, raw: unknown): Promise<void> {
  if (!Array.isArray(raw) || raw.length > 2 * LIMITS.photos || raw.some(x => typeof x !== 'string')) fail(400, 'dream.bad');
  const order = JSON.stringify(raw);
  await env.DB.batch([
    env.DB.prepare(`UPDATE dream_images SET pos=COALESCE((SELECT key FROM json_each(?1) WHERE value=dream_images.id), pos + 1000)
    WHERE dream_id=?2 AND kind IN (SELECT kind FROM dream_images WHERE dream_id=?2 AND id IN (SELECT value FROM json_each(?1)))`).bind(
      order,
      dream,
    ),
    touched(env, dream),
  ]);
}
/** Says whose photo it is: author, license, where it comes from. Each may be left empty. */
export async function creditPhoto(env: Env, dream: string, id: string, b: Body): Promise<void> {
  const source = clip(b.source, LIMITS.url) && (safeUrl(b.source) || fail(400, 'link.badUrl'));
  const [r] = await env.DB.batch([
    env.DB.prepare('UPDATE dream_images SET author=?, license=?, source=? WHERE dream_id=? AND id=?').bind(
      clip(b.author, LIMITS.credit),
      clip(b.license, LIMITS.credit),
      source,
      dream,
      id,
    ),
    touched(env, dream),
  ]);
  if (!r.meta.changes) fail(404, 'photo.none');
}
/** A photo's bytes, for whoever was checked to see its dream. `seconds`: how long their browser may keep it. */
export async function photoResponse(env: Env, dream: string, id: string, seconds: number): Promise<Response> {
  const p =
    (await env.DB.prepare('SELECT type, data FROM dream_images WHERE dream_id=? AND id=?')
      .bind(dream, id)
      .first<{ type: string; data: ArrayBuffer | number[] }>()) || fail(404, 'photo.none');
  return new Response(p.data instanceof ArrayBuffer ? p.data : new Uint8Array(p.data), {
    headers: { 'content-type': p.type, 'cache-control': `private, max-age=${seconds}`, 'x-content-type-options': 'nosniff' },
  });
}
/** A photo's bytes from the web, or null: no answer, more than `max`, or not a photo. */
export async function webPhoto(raw: unknown, max: number = LIMITS.photoBytes): Promise<Uint8Array | null> {
  const url = safeUrl(raw);
  if (!url) return null;
  try {
    const r = await fetch(url, {
      headers: { accept: 'image/*', 'user-agent': 'Mozilla/5.0 (compatible; Pissenlit; +https://pissenlit.descaps.ca)' },
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok || Number(r.headers.get('content-length') || 0) > max) return null;
    const bytes = new Uint8Array(await r.arrayBuffer());
    return bytes.length <= max && imageType(bytes) ? bytes : null;
  } catch (e) {
    console.log('photo:', (e as Error).message);
    return null;
  }
}
