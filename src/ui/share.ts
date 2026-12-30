// Whom something is shared with: the picker (my groups, each with its sub-groups and its people, in any mix), and the
// page that shares the whole list (#share): the dreams still private, with whom, the secret link, « See as… », and the
// dreams kept for certain people.
import type { Dream, ListView, ShareGroup, ShareKind, ShareTarget, ShareView } from '../../shared/api.ts';
import { $, $$, app, busy, copy, esc, toast } from './dom.ts';
import { api } from './api.ts';
import { h, tx, type MessageKey } from './lang.ts';
import { footer, top } from './layout.ts';
import { bindJournals, journalPicker, journalsNow, listReaders, savedJournals, syncJournals, withJournals } from './journal.ts';
import { cards, open, pageTitle } from './list.ts';
import { go, redraw } from './nav.ts';
import { personMenu, wirePerson } from './person.ts';
import { known, navLinks } from './session.ts';
import { forgetList, href, load, MINE, shareGroups } from './store.ts';
import { listNames, listSeers, whoSees } from './words.ts';

const key = (t: Pick<ShareTarget, 'kind' | 'id'>): string => t.kind + ':' + t.id;
const box = (kind: ShareKind, id: string, on: boolean): string =>
  `<input type="checkbox" data-share="${kind}" data-id="${esc(id)}" ${on ? 'checked' : ''}>`;

/**
 * Per group: « the whole group », then its families and its people as small boxes. Ticking the whole group sets the
 * others aside (it already reaches them). A group with something ticked starts open.
 */
