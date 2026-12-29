// The garden's page (#garden, or #garden=<id> for one opened to me): closed, it asks for the passphrase; open, it shows the
// entries. What is open lives in this module's memory only. The address never changes inside, and says nothing of what is
// shown; the browser's « back » still goes from an entry to the list (the history keeps a number, nothing else).
import { esc, $, $$, app, busy, toast, val } from '../dom.ts';
import { sinceFields, sinceValue, syncSince } from '../form.ts';
import { h, tx, type MessageKey } from '../lang.ts';
import { fatal, footer, top } from '../layout.ts';
import { pageTitle } from '../list.ts';
import { go, redraw } from '../nav.ts';
import { dropHint, takePhotos } from '../drop.ts';
import { filesOf, shrink } from '../photo.ts';
import { known, navLinks, needSession } from '../session.ts';
import { longDate, sinceText } from '../words.ts';
import { GARDEN, type GardensView, type GardenView, type GuestView } from '../../../shared/garden.ts';
import { STATUSES, UNKNOWN, type Status } from '../../../shared/dream.ts';
import { deviceButton, wireDevice } from './device.ts';
import { newCode, newId, readCode, Unopened, weakness, type Bytes } from './crypto.ts';
import { during, unwatch, watch } from './lock.ts';
import { drawManage } from './manage.ts';
import {
  acceptInvite,
  changeKeys,
  Conflict,
  createGarden,
  Damaged,
  openMine,
  Older,
  openTheirs,
  readGardens,
  type Content,
  type Entry,
  type Garden,
  type PhotoItem,
} from './vault.ts';
import { seen, wire } from './wire.ts';

type Screen = { at: 'list' | 'manage' } | { at: 'entry'; id: string } | { at: 'form'; id: string | null };
/** A form as it stands: what is typed, the photos it keeps and those it adds. */
interface Form {
  id: string | null;
  /** Which form: another one of the same entry is another draft. */
  key: string;
  /** The entry's id, or the one a new entry will have: saved twice (an answer lost), it is there once. */
  at: string;
  /** The same for « keep both ». */
  copy: string;
  base: number;
  content: Omit<Content, 'photos' | 'updated'>;
  photos: PhotoItem[];
}
interface OpenForm extends Form {
  touched: boolean;
  saving: boolean;
  /** Photos chosen, being made smaller. */
  adding: Promise<void>;
  /** Why some could not be added while it was being saved: it is then not saved without them. */
  refused?: unknown;
}

let open: Garden | null = null,
  owner = '',
  screens: Screen[] = [{ at: 'list' }],
  /** The form on screen; `touched`: it holds something not saved. */
  form: OpenForm | null = null,
  /** Those not saved when their page or the garden closed: encrypted, in memory only. `key`: their form's. */
  drafts: { garden: string; key: string; sealed: Promise<Bytes[]> }[] = [];
const draftsOf = (garden: string): typeof drafts => drafts.filter(d => d.garden === garden);
const dropDraft = (key: string): void => void (drafts = drafts.filter(d => d.key !== key));
/** The photos already decrypted, by id: addresses that mean something to this page only. */
const pictures = new Map<string, string>();

/** The garden's address, mine or this one's. */
const here = (): string | null => {
  const q = new URLSearchParams(location.hash.slice(1));
  return q.has('garden') ? (q.get('garden') ?? '') : null;
};

// ---- Closing ----

