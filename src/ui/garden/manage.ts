// What is done with an open garden: a menu, and a step for each thing (steps.ts). The passphrase, the recovery code, the devices
// and the backups are common to every locked category; each has the one person it is open to, its bin, and what makes it an
// ordinary one again. A guest finds only what is theirs.
import type { PartnerView } from '../../../shared/api.ts';
import { api } from '../api.ts';
import { $, $$, busy, copy, esc, oops, toast, val } from '../dom.ts';
import { h, tx, type MessageKey } from '../lang.ts';
import { fatal } from '../layout.ts';
import { known, navLinks } from '../session.ts';
import { longDate, today } from '../words.ts';
import { GARDEN, type GardenGuest, type GuestView, type Whom } from '../../../shared/garden.ts';
import { go, redraw } from '../nav.ts';
import { makeBackup, NotBackup, openBackupWith, restoreAll, whoReads } from './backup.ts';
import { sure, unlockCategory } from './convert.ts';
import { newCode } from './crypto.ts';
import { drawDevices, nameDevice, words } from './device.ts';
import { ask } from './passkey.ts';
import { inviteLink } from '../invite.ts';
import { toldOf } from './content.ts';
import { endAccess } from './talk-loss.ts';
import { qrPicture } from './qr.ts';
import { revealBox } from './reveal.ts';
import type { Shown } from './ring.ts';
import {
  changeGuestPassphrase,
  changeGuestWay,
  changeKeys,
  type GuestSecret,
  masterOf,
  openTheirs,
  readGardens,
  type Garden,
  type Secret,
  Unread,
  Untold,
  unsure,
  type Wire,
} from './vault.ts';
import { APART, askCode, askDoor, codeBox, newPass, newPassFields, passField, passForm, turnOff, wireCode } from './door.ts';
import { DELAYS, delay, setDelay, UNTIL_LEFT } from './lock.ts';
import { attempt, catOf, garden, mine, nameOf, opened, ring, said, whoOf } from './open.ts';
import {
  askPresent,
  at,
  card,
  type Choice,
  commit,
  drawStep,
  expired,
  focusIn,
  menu,
  page,
  stepOf,
  titled,
  tried,
  underWay,
} from './steps.ts';
import { seen, wire } from './wire.ts';

const button = (f: string): HTMLButtonElement => $<HTMLButtonElement>(`#${f} .btn`);
const submit = (id: string, fn: () => void): void => {
  $<HTMLFormElement>('#' + id).onsubmit = e => {
    e.preventDefault();
    fn();
  };
};
const soft = (text: string): string => `<p class="soft">${text}</p>`;
/** Draws the step again after something that took time, if it is still there. */
const again = (host: HTMLElement): void => {
  if (host.isConnected) void redraw();
};

// ---- Steps that the garden's page and a guest's have in common ----

const delayName = (m: number): string =>
  m === UNTIL_LEFT ? tx('garden.delayLeft') : m === 60 ? tx('garden.hour') : tx('garden.minutes', { n: m });
