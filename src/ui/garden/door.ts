// The garden's door: what opens it (Face ID or a fingerprint, the passphrase, the recovery code; accept.ts: an invitation), makes one, or
// brings back one that was turned off. It stands in the place of the page it guards, or in a dialog over a form; once open,
// that page is drawn. `#garden` (or #garden=<id> for one opened to me, or for one of several locked categories) is behind it too: what is done with a garden (manage.ts).
import type { Dream } from '../../../shared/api.ts';
import { GARDEN_ID, isLocked } from '../../../shared/dream.ts';
import { GARDEN, type GardensView, type GardenView, type GuestView } from '../../../shared/garden.ts';
import { $, $$, app, esc, oops, toast, val } from '../dom.ts';
import { h, tx, type MessageKey } from '../lang.ts';
import { fatal, footer, top } from '../layout.ts';
import { pageTitle } from '../list.ts';
import { go, redraw } from '../nav.ts';
import { known, navLinks, needSession } from '../session.ts';
import { forgetList, load, MINE } from '../store.ts';
import { longDate } from '../words.ts';
import { newCode, readCode, Unopened, weakness } from './crypto.ts';
import { drawInvite } from './accept.ts';
import { begunOn } from './extras.ts';
import { wireDevice, withKey } from './device.ts';
import { drawCategory, drawManage, drawTheirKeys } from './manage.ts';
import {
  attempt,
  beside,
  cameFrom,
  catOf,
  closeGarden,
  garden,
  holder,
  isOpen,
  mine,
  nameOf,
  ofCat,
  opened,
  ring,
  said,
  theirs,
  waits,
  whoOf,
} from './open.ts';
import { during } from './lock.ts';
import { revealBox, SECRET } from './reveal.ts';
import { inGarden } from './source.ts';
import { stopAsking } from './passkey.ts';
import { doorNote, focusIn } from './steps.ts';
import {
  acceptLast,
  acceptLoss,
  acceptReactions,
  askedUnder,
  keepReactions,
  keepTalk,
  losing,
  messagesOf,
  reactLoss,
  reactText,
  reader,
  type Asked,
} from './talk-loss.ts';
import { changeKeys, createGarden, openMine, openTheirs, readGardens, type About, type DeviceSecret, type Garden } from './vault.ts';
import { seen, wire } from './wire.ts';

// ---- Pieces of page, shared with manage.ts ----

/** `shows`: something of the open garden is on the page. */
export const frame = (title: string, inner: string, shows = false): string =>
  `${top(navLinks(known()))}<main class="wrap narrow garden" ${shows ? 'data-garden' : ''}><h1>${title}</h1>${inner}</main>${footer()}`;
/** On a field that no password manager should fill nor keep: a code used once. */
export const APART = 'autocomplete="off" data-1p-ignore data-lpignore="true" data-bwignore="true" data-form-type="other"';
/** A field for a passphrase: the one in use, a new one, or one that no password manager should fill. */
export const passField = (id: string, label: MessageKey, kind: 'current' | 'new' | 'apart' = 'current'): string =>
  `<label class="f" for="${id}">${h(label)}</label><input type="password" id="${id}" ${SECRET} required maxlength="500" ${kind === 'apart' ? APART : `autocomplete="${kind}-password"`} autocapitalize="none" spellcheck="false">`;
/**
 * A form with some `passField`, and the box that shows them. `who`: the name a password manager keeps them under, which is not
 * the account's; it is right before the first of them, so `before` is what comes ahead (a code would be taken for the name).
 */
export const passForm = (id: string, inner: string, button: string, { more = '', before = '', who = tx('garden.keyMine') } = {}): string =>
  `<form id="${id}">${before}<input type="text" name="username" autocomplete="username" value="${esc(who)}" hidden>${inner}${revealBox()}<div class="row mt"><button class="btn">${button}</button>${more}</div></form>`;
/** A new passphrase, typed twice; `newPass` reads it in its own form. */
export const newPassFields = (label: MessageKey = 'garden.passNew'): string =>
  `${passField('gNew', label, 'new')}<p class="hint">${h('garden.passHint')}</p>${passField('gAgain', 'garden.passAgain', 'new')}`;
