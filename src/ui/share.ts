// Whom something is shared with: the picker (my groups, each with its sub-groups and its people, in any mix), and the
// page that shares the whole list (#share): with whom, the secret link, « See as… », and the dreams that make exceptions.
import type { ShareGroup, ShareKind, ShareTarget } from '../../shared/api.ts';
import { $, $$, app, busy, copy, esc, toast, val } from './dom.ts';
import { api } from './api.ts';
import { h, tx, type MessageKey } from './lang.ts';
import { footer, top } from './layout.ts';
import { cards, open, pageTitle } from './list.ts';
import { go, redraw } from './nav.ts';
import { known, navLinks } from './session.ts';
import { forgetList, href, MINE, shareGroups } from './store.ts';
import { whoSees } from './words.ts';

const key = (t: ShareTarget): string => t.kind + ':' + t.id;
const box = (kind: ShareKind, id: string, on: boolean): string =>
  `<input type="checkbox" data-share="${kind}" data-id="${esc(id)}" ${on ? 'checked' : ''}>`;

/**
 * Per group: « the whole group », then its families and its people as small boxes. Ticking the whole group sets the
 * others aside (it already reaches them). A group with something ticked starts open.
 */
export function sharePicker(groups: ShareGroup[], chosen: ShareTarget[]): string {
  const on = new Set(chosen.map(key));
  return groups
    .map(g => {
      const whole = on.has(key({ kind: 'group', id: g.id })),
        any =
          whole ||
          g.families.some(f => on.has(key({ kind: 'family', id: f.id }))) ||
          g.members.some(m => on.has(key({ kind: 'member', id: m.id })));
      const pick = (kind: ShareKind, list: { id: string; name: string }[], label: MessageKey): string =>
        list.length
          ? `<p class="slab">${h(label)}</p><div class="picks">${list.map(x => `<label class="pick">${box(kind, x.id, on.has(key({ kind, id: x.id })))}<span>${esc(x.name)}</span></label>`).join('')}</div>`
          : '';
      return `<details class="sgroup" ${any || groups.length === 1 ? 'open' : ''}><summary>${esc(g.name)}</summary>
      <label class="chk">${box('group', g.id, whole)}<span>${h('share.wholeGroupBox')}<small>${h('share.wholeGroupReadHint')}</small></span></label>
      <fieldset class="sparts">${pick('family', g.families, 'share.families')}${pick('member', g.members, 'share.people')}</fieldset></details>`;
    })
    .join('');
}
/** Sets aside the families and people of each group ticked whole. */
export function wirePickers(root: ParentNode = document): void {
  for (const c of $$<HTMLInputElement>('[data-share=group]', root))
    $<HTMLFieldSetElement>('.sparts', c.closest('.sgroup')!).disabled = c.checked;
}
/** What a picker holds: the whole groups ticked, and the families and people of the other groups. */
export const pickerValue = (root: ParentNode): ShareTarget[] =>
  $$<HTMLInputElement>('[data-share]', root)
    .filter(c => c.checked && !c.matches(':disabled'))
    .map(c => ({ kind: c.dataset.share as ShareKind, id: c.dataset.id as string }));

export async function viewShare(): Promise<void> {
  const o = await open(MINE);
  if (!o) return;
  const groups = await shareGroups().catch(() => []);
  if (location.hash !== '#share') return;
  const { shares, link } = o.list.own!,
    address = link ? location.origin + '/' + href({ kind: 'link', id: link }) : '',
    others = o.list.dreams.filter(d => !d.own!.inbox && d.own!.audience !== 'list');
  pageTitle(tx('share.title'));
  app.innerHTML = `${top(navLinks(known(), 'share'))}<main class="wrap"><h1>${h('share.title')}</h1><p class="intro">${h('share.intro')}</p><div class="two">
  <section class="card"><h2>${h('share.with')}</h2>${groups.length ? `<div id="with">${sharePicker(groups, shares)}</div>` : `<p class="soft">${h('share.noGroups')}</p>`}</section>
  <div><section class="card"><h2>${h('share.secret')}</h2><p class="soft">${h('share.secretHint')}</p>${
    link
      ? `<p class="url"><b>${esc(address)}</b></p><div class="row"><button type="button" class="btn" id="copyLink">${h('share.copyLink')}</button><button type="button" class="btn ghost" id="endLink">${h('share.endLink')}</button></div><p class="hint">${h('share.endLinkHint')}</p>`
      : `<button type="button" class="btn" id="makeLink">${h('share.makeLink')}</button>`
  }</section>
  ${
    groups.length || link
      ? `<section class="card mt"><h2>${h('share.seeAs')}</h2><p class="soft">${h('share.seeAsHint')}</p><form class="add" id="seeAs"><select id="who" aria-label="${h('share.person')}">${link ? `<option value="link">${h('share.secret')}</option>` : ''}${groups
          .filter(g => g.members.length)
          .map(
            g =>
              `<optgroup label="${esc(g.name)}">${g.members.map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('')}</optgroup>`,
          )
          .join('')}</select><button class="btn">${h('share.see')}</button></form></section>`
      : ''
  }</div></div>
  <h2 class="mt2">${h('share.exceptions')}</h2>${others.length ? cards(others, MINE, d => whoSees(d, o.list)) : `<p class="soft none">${h('share.noExceptions')}</p>`}</main>${footer()}`;
  wirePickers();
  if ($('#with')) {
    // One save at a time, in order: the last one sent is what is on screen.
    let saving = Promise.resolve();
    $('#with').onchange = () => {
      wirePickers();
      const shares = pickerValue($('#with'));
      saving = saving.then(() =>
        busy(null, async () => {
          forgetList();
          await api('PUT', '/list', { shares });
          forgetList();
          toast(tx('share.saved'));
        }),
      );
    };
  }
  const setLink = (b: HTMLElement, on: boolean): Promise<void> =>
    busy(b as HTMLButtonElement, async () => {
      await api('PUT', '/list/link', { on });
      forgetList();
      await redraw();
      if (!on) toast(tx('share.linkEnded'));
    });
  if ($('#makeLink')) $('#makeLink').onclick = e => setLink(e.currentTarget as HTMLElement, true);
  if ($('#endLink')) $('#endLink').onclick = e => setLink(e.currentTarget as HTMLElement, false);
  if ($('#copyLink')) $('#copyLink').onclick = () => copy(address);
  if ($('#seeAs'))
    $<HTMLFormElement>('#seeAs').onsubmit = e => {
      e.preventDefault();
      if (val('#who')) go(href({ kind: 'as', id: val('#who') }).slice(1));
    };
}