const delayHint = (): 'garden.delayLeftHint' | 'garden.delaySame' => (delay() === UNTIL_LEFT ? 'garden.delayLeftHint' : 'garden.delaySame');
const delayChoice = (): Choice => [at('delay'), h('garden.delay'), esc(delayName(delay()))];
function drawDelay(): void {
  page(
    h('garden.delay'),
    at(),
    card(
      `${soft(h('garden.delayHint'))}<label class="f" for="gDelay">${h('garden.delayAfter')}</label><select id="gDelay">${DELAYS.map(m => `<option value="${m}" ${m === delay() ? 'selected' : ''}>${esc(delayName(m))}</option>`).join('')}</select><p class="hint" id="gHidden" aria-live="polite">${h(delayHint())}</p>`,
    ),
  );
  $<HTMLSelectElement>('#gDelay').onchange = e => {
    setDelay(Number((e.target as HTMLSelectElement).value));
    $('#gHidden').textContent = tx(delayHint());
  };
}
/** The last step to a passphrase: a new one, typed twice, and nothing else to fill. */
function drawNew(o: {
  title?: string;
  who: string;
  of?: string;
  why?: string;
  label?: MessageKey;
  go: string;
  change: (w: Wire, next: string) => Promise<unknown>;
  done: MessageKey;
  lost?: MessageKey;
  unopened?: MessageKey;
}): void {
  page(
    o.title ?? h('garden.passNew'),
    at(),
    card(`${o.why ? soft(o.why) : ''}${passForm('gChange', newPassFields(o.label), o.go, { who: o.who })}`),
    { of: o.of, begun: true },
  );
  submit('gChange', () => {
    void commit($('#gChange'), button('gChange'), async w => o.change(w, newPass('gChange')), {
      done: o.done,
      lost: o.lost ?? 'garden.lostPass',
      unopened: o.unopened ?? 'garden.wrong',
    });
  });
}
/** The three steps of a device: those turned on, the passphrase, then the passkey and its name. */
const deviceSteps = (g: Garden, whose: string, alone: boolean, who: string, of: string, forgot: string): Record<string, () => void> => {
  const name = (have: string[]): void => {
    page(h('garden.deviceOpen'), at('device'), card('', '', 'gDevices'), { of, begun: true });
    nameDevice(g, whose, $('#gDevices'), have, () => location.replace(at('device')));
  };
  return {
    device: () => {
      page(h('garden.deviceOpen'), at(), card('', '', 'gDevices'), { of });
      void drawDevices(g, whose, $('#gDevices'), alone, at('device-add'));
    },
    ...(alone
      ? {}
      : {
          'device-add': () => {
            let have: string[] = [];
            // Before the device's own question: deriving the key takes longer than a click allows.
            askPresent(h('garden.deviceOpen'), {
              who,
              of,
              back: at('device'),
              forgot,
              check: async typed => (have = await g.holdKey(typed)),
              left: () => g.dropKey(),
              // The garden holds the key itself.
              keep: false,
              next: 'device-name',
              draw: () => name(have),
            });
          },
        }),
  };
};

// ---- For a guest: only what is theirs ----

