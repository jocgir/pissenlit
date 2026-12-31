// A dream's page: its picture, since when, its steps, its discussion (talk.ts); for its owner, the journal, who sees it, and the
// day it comes true. Its owner changes each thing where it is read (fields.ts).
import type { Dream, ListView, Photo, Step } from '../../shared/api.ts';
import { LIMITS, memories, placeIn, type PhotoKind } from '../../shared/dream.ts';
import { $, $$, app, busy, esc, oops, toast } from './dom.ts';
import { dropHint, pastePhoto, settle, takePhotos } from './drop.ts';
import { fly } from './dandelion.ts';
import { readDraft } from './drafts.ts';
import { allOf, facts, fieldsOf, type Fields } from './fields.ts';
import { keepTyped, typedFiles, typedOn } from './garden/extras.ts';
import { refused, writes } from './api.ts';
import { decryptOf, garden, holder, mine, onClose, whoOf } from './garden/open.ts';
import { dreamNow, inGarden } from './garden/source.ts';
import { viewDoor } from './garden/door.ts';
import { bindLockedTalk, pressing } from './garden/talk.ts';
import { h, tx } from './lang.ts';
import { discard } from './inbox.ts';
import { bindInPlace, editable, editing, letGo, unsaved } from './inplace.ts';
import { fatal, footer, top } from './layout.ts';
import { noteReaders, outdated, readers, willRead } from './journal.ts';
import { open, pageTitle } from './list.ts';
import { go, redraw } from './nav.ts';
import { arrange, gallery } from './gallery.ts';
import { orderHint } from './order.ts';
import { filesOf, sendPhotos } from './photo.ts';
import { reducedMotion, roll, thrifty } from './rotate.ts';
import {
  aboutGarden,
  addNote,
  already,
  asOf,
  asSomeone,
  behind,
  changeSteps,
  closedGarden,
  dropTime,
  forgetList,
  href,
  keepNote,
  removeNote,
  see,
  update,
  type Place,
} from './store.ts';
import { bindTalk, reactionPlace, readersNow, talkPlace } from './talk.ts';
import { oddsGiven, showOdds } from './odds.ts';
import { changing, inTurn, orderSteps, stepHandle } from './steps.ts';
import { askTime, choose, NEW_TIME, NOT_ASKED, photosShown, saidAlready, timeName, timeShown, timesSection } from './times.ts';
import { beside, bindSteps, fromAll, hush, keepWay, missed, place, skip, stepping, steps as ways } from './trail.ts';
import { allTitle, categoryOf, cover, dueOf, LOCKED, longDate, picture, sinceDetail, sinceOf, whoSees } from './words.ts';

/** The photos on their way: one lot after the other. */
let sending: Promise<void> = Promise.resolve();
/** How many lots are not over. */
let lots = 0;
/** What the fields of a new step and of a new note held, for the page being drawn again. */
let held: [string, string][] = [];
/** Draws the page again with what was being typed. */
function keeping(redraw: () => void): void {
  const alone = $<HTMLInputElement>('#noteAlone')?.checked;
  held = $$<HTMLInputElement>('.add :is(input, textarea)').map(e => [e.closest('form')!.id, e.value]);
  redraw();
  held = [];
  // Never back to « others read it » behind one's back.
  if (alone && $('#noteAlone') && !$<HTMLInputElement>('#noteAlone').checked) $('#noteAlone').click();
}
/** Before what is open takes its place again: the words of a step that is gone go in one of these fields, if it is free. */
function putBack(): void {
  for (const [id, v] of held) {
    const e = $<HTMLInputElement>(`#${id} :is(input, textarea)`);
    if (e) e.value = v;
  }
}