export function newPass(form: string): string {
  const p = val(`#${form} #gNew`),
    weak = weakness(p);
  if (weak) throw new Error(tx(weak === 'short' ? 'garden.short' : 'garden.simple'));
  if (p !== val(`#${form} #gAgain`)) throw new Error(tx('garden.differ'));
  return p;
}
export const codeBox = (code: string): string =>
  `<p class="gcode" translate="no">${esc(code)}</p><button type="button" class="btn ghost sm" id="gCopy">${h('garden.copy')}</button>`;
export function wireCode(code: string): void {
  $('#gCopy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(code);
      toast(tx('garden.copied'));
    } catch {
      getSelection()?.selectAllChildren($('.gcode'));
    }
  };
}
/** Shows a new recovery code, and asks for two of its groups before `then`. `another`: it takes the place of
 * one that works until then, on a page that says what it is. */
export function askCode(host: HTMLElement, code: string, button: MessageKey, then: () => Promise<void>, another = false): void {
  const [a, b] = [2, 5];
  host.innerHTML = `${another ? '' : `<h2>${h('garden.code')}</h2>`}<p class="mt">${h('garden.codeKeep')}</p>${another ? `<p class="notice mt">${h('garden.codeNotYet', { button: tx(button) })}</p>` : ''}${codeBox(code)}<form id="gCheck"><label class="f" for="gBack">${h('garden.codeBack', { first: a, second: b })}</label><input type="text" id="gBack" ${APART} required autocapitalize="characters" spellcheck="false" placeholder="____ ____"><div class="row mt"><button class="btn">${h(button)}</button></div></form>`;
  wireCode(code);
  const f = $<HTMLFormElement>('#gCheck');
  f.onsubmit = e => {
    e.preventDefault();
    void attempt($<HTMLButtonElement>('#gCheck .btn'), async () => {
      const parts = code.split('-'),
        // Read as a whole code is: small letters, dashes and O for 0 do not matter.
        typed = readCode(val('#gBack') + '0'.repeat(20));
      if (typed?.slice(0, 8) !== parts[a - 1] + parts[b - 1]) throw new Error(tx('garden.codeBackWrong'));
      await then();
    }).then(() => focusIn(f));
  };
  $('#gBack').focus();
}

// ---- The door ----

/** Opens a garden, then says so. */
type Then = () => void | Promise<void>;
/** The page asked for, behind the door it was given. */
const through = async (g: Garden, who: string, then: Then): Promise<void> => {
  // Opened by the passphrase while the device asks.
  stopAsking();
  await opened(g, who);
  await then();
};
const draftNote = (id: string): string => (waits(id) ? `<p class="notice mt">${h('garden.draftClosed')}</p>` : '');
export function onSubmit(id: string, fn: () => Promise<void>, unopened: MessageKey, focus = true): void {
  const f = $<HTMLFormElement>('#' + id);
  f.onsubmit = e => {
    e.preventDefault();
    void attempt($<HTMLButtonElement>('.btn', f), fn, unopened);
  };
  // With a button first to open without typing, the keyboard of a phone stays down.
  if (focus && !$('#gKeyBox:not([data-quiet])')) $<HTMLInputElement>('input:not([hidden])', f).focus();
}

/**
 * Draws the door in the place of a page: of my garden (''), or of one opened to me. Once open, the address is drawn again.
 * Nothing in it says what the page behind is.
 */
