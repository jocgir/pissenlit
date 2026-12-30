// What is done with an open garden: its passphrase, its recovery code and its backups, common to every locked category; and, for
// each, the one person it is open to, its bin, and what makes it an ordinary one again. A guest finds only their own passphrase here.
import type { PartnerView } from '../../../shared/api.ts';
import { api } from '../api.ts';
import { $, $$, app, copy, esc, oops, toast, val } from '../dom.ts';
import { h, tx } from '../lang.ts';
import { known } from '../session.ts';
import { longDate, today } from '../words.ts';
import { GARDEN, type GardenGuest, type GuestView, type Whom } from '../../../shared/garden.ts';
import { go, redraw } from '../nav.ts';
import { makeBackup, NotBackup, openBackupWith, restoreAll } from './backup.ts';
import { sure, unlockCategory } from './convert.ts';
import { newCode } from './crypto.ts';
import { drawDevices, words } from './device.ts';
import { ask } from './passkey.ts';
import { inviteLink } from '../invite.ts';
import { qrPicture } from './qr.ts';
import {
  changeGuestPassphrase,
  changeGuestWay,
  changeKeys,
  type GuestSecret,
  masterOf,
  readGardens,
  type Garden,
  Unread,
  unsure,
} from './vault.ts';
import { APART, askCode, askDoor, codeBox, frame, newPass, newPassFields, passField, passForm, turnOff, wireCode } from './door.ts';
import { DELAYS, delay, setDelay, UNTIL_LEFT } from './lock.ts';
import { attempt, catOf, mine, nameOf, opened, ring, setGuest, whoOf } from './open.ts';
import { seen, wire } from './wire.ts';

const button = (f: string): HTMLButtonElement => $<HTMLButtonElement>(`#${f} .btn`);
const submit = (id: string, fn: () => void): void => {
  $<HTMLFormElement>('#' + id).onsubmit = e => {
    e.preventDefault();
    fn();
  };
};
const card = (title: string, inner: string, id = ''): string =>
  `<section class="card mt" ${id && `id="${id}"`}><h2>${title}</h2>${inner}</section>`;

const delayName = (m: number): string =>
  m === UNTIL_LEFT ? tx('garden.delayLeft') : m === 60 ? tx('garden.hour') : tx('garden.minutes', { n: m });
const delayHint = (): 'garden.delayLeftHint' | 'garden.delaySame' => (delay() === UNTIL_LEFT ? 'garden.delayLeftHint' : 'garden.delaySame');
/** Draws the page again after something that took time, if it is still there. */
const refresh = (): void => {
  if ($('#gDelay')) void redraw();
};
/** `back`: the page it comes from, or null for the list. */
const page = (title: string, back: string, inner: string): void => {
  app.innerHTML = frame(title, `<p><a href="${back}">‹ ${h('garden.back')}</a></p>${inner}`, true);
};
const closing = (): string =>
  card(
    h('garden.delay'),
    `<p class="soft mt">${h('garden.delayHint')}</p><label class="f" for="gDelay">${h('garden.delayAfter')}</label><select id="gDelay">${DELAYS.map(m => `<option value="${m}" ${m === delay() ? 'selected' : ''}>${esc(delayName(m))}</option>`).join('')}</select><p class="hint" id="gHidden">${h(delayHint())}</p>`,
  );
const wireClosing = (): void => {
  $<HTMLSelectElement>('#gDelay').onchange = e => {
    setDelay(Number((e.target as HTMLSelectElement).value));
    $('#gHidden').textContent = tx(delayHint());
  };
};
const pass = (who?: string): string =>
  card(h('garden.pass'), passForm('gPassForm', passField('gNow', 'garden.passNow') + newPassFields(), h('garden.passChange'), { who }));
const DEVICES = '<section class="card mt" id="gDevices"></section>';

