// The garden's door: what opens it (Face ID or a fingerprint, the passphrase, the recovery code, an invitation), makes one, or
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
import { forgetList } from '../store.ts';
import { longDate } from '../words.ts';
import { newCode, readCode, Unopened, weakness } from './crypto.ts';
import { deviceButton, wireDevice } from './device.ts';
import { drawCategory, drawManage, drawTheirKeys } from './manage.ts';
import { attempt, cameFrom, catOf, closeGarden, garden, isOpen, mine, nameOf, ofCat, opened, ring, theirs, waits, whoOf } from './open.ts';
import { inGarden } from './source.ts';
import { acceptInvite, changeKeys, createGarden, openMine, openTheirs, readGardens, type About, type Garden } from './vault.ts';
import { seen, wire } from './wire.ts';

// ---- Pieces of page, shared with manage.ts ----

/** `shows`: something of the open garden is on the page. */
export const frame = (title: string, inner: string, shows = false): string =>
  `${top(navLinks(known()))}<main class="wrap narrow garden" ${shows ? 'data-garden' : ''}><h1>${title}</h1>${inner}</main>${footer()}`;
/** A field for a passphrase. The hidden name keeps a password manager from taking it for the account's password. */
export const passField = (id: string, label: MessageKey, fresh = false): string =>
  `<label class="f" for="${id}">${h(label)}</label><input type="password" id="${id}" required maxlength="500" autocomplete="${fresh ? 'new-password' : 'current-password'}" autocapitalize="none" spellcheck="false">`;
export const passForm = (id: string, inner: string, button: string, more = ''): string =>
  `<form id="${id}"><input type="text" name="username" autocomplete="username" value="${h('garden.title')}" hidden>${inner}<div class="row mt"><button class="btn">${button}</button>${more}</div></form>`;
/** A new passphrase, typed twice; `newPass` reads it. */
export const newPassFields = (label: MessageKey = 'garden.passNew'): string =>
  `${passField('gNew', label, true)}<p class="hint">${h('garden.passHint')}</p>${passField('gAgain', 'garden.passAgain', true)}<label class="chk"><input type="checkbox" id="gShow"><span>${h('garden.reveal')}</span></label>`;