/** Forgets the keys and everything shown. What was being written stays, encrypted. */
export function closeGarden(say = false): void {
  if (!open) return;
  putAside();
  open.close();
  open = null;
  form = null;
  homeward = false;
  screens = [{ at: 'list' }];
  for (const url of pictures.values()) URL.revokeObjectURL(url);
  pictures.clear();
  for (const d of $$<HTMLDialogElement>('dialog[data-garden]')) d.remove();
  unwatch();
  // A message may name an entry.
  $('#toast').classList.remove('on');
  $('#toast').textContent = '';
  // Nothing stays on screen while the next page comes, unless it is there already.
  $('main.garden')?.remove();
  if (here() === null) return;
  app.replaceChildren();
  void redraw();
  if (say) toast(tx('garden.closed'), 5000);
}
/** Encrypts the form on screen when it holds something not saved. */
function putAside(): void {
  if (!open?.owner || !form?.touched) return;
  readForm();
  const f = form,
    { id, key, at, copy, base, content } = f;
  // Begun with the garden's key in hand, before it is forgotten.
  drafts.push({
    garden: open.id,
    key,
    sealed: open.sealDraft(
      f.adding.then(() => ({
        x: { id, key, at, copy, base, content, photos: f.photos.map(p => (typeof p === 'string' ? p : null)) },
        photos: f.photos.filter(p => typeof p !== 'string'),
      })),
    ),
  });
  form = null;
}
addEventListener('hashchange', () => {
  if (here() !== (open?.owner ? '' : open?.id)) closeGarden();
});
addEventListener('pagehide', () => {
  if (!open) return;
  closeGarden();
  app.replaceChildren();
});
addEventListener('pageshow', e => {
  if (e.persisted && here() !== null) void redraw();
});
addEventListener('beforeunload', e => {
  if (form?.touched || drafts.length) e.preventDefault();
});
addEventListener('popstate', () => {
  if (here() === null || !open) return;
  const n = homeward ? 0 : ((history.state as { garden?: number } | null)?.garden ?? 0);
  homeward = false;
  putAside();
  form = null;
  screens.length = Math.min(screens.length, n + 1);
  draw();
});
/** Goes to a screen inside; « back » comes back from it. */
export function enter(s: Screen): void {
  screens.push(s);
  history.pushState({ garden: screens.length - 1 }, '', location.hash);
  draw();
  scrollTo(0, 0);
}
/** Back to the list, whatever the depth, and wherever the browser's history lands. */
let homeward = false;
function home(): void {
  form = null;
  homeward = screens.length > 1;
  if (homeward) history.go(1 - screens.length);
  else draw();
}

// ---- What went wrong, in words ----

const said = (e: unknown, unopened: MessageKey): Error => {
  if (e instanceof Unopened) return new Error(tx(unopened));
  if (e instanceof Older) return new Error(tx('garden.older'));
  if (e instanceof Conflict) return new Error(tx(e.theirs ? 'garden.changedElsewhere' : 'garden.binGone'));
  // Once closed, nothing is named any more.
  if (e instanceof Damaged) return new Error(e.message && open ? tx('garden.damaged', { title: e.message }) : tx('garden.damagedAny'));
  return e as Error;
};
/** Runs what a button asks for; `unopened`: what to say when the passphrase or the code is not the right one. */
export const attempt = (b: HTMLButtonElement | null, fn: () => Promise<void>, unopened: MessageKey = 'garden.closed'): Promise<void> =>
  busy(b, () =>
    during(fn).catch(e => {
      throw said(e, unopened);
    }),
  );

// ---- Pieces of page, shared with manage.ts ----

const frame = (title: string, inner: string, more = ''): string =>
  `${top(navLinks(known()))}<main class="wrap narrow garden"><div class="row between"><h1>${title}</h1>${more}</div>${inner}</main>${footer()}`;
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

// ---- Closed: making, opening, accepting ----