/** Shows these photos in the big frame, or the dream's drawing without any; `stay`: the same ones, from where they were. */
function show(d: Dream, photos: Photo[], stay = false): void {
  const big = $('#big');
  if (photos.length)
    gallery(big, photos, {
      stay,
      busy: () => lots > 0 || !!$<HTMLDetailsElement>('#arrange')?.open,
      // One of a locked category, until it is decrypted.
      closed: p => inGarden(d) && !p.url.startsWith('blob:'),
    });
  else big.innerHTML = `<div class="ph">${picture(cover(d))}</div>`;
}
/** Turns the big picture to the first of other photos, as the tiles do, then shows them all. */
async function turn(d: Dream, photos: Photo[]): Promise<void> {
  const big = $('#big'),
    ph = $('.ph', big),
    img = new Image();
  img.alt = '';
  img.src = photos[0]?.url ?? cover(d);
  await img.decode().catch(() => {});
  if (!ph?.isConnected) return;
  const then = (): void => {
    if (big.isConnected) show(d, photos);
  };
  if (reducedMotion().matches) then();
  else {
    // One frame, whichever photo of the strip was there.
    big.innerHTML = `<div class="ph">${picture($<HTMLImageElement>('li:not([inert]) img', big)?.src ?? $<HTMLImageElement>('img', ph).src)}</div>`;
    roll($('.ph', big), img, then);
  }
}
const lines = (s: string): string => `<p class="text" data-says>${esc(s)}</p>`;

/** `own`: they are ticked, moved, added, removed; `f`: their words are changed, which those of a dream come true still are. */
const steps = (d: Dream, own: boolean, f?: Fields): string =>
  `<section><h2>${h('dream.steps')}</h2><ul class="steps" ${own && d.steps.length > 1 ? 'data-order="grip"' : ''}>${d.steps
    .map(
      (s, i, all) =>
        `<li>${own ? stepHandle(s, i, all) : ''}${
          f
            ? `<div class="chk"><label class="tick"><input type="checkbox" data-step="${i}" aria-label="${esc(s.text)}" ${s.done ? 'checked' : ''} ${own ? '' : 'disabled'}></label>${editable(f.steps[i], `<span data-says>${esc(s.text)}</span>`)}</div>`
            : `<label class="chk"><input type="checkbox" data-step="${i}" ${s.done ? 'checked' : ''} disabled><span>${esc(s.text)}</span></label>`
        }${own ? `<button type="button" class="x" data-unstep="${i}" aria-label="${h('dream.removeStep', { name: s.text })}">×</button>` : ''}</li>`,
    )
    .join(
      '',
    )}</ul>${own && d.steps.length > 1 ? `<p class="hint">${orderHint()}</p>` : ''}${own ? `<form class="add" id="addStep"><input type="text" maxlength="200" aria-label="${h('dream.newStep')}" placeholder="${h('dream.newStep')}" required><button class="btn ghost">${h('common.add')}</button></form>` : ''}</section>`;
const journal = (d: Dream, list: ListView, f: Fields): string =>
  `<section><h2>${h('dream.journal')}</h2>${d
    .own!.notes.map(
      (n, i) =>
        `<div class="note"><div class="row between"><small>${esc(longDate(n.created))}</small><button type="button" class="x" data-unnote="${esc(n.id)}" aria-label="${h('dream.removeNote', { when: longDate(n.created) })}">×</button></div>${editable(f.notes[i], lines(n.text))}${inGarden(d) ? '' : noteReaders(d, list, n)}</div>`,
    )
    .join(
      '',
    )}<form class="add" id="addNote"><textarea rows="2" maxlength="4000" aria-label="${h('dream.newNote')}" placeholder="${h('dream.newNote')}" required></textarea><button class="btn ghost">${h('dream.addNote')}</button></form>${noteTo(d, list)}</section>`;
/** Under the field of a new note: who will read it, and the box that keeps it for oneself; or that nobody does. */
function noteTo(d: Dream, list: ListView): string {
  const to = inGarden(d) ? [] : readers(d, list);
  return !to.length
    ? `<p class="hint">${h(inGarden(d) ? 'garden.journalHint' : 'dream.journalHint')}</p>`
    : `<p class="hint" id="noteTo" aria-live="polite">${esc(willRead(to, false))}</p><label class="chk"><input type="checkbox" id="noteAlone"><span>${h('note.alone')}</span></label>`;
}
/** The journal of someone else's dream, as far as they let it be read. */
const given = (d: Dream): string =>
  d.journal?.length
    ? `<section><h2>${h('dream.journal')}</h2>${d.journal.map(n => `<div class="note"><small>${esc(longDate(n.created))}</small>${lines(n.text)}</div>`).join('')}<p class="hint">${h('journal.given')}</p></section>`
    : '';
