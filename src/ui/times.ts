// The times a dream came true, on its page: what each one says, for whoever sees the dream; and for its owner, the question
// that « let it fly », « it came true again » and « edit » ask.
import type { Dream, DreamInput, Photo, Time, TimeInput } from '../../shared/api.ts';
import { LIMITS } from '../../shared/dream.ts';
import { $, busy, esc, toast, val, warn } from './dom.ts';
import type { Draft } from './drafts.ts';
import { line, type Fields } from './fields.ts';
import { dropHint, pastePhoto, put, takePhotos } from './drop.ts';
import { askConflict } from './garden/conflict.ts';
import { keepTyped, typedBase, typedFiles, typedOn } from './garden/extras.ts';
import { newId } from './garden/crypto.ts';
import { Changed, inGarden } from './garden/source.ts';
import { h, tx } from './lang.ts';
import { editable } from './inplace.ts';
import { go } from './nav.ts';
import { filesOf, sendPhotos } from './photo.ts';
import { addTime, href, MINE, saveTime, update } from './store.ts';
import { syncWhen, whenField, whenValue } from './when.ts';
import { whenText } from './words.ts';

const lines = (s: string): string => `<p class="text" data-says>${esc(s)}</p>`;
/** The one whose photos the page shows, and gets those added: the one chosen, else the latest with photos, else the latest. */
let chosen = { dream: '', time: '' };
export const choose = (dream: string, time: string): void => void (chosen = { dream, time });
export const timeShown = (d: Dream): Time | undefined =>
  d.status === 'done'
    ? (chosen.dream === d.id && d.times.find(t => t.id === chosen.time)) || (d.times.find(t => t.photos.length) ?? d.times[0])
    : undefined;
/** The photos the page shows first: those of that time, else the dream's. */
export const photosShown = (d: Dream): Photo[] => {
  const t = timeShown(d);
  return t?.photos.length ? t.photos : d.photos;
};
/** What a time is called: its date. Plain text. */
export const timeName = (t: Time): string => whenText(t.on) || tx('time.noDate');

/** « The memory », as long as there is one; else each time, the latest first. */
export function timesSection(d: Dream, fields?: Fields['times']): string {
  const [one, ...more] = d.times,
    own = !!fields,
    shown = timeShown(d),
    /** Thanks to whom, then the memory: for its owner, each where it is changed. */
    words = (t: Time, i: number): string => {
      const thanks = t.thanks ? `<p class="soft" data-says>${h('dream.thanks', { name: t.thanks })}</p>` : '',
        memory = t.memory ? lines(t.memory) : '',
        f = fields?.[i];
      return f ? editable(f.thanks, thanks) + editable(f.memory, memory) : thanks + memory;
    };
  if (!more.length)
    return `<section><h2>${h('dream.memory')}</h2>${fields?.[0] ? line(fields[0].on, timeName(one)) + words(one, 0) : one?.memory ? lines(one.memory) : `<p class="soft">${h('dream.noMemory')}</p>`}</section>`;
  const button = (what: string, t: Time, label: string, says: string): string =>
    `<button type="button" class="${what === 'drop' ? 'x' : 'chip'}" data-time-${what}="${esc(t.id)}" aria-label="${esc(says)}">${label}</button>`;
  return `<section id="times"><h2>${h('time.count', { n: d.times.length })}</h2>${d.times
    .map((t, i) => {
      const when = timeName(t),
        n = t.photos.length;
      return `<article class="note time" ${t === shown ? 'data-shown' : ''}><div class="row between">${fields ? editable(fields[i].on, `<h3 data-says>${esc(when)}</h3>`) : `<h3>${esc(when)}</h3>`}${
        own ? button('drop', t, '×', tx('time.removeOf', { when })) : ''
      }</div>${words(t, i)}${
        n || own
          ? `<div class="row">${n ? button('see', t, h('time.photos', { n }), tx('time.photosOf', { n, when })) : ''}${own ? button('add', t, h('dream.addPhoto'), tx('time.addPhoto', { when })) : ''}</div>`
          : ''
      }</article>`;
    })
    .join('')}</section>`;
}