export async function viewGarden(which: string): Promise<void> {
  const s = await needSession();
  if (!s || here() !== which) return;
  if (open && which === (open.owner ? '' : open.id)) {
    // Drawn again (another language): the form keeps what is typed.
    if (form) readForm();
    draw();
    return;
  }
  let v: GardensView;
  try {
    v = await readGardens(wire);
  } catch (e) {
    if (here() === which) fatal((e as Error).message, navLinks(s));
    return;
  }
  if (here() !== which || open) return;
  pageTitle(tx('garden.title'));
  if (!which) {
    if (v.mine) drawClosed(v.mine, v);
    else drawNone(v);
    return;
  }
  const theirs = v.others.find(o => o.id === which);
  if (!theirs) fatal(tx('garden.gone'), navLinks(s));
  else if (theirs.pass) drawTheirs(theirs);
  else drawInvite(theirs);
}
const draftNote = (id: string): string => (draftsOf(id).length ? `<p class="notice mt">${h('garden.draftClosed')}</p>` : '');
function opened(g: Garden, name = ''): void {
  // The page was left while it opened, or it was opened another way meanwhile.
  if (open || here() !== (g.owner ? '' : g.id)) {
    g.close();
    return;
  }
  open = g;
  owner = name;
  screens = [{ at: 'list' }];
  history.replaceState(null, '', location.hash);
  watch(() => closeGarden(true));
  // A refusal shown a moment ago (the wrong passphrase) has been answered.
  $('#toast').classList.remove('on');
  draw();
}
function onSubmit(id: string, fn: () => Promise<void>, unopened: MessageKey): void {
  const f = $<HTMLFormElement>('#' + id);
  f.onsubmit = e => {
    e.preventDefault();
    void attempt($<HTMLButtonElement>('.btn', f), fn, unopened);
  };
  // With a button to open without typing, the keyboard of a phone stays down.
  if (!$('#gKeyBox')) $<HTMLInputElement>('input:not([hidden])', f).focus();
}

function drawNone(v: GardensView): void {
  app.innerHTML = frame(
    h('garden.title'),
    `<div class="card mt" id="gMake"><p>${h('garden.intro')}</p><p class="mt">${h('garden.introApart')}</p><p class="notice mt">${h('garden.introWarn')}</p>${passForm('gCreate', newPassFields('garden.pass'), h('garden.next'), `<a class="btn ghost" href="#settings">${h('common.cancel')}</a>`)}</div>${offList(v)}`,
  );
  wireNewPass();
  onSubmit(
    'gCreate',
    async () => {
      const passphrase = newPass(),
        code = newCode();
      askCode($('#gMake'), code, 'garden.create', async () => opened(await createGarden(wire, seen, passphrase, code)));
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
          await redraw();
        }
      });
    };
}
/** Turns my garden off, open or not. */
export function turnOff(b: HTMLButtonElement, id: string): void {
  if (!confirm(tx('garden.offAsk', { days: GARDEN.binDays }))) return;
  void attempt(b, async () => {
    await wire.call('DELETE', `/garden/${id}`);
    closeGarden();
    go('settings');
    toast(tx('garden.offDone'));
  });
}
function drawClosed(v: GardenView, all: GardensView): void {
  app.innerHTML = frame(
    h('garden.title'),
    `${draftNote(v.id)}<div class="card mt">${deviceButton(v.devices)}${passForm('gOpen', passField('gPass', 'garden.pass'), h('garden.open'), `<button type="button" class="chip" id="gForgot">${h('garden.forgot')}</button>`)}</div>${offList(all)}`,
  );
  wireOff(v.id);
  onSubmit('gOpen', async () => opened(await openMine(wire, seen, v, { passphrase: val('#gPass') })), 'garden.wrong');
  void wireDevice(v.id, v.devices, async s => {
    // Read again: one taken out from another device since this page was drawn opens nothing.
    const { mine } = await readGardens(wire);
    if (mine?.id !== v.id) throw new Unopened();
    opened(await openMine(wire, seen, mine, s));
  });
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
        const { mine } = await readGardens(wire);
        if (mine) opened(await openMine(wire, seen, mine, { passphrase }));
        toast(tx('garden.passChanged'));
      },
      'garden.wrongCode',
    );
  };
}
function drawTheirs(v: GuestView): void {
  app.innerHTML = frame(
    h('garden.of', { name: v.name }),
    `<div class="card mt">${deviceButton(v.devices)}${passForm('gOpen', passField('gPass', 'garden.pass'), h('garden.open'))}<p class="hint">${h('garden.forgotGuest', { name: v.name })}</p></div>`,
  );
  onSubmit('gOpen', async () => opened(await openTheirs(wire, seen, v, val('#gPass')), v.name), 'garden.wrong');
  void wireDevice(v.id, v.devices, async s => {
    const theirs = (await readGardens(wire)).others.find(o => o.id === v.id);
    if (!theirs) throw new Error(tx('garden.gone'));
    opened(await openTheirs(wire, seen, theirs, s), theirs.name);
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
      opened(await acceptInvite(wire, seen, v, val('#gCode'), p), v.name);
    },
    'garden.wrongInvite',
  );
}