export async function viewDoor(which: string): Promise<void> {
  const here = location.hash,
    s = await needSession();
  if (!s || here !== location.hash) return;
  let v: GardensView;
  try {
    v = await readGardens(wire);
  } catch (e) {
    if (here === location.hash) {
      fatal((e as Error).message, navLinks(s));
      $('main').insertAdjacentHTML('afterbegin', doorNote(null));
    }
    return;
  }
  if (here !== location.hash) return;
  // Opened meanwhile, in a dialog say.
  if (which ? theirs(which) : mine()) return void redraw();
  document.title = tx('layout.appName');
  const still = async (): Promise<void> => {
    if (here !== location.hash) return;
    const was = mine() && cameFrom(here);
    if (was) return location.replace(was);
    const all = here === '#c=' + GARDEN_ID ? ring()?.all : undefined;
    // The one tile stood for all of them: they are on the list, or it is the only one.
    if (all && all.length !== 1) go('');
    else if (all && catOf(all[0]) !== GARDEN_ID) go('c=' + encodeURIComponent(catOf(all[0])));
    else await redraw();
  };
  if (!which) {
    if (v.mine) drawClosed(v.mine, v, still);
    else drawNone(v);
    return;
  }
  const g = v.others.find(o => o.id === which);
  if (!g) fatal(tx('garden.gone'), navLinks(s));
  else if (g.invite) drawInvite(g);
  else if (g.mine) await drawByMine(g, v, still);
  else if (g.pass || g.devices.length) drawTheirs(g, still);
  else drawLost(g, v);
}
/** The door over the page, for a form that is not to be left. True once my garden is open. */
export async function askDoor(): Promise<boolean> {
  if (mine()) return true;
  const { mine: v } = await readGardens(wire);
  if (!v) throw new Error(tx('garden.gone'));
  const g = document.createElement('dialog');
  g.innerHTML = `<h2>${h('garden.title')}</h2><p class="soft">${h('garden.doorHint')}</p>${openForm(v, `<button type="button" class="btn ghost" data-no>${h('common.cancel')}</button>`)}`;
  document.body.append(g);
  // Nor does it come up because a dialog gives the focus to its first field.
  if ($('#gKeyBox:not([data-quiet])', g)) {
    const title = $('h2', g);
    title.tabIndex = -1;
    title.autofocus = true;
  }
  const leave = (): void => g.close();
  addEventListener('hashchange', leave);
  const done = new Promise<boolean>(r => {
    g.onclose = () => {
      stopAsking();
      removeEventListener('hashchange', leave);
      g.remove();
      r(!!mine());
    };
  });
  $('[data-no]', g).onclick = leave;
  g.showModal();
  wireOpen(v, leave);
  return done;
}
/** Opens the door, then asks which locked category when there are several: its id, or null for « not now ». */
export async function askInto(): Promise<string | null> {
  const here = location.hash;
  if (!(await askDoor()) || here !== location.hash) return null;
  const all = ring()!.all;
  if (all.length < 2) return all.length ? catOf(all[0]) : null;
  const d = document.createElement('dialog'),
    leave = (): void => d.close();
  d.setAttribute('data-garden', '');
  d.innerHTML = `<form><h2>${h('garden.pick')}</h2><select id="gPick" class="mt" aria-label="${h('garden.pick')}">${all.map(g => `<option value="${esc(catOf(g))}">${esc(nameOf(g))}</option>`).join('')}</select><div class="row mt"><button class="btn">${h('garden.next')}</button><button type="button" class="btn ghost" data-no>${h('common.cancel')}</button></div></form>`;
  document.body.append(d);
  addEventListener('hashchange', leave);
  let picked: string | null = null;
  $('[data-no]', d).onclick = leave;
  $<HTMLFormElement>('form', d).onsubmit = e => {
    e.preventDefault();
    picked = val('#gPick');
    d.close();
  };
  d.showModal();
  return new Promise(r => {
    d.onclose = () => {
      removeEventListener('hashchange', leave);
      d.remove();
      r(picked && ofCat(picked) ? picked : null);
    };
  });
}
/**
 * Before a dream changes category: opens the garden if it is needed, and says what goes with a move. Gives the category it goes
 * to, or null: not now.
 */