/** For a guest: only what is theirs. `who`: whose garden it is. */
export function drawTheirKeys(g: Garden, who: string): void {
  const title = tx('garden.of', { name: who });
  page(esc(title), '#g=' + g.id, `${closing()}<div id="gKeys"><p class="soft mt">…</p></div>`);
  wireClosing();
  void theirKeys(g, title, $('#gKeys')).catch(oops);
}
async function theirKeys(g: Garden, title: string, host: HTMLElement): Promise<void> {
  const all = await readGardens(wire),
    v = all.others.find(o => o.id === g.id);
  if (!host.isConnected) return;
  if (!v) return void redraw();
  if (v.mine) {
    host.innerHTML = card(h('garden.opens'), `<p class="soft mt">${h('garden.opensMine')}</p>`);
    return;
  }
  const alone = !v.pass,
    now = alone ? '' : passField('gHere', 'garden.passNow');
  host.innerHTML = `${
    all.mine
      ? `<details class="quiet card mt" id="gMoveBox"><summary>${h('garden.move')}</summary><p class="soft mt">${h('garden.moveHint')}</p>${alone ? `<form id="gMove"><div class="row mt"><button class="btn">${h('garden.moveGo')}</button></div></form>` : passForm('gMove', now, h('garden.moveGo'), { who: title })}</details>`
      : ''
  }${DEVICES}${alone ? card(h('garden.pass'), `<p class="soft mt">${h('garden.passAddHint')}</p>${passForm('gPassAdd', newPassFields('garden.passYours'), h('garden.passAdd'), { who: title })}`) : pass(title)}`;
  void drawDevices(g, title, $('#gDevices'), alone);
  /** As it is once the form is sent: a new invitation may have taken the place of what opened it. */
  const still = async (): Promise<GuestView> => {
    const is = (await readGardens(wire)).others.find(o => o.id === g.id);
    if (!is || is.invite) throw new Error(tx('garden.gone'));
    return is;
  };
  /** What opens it today: the passphrase just typed, or the passkey, asked. */
  const present = async (): Promise<GuestSecret> =>
    alone
      ? words(
          ask(
            v.id,
            v.devices.map(d => d.id),
          ),
          true,
          true,
        )
      : { passphrase: val('#gHere') };
  if (all.mine)
    submit('gMove', () =>
      attempt(
        button('gMove'),
        async () => {
          if (!(await askDoor()) || !host.isConnected) return;
          const now = await present(),
            is = await still(),
            own = mine();
          if (!own) return;
          const next = await changeGuestWay(wire, seen, is, now, { mine: own }).catch(read);
          if (mine() !== own) return next?.close();
          if (next) await opened(next, v.name);
          if (host.isConnected) await redraw();
          toast(tx('garden.moved'));
        },
        alone ? 'garden.deviceNotOnly' : 'garden.wrong',
      ),
    );
  if (!alone) return wirePass(g);
  submit('gPassAdd', () =>
    attempt(
      button('gPassAdd'),
      async () => {
        const passphrase = newPass('gPassAdd');
        const now = await present();
        (await changeGuestWay(wire, seen, await still(), now, { passphrase }).catch(read))?.close();
        if (host.isConnected) await redraw();
        toast(tx('garden.passAdded'));
      },
      'garden.deviceNotOnly',
    ),
  );
}

/** Changed, and only not read again: nothing is left to do. */
const read = (e: unknown): null => {
  if (e instanceof Unread) return null;
  throw e;
};

// ---- One locked category: whom it is open to, its bin, and what makes it an ordinary one again ----

