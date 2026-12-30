// The rules of a dream, shared by the server and the page: its categories, its limits, since when it is dreamed of.

/** The categories, in the order shown. Their names are in the catalogs (category.<id>). */
export const CATEGORIES = [
  'travel',
  'adventure',
  'nature',
  'challenge',
  'object',
  'learn',
  'create',
  'culture',
  'food',
  'family',
  'give',
  'career',
  'dare',
  'joy',
  'legacy',
] as const;
export type Category = (typeof CATEGORIES)[number];
export const isCategory = (x: unknown): x is Category => (CATEGORIES as readonly unknown[]).includes(x);

/**
 * The garden among the categories: its id, on its owner's list. No dream on the server is ever in it. Closed, it stands for
 * every locked category; open, for the first one, and each other has an id of the page's own, `garden:…`.
 */
export const GARDEN_ID = 'garden';
export const isLocked = (id: string | null | undefined): boolean => id === GARDEN_ID || !!id?.startsWith(GARDEN_ID + ':');

/** The drawings that stand for a photo (src/ui/scenes.ts), and those of each category. */
export const DRAWINGS = [
  'fjord',
  'desert',
  'balloon',
  'diving',
  'aurora',
  'whale',
  'eclipse',
  'summit',
  'race',
  'trail',
  'boots',
  'bike',
  'piano',
  'book',
  'cabin',
  'stage',
  'vineyard',
  'table',
  'tent',
  'sprout',
  'tree',
] as const;
export type Drawing = (typeof DRAWINGS)[number];
export const isDrawing = (x: unknown): x is Drawing => (DRAWINGS as readonly unknown[]).includes(x);
export const DRAWN: Record<Category, readonly Drawing[]> = {
  travel: ['fjord', 'desert'],
  adventure: ['balloon', 'diving'],
  nature: ['aurora', 'whale', 'eclipse'],
  challenge: ['summit', 'race'],
  object: ['boots', 'bike'],
  learn: ['piano', 'book'],
  create: ['book', 'cabin'],
  culture: ['stage', 'piano'],
  food: ['vineyard', 'table'],
  family: ['table', 'tent'],
  give: ['sprout', 'tree'],
  career: ['cabin', 'sprout'],
  dare: ['stage', 'balloon'],
  joy: ['tent', 'whale'],
  legacy: ['tree', 'book'],
};
/** The app's category that a category of one's own goes by where its own is not known: the first with its drawing. */
export const baseOf = (k: Drawing): Category => CATEGORIES.find(c => DRAWN[c].includes(k)) ?? 'travel';
/** The category a dream is shown in: the owner's own while the list has it, else the app's it keeps. Always one of the two. */
export const placeIn = (categories: { id: string }[], d: { category: Category; custom?: { id: string } | null }): string =>
  d.custom && categories.some(c => c.id === d.custom!.id) ? d.custom.id : d.category;

export const STATUSES = ['someday', 'planned', 'ongoing', 'done'] as const;
export type Status = (typeof STATUSES)[number];
export const AUDIENCES = ['list', 'some', 'private'] as const;
export type Audience = (typeof AUDIENCES)[number];
export type PhotoKind = 'dream' | 'memory';

export const LIMITS = {
  title: 160,
  why: 10_000,
  url: 1000,
  due: 80,
  thanks: 120,
  memory: 4000,
  step: 200,
  steps: 60,
  note: 4000,
  notes: 500,
  /** A message of a discussion, how many it holds, and how many one person sends in a minute and in a day, everywhere. */
  message: 2000,
  messages: 500,
  messagesMinute: 10,
  messagesDay: 200,
  dreams: 1000,
  shares: 100,
  /** Categories of one's own, and the length of a name. */
  categories: 20,
  category: 60,
  /** Photos of a dream, and as many of the day it came true. */
  photos: 12,
  /** An image read from another site for the page, which then shrinks it. */
  webPhotoBytes: 12_000_000,
  /** What the page aims for when it shrinks a photo… */
  photoTarget: 300_000,
  /** …and the most the server takes, for one from the web, kept as it is. */
  photoBytes: 1_000_000,
  /** A GIF that moves: its longest side, its frames, and all their pixels together, since a small file may be huge once drawn. */
  gifSide: 1600,
  gifFrames: 500,
  gifPixels: 40_000_000,
  /** All of an account's photos together, about two hundred… */
  accountBytes: 60_000_000,
  /** …and everyone's: the database is Pigeon's too, and stops at 500 MB. */
  allBytes: 300_000_000,
  credit: 120,
  /** Days a deleted dream can be brought back. */
  binDays: 30,
} as const;