export async function mayMove(d: Dream, to: string): Promise<string | null> {
  const into = isLocked(to) && !mine() ? await askInto() : to;
  if (!into) return null;
  const secret = inGarden(d),
    from = secret ? holder(d.id) : undefined,
    // Read again: what was said since this page was drawn goes too.
    talk = from && (await reading(() => from.leaving(d.id))),
    left = talk ? talk.messages.length + talk.mute.length : 0,
    reactions = talk?.reactions.length ?? 0;
  if (!isLocked(into)) {
    if (
      secret &&
      !asked([
        tx('garden.moveOutAsk'),
        left && tx('garden.moveOutTalk', { n: left }),
        reactLoss(reactions),
        begunOn([d.id]) && tx('garden.moveOutTyped'),
      ])
    )
      return null;
    if (talk) acceptLast(d.id, talk);
    return into;
  }
  const g = ofCat(into);
  // Turned off meanwhile: the move says so.
  if (!g) return into;
  if (!secret) {
    forgetList();
    const now = (await load(MINE)).dreams.filter(x => x.id === d.id),
      n = messagesOf(now),
      gone = await reading(() => losing(now, g)),
      lost = !!gone.talk.length,
      who = await comer(g);
    askedUnder(d.id, g, asOf(g, who));
    if (
      !asked([
        tx('garden.moveInAsk'),
        n && tx(lost ? 'talk.lossAsk' : 'garden.moveTalk', { n }),
        lost && !!who?.mail && tx('garden.moveMail'),
        reactText(gone.react),
        willSee(who),
      ])
    )
      return null;
    if (gone.react.length) acceptReactions(now);
    else keepReactions([d.id]);
    if (lost) acceptLoss(now);
    else keepTalk([d.id]);
    return into;
  }
  const kept = !(left || reactions) || (await reading(() => g.incoming({ garden: from!.id, of: d.id }))).kept,
    who = await comer(g),
    seen = willSee(who),
    // Whichever of the two is open to someone invited by an address.
    mail = !!who?.mail || !!ring()!.guests.get(from!.id)?.byMail;
  askedUnder(d.id, g, asOf(g, who));
  if (kept && talk?.mute.length) throw new Error(tx('garden.moveMute', { n: talk.mute.length }));
  // Nothing is lost, and nobody else reads it there: there is nothing to ask.
  if (
    (!kept || seen) &&
    !asked([
      !seen && tx('garden.moveAsk'),
      left && tx(kept ? 'garden.moveTalk' : 'garden.moveLoss', { n: left, days: GARDEN.binDays }),
      !kept && reactLoss(reactions),
      !kept && tx(mail ? 'garden.moveMail' : 'garden.moveLossWhy'),
      seen,
    ])
  )
    return null;
  if (kept) keepTalk([d.id]);
  else acceptLast(d.id, talk!);
  return into;
}
const asked = (all: (string | 0 | false)[]): boolean => confirm(all.filter(Boolean).join('\n\n'));
/** What is asked of the garden before a question; it does not close meanwhile. */
const reading = <T>(ask: () => Promise<T>): Promise<T> =>
  during(ask).catch(e => {
    throw said(e, 'garden.closed');
  });
/** `mail`: invited by an address. */
interface Comer {
  who: string;
  name: string;
  open: boolean;
  mail: boolean;
}
/** Who reads what goes in this one, or will once they accept, asked of the server now; null for nobody. */
export async function comer(g: Garden): Promise<Comer | null> {
  const all = ring()!;
  await reading(() => all.read());
  const u = all.guests.get(g.id);
  return u && reader(u) ? { who: reader(u), name: all.nameOf(g.id, u) || '?', open: u.state === 'open', mail: u.byMail } : null;
}
/** What a question that names them says of this category; right after `comer`. */
export const asOf = (g: Garden, who: Comer | null): Asked => ({ gen: ring()!.genOf(g.id) ?? g.gen, who: who?.who ?? '' });
const willSee = (who: Comer | null): string => (who ? tx(who.open ? 'garden.moveSeen' : 'garden.moveOffered', { name: who.name }) : '');

export const openForm = (v: GardenView, more: string, button: MessageKey = 'garden.open', label: MessageKey = 'garden.pass'): string =>
  withKey(v.devices, passForm('gOpen', passField('gPass', label), h(button), { more }));
/** `self`: see wireDevice. */
export function wireOpen(v: GardenView, then: Then, self = true): void {
  onSubmit('gOpen', async () => through(await openMine(wire, seen, v, { passphrase: val('#gPass') }), '', then), 'garden.wrong');
  const byDevice = async (s: DeviceSecret): Promise<() => Promise<void>> => {
    // Read again: one taken out from another device since this page was drawn opens nothing.
    const { mine: is } = await readGardens(wire);
    if (is?.id !== v.id) throw new Unopened();
    const g = await openMine(wire, seen, is, s);
    return () => through(g, '', then);
  };
  void wireDevice(v.id, v.devices, byDevice, { self });
}