const ofOne = (g: Garden): { guest: string; rest: string } => {
  const bin = [...g.bin.values()],
    others = g !== ring()!.root;
  return {
    guest: '<section class="card mt" id="gGuest"></section>',
    rest: `${card(h('garden.bin'), `<p class="soft mt">${h('settings.binHint', { days: GARDEN.binDays })}</p>${bin.length ? bin.map(e => `<div class="row between bin"><span><b>${esc(e.content.title)}</b><small class="soft">${h('settings.deletedOn', { when: longDate(e.deleted!) })}</small></span><button type="button" class="btn ghost sm" data-restore="${esc(e.id)}">${h('settings.restore')}</button></div>`).join('') : `<p>${h('settings.binEmpty')}</p>`}`)}
  ${card(h('cat.unlock'), `<p class="soft mt">${h('cat.unlockHint')}</p><button type="button" class="btn ghost mt" id="gUnlock">${h('cat.unlock')}</button>`)}
  ${others ? card(h('form.delete'), `<p class="soft mt">${h('cat.dropHint', { days: GARDEN.binDays })}</p><button type="button" class="btn ghost mt" id="gDrop">${h('form.delete')}</button>`) : ''}`,
  };
};
function wireOne(g: Garden): void {
  void guest(g);
  for (const b of $$<HTMLButtonElement>('[data-restore]'))
    b.onclick = () =>
      attempt(b, async () => {
        try {
          await g.restore(b.dataset.restore!);
        } finally {
          if ($('#gUnlock')) void redraw();
        }
        toast(tx('garden.back2'));
      });
  $('#gUnlock').onclick = () => void unlockCategory(g).catch(oops);
  if ($('#gDrop'))
    $('#gDrop').onclick = e => {
      if (!confirm(tx('cat.dropAsk', { name: nameOf(g), n: g.entries.size, days: GARDEN.binDays }))) return;
      void attempt(e.currentTarget as HTMLButtonElement, async () => {
        await ring()!.drop(g);
        go('');
        toast(tx('cat.removed'));
      });
    };
}
export function drawCategory(g: Garden): void {
  const { guest: who, rest } = ofOne(g);
  page(esc(nameOf(g)), '#c=' + encodeURIComponent(catOf(g)), `${who}${rest}<p class="mt"><a href="#garden">${h('garden.common')}</a></p>`);
  wireOne(g);
}

