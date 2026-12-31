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

/** How a guest's id begins, and what stands for their group. « : » is in no member's id. */
export const GUEST = 'guest:';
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
  /** How many times a dream can have come true, the first one included. */
  times: 30,
  /** A message of a discussion, how many it holds, and how many one person sends in a minute and in a day, everywhere. */
  message: 2000,
  messages: 500,
  messagesMinute: 10,
  messagesDay: 200,
  /** How many times one person reacts in a minute and in a day, everywhere. */
  reactionsMinute: 30,
  reactionsDay: 500,
  dreams: 1000,
  shares: 100,
  /** People invited by an address: all of them, those who have not accepted yet, how many a day, and for how long one waits. */
  guests: 50,
  guestsWaiting: 20,
  guestInvites: 20,
  guestDays: 30,
  /** Categories of one's own, and the length of a name. */
  categories: 20,
  category: 60,
  /** Photos of a dream, and as many of each time it came true. */
  photos: 12,
  /** An image read from another site for the page, which then shrinks it. */
  webPhotoBytes: 20_000_000,
  /** What the page aims for when it shrinks a photo… */
  photoTarget: 300_000,
  /** …and the most the server takes, for one from the web, kept as it is. */
  photoBytes: 1_000_000,
  /** A GIF that moves: its longest side, its frames, and all their pixels together, since a small file may be huge once drawn. */
  gifSide: 1600,
  gifFrames: 500,
  gifPixels: 40_000_000,
  /** A GIF too heavy to be kept, that the page makes a short video of (src/ui/lighter.ts): its bytes, its screen's pixels, its frames,
   * and all their pixels, drawn one at a time. */
  /** A photo opened whole at once; beyond, only as it is drawn; and the most that is. In pixels. */
  photoWhole: 25_000_000,
  photoPixels: 400_000_000,
  heavyBytes: 30_000_000,
  heavyScreen: 4_000_000,
  heavyFrames: 3000,
  heavyPixels: 1_000_000_000,
  /** That video, with its photo: what is aimed for, the longest side then, and the most the server takes. */
  movieTarget: 600_000,
  moviePlenty: 720,
  movieSide: 1280,
  movieFrames: 3000,
  movieSeconds: 120,
  /** All of an account's photos together, about two hundred… */
  accountBytes: 60_000_000,
  /** …and everyone's: the database is Pigeon's too, and stops at 500 MB. */
  allBytes: 300_000_000,
  credit: 120,
  /** Days a deleted dream can be brought back. */
  binDays: 30,
} as const;

/**
 * Since when: not specified, a year, about a year, childhood, an age, or a day. `at`: « 2014 » or « 2014-05-31 »; null without one.
 * `age`: for « since the age of 8 », as it was typed; `at` is then the year of that age, or null when no date of birth says it.
 * `month` (1 to 12): for « about », the month it started, when known. Apart from the year, so that a page from before it,
 * still open, reads the year as it always did.
 */
export interface Since {
  kind: 'unknown' | 'year' | 'about' | 'childhood' | 'age' | 'day';
  at: string | null;
  month?: number;
  age?: number;
}
/** What a new dream starts with. */
export const UNKNOWN: Since = { kind: 'unknown', at: null };