/**
 * Since when: not specified, a year, about a year, childhood, or a day. `at`: « 2014 » or « 2014-05-31 »; null without one.
 * `month` (1 to 12): for « about », the month it started, when known. Apart from the year, so that a page from before it,
 * still open, reads the year as it always did.
 */
export interface Since {
  kind: 'unknown' | 'year' | 'about' | 'childhood' | 'day';
  at: string | null;
  month?: number;
}
/** What a new dream starts with. */
export const UNKNOWN: Since = { kind: 'unknown', at: null };

/** A real day, as YYYY-MM-DD. */
export function isDay(x: unknown): x is string {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const d = new Date(x + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === x;
}

/** What a request says of « since when », or null when it makes no sense. */
export function readSince(x: unknown): Since | null {
  const { kind, at, month } = (x ?? {}) as Partial<Record<keyof Since, unknown>>;
  if (kind === 'unknown' || kind === 'childhood') return { kind, at: null };
  if (kind === 'day') return isDay(at) && at >= '1900' ? { kind, at } : null;
  if (kind !== 'year' && kind !== 'about') return null;
  if (!/^(19|20)\d\d$/.test(String(at))) return null;
  if (kind === 'year' || month === undefined) return { kind, at: String(at) };
  return Number.isInteger(month) && Number(month) >= 1 && Number(month) <= 12 ? { kind, at: String(at), month: Number(month) } : null;
}
/** Its year, and its month if it has one, as one text: « 2014 », « 2014-05 ». What the database keeps, and what sorts. */
export const sinceAt = (s: Since): string | null => (s.month ? `${s.at}-${String(s.month).padStart(2, '0')}` : s.at);
/** Back from the database. */
export function sinceFrom(kind: Since['kind'], at: string | null): Since {
  const [, year, month] = (kind === 'about' && /^(\d{4})-(\d\d)$/.exec(at ?? '')) || [];
  return year ? { kind, at: year, month: Number(month) } : { kind, at };
}

/** « About so long ago »: a number, whole or not, of years or of months. */
export type AgoUnit = 'years' | 'months';
/** The longest « about ». */
const MAX_YEARS = 120;
/** The number typed, with a comma or a point, whatever the digits of the keyboard; NaN when it is not one. */
export function readNumber(text: string): number {
  const s = text
    .replace(/½/g, '.5')
    .normalize('NFKC')
    .replace(/[\u0966-\u096f]/g, c => String(c.charCodeAt(0) - 0x966))
    .replace(/\s/g, '')
    .replace(',', '.');
  return /^(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : Number.NaN;
}
/** How many months it makes, one at least; null when it is not a number, zero, or too long ago. */
export function readAgo(text: string, unit: AgoUnit): number | null {
  const months = readNumber(text) * (unit === 'years' ? 12 : 1);
  return months > 0 && months <= MAX_YEARS * 12 ? Math.max(1, Math.round(months)) : null;
}
/** So many months before a day (YYYY-MM-DD): a start, so that the time goes on. */
export function aboutSince(months: number, day: string): Since {
  const m = Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1 - months;
  return { kind: 'about', at: String(Math.floor(m / 12)), month: (m % 12) + 1 };
}
/** The months from then to a day; null when the month it started is not known. */
function monthsSince(s: Since, to: string): number | null {
  if (!s.month) return null;
  return Math.max(0, (Number(to.slice(0, 4)) - Number(s.at)) * 12 + Number(to.slice(5, 7)) - s.month);
}
/** An « about » as it is typed, on that day: months under a year, or when years would not say it. */
export function agoOf(s: Since, day: string): { n: number; unit: AgoUnit } {
  const m = monthsSince(s, day);
  if (m === null) return { n: Math.max(1, yearsSince(s, day) ?? 1), unit: 'years' };
  if (m < 12 || (m < 24 && m % 3)) return { n: Math.max(1, m), unit: 'months' };
  return { n: m % 3 ? Math.round((m / 12) * 10) / 10 : m / 12, unit: 'years' };
}
/**
 * An « about » as it is said, on that day: in months under a year, to the half year under five, then in years. `half`: n
 * years and a half. Null when the month it started is not known.
 */
export function aboutLong(s: Since, day: string): { n: number; unit: AgoUnit | 'half' } | null {
  const m = monthsSince(s, day);
  if (m === null) return null;
  if (m < 12) return { n: m, unit: 'months' };
  if (m >= 60) return { n: Math.round(m / 12), unit: 'years' };
  const halves = Math.round(m / 6);
  return { n: Math.floor(halves / 2), unit: halves % 2 ? 'half' : 'years' };
}

/** The full years from then to a day (YYYY-MM-DD); null for childhood or not specified. A year alone counts from year to year. */
export function yearsSince(s: Since, to: string): number | null {
  if (!s.at) return null;
  const n = Number(to.slice(0, 4)) - Number(s.at.slice(0, 4));
  return Math.max(0, s.kind === 'day' && to.slice(5) < s.at.slice(5) ? n - 1 : n);
}

/** What sorts the oldest dreams first: childhood before any year, not specified after them all. */
export const sinceRank = (s: Since): string => (s.kind === 'unknown' ? '9999' : (sinceAt(s) ?? ''));

/** Words, in French and in English, that say a category: for a page's title and address, without accents. */
const HINTS: [Category, RegExp][] = [
  [
    'object',
    /\b(velo|bike|bottes?|boots?|montres?|watch|guitares?|guitar|cameras?|appareil photo|produits?|products?|boutique|shop|store)\b/,
  ],
  ['adventure', /\b(montgolfieres?|balloon|plongee|diving|parachute|skydiv\w*|kayak|voile|sailing|surf\w*|escalade|climbing|safari)\b/],
  ['nature', /\b(baleines?|whales?|aurores?|auroras?|northern lights|eclipses?|volcans?|volcano\w*|etoiles?|stars?)\b/],
  ['challenge', /\b(marathons?|sommets?|summit|trek\w*|ironman|triathlon|compostelle|camino)\b/],
  ['food', /\b(restaurants?|vins?|wines?|vendanges?|recettes?|recipes?|chocolat|chocolate)\b/],
  ['culture', /\b(concerts?|musees?|museums?|festivals?|opera|theatre|spectacles?)\b/],
  // « Marie » alone is a first name, and a honeymoon is a trip.
  [
    'family',
    /\b(amours?|amoureu(x|ses?)|mariages?|se marier|mariees?|epouser|(?<!voyages? de )noces|fiancailles|love|weddings?|marriage|marry|married|brides?)\b/,
  ],
  ['learn', /\b(cours|courses?|apprendre|learn\w*|piano|langues?|language)\b/],
];
/** The category a page seems to belong to; travel when nothing says. */
export function guessCategory(text: string): Category {
  const t = text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[-_/.+]/g, ' ');
  return HINTS.find(([, re]) => re.test(t))?.[0] ?? 'travel';
}

/**
 * The steps there are now, in the order a page asks for: none comes back and none is lost, whatever another device did
 * meanwhile. Those the page did not know come last. Two that say the same are told apart by their tick.
 */
export function stepsInOrder<S extends { text: string; done: boolean }>(now: S[], order: S[]): S[] {
  const left = [...now],
    take = (is: (s: S) => boolean): S[] => {
      const i = left.findIndex(is);
      return i < 0 ? [] : left.splice(i, 1);
    };
  const same = order.map(o => take(s => s.text === o.text && s.done === o.done));
  return [...order.flatMap((o, i) => (same[i].length ? same[i] : take(s => s.text === o.text))), ...left];
}
