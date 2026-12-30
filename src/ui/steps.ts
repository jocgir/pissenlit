// A dream's steps put in order by their handle (order.ts), for its owner: its box ticks it, and the rest of its line opens its words (inplace.ts).
import type { Dream, Step } from '../../shared/api.ts';
import { $, $$, oops } from './dom.ts';
import { tx } from './lang.ts';
import { free, GRIP, moves, orderable } from './order.ts';
import { sortSteps } from './store.ts';

/** One change of the steps after another: each goes from what the one before left. */
let last: Promise<unknown> = Promise.resolve();
let waiting = 0;
/** Whether one is not over yet. */
export const changing = (): boolean => waiting > 0;
export const inTurn = <T>(change: () => Promise<T>): Promise<T> => {
  waiting++;
  const mine = last.then(change).finally(() => {
    waiting--;
  });
  last = mine.catch(() => {});
  return mine;
};

/** What a step has besides, when there are several: its handle, and the buttons that do the same. */
export const stepHandle = (s: Step, i: number, all: Step[]): string =>
  all.length < 2
    ? ''
    : `<span data-grip>${GRIP}</span>${moves([
        { what: 'up', id: '', label: '↑', says: tx('cat.up', { name: s.text }), off: !i },
        { what: 'down', id: '', label: '↓', says: tx('cat.down', { name: s.text }), off: i === all.length - 1 },
      ])}`;

/** `shows`: draws the page again, with the steps that another device added or removed. */
export function orderSteps(d: Dream, shows: (d: Dream) => void): void {
  const list = $('.steps[data-order]');
  if (!list) return;
  const items = (): HTMLElement[] => $$('li', list);
  let saved = items(),
    asked = 0;
  /** The steps, and the number each line goes by, follow the page. */
  const number = (): void => {
    const all = items(),
      box = (li: HTMLElement): HTMLElement => $('[data-step]', li);
    d.steps = all.map(li => d.steps[Number(box(li).dataset.step)]);
    all.forEach((li, i) => {
      box(li).dataset.step = String(i);
      $('[data-unstep]', li).dataset.unstep = String(i);
      $<HTMLButtonElement>('[data-do="up"]', li).disabled = !i;
      $<HTMLButtonElement>('[data-do="down"]', li).disabled = i === all.length - 1;
    });
  };
  /** Saves the order on screen; refused, the last one saved comes back. */
  const save = (): void => {
    number();
    const n = ++asked,
      order = items();
    void inTurn(async () => {
      // A later one says it all.
      if (n !== asked) return;
      try {
        const x = await sortSteps(d.id, d.steps),
          texts = (l: Step[]): string => JSON.stringify(l.map(s => s.text));
        saved = order;
        await free();
        if (n === asked && list.isConnected && texts(x.steps) !== texts(d.steps)) shows(x);
      } catch (e) {
        await free();
        if (n !== asked) return;
        oops(e);
        if (!list.isConnected) return;
        list.append(...saved);
        number();
      }
    });
  };
  orderable(list, save);
  for (const b of $$<HTMLButtonElement>('[data-do]', list))
    b.onclick = () => {
      const li = b.closest('li')!;
      if (b.dataset.do === 'up') li.previousElementSibling!.before(li);
      else li.nextElementSibling!.after(li);
      save();
      // The focus follows the step, on a button that still does something.
      [b, ...$$<HTMLButtonElement>('.moves button', li)].find(x => !x.disabled)?.focus();
    };
}