/** Nothing is asked any more: what was typed for it goes. */
export const NOT_ASKED: Draft = { done: false, dTime: '', dNew: '', dOn: '', dThanks: '', dMemory: '' };
export const NEW_TIME = 'new';
type Said = Required<Omit<TimeInput, 'id'>>;
const orNull = (s: unknown): string | null => String(s ?? '').trim() || null;
/** Whether what was typed when the garden closed is there already: it was sent just then. */
export function saidAlready(d: Dream, t: Draft): boolean {
  const which = String(t.dTime || d.first);
  return (
    d.status === 'done' &&
    d.times.some(
      x =>
        x.id === (which === NEW_TIME ? t.dNew : which) &&
        x.on === t.dOn &&
        x.thanks === orNull(t.dThanks) &&
        x.memory === orNull(t.dMemory),
    )
  );
}

/**
 * The day, thanks to whom, a word and photos. `which`: null for a dream that comes true; NEW_TIME for one that does again; or
 * the time to change, by its id. `then` gets the dream, and which time it was.
 */
export function askTime(d: Dream, which: string | null, then: (d: Dream, time: string) => void): void {
  const g = document.createElement('dialog'),
    typed = typedOn(d).done ? typedOn(d) : {},
    secret = inGarden(d),
    // What another device changed since is not written over.
    base = typedBase(d) ?? { ...d },
    // The id of one more: sent again, or once the garden opens again, it is that one.
    fresh = String(typed.dNew || newId());
  let was = which === NEW_TIME ? undefined : base.times.find(t => t.id === (which ?? base.first)),
    time = which;
  // Not done any more: what it said then is still there to start from.
  const start = {
    on: String(typed.dOn || (was?.on ?? (which === null ? base.doneOn : '') ?? '')),
    thanks: typed.dThanks ?? was?.thanks ?? (which === null ? base.thanks : ''),
    memory: typed.dMemory ?? was?.memory ?? (which === null ? base.memory : ''),
  };
  g.innerHTML = `<form ${secret ? 'autocomplete="off" spellcheck="false"' : ''}><h2>${h(which === null ? 'done.title' : which === NEW_TIME ? 'time.again' : 'time.edit')}</h2><p class="soft">${esc(d.title)}</p>
  ${whenField('dOn', start.on)}
  <label class="f" for="dThanks">${h('done.thanks')}</label><input type="text" id="dThanks" maxlength="${LIMITS.thanks}" placeholder="${h('done.thanksHint')}" value="${esc(start.thanks)}">
  <label class="f" for="dMemory">${h('done.memory')}</label><textarea id="dMemory" rows="3" maxlength="${LIMITS.memory}">${esc(start.memory)}</textarea>
  <label class="f" for="dPhoto">${h('done.photo')}</label><input type="file" id="dPhoto" accept="image/*" multiple><div class="paste">${pastePhoto()}</div>${dropHint()}
  <div class="row mt"><button class="btn">${h(which && which !== NEW_TIME ? 'common.save' : 'done.blow')}</button><button type="button" class="btn ghost" data-no>${h(which && which !== NEW_TIME ? 'common.cancel' : 'done.later')}</button></div></form>`;
  document.body.append(g);
  syncWhen('dOn');
  const photos = $<HTMLInputElement>('#dPhoto', g),
    form = $<HTMLFormElement>('form', g),
    keep = (files = filesOf(photos) as Blob[]): void =>
      keepTyped(
        d,
        { done: true, dTime: time ?? '', dNew: fresh, dOn: whenValue('dOn'), dThanks: val('#dThanks'), dMemory: val('#dMemory') },
        files,
        base,
      );
  if (secret && typed.done) put(photos, typedFiles(d) as File[]);
  g.oninput = g.onchange = () => {
    syncWhen('dOn');
    keep();
  };
  g.onclose = () => {
    keepTyped(d, NOT_ASKED, [], null);
    g.remove();
  };
  $('[data-no]', g).onclick = () => g.close();
  addEventListener('hashchange', () => g.close(), { once: true });
  /** Sends the photos to the time that was saved, then closes. */
  const finish = async (x: Dream, at: string, files: Blob[]): Promise<void> => {
    let left = files;
    const { dream, failed } = await sendPhotos(
      x.id,
      'memory',
      files,
      f => {
        // Closed halfway, the garden gives back only those still to send.
        left = left.filter(y => y !== f);
        if (g.isConnected) keepTyped(d, {}, left);
      },
      at,
    );
    g.close();
    then(dream ?? x, at);
    if (failed) toast(failed, 8000, true);
  };
  /** It comes true, or what its first time says when it was taken back. */
  const first = async (t: Said, files: Blob[]): Promise<void> => {
    const b: DreamInput = { status: 'done', doneOn: t.on, thanks: t.thanks, memory: t.memory, first: base.first };
    const saved = async (x: Dream): Promise<void> => {
      if (x.id === d.id) return finish(x, x.first, files);
      // Kept beside another device's: what is left to send is its own, and nothing more is asked of the first one.
      keepTyped(d, NOT_ASKED, [], null);
      keepTyped(x, { done: true, dTime: x.first, dOn: t.on, dThanks: t.thanks ?? '', dMemory: t.memory ?? '' }, files, x);
      let left = files;
      const { failed } = await sendPhotos(
        x.id,
        'memory',
        files,
        f => {
          left = left.filter(y => y !== f);
          keepTyped(x, {}, left);
        },
        x.first,
      );
      keepTyped(x, NOT_ASKED, [], null);
      g.close();
      // It has a page of its own.
      go(href(MINE, 'd', x.id).slice(1));
      if (failed) toast(failed, 8000, true);
    };
    try {
      await saved(await update(d.id, b, secret ? base : undefined));
    } catch (x) {
      if (!(x instanceof Changed) || !secret || !g.isConnected) throw x;
      askConflict(base, b, x.theirs, saved);
    }
  };
  const save = async (t: Said, files: Blob[]): Promise<void> => {
    if (time === null) return first(t, files);
    if (time === NEW_TIME) return finish(await addTime(d.id, { ...t, id: fresh }), fresh, files);
    const changed = Object.fromEntries((Object.keys(t) as (keyof Said)[]).filter(k => t[k] !== was?.[k]).map(k => [k, t[k]])) as TimeInput;
    try {
      await finish(was && !Object.keys(changed).length ? d : await saveTime(d, time, changed, was!), time, files);
    } catch (x) {
      if (!(x instanceof Changed) || !x.theirs || !g.isConnected) throw x;
      // Said, with what is there now; sent once more, it goes over that, or beside the others if it was removed.
      const now = x.theirs.times.find(y => y.id === time);
      if (now) was = now;
      else time = NEW_TIME;
      keep();
      warn(form, now ? [tx('garden.changedElsewhere'), timeName(now), now.thanks, now.memory].filter(Boolean).join('\n') : tx('time.gone'));
    }
  };
  form.onsubmit = e => {
    e.preventDefault();
    void busy($<HTMLButtonElement>('.btn:not([type=button])', g), async () => {
      const t = { on: whenValue('dOn'), thanks: orNull(val('#dThanks')), memory: orNull(val('#dMemory')) };
      // What would be typed now would not be sent.
      form.inert = true;
      try {
        await save(t, filesOf(photos));
      } finally {
        form.inert = false;
      }
    });
  };
  takePhotos(g, '#dPhoto', { waits: true, web: () => !secret, of: JSON.stringify([d.id, which === NEW_TIME ? fresh : which]) });
  g.showModal();
}