export function wireNewPass(): void {
  $('#gShow').onchange = () => {
    for (const i of ['#gNew', '#gAgain']) $<HTMLInputElement>(i).type = $<HTMLInputElement>('#gShow').checked ? 'text' : 'password';
  };
}
export function newPass(): string {
  const p = val('#gNew'),
    weak = weakness(p);
  if (weak) throw new Error(tx(weak === 'short' ? 'garden.short' : 'garden.simple'));
  if (p !== val('#gAgain')) throw new Error(tx('garden.differ'));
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
/** Shows a new recovery code, and asks for two of its groups before `then`. */
export function askCode(host: HTMLElement, code: string, button: MessageKey, then: () => Promise<void>): void {
  const [a, b] = [2, 5];
  host.innerHTML = `<h2>${h('garden.code')}</h2><p class="mt">${h('garden.codeKeep')}</p>${codeBox(code)}<form id="gCheck"><label class="f" for="gBack">${h('garden.codeBack', { first: a, second: b })}</label><input type="text" id="gBack" required autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="____ ____"><div class="row mt"><button class="btn">${h(button)}</button></div></form>`;
  wireCode(code);
  $<HTMLFormElement>('#gCheck').onsubmit = e => {
    e.preventDefault();
    void attempt($<HTMLButtonElement>('#gCheck .btn'), async () => {
      const parts = code.split('-'),
        // Read as a whole code is: small letters, dashes and O for 0 do not matter.
        typed = readCode(val('#gBack') + '0'.repeat(20));
      if (typed?.slice(0, 8) !== parts[a - 1] + parts[b - 1]) throw new Error(tx('garden.codeBackWrong'));
      await then();
    });
  };
  $('#gBack').focus();
}

// ---- The door ----

/** Opens a garden, then says so. */
type Then = () => void | Promise<void>;
/** The page asked for, behind the door it was given. */
const through = async (g: Garden, who: string, then: Then): Promise<void> => {
  await opened(g, who);
  await then();
};
const draftNote = (id: string): string => (waits(id) ? `<p class="notice mt">${h('garden.draftClosed')}</p>` : '');
function onSubmit(id: string, fn: () => Promise<void>, unopened: MessageKey): void {
  const f = $<HTMLFormElement>('#' + id);
  f.onsubmit = e => {
    e.preventDefault();
    void attempt($<HTMLButtonElement>('.btn', f), fn, unopened);
  };
  // With a button to open without typing, the keyboard of a phone stays down.
  if (!$('#gKeyBox')) $<HTMLInputElement>('input:not([hidden])', f).focus();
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
    if (here === location.hash) fatal((e as Error).message, navLinks(s));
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
  else if (g.pass) drawTheirs(g, still);
  else drawInvite(g);
}
/** The door over the page, for a form that is not to be left. True once my garden is open. */
export async function askDoor(): Promise<boolean> {
  if (mine()) return true;
  const { mine: v } = await readGardens(wire);
  if (!v) throw new Error(tx('garden.gone'));
  const g = document.createElement('dialog');
  g.innerHTML = `<h2>${h('garden.title')}</h2><p class="soft">${h('garden.doorHint')}</p>${openForm(v, `<button type="button" class="btn ghost" data-no>${h('common.cancel')}</button>`)}`;
  document.body.append(g);
  const leave = (): void => g.close();
  addEventListener('hashchange', leave);
  const done = new Promise<boolean>(r => {
    g.onclose = () => {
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
  const secret = inGarden(d);
  if (!isLocked(into)) return !secret || confirm(tx('garden.moveOutAsk')) ? into : null;
  const g = ofCat(into),
    who = g && whoOf(g);
  if (!secret) return confirm(tx('garden.moveInAsk')) ? into : null;
  return !who || confirm(tx('garden.moveSeen', { name: who })) ? into : null;
}

const openForm = (v: GardenView, more: string): string =>
  deviceButton(v.devices) + passForm('gOpen', passField('gPass', 'garden.pass'), h('garden.open'), more);
function wireOpen(v: GardenView, then: Then): void {
  onSubmit('gOpen', async () => through(await openMine(wire, seen, v, { passphrase: val('#gPass') }), '', then), 'garden.wrong');
  void wireDevice(v.id, v.devices, async s => {
    // Read again: one taken out from another device since this page was drawn opens nothing.
    const { mine: is } = await readGardens(wire);
    if (is?.id !== v.id) throw new Unopened();
    await through(await openMine(wire, seen, is, s), '', then);
  });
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
    `<div class="card mt" id="gMake"><p>${h('garden.intro')}</p><p class="mt">${h('garden.introApart')} ${h('garden.introMore')}</p><p class="notice mt">${h('garden.introWarn')}</p>${passForm('gCreate', newPassFields('garden.pass'), h('garden.next'), `<a class="btn ghost" href="#settings">${h('common.cancel')}</a>`)}</div>${offList(v)}`,
  );
  wireNewPass();
  onSubmit(
    'gCreate',
    async () => {
      const passphrase = newPass(),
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
/** `present`: my garden in use, which gives its place to the one brought back, and can be brought back in turn. */
function wireOff(present: string | null): void {
  for (const b of $$<HTMLButtonElement>('[data-back]'))
    b.onclick = () => {
      if (present && !confirm(tx('garden.offSwap', { days: GARDEN.binDays }))) return;
      void attempt(b, async () => {
        try {
          if (present) await wire.call('DELETE', `/garden/${present}`);
          await wire.call('POST', `/garden/${b.dataset.back}/restore`, {});
        } finally {
          forgetList();
          await redraw();
        }
      });
    };
}
/** Turns my garden off, open or not. */
export function turnOff(b: HTMLButtonElement, id: string): void {
  const n = ring()?.all.length ?? 0;
  if (!confirm((n > 1 ? tx('garden.offAll', { n }) + ' ' : '') + tx('garden.offAsk', { days: GARDEN.binDays }))) return;
  void attempt(b, async () => {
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
    `${draftNote(v.id)}<div class="card mt">${openForm(v, `<button type="button" class="chip" id="gForgot">${h('garden.forgot')}</button>`)}</div>${offList(all)}`,
  );
  wireOff(v.id);
  wireOpen(v, then);
  $('#gForgot').onclick = () => {
    $('.card').innerHTML =
      `<h2>${h('garden.forgot')}</h2><p class="soft mt">${h('garden.forgotHint')}</p>${passForm('gReset', `<label class="f" for="gCode">${h('garden.code')}</label><input type="text" id="gCode" required autocomplete="off" autocapitalize="characters" spellcheck="false">${newPassFields()}`, h('garden.open'))}${v.devices.length ? `<p class="hint">${h('garden.deviceStay')}</p>` : ''}<p class="hint mt2">${h('garden.forgotAll')} ${h('garden.offHint', { days: GARDEN.binDays })}</p><button type="button" class="chip" id="gOff">${h('garden.off')}</button>`;
    $('#gOff').onclick = e => turnOff(e.currentTarget as HTMLButtonElement, v.id);
    wireNewPass();
    onSubmit(
      'gReset',
      async () => {
        const passphrase = newPass(),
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
  app.innerHTML = frame(
    h('garden.of', { name: v.name }),
    `<div class="card mt">${deviceButton(v.devices)}${passForm('gOpen', passField('gPass', 'garden.pass'), h('garden.open'))}<p class="hint">${h('garden.forgotGuest', { name: v.name })}</p></div>`,
  );
  onSubmit('gOpen', async () => through(await openTheirs(wire, seen, v, val('#gPass')), v.name, then), 'garden.wrong');
  void wireDevice(v.id, v.devices, async s => {
    const is = (await readGardens(wire)).others.find(o => o.id === v.id);
    if (!is) throw new Error(tx('garden.gone'));
    await through(await openTheirs(wire, seen, is, s), is.name, then);
  });
}
function drawInvite(v: GuestView): void {
  app.innerHTML = frame(
    h('garden.of', { name: v.name }),
    `<div class="card mt"><p>${h('garden.inviteHint', { name: v.name })}</p>${passForm('gAccept', `<label class="f" for="gCode">${h('garden.inviteCode')}</label><input type="text" id="gCode" required autocomplete="off" autocapitalize="characters" spellcheck="false">${newPassFields('garden.passYours')}`, h('garden.accept'))}</div>`,
  );
  wireNewPass();
  onSubmit(
    'gAccept',
    async () => {
      const p = newPass();
      await through(await acceptInvite(wire, seen, v, val('#gCode'), p), v.name, () => go('g=' + v.id));
    },
    'garden.wrongInvite',
  );
}

/** #garden, or #garden=<id>: what is done with a garden, or with one locked category of mine, behind its door. */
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
  pageTitle(tx('garden.title'));
  if (!g.owner) drawTheirKeys(g, whoOf(g));
  else if (one && ring()!.others.length) drawCategory(g);
  else drawManage(g);
}
