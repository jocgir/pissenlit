// Reading an address of the web that a person gave: a photo, or a page. The only place where the server does (photos.ts,
// page.ts), so the rules are the same: https and public names only, redirects followed by hand and each checked again, a
// bounded time and size. The site learns nothing of the person: neither cookies nor headers of theirs are sent.
import { safeUrl } from './util.ts';

const AGENT = 'Mozilla/5.0 (compatible; Pissenlit; +https://pissenlit.descaps.ca)';
const REDIRECTS = 5;
/** Longer than what a person gives (safeUrl): a redirect may carry a signature. */
const LONGEST = 8000;
/** Names that are never on the public web: this machine, a home's or a company's network, and those kept for tests. */
const INSIDE = /(^|\.)(localhost|localdomain|local|internal|intranet|private|corp|home|lan|arpa|test|example|invalid|onion|alt)$/;

/**
 * An address the server may read, or null. One in http is read in https. No number is taken as a host, public or not: a site
 * has a name. URL has already turned the unusual ways to write one (decimal, hexadecimal, short…) into its plain form.
 */
export function publicUrl(raw: unknown, base?: string): string | null {
  let u: URL;
  try {
    const s = base === undefined ? safeUrl(raw) : String(raw);
    if (!s) return null;
    u = new URL(s, base);
  } catch {
    return null;
  }
  if (u.protocol === 'http:' && !u.port) u.protocol = 'https:';
  const host = u.hostname.replace(/\.$/, '');
  if (u.protocol !== 'https:' || u.port || u.username || u.password || u.href.length > LONGEST) return null;
  if (!host.includes('.') || host.startsWith('[') || /^[\d.]+$/.test(host) || INSIDE.test(host)) return null;
  return u.href;
}

/** There is more there than what may be read. */
export class TooBig extends Error {}
/** What is read, at most `max` bytes: TooBig when there is more, or only its beginning when `cut`, null when what it begins with is not `like` that. */
async function bounded(
  r: Response,
  max: number,
  cut: boolean,
  signal: AbortSignal,
  like?: (start: Uint8Array) => boolean,
): Promise<Uint8Array | null> {
  if (!cut && Number(r.headers.get('content-length') || 0) > max) {
    await r.body?.cancel();
    throw new TooBig('too big');
  }
  if (!r.body) return new Uint8Array();
  const reader = r.body.getReader(),
    parts: Uint8Array[] = [],
    late = new Promise<never>((_, no) => signal.addEventListener('abort', () => no(new Error('too slow')), { once: true }));
  // Without a reader left waiting, it is no error.
  late.catch(() => {});
  /** Of the size it says, when it does: a large one is then never there twice. Not before something comes. */
  let room = new Uint8Array(),
    size = 0;
  try {
    while (size <= max) {
      signal.throwIfAborted();
      const { done, value } = await Promise.race([reader.read(), late]);
      if (done) break;
      if (!size) {
        if (like && value.length >= 16 && !like(value)) return null;
        if (!cut) room = new Uint8Array(Number(r.headers.get('content-length')) || 0);
      }
      if (size + value.length <= room.length) room.set(value, size);
      else {
        // It says less than it holds, or nothing: from here on, in pieces.
        if (size && !parts.length) parts.push(room.subarray(0, size));
        parts.push(value);
      }
      size += value.length;
    }
  } finally {
    // The rest is not waited for.
    void reader.cancel().catch(() => {});
  }
  if (size > max && !cut) throw new TooBig('too big');
  if (!parts.length) return room.subarray(0, size);
  const all = new Uint8Array(Math.min(size, max));
  let at = 0;
  for (const p of parts) {
    all.set(p.subarray(0, all.length - at), at);
    at += Math.min(p.length, all.length - at);
  }
  return all;
}

export interface Got {
  /** Where it was in the end, after the redirects. */
  url: string;
  type: string | null;
  bytes: Uint8Array;
}
/** Reads an address; null when it may not be read, does not answer as it should, or is too slow or too big (`tell`: that one is thrown, TooBig). */
export async function readWeb(
  raw: unknown,
  {
    accept,
    language,
    max,
    ms,
    cut = false,
    wanted,
    like,
    tell = false,
  }: {
    accept: string;
    language?: string;
    max: number;
    ms: number;
    cut?: boolean;
    wanted?: RegExp;
    like?: (start: Uint8Array) => boolean;
    tell?: boolean;
  },
): Promise<Got | null> {
  // For the redirects and the reading together.
  const signal = AbortSignal.timeout(ms),
    headers = { accept, 'user-agent': AGENT, ...(language ? { 'accept-language': language } : {}) };
  let url = publicUrl(raw);
  try {
    for (let n = 0; url && n <= REDIRECTS; n++) {
      const r = await fetch(url, { headers, redirect: 'manual', signal }),
        type = r.headers.get('content-type');
      if ([301, 302, 303, 307, 308].includes(r.status)) {
        const to = r.headers.get('location');
        await r.body?.cancel();
        url = to ? publicUrl(to, url) : null;
        continue;
      }
      if (!r.ok || (wanted && type && !wanted.test(type))) {
        await r.body?.cancel();
        return null;
      }
      const bytes = await bounded(r, max, cut, signal, like);
      return bytes && { url, type, bytes };
    }
  } catch (e) {
    if (tell && e instanceof TooBig) throw e;
    // Never the address: it says what the person looks at.
    console.log('web:', (e as Error).message);
  }
  return null;
}
