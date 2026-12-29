// The garden by Face ID, Touch ID or a fingerprint, on the page: the button that opens it, and the devices turned on.
import { $, $$, esc, toast, val } from '../dom.ts';
import { h, lang, tx } from '../lang.ts';
import { longDate } from '../words.ts';
import { GARDEN, type DeviceSlot } from '../../../shared/garden.ts';
import { Already, ask, deviceName, make, NoPrf, NotGiven, possible } from './passkey.ts';
import { random, Unopened } from './crypto.ts';
import { unsure, type DeviceSecret, type Garden } from './vault.ts';
import { passField, passForm } from './door.ts';
import { attempt, closedHere } from './open.ts';

/** Refused once a passkey was made: it stays on the device, where only the person can erase it. */
class Left extends Error {
  why: unknown;
  constructor(why: unknown) {
    super('left');
    this.why = why;
  }
}
/** What the passkey refused, in words. */
const said = (e: unknown, opening = false): unknown => {
  if (e instanceof NoPrf) return new Error(tx(e.made ? 'garden.deviceNoPrfMade' : 'garden.deviceNoPrf'));
  if (e instanceof Left)
    return new Error(`${e.why instanceof Unopened ? tx('garden.deviceNotMade') : (e.why as Error).message} ${tx('garden.deviceLeft')}`);
  if (e instanceof Already) return new Error(tx('garden.deviceAlready'));
  if (e instanceof NotGiven) return new Error(tx(opening ? 'garden.deviceNot' : 'garden.deviceNotMade'));
  return e;
};
const words = <T>(p: Promise<T>, opening = false): Promise<T> =>
  p.catch(e => {
    throw said(e, opening);
  });

/** The button above the passphrase, there when some device is turned on. */
export const deviceButton = (devices: DeviceSlot[]): string =>
  devices.length
    ? `<div id="gKeyBox" hidden><button type="button" class="btn" id="gKey">${h('garden.deviceOpen')}</button><p class="soft mt">${h('garden.deviceOr')}</p></div>`
    : '';
export async function wireDevice(garden: string, devices: DeviceSlot[], open: (s: DeviceSecret) => Promise<void>): Promise<void> {
  const box = $('#gKeyBox');
  if (!box) return;
  const key = $<HTMLButtonElement>('#gKey');
  /** `asked`: by the button. By itself, a refusal says nothing: the button is there. */
  const go = (asked: boolean): Promise<void> =>
    attempt(
      key,
      async () => {
        const s = await words(
          ask(
            garden,
            devices.map(d => d.id),
          ),
          true,
        ).catch(e => {
          if (asked) throw e;
        });
        if (!s) return;
        try {
          await open(s);
        } finally {
          s.prf.fill(0);
        }
      },
      'garden.deviceGone',
    );
  key.onclick = () => void go(true);
  const can = await possible();
  box.hidden = !can;
  // Straight from a touch on the garden's tile: the device asks at once. Not after closing it, which would open it again.
  if (can && box.isConnected && !closedHere() && navigator.userActivation?.isActive) void go(false);
}

