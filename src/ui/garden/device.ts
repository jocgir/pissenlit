// The garden by Face ID, Touch ID or a fingerprint, on the page: the button that opens it, and the devices turned on.
import { $, $$, esc, toast, val } from '../dom.ts';
import { h, tx } from '../lang.ts';
import { longDate } from '../words.ts';
import { GARDEN, type DeviceSlot } from '../../../shared/garden.ts';
import { known } from '../session.ts';
import {
  Aborted,
  Already,
  ask,
  datedName,
  keyFirst,
  keyName,
  type Last,
  lastTime,
  madeHere,
  make,
  NoPrf,
  NotGiven,
  possible,
  rename,
  setLast,
} from './passkey.ts';
import { random, Unopened, type Bytes } from './crypto.ts';
import { unsure, type DeviceSecret, type Garden } from './vault.ts';
import { attempt, closedHere } from './open.ts';
import { expired, focusIn, titled, toldAtDoor, underWay } from './steps.ts';

/** The site of the passkey that signs in to the account (descaps-common's rp.id): what tells it from the garden's, whatever their names. */
const ACCOUNT_SITE = 'descaps.ca';
/** Refused once a passkey was made: it stays on the device, where only the person can erase it. */
class Left extends Error {
  why: unknown;
  constructor(why: unknown) {
    super('left');
    this.why = why;
  }
}
/** One that opens nothing: named, and not said to be erased, which could cost another one. */
const left = (): string => tx('garden.deviceLeft', { key: keyName() });
/** What the passkey refused, in words. */
const said = (e: unknown, opening = false, alone = false): unknown => {
  if (e instanceof NoPrf) return new Error(e.made ? `${tx('garden.deviceNoPrfMade')} ${left()}` : tx('garden.deviceNoPrf'));
  if (e instanceof Left) return new Error(`${e.why instanceof Unopened ? tx('garden.deviceNotMade') : (e.why as Error).message} ${left()}`);
  if (e instanceof Already) return new Error(tx('garden.deviceAlready'));
  if (e instanceof NotGiven) return new Error(tx(opening ? (alone ? 'garden.deviceNotOnly' : 'garden.deviceNot') : 'garden.deviceNotMade'));
  return e;
};
export const words = <T>(p: Promise<T>, opening = false, alone = false): Promise<T> =>
  p.catch(e => {
    throw said(e, opening, alone);
  });

/** Keeps how it goes for the account that asks now: an answer that comes once it is signed out says nothing to the next one. */
const keeper = (): ((l: Last) => void) => {
  const who = known()?.email;
  return l => {
    const s = known();
    if (s?.signedIn && s.email === who) setLast(l);
  };
};
/** Whether the page stays on screen from now until this is called: a locked screen or another app ends a question by itself. */
const staysSeen = (): (() => boolean) => {
  let yes = !document.hidden;
  const gone = (): void => {
    yes = false;
  };
  document.addEventListener('visibilitychange', gone);
  return () => {
    document.removeEventListener('visibilitychange', gone);
    return yes;
  };
};

/** Said before one is made: which one it is, and that the account's own stays. */
export const beforeKey = (name: string): string => `<p class="notice mt">${h('garden.deviceKey', { key: name })}</p>`;

/** A passkey was made, then refused. Without an answer from the server, it may well be there. */
export const leftOver = (e: unknown): Error =>
  unsure(e) && !(e instanceof Unopened)
    ? new Error(`${(e as Error).message} ${tx('garden.deviceMaybe', { key: keyName() })}`)
    : new Left(e);
/**
 * Makes a passkey, and asks it for its secret when it does not give it at once. Null when the browser wants another click for
 * that: `again` shows a button for it, which calls what it is given.
 */