/** The garden's own page: what its locked categories have in common, and all of the only one. */
export function drawManage(g: Garden): void {
  const all = ring()!,
    [only] = all.others.length ? [] : all.all,
    one = only ? ofOne(only) : { guest: '', rest: '' },
    line = (name: string, more: string, action: string): string =>
      `<div class="row between bin"><span><b>${esc(name)}</b>${more ? `<small class="soft">${more}</small>` : ''}</span>${action}</div>`,
    off = all.off.map(o =>
      line(
        o.name ?? tx('garden.title'),
        h('settings.deletedOn', { when: longDate(o.deleted) }),
        `<button type="button" class="btn ghost sm" data-take="${esc(o.id)}">${h('settings.restore')}</button>`,
      ),
    ),
    list = all.others.length
      ? all.all.map(x =>
          line(
            nameOf(x),
            whoOf(x) && h('garden.guest_open', { name: whoOf(x) }),
            `<a class="btn ghost sm" href="#garden=${encodeURIComponent(catOf(x))}">${h('garden.manage')}</a>`,
          ),
        )
      : [];
  page(
    h('garden.title'),
    only ? '#c=' + encodeURIComponent(catOf(only)) : '#',
    `${list.length || off.length ? card(h('garden.list'), `<p class="soft mt">${h('garden.listHint')}</p>${list.join('')}${off.join('')}`) : ''}
  ${one.guest}
  ${closing()}
  ${DEVICES}
  ${card(h('garden.backup'), `<p class="soft mt">${h('garden.backupHint')}</p><button type="button" class="btn mt" id="gBackup">${h('settings.download')}</button><details class="mt"><summary>${h('garden.restore')}</summary><p class="soft mt">${h('garden.restoreHint')}</p>${passForm('gRestore', passField('gSecret', 'garden.restoreSecret'), h('garden.restoreGo'), { before: `<label class="f" for="gCopyFile">${h('garden.restoreFile')}</label><input type="file" id="gCopyFile" required>` })}<p class="hint" id="gProgress" aria-live="polite"></p></details>`)}
  ${pass()}
  ${card(h('garden.code'), `<p class="soft mt">${h('garden.codeNewHint')}</p>${passForm('gCodeForm', passField('gCodePass', 'garden.pass'), h('garden.codeNew'))}`, 'gCodeCard')}
  ${one.rest}
  ${card(h('garden.off'), `<p class="soft mt">${h('garden.offHint', { days: GARDEN.binDays })}</p><button type="button" class="btn ghost mt" id="gOff">${h('garden.off')}</button>`)}`,
  );
  wireClosing();
  wirePass(g);
  if (only) wireOne(only);
  void drawDevices(g, tx('garden.keyMine'), $('#gDevices'));
  for (const b of $$<HTMLButtonElement>('[data-take]'))
    b.onclick = () =>
      attempt(b, async () => {
        await all.take(b.dataset.take!);
        refresh();
        toast(tx('garden.back2'));
      });

  $('#gBackup').onclick = e =>
    attempt(e.currentTarget as HTMLButtonElement, async () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(await makeBackup(all, (await readGardens(wire)).mine));
      if (all.broken) toast(tx('garden.backupWithout', { n: all.broken }), 10_000, true);
      a.download = `pissenlit-${today()}.bin`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    });
  submit('gRestore', () =>
    attempt(
      button('gRestore'),
      async () => {
        const file = $<HTMLInputElement>('#gCopyFile').files![0],
          typed = val('#gSecret'),
          say = (n: number, total: number): void => {
            if ($('#gProgress')) $('#gProgress').textContent = `${n} / ${total}`;
          };
        const b = await openBackupWith(file, typed).catch(e => {
          throw e instanceof NotBackup ? new Error(tx('garden.notBackup')) : e;
        });
        const r = await restoreAll(all, b, say);
        // Closed meanwhile: what came back is there, and nothing is said of it.
        if (mine() !== g) return;
        refresh();
        toast(
          tx('garden.restored', { added: r.added, kept: r.kept }) + (r.damaged ? ' ' + tx('garden.restoredBad', { n: r.damaged }) : ''),
          8000,
          !!r.damaged,
        );
      },
      'garden.wrongCopy',
    ),
  );
  submit('gCodeForm', () => {
    const passphrase = val('#gCodePass'),
      code = newCode();
    void attempt(
      button('gCodeForm'),
      async () => {
        // The passphrase is tried before the code is shown.
        await tryPass(g, passphrase);
        if (!$('#gCodeCard')) return;
        askCode($('#gCodeCard'), code, 'garden.codeUse', async () => {
          await changeKeys(wire, g.id, { passphrase }, { code });
          refresh();
          toast(tx('garden.codeChanged'));
        });
      },
      'garden.wrong',
    );
  });
  $('#gOff').onclick = e => turnOff(e.currentTarget as HTMLButtonElement, g.id);
}
/** Says no here and now when the passphrase is not the garden's. */
async function tryPass(g: Garden, passphrase: string): Promise<void> {
  const { mine } = await readGardens(wire);
  if (mine?.id === g.id) (await masterOf(mine, { passphrase })).fill(0);
}
function wirePass(g: Garden): void {
  submit('gPassForm', () =>
    attempt(
      button('gPassForm'),
      async () => {
        const now = val('#gNow'),
          next = newPass('gPassForm');
        if (g.owner) await changeKeys(wire, g.id, { passphrase: now }, { passphrase: next });
        else {
          const v = (await readGardens(wire)).others.find(o => o.id === g.id);
          if (!v || v.invite) throw new Error(tx('garden.gone'));
          (await changeGuestPassphrase(wire, seen, v, now, next).catch(read))?.close();
        }
        $<HTMLFormElement>('#gPassForm').reset();
        toast(tx('garden.passChanged'));
      },
      'garden.wrong',
    ),
  );
}

