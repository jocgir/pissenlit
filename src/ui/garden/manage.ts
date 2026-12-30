// What is done with an open garden: its passphrase, its recovery code and its backups, common to every locked category; and, for
// each, the one person it is open to, its bin, and what makes it an ordinary one again. A guest finds only their own passphrase here.
import type { PartnerView } from '../../../shared/api.ts';
import { api } from '../api.ts';
import { $, $$, app, copy, esc, oops, toast, val } from '../dom.ts';
import { h, tx } from '../lang.ts';
import { personMenu, wirePerson } from '../person.ts';
import { shareGroups } from '../store.ts';
import { longDate, today } from '../words.ts';
import { GARDEN, type GardenGuest } from '../../../shared/garden.ts';
import { go, redraw } from '../nav.ts';
import { makeBackup, NotBackup, openBackupWith, restoreAll } from './backup.ts';
import { sure, unlockCategory } from './convert.ts';
import { newCode } from './crypto.ts';
import { drawDevices, words } from './device.ts';
import { ask } from './passkey.ts';
import { inviteLink } from '../invite.ts';
import { qrPicture } from './qr.ts';
import { changeGuestPassphrase, changeGuestWay, changeKeys, type GuestSecret, masterOf, readGardens, type Garden } from './vault.ts';
import { askCode, askDoor, codeBox, frame, newPass, newPassFields, passField, passForm, turnOff, wireCode } from './door.ts';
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
          const next = await changeGuestWay(wire, seen, v, await present(), { mine: mine()! });
          if (!mine()) return next.close();
          await opened(next, v.name);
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
        (await changeGuestWay(wire, seen, v, await present(), { passphrase })).close();
        if (host.isConnected) await redraw();
        toast(tx('garden.passAdded'));
      },
      'garden.deviceNotOnly',
    ),
  );
}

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
          if (!v) throw new Error(tx('garden.gone'));
          (await changeGuestPassphrase(wire, seen, v, now, next)).close();
        }
        $<HTMLFormElement>('#gPassForm').reset();
        toast(tx('garden.passChanged'));
      },
      'garden.wrong',
    ),
  );
}

/** The one person a locked category is open to. My partner is offered; anyone else only when asked for. */
async function guest(g: Garden): Promise<void> {
  const host = $('#gGuest');
  host.innerHTML = `<h2>${h('garden.guest')}</h2><p class="soft mt">…</p>`;
  let v: { guest: GardenGuest | null; gen: number } | undefined, groups: Awaited<ReturnType<typeof shareGroups>>, partners: PartnerView[];
  try {
    const { root } = ring()!;
    [v, groups, partners] = await Promise.all([
      root.rings().then(x => (g === root ? x : x.others.find(o => o.id === g.id))),
      shareGroups(),
      // Each time: it may have changed.
      api<PartnerView[]>('GET', '/partners'),
    ]);
  } catch (e) {
    if (host.isConnected) $('p', host).textContent = (e as Error).message;
    return;
  }
  if (!host.isConnected || !v) return;
  const u = v.guest,
    ids = partners.flatMap(p => p.ids);
  setGuest(g, u?.state === 'open' ? u.name : '');
  if (u) return drawGuest(g, host, u, v.gen, ids.includes(u.member));
  const others = groups.map(x => ({ ...x, members: x.members.filter(m => !ids.includes(m.id)) })).filter(x => x.members.length);
  host.innerHTML = `<h2>${h('garden.guest')}</h2><p class="soft mt">${h('garden.guestHint')}</p>${partners
    .map(
      (p, i) =>
        `<p class="mt">${partners.length > 1 ? h('garden.partnerIn', { name: p.name, group: p.group }) : h('garden.partner', { name: p.name })}</p><div class="row mt"><button type="button" class="btn" data-partner="${i}">${h('garden.invitePartner', { name: p.name })}</button></div>`,
    )
    .join('')}${partners.length ? '' : `<p class="mt">${h(others.length ? 'garden.partnerNone' : 'garden.guestNobody')}</p>`}${
    others.length
      ? `<details class="quiet mt"><summary>${h('garden.inviteOther')}</summary><form class="add who" id="gInvite">${personMenu('gWho', others)}<button class="btn">${h('garden.invite')}</button></form></details>`
      : ''
  }`;
  for (const b of $$<HTMLButtonElement>('[data-partner]', host))
    b.onclick = () => {
      const { ids, name } = partners[Number(b.dataset.partner)];
      if (confirm(tx('garden.inviteAsk', { name, category: nameOf(g) }))) void inviteNow(g, host, b, ids[0], name);
    };
  if (others.length)
    wirePerson($<HTMLFormElement>('#gInvite'), async (id, name, b) => {
      if (await sureOfOther(g, name)) void inviteNow(g, host, b, id, name, true);
    });
}
/** Someone the groups do not say is my partner: said plainly, with what they will read. `more`: HTML. */
const sureOfOther = (g: Garden, name: string, more = ''): Promise<boolean> =>
  sure(
    tx('garden.inviteOtherOf', { name }),
    `<p class="notice mt">${h('garden.inviteOtherAsk', { name, category: nameOf(g) })}</p>${more}`,
    'garden.inviteOtherYes',
    true,
  );