/** A real day, as YYYY-MM-DD. */
export function isDay(x: unknown): x is string {
  if (typeof x !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(x)) return false;
  const d = new Date(x + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === x;
}

/** The oldest age that can be typed. */
export const MAX_AGE = 120;
const isAge = (x: unknown): x is number => Number.isInteger(x) && Number(x) >= 1 && Number(x) <= MAX_AGE;
/** The year someone born that day has that age; null without a date of birth. */
export const yearOfAge = (birth: string | null, age: number): string | null => birth && String(Number(birth.slice(0, 4)) + age);
/** The age on a day of someone born on another: both as YYYY-MM-DD, compared as text, so that no time zone moves them. */
export const ageOn = (birth: string, day: string): number =>
  Number(day.slice(0, 4)) - Number(birth.slice(0, 4)) - (day.slice(5) < birth.slice(5) ? 1 : 0);
/** What a field says, but for the year worked out from an age: it follows the date of birth, and is nobody's change. */
export const yearless = <T>(x: T): T => ((x as { kind?: unknown } | null)?.kind === 'age' ? { ...x, at: null } : x);
/** An age and its year, as a request says them; null when it makes no sense. */
function readAge({ at, age }: { at?: unknown; age?: unknown }): { kind: 'age'; at: string | null; age: number } | null {
  return isAge(age) && (at === null || at === undefined || /^(19|20|21)\d\d$/.test(String(at)))
    ? { kind: 'age', at: at ? String(at) : null, age }
    : null;
}
/**
 * When a dream came true: a day (2024-08-17), a month (2024-08) or a year (2024); « ~ » before a month or a year: about then.
 * « About so long ago » is kept as the month it was, so that it stays true later. Any day will do, a mistyped year too: the
 * form asks for a likely one, but what was saved before it did is not dropped.
 */
export const isWhen = (x: unknown): x is string => isDay(x) || (typeof x === 'string' && /^~?(19|20)\d\d(-(0[1-9]|1[0-2]))?$/.test(x));
/** The same without « about »: what sorts, and what years are counted to. */
export const whenAt = (on: string): string => on.replace('~', '');
/** The day it starts on: for a page from before, which only knows days. */
export const whenDay = (on: string): string => (whenAt(on) + '-01-01').slice(0, 10);
/** The id of the time a dream always had, before there could be several. */
export const FIRST = 'first';
/** The times a dream came true, given as they were added: the latest first, and of two at the same date, the last added. */
export const latestFirst = <T extends { on: string }>(times: T[]): T[] =>
  [...times].reverse().sort((a, b) => (whenAt(b.on) < whenAt(a.on) ? -1 : whenAt(b.on) > whenAt(a.on) ? 1 : 0));

/** Whether it is still to come: not come true yet, or its owner would like to do it again. */
export const toCome = (d: { status: Status; again?: boolean }): boolean => d.status !== 'done' || !!d.again;
/** The photos of every time it came true, the latest first. */
export const memories = <P>(d: { times: { photos: P[] }[] }): P[] => d.times.flatMap(t => t.photos);

/** What a request says of « since when », or null when it makes no sense. */
export function readSince(x: unknown): Since | null {
  const { kind, at, month } = (x ?? {}) as Partial<Record<keyof Since, unknown>>;
  if (kind === 'unknown' || kind === 'childhood') return { kind, at: null };
  if (kind === 'age') return readAge(x as object);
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
/** The month (YYYY-MM) so many months after a day or a month; before it when negative. */
function monthFrom(day: string, months: number): string {
  const m = Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1 + months;
  return `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}`;
}
/** So many months before a day (YYYY-MM-DD): a start, so that the time goes on. */
export function aboutSince(months: number, day: string): Since {
  const [at, month] = monthFrom(day, -months).split('-');
  return { kind: 'about', at, month: Number(month) };
}
/** The months from then to a day; null when the month it started is not known. */
function monthsSince(s: Since, to: string): number | null {
  // Nor when « to » is a year alone.
  if (!s.month || to.length < 7) return null;
  return Math.max(0, (Number(to.slice(0, 4)) - Number(s.at)) * 12 + Number(to.slice(5, 7)) - s.month);
}
/** An « about » as it is typed, on that day: months under a year, or when years would not say it. */
export function agoOf(s: Since, day: string): { n: number; unit: AgoUnit } {
  const m = monthsSince(s, day);
  return m === null ? { n: Math.max(1, yearsSince(s, day) ?? 1), unit: 'years' } : typed(m);
}
/** So many months, as they are typed. */
function typed(m: number): { n: number; unit: AgoUnit } {
  if (m < 12 || (m < 24 && m % 3)) return { n: Math.max(1, m), unit: 'months' };
  return { n: m % 3 ? Math.round((m / 12) * 10) / 10 : m / 12, unit: 'years' };
}
/**
 * An « about » as it is said, on that day: in months under a year, to the half year under five, then in years. `half`: n
 * years and a half. Null when the month it started is not known.
 */
export function aboutLong(s: Since, day: string): { n: number; unit: AgoUnit | 'half' } | null {
  const m = monthsSince(s, day);
  return m === null ? null : spoken(m);
}
/** So many months, as they are said. */
function spoken(m: number): { n: number; unit: AgoUnit | 'half' } {
  if (m < 12) return { n: m, unit: 'months' };
  if (m >= 60) return { n: Math.round(m / 12), unit: 'years' };
  const halves = Math.round(m / 6);
  return { n: Math.floor(halves / 2), unit: halves % 2 ? 'half' : 'years' };
}

/**
 * The full years from then to a day (YYYY-MM-DD), a month or a year; null for childhood or not specified. A year alone counts
 * from year to year.
 */
export function yearsSince(s: Since, to: string): number | null {
  if (!s.at) return null;
  const n = Number(to.slice(0, 4)) - Number(s.at.slice(0, 4));
  return Math.max(0, s.kind === 'day' && to.slice(5) < s.at.slice(5, to.length) ? n - 1 : n);
}

/** What sorts the oldest dreams first: childhood, or an age without its year, before any year, not specified after them all. */
export const sinceRank = (s: Since): string => (s.kind === 'unknown' ? '9999' : (sinceAt(s) ?? ''));

/** The first month of each season, north of the equator; south of it, six months later. */
const SEASON_STARTS = { spring: 3, summer: 6, autumn: 9, winter: 12 } as const;
export type Season = keyof typeof SEASON_STARTS;
export const SEASONS = Object.keys(SEASON_STARTS) as Season[];
export const isSeason = (x: unknown): x is Season => (SEASONS as unknown[]).includes(x);
const startOf = (s: Season, south: boolean): number => (south ? ((SEASON_STARTS[s] + 5) % 12) + 1 : SEASON_STARTS[s]);

/**
 * For when: a year (« 2028 »), about so long from now (the month it leads to, « 2028-06 »: time goes by, and less is left), a
 * month, a season (its first month, which says of which hemisphere), or a day. Null when not specified. Apart from `due`, the
 * free words, so that a page from before it, which knows only those, never touches it.
 */
export interface Dated {
  kind: 'year' | 'about' | 'month' | Season | 'day';
  at: string;
  age?: undefined;
}
/** Or before an age, as it was typed; `at`: the year it is reached, or null when no date of birth says it. */
export type Due = Dated | { kind: 'age'; at: string | null; age: number };
/** What a request, or an entry of the garden, says of « for when », or null when it makes no sense. */
export function readDue(x: unknown): Due | null {
  const { kind, at } = (x ?? {}) as Partial<Record<keyof Due, unknown>>;
  if (kind === 'age') return readAge(x as object);
  if (typeof at !== 'string' || !/^(19|20|21)/.test(at)) return null;
  if (kind === 'day') return isDay(at) ? { kind, at } : null;
  if (kind === 'year') return /^\d{4}$/.test(at) ? { kind, at } : null;
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(at)) return null;
  if (kind === 'about' || kind === 'month') return { kind, at };
  if (!isSeason(kind)) return null;
  const month = Number(at.slice(5));
  return month === startOf(kind, false) || month === startOf(kind, true) ? { kind, at } : null;
}
export const aboutDue = (months: number, day: string): Dated => ({ kind: 'about', at: monthFrom(day, months) });
/** The season that starts in that year. */
export const seasonDue = (kind: Season, year: string, south: boolean): Dated => ({
  kind,
  at: `${year}-${String(startOf(kind, south)).padStart(2, '0')}`,
});
/** Whether a season is one of the south; null when it is not a season. */
export const isSouthern = (d: Dated): boolean | null => (isSeason(d.kind) ? Number(d.at.slice(5)) !== startOf(d.kind, false) : null);
/** The next season to start after a day. */
export function nextSeason(day: string, south: boolean): Dated {
  const year = Number(day.slice(0, 4));
  return [year, year + 1]
    .flatMap(y => SEASONS.map(s => seasonDue(s, String(y), south)))
    .filter(d => d.at > day.slice(0, 7))
    .sort((a, b) => a.at.localeCompare(b.at))[0];
}
/** The last month of a season. */
export const seasonEnd = (d: Dated): string => monthFrom(d.at, 2);
/** The months left of an « about », none once it is gone by. */
const monthsLeft = (d: Dated, day: string): number =>
  Math.max(0, (Number(d.at.slice(0, 4)) - Number(day.slice(0, 4))) * 12 + Number(d.at.slice(5)) - Number(day.slice(5, 7)));
/** An « about » as it is typed, and as it is said, on that day. */
export const aheadOf = (d: Dated, day: string): { n: number; unit: AgoUnit } => typed(monthsLeft(d, day));
export const aboutAhead = (d: Dated, day: string): { n: number; unit: AgoUnit | 'half' } => spoken(monthsLeft(d, day));
/** The last day it may be, for sorting; an « about » gone by is still « soon ». */
function dueEnd(d: Due, day: string): string | null {
  // Within that year: which day, only its owner knows.
  if (d.kind === 'age') return d.at && `${d.at}-12-31`;
  if (d.kind === 'day') return d.at;
  if (d.kind === 'year') return `${d.at}-12-31`;
  if (d.kind === 'about') return `${monthFrom(day, monthsLeft(d, day))}-31`;
  return `${d.kind === 'month' ? d.at : seasonEnd(d)}-31`;
}
/**
 * What sorts the soonest first. A time gone by is not late, and is not put forward: it comes after those to come; then those
 * with only a few words, those with nothing, and those that came true.
 */
export function dueRank(d: { dueOn: Due | null; due: string | null; status: Status; again?: boolean }, day: string): string {
  // To do again: what it said before it came true is no longer when.
  if (d.status === 'done') return d.again ? '3' : '4';
  const end = d.dueOn && dueEnd(d.dueOn, day);
  if (!end) return d.due || d.dueOn ? '2' : '3';
  return (end < day ? '1' : '0') + end;
}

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

/** How likely a dream is, in its owner's eyes and for them alone: from 1, nearly done, to 5, a bit crazy. */
export const ODDS = [1, 2, 3, 4, 5] as const;
export type Level = (typeof ODDS)[number];
/** The words that say it, chosen for each dream: the same scale in all of them. The first is the one used until another is chosen. */
export const ODDS_THEMES = ['plain', 'dandelion', 'weather', 'needs'] as const;
export type OddsTheme = (typeof ODDS_THEMES)[number];
export const isOddsTheme = (x: unknown): x is OddsTheme => (ODDS_THEMES as readonly unknown[]).includes(x);
/** One answer: both, or none. */
export interface Odds {
  level: Level;
  theme: OddsTheme;
}
export function readOdds(x: unknown): Odds | null {
  const { level, theme } = (x ?? {}) as Partial<Odds>;
  return (ODDS as readonly unknown[]).includes(level) && isOddsTheme(theme) ? { level: level!, theme } : null;
}

// ---- One's priorities ----
// Each dream carries its own place among those of its category, a text that is compared as it is: put between two others, it takes
// one that falls between theirs, and only that dream is written. So nothing is lost when two devices do it, and one that came
// true keeps its place for when it is to do again.

/** What puts a dream at the end, from now on: anything placed later comes after it. */
export const lastRank = (id: string, at: string): string => `${at} ${id}`;
/** Its place; one never placed goes by when it was added. */
export const rankOf = (d: { id: string; created: string; rank?: string | null }): string => d.rank || lastRank(d.id, d.created);
export const compareRanks = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
/** The first and the last sign a place is written with, from the space to the one after « ~ ». */
const LOW = 32;
const HIGH = 127;
/** A text that comes after `a` and before `b`, which comes after `a`. */
function between(a: string, b: string): string {
  let r = '',
    under = true;
  for (let i = 0; ; i++) {
    const x = i < a.length ? a.charCodeAt(i) : LOW,
      y = under ? b.charCodeAt(i) : HIGH;
    if (y - x > 1) return r + String.fromCharCode((x + y) >> 1);
    r += String.fromCharCode(x);
    // Already before `b`, whatever follows.
    if (x !== y) under = false;
  }
}
/** The place of a dream put at `at` among the others, whose places are given in order. `now`: when that is. */
export function rankAt(others: string[], at: number, id: string, now: string): string {
  const a = others[at - 1] ?? '',
    // Two at the very same place, from a backup say: after both.
    b = others.slice(at).find(x => x > a),
    // Two devices that put two dreams in the same gap do not give them the same place.
    own = id.slice(0, 4);
  if (b !== undefined) return between(a, b) + own;
  const end = lastRank(id, now);
  if (end > a) return end;
  // After one placed by a clock that is ahead: just after, by that clock.
  const ahead = Date.parse(a.slice(0, now.length));
  return Number.isNaN(ahead) ? `${a}~${own}` : lastRank(id, new Date(ahead + 1).toISOString());
}
/** What a page asks for: right after this dream, or right before that one; the one it saw there. */
export type PlaceInput = { after: string } | { before: string };
/** The place asked for, among the other dreams of the category; null when the one beside is no longer there. */
export function placeBeside(
  others: { id: string; created: string; rank?: string | null }[],
  where: PlaceInput,
  id: string,
  now: string,
): string | null {
  const all = others.map(d => ({ id: d.id, rank: rankOf(d) })).sort((a, b) => compareRanks(a.rank, b.rank)),
    beside = 'after' in where ? where.after : where.before,
    at = all.findIndex(d => d.id === beside);
  return at < 0
    ? null
    : rankAt(
        all.map(d => d.rank),
        'after' in where ? at + 1 : at,
        id,
        now,
      );
}