/** `who`: whose garden it is. */
export function drawTheirKeys(g: Garden, who: string): void {
  if (stepOf() === 'delay') {
    drawDelay();
    return;
  }
  const title = tx('garden.of', { name: who });
  page(esc(title), '#g=' + g.id, '<p class="soft mt" id="gWait">…</p>');
  const wait = $('#gWait');
  void readGardens(wire).then(
    all => {
      if (!wait.isConnected) return;
      const v = all.others.find(o => o.id === g.id);
      if (v) theirSteps(g, v, title, !!all.mine);
      else fatal(tx('garden.gone'), navLinks(known()));
    },
    e => {
      if (wait.isConnected) wait.textContent = (e as Error).message;
    },
  );
}
/** `own`: there is a garden of mine, which could open this one too. */
function theirSteps(g: Garden, v: GuestView, title: string, own: boolean): void {
  const alone = !v.pass && !v.mine,
    of = esc(title),
    forgot = `<p class="hint">${h('garden.forgotGuest', { name: v.name })}</p>`,
    // Opened and read whole, which is what tells the right passphrase.
    check = async (typed: string): Promise<void> => (await openTheirs(wire, seen, await still(), typed)).close();
  /** As it is once something is confirmed: a new invitation may have taken the place of what opened it. */
  const still = async (): Promise<GuestView> => {
    const is = (await readGardens(wire)).others.find(o => o.id === g.id);
    if (!is || is.invite) throw new Error(tx('garden.gone'));
    return is;
  };
  /** Without a passphrase, the passkey opens it: the device asks. */
  const byKey = (): Promise<GuestSecret> =>
    words(
      ask(
        v.id,
        v.devices.map(d => d.id),
        true,
      ),
      true,
      true,
    );
  const drawMove = (present: () => Promise<GuestSecret>): void => {
    page(
      h('garden.move'),
      at(),
      card(
        `${soft(h('garden.moveHint'))}<form id="gMove"><div class="row mt"><button class="btn">${h('garden.moveGo')}</button></div></form>`,
      ),
      { of, begun: true },
    );
    submit('gMove', () => {
      const f = $('#gMove');
      // My own door comes over the page, whose fields are gone by then. Waiting for it does not keep this garden open.
      void busy(button('gMove'), async () => {
        if (!(await askDoor()) || !f.isConnected) return;
        const mineNow = mine();
        if (!mineNow) return;
        await commit(
          f,
          null,
          async w => {
            const now = await present(),
              next = await changeGuestWay(w, seen, await still(), now, { mine: mineNow }).catch(read);
            if (mine() !== mineNow) next?.close();
            else if (next) await opened(next, v.name);
          },
          { done: 'garden.moved', lost: 'garden.lostWayMaybe', unopened: alone ? 'garden.deviceNotOnly' : 'garden.wrong' },
        );
      }).then(() => focusIn(f));
    });
  };
  drawStep({
    '': () =>
      page(
        of,
        '#g=' + g.id,
        `${v.mine ? card(`<p class="soft mt">${h('garden.opensMine')}</p>`, h('garden.opens')) : ''}${menu(
          [
            ...(v.mine
              ? []
              : ([
                  [at('device'), h('garden.deviceOpen'), h('garden.menuDevice')],
                  [at('pass'), h('garden.pass'), h(alone ? 'garden.menuPassAdd' : 'garden.menuPass')],
                  ...(own ? [[at('move'), h('garden.move'), h('garden.menuMove')]] : []),
                ] as Choice[])),
            delayChoice(),
          ],
          h('garden.manage'),
        )}`,
      ),
    ...(v.mine
      ? {}
      : {
          ...deviceSteps(g, v.name, alone, title, of, forgot),
          pass: () =>
            alone
              ? drawNew({
                  title: h('garden.pass'),
                  who: title,
                  of,
                  why: h('garden.passAddHint'),
                  label: 'garden.passYours',
                  go: h('garden.passAdd'),
                  change: async (w, passphrase) => {
                    const now = await byKey();
                    (await changeGuestWay(w, seen, await still(), now, { passphrase }).catch(read))?.close();
                  },
                  done: 'garden.passAdded',
                  lost: 'garden.lostWayMaybe',
                  unopened: 'garden.deviceNotOnly',
                })
              : askPresent(h('garden.passChange'), {
                  who: title,
                  of,
                  forgot,
                  check,
                  next: 'pass-new',
                  draw: now =>
                    drawNew({
                      who: title,
                      of,
                      go: h('garden.passChange'),
                      change: async (w, next) => {
                        const typed = now();
                        (await changeGuestPassphrase(w, seen, await still(), typed, next).catch(read))?.close();
                      },
                      done: 'garden.passChanged',
                    }),
                }),
          ...(own
            ? {
                move: () =>
                  alone
                    ? drawMove(byKey)
                    : askPresent(h('garden.move'), {
                        who: title,
                        of,
                        why: h('garden.moveHint'),
                        forgot,
                        check,
                        next: 'move-mine',
                        draw: now => drawMove(async () => ({ passphrase: now() })),
                      }),
              }
            : {}),
        }),
  });
}

/** Changed, and only not read again: nothing is left to do. */
const read = (e: unknown): null => {
  if (e instanceof Unread) return null;
  throw e;
};

// ---- One locked category: whom it is open to, its bin, and what makes it an ordinary one again ----

const line = (name: string, more: string, action: string): string =>
  `<div class="row between bin"><span><b>${esc(name)}</b><small class="soft">${more}</small></span>${action}</div>`;
