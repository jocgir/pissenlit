// The lists: mine, mine as someone sees it, one shared with me, one behind a secret link. All are drawn by the same
// views; only mine has buttons that change something.
import type { Dream, DreamInput, ListView, ShareGroup } from '../../shared/api.ts';
import { isCategory, sinceRank, type PhotoKind } from '../../shared/dream.ts';
import { api, upload } from './api.ts';

export type Place = { kind: 'mine' } | { kind: 'as' | 'list' | 'link'; id: string };
export const MINE: Place = { kind: 'mine' };
const PARAM = { as: 'as', list: 'l', link: 's' } as const;

/** The list a hash names (#as=…, #l=…, #s=…, else mine). */
export function placeOf(q: URLSearchParams): Place {
  for (const kind of ['as', 'list', 'link'] as const) {
    const id = q.get(PARAM[kind]);
    if (id) return { kind, id };
  }
  return MINE;
}
/** The address of a list, or of something in it: href(place, 'd', id). */
export function href(p: Place, key?: 'd' | 'c', value = ''): string {
  const parts = [
    ...(p.kind === 'mine' ? [] : [PARAM[p.kind] + '=' + encodeURIComponent(p.id)]),
    ...(key ? [key + '=' + encodeURIComponent(value)] : []),
  ];
  return '#' + parts.join('&');
}

/** How long a list read is used again as is: moving from page to page is instant, and another device's changes come soon. */
const FRESH = 20_000;
let kept: { path: string; at: number; list: ListView } | null = null;
let groups: Promise<ShareGroup[]> | null = null;
export const forgetList = (): void => {
  kept = groups = null;
};
export const stale = (): boolean => !!kept && Date.now() - kept.at > FRESH;

export async function load(p: Place): Promise<ListView> {
  const id = p.kind === 'mine' ? '' : encodeURIComponent(p.id),
    path = { mine: '/list', as: '/list/as/' + id, list: '/shared/' + id, link: '/link/' + id }[p.kind];
  if (kept?.path === path && !stale()) return kept.list;
  const list = await api<ListView>('GET', path);
  kept = { path, at: Date.now(), list };
  return list;
}
/** My groups, to share with; asked once per visit. */
export const shareGroups = (): Promise<ShareGroup[]> => {
  groups ??= api<ShareGroup[]>('GET', '/share-options').catch(e => {
    groups = null;
    throw e;
  });
  return groups;
};

/** Puts a dream just changed in the list kept, so that the next page shows it. */
function put(d: Dream): Dream {
  if (kept?.path !== '/list') return d;
  const at = kept.list.dreams.findIndex(x => x.id === d.id);
  // A new dream, or a « since when » changed: the server sorts, at the next read.
  // One in a category made on another device: the list is read again, with it.
  const elsewhere = d.custom && !kept.list.categories.some(c => c.id === d.custom!.id);
  if (at < 0 || elsewhere || sinceRank(kept.list.dreams[at].since) !== sinceRank(d.since)) kept = null;
  else kept.list.dreams[at] = d;
  return d;
}
const at = (id: string): string => '/dreams/' + encodeURIComponent(id);
export const create = async (b: DreamInput): Promise<Dream> => put(await api<Dream>('POST', '/dreams', b));
export const update = async (id: string, b: DreamInput): Promise<Dream> =>
  // One of the app's is a choice here, even the one that a category of my own goes by.
  put(await api<Dream>('PUT', at(id), isCategory(b.category) ? { ...b, custom: null } : b));
export const addNote = async (id: string, text: string): Promise<Dream> => put(await api<Dream>('POST', at(id) + '/notes', { text }));
export const removeNote = async (id: string, note: string): Promise<Dream> =>
  put(await api<Dream>('DELETE', `${at(id)}/notes/${encodeURIComponent(note)}`));
export const setPhoto = async (id: string, kind: PhotoKind, b: Blob): Promise<Dream> =>
  put(await upload<Dream>(`${at(id)}/photo/${kind}`, b));
const photoAt = (id: string, photo: string): string => `${at(id)}/photos/${encodeURIComponent(photo)}`;
export const dropPhoto = async (id: string, photo: string): Promise<Dream> => put(await api<Dream>('DELETE', photoAt(id, photo)));
export const creditPhoto = async (id: string, photo: string, c: { author: string; license: string; source: string }): Promise<Dream> =>
  put(await api<Dream>('PUT', photoAt(id, photo), c));
export const sortPhotos = async (id: string, order: string[]): Promise<Dream> =>
  put(await api<Dream>('PUT', at(id) + '/photos', { order }));
export async function remove(id: string): Promise<void> {
  await api('DELETE', at(id));
  kept = null;
}
export async function restore(id: string): Promise<void> {
  await api('POST', at(id) + '/restore', {});
  kept = null;
}
