// Reading a web page for a new dream: its title, its photo and the category it seems to belong to. Nothing is saved.
// A site that refuses the app is no failure: the link is kept, with a title made from its address.
import type { PageRead } from '../shared/api.ts';
import { guessCategory, LIMITS } from '../shared/dream.ts';
import { fail, safeUrl } from './util.ts';

const MAX_PAGE = 3_000_000;
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', eacute: 'é', egrave: 'è', agrave: 'à', ecirc: 'ê', ccedil: 'ç', rsquo: '’', laquo: '«', raquo: '»', ndash: '–', mdash: '—', hellip: '…' }; // biome-ignore format: one table
const char = (n: number): string => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
const plain = (s: string): string =>
  s
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, d) => char(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => char(parseInt(h, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .replace(/\s+/g, ' ')
    .trim();

/** The content of the first <meta> that has one of these names (property or name), in the order asked. */
function meta(tags: string[], ...names: string[]): string | null {
  for (const name of names)
    for (const tag of tags) {
      if (tag.match(/\b(?:property|name|itemprop)\s*=\s*["']?([^"'\s>]+)/i)?.[1].toLowerCase() !== name) continue;
      const m = tag.match(/\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i),
        text = plain(m?.[1] ?? m?.[2] ?? '');
      if (text) return text;
    }
  return null;
}
/** Images that stand for the site rather than for what the page shows. */
const NOT_A_PHOTO = /(^|[-_.])(logos?|placeholder|favicon|no[-_]?(image|photo))([-_.\d]|$)|\.svg$/i;

/** What a page says of itself. */
export function readHtml(html: string, url: string): { title: string | null; image: string | null } {
  const tags = html.match(/<meta\b[^>]*>/gi) || [],
    site = meta(tags, 'og:site_name');
  let title = meta(tags, 'og:title', 'twitter:title') ?? (plain(html.match(/<title\b[^>]*>([^<]*)/i)?.[1] ?? '') || null);
  // « Hiking boots | The shop »: the site's name is not part of the dream.
  if (title && site) {
    const end = title.match(/^(.+\S)\s+[|–—·-]\s+([^|–—·]+)$/);
    if (end && end[2].trim().toLowerCase() === site.toLowerCase()) title = end[1];
  }
  let image: string | null = null;
  const src = meta(tags, 'og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src', 'image');
  if (src)
    try {
      const u = new URL(src, url);
      if (/^https?:$/.test(u.protocol) && !NOT_A_PHOTO.test(u.pathname.split('/').pop() || '')) image = u.href;
    } catch {}
  return { title: title?.slice(0, LIMITS.title) ?? null, image };
}
/** A title from an address's last words: « /voyages/kayak-parmi-les-icebergs » gives « Kayak parmi les icebergs ». */
export function titleFromUrl(url: string): string {
  let t = new URL(url).pathname.split('/').filter(Boolean).pop() ?? '';
  try {
    t = decodeURIComponent(t);
  } catch {}
  t = t
    .replace(/\.\w{2,5}$/, '')
    .replace(/[-_+]+/g, ' ')
    .trim();
  // An article number or a code is no title.
  return /\p{L}{3}/u.test(t) && t.includes(' ') ? (t[0].toUpperCase() + t.slice(1)).slice(0, LIMITS.title) : '';
}

/** A page's text in its own encoding: its header's, else the one it declares, else UTF-8. */
function decode(bytes: ArrayBuffer, type: string | null): string {
  const head = new TextDecoder('latin1').decode(bytes.slice(0, 2048)),
    name = (type?.match(/charset=["']?([\w-]+)/i) ?? head.match(/<meta[^>]+charset=["']?([\w-]+)/i))?.[1];
  try {
    return new TextDecoder(name || 'utf-8').decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

export async function readPage(req: Request, raw: unknown): Promise<PageRead> {
  const asked = safeUrl(raw) || fail(400, 'link.badUrl');
  let html = '',
    url = asked;
  try {
    const r = await fetch(asked, {
      headers: {
        accept: 'text/html,application/xhtml+xml',
        'accept-language': req.headers.get('accept-language') || 'fr,en;q=0.8',
        'user-agent': 'Mozilla/5.0 (compatible; Pissenlit; +https://pissenlit.descaps.ca)',
      },
      signal: AbortSignal.timeout(12000),
    });
    if (r.ok && /html/i.test(r.headers.get('content-type') || 'html')) {
      html = decode((await r.arrayBuffer()).slice(0, MAX_PAGE), r.headers.get('content-type'));
      if (r.url && r.url.length <= LIMITS.url) url = r.url;
    }
  } catch (e) {
    console.log('page:', (e as Error).message);
  }
  const { title, image } = readHtml(html, url),
    guess = titleFromUrl(url);
  return {
    url,
    site: new URL(url).hostname.replace(/^www\./, ''),
    title: title ?? guess,
    image,
    category: guessCategory(`${title ?? ''} ${guess} ${new URL(url).hostname}`),
    blocked: !title,
  };
}