/** The one person a locked category is open to. My partner is offered by name; anyone else by an address, on purpose. */
async function guest(g: Garden): Promise<void> {
  const host = $('#gGuest');
  host.innerHTML = `<h2>${h('garden.guest')}</h2><p class="soft mt">…</p>`;
  let v: { guest: GardenGuest | null; gen: number } | undefined, partners: PartnerView[];
  try {
    const { root } = ring()!;
    [v, partners] = await Promise.all([
      root.rings().then(x => (g === root ? x : x.others.find(o => o.id === g.id))),
      // Each time: it may have changed.
      api<PartnerView[]>('GET', '/partners'),
    ]);
    // Invited from another device: their name is read with the rest.
    if (v?.guest?.byMail && ring()?.nameOf(g.id, v.guest) === '?') await ring()!.read();
  } catch (e) {
    if (host.isConnected) $('p', host).textContent = (e as Error).message;
    return;
  }
  if (!host.isConnected || !v) return;
  const u = v.guest,
    ids = partners.flatMap(p => p.ids);
  setGuest(g, u?.state === 'open' ? ring()!.nameOf(g.id, u) : '');
  if (u) return drawGuest(g, host, u, v.gen, ids.includes(u.member));
  host.innerHTML = `<h2>${h('garden.guest')}</h2><p class="soft mt">${h('garden.guestHint')}</p>${partners
    .map(
      (p, i) =>
        `<p class="mt">${partners.length > 1 ? h('garden.partnerIn', { name: p.name, group: p.group }) : h('garden.partner', { name: p.name })}</p><div class="row mt"><button type="button" class="btn" data-partner="${i}">${h('garden.invitePartner', { name: p.name })}</button></div>`,
    )
    .join(
      '',
    )}${partners.length ? '' : `<p class="mt">${h('garden.partnerNone')}</p>`}<details class="quiet mt"><summary>${h('garden.inviteOther')}</summary><form id="gInvite"><label class="f" for="gMail">${h('garden.mail')}</label><input type="email" id="gMail" required maxlength="200" ${APART} autocapitalize="none" spellcheck="false"><p class="hint">${h('garden.mailHint', { days: GARDEN.inviteDays })}</p><label class="f" for="gCall">${h('garden.mailName')}</label><input type="text" id="gCall" maxlength="60" ${APART}><div class="row mt"><button class="btn">${h('garden.next')}</button></div></form></details>`;
  for (const b of $$<HTMLButtonElement>('[data-partner]', host))
    b.onclick = () => {
      const { ids, name } = partners[Number(b.dataset.partner)];
      if (confirm(`${tx('garden.inviteAsk', { name, category: nameOf(g) })}\n\n${tx('garden.lastsGroup')}`))
        void inviteNow(g, host, b, { member: ids[0] }, name);
    };
  submit('gInvite', () => {
    const email = val('#gMail').trim().toLowerCase(),
      name = val('#gCall').trim() || email;
    void sure(
      tx('garden.mailCheck'),
      `<p class="gcode">${esc(email)}</p><p class="mt">${h('garden.mailAsk', { category: nameOf(g) })}</p><p class="mt">${h('garden.lastsEnd')}</p><p class="hint">${h('garden.mailYou', { name: known()?.name ?? '' })}</p>`,
      'garden.invite',
      true,
    ).then(yes => {
      if (yes && host.isConnected) void inviteNow(g, host, button('gInvite'), { email }, name, true);
    });
  });
}
/** Neither the name nor the category goes with the link; nor does it go by our server, which could then open the garden. */
const message = (email?: string): string =>
  `${tx('garden.sendText', { days: GARDEN.inviteDays })}${email ? ` ${tx('garden.sendAs', { email })}` : ''}`;