/** Who sees a dream of a locked category of mine, in a sentence. Plain text. */
const gardenSees = (d: Dream): string => {
  const g = holder(d.id),
    name = g && whoOf(g);
  return name ? tx('garden.sees', { name }) : tx('garden.seesNobody');
};

/** What the page shows: its dream, and what it says of the list. Nothing of a locked category once it is closed. */
let onPage: { d: Dream; around: string } | null = null;
onClose(() => {
  if (onPage && inGarden(onPage.d)) onPage = null;
});
/** Which page this is: counted each time one is asked for, a dream's or not. */
let visit = 0;
addEventListener('hashchange', () => {
  visit++;
  onPage = null;
});
/** What a dream's page says of its list: who it is shared with, and the category. */
const aroundOf = (d: Dream, l: ListView): string => JSON.stringify([l.name, l.own, categoryOf(l, d)]);
/** All that a dream says on its page: not where a photo is, which changes once it is decrypted, nor what only the lists show. */
const told = (d: Dream): string =>
  JSON.stringify({ ...d, unread: null, own: d.own && { ...d.own, updated: null, rank: null } }, function (this: object, k, v: unknown) {
    return k === 'url' && 'author' in this ? null : v;
  });
/** Whether something is being typed, chosen or saved on this page, or read of it by the keyboard: it is not drawn again meanwhile. */
function inUse(): boolean {
  if (writes.going || changing() || editing() || pressing() || lots) return true;
  if ($('dialog[open], .reacting, html[data-holding]') || getSelection()?.isCollapsed === false) return true;
  const on = document.activeElement;
  if (on?.closest('main') && !on.closest('.ways')) return true;
  if ($$<HTMLTextAreaElement>('.add :is(input, textarea), #say textarea').some(e => !!e.value.trim())) return true;
  return !!$('#arrange[open], #noteAlone:checked, #flip[data-on="1"]');
}
/** How often a page in use is looked at again. */
const AGAIN = 1000;
/**
 * A page drawn from a list already there: that list is read again, and what changed is shown. No longer among the dreams, it goes
 * at once, as if it was just asked for; what is being typed is never drawn over.
 */
async function check(p: Place, id: string, nav: string, bar: string): Promise<void> {
  const mine = visit,
    own = p.kind === 'mine',
    /** The address changes a moment before its event. */
    still = (): boolean => visit === mine && location.hash === href(p, 'd', id);
  try {
    if (!(await behind(p)) || !still()) return;
  } catch (e) {
    if (!still()) return;
    // No answer: what was read of my own list is still good. Someone else's may no longer be shared: once, and without asking again.
    if (own && (!refused(e) || inUse())) return;
    hush();
    document.title = tx('layout.appName');
    if (p.kind === 'garden') void redraw();
    else fatal((e as Error).message, nav);
    return;
  }
  for (; still(); await new Promise(r => setTimeout(r, AGAIN))) {
    const l = already(p),
      d = l?.dreams.find(x => x.id === id);
    // No longer open to the person whose eyes these are: as on their own page, it goes.
    if (!l && p.kind === 'as' && p.of && onPage?.d.id === id) {
      hush();
      document.title = tx('layout.appName');
      return void redraw();
    }
    // Changed from here meanwhile, in a way that the list is to be read again for: the page has the answer.
    if (!l || !onPage || onPage.d.id !== id) return;
    if (!d) {
      if (own && inUse()) continue;
      missed(p, id);
      document.title = tx('layout.appName');
      return void redraw();
    }
    if (told(d) === told(onPage.d) && aroundOf(d, l) === onPage.around) return place(l);
    // Who reads a message is not in it: said now, even while it is being typed.
    readersNow(d, l);
    if (inUse()) continue;
    keepWay();
    draw(p, d, l, nav, bar);
    return;
  }
}
/** The first photos of the dreams before and after, before they are asked for; those of a locked category only in its own memory. */
function ahead(): void {
  const mine = visit;
  // Not for those gone through quickly.
  setTimeout(() => {
    if (visit !== mine || thrifty()) return;
    for (const d of beside()) {
      const first = photosShown(d)[0];
      if (!first) continue;
      if (inGarden(d)) void decryptOf(d.id, [first]);
      else new Image().src = first.url;
    }
  }, 100);
}

