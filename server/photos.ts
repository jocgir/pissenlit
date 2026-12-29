// The photos: at most one of the dream and one of the day it came true. They are kept in the database, in a table of
// their own; only this module reads or writes them, so they could move elsewhere (R2) without touching the rest.
// The page shrinks a photo before sending it; one from the web is kept as is, and skipped when too big. The type is
// read from the bytes, never from what the sender says. A new photo has a new address, so each is cached long.
import { LIMITS, type PhotoKind } from '../shared/dream.ts';
import { fail, safeUrl } from './util.ts';
import type { DreamRow, Env } from './types.ts';

export const isKind = (x: string): x is PhotoKind => x === 'dream' || x === 'memory';
const COLUMN: Record<PhotoKind, 'photo' | 'memory_photo'> = { dream: 'photo', memory: 'memory_photo' };

/** The address of a dream's photo under `base` (the API's, or a secret link's), or null. */
export function photoAddress(d: DreamRow, kind: PhotoKind, base = '/api'): string | null {
  const v = d[COLUMN[kind]];
  return v ? `${base}/dreams/${encodeURIComponent(d.id)}/photo/${kind}?v=${v}` : null;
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

/** Keeps a photo in place of the one it had. */
export async function savePhoto(env: Env, d: Pick<DreamRow, 'id' | 'owner'>, kind: PhotoKind, bytes: Uint8Array): Promise<void> {
  if (!bytes.length) fail(400, 'photo.badType');
  if (bytes.length > LIMITS.photoBytes) fail(413, 'photo.tooBig');
  const type = imageType(bytes) || fail(415, 'photo.badType');
  const used = await env.DB.prepare(`SELECT COALESCE(SUM(LENGTH(p.data)), 0) n FROM dream_photos p JOIN dreams d ON d.id=p.dream_id
    WHERE d.owner=? AND NOT (p.dream_id=? AND p.kind=?)`)
    .bind(d.owner, d.id, kind)
    .first<{ n: number }>();
  if ((used?.n ?? 0) + bytes.length > LIMITS.accountBytes) fail(413, 'photo.full');
  const col = COLUMN[kind];
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO dream_photos (dream_id, kind, type, data) VALUES (?,?,?,?)
      ON CONFLICT (dream_id, kind) DO UPDATE SET type=excluded.type, data=excluded.data`).bind(d.id, kind, type, bytes),
    env.DB.prepare(`UPDATE dreams SET ${col}=MAX(${col}+1, ?) WHERE id=?`).bind(Date.now(), d.id),
  ]);
}
export async function removePhoto(env: Env, id: string, kind: PhotoKind): Promise<void> {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM dream_photos WHERE dream_id=? AND kind=?').bind(id, kind),
    env.DB.prepare(`UPDATE dreams SET ${COLUMN[kind]}=0 WHERE id=?`).bind(id),
  ]);
}
/** A photo's bytes, for whoever was checked to see its dream. `seconds`: how long their browser may keep it. */
export async function photoResponse(env: Env, id: string, kind: PhotoKind, seconds: number): Promise<Response> {
  const p =
    (await env.DB.prepare('SELECT type, data FROM dream_photos WHERE dream_id=? AND kind=?')
      .bind(id, kind)
      .first<{ type: string; data: ArrayBuffer | number[] }>()) || fail(404, 'photo.none');
  return new Response(p.data instanceof ArrayBuffer ? p.data : new Uint8Array(p.data), {
    headers: { 'content-type': p.type, 'cache-control': `private, max-age=${seconds}`, 'x-content-type-options': 'nosniff' },
  });
}
/** A photo's bytes from the web, or null: no answer, too big, or not a photo. */
export async function webPhoto(raw: unknown): Promise<Uint8Array | null> {
  const url = safeUrl(raw);
  if (!url) return null;
  try {
    const r = await fetch(url, {
      headers: { accept: 'image/*', 'user-agent': 'Mozilla/5.0 (compatible; Pissenlit; +https://pissenlit.descaps.ca)' },
      signal: AbortSignal.timeout(10000),
    });
    if (!r.ok || Number(r.headers.get('content-length') || 0) > LIMITS.photoBytes) return null;
    const bytes = new Uint8Array(await r.arrayBuffer());
    return bytes.length <= LIMITS.photoBytes && imageType(bytes) ? bytes : null;
  } catch (e) {
    console.log('photo:', (e as Error).message);
    return null;
  }
}
