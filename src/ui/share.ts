// The page that shares the whole list (#share): how many dreams are seen by whom, which leads to « Who sees what »
// (audience.ts), with whom, the secret link, « See as… », and the dreams kept for certain people.
import type { ListView } from '../../shared/api.ts';
import { $, app, busy, copy, esc, toast } from './dom.ts';
import { api } from './api.ts';
import { counts, HASH, sorted, startOn } from './audience.ts';
import { drawGuests } from './guest.ts';
import { h, tx } from './lang.ts';
import { fatal, footer, top } from './layout.ts';
import { bindJournals, journalPicker, journalsNow, savedJournals, syncJournals, withJournals } from './journal.ts';
import { cards, open, pageTitle } from './list.ts';
import { go, redraw } from './nav.ts';
import { alsoSeen } from './odds.ts';
import { bindOrderShown, orderPicker } from './order-shown.ts';
import { peopleField, peopleValue, sharedWith, strangers, wirePeople } from './people.ts';
import { personMenu, wirePerson } from './person.ts';
import { known, navLinks } from './session.ts';
import { forgetList, href, load, MINE, shareGroups } from './store.ts';
import { listSeers, whoSees } from './words.ts';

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
        said.innerHTML = `<p>${h('share.followKept')}</p><a class="chip" href="${HASH}">${h('share.choose')}</a>`;
        $('a', said).onclick = () => startOn('private');
      }),
    );
  };
}
export async function viewShare(): Promise<void> {
  // Without the garden: nothing here is about it.
  const o = await open(MINE, () => load(MINE));
  if (!o) return;
  const groups = await shareGroups().catch(() => null);
  if (location.hash !== '#share') return;
  // Without them, those it is shared with would look gone from my groups.
  if (!groups) return fatal(tx('common.serverDown'), navLinks(known(), 'share'));
  const { shares, link } = o.list.own!,
    address = link ? location.origin + '/' + href({ kind: 'link', id: link }) : '',
    dreams = sorted(o.list),
    privates = dreams.filter(d => d.own!.audience === 'private'),
    some = dreams.filter(d => d.own!.audience === 'some'),
    also = alsoSeen(dreams.filter(d => d.own!.audience === 'list')),
    // An age and its year, in a dream the link shows.
    saysAge = dreams.some(d => d.own!.audience === 'list' && [d.since, d.dueOn].some(x => x?.kind === 'age' && x.at));
  pageTitle(tx('share.title'));
  app.innerHTML = `${top(navLinks(known(), 'share'))}<main class="wrap"><h1>${h('share.title')}</h1><p class="intro">${h('share.intro')}</p>${
    dreams.length
      ? `<section class="card row between" id="whoCard"><div><h2>${h('sees.title')}</h2><p class="soft">${esc(counts(dreams))}</p></div><a class="btn" href="${HASH}">${h('sees.open')}</a></section>`
      : ''
  }<div class="two">
  <section class="card"><h2>${h('share.with')}</h2><div id="with">${peopleField('whom', groups, shares)}${journalPicker(shares)}${orderPicker()}</div>${also ? `<p class="notice">${esc(also)}</p>` : ''}${follow(o.list)}</section>
  <div><section class="card"><h2>${h('share.secret')}</h2><p class="soft">${h('share.secretHint')}</p>${saysAge ? `<p class="notice" id="saysAge">${h('share.secretAge')}</p>` : ''}${
    link
      ? `<p class="url"><b>${esc(address)}</b></p><div class="row"><button type="button" class="btn" id="copyLink">${h('share.copyLink')}</button><button type="button" class="btn ghost" id="endLink">${h('share.endLink')}</button></div><p class="hint">${h('share.endLinkHint')}</p>`
      : `<button type="button" class="btn" id="makeLink">${h('share.makeLink')}</button>`
  }</section>
  ${
    groups.some(g => g.members.length) || link
      ? `<section class="card mt"><h2>${h('share.seeAs')}</h2><p class="soft">${h('share.seeAsHint')}</p><form class="add who" id="seeAs">${personMenu('who', groups, link ? `<option value="link">${h('share.secret')}</option>` : '')}<button class="btn">${h('share.see')}</button></form></section>`
      : ''
  }<div id="invited"></div></div></div>
  ${some.length ? `<h2 class="mt2">${h('share.exceptions')}</h2>${cards(some, MINE, d => whoSees(d, o.list))}` : ''}</main>${footer()}`;
  bindFollow(privates.length);
  drawGuests(groups);
  if ($('#with')) {
    // One save at a time, in order: the last one sent is what is on screen.
    let saving = Promise.resolve(),
      refused = false,
      last = 0;
    let listed = o.list.dreams;
    const root = $('#with'),
      sync = (): void => {
        syncJournals(root, groups, peopleValue(root));
        orders.draw(peopleValue(root));
      };
    const save = (): void => {
      sync();
      const shares = orders.into(withJournals(root, peopleValue(root))),
        sent = journalsNow(root),
        turn = ++last;
      saving = saving.then(() =>
        busy(null, async () => {
          // Chosen on a page that is no longer what is on screen.
          if (refused) return;
          forgetList();
          try {
            await api('PUT', '/list', { shares });
          } catch (e) {
            refused = true;
            // What is on screen is not so: someone may still read what looks closed.
            forgetList();
            // The link of an invitation is not to be sent for what is not shared.
            $<HTMLDialogElement>('dialog[open]')?.close();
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
          const guests = now.own!.shares.filter(s => s.kind === 'guest'),
            // Left, or known by another of their invitations now.
            gone = shares.filter(s => s.kind === 'guest' && !guests.some(g => g.id === s.id));
          // Their journal, told by the other id, would look closed here: it stays as sent, and from now on « as it is ». The server
          // refuses that of an id that became another, and the page is then drawn again (server/access.ts).
          orders.saved(shares, now.own!.shares);
          savedJournals(root, sent, [
            ...now.own!.shares,
            ...gone.map(s => ({ ...s, name: '', group: '', journal: !!s.journal, ranks: !!s.ranks })),
          ]);
          // Those of no group of mine are gone with it.
          if (
            strangers(root) &&
            JSON.stringify(withJournals(root, peopleValue(root)).map(s => s.id)) === JSON.stringify(shares.map(s => s.id))
          )
            drawPeople(now.own!.shares);
          sync();
          // A guest who accepted, or left, while this page was open: drawn again, but never over something chosen since, being
          // chosen or typed: it would show what is not so. The next change then does it.
          const was = groups.flatMap(g => g.members);
          if (gone.length || guests.some(g => !was.some(m => m.id === g.id && m.name === g.name && m.waiting === g.waiting))) {
            // Asked first: nothing is waited for between this check and the page drawn again.
            await shareGroups().catch(() => null);
            if (turn === last && root.isConnected && !$('dialog[open]') && !$<HTMLInputElement>('[data-typed]', root).value)
              return redraw();
          }
          if ($('#invited')) drawGuests(groups);
          if ($('#follow')) $('#follow [data-to]').textContent = followTo(now);
        }),
      );
    };
    const orders = bindOrderShown(root, groups, shares, save);
    sync();
    const drawPeople = wirePeople(root, groups, sharedWith(o.list), save);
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