/** The category to make a garden with, the first to be locked, and what comes after. */
let first: { about: About; then: (g: Garden) => Promise<void> } | null = null;
export function startWith(about: About, then: (g: Garden) => Promise<void> = async () => {}): void {
  go('garden');
  first = { about, then };
}
addEventListener('hashchange', () => {
  if (location.hash !== '#garden') first = null;
});
function drawNone(v: GardensView): void {
  app.innerHTML = frame(
    first ? h('cat.lockOf', { name: first.about.name! }) : h('garden.title'),
    `<div class="card mt" id="gMake"><p>${h('garden.intro')}</p><p class="mt">${h('garden.introApart')} ${h('garden.introMore')}</p><p class="notice mt">${h('garden.introWarn')}</p>${passForm('gCreate', newPassFields('garden.pass'), h('garden.next'), { more: `<a class="btn ghost" href="#settings">${h('common.cancel')}</a>` })}</div>${offList(v)}`,
  );
  onSubmit(
    'gCreate',
    async () => {
      const passphrase = newPass('gCreate'),
        code = newCode(),
        began = first;
      askCode($('#gMake'), code, 'garden.create', async () => {
        await opened(await createGarden(wire, seen, passphrase, code, began?.about));
        // Its tile is there from now on.
        forgetList();
        go('c=' + GARDEN_ID);
        const g = mine();
        if (began && g) void began.then(g).catch(oops);
      });
    },
    'garden.wrong',
  );
  wireOff(null);
}
/** My gardens turned off, to bring back. */
const offList = (v: GardensView): string =>
  v.off
    .map(
      o =>
        `<div class="card mt row between"><span>${h('garden.offOn', { when: longDate(o.deleted) })}</span><button type="button" class="btn ghost sm" data-back="${esc(o.id)}">${h('settings.restore')}</button></div>`,
    )
    .join('');