const inviteNow = (g: Garden, host: HTMLElement, b: HTMLButtonElement, member: string, name: string, other = false): Promise<void> =>
  attempt(b, async () => {
    const code = await g.invite(member, other);
    if (!host.isConnected) return;
    const link = inviteLink(g.id, code),
      shares = typeof navigator.share === 'function';
    host.innerHTML = `<h2>${h('garden.inviteFor', { name })}</h2><p class="mt">${h('garden.inviteGive', { name, days: GARDEN.inviteDays })}</p>${qrPicture(link, h('garden.qr', { name }))}<div class="row mt">${
      shares ? `<button type="button" class="btn" id="gShare">${h('garden.linkShare')}</button>` : ''
    }<button type="button" class="btn ${shares ? 'ghost' : ''}" id="gLink">${h('garden.linkCopy')}</button></div><p class="notice mt">${h('garden.invitePrivate', { name })}</p><details class="quiet mt"><summary>${h('garden.inviteTypedFor')}</summary>${codeBox(code)}</details><div class="row mt"><button type="button" class="btn ghost" id="gGiven">${h('garden.inviteDone')}</button></div>`;
    wireCode(code);
    $('#gLink').onclick = () => void copy(link);
    // Neither the name nor the category goes with it; closing the system's menu is not a failure.
    if (shares) $('#gShare').onclick = () => void navigator.share({ url: link }).catch(() => {});
    $('#gGiven').onclick = () => guest(g);
  });
function drawGuest(g: Garden, host: HTMLElement, u: GardenGuest, gen: number, partner: boolean): void {
  const name = u.name || '?',
    state = u.name ? h(`garden.guest_${u.state}`, { name }) : h('garden.guestLeft');
  host.innerHTML = `<h2>${h('garden.guest')}</h2><p class="mt">${state}</p><div class="row mt">${
    u.name && u.state !== 'ended' ? `<button type="button" class="btn ghost" id="gInviteAgain">${h('garden.inviteAgain')}</button>` : ''
  }<button type="button" class="btn ${u.state === 'ended' ? '' : 'ghost'}" id="gEnd">${h(u.state === 'ended' ? 'garden.endFinish' : 'garden.end')}</button></div><p class="hint">${h('garden.endHint')}</p><p class="hint" id="gEnding" aria-live="polite"></p>`;
  if ($('#gInviteAgain'))
    $('#gInviteAgain').onclick = async e => {
      const b = e.currentTarget as HTMLButtonElement,
        open = u.state === 'open';
      const yes = partner
        ? !open || confirm(tx('garden.inviteAgainAsk', { name }))
        : await sureOfOther(g, name, open ? `<p class="mt">${h('garden.inviteAgainAsk', { name })}</p>` : '');
      if (yes) void inviteNow(g, host, b, u.member, name, !partner);
    };
  $('#gEnd').onclick = e => {
    if (u.state !== 'ended' && !confirm(tx('garden.endAsk', { name }))) return;
    void attempt(e.currentTarget as HTMLButtonElement, async () => {
      try {
        await g.endAccess((n, total) => {
          if ($('#gEnding')) $('#gEnding').textContent = tx('garden.ending', { n, total });
        }, gen);
        toast(tx('garden.endDone'));
      } finally {
        if (host.isConnected) await guest(g);
      }
    });
  };
}
