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

/** The garden among the categories: its id, on its owner's list. No dream on the server is ever in it. */
export const GARDEN_ID = 'garden';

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
  /** All of an account's photos together, about two hundred… */
  accountBytes: 60_000_000,
  /** …and everyone's: the database is Pigeon's too, and stops at 500 MB. */
  allBytes: 300_000_000,
  credit: 120,
  /** Days a deleted dream can be brought back. */
  binDays: 30,
} as const;

/** Since when: not specified, a year, about a year, childhood, or a day. `at`: « 2014 » or « 2014-05-31 »; null without one. */
export interface Since {
  kind: 'unknown' | 'year' | 'about' | 'childhood' | 'day';
  at: string | null;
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
  const { kind, at } = (x ?? {}) as Partial<Record<keyof Since, unknown>>;
  if (kind === 'unknown' || kind === 'childhood') return { kind, at: null };
  if (kind === 'day') return isDay(at) && at >= '1900' ? { kind, at } : null;
  if (kind === 'year' || kind === 'about') return /^(19|20)\d\d$/.test(String(at)) ? { kind, at: String(at) } : null;
  return null;
}

/** The full years from then to a day (YYYY-MM-DD); null for childhood or not specified. A year alone counts from year to year. */
export function yearsSince(s: Since, to: string): number | null {
  if (!s.at) return null;
  const n = Number(to.slice(0, 4)) - Number(s.at.slice(0, 4));
  return Math.max(0, s.kind === 'day' && to.slice(5) < s.at.slice(5) ? n - 1 : n);
}

/** What sorts the oldest dreams first: childhood before any year, not specified after them all. */
export const sinceRank = (s: Since): string => (s.kind === 'unknown' ? '9999' : (s.at ?? ''));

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
