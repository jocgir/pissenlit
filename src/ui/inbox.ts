// « To sort »: the finds kept for later, seen by their owner alone, at the top of the list.
import type { Dream, ListView } from '../../shared/api.ts';
import { CATEGORIES, type Category } from '../../shared/dream.ts';
import { $$, busy, esc, oops, toast } from './dom.ts';
import { h, tx } from './lang.ts';
import { go, redraw } from './nav.ts';
import { href, MINE, remove, restore, update } from './store.ts';
import { categoryName, cover, picture } from './words.ts';

export const categoryOptions = (c: Category): string =>
  CATEGORIES.map(x => `<option value="${x}" ${x === c ? 'selected' : ''}>${esc(categoryName(x))}</option>`).join('');
export const siteOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};
const row = (d: Dream): string =>
  `<div class="found" data-id="${esc(d.id)}"><div class="ph">${picture(cover(d))}</div><div><a href="${href(MINE, 'd', d.id)}"><b>${esc(d.title)}</b></a>${d.url ? `<small class="soft">${esc(siteOf(d.url))}</small>` : ''}</div><select aria-label="${h('inbox.categoryOf', { name: d.title })}">${categoryOptions(d.category)}</select><div class="row"><button type="button" class="btn" data-plant>${h('inbox.plant')}</button><button type="button" class="chip" data-drop>${h('inbox.drop')}</button></div></div>`;
export function inbox(list: ListView): string {
  const finds = list.dreams.filter(d => d.own?.inbox);
  return finds.length
    ? `<section class="card inbox"><h2>${h('inbox.title')}</h2><p class="soft">${h('inbox.hint')}</p>${finds.map(row).join('')}</section>`
    : '';
}
export async function discard(id: string, said: string): Promise<void> {
  await remove(id);
  toast(said, 0, false, () => {
    restore(id).then(() => redraw(), oops);
  });
}
export function bindInbox(list: ListView): void {
  for (const f of $$('.found')) {
    const d = list.dreams.find(x => x.id === f.dataset.id)!;
    f.querySelector<HTMLButtonElement>('[data-plant]')!.onclick = e =>
      busy(e.currentTarget as HTMLButtonElement, async () => {
        await update(d.id, { inbox: false, category: f.querySelector('select')!.value as Category });
        go(href(MINE, 'd', d.id).slice(1));
        toast(tx('dream.planted'));
      });
    f.querySelector<HTMLButtonElement>('[data-drop]')!.onclick = e =>
      busy(e.currentTarget as HTMLButtonElement, async () => {
        await discard(d.id, tx('inbox.dropped'));
        await redraw();
      });
  }
}