export async function viewDream(from: Place, id: string): Promise<void> {
  visit++;
  const p = asOf(from, { dream: id });
  // From one dream to the next, at once: from the list already there, which is read again behind.
  const there = stepping(id) ? already(p) : null,
    quick = there?.dreams.some(x => x.id === id) ? there : null,
    o = await open(p, quick ? async () => quick : undefined);
  if (!o) return;
  const then = (): void => {
    if (quick) void check(p, id, o.nav, o.bar);
    ahead();
  };
  const d = o.list.dreams.find(x => x.id === id);
  if (!d) {
    if (skip(p, id, o.list)) return;
    // The page of a dream of the garden, loaded again: it cannot tell. Hidden, the garden is not named.
    if (o.list.categories.some(c => c.locked)) return viewDoor('');
    if (asSomeone(p) && !mine()) {
      const here = location.hash;
      await aboutGarden(p);
      if (here !== location.hash) return;
      if (closedGarden()) return viewDoor('');
    }
    fatal(tx('dream.gone'), o.nav);
    return;
  }
  if (!inGarden(d)) {
    draw(p, d, o.list, o.nav, o.bar);
    then();
    return;
  }
  if (p.kind === 'as') {
    // What is being typed on my own page of it stays there.
    draw(p, d, o.list, o.nav, o.bar);
    then();
    return photosBad(d);
  }
  const here = location.hash,
    credited = typedOn(d).cPhoto,
    of = d.times.find(t => t.photos.some(x => x.id === credited));
  if (of) choose(id, of.id);
  const askAgain = draw(p, d, o.list, o.nav, o.bar);
  then();
  // The question that was open when the garden closed; not when it was answered just then, and its photos sent.
  const t = typedOn(d);
  if (t.done) {
    if (saidAlready(d, t) && !typedFiles(d).length) keepTyped(d, NOT_ASKED, [], null);
    else askAgain?.();
  }
  const credit = photosShown(d).findIndex(x => x.id === typedOn(d).cPhoto);
  if (credit >= 0) $$('#arrange [data-do="credit"]')[credit]?.click();
  await photosBad(d, here);
}
/** Says when photos of a locked dream do not open, once all were tried. */
async function photosBad(d: Dream, here = location.hash): Promise<void> {
  if (!(await decryptOf(d.id, [...d.photos, ...memories(d)])) && garden() && here === location.hash)
    toast(tx('garden.photoBad'), 5000, true);
}

/** Its title, since when, why, and what is chosen of it; its owner touches each to change it. */
function says(d: Dream, list: ListView, f?: Fields): string {
  const [since, detail] = [sinceOf(d), sinceDetail(d)].filter(Boolean),
    done = d.status === 'done',
    block = since
      ? `<div class="since" ${done ? '' : 'data-says'}>${esc(since)}${detail ? `<small>${esc(detail)}</small>` : ''}</div>`
      : '',
    why = d.why ? lines(d.why) : '',
    url = d.url
      ? `<p class="url" data-says>${h('dream.link')} <a href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">${esc(d.url.replace(/^https?:\/\//, ''))}</a></p>`
      : '';
  if (!f)
    return `<h1>${esc(d.title)}</h1>${block}${why}${url}${
      done
        ? ''
        : `<p class="mt"><b>${h(`status.${d.status}`)}</b>${dueOf(d)
            .map(x => ` · ${esc(x)}`)
            .join('')}</p>`
    }`;
  return `${editable(f.title, `<h1 data-says>${esc(d.title)}</h1>`)}${done ? block : editable(f.since, block)}${editable(f.why, why)}${editable(f.url, url)}${facts(d, f, list)}`;
}