/** The card of the devices, in an open garden. */
export async function drawDevices(g: Garden, label: string, host: HTMLElement): Promise<void> {
  g.dropKey();
  const head = `<h2>${h('garden.device')}</h2><p class="soft mt">${h(g.owner ? 'garden.deviceHint' : 'garden.deviceHintGuest')}</p>`;
  host.innerHTML = `${head}<p class="soft mt">…</p>`;
  let devices: Awaited<ReturnType<Garden['devices']>>, can: boolean;
  try {
    [devices, can] = await Promise.all([g.devices(), possible()]);
  } catch (e) {
    if (host.isConnected) host.innerHTML = `${head}<p class="mt">${esc((e as Error).message)}</p>`;
    return;
  }
  if (!host.isConnected) return;
  const again = (): Promise<void> => drawDevices(g, label, host);
  host.innerHTML = `${head}${devices
    .map(
      d =>
        `<div class="row between bin"><span><b>${d.name === null ? h('garden.deviceNoName') : esc(d.name)}</b><small class="soft">${h('garden.deviceSince', { when: longDate(d.created) })}</small></span><button type="button" class="btn ghost sm" data-device="${esc(d.id)}">${h('garden.deviceRemove')}</button></div>`,
    )
    .join(
      '',
    )}${devices.length ? `<p class="hint">${h(g.owner ? 'garden.deviceStay' : 'garden.deviceStayGuest')} ${h('garden.deviceLost')}</p>` : ''}${
    can && devices.length >= GARDEN.devices
      ? `<p class="mt">${h('garden.devicesMax', { max: GARDEN.devices })}</p>`
      : can
        ? `<p class="notice mt">${h('garden.deviceWarn')} ${h('garden.deviceOthers')}</p>${passForm('gDevice', passField('gDevicePass', 'garden.passNow'), h('garden.deviceGo'))}`
        : `<p class="mt">${h('garden.deviceNone')}</p>`
  }`;
  for (const b of $$<HTMLButtonElement>('[data-device]', host))
    b.onclick = () => {
      const d = devices.find(x => x.id === b.dataset.device)!;
      if (!confirm(tx('garden.deviceRemoveAsk', { name: d.name ?? tx('garden.deviceNoName') }))) return;
      void attempt(b, async () => {
        await g.removeDevice(d.id);
        if (host.isConnected) await again();
        toast(tx('garden.deviceRemoved'), 6000);
      });
    };
  if (!$('#gDevice')) return;
  $<HTMLFormElement>('#gDevice').onsubmit = e => {
    e.preventDefault();
    // The passphrase first: deriving its key takes longer than a click allows before the device's own question.
    void attempt(
      $<HTMLButtonElement>('#gDevice .btn'),
      async () => {
        const have = await g.holdKey(val('#gDevicePass'));
        if (host.isConnected) name(g, label, host, have, again);
        else g.dropKey();
      },
      'garden.wrong',
    );
  };
}
function name(g: Garden, label: string, host: HTMLElement, have: string[], again: () => Promise<void>): void {
  // Tried again from here, the passkey takes the place of the one that was of no use. The time tells it from older ones.
  const who = random(32),
    title = `${label}, ${new Date().toLocaleString(lang(), { dateStyle: 'medium', timeStyle: 'short' })}`;
  const step = (text: string, field: string, button: string): void => {
    host.innerHTML = `<h2>${h('garden.device')}</h2><p class="mt">${text}</p><form id="gDevice">${field}<div class="row mt"><button class="btn">${button}</button><button type="button" class="btn ghost" id="gDeviceNo">${h('common.cancel')}</button></div></form>`;
    $('#gDeviceNo').onclick = () => void again();
  };
  const submit = (fn: () => Promise<void>): void => {
    $<HTMLFormElement>('#gDevice').onsubmit = e => {
      e.preventDefault();
      const no = $<HTMLButtonElement>('#gDeviceNo');
      // Under way, only the device's own question can be cancelled: past it, the passkey may be in use already.
      no.disabled = true;
      void attempt($<HTMLButtonElement>('#gDevice .btn'), () =>
        words(fn()).finally(() => {
          no.disabled = false;
        }),
      );
    };
  };
  const done = async (s: DeviceSecret, called: string): Promise<void> => {
    try {
      await g.addDevice(s, called);
    } catch (e) {
      if (host.isConnected) await again();
      // A refusal: the passkey opens nothing. Without an answer it may well be there, and says so in the list then.
      throw unsure(e) && !(e instanceof Unopened) ? new Error(`${(e as Error).message} ${tx('garden.deviceMaybe')}`) : new Left(e);
    }
    if (host.isConnected) await again();
    toast(tx('garden.deviceDone'));
  };
  step(
    h('garden.deviceReady'),
    `<label class="f" for="gDeviceName">${h('garden.deviceName')}</label><input type="text" id="gDeviceName" required maxlength="60" autocomplete="off" value="${esc(deviceName())}">`,
    h('garden.deviceConfirm'),
  );
  submit(async () => {
    const called = val('#gDeviceName').trim();
    const { device, prf } = await make(g.id, who, title, have);
    if (prf) return done({ device, prf }, called);
    // Made, but its secret is only given when asked again: at once, or after another click where the browser wants one.
    const second = async (): Promise<void> => {
      const s = await ask(g.id, [device]).catch(e => {
        throw e instanceof NoPrf ? new NoPrf(true) : e;
      });
      await done(s, called);
    };
    try {
      await second();
    } catch (e) {
      if (!(e instanceof NotGiven) || !host.isConnected) throw e;
      step(h('garden.deviceAgain'), '', h('garden.deviceConfirm'));
      submit(second);
      $('#gDeviceNo').onclick = () => {
        toast(`${tx('garden.deviceNotMade')} ${tx('garden.deviceLeft')}`, 8000, true);
        void again();
      };
    }
  });
}
