// A dream in words and pictures: since when, its dates, whom it is shared with, the picture that stands for it.
import type { Dream, ListView, Photo } from '../../shared/api.ts';
import { aboutLong, isCategory, placeIn, yearsSince, type Audience, type Category, type Since } from '../../shared/dream.ts';
import { locale } from 'descaps-common/i18n';
import { esc } from './dom.ts';
import { lang, tx } from './lang.ts';
import { drawing, sceneFor, scenesOf } from './scenes.ts';

/** Today here, as YYYY-MM-DD. */
export function today(d = new Date()): string {
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}
/** « 17 août 2024 », from a day or an instant. */
export function longDate(s: string): string {
  const day = /^\d{4}-\d\d-\d\d$/.test(s);
  return new Intl.DateTimeFormat(locale(lang()), { dateStyle: 'long', ...(day ? { timeZone: 'UTC' } : {}) }).format(new Date(s));
}
/** « J'en rêve depuis environ 10 ans » ; once done, for how long it was dreamed of; empty when not specified. */
export function sinceText(since: Since, doneOn: string | null = null): string {
  if (since.kind === 'unknown') return '';
  const to = doneOn ?? today(),
    about = aboutLong(since, to);
  if (about?.unit === 'months') return tx(doneOn ? 'since.doneAboutMonths' : 'since.aboutMonths', { n: about.n });
  if (about?.unit === 'half') return tx(doneOn ? 'since.doneAboutHalf' : 'since.aboutHalf', { n: about.n });
  const n = about ? about.n : yearsSince(since, to);
  if (n === null) return tx(doneOn ? 'since.doneChildhood' : 'since.childhood');
  if (since.kind === 'day') return tx(doneOn ? 'since.doneExact' : 'since.exact', { n });
  return tx(doneOn ? 'since.doneAbout' : 'since.about', { n });
}
export const sinceOf = (d: Dream): string => sinceText(d.since, d.status === 'done' ? d.doneOn : null);
/** The line under it: the exact start, or the day it came true and thanks to whom. */
export function sinceDetail(d: Dream): string {
  if (d.status === 'done')
    return [d.doneOn && tx('dream.doneOn', { when: longDate(d.doneOn) }), d.thanks && tx('dream.thanks', { name: d.thanks })]
      .filter(Boolean)
      .join(' · ');
  if (d.since.kind === 'day') return tx('since.fromDay', { when: longDate(d.since.at!) });
  return d.since.kind === 'year' ? tx('since.from', { when: d.since.at! }) : '';
}
/** One of the app's categories, by its own name. */
export const appName = (c: Category): string => tx(`category.${c}`);
/** A category's name on a list: its owner's, else the app's. */
export const nameIn = (list: ListView, id: string): string =>
  list.categories.find(c => c.id === id)?.name ?? (isCategory(id) ? appName(id) : '');
/** The name of the category a dream is in. */
export const categoryOf = (list: ListView, d: Dream): string => nameIn(list, placeIn(list.categories, d));
/** The drawings of a category of a list. */
export function drawingsOf(list: ListView, id: string): string[] {
  const own = list.categories.find(c => c.id === id)?.drawing;
  return own ? [drawing(own)] : scenesOf(isCategory(id) ? id : 'travel');
}

/** The photos of a dream: the memory's once done, if it has any, else the dream's. */
export const photosOf = (d: Dream): Photo[] => (d.status === 'done' && d.memoryPhotos.length ? d.memoryPhotos : d.photos);
/** The pictures that stand for a dream, the main one first: its photos, else its category's drawing. */
export const pictures = (d: Dream): string[] => {
  const l = photosOf(d).map(p => p.url);
  return l.length ? l : [d.custom ? drawing(d.custom.drawing) : sceneFor(d.category, d.id)];
};
export const cover = (d: Dream): string => pictures(d)[0];
/** `later`: loaded only once it is about to be seen. */
export const picture = (src: string, later = false): string =>
  `<img src="${esc(src)}" alt="" decoding="async"${later ? ' loading="lazy"' : ''}>`;

export const namesOf = (l: { name: string }[]): string =>
  new Intl.ListFormat(locale(lang()), { type: 'conjunction' }).format([...new Set(l.map(s => s.name))]);
/** Who sees one of my dreams, in a sentence. Plain text. */
export function whoSees(d: Dream, list: ListView): string {
  const own = d.own!;
  if (own.inbox) return tx('who.inbox');
  if (own.audience === 'private') return tx('who.private');
  if (own.audience === 'some') return own.shares.length ? tx('who.some', { names: namesOf(own.shares) }) : tx('who.someNobody');
  const l = list.own!;
  return (
    (l.shares.length ? tx('who.list', { names: namesOf(l.shares) }) : tx('who.listNobody')) + (l.link ? '. ' + tx('who.listLink') : '')
  );
}
export const listNames = (list: ListView): string => (list.own?.shares.length ? namesOf(list.own.shares) : tx('form.nobodyYet'));
/** Everyone who sees what follows my list, the secret link's included; empty when nobody does yet. */
export const listSeers = (list: ListView): string =>
  namesOf([...(list.own?.shares ?? []), ...(list.own?.link ? [{ name: tx('who.anyLink') }] : [])]);
/** Who sees a new dream unless its owner says otherwise. */
export const firstAudience = (list: ListView): Audience => (list.own?.follow ? 'list' : 'private');
/** Text to compare in a search: no accents, no capitals. */
export const flat = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
