// « To sort »: the finds kept for later, seen by their owner alone, at the top of the list.
import type { Dream, ListView } from '../../shared/api.ts';
import { isLocked, placeIn, type Audience } from '../../shared/dream.ts';
import { bindNew, categoryOptions } from './category.ts';
import { $$, busy, esc, oops, toast } from './dom.ts';
import { mayMove } from './garden/door.ts';
import { h, tx } from './lang.ts';
import { go, redraw } from './nav.ts';
import { alsoSeen } from './odds.ts';
import { href, MINE, remove, restore, update } from './store.ts';
import { cover, firstAudience, listSeers, namesOf, picture } from './words.ts';

export const siteOf = (url: string): string => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};
/** Who will see a find once it is planted: as it was kept, and never my list's people if new dreams no longer follow it. */
function seers(list: ListView, d: Dream): string {
  const kept = d.own!.audience,
    now = kept === 'list' ? firstAudience(list) : kept,
    // The secret link never says how likely it is.
    also = (names: string, shares: unknown[]): string => [names, shares.length && alsoSeen([d], true)].filter(Boolean).join('. '),
    choice = (v: Audience, text: string, who: string): string =>
      `<option value="${v}" data-who="${esc(who)}" ${v === now ? 'selected' : ''}>${text}</option>`;
  return `<div data-seers><select aria-label="${h('inbox.audienceOf', { name: d.title })}">${choice('private', h('form.private'), tx('form.privateHint'))}${choice('list', h('form.asList'), also(listSeers(list) || tx('form.nobodyYet'), list.own!.shares))}${
    kept === 'some' ? choice('some', h('form.some'), also(namesOf(d.own!.shares) || tx('form.nobodyYet'), d.own!.shares)) : ''
  }</select><small></small></div>`;
}
const row = (list: ListView, d: Dream): string =>
  `<div class="found" data-id="${esc(d.id)}"><div class="ph">${picture(cover(d))}</div><div><a href="${href(MINE, 'd', d.id)}"><b>${esc(d.title)}</b></a>${d.url ? `<small class="soft">${esc(siteOf(d.url))}</small>` : ''}</div><div class="where"><select aria-label="${h('inbox.categoryOf', { name: d.title })}">${categoryOptions(list, placeIn(list.categories, d))}</select>${seers(list, d)}</div><div class="row"><button type="button" class="btn" data-plant>${h('inbox.plant')}</button><button type="button" class="chip" data-drop>${h('inbox.drop')}</button></div></div>`;
export function inbox(list: ListView): string {
  const finds = list.dreams.filter(d => d.own?.inbox);
  return finds.length
    ? `<section class="card inbox"><h2>${h('inbox.title')}</h2><p class="soft">${h('inbox.hint')}</p>${finds.map(d => row(list, d)).join('')}</section>`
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
    const d = list.dreams.find(x => x.id === f.dataset.id)!,
      menu = f.querySelector('select')!,
      seen = f.querySelector<HTMLElement>('[data-seers]')!,
      who = seen.querySelector('select')!,
      was = menu.value;
    bindNew(menu, list);
    /** Said whole: a menu cuts what is too long for it. */
    const say = (): void => {
      seen.querySelector('small')!.textContent = who.selectedOptions[0].dataset.who!;
    };
    say();
    who.onchange = say;
    menu.addEventListener('change', () => {
      // Nobody sees what is in a locked category; out of it again, the dream is not made visible for that.
      seen.hidden = isLocked(menu.value);
      if (seen.hidden) who.value = 'private';
      say();
    });
    f.querySelector<HTMLButtonElement>('[data-plant]')!.onclick = e =>
      busy(e.currentTarget as HTMLButtonElement, async () => {
        const to = menu.value === was ? was : await mayMove(d, menu.value);
        if (!to) return;
        const x = await update(d.id, {
          inbox: false,
          ...(isLocked(to) ? {} : { audience: who.value as Audience }),
          ...(to === was ? {} : { category: to }),
        });
        go(href(MINE, 'd', x.id).slice(1));
        toast(tx('dream.planted'));
      });
    f.querySelector<HTMLButtonElement>('[data-drop]')!.onclick = e =>
      busy(e.currentTarget as HTMLButtonElement, async () => {
        await discard(d.id, tx('inbox.dropped'));
        await redraw();
      });
  }
}