// ---- Open ----

const lines = (s: string): string => (s ? `<p class="text mt">${esc(s)}</p>` : '');
/** « En cours · J'en rêve depuis environ 10 ans » */
const small = (c: Content): string => [tx(`status.${c.status}`), sinceText(c.since)].filter(Boolean).join(' · ');

/** Draws again after something that took time: a form begun meanwhile is left alone. */
export function refresh(): void {
  if (screens.at(-1)!.at !== 'form') draw();
}
export function draw(): void {
  if (!open) return;
  // A device being turned on is given up when the page changes.
  open.dropKey();
  // What is typed goes with the page: it is taken first.
  readForm();
  const g = open,
    s = screens.at(-1)!,
    title = g.owner ? h('garden.title') : h('garden.of', { name: owner });
  // The browser's title and history never say what is read.
  pageTitle(tx('garden.title'));
  const shut = `<button type="button" class="btn ghost sm" id="gClose">${h('garden.close')}</button>`;
  const page = (inner: string): void => {
    app.innerHTML = frame(title, inner, shut);
    $('#gClose').onclick = () => closeGarden();
    for (const b of $$('[data-home]')) b.onclick = () => history.back();
  };
  const e = s.at === 'entry' ? g.entries.get(s.id) : undefined;
  if (s.at === 'form' && g.owner) drawForm(g, s.id, page);
  else if (s.at === 'manage') drawManage(g, page, owner);
  else if (e) drawEntry(g, e, page);
  else drawList(g, page);
}
export const backLink = (): string => `<p><button type="button" class="link" data-home>‹ ${h('garden.back')}</button></p>`;

