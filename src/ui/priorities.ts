// My priorities: the dreams of a category in the order I put them in, by their handle (order.ts) or with buttons. Only the one that
// moves is saved, beside the one it was put next to (shared/dream.ts). For me alone: nobody I share with sees this order.
import type { Dream } from '../../shared/api.ts';
import { compareRanks, toCome, type PlaceInput } from '../../shared/dream.ts';
import { $, $$, oops } from './dom.ts';
import { Changed } from './garden/source.ts';
import { h, tx } from './lang.ts';
import { redraw } from './nav.ts';
import { free, GRIP, moves, orderable, orderHint } from './order.ts';
import { inTurn } from './steps.ts';
import { forgetList, place } from './store.ts';

/** Those still to come, by my priorities. */
export const prioritized = (ds: Dream[]): Dream[] => ds.filter(toCome).sort((a, b) => compareRanks(a.own!.rank, b.own!.rank));
/** Those that came true: they have left the priorities, and keep their place for when they are to do again. */
export const fulfilled = (ds: Dream[]): Dream[] => ds.filter(d => !toCome(d));

/** What a card has besides, when there are several: its handle, and the buttons that do the same. */
export const priorityHandle = (d: Dream, i: number, n: number): string =>
  n < 2
    ? ''
    : `<span data-grip>${GRIP}</span>${moves([
        { what: 'up', id: '', label: '↑', says: tx('cat.up', { name: d.title }), off: !i },
        { what: 'down', id: '', label: '↓', says: tx('cat.down', { name: d.title }), off: i === n - 1 },
      ])}`;
/** What is said above, and what a screen reader is told of a move. */
export const priorityHint = (): string =>
  `<p class="hint">${orderHint()} ${h('order.mineHint')}</p><p class="unseen" id="moved" role="status"></p>`;

/** Lets the lists in `host` be put in order. `moved`: once one is saved; `draw`: shows them again, as they are saved. */
export function bindPriorities(host: HTMLElement, ds: Dream[], moved: () => void, draw: () => void): void {
  for (const list of $$('.list[data-order]', host)) {
    const items = (): HTMLElement[] => $$('li', list),
      dream = (li: HTMLElement): Dream => ds.find(d => d.id === li.dataset.id)!;
    const save = (li: HTMLElement): void => {
      const all = items(),
        at = all.indexOf(li),
        d = dream(li),
        // Beside the one it is seen next to: a search may leave out others between them.
        where: PlaceInput = at ? { after: all[at - 1].dataset.id! } : { before: all[1].dataset.id! };
      all.forEach((e, i) => {
        $<HTMLButtonElement>('[data-do="up"]', e).disabled = !i;
        $<HTMLButtonElement>('[data-do="down"]', e).disabled = i === all.length - 1;
      });
      if ($('#moved', host)) $('#moved', host).textContent = `${d.title} · ${tx('dream.place', { n: at + 1, total: all.length })}`;
      void inTurn(async () => {
        try {
          d.own!.rank = await place(d.id, where);
          if (list.isConnected) moved();
        } catch (e) {
          await free();
          oops(e);
          if (!list.isConnected) return;
          // The one beside it left meanwhile, on another device: all of it is read again.
          if (e instanceof Changed || (e as { code?: string }).code === 'dream.changed') {
            forgetList();
            void redraw();
          } else draw();
        }
      });
    };
    orderable(list, m => save(m.item));
    for (const b of $$<HTMLButtonElement>('[data-do]', list))
      b.onclick = () => {
        const li = b.closest('li')!;
        if (b.dataset.do === 'up') li.previousElementSibling!.before(li);
        else li.nextElementSibling!.after(li);
        save(li);
        // The focus follows the dream, on a button that still does something.
        [b, ...$$<HTMLButtonElement>('.moves button', li)].find(x => !x.disabled)?.focus();
      };
  }
}