const guestChoice = (g: Garden): Choice => [
  at('guest'),
  h('garden.guest'),
  whoOf(g) ? h('garden.guest_open', { name: whoOf(g) }) : h('garden.menuGuest'),
];
const binChoice = (): Choice => [at('bin'), h('garden.menuBin'), h('garden.menuBinHint')];
const unlockChoice = (): Choice => [at('unlock'), h('cat.unlock'), h('cat.unlockHint')];
/** What undoes something, apart from the rest. */
const apart = (choices: Choice[]): string => `<h2 class="mt2">${h('garden.menuApart')}</h2>${menu(choices, h('garden.menuApart'))}`;
/** Its deleted entries. */
const entries = (g: Garden): string => {
  const bin = [...g.bin.values()];
  return card(
    `<p class="soft mt">${h('settings.binHint', { days: GARDEN.binDays })}</p>${bin.length ? bin.map(e => line(e.content.title, h('settings.deletedOn', { when: longDate(e.deleted!) }), `<button type="button" class="btn ghost sm" data-restore="${esc(e.id)}">${h('settings.restore')}</button>`)).join('') : `<p>${h('settings.binEmpty')}</p>`}`,
    h('garden.bin'),
  );
};
function wireEntries(g: Garden): void {
  for (const b of $$<HTMLButtonElement>('[data-restore]'))
    b.onclick = () =>
      attempt(b, async () => {
        try {
          await g.restore(b.dataset.restore!);
        } finally {
          again(b);
        }
        toast(tx('garden.back2'));
      });
}
/** `of`: its name, when it is one of several. */
const stepsOf = (g: Garden, of: string): Record<string, () => void> => ({
  guest: () => {
    page(h('garden.guest'), at(), card('', '', 'gGuest'), { of });
    void guest(g);
  },
  unlock: () => {
    page(
      h('cat.unlock'),
      at(),
      card(`${soft(h('cat.unlockHint'))}<button type="button" class="btn ghost mt" id="gUnlock">${h('cat.unlock')}</button>`),
      { of },
    );
    $('#gUnlock').onclick = () => void unlockCategory(g).catch(oops);
  },
});
/** One of several. */
export function drawCategory(g: Garden): void {
  const of = esc(nameOf(g)),
    root = g === ring()!.root;
  drawStep({
    '': () =>
      page(
        of,
        '#c=' + encodeURIComponent(catOf(g)),
        `${menu([guestChoice(g), binChoice(), ['#garden', h('garden.title'), h('garden.common')]], h('garden.manage'))}${apart([
          unlockChoice(),
          ...(root ? [] : ([[at('drop'), h('form.delete'), h('cat.dropHint', { days: GARDEN.binDays })]] as Choice[])),
        ])}`,
      ),
    ...stepsOf(g, of),
    bin: () => {
      page(h('garden.menuBin'), at(), entries(g), { of });
      wireEntries(g);
    },
    ...(root
      ? {}
      : {
          drop: () => {
            page(
              h('form.delete'),
              at(),
              card(
                `${soft(h('cat.dropHint', { days: GARDEN.binDays }))}<button type="button" class="btn ghost mt" id="gDrop">${h('form.delete')}</button>`,
              ),
              { of },
            );
            $('#gDrop').onclick = e => {
              if (!confirm(tx('cat.dropAsk', { name: nameOf(g), n: g.entries.size, days: GARDEN.binDays }))) return;
              void attempt(e.currentTarget as HTMLButtonElement, async () => {
                await ring()!.drop(g);
                go('');
                toast(tx('cat.removed'));
              });
            };
          },
        }),
  });
}

// ---- The garden's own page: what its locked categories have in common, and all of the only one ----