/** What a garden of mine opens besides its own, said before it is turned off. */
async function alsoOpens(id: string): Promise<string> {
  const names = (await readGardens(wire)).others.filter(o => o.mine?.garden === id).map(o => o.name);
  return names.length ? ' ' + tx('garden.offTheirs', { names: names.join(', ') }) : '';
}
/** `present`: my garden in use, which gives its place to the one brought back, and can be brought back in turn. */
function wireOff(present: string | null): void {
  for (const b of $$<HTMLButtonElement>('[data-back]'))
    b.onclick = () =>
      attempt(b, async () => {
        if (present && !confirm(tx('garden.offSwap', { days: GARDEN.binDays }) + (await alsoOpens(present)))) return;
        try {
          if (present) await wire.call('DELETE', `/garden/${present}`);
          await wire.call('POST', `/garden/${b.dataset.back}/restore`, {});
        } finally {
          forgetList();
          await redraw();
        }
      });
}
/** Turns my garden off, open or not. */
export function turnOff(b: HTMLButtonElement, id: string): void {
  const n = ring()?.all.length ?? 0;
  void attempt(b, async () => {
    const also = await alsoOpens(id);
    if (!confirm((n > 1 ? tx('garden.offAll', { n }) + ' ' : '') + tx('garden.offAsk', { days: GARDEN.binDays }) + also)) return;
    await wire.call('DELETE', `/garden/${id}`);
    closeGarden();
    forgetList();
    go('settings');
    toast(tx('garden.offDone'));
  });
}
function drawClosed(v: GardenView, all: GardensView, then: Then): void {
  app.innerHTML = frame(
    h('garden.title'),
    `${doorNote(v.id)}${draftNote(v.id)}<div class="card mt">${openForm(v, `<button type="button" class="chip" id="gForgot">${h('garden.forgot')}</button>`)}</div>${offList(all)}`,
  );
  wireOff(v.id);
  wireOpen(v, then);
  $('#gForgot').onclick = () => {
    stopAsking();
    $('.card').innerHTML =
      `<h2>${h('garden.forgot')}</h2><p class="soft mt">${h('garden.forgotHint')}</p>${passForm('gReset', newPassFields(), h('garden.open'), { before: `<label class="f" for="gCode">${h('garden.code')}</label><input type="text" id="gCode" ${APART} required autocapitalize="characters" spellcheck="false">` })}${v.devices.length ? `<p class="hint">${h('garden.deviceStay')}</p>` : ''}<p class="hint mt2">${h('garden.forgotAll')} ${h('garden.offHint', { days: GARDEN.binDays })}</p><button type="button" class="chip" id="gOff">${h('garden.off')}</button>`;
    $('#gOff').onclick = e => turnOff(e.currentTarget as HTMLButtonElement, v.id);
    onSubmit(
      'gReset',
      async () => {
        const passphrase = newPass('gReset'),
          code = val('#gCode');
        await changeKeys(wire, v.id, { code }, { passphrase });
        const { mine: is } = await readGardens(wire);
        if (is) await through(await openMine(wire, seen, is, { passphrase }), '', then);
        toast(tx('garden.passChanged'));
      },
      'garden.wrongCode',
    );
  };
}
function drawTheirs(v: GuestView, then: Then): void {
  const { name } = v,
    alone = !v.pass,
    title = tx('garden.of', { name });
  app.innerHTML = frame(
    esc(title),
    `${doorNote(v.id)}<div class="card mt">${withKey(v.devices, alone ? '' : passForm('gOpen', passField('gPass', 'garden.pass'), h('garden.open'), { who: title }), alone)}<p class="hint">${h(alone ? 'garden.deviceOnly' : 'garden.forgotGuest', { name })}</p></div>`,
  );
  if (!alone) onSubmit('gOpen', async () => through(await openTheirs(wire, seen, v, val('#gPass')), name, then), 'garden.wrong');
  const byDevice = async (s: DeviceSecret): Promise<() => Promise<void>> => {
    const is = (await readGardens(wire)).others.find(o => o.id === v.id);
    if (!is) throw new Error(tx('garden.gone'));
    const g = await openTheirs(wire, seen, is, s);
    return () => through(g, is.name, then);
  };
  void wireDevice(v.id, v.devices, byDevice, { alone, whose: name });
}
/** Someone's garden that mine opens: my door, or why that is no longer enough. */
async function drawByMine(v: GuestView, all: GardensView, then: Then): Promise<void> {
  const here = location.hash,
    enter = async (): Promise<void> => {
      await beside();
      if (here !== location.hash) return;
      if (theirs(v.id)) await then();
      else drawLost(v, all);
    };
  if (v.mine!.garden !== all.mine?.id) return drawLost(v, all);
  if (mine())
    try {
      return await enter();
    } catch (e) {
      if (here === location.hash) fatal((e as Error).message, navLinks(known()));
      return;
    }
  app.innerHTML = frame(
    h('garden.of', { name: v.name }),
    `${doorNote(v.id)}<div class="card mt"><p class="soft">${h('garden.byMine')}</p><div class="mt">${openForm(all.mine, '', 'garden.open', 'garden.passMine')}</div></div>`,
  );
  wireOpen(all.mine, enter);
}
/** Nothing opens it any more, unless my garden comes back. */
function drawLost(v: GuestView, all: GardensView): void {
  const off = all.off.filter(o => o.id === v.mine?.garden);
  app.innerHTML = frame(
    h('garden.of', { name: v.name }),
    `<div class="card mt" id="gLost"><p>${h(off.length ? 'garden.lostOff' : 'garden.lostWay', { name: v.name })}</p></div>${offList({ ...all, off })}`,
  );
  wireOff(all.mine?.id ?? null);
}

/** #garden, or #garden=<id>, and &step=…: what is done with a garden, or with one locked category of mine, behind its door. */
export async function viewGarden(which: string): Promise<void> {
  const one = isLocked(which),
    g = one ? ofCat(which) : which ? theirs(which) : mine(),
    s = await needSession();
  if (!s || new URLSearchParams(location.hash.slice(1)).get('garden') !== which) return;
  // Closed, or closed meanwhile.
  if (!g || !isOpen(g)) {
    if (!one) return viewDoor(which);
    // Of another visit, or turned off: the garden's own page.
    if (mine()) return location.replace('#garden');
    return viewDoor('');
  }
  garden()!.g.dropKey();
  g.dropKey();
  pageTitle(tx('garden.title'));
  if (!g.owner) drawTheirKeys(g, whoOf(g));
  else if (one && ring()!.others.length) drawCategory(g);
  else drawManage();
}
