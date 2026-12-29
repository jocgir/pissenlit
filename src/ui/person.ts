// The menu that chooses one person of my groups. Nobody is chosen beforehand, even when there is only one: it opens on « Choose
// someone… », which is not a choice, and its button is off until there is one.
import type { ShareGroup } from '../../shared/api.ts';
import { esc } from './dom.ts';
import { h } from './lang.ts';

/** `first`: options before the people. */
export const personMenu = (id: string, groups: ShareGroup[], first = ''): string =>
  `<select id="${id}" required aria-label="${h('share.person')}"><option value="" disabled selected>${h('share.choosePerson')}</option>${first}${groups
    .filter(g => g.members.length)
    .map(
      g =>
        `<optgroup label="${esc(g.name)}">${g.members.map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</optgroup>`,
    )
    .join('')}</select>`;

/** The form of such a menu: its button follows the choice, and `fn` gets the one chosen. */
export function wirePerson(f: HTMLFormElement, fn: (id: string, name: string, b: HTMLButtonElement) => void): void {
  const menu = f.querySelector('select')!,
    b = f.querySelector('button')!,
    sync = (): void => {
      b.disabled = !menu.value;
    };
  sync();
  menu.onchange = sync;
  f.onsubmit = e => {
    e.preventDefault();
    if (menu.value && !b.disabled) fn(menu.value, menu.selectedOptions[0].text, b);
  };
}