export async function newPasskey(
  garden: string,
  who: Bytes,
  title: string,
  have: string[],
  again: (second: () => Promise<DeviceSecret>) => void,
): Promise<DeviceSecret | null> {
  const keepLast = keeper(),
    { prf, ...made } = await make(garden, who, title, have);
  if (prf) {
    keepLast('yes');
    return { ...made, prf };
  }
  const second = async (): Promise<DeviceSecret> => {
    const s = await ask(garden, [made.device], true).catch(e => {
      throw e instanceof NoPrf ? new NoPrf(true) : e;
    });
    keepLast('yes');
    return s;
  };
  try {
    return await second();
  } catch (e) {
    if (!(e instanceof NotGiven)) throw e;
    again(second);
    return null;
  }
}

/** Why the passkey comes second here: nothing while it is not known. */
const whyNot = (): string => {
  const l = lastTime();
  return l === 'cannot' || l === 'no' ? `<p class="hint">${h(l === 'cannot' ? 'garden.deviceWhyPrf' : 'garden.deviceWhyNot')}</p>` : '';
};
/**
 * The form of a passphrase, with the button of the passkeys when some device is turned on: above it where the passkey comes
 * first (`keyFirst`), else a link under it (`data-quiet`), after why. `alone`: there is no passphrase, and no `form`.
 */
export function withKey(devices: DeviceSlot[], form: string, alone = false): string {
  if (!devices.length) return form;
  const quiet = !alone && !keyFirst(),
    box = `<div id="gKeyBox" ${quiet ? 'data-quiet' : ''} hidden><button type="button" class="${quiet ? 'link' : 'btn'}" id="gKey">${h('garden.deviceOpen')}</button>${alone || quiet ? '' : `<p class="soft mt">${h('garden.deviceOr')}</p>`}</div>`,
    why = alone ? '' : `<div id="gKeyWhy" role="status" ${quiet ? 'hidden' : ''}>${quiet ? whyNot() : ''}</div>`;
  return quiet ? form + why + box : box + form + why;
}
/** To the passphrase, unless one is at work in its form already. */
const toPass = (): void => {
  if (!document.activeElement?.closest('#gOpen')) $('#gPass')?.focus();
};
/**
 * `open` gives what comes once it is open. `self`: the device may be asked without a touch on the button, right after one that
 * led here; `whose` garden, for a guest.
 */
export async function wireDevice(
  garden: string,
  devices: DeviceSlot[],
  open: (s: DeviceSecret) => Promise<() => Promise<void>>,
  { alone = false, self = true, whose = '' } = {},
): Promise<void> {
  const box = $('#gKeyBox');
  if (!box) return;
  const here = location.hash,
    keepLast = keeper(),
    key = $<HTMLButtonElement>('#gKey'),
    first = !('quiet' in box.dataset);
  /**
   * It did not open: the passphrase comes first from now on, on this very page too. Only the button moves, never the form, so
   * that what is typed there stays. `told`: a message says what happened, and why is not read aloud on top of it.
   */
  const second = (last: Last, told: boolean): void => {
    // An only way in is never second, and what it gives says nothing of the others.
    if (alone || !box.isConnected || location.hash !== here) return;
    keepLast(last);
    const why = $('#gKeyWhy');
    if (!('quiet' in box.dataset)) {
      box.dataset.quiet = '';
      key.className = 'link';
      $('p', box).remove();
      why.after(box);
    }
    // A dialog covers the page's messages.
    why.setAttribute('aria-live', told && !box.closest('dialog') ? 'off' : 'polite');
    why.innerHTML = whyNot();
    toPass();
  };
  /** `asked`: by the button. By itself, a refusal is no error: the form says it. */
  const go = (asked: boolean): Promise<void> =>
    attempt(
      key,
      async () => {
        const seen = staysSeen();
        const s = await ask(
          garden,
          devices.map(d => d.id),
        ).catch(e => {
          const stayed = seen();
          if (e instanceof Aborted) return;
          // Anything else says nothing of the passkey, nor does a refusal that nobody made.
          if (e instanceof NoPrf) second('cannot', asked);
          else if (e instanceof NotGiven && stayed) second('no', asked);
          if (asked) throw said(e, true, alone);
        });
        seen();
        if (!s) return;
        try {
          const enter = await open(s).catch(e => {
            // Its secret opens nothing: turned off elsewhere, or not the same on each device. To ask again would not help.
            if (e instanceof Unopened) second('no', true);
            throw e;
          });
          keepLast('yes');
          await enter();
          // It opened: it is the garden's, whatever name it was made under.
          const slot = devices.length > 1 && devices.find(d => d.id === s.device),
            called = keyName(whose);
          void rename(s, slot ? datedName(called, new Date(slot.created)) : called);
        } finally {
          s.prf.fill(0);
        }
      },
      alone ? 'garden.deviceNotOnly' : 'garden.deviceGone',
    );
  key.onclick = () => void go(true);
  const can = await possible();
  box.hidden = !can;
  if (!box.isConnected || location.hash !== here) return;
  if (!alone) {
    if (can) $('#gKeyWhy').hidden = false;
    // Without the button, the passphrase is the only way.
    else toPass();
  }
  // Straight from a touch on the garden's tile: the device asks at once. Not after closing it, which would open it again.
  if (first && self && can && !closedHere() && navigator.userActivation?.isActive) void go(false);
}

