// #invite: the garden of someone who invites me, by the link or the code they gave (../invite.ts). My own garden opens it, if
// I have one: nothing new to remember. Else Face ID or a fingerprint is enough; a passphrase, for who prefers it or has neither.
import { $, app, esc, oops, toast, val } from '../dom.ts';
import { hold, type Invite, invited, forgetInvite, keepInvite, readLink } from '../invite.ts';
import { h, tx } from '../lang.ts';
import { fatal } from '../layout.ts';
import { go, redraw } from '../nav.ts';
import { getSession, known, navLinks, needSession, signOutNow } from '../session.ts';
import type { GardensView, GuestView } from '../../../shared/garden.ts';
import { random, readCode } from './crypto.ts';
import { beforeKey, leftOver, newPasskey, words } from './device.ts';
import { APART, frame, newPass, newPassFields, onSubmit, openForm, passForm, wireCode, wireOpen } from './door.ts';
import { attempt, mine, opened } from './open.ts';
import { deviceName, keyName, madeHere, possible } from './passkey.ts';
import { type Garden, guestKey, openInvite, readGardens, type DeviceSecret, Unread, unsure, type Way } from './vault.ts';
import { seen, wire } from './wire.ts';

const here = (): boolean => location.hash === '#invite';
/** A page that says why it goes no further; `more`: a button. */
const stop = (why: string, more = ''): void => {
  app.innerHTML = frame(h('garden.invitedTitle'), `<div class="card mt" id="gStop"><p>${why}</p>${more}</div>`);
};
/** Refused by the server since the page was drawn: used, expired, replaced, or ended. */
const gone = (e: unknown): never => {
  if (/^garden\.(notFound|changed|locked)$/.test((e as { code?: string }).code ?? ''))
    throw Object.assign(new Error(tx('garden.inviteGone')), { code: 'garden.gone' });
  throw e;
};

export async function viewInvite(): Promise<void> {
  const i = await invited();
  if (!here()) return;
  document.title = tx('layout.appName');
  if (!i) {
    await getSession();
    if (here()) stop(h('garden.linkAgain'));
    return;
  }
  const s0 = await getSession();
  // Signing in may load the page again.
  if (typeof s0 === 'object' && !s0.signedIn) await keepInvite();
  const s = await needSession();
  if (!s || !here()) return;
  let v: GardensView, can: boolean;
  try {
    [v, can] = await Promise.all([readGardens(wire, i.garden), possible()]);
  } catch (e) {
    if (here()) fatal((e as Error).message, navLinks(s));
    return;
  }
  if (!here()) return;
  const g = v.others.find(o => o.id === i.garden);
  if (!g) {
    // Whose it was is not said: the link may be in the wrong hands.
    stop(
      `${h('garden.inviteNotYou', { email: s.email ?? '' })}</p><p class="mt">${h('garden.inviteAddress')}`,
      `<div class="row mt"><button type="button" class="btn" id="gOther">${h('garden.inviteAccount')}</button><a class="btn ghost" href="#">${h('common.cancel')}</a></div>`,
    );
    $('#gOther').onclick = () => void otherAccount(i).catch(oops);
    return;
  }
  // Accepted already, on this device or another.
  if (!g.invite) return go('g=' + g.id);
  try {
    (await openInvite(g, i.code)).fill(0);
  } catch {
    forgetInvite();
    if (here()) stop(h('garden.inviteOld', { name: g.name }));
    return;
  }
  if (here()) draw(g, i, v, can);
}
async function otherAccount(i: Invite): Promise<void> {
  await signOutNow();
  // Signing out forgets everything: the invitation goes on, for the next account.
  hold(i);
  // The address first: any other page would forget it again.
  go('signin&back=invite');
  await keepInvite();
}

/** An acceptance was sent, and nothing says whether it was received: asked before anything is tried again. */
let doubt = false;
/** One was, since the page was drawn: it may still be received. */
let sent = false;
const unknown = (): Error => new Error(tx('garden.acceptDoubt', { key: keyName() }));
/** Whether it was, after all: its page is then the next one. */
async function settled(i: Invite): Promise<boolean> {
  if (!doubt) return false;
  const v = await readGardens(wire, i.garden).catch(() => {
      throw unknown();
    }),
    g = v.others.find(o => o.id === i.garden);
  doubt = false;
  if (!g) throw Object.assign(new Error(tx('garden.inviteGone')), { code: 'garden.gone' });
  if (g.invite) return false;
  done(g.id);
  return true;
}
/** Accepted, for good: whatever comes next, the link has nothing left to do. */
function done(garden: string): void {
  forgetInvite();
  if (!here()) return;
  go('g=' + garden);
  toast(tx('garden.accepted'));
}
/** Accepts, then the page of what was opened. */
async function accept(g: GuestView, i: Invite, way: Way): Promise<void> {
  if (await settled(i)) return;
  const raw = await openInvite(g, i.code);
  let open: Garden;
  try {
    open = await guestKey(wire, seen, g, raw, way, i.code);
  } catch (e) {
    // Accepted, and not read yet: its door will.
    if (e instanceof Unread) return done(g.id);
    if (unsure(e)) {
      doubt = sent = true;
      throw unknown();
    }
    // Refused after one without an answer: that one may have come in since.
    doubt = sent;
    if (await settled(i)) return;
    return gone(e);
  } finally {
    raw.fill(0);
  }
  // Closed meanwhile, my garden takes with it what it opens.
  if (!here() || ('mine' in way && mine() !== way.mine)) open.close();
  else await opened(open, g.name);
  done(g.id);
}
/** On an iPhone, a link opens in Safari, never in the app of the home screen. */
const besideApp = (): boolean =>
  /^(iPhone|iPad)$/.test(deviceName()) &&
  !matchMedia('(display-mode: standalone)').matches &&
  !(navigator as { standalone?: boolean }).standalone;

