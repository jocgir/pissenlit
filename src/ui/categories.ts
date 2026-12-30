// The categories on a list's home: every one of mine but those hidden in the settings, or only those that hold a dream.
// Someone else sees only those that hold a dream they may see: one that holds only private dreams must not show.
import type { Dream, ListView } from '../../shared/api.ts';
import { isCategory, memories, placeIn } from '../../shared/dream.ts';

export type Shown = { id: string; of: Dream[] };
/** Those to show, and how many empty ones the button hides or brings back. What is still to sort fills none. */
export function shownCategories(list: ListView, hideEmpty: boolean): { shown: Shown[]; empty: number } {
  const all = list.categories.map(({ id }) => ({ id, of: list.dreams.filter(d => placeIn(list.categories, d) === id && !d.own?.inbox) })),
    // The garden, closed, says nothing of what it holds: it is not among the empty ones.
    closed = list.categories.find(c => c.locked)?.id,
    some = all.some(c => c.of.length),
    full = all.filter(c => c.of.length || c.id === closed),
    mine = all.filter(c => c.of.length || (list.own && !(isCategory(c.id) && list.own.hidden.includes(c.id)))),
    // A list without a dream shows them all, whatever was chosen: there is nothing else to show.
    empty = some ? mine.length - full.length : 0;
  return { shown: hideEmpty && empty ? full : mine, empty };
}

/** Kept in this browser: it is about how this screen looks, not about the list. */
const KEY = 'pissenlit-hide-empty';
let hiding: boolean | undefined;
export function hidesEmpty(): boolean {
  try {
    hiding ??= localStorage.getItem(KEY) === '1';
  } catch {}
  return hiding ?? false;
}
export function hideEmpty(on: boolean): void {
  hiding = on;
  try {
    if (on) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {}
}

/**
 * The photos a category's tile shows, in the order they take turns: all those of its dreams, and of their memories once
 * done. The main one of each dream comes first, then each dream's others spread over the whole round, so that one dream
 * with many does not go on and on. Empty: only then does a drawing stand for the category.
 */
export function tilePhotos(dreams: Dream[]): string[] {
  const spread = dreams.flatMap(d => {
    const all = d.status === 'done' ? [...memories(d), ...d.photos] : d.photos;
    return all.map((p, i) => ({ url: p.url, at: i / all.length }));
  });
  return spread.sort((a, b) => a.at - b.at).map(p => p.url);
}