let drawn = 0;
/** What the page drawn last adds photos to: a dream, or one of the times it came true. */
let addsTo = '';
/** Gives what asks for the day it came true, for its owner. */
function draw(p: Place, d: Dream, list: ListView, nav: string, bar: string): (() => void) | undefined {
  // Closed while something was sent: nothing of it comes back on screen, the door is there.
  letGo();
  onPage = null;
  if (inGarden(d) && !dreamNow(d.id)) {
    // Drawn again, the door would lose the passphrase being typed.
    if (!$('#gPass')) void redraw();
    return;
  }
  onPage = { d, around: aroundOf(d, list) };
  const own = p.kind === 'mine',
    done = d.status === 'done',
    kind: PhotoKind = done ? 'memory' : 'dream',
    time = timeShown(d),
    both = !!time?.photos.length,
    several = done && d.times.length > 1;
  const secret = inGarden(d),
    fields = own ? fieldsOf(d, list) : undefined,
    of = JSON.stringify([d.id, kind, time?.id]);
  // A picture that waits for its original goes now, where it was pasted.
  if (of !== addsTo) settle();
  addsTo = of;
  // Neither the browser's history nor its tabs say what is read.
  if (secret) document.title = tx('layout.appName');
  else pageTitle(d.title);
  app.innerHTML = `${top(nav)}${bar}<main class="wrap" ${secret ? 'data-garden spellcheck="false"' : ''}><p>${fromAll(p, d.id) ? `<a href="${href(p, 'all')}">‹ ${esc(allTitle(p.kind === 'mine', list))}</a> · ` : ''}<a href="${p.kind === 'garden' ? href(p) : href(p, 'c', placeIn(list.categories, d))}">${fromAll(p, d.id) ? '' : '‹ '}${secret ? LOCKED() : ''}${esc(categoryOf(list, d))}</a></p>${ways(p, d, list)}<div class="dream"><div>
  <div id="big"></div>${several && both ? `<p class="hint" id="ofTime">${h('time.shown', { when: timeName(time!) })}</p>` : ''}
  <div class="row mt">${both ? `<button type="button" class="btn ghost" id="flip">${h('dream.seeDream')}</button>` : ''}${
    own
      ? `<label class="btn ghost file">${several ? h('time.addPhoto', { when: timeName(time!) }) : h(done ? 'dream.memoryPhoto' : 'dream.addPhoto')}<input type="file" id="photo" accept="image/*" multiple></label>${pastePhoto()}`
      : ''
  }</div>${own ? dropHint() : ''}${own ? '<details class="arrange" id="arrange"></details>' : ''}
  ${done ? timesSection(d, fields?.times) : ''}
  </div><div><div id="says">${says(d, list, fields)}</div>${own ? '' : oddsGiven(d)}${reactionPlace(p, d)}
  ${own && readDraft(d.id) ? `<p class="notice mt">${h('garden.draft')} <a href="#edit=${encodeURIComponent(d.id)}">${h('garden.draftResume')}</a></p>` : ''}
  ${own ? `<div class="row mt">${done ? `<button type="button" class="btn" id="again">${h('time.again')}</button>${several ? '' : `<button type="button" class="btn ghost" id="undone">${h('dream.notDone')}</button>`}` : `<button type="button" class="btn" id="done">${h('dream.markDone')}</button>`}</div>` : ''}
  ${done && own ? `<label class="chk mt"><input type="checkbox" id="wish" ${d.again ? 'checked' : ''}><span>${h('time.wish')}<small>${h('time.wishHint')}${d.own!.oddsShown ? ` ${h('odds.alsoSeen')}` : ''}</small></span></label>` : done && d.again ? `<p class="mt"><b>${h('time.wished')}</b></p>` : ''}
  ${(own && !done) || d.steps.length ? steps(d, own && !done, fields) : ''}
  ${talkPlace(p, d)}
  ${own ? '' : given(d)}${
    fields
      ? `${journal(d, list, fields)}<section><h2>${h('dream.whoSees')}</h2>${secret ? `<p>${esc(gardenSees(d))}</p>` : editable(fields.seen!, `<p data-says>${esc(whoSees(d, list))}</p>`)}</section><p class="mt"><button type="button" class="chip" id="remove">${h('form.delete')}</button></p>`
      : ''
  }</div></div></main>${footer()}`;

  // Which drawing of the page this is.
  const mark = String(++drawn);
  $('main').dataset.of = mark;
  bindSteps(p, () =>
    lots
      ? tx('dream.waitPhotos')
      : unsaved() || $$<HTMLInputElement>('.add :is(input, textarea)').some(e => e.value.trim())
        ? tx('dream.waitTyped')
        : '',
  );
  /** The photos on screen: the memory's or, turned over, the dream's. */
  const shown = (x: Dream): Photo[] => ($('#flip')?.dataset.on === '1' ? x.photos : photosShown(x));
  show(d, shown(d));
  // Those that were still closed, once they open.
  const all = [...d.photos, ...memories(d)],
    first = shown(d)[0];
  if (secret && all.some(x => !x.url.startsWith('blob:'))) {
    /** `whole`: all of them were tried, and not only the first one. */
    const opened = (whole: boolean): void => {
      const x = dreamNow(d.id);
      if (!x || !$('#big')?.isConnected || $('main').dataset.of !== mark) return;
      const by = new Map([...x.photos, ...memories(x)].map(y => [y.id, y.url]));
      for (const y of [...d.photos, ...memories(d)]) y.url = by.get(y.id) ?? y.url;
      show(d, shown(d), true);
      if (whole && own) arrange($('#arrange'), d, shown(d), arranged);
    };
    // The first one does not wait for the others.
    if (first && !first.url.startsWith('blob:')) void decryptOf(d.id, [first], true).then(ok => ok && all.length > 1 && opened(false));
    void decryptOf(d.id, all).then(() => opened(true));
  }
  if ($('#flip'))
    $('#flip').onclick = () => {
      const dream = $('#flip').dataset.on !== '1';
      $('#flip').dataset.on = dream ? '1' : '';
      $('#flip').textContent = tx(dream ? 'dream.seeMemory' : 'dream.seeDream');
      if ($('#ofTime')) $('#ofTime').hidden = dream;
      // Without a photo of the dream, its drawing.
      void turn(dream ? { ...d, times: [] } : d, shown(d));
      if (own) arrange($('#arrange'), d, shown(d), arranged);
    };
  if (secret) bindLockedTalk(p, d);
  else bindTalk(p, d, list);
  const here = location.hash;
  /** Turns to the photos of a time; `add`: then asks for more of them. */
  const turnTo = (id: string, add = false): void => {
    choose(d.id, id);
    draw(p, d, list, nav, bar);
    if (add) $('#photo')?.click();
    else $('#big')?.scrollIntoView({ block: 'nearest', behavior: reducedMotion().matches ? 'auto' : 'smooth' });
  };
  for (const b of $$('[data-time-see]')) b.onclick = () => keeping(() => turnTo(b.dataset.timeSee!));
  if (!own) return;
  /** Draws the page again with the dream as the server has it now, unless it was left meanwhile; what is being typed stays. */
  function again(x: Dream): void {
    if (location.hash !== here) return;
    keeping(() => draw(p, x, list, nav, bar));
    if (secret || !outdated(x, list)) return;
    // Read once more: the page must not say « only you » of a note that someone reads.
    const mark = $('main').dataset.of;
    forgetList();
    void see(p).then(l => {
      const now = l.dreams.find(y => y.id === x.id);
      if (now && location.hash === here && $('main').dataset.of === mark) keeping(() => draw(p, now, l, nav, bar));
    }, oops);
  }
  /** After a change of order, a credit, a photo removed: only the photos are drawn again, not what is being typed. */
  function arranged(x: Dream): void {
    if (location.hash !== here || (secret && !dreamNow(d.id))) return;
    // Drawn since, for another time say: this one's list and label are no longer there.
    if ($('main').dataset.of !== mark || (both && !timeShown(x)?.photos.length) || x.times.length !== d.times.length) {
      again(x);
      return;
    }
    Object.assign(d, { photos: x.photos, memoryPhotos: x.memoryPhotos, times: x.times });
    show(d, shown(d));
    arrange($('#arrange'), d, shown(d), arranged);
  }
  arrange($('#arrange'), d, shown(d), arranged);
  $<HTMLInputElement>('#photo').onchange = e => {
    const input = e.target as HTMLInputElement,
      files = filesOf(input);
    input.value = '';
    if (!files.length) return;
    // Those added meanwhile wait for their turn.
    lots++;
    sending = sending.then(() =>
      busy(null, async () => {
        const { dream, failed } = await sendPhotos(d.id, kind, files, undefined, time?.id);
        if (dream && location.hash === here) {
          // What is being typed stays, unless the page has a new photo to turn to.
          if (kind === 'dream' || (both && !several && $('#flip').dataset.on !== '1')) arranged(dream);
          else again(dream);
        }
        if (failed) toast(failed, 8000, true);
      }).finally(() => {
        lots--;
      }),
    );
  };
  takePhotos($('.dream'), '#photo', { web: () => !secret, of });
  if (secret)
    for (const f of $$<HTMLFormElement>('.add')) {
      const field = $<HTMLInputElement>(':is(input, textarea)', f);
      f.autocomplete = 'off';
      field.value = String(typedOn(d)[f.id] ?? '');
      f.oninput = () => keepTyped(d, { [f.id]: field.value });
    }
  orderSteps(d, x => keeping(() => again(x)));
  for (const c of $$<HTMLInputElement>('[data-step]'))
    c.onchange = () =>
      busy(null, async () => {
        const next = d.steps.map((s, i) => (i === Number(c.dataset.step) ? { ...s, done: c.checked } : s)),
          was = d.steps;
        d.steps = next;
        try {
          const at = Number(c.dataset.step),
            { text } = next[at],
            x = await inTurn(() =>
              changeSteps({ ...d, steps: was }, l => {
                // The same one, wherever another device, or this one, has put it.
                const n = l[at]?.text === text ? at : l.findIndex(s => s.text === text);
                return l.map((s, i) => (i === n ? { ...s, done: next[at].done } : s));
              }),
            );
          const texts = (l: Step[]): string => JSON.stringify(l.map(s => s.text));
          // Another device's steps came with it; not while others of these are on their way, which will say it.
          if (texts(x.steps) !== texts(next) && texts(d.steps) === texts(next)) again(x);
        } catch (e) {
          c.checked = !c.checked;
          d.steps = d.steps.map((s, i) => (i === Number(c.dataset.step) ? { ...s, done: c.checked } : s));
          throw e;
        }
      });
  for (const b of $$<HTMLButtonElement>('[data-unstep]'))
    b.onclick = () =>
      busy(b, async () => {
        const at = Number(b.dataset.unstep),
          { text } = d.steps[at];
        again(
          await inTurn(() =>
            changeSteps(d, l => {
              const n = l[at]?.text === text ? at : l.findIndex(s => s.text === text);
              return l.filter((_, i) => i !== n);
            }),
          ),
        );
      });
  for (const b of $$<HTMLButtonElement>('[data-unnote]'))
    b.onclick = () => {
      if (confirm(tx('dream.removeNoteAsk'))) void busy(b, async () => again(await removeNote(d.id, b.dataset.unnote!)));
    };
  /** Whom this page says reads the journal: a note goes to them, whoever was added elsewhere since. */
  const shownTo = secret ? [] : readers(d, list).map(s => s.id);
  for (const b of $$<HTMLButtonElement>('[data-alone]'))
    b.onclick = () =>
      busy(b, async () =>
        again(await keepNote(d.id, b.dataset.alone!, b.dataset.to ? { alone: true } : { alone: false, readers: shownTo })),
      );
  const alone = $<HTMLInputElement>('#noteAlone');
  if (alone)
    alone.onchange = () => {
      $('#noteTo').textContent = willRead(readers(d, list), alone.checked);
    };
  /** A one-field form: what is typed stays there when the server refuses it, and the field is ready for the next one. */
  const adding = (form: string, field: string, send: (text: string) => Promise<Dream>): void => {
    const f = $<HTMLFormElement>(form);
    if (!f) return;
    f.onsubmit = e => {
      e.preventDefault();
      const text = $<HTMLInputElement>(field, f).value.trim();
      if (!text) return;
      void busy($<HTMLButtonElement>('button', f), async () => {
        const x = await send(text);
        keepTyped(d, { [form.slice(1)]: '' });
        // Sent: the next one starts from nothing.
        $<HTMLInputElement>(field, f).value = '';
        if (form === '#addNote' && alone) alone.checked = false;
        again(x);
        $<HTMLInputElement>(`${form} ${field}`)?.focus();
      });
    };
  };
  adding('#addStep', 'input', text => inTurn(() => changeSteps(d, l => [...l, { text, done: false }])));
  adding('#addNote', 'textarea', text => addNote(d.id, text, alone?.checked ? { alone: true } : { readers: shownTo }));
  if ($('#undone'))
    $('#undone').onclick = e =>
      busy(e.currentTarget as HTMLButtonElement, async () => {
        again(await update(d.id, { status: 'ongoing' }));
        toast(tx('dream.back'));
      });
  const ask = (which: string | null): void =>
    askTime(d, which, (x, id) => {
      choose(x.id, id);
      again(x);
      // Left, or closed, meanwhile.
      if (location.hash !== here || !$('#big') || (which && which !== NEW_TIME)) return;
      scrollTo({ top: 0, behavior: reducedMotion().matches ? 'auto' : 'smooth' });
      fly();
      const photos = timeShown(x)?.photos ?? [];
      if (photos.length && !reducedMotion().matches) {
        $('#big').innerHTML = `<div class="ph">${picture(cover({ ...x, times: [] }))}</div>`;
        setTimeout(() => {
          if (location.hash === here && $('#big') && (!secret || dreamNow(x.id))) void turn(x, photos);
        }, 900);
      }
    });
  /** Only what is said beside the picture changed: the photos and the discussion stay as they are. */
  function said(x: Dream): void {
    const same = (['status', 'times', 'steps'] as const).every(k => JSON.stringify(x[k]) === JSON.stringify(d[k])),
      notes =
        JSON.stringify([x.own!.notes, x.own!.audience, x.own!.shares]) === JSON.stringify([d.own!.notes, d.own!.audience, d.own!.shares]),
      place = placeIn(list.categories, x) === placeIn(list.categories, d);
    if (!same || !notes || !place || $('main').dataset.of !== mark || (secret && !dreamNow(d.id))) {
      again(x);
      return;
    }
    letGo();
    const { photos: _, memoryPhotos: __, times: ___, ...rest } = x;
    Object.assign(d, rest);
    if (!secret) pageTitle(d.title);
    $('#says').innerHTML = says(d, list, fieldsOf(d, list));
    inPlace();
  }
  function inPlace(): void {
    showOdds(d, list);
    bindInPlace({
      d,
      fields: allOf(fieldsOf(d, list)),
      show: said,
      moved: x => {
        go(href(p, 'd', x.id).slice(1));
        toast(tx(secret ? (inGarden(x) ? 'garden.saved' : 'garden.movedOut') : 'garden.movedIn'), 6000);
      },
    });
  }
  $('#remove').onclick = e => {
    if (!confirm(tx('dream.deleteAsk', { name: d.title, days: LIMITS.binDays }))) return;
    void busy(e.currentTarget as HTMLButtonElement, async () => {
      await discard(d.id, tx('dream.deleted'));
      if (location.hash === here) go(p.kind === 'mine' && secret ? 'c=' + encodeURIComponent(placeIn(list.categories, d)) : '');
    });
  };
  putBack();
  inPlace();
  if ($('#done')) $('#done').onclick = () => ask(null);
  const wish = $<HTMLInputElement>('#wish');
  if (wish)
    wish.onchange = () =>
      busy(null, async () => {
        try {
          const x = await update(d.id, { again: wish.checked });
          // Among those to come, or no longer: how likely it is comes or goes with it.
          again(x);
          $('#wish')?.focus({ preventScroll: true });
        } catch (e) {
          wish.checked = !wish.checked;
          throw e;
        }
      });
  if ($('#again')) $('#again').onclick = () => ask(NEW_TIME);
  for (const b of $$('[data-time-add]')) b.onclick = () => keeping(() => turnTo(b.dataset.timeAdd!, true));
  for (const b of $$<HTMLButtonElement>('[data-time-drop]'))
    b.onclick = () => {
      const t = d.times.find(x => x.id === b.dataset.timeDrop)!;
      if (confirm(tx('time.removeAsk', { when: timeName(t), n: t.photos.length })))
        void busy(b, async () => {
          again(await dropTime(d.id, t.id));
        });
    };
  // The one that was asked when the garden closed.
  return () => ask(String(typedOn(d).dTime || '') || null);
}