/**
 * The passkeys that open an open garden, on their own page; `whose`, for a guest. `add`: the address of what turns on one more.
 * `alone`: nothing else opens it, so that a passphrase comes first, and the last one is not taken out lightly.
 */
export async function drawDevices(g: Garden, whose: string, host: HTMLElement, alone: boolean, add: string): Promise<void> {
  // What they were called before.
  const old = whose ? tx('garden.of', { name: whose }) : tx('garden.keyMine');
  const head = `<p class="soft">${h(g.owner ? 'garden.deviceHint' : alone ? 'garden.deviceHintOnly' : 'garden.deviceHintGuest')}</p>`;
  host.innerHTML = `${head}<p class="soft mt">…</p>`;
  let devices: Awaited<ReturnType<Garden['devices']>>, can: boolean;
  try {
    [devices, can] = await Promise.all([g.devices(), possible()]);
  } catch (e) {
    if (host.isConnected) host.innerHTML = `${head}<p class="mt">${esc((e as Error).message)}</p>`;
    return;
  }
  if (!host.isConnected) return;
  const again = (): Promise<void> => drawDevices(g, whose, host, alone, add);
  host.innerHTML = `${head}${devices
    .map(
      d =>
        `<div class="row between bin"><span><b>${d.name === null ? h('garden.deviceNoName') : esc(d.name)}</b><small class="soft">${h('garden.deviceSince', { when: longDate(d.created) })}</small>${d.synced ? `<small class="soft">${h('garden.deviceSynced')}</small>` : ''}</span><button type="button" class="btn ghost sm" data-device="${esc(d.id)}">${h('garden.deviceRemove')}</button></div>`,
    )
    .join(
      '',
    )}${devices.length ? `<p class="hint">${alone ? '' : h(g.owner ? 'garden.deviceStay' : 'garden.deviceStayGuest') + ' '}${h('garden.deviceLost')}</p>` : ''}${
    alone
      ? `<p class="hint">${h('garden.deviceNeedsPass')}</p>`
      : can && devices.length >= GARDEN.devices
        ? `<p class="mt">${h('garden.devicesMax', { max: GARDEN.devices })}</p>`
        : can
          ? `<p class="notice mt">${h('garden.deviceWarn')} ${h('garden.deviceOthers')}</p><div class="row mt"><a class="btn" id="gDeviceAdd" href="${esc(add)}">${h('garden.deviceGo')}</a></div>`
          : `<p class="mt">${h('garden.deviceNone')}</p>`
  }${
    devices.length
      ? `<details class="quiet mt" id="gKeyHelp"><summary>${h('garden.keyHelp')}</summary><p class="mt">${h('garden.keyHelpSites', { key: keyName(), old, garden: location.hostname, account: ACCOUNT_SITE })}</p><p class="mt">${h('garden.keyHelpRename', { garden: location.hostname })}</p></details>`
      : ''
  }<p class="hint">${h('garden.deviceAccount')} <a href="#account">${h('nav.account')}</a></p>`;
  for (const b of $$<HTMLButtonElement>('[data-device]', host))
    b.onclick = () => {
      const d = devices.find(x => x.id === b.dataset.device)!;
      const last = alone && devices.length === 1 ? ' ' + tx('garden.deviceLast') : '';
      if (!confirm(tx('garden.deviceRemoveAsk', { name: d.name ?? tx('garden.deviceNoName') }) + last)) return;
      void attempt(b, async () => {
        await g.removeDevice(d.id);
        if (host.isConnected) await again();
        toast(tx('garden.deviceRemoved'), 6000);
      });
    };
}
/** The key is in hand (`holdKey`), with the passkeys there are: makes one more, under a name. `again`: back to their list. */
export function nameDevice(g: Garden, whose: string, host: HTMLElement, have: string[], again: () => void): void {
  const u = underWay(),
    label = keyName(whose);
  // Tried again from here, the passkey takes the place of the one that was of no use. The time tells it from those there are.
  const who = random(32),
    title = have.length ? datedName(label, new Date()) : label;
  const step = (text: string, field: string, button: string): void => {
    host.innerHTML = `<p tabindex="-1">${text}</p><form id="gDevice">${field}<div class="row mt"><button class="btn">${button}</button><button type="button" class="btn ghost" id="gDeviceNo">${h('common.cancel')}</button></div></form>`;
    $('#gDeviceNo').onclick = again;
    titled($('#gDevice'));
    ($<HTMLInputElement>('input', host) ?? $('p', host)).focus({ preventScroll: true });
  };
  const submit = (fn: () => Promise<void>): void => {
    $<HTMLFormElement>('#gDevice').onsubmit = e => {
      e.preventDefault();
      if (expired()) return;
      const no = $<HTMLButtonElement>('#gDeviceNo'),
        f = $('#gDevice');
      // Under way, only the device's own question can be cancelled: past it, the passkey may be in use already.
      no.disabled = true;
      if (u) u.going = true;
      void attempt($<HTMLButtonElement>('#gDevice .btn'), () =>
        words(fn()).finally(() => {
          no.disabled = false;
          if (u) u.going = false;
        }),
      ).then(() => focusIn(f));
    };
  };
  const done = async (s: DeviceSecret, called: string): Promise<void> => {
    if (u) u.says = tx('garden.midSent');
    try {
      await g.addDevice(s, called);
    } catch (e) {
      const why = leftOver(e);
      toldAtDoor(u, why instanceof Left ? `${tx('garden.midNothing')} ${left()}` : tx('garden.midDevice'));
      if (host.isConnected) again();
      throw why;
    }
    if (toldAtDoor(u, tx('garden.deviceDone'))) return;
    if (host.isConnected) again();
    toast(tx('garden.deviceDone'));
  };
  step(
    h('garden.deviceReady'),
    `<label class="f" for="gDeviceName">${h('garden.deviceName')}</label><input type="text" id="gDeviceName" required maxlength="60" autocomplete="off" value="${esc(madeHere())}">${beforeKey(label)}`,
    h('garden.deviceConfirm'),
  );
  submit(async () => {
    const called = val('#gDeviceName').trim();
    const s = await newPasskey(g.id, who, title, have, second => {
      // It is made, and stays on the device whatever comes next.
      const no = `${tx('garden.deviceNotMade')} ${left()}`;
      if (u) u.left = left();
      if (toldAtDoor(u, no)) return;
      if (!host.isConnected) throw new Error(no);
      step(h('garden.deviceAgain'), '', h('garden.deviceConfirm'));
      submit(async () => done(await second(), called));
      $('#gDeviceNo').onclick = () => {
        toast(no, 8000, true);
        again();
      };
    });
    if (s) await done(s, called);
  });
}
