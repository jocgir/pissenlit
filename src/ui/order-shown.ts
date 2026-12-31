// « Show my priorities »: on the page of the list, a box per share. A page sends only what was chosen on it: one that is late
// neither shows them to anyone nor hides them again.
import type { Dream, ListView, ShareGroup, ShareInput, ShareTarget, ShareView } from '../../shared/api.ts';
import { $, esc } from './dom.ts';
import { holder, whoOf } from './garden/open.ts';
import { inGarden } from './garden/source.ts';
import { nameOf } from './journal.ts';
import { h, tx } from './lang.ts';
import { namesOf } from './words.ts';

export const orderPicker = (): string =>
  `<fieldset class="plain orders"><legend>${h('order.show')}</legend><div data-rows></div><p class="hint">${h('order.showHint')}</p></fieldset>`;

export interface OrderShown {
  /** Draws the boxes for these shares. */
  draw(targets: ShareTarget[]): void;
  /** These shares, with what was chosen here. */
  into(shares: ShareInput[]): ShareInput[];
  /** Once saved: what the server has, but for what was chosen since. */
  saved(sent: ShareInput[], shares: ShareView[]): void;
}
export function bindOrderShown(root: ParentNode, groups: ShareGroup[], shares: ShareView[], changed: () => void): OrderShown {
  const box = $('.orders', root),
    chosen = new Map<string, boolean>();
  let is = new Set(shares.filter(s => s.ranks).map(s => s.id));
  box.onchange = e => {
    const c = e.target as HTMLInputElement,
      id = c.dataset.ranks;
    // The people's picker around it is not the one that changed.
    e.stopPropagation();
    if (!id) return;
    chosen.set(id, c.checked);
    changed();
    $<HTMLInputElement>(`[data-ranks="${CSS.escape(id)}"]`, box)?.focus();
  };
  return {
    draw(targets) {
      const at = box.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.ranks : undefined;
      // Taken out: it starts from nothing if it comes back.
      for (const id of [...is, ...chosen.keys()])
        if (!targets.some(t => t.id === id)) {
          is.delete(id);
          chosen.delete(id);
        }
      box.hidden = !targets.length;
      $('[data-rows]', box).innerHTML = targets
        .map(
          t =>
            `<label class="chk"><input type="checkbox" data-ranks="${esc(t.id)}" ${(chosen.get(t.id) ?? is.has(t.id)) ? 'checked' : ''}><span>${esc(nameOf(groups, t))}</span></label>`,
        )
        .join('');
      if (at) $<HTMLInputElement>(`[data-ranks="${CSS.escape(at)}"]`, box)?.focus();
    },
    into: l => l.map(s => (chosen.has(s.id) ? { ...s, ranks: chosen.get(s.id) } : s)),
    saved(sent, shares) {
      const was = is;
      is = new Set(shares.filter(s => s.ranks).map(s => s.id));
      // A guest known by another of their invitations now: it stays as it was, until the page is drawn again.
      for (const s of sent) if (!shares.some(o => o.id === s.id) && (s.ranks ?? was.has(s.id))) is.add(s.id);
      for (const s of sent) if (s.ranks !== undefined && chosen.get(s.id) === s.ranks) chosen.delete(s.id);
    },
  };
}

/** Who else sees the order of these dreams of mine, in a sentence. Plain text. */
export function orderSeen(list: ListView, ds: Dream[]): string {
  // More names than those who see one of them, sometimes; never fewer.
  const names = ds.some(d => !inGarden(d) && d.own?.audience !== 'private')
    ? (list.own?.shares ?? []).filter(s => s.ranks).map(s => s.name)
    : [];
  let unnamed = false;
  for (const g of new Set(ds.filter(inGarden).map(d => holder(d.id))))
    if (g?.about.ranks) {
      const who = whoOf(g);
      if (who) names.push(who);
      // Invited, and maybe in by now.
      else unnamed = true;
    }
  const said = [
    names.length && tx('order.shownTo', { names: namesOf([...new Set(names)].map(name => ({ name }))) }),
    unnamed && tx('order.shownGuest'),
  ].filter(Boolean);
  return said.length ? said.join(' ') : tx('order.mineHint');
}