export function drawManage(): void {
  const { g } = garden()!,
    all = ring()!,
    [only] = all.others.length ? [] : all.all,
    who = tx('garden.keyMine'),
    // Without closing anything, and without losing anything: the recovery code is asked instead.
    forgot = `<p class="mt"><a href="${at('forgot')}">${h('garden.forgot')}</a></p>`,
    check = (typed: string): Promise<void> => opens(g, { passphrase: typed });
  drawStep({
    '': () =>
      page(
        h('garden.title'),
        only ? '#c=' + encodeURIComponent(catOf(only)) : '#',
        `${
          all.others.length
            ? `<h2 class="mt">${h('garden.list')}</h2><p class="soft mt">${h('garden.listHint')}</p>${menu(
                all.all.map(x => [
                  '#garden=' + encodeURIComponent(catOf(x)),
                  esc(nameOf(x)),
                  whoOf(x) && h('garden.guest_open', { name: whoOf(x) }),
                ]),
                h('garden.list'),
              )}<h2 class="mt2">${h('garden.menuAll')}</h2>`
            : ''
        }${menu(
          [
            ...(only ? [guestChoice(only)] : []),
            [at('device'), h('garden.deviceOpen'), h('garden.menuDevice')],
            delayChoice(),
            [at('pass'), h('garden.pass'), h('garden.menuPass')],
            [at('code'), h('garden.code'), h('garden.menuCode')],
            [at('backup'), h('garden.backup'), h('garden.menuBackup')],
            ...(only || all.off.length ? [binChoice()] : []),
          ],
          h(all.others.length ? 'garden.menuAll' : 'garden.manage'),
        )}${apart([...(only ? [unlockChoice()] : []), [at('off'), h('garden.off'), h('garden.offHint', { days: GARDEN.binDays })]])}`,
      ),
    ...(only ? stepsOf(only, '') : {}),
    ...deviceSteps(g, '', false, who, '', forgot),
    delay: drawDelay,
    pass: () =>
      askPresent(h('garden.passChange'), {
        who,
        forgot,
        check,
        next: 'pass-new',
        draw: now =>
          drawNew({
            who,
            go: h('garden.passChange'),
            change: (w, passphrase) => changeKeys(w, g.id, { passphrase: now() }, { passphrase }),
            done: 'garden.passChanged',
          }),
      }),
    forgot: () => drawForgot(g, who),
    code: () =>
      askPresent(h('garden.codeNew'), {
        who,
        why: h('garden.codeNewHint'),
        forgot,
        check,
        next: 'code-new',
        draw: now => {
          page(h('garden.code'), at(), card('', '', 'gCodeCard'), { begun: true });
          const code = newCode();
          askCode(
            $('#gCodeCard'),
            code,
            'garden.codeUse',
            () =>
              commit($('#gCheck'), null, w => changeKeys(w, g.id, { passphrase: now() }, { code }), {
                done: 'garden.codeChanged',
                lost: 'garden.lostCode',
                unopened: 'garden.wrong',
              }),
            true,
          );
          titled($('#gCheck'));
        },
      }),
    backup: drawBackup,
    restore: drawRestore,
    ...(only || all.off.length ? { bin: () => drawBin(only) } : {}),
    off: () => {
      page(
        h('garden.off'),
        at(),
        card(
          `${soft(h('garden.offHint', { days: GARDEN.binDays }))}<button type="button" class="btn ghost mt" id="gOff">${h('garden.off')}</button>`,
        ),
      );
      $('#gOff').onclick = e => turnOff(e.currentTarget as HTMLButtonElement, g.id);
    },
  });
}
/** Says no here and now when the passphrase, or the recovery code, is not the garden's. */
async function opens(g: Garden, s: Secret): Promise<void> {
  const { mine } = await readGardens(wire);
  if (mine?.id !== g.id) throw new Error(tx('garden.gone'));
  (await masterOf(mine, s)).fill(0);
}
/** The passphrase is forgotten: the recovery code, alone, then a new one. */
function drawForgot(g: Garden, who: string): void {
  page(
    h('garden.forgot'),
    at(),
    card(
      `<p>${h('garden.forgotCode')}</p><form id="gCodeForm"><label class="f" for="gCode">${h('garden.code')}</label><input type="text" id="gCode" ${APART} required autocapitalize="characters" spellcheck="false"><div class="row mt"><button class="btn">${h('garden.next')}</button></div></form>`,
    ),
    { begun: true },
  );
  tried(
    'gCodeForm',
    'gCode',
    {
      check: code => opens(g, { code }),
      next: 'forgot-new',
      draw: code =>
        drawNew({
          who,
          go: h('garden.passChange'),
          change: (w, passphrase) => changeKeys(w, g.id, { code: code() }, { passphrase }),
          done: 'garden.passChanged',
          unopened: 'garden.wrongCode',
        }),
    },
    'garden.wrongCode',
  );
}
/** `only`: the only category, whose entries are here too. */
function drawBin(only?: Garden): void {
  const all = ring()!;
  page(
    h('garden.menuBin'),
    at(),
    `${
      all.off.length
        ? card(
            all.off
              .map(o =>
                line(
                  o.name ?? tx('garden.title'),
                  h('settings.deletedOn', { when: longDate(o.deleted) }),
                  `<button type="button" class="btn ghost sm" data-take="${esc(o.id)}">${h('settings.restore')}</button>`,
                ),
              )
              .join(''),
            h('garden.list'),
          )
        : ''
    }${only ? entries(only) : ''}`,
  );
  if (only) wireEntries(only);
  for (const b of $$<HTMLButtonElement>('[data-take]'))
    b.onclick = () =>
      attempt(b, async () => {
        await all.take(b.dataset.take!);
        again(b);
        toast(tx('garden.back2'));
      });
}
function drawBackup(): void {
  const all = ring()!;
  page(
    h('garden.backup'),
    at(),
    `${card(`${soft(h('garden.backupHint'))}<button type="button" class="btn mt" id="gBackup">${h('settings.download')}</button>`)}${menu([[at('restore'), h('garden.restore'), h('garden.restoreHint')]], h('garden.restore'))}`,
  );
  $('#gBackup').onclick = e =>
    attempt(e.currentTarget as HTMLButtonElement, async () => {
      const a = document.createElement('a'),
        file = await makeBackup(all, (await readGardens(wire)).mine);
      for (const g of all.every) await g.loadTalk();
      a.href = URL.createObjectURL(file);
      // Said, never left out in silence.
      const mute = all.every.reduce((n, g) => n + [...g.entries.keys()].reduce((m, id) => m + g.talkOf(id).mute.length, 0), 0),
        without = [all.broken && tx('garden.backupWithout', { n: all.broken }), mute && tx('garden.backupMute', { n: mute })].filter(
          Boolean,
        );
      if (without.length) toast(without.join(' '), 10_000, true);
      a.download = `pissenlit-${today()}.bin`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    });
}
function drawRestore(): void {
  const all = ring()!,
    { g } = garden()!;
  // The secret of that file, of the day it was made: a password manager is not asked for today's.
  page(
    h('garden.restore'),
    at('backup'),
    card(
      `${soft(h('garden.restoreHint'))}<form id="gRestore"><label class="f" for="gCopyFile">${h('garden.restoreFile')}</label><input type="file" id="gCopyFile" required>${passField('gSecret', 'garden.restoreSecret', 'apart')}<p class="hint">${h('garden.restoreWhich')}</p>${revealBox()}<div class="row mt"><button class="btn">${h('garden.restoreGo')}</button></div></form><p class="hint" id="gProgress" aria-live="polite"></p>`,
    ),
    { begun: true },
  );
  submit('gRestore', () => {
    if (expired()) return;
    const f = $('#gRestore'),
      u = underWay();
    if (u) u.going = true;
    void attempt(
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
        if (mine() !== g) return;
        // Someone reads, or will, where its messages come back: they may be of a time before them.
        const who = await whoReads(all, b).catch(e => {
          throw said(e, 'garden.closed');
        });
        if (mine() !== g) return;
        const talk = !who || confirm(tx('garden.restoreTalk', { name: who }));
        // From here on, some of it may be back.
        if (u) u.says = tx('garden.midRestore');
        const r = await restoreAll(all, b, say, talk).catch(e => {
          // Closed meanwhile: the door says that it may not be whole. Else, it is not about the secret of the copy.
          if (mine() === g) throw said(e, 'garden.closed');
        });
        if (!r || mine() !== g) return;
        const what =
          tx('garden.restored', { added: r.added, kept: r.kept }) +
          (r.damaged ? ' ' + tx('garden.restoredBad', { n: r.damaged }) : '') +
          (r.unsaid ? ' ' + tx('garden.restoredTalk', { n: r.unsaid }) : '') +
          (r.unreacted ? ' ' + tx('garden.restoredReact', { n: r.unreacted }) : '');
        // Said by the door too, should the garden close as soon as this ends.
        if (u) u.says = what;
        if (f.isConnected) location.replace(at());
        toast(what, 8000, !!(r.damaged || r.unsaid || r.unreacted));
      },
      'garden.wrongCopy',
    ).then(() => {
      if (u) u.going = false;
    });
  });
}

