// Those invited by an address (server/guests.ts). For whoever shares: the link to send them, by their own mail, and one list of
// them all, to end what each sees everywhere. For whoever is invited: what waits for them, on « Shared with me ».
import type { InvitationsView, SharedList, ShareGroup } from '../../shared/api.ts';
import { GUEST } from '../../shared/dream.ts';
import { ApiError, api } from './api.ts';
import { $, $$, busy, copy, esc, toast } from './dom.ts';
import { h, tx } from './lang.ts';
import { redraw } from './nav.ts';
import { known } from './session.ts';
import { forgetList } from './store.ts';
import { longDate } from './words.ts';

/** The link opens nothing by itself: it leads to where the invitation waits, once signed in with that address. */
export function tellGuest(email: string): void {
  const g = document.createElement('dialog'),
    link = location.origin + '/#shared',
    words = tx('guest.message', { email }),
    shares = typeof navigator.share === 'function';
  g.setAttribute('aria-labelledby', 'tellTitle');
  g.innerHTML = `<form method="dialog"><h2 id="tellTitle">${h('guest.tellTitle', { email })}</h2><p class="mt">${h('guest.tell')}</p><p class="mt">${h('guest.yourName', { name: known()?.name ?? '?' })}</p>${
    // Only the sharing page saves by itself.
    location.hash === '#share' ? '' : `<p class="mt"><b>${h('guest.saveFirst')}</b></p>`
  }<div class="row mt">${
    shares
      ? `<button type="button" class="btn" data-send>${h('garden.linkShare')}</button>`
      : `<a class="btn" data-send href="${esc(`mailto:${encodeURIComponent(email).replace('%40', '@')}?subject=${encodeURIComponent(tx('garden.sendSubject'))}&body=${encodeURIComponent(`${words}\n\n${link}`)}`)}">${h('garden.linkShare')}</a>`
  }<button type="button" class="btn ghost" data-copy>${h('garden.linkCopy')}</button></div><div class="row mt"><button class="btn ghost">${h('garden.inviteDone')}</button></div></form>`;
  document.body.append(g);
  const close = (): void => g.close();
  addEventListener('hashchange', close, { once: true });
  g.onclose = () => {
    removeEventListener('hashchange', close);
    g.remove();
  };
  // Closing the system's menu is not a failure.
  if (shares) $('[data-send]', g).onclick = () => void navigator.share({ text: words, url: link }).catch(() => {});
  $('[data-copy]', g).onclick = () => void copy(link);
  g.showModal();
}

/** On the page that shares, drawn again as they come: all of them, whatever each one sees. */
function guestsCard(groups: ShareGroup[]): string {
  const l = groups.find(g => g.id === GUEST)?.members ?? [];
  return l.length
    ? `<section class="card mt" id="guests"><h2>${h('whom.guests')}</h2><p class="soft">${h('guest.hint')}</p><ul class="people">${l
        .map(
          m =>
            `<li class="row between"><span><b>${esc(m.name)}</b>${m.waiting ? `<small>${h('whom.waiting', { date: longDate(m.waiting) })}</small>` : ''}</span><button type="button" class="chip" data-end="${esc(m.id)}" aria-label="${h('guest.removeName', { name: m.name })}">${h('guest.remove')}</button></li>`,
        )
        .join('')}</ul></section>`
    : '';
}
export function drawGuests(groups: ShareGroup[]): void {
  $('#invited').innerHTML = guestsCard(groups);
  for (const b of $$<HTMLButtonElement>('#guests [data-end]'))
    b.onclick = () => {
      const name = groups.find(g => g.id === GUEST)!.members.find(m => m.id === b.dataset.end)!.name;
      if (confirm(tx('guest.removeAsk', { name }))) void end(b, b.dataset.end!, tx('guest.removed'));
    };
}
const end = (b: HTMLButtonElement, id: string, said: string): Promise<void> =>
  busy(b, async () => {
    try {
      await api('DELETE', '/guests/' + encodeURIComponent(id));
    } catch (e) {
      // Over already, by the other one: what is on screen is not so.
      forgetList();
      if (e instanceof ApiError && e.status === 404) await redraw();
      throw e;
    }
    forgetList();
    await redraw();
    toast(said);
  });

/** On « Shared with me »: what waits for an answer. */
export const invitationsCards = ({ invitations, me }: InvitationsView): string =>
  invitations
    .map(
      i =>
        `<section class="card mt" data-invited="${esc(i.id)}"><h2>${h('invited.title', { name: i.name })}</h2><p>${h('invited.by', { email: i.email, name: i.name, me })}</p><div class="row mt"><button type="button" class="btn" data-yes>${h('invited.accept')}</button><button type="button" class="btn ghost" data-refuse>${h('invited.refuse')}</button></div></section>`,
    )
    .join('');
/** To leave a list one sees by an invitation. */
export const leaveButton = (l: SharedList): string =>
  l.guest
    ? `<button type="button" class="chip" data-leave="${esc(l.id)}" aria-label="${h('invited.leaveName', { name: l.name })}">${h('invited.leave')}</button>`
    : '';
export function bindInvitations({ invitations }: InvitationsView, lists: SharedList[]): void {
  for (const box of $$('[data-invited]')) {
    const i = invitations.find(x => x.id === box.dataset.invited)!,
      yes = $<HTMLButtonElement>('[data-yes]', box),
      no = $<HTMLButtonElement>('[data-refuse]', box);
    yes.onclick = () =>
      busy(yes, async () => {
        await api('POST', '/invitations/' + encodeURIComponent(i.id));
        await redraw();
        toast(tx('invited.accepted', { name: i.name }));
      });
    no.onclick = () => {
      if (confirm(tx('invited.refuseAsk', { name: i.name }))) void end(no, i.id, tx('invited.refused'));
    };
  }
  for (const b of $$<HTMLButtonElement>('[data-leave]'))
    b.onclick = () => {
      const l = lists.find(x => x.id === b.dataset.leave)!;
      if (!confirm(tx('invited.leaveAsk', { name: l.name }))) return;
      void busy(b, async () => {
        for (const id of l.guest!) await api('DELETE', '/guests/' + encodeURIComponent(id));
        await redraw();
        toast(tx('invited.left'));
      });
    };
}