function draw(g: GuestView, i: Invite, v: GardensView, can: boolean): void {
  doubt = sent = false;
  const name = g.name,
    label = tx('garden.of', { name }),
    lose = `<p class="hint">${h('garden.keyLose', { name })}</p>`,
    byKey = `${beforeKey(keyName(name))}<button type="button" class="btn mt" id="gWithKey">${h('garden.acceptKey')}</button>`,
    byPass = passForm('gAccept', newPassFields('garden.passYours'), h('garden.accept'), { who: label }),
    fold = (title: 'garden.acceptOther' | 'garden.acceptPass', inner: string): string =>
      `<details class="quiet mt"><summary>${h(title)}</summary>${inner}</details>`;
  let ways: string;
  if (v.mine)
    ways = `<p class="mt">${h('garden.acceptMineHint')}</p>${
      mine()
        ? `<button type="button" class="btn mt" id="gWithMine">${h('garden.accept')}</button>`
        : `<div class="mt">${openForm(v.mine, '', 'garden.acceptMine', 'garden.passMine')}</div>`
    }${fold('garden.acceptOther', `<p class="soft mt">${h('garden.acceptApart')}</p>${can ? byKey : ''}${byPass}${lose}`)}`;
  else if (can)
    ways = `<p class="mt">${h('garden.acceptKeyHint')}</p>${byKey}${lose}<p class="hint">${h('garden.deviceWarn')}</p>${fold('garden.acceptPass', byPass)}`;
  else ways = `<p class="mt">${h('garden.acceptPassHint')}</p>${byPass}<p class="hint">${h('garden.forgotGuest', { name })}</p>`;
  app.innerHTML = frame(
    esc(label),
    `<div class="card mt" id="gWays"><p>${h('garden.invitedBy', { name })}</p>${g.byMail ? `<p class="mt">${h('garden.inviteUnknown')}</p>` : ''}${ways}</div>${
      // One sent to an address is opened by its link only.
      besideApp() && !g.byMail
        ? `<p class="hint mt">${h('garden.inviteSafari')}</p><button type="button" class="chip" id="gCopy">${h('garden.copy')}</button>`
        : ''
    }<p class="mt"><button type="button" class="chip" id="gLater">${h('garden.inviteLater')}</button></p>`,
  );
  if ($('#gCopy')) wireCode(i.code);
  $('#gLater').onclick = () => {
    forgetInvite();
    go('');
  };
  const again = (e: unknown): never => {
    // My garden is open by now: the page says what is left to do.
    if (here()) void redraw();
    throw e;
  };
  if ($('#gWithMine'))
    $('#gWithMine').onclick = e => {
      // Closed meanwhile.
      const own = mine();
      if (!own) return void redraw();
      void attempt(e.currentTarget as HTMLButtonElement, () => accept(g, i, { mine: own }));
    };
  else if (v.mine) wireOpen(v.mine, async () => accept(g, i, { mine: mine()! }).catch(again), false);
  onSubmit('gAccept', () => accept(g, i, { passphrase: newPass('gAccept') }), 'garden.inviteGone', false);
  if (!$('#gWithKey')) return;
  // Tried again, the passkey takes the place of one that was refused, never of one that may have been accepted.
  let who = random(32);
  const use = async (s: DeviceSecret): Promise<void> => {
    try {
      await accept(g, i, { ...s, name: madeHere() });
    } catch (e) {
      // It may be the only one that opens it: nothing is said of erasing it.
      if (!doubt) throw leftOver(e);
      who = random(32);
      throw e;
    } finally {
      s.prf.fill(0);
    }
  };
  $('#gWithKey').onclick = e =>
    void attempt(e.currentTarget as HTMLButtonElement, async () => {
      if (await settled(i)) return;
      await words(
        newPasskey(g.id, who, keyName(name), [], second => {
          if (!here()) return;
          $('#gWays').innerHTML =
            `<p>${h('garden.deviceAgain')}</p><button type="button" class="btn mt" id="gWithKey">${h('garden.deviceConfirm')}</button>`;
          $('#gWithKey').onclick = x => void attempt(x.currentTarget as HTMLButtonElement, () => words(second().then(use)));
        }).then(s => (s ? use(s) : undefined)),
      );
    });
}

/** The garden's page while its invitation waits: the link is the way in, and the code can still be typed (or the link pasted). */
export function drawInvite(v: GuestView): void {
  app.innerHTML = frame(
    h('garden.of', { name: v.name }),
    `<div class="card mt"><p>${h('garden.invitedBy', { name: v.name })}</p><p class="mt">${h('garden.inviteOpen')}</p><details class="quiet mt" id="gTypedBox"><summary>${h('garden.inviteTyped')}</summary><form id="gTyped"><label class="f" for="gCode">${h('garden.inviteCode')}</label><input type="text" id="gCode" ${APART} required maxlength="400" autocapitalize="characters" spellcheck="false"><div class="row mt"><button class="btn">${h('garden.next')}</button></div></form></details></div>`,
  );
  if (known()) $('#gTypedBox').addEventListener('toggle', () => $('#gCode')?.focus());
  onSubmit(
    'gTyped',
    async () => {
      const typed = val('#gCode'),
        link = readLink(typed),
        code = readCode(link?.garden === v.id ? link.code : typed) ?? '';
      (await openInvite(v, code)).fill(0);
      hold({ garden: v.id, code });
      go('invite');
    },
    'garden.wrongInvite',
    false,
  );
}