// ---- The one person a locked category is open to ----

/** My partner is offered by name; anyone else by an address, on purpose. */
async function guest(g: Garden): Promise<void> {
  const host = $('#gGuest');
  host.innerHTML = '<p class="soft">…</p>';
  let v: { guest: GardenGuest | null; gen: number } | undefined, partners: PartnerView[];
  try {
    const { root } = ring()!;
    [v, partners] = await Promise.all([
      root.rings().then(x => (g === root ? x : x.others.find(o => o.id === g.id))),
      // Each time: it may have changed.
      api<PartnerView[]>('GET', '/partners'),
    ]);
    // Invited from another device: their name is read with the rest.
    if (v?.guest?.byMail && ring()?.nameOf(g.id, v.guest, v.gen) === '?') {
      const all = ring()!;
      await all.read();
      v = { guest: all.guests.get(g.id) ?? null, gen: all.genOf(g.id) ?? v.gen };
    }
  } catch (e) {
    if (host.isConnected) $('p', host).textContent = (e as Error).message;
    return;
  }
  // For the question before someone is invited; asked again then.
  if (v && !v.guest) await g.loadTalk().catch(() => {});
  if (!host.isConnected || !v) return;
  const u = v.guest,
    ids = partners.flatMap(p => p.ids);
  ring()?.setGuest(g.id, u, v.gen);
  if (u) return drawGuest(g, host, u, v.gen, ids.includes(u.member));
  const seen: Shown = { gen: v.gen, name: ring()?.named(g) ?? null, alone: true };
  host.innerHTML = `<p class="soft">${h('garden.guestHint')}</p>${partners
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
      if (confirm(`${tx('garden.inviteAsk', { name, category: nameOf(g) })}\n\n${alsoRead(g)}${tx('garden.lastsGroup')}`))
        void inviteNow(g, host, seen, b, { member: ids[0] }, name);
    };
  submit('gInvite', () => {
    const email = val('#gMail').trim().toLowerCase(),
      name = val('#gCall').trim() || email;
    void sure(
      tx('garden.mailCheck'),
      `<p class="gcode">${esc(email)}</p><p class="mt">${h('garden.mailAsk', { category: nameOf(g) })}</p><p class="mt">${esc(alsoRead(g))}${h('garden.lastsEnd')}</p><p class="hint">${h('garden.mailYou', { name: known()?.name ?? '' })}</p>`,
      'garden.invite',
      true,
    ).then(yes => {
      if (yes && host.isConnected) void inviteNow(g, host, seen, button('gInvite'), { email }, name, true);
    });
  });
}
/** Neither the name nor the category goes with the link; nor does it go by our server, which could then open the garden. */
const message = (email?: string): string =>
  `${tx('garden.sendText', { days: GARDEN.inviteDays })}${email ? ` ${tx('garden.sendAs', { email })}` : ''}`;
/** How many of its dreams show how likely they are, and how many messages there are, said before someone is invited. Plain text. */
const alsoRead = (g: Garden): string => {
  const n = [...g.entries.values()].filter(e => toldOf(e.content)).length;
  return (n ? tx('odds.someSeen', { n }) + ' ' : '') + (g.hasTalk ? there(g) + ' ' : '');
};
/** What was said there, that whoever comes will read; plain text, empty when only what is no longer shown is left. */
const there = (g: Garden): string =>
  [g.talkCount && tx('garden.talkInvite', { n: g.talkCount }), g.reactCount && tx('garden.reactInvite', { n: g.reactCount })]
    .filter(Boolean)
    .join(' ');
/** `name`: what I call them; kept, encrypted, for someone invited by an address. `seen`: what the page showed when it was pressed. */
const inviteNow = (
  g: Garden,
  host: HTMLElement,
  seen: Shown,
  b: HTMLButtonElement,
  who: Whom,
  name: string,
  byMail = false,
  u: GardenGuest | null = null,
): Promise<void> =>
  attempt(b, async () => {
    const email = 'email' in who ? who.email : undefined,
      all = ring()!,
      was = seen.name,
      // Said in the question before this one; or they read all of it already.
      told = u && u.state === 'open' ? true : !u && g.hasTalk;
    /** Someone else may be there since: the page says who. */
    const over = async (e: unknown): Promise<never> => {
      if (['garden.changed', 'garden.guestTaken'].includes((e as { code?: string }).code ?? '') && host.isConnected)
        await guest(g).catch(() => {});
      throw e;
    };
    if (email) {
      await all.call(g, name, seen).catch(over);
      seen.name = name;
    }
    const now: GardenGuest | null = email
      ? { member: '', byMail: true, name: '', state: 'invited' }
      : 'member' in who
        ? { member: who.member, byMail: false, name, state: 'invited' }
        : u && { ...u, state: 'invited' };
    const code = await all
      .changing(g, now, () =>
        g.invite(who, told, seen.gen).catch(e => {
          if (!(e instanceof Untold)) throw e;
          // None were known when the question was asked.
          if (there(g) && !confirm(`${there(g)}\n\n${tx('garden.talkInviteAsk')}`)) throw e;
          return g.invite(who, true, seen.gen);
        }),
      )
      .catch(async e => {
        // Only what was written here: whoever took that place meanwhile keeps their name.
        if (email && (!unsure(e) || e instanceof Untold))
          await all.call(g, was, { gen: seen.gen, name }).then(
            () => (seen.name = was),
            () => {},
          );
        if (!(e instanceof Untold)) return over(e);
        return null;
      });
    if (!host.isConnected) return;
    if (!code) return guest(g);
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
      byMail
        ? ''
        : `<details class="quiet mt"><summary>${h('garden.inviteTypedFor')}</summary>${codeBox(code)}<p class="hint" id="gWhere">${h('garden.inviteTypedWhere', { shared: tx('nav.shared'), see: tx('garden.invitation'), typed: tx('garden.inviteTyped') })}</p></details>`
    }<div class="row mt"><button type="button" class="btn ghost" id="gGiven">${h('garden.inviteDone')}</button></div>`;
    if (!byMail) wireCode(code);
    $('#gLink').onclick = () => void copy(link);
    // Closing the system's menu is not a failure.
    if (shares) $('#gShare').onclick = () => void navigator.share({ text: words, url: link }).catch(() => {});
    $('#gGiven').onclick = () => guest(g);
  });