export function sharePicker(groups: ShareGroup[], chosen: ShareView[]): string {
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

/** Who will see the dreams made visible. */
const openTo = (list: ListView): string => {
  const { shares, link } = list.own!;
  if (!shares.length && !link) return tx('share.openLater');
  return [shares.length && tx('share.openTo', { names: listNames(list) }), link && tx('who.listLink'), listReaders(list)]
    .filter(Boolean)
    .join('. ');
};
/** Who will see the dreams to come. */
const followTo = (list: ListView): string => {
  const names = listSeers(list);
  return names ? tx('share.followTo', { names }) : tx('share.followLater');
};
/** Whether my new dreams follow my list; turned on, those already there are shown the way, none ticked. */
const follow = (list: ListView): string =>
  `<div id="follow"><label class="chk"><input type="checkbox" ${list.own!.follow ? 'checked' : ''}><span>${h('share.follow')}<small data-to>${esc(followTo(list))}</small></span></label><p class="hint">${h('share.followHint')}</p><div role="status"></div></div>`;
function bindFollow(privates: number): void {
  const c = $<HTMLInputElement>('#follow input'),
    said = $('#follow [role=status]');
  let saving = Promise.resolve();
  c.onchange = () => {
    const on = c.checked;
    said.innerHTML = '';
    saving = saving.then(() =>
      busy(null, async () => {
        try {
          forgetList();
          await api('PUT', '/list', { follow: on });
        } catch (e) {
          c.checked = !on;
          throw e;
        } finally {
          forgetList();
        }
        if (!on || !c.checked || !privates || !said.isConnected) return;
        said.innerHTML = `<p>${h('share.followKept')}</p><button type="button" class="chip">${h('share.choose')}</button>`;
        $('button', said).onclick = () => {
          const d = $<HTMLDetailsElement>('#privates details');
          d.open = true;
          d.scrollIntoView({ block: 'center' });
          $('summary', d).focus();
        };
      }),
    );
  };
}
/** The private dreams, said before anything is shared: how many, and those to make visible, none ticked. */
function privateOnes(list: ListView, dreams: Dream[], total: number): string {
  if (!dreams.length) return '';
  return `<section class="card" id="privates"><h2>${h('share.private', { n: dreams.length, total })}</h2><p class="soft">${h('share.privateHint')}</p>
  <details class="sgroup"><summary>${h('share.choose')}</summary><form><button type="button" class="chip" data-all>${h('share.all')}</button><div class="opens">${dreams
    .map(d => `<label class="chk"><input type="checkbox" value="${esc(d.id)}"><span>${esc(d.title)}</span></label>`)
    .join(
      '',
    )}</div><p class="hint" id="openTo">${esc(openTo(list))}</p><button class="btn mt" disabled>${h('share.open')}</button></form></details></section>`;
}
function bindPrivates(): void {
  const f = $<HTMLFormElement>('#privates form');
  if (!f) return;
  const boxes = $$<HTMLInputElement>('input', f),
    send = $<HTMLButtonElement>('.btn', f),
    sync = (): void => {
      send.disabled = !boxes.some(b => b.checked);
    };
  f.onchange = sync;
  $('[data-all]', f).onclick = () => {
    for (const b of boxes) b.checked = true;
    sync();
  };
  f.onsubmit = e => {
    e.preventDefault();
    void busy(send, async () => {
      const { opened } = await api<{ opened: number }>('PUT', '/list/open', { ids: boxes.filter(b => b.checked).map(b => b.value) });
      forgetList();
      await redraw();
      toast(tx('share.opened', { n: opened }), 4000);
    });
  };
}

export async function viewShare(): Promise<void> {
  // Without the garden: nothing here is about it.
  const o = await open(MINE, () => load(MINE));
  if (!o) return;
  const groups = await shareGroups().catch(() => []);
  if (location.hash !== '#share') return;
  const { shares, link } = o.list.own!,
    address = link ? location.origin + '/' + href({ kind: 'link', id: link }) : '',
    dreams = o.list.dreams.filter(d => !d.own!.inbox),
    privates = dreams.filter(d => d.own!.audience === 'private'),
    some = dreams.filter(d => d.own!.audience === 'some'),
    // An age and its year, in a dream the link shows.
    saysAge = dreams.some(d => d.own!.audience === 'list' && [d.since, d.dueOn].some(x => x?.kind === 'age' && x.at));
  pageTitle(tx('share.title'));
  app.innerHTML = `${top(navLinks(known(), 'share'))}<main class="wrap"><h1>${h('share.title')}</h1><p class="intro">${h('share.intro')}</p>${privateOnes(o.list, privates, dreams.length)}<div class="two">
  <section class="card"><h2>${h('share.with')}</h2>${groups.length ? `<div id="with">${sharePicker(groups, shares)}${journalPicker(shares)}</div>` : `<p class="soft">${h('share.noGroups')}</p>`}${follow(o.list)}</section>
  <div><section class="card"><h2>${h('share.secret')}</h2><p class="soft">${h('share.secretHint')}</p>${saysAge ? `<p class="notice" id="saysAge">${h('share.secretAge')}</p>` : ''}${
    link
      ? `<p class="url"><b>${esc(address)}</b></p><div class="row"><button type="button" class="btn" id="copyLink">${h('share.copyLink')}</button><button type="button" class="btn ghost" id="endLink">${h('share.endLink')}</button></div><p class="hint">${h('share.endLinkHint')}</p>`
      : `<button type="button" class="btn" id="makeLink">${h('share.makeLink')}</button>`
  }</section>
  ${
    groups.length || link
      ? `<section class="card mt"><h2>${h('share.seeAs')}</h2><p class="soft">${h('share.seeAsHint')}</p><form class="add who" id="seeAs">${personMenu('who', groups, link ? `<option value="link">${h('share.secret')}</option>` : '')}<button class="btn">${h('share.see')}</button></form></section>`
      : ''
  }</div></div>
  ${some.length ? `<h2 class="mt2">${h('share.exceptions')}</h2>${cards(some, MINE, d => whoSees(d, o.list))}` : ''}</main>${footer()}`;
  wirePickers();
  bindPrivates();
  bindFollow(privates.length);
  if ($('#with')) {
    // One save at a time, in order: the last one sent is what is on screen.
    let saving = Promise.resolve();
    let listed = o.list.dreams;
    const root = $('#with'),
      sync = (): void => syncJournals(root, groups, pickerValue(root));
    sync();
    const save = (): void => {
      wirePickers();
      sync();
      const shares = withJournals(root, pickerValue(root)),
        sent = journalsNow(root);
      saving = saving.then(() =>
        busy(null, async () => {
          forgetList();
          try {
            await api('PUT', '/list', { shares });
          } catch (e) {
            // What is on screen is not so: someone may still read what looks closed.
            forgetList();
            if (root.isConnected) void redraw();
            throw e;
          }
          forgetList();
          // Said at the moment it matters: a list shared may still look empty.
          toast(
            [tx('share.saved'), privates.length && tx('share.private', { n: privates.length, total: dreams.length })]
              .filter(Boolean)
              .join(' '),
            5000,
          );
          const now = await load(MINE);
          listed = now.dreams;
          savedJournals(root, sent, now.own!.shares);
          sync();
          if ($('#openTo')) $('#openTo').textContent = openTo(now);
          if ($('#follow')) $('#follow [data-to]').textContent = followTo(now);
        }),
      );
    };
    root.onchange = save;
    bindJournals(
      root,
      () =>
        listed.filter(d => d.own!.audience === 'list' && !d.own!.inbox).flatMap(d => d.own!.notes.map(note => ({ title: d.title, note }))),
      save,
    );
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
  if ($('#seeAs')) wirePerson($<HTMLFormElement>('#seeAs'), id => go(href({ kind: 'as', id }).slice(1)));
}