/** `name`: what I call them; kept, encrypted, for someone invited by an address. */
const inviteNow = (g: Garden, host: HTMLElement, b: HTMLButtonElement, who: Whom, name: string, byMail = false): Promise<void> =>
  attempt(b, async () => {
    const email = 'email' in who ? who.email : undefined,
      all = ring()!,
      was = all.named(g);
    if (email) await all.call(g, name);
    const code = await g.invite(who).catch(async e => {
      if (email && !unsure(e)) await all.call(g, was).catch(() => {});
      throw e;
    });
    if (!host.isConnected) return;
    const link = inviteLink(g.id, code),
      shares = typeof navigator.share === 'function',
      words = message(email),
      mail = `mailto:${email ? encodeURIComponent(email).replace('%40', '@') : ''}?subject=${encodeURIComponent(tx('garden.sendSubject'))}&body=${encodeURIComponent(`${words}\n\n${link}`)}`;
    host.innerHTML = `<h2>${h('garden.inviteFor', { name })}</h2><p class="mt">${h('garden.inviteGive', { name, days: GARDEN.inviteDays })}</p>${qrPicture(link, h('garden.qr', { name }))}<div class="row mt">${
      shares
        ? `<button type="button" class="btn" id="gShare">${h('garden.linkShare')}</button>`
        : `<a class="btn" id="gShare" href="${esc(mail)}">${h('garden.linkShare')}</a>`
    }<button type="button" class="btn ghost" id="gLink">${h('garden.linkCopy')}</button></div><p class="notice mt">${h('garden.invitePrivate', { name })}</p>${email ? `<p class="mt">${h('garden.mailOnly', { email })}</p>` : ''}<p class="hint">${h(byMail ? 'garden.lastsEnd' : 'garden.lastsGroup')}</p>${
      // One sent to an address is told of by its link only: there is nowhere to type a code.
      byMail ? '' : `<details class="quiet mt"><summary>${h('garden.inviteTypedFor')}</summary>${codeBox(code)}</details>`
    }<div class="row mt"><button type="button" class="btn ghost" id="gGiven">${h('garden.inviteDone')}</button></div>`;
    if (!byMail) wireCode(code);
    $('#gLink').onclick = () => void copy(link);
    // Closing the system's menu is not a failure.
    if (shares) $('#gShare').onclick = () => void navigator.share({ text: words, url: link }).catch(() => {});
    $('#gGiven').onclick = () => guest(g);
  });
function drawGuest(g: Garden, host: HTMLElement, u: GardenGuest, gen: number, partner: boolean): void {
  const { byMail, state } = u,
    name = ring()!.nameOf(g.id, u) || '?',
    there = byMail || !!u.name,
    waits = state === 'invited' || state === 'expired',
    // Its address is erased: another one is typed again, for a new key.
    lost = byMail && state === 'expired';
  host.innerHTML = `<h2>${h('garden.guest')}</h2><p class="mt">${there ? h(`garden.guest_${state}`, { name }) : h('garden.guestLeft')}${lost ? ` ${h('garden.mailGone')}` : ''}</p>${
    there && !lost && state !== 'ended' ? `<p class="hint">${h(byMail ? 'garden.lastsEnd' : 'garden.lastsGroup')}</p>` : ''
  }<div class="row mt">${
    there && !lost && state !== 'ended'
      ? `<button type="button" class="btn ghost" id="gInviteAgain">${h('garden.inviteAgain')}</button>`
      : ''
  }<button type="button" class="btn ${state === 'ended' ? '' : 'ghost'}" id="gEnd">${h(state === 'ended' ? 'garden.endFinish' : waits ? 'garden.withdraw' : 'garden.end')}</button></div><p class="hint">${h('garden.endHint')}</p><p class="hint" id="gEnding" aria-live="polite"></p>`;
  if ($('#gInviteAgain'))
    $('#gInviteAgain').onclick = e => {
      if (state === 'open' && !confirm(tx('garden.inviteAgainAsk', { name }))) return;
      void inviteNow(g, host, e.currentTarget as HTMLButtonElement, partner ? { member: u.member } : { again: true }, name, byMail);
    };
  $('#gEnd').onclick = e => {
    if (state === 'open' && !confirm(tx('garden.endAsk', { name }))) return;
    void attempt(e.currentTarget as HTMLButtonElement, async () => {
      try {
        await g.endAccess((n, total) => {
          if ($('#gEnding')) $('#gEnding').textContent = tx('garden.ending', { n, total });
        }, gen);
        // Nobody to recognise any more.
        await ring()
          ?.call(g, null)
          .catch(() => {});
        toast(tx('garden.endDone'));
      } finally {
        if (host.isConnected) await guest(g);
      }
    });
  };
}
