// My priorities: the dreams of a category in the order I put them in, by their handle (order.ts) or with buttons. Only the one that
// moves is saved, beside the one it was put next to (shared/dream.ts). Only I put them in order; those I
// show it to (order-shown.ts) get each dream's position.
import type { Dream } from '../../shared/api.ts';
import { compareRanks, placeBeside, toCome, type PlaceInput } from '../../shared/dream.ts';
import { $, $$, esc, oops } from './dom.ts';
import { onClose } from './garden/open.ts';
import { Changed } from './garden/source.ts';
import { tx } from './lang.ts';
import { redraw } from './nav.ts';
import { free, GRIP, moves, orderable, orderHint } from './order.ts';
import { inTurn } from './steps.ts';
import { forgetList, place } from './store.ts';

/** The places on their way to be saved, by the dream's id: whatever is drawn meanwhile, even from a list read anew, has them. */
const moving = new Map<string, string>();
/** How many moves are not over, and what one that was refused asks for once they all are. */
let waiting = 0,
  refused: '' | 'draw' | 'read' = '';
/** The page now there. */
let shown: { host: HTMLElement; ds: Dream[]; moved: () => void; draw: () => void } | null = null;
// Its dreams may be a locked category's.
onClose(() => {
  shown = null;
  moving.clear();
});
const rank = (d: Dream): string => moving.get(d.id) ?? d.own!.rank;
/** Those still to come, by my priorities. */
export const prioritized = (ds: Dream[]): Dream[] =>
  ds.filter(toCome).sort((a, b) => (a.own && b.own ? compareRanks(rank(a), rank(b)) : (a.place ?? 1e6) - (b.place ?? 1e6)));
/** Whether there is such an order here: always in my own list, elsewhere only when its owner shows it. */
export const hasOrder = (own: boolean, ds: Dream[]): boolean => own || ds.some(d => d.place);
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
/** `seen`: who else sees this order (order-shown.ts). */
export const priorityHint = (seen: string): string =>
  `<p class="hint">${orderHint()} ${esc(seen)}</p><p class="unseen" id="moved" role="status"></p>`;

/** Lets the lists in `host` be put in order. `moved`: at each move; `draw`: shows them again, as they are saved. */
export function bindPriorities(host: HTMLElement, ds: Dream[], moved: () => void, draw: () => void): void {
  shown = { host, ds, moved, draw };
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
      // At once, for whatever shows it before the answer comes.
      const others = all.filter(e => e !== li).map(e => ({ id: e.dataset.id!, created: '', rank: rank(dream(e)) })),
        going = placeBeside(others, where, d.id, new Date().toISOString())!;
      moving.set(d.id, going);
      moved();
      waiting++;
      void inTurn(async () => {
        try {
          const saved = await place(d.id, where),
            // The page may have been drawn again since, from another reading of the list.
            now = shown?.ds.find(x => x.id === d.id);
          d.own!.rank = saved;
          if (now) now.own!.rank = saved;
        } catch (e) {
          oops(e);
          // The one beside it left meanwhile, on another device: all of it is read again.
          if (e instanceof Changed || (e as { code?: string }).code === 'dream.changed') refused = 'read';
          else refused ||= 'draw';
        }
        if (moving.get(d.id) === going) moving.delete(d.id);
        if (--waiting) return;
        // Those that follow one that was refused were saved: what is shown is said again once they all are.
        const then = refused;
        refused = '';
        if (!then) return;
        await free();
        if (then === 'read') forgetList();
        if (!shown?.host.isConnected) return;
        if (then === 'read') void redraw();
        else shown.draw();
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