function drawList(g: Garden, page: (inner: string) => void): void {
  const { lost, index, older } = g.wrong,
    all = [...g.entries.values()].sort((a, b) => b.content.created.localeCompare(a.content.created));
  const chip = (id: string, label: MessageKey): string =>
    g.owner && !index ? `<div class="row"><button type="button" class="btn ghost sm" id="${id}">${h(label)}</button></div>` : '';
  const bad = [
    index && h('garden.indexBad'),
    lost.length && h('garden.lost', { n: lost.length }) + (older ? '' : chip('gForget', 'garden.forget')),
    older && h('garden.older') + chip('gOlder', 'garden.olderAccept'),
  ].filter(Boolean);
  page(
    `${bad.map(t => `<div class="notice mt" role="alert">${t}</div>`).join('')}${draftsOf(g.id)
      .map(
        d =>
          `<div class="notice mt">${h('garden.draft')}<div class="row"><button type="button" class="btn sm" data-resume="${esc(d.key)}">${h('garden.draftResume')}</button><button type="button" class="btn ghost sm" data-drop="${esc(d.key)}">${h('garden.draftDrop')}</button></div></div>`,
      )
      .join(
        '',
      )}<div class="row mt">${g.owner ? `<button type="button" class="btn" id="gAdd">${h('common.add')}</button>` : `<span class="soft">${h('garden.readOnly')}</span>`}<button type="button" class="btn ghost" id="gManage">${h('garden.manage')}</button></div>${
      all.length
        ? `<ul class="people">${all.map(e => `<li><button type="button" data-entry="${esc(e.id)}"><b>${esc(e.content.title)}</b><small>${esc(small(e.content))}</small></button></li>`).join('')}</ul>`
        : `<p class="soft mt2">${h('garden.empty')}</p>`
    }<p class="hint mt2">${h('garden.closesAlone')}</p>`,
  );
  $('#gManage').onclick = () => enter({ at: 'manage' });
  if ($('#gAdd')) $('#gAdd').onclick = () => enter({ at: 'form', id: null });
  for (const b of $$('[data-entry]')) b.onclick = () => enter({ at: 'entry', id: b.dataset.entry! });
  for (const b of $$<HTMLButtonElement>('[data-resume]'))
    b.onclick = () =>
      attempt(b, async () => {
        const key = b.dataset.resume!,
          sealed = drafts.find(d => d.key === key)?.sealed;
        if (!sealed) return draw();
        const { draft: d, photos } = await g.openDraft<Omit<Form, 'photos'> & { photos: (string | null)[] }>(await sealed);
        // Another page of the garden was opened meanwhile: the draft stays.
        if (open !== g || screens.at(-1)!.at !== 'list' || !drafts.some(x => x.key === key)) return;
        dropDraft(key);
        // A new key: the form it comes from may still be on its way to the server, without what is added now.
        form = {
          ...d,
          key: newId(),
          photos: d.photos.map(p => p ?? photos.shift()!),
          touched: true,
          saving: false,
          adding: Promise.resolve(),
        };
        enter({ at: 'form', id: d.id });
      });
  for (const b of $$('[data-drop]'))
    b.onclick = () => {
      if (!confirm(tx('garden.draftDropAsk'))) return;
      dropDraft(b.dataset.drop!);
      draw();
    };
  if ($('#gForget'))
    $('#gForget').onclick = ev => {
      if (!confirm(tx('garden.forgetAsk', { n: lost.length }))) return;
      void attempt(ev.currentTarget as HTMLButtonElement, async () => {
        await g.forget();
        refresh();
      });
    };
  if ($('#gOlder'))
    $('#gOlder').onclick = () => {
      if (!confirm(tx('garden.olderAsk'))) return;
      g.acceptOlder();
      draw();
    };
}

/** Shows the photos of the page: each is asked for, decrypted, and kept while the garden is open. */
function showPhotos(g: Garden, fresh: PhotoItem[] = []): void {
  for (const box of $$('[data-photo]')) {
    const key = box.dataset.photo!;
    void (async () => {
      let src = pictures.get(key);
      if (!src) {
        const bytes = /^\d+$/.test(key) ? (fresh[Number(key)] as Bytes) : await g.photo(key);
        if (open !== g || !box.isConnected) return;
        src = pictures.get(key) ?? URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
        // One not saved yet has no id: its address goes with the page.
        if (!/^\d+$/.test(key)) pictures.set(key, src);
        else pictures.set(`new:${src}`, src);
      }
      const img = new Image();
      img.alt = '';
      img.src = src;
      box.prepend(img);
    })().catch(() => {
      if (box.isConnected) box.insertAdjacentHTML('afterbegin', `<p class="hint">${h('garden.photoBad')}</p>`);
    });
  }
}

function drawEntry(g: Garden, e: Entry, page: (inner: string) => void): void {
  const c = e.content;
  page(
    `${backLink()}<h2 class="mt gtitle">${esc(c.title)}</h2><p class="soft">${esc(small(c))}</p>${lines(c.text)}${c.photos.map(p => `<div class="gphoto" data-photo="${esc(p)}"></div>`).join('')}${
      g.owner
        ? `<div class="row mt2"><button type="button" class="btn ghost" id="gEdit">${h('dream.edit')}</button><button type="button" class="chip" id="gDelete">${h('form.delete')}</button></div>`
        : ''
    }`,
  );
  showPhotos(g);
  if (!g.owner) return;
  $('#gEdit').onclick = () => enter({ at: 'form', id: e.id });
  $('#gDelete').onclick = ev => {
    const from = screens.at(-1);
    return attempt(ev.currentTarget as HTMLButtonElement, async () => {
      try {
        await g.remove(e.id, e.version);
      } catch (x) {
        if (!(x instanceof Conflict)) throw x;
        refresh();
        throw new Error(tx('garden.changedElsewhere'));
      }
      if (open !== g) return;
      // Another page may have been opened meanwhile.
      if (screens.at(-1) === from) home();
      else refresh();
      toast(tx('garden.deleted', { days: GARDEN.binDays }), 4000, false, () => {
        if (open === g)
          void attempt(null, async () => {
            await g.restore(e.id);
            refresh();
          });
      });
    });
  };
}