function drawGuest(g: Garden, host: HTMLElement, u: GardenGuest, gen: number, partner: boolean): void {
  const { byMail, state } = u,
    name = ring()!.nameOf(g.id, u, gen) || '?',
    called = ring()!.named(g),
    there = byMail || !!u.name,
    waits = state === 'invited' || state === 'expired',
    // Its address is erased: another one is typed again, for a new key.
    lost = byMail && state === 'expired';
  host.innerHTML = `<p>${there ? h(`garden.guest_${state}`, { name }) : h('garden.guestLeft')}${lost ? ` ${h('garden.mailGone')}` : ''}</p>${
    there && !lost && state !== 'ended' ? `<p class="hint">${h(byMail ? 'garden.lastsEnd' : 'garden.lastsGroup')}</p>` : ''
  }<div class="row mt">${
    there && !lost && state !== 'ended'
      ? `<button type="button" class="btn ghost" id="gInviteAgain">${h('garden.inviteAgain')}</button>`
      : ''
  }<button type="button" class="btn ${state === 'ended' ? '' : 'ghost'}" id="gEnd">${h(state === 'ended' ? 'garden.endFinish' : waits ? 'garden.withdraw' : 'garden.end')}</button></div><p class="hint">${h('garden.endHint')}</p>${
    there && !lost && state !== 'ended'
      ? `<label class="chk mt"><input type="checkbox" id="gRanks" ${g.about.ranks ? 'checked' : ''}><span>${h('garden.ranks', { name })}<small>${h('garden.ranksHint')}</small></span></label>`
      : ''
  }<p class="hint" id="gEnding" aria-live="polite"></p>`;
  if ($('#gInviteAgain'))
    $('#gInviteAgain').onclick = e => {
      if (state === 'open' && !confirm(tx('garden.inviteAgainAsk', { name }))) return;
      void inviteNow(
        g,
        host,
        { gen, name: called },
        e.currentTarget as HTMLButtonElement,
        partner ? { member: u.member } : { again: true },
        name,
        byMail,
        u,
      );
    };
  const ranks = $<HTMLInputElement>('#gRanks');
  if (ranks)
    ranks.onchange = () => {
      const to = ranks.checked ? 'shown' : null;
      ranks.disabled = true;
      void attempt(null, async () => {
        try {
          // For this person: if the key changed since, it is someone else's.
          await g.describe({ ranks: to }, gen);
        } catch (e) {
          if (host.isConnected) await guest(g).catch(() => {});
          throw e;
        } finally {
          ranks.checked = !!g.about.ranks;
          ranks.disabled = false;
          if (ranks.isConnected && document.activeElement === document.body) ranks.focus();
        }
      });
    };
  $('#gEnd').onclick = e => {
    if (state === 'open' && !confirm(tx('garden.endAsk', { name }))) return;
    if (ranks) ranks.disabled = true;
    void attempt(e.currentTarget as HTMLButtonElement, async () => {
      try {
        await ring()!.changing(g, null, () =>
          endAccess(
            g,
            (n, total) => {
              if ($('#gEnding')) $('#gEnding').textContent = tx('garden.ending', { n, total });
            },
            gen,
          ),
        );
        // Nobody to recognise any more, unless it was over already on another device, and someone else came since.
        await ring()
          ?.call(g, null, { gen: gen + 1, name: called, alone: true })
          .catch(() => {});
        toast(tx('garden.endDone'));
      } finally {
        if (host.isConnected) await guest(g);
      }
    });
  };
}