/** Takes what is typed from the page into `form`. */
function readForm(): void {
  if (!form || !$('#gardenForm')) return;
  form.content = {
    title: val('#gTitle').trim(),
    text: $<HTMLTextAreaElement>('#gText').value,
    since: sinceValue(),
    status: val('#gStatus') as Status,
    created: form.content.created,
  };
}
function drawForm(g: Garden, id: string | null, page: (inner: string) => void): void {
  const e = id ? g.entries.get(id) : undefined;
  if (!form || form.id !== id) {
    const c = e?.content;
    form = {
      id,
      key: newId(),
      at: id ?? newId(),
      copy: newId(),
      base: e?.version ?? 0,
      content: {
        title: c?.title ?? '',
        text: c?.text ?? '',
        since: c?.since ?? UNKNOWN,
        status: c?.status ?? 'someday',
        created: c?.created ?? new Date().toISOString(),
      },
      photos: [...(c?.photos ?? [])],
      touched: false,
      saving: false,
      adding: Promise.resolve(),
    };
  }
  const f = form,
    { content: c, photos } = f;
  page(`${backLink()}<form id="gardenForm" autocomplete="off">
  <label class="f" for="gTitle">${h('garden.titleField')}</label><input type="text" id="gTitle" required maxlength="${GARDEN.title}" value="${esc(c.title)}" autocomplete="off" spellcheck="false">
  <label class="f" for="gText">${h('garden.textField')}</label><textarea id="gText" rows="7" maxlength="${GARDEN.text}" autocomplete="off" spellcheck="false">${esc(c.text)}</textarea>
  ${sinceFields(c.since)}
  <label class="f" for="gStatus">${h('form.status')}</label><select id="gStatus">${STATUSES.map(s => `<option value="${s}" ${s === c.status ? 'selected' : ''}>${h(`status.${s}`)}</option>`).join('')}</select>
  <p class="f gf">${h('garden.photos')}</p><div class="gphotos">${photos.map((p, i) => `<div class="ph" data-photo="${typeof p === 'string' ? esc(p) : i}"><button type="button" class="x" data-off="${i}" aria-label="${h('garden.photoRemove', { n: i + 1 })}">×</button></div>`).join('')}</div>
  <label class="btn ghost file mt">${h('garden.photoAdd')}<input type="file" id="gFile" accept="image/*" multiple></label>${dropHint()}
  <div class="row mt2"><button class="btn">${h('common.save')}</button><button type="button" class="btn ghost" id="gCancel">${h('common.cancel')}</button></div></form>`);
  syncSince();
  showPhotos(g, photos);
  const el = $<HTMLFormElement>('#gardenForm');
  // Never by its address: the server would see it.
  takePhotos(el, '#gFile', { web: false });
  el.addEventListener('input', () => {
    f.touched = true;
    syncSince();
  });
  const again = (): void => {
    f.touched = true;
    readForm();
    draw();
  };
  for (const b of $$('[data-off]'))
    b.onclick = () => {
      photos.splice(Number(b.dataset.off), 1);
      again();
    };
  $<HTMLInputElement>('#gFile').onchange = ev => {
    const files = filesOf(ev.target as HTMLInputElement);
    f.touched = true;
    const add = f.adding.then(async () => {
      if (photos.length + files.length > GARDEN.photos) throw new Error(tx('garden.photosMax', { max: GARDEN.photos }));
      const lighter: Bytes[] = [];
      for (const x of files) lighter.push(new Uint8Array(await (await shrink(x)).arrayBuffer()));
      photos.push(...lighter);
      if (open === g && form === f && !f.saving) again();
    });
    f.adding = add.catch(e => {
      if (f.saving) f.refused = e;
    });
    void attempt(null, () => add);
  };
  $('#gCancel').onclick = () => {
    if (f.touched && !confirm(tx('garden.draftDropAsk'))) return;
    form = null;
    history.back();
  };
  el.onsubmit = ev => {
    ev.preventDefault();
    void attempt($<HTMLButtonElement>('.row .btn', el), async () => {
      readForm();
      // Nothing typed while it is sent, which would go away with the form.
      el.inert = f.saving = true;
      try {
        await f.adding;
        if (f.refused) throw f.refused;
        await g.save(f.at, f.base, f.content, photos);
      } catch (x) {
        f.saving = false;
        f.refused = undefined;
        // Drawn again, with the photos that came meanwhile.
        if (open === g && form === f) draw();
        if (!(x instanceof Conflict)) throw x;
        if (open === g && form === f) askConflict(g, f, x.theirs);
        return;
      }
      done(g, f, () => history.back());
      if (open === g) toast(tx('garden.saved'));
    });
  };
}
/** A form is saved: it goes, or the draft it became when its page was left; what is on screen since is not touched. */
function done(g: Garden, f: OpenForm, leave: () => void): void {
  dropDraft(f.key);
  if (open !== g) return;
  if (form === f) {
    form = null;
    leave();
  } else refresh();
}

/** The same entry changed on another device: both are there to read, and nothing goes away without being asked. */
function askConflict(g: Garden, f: OpenForm, theirs: Entry | null): void {
  const d = document.createElement('dialog');
  d.dataset.garden = '';
  d.innerHTML = `<h2>${h('garden.conflict')}</h2><p class="mt">${h(theirs ? 'garden.conflictHint' : 'garden.conflictGone')}</p>${
    theirs
      ? `<div class="card mt"><b>${esc(theirs.content.title)}</b><p class="soft">${esc(small(theirs.content))}</p>${lines(theirs.content.text)}<p class="soft">${h('garden.photoCount', { n: theirs.content.photos.length })}</p></div>`
      : ''
  }<div class="row mt"><button type="button" class="btn" id="gBoth">${h(theirs ? 'garden.keepBoth' : 'garden.keepMine')}</button>${theirs ? `<button type="button" class="btn ghost" id="gOver">${h('garden.overwrite')}</button>` : ''}<button type="button" class="btn ghost" id="gStay">${h('common.cancel')}</button></div>`;
  document.body.append(d);
  d.onclose = () => d.remove();
  const over = (missing = 0): void => {
    d.close();
    done(g, f, home);
    if (open === g) toast(missing ? tx('garden.photosGone', { n: missing }) : tx('garden.saved'), missing ? 6000 : 2600);
  };
  const send =
    (fn: () => Promise<void>) =>
    (ev: Event): Promise<void> =>
      attempt(ev.currentTarget as HTMLButtonElement, async () => {
        // The dialog may be closed meanwhile (Escape, twice): what it sends is the form, which waits.
        const el = $<HTMLFormElement>('#gardenForm');
        if (el) el.inert = true;
        try {
          await fn();
        } finally {
          if (el) el.inert = false;
        }
      });
  $('#gStay', d).onclick = () => d.close();
  $('#gBoth', d).onclick = send(async () => over((await g.saveCopy(f.content, f.photos, f.copy)).missing));
  if (theirs)
    $('#gOver', d).onclick = send(async () => {
      // On what was just shown: changed yet again, it is asked again. A photo the other device took away stays away.
      const left = f.photos.filter(p => typeof p !== 'string' || theirs.content.photos.includes(p));
      try {
        await g.save(theirs.id, theirs.version, f.content, left);
      } catch (x) {
        if (!(x instanceof Conflict)) throw x;
        d.close();
        if (open === g && form === f) askConflict(g, f, x.theirs);
        return;
      }
      over(f.photos.length - left.length);
    });
  d.showModal();
}
