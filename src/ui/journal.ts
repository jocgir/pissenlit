// The journal, shared if its owner chooses to: per share, on the page of the list and in the form of a dream, whether those
// people read it; on a dream's page, who reads each note. A note is read only by those its owner had on screen when writing it,
// or chose since: the page says whom it showed, and the server opens it to them alone (server/access.ts, dream_note_readers).
import type { Dream, JournalInput, ListView, Note, ShareGroup, ShareInput, ShareTarget, ShareView } from '../../shared/api.ts';
import { $, $$, esc } from './dom.ts';
import { h, tx } from './lang.ts';
import { longDate, namesOf } from './words.ts';

type Choices = Record<string, JournalInput>;
/** A note already written, and the dream it is about. */
export interface Written {
  title: string;
  note: Note;
}

const choicesOf = (shares: ShareView[]): Choices => Object.fromEntries(shares.filter(s => s.journal).map(s => [s.id, 'keep']));
const state = (root: ParentNode): HTMLInputElement => $<HTMLInputElement>('#journals', root);
/** A draft may hold anything: what is not a choice shares nothing. */
function read(root: ParentNode): Choices {
  try {
    const x = JSON.parse(state(root).value) as Choices;
    return Object.fromEntries(Object.entries(x).filter(([, c]) => c === 'keep' || Array.isArray(c?.notes)));
  } catch {
    return {};
  }
}

/** Under a picker: the shares ticked there, each with its own box. The hidden field holds the choices, and goes with a draft. */
export const journalPicker = (shares: ShareView[]): string =>
  `<fieldset class="plain journals"><legend>${h('journal.title')}</legend><div data-rows></div><p class="hint">${h('journal.rule')}</p><input type="hidden" id="journals" value="${esc(JSON.stringify(choicesOf(shares)))}"></fieldset>`;

/** A share's name, among my groups. */
export const nameOf = (groups: ShareGroup[], t: ShareTarget): string => {
  for (const g of groups) {
    if (t.kind === 'group' && g.id === t.id) return tx('journal.whole', { name: g.name });
    const x = [...g.families, ...g.members].find(y => y.id === t.id);
    if (x) return x.name;
  }
  return '';
};
const said = (c: JournalInput | undefined): string =>
  !c
    ? tx('journal.off')
    : c === 'keep'
      ? tx('journal.on')
      : c.notes.length
        ? tx('journal.all', { n: c.notes.length })
        : tx('journal.askNew');

/** Draws the boxes for what the picker holds now. */
export function syncJournals(root: ParentNode, groups: ShareGroup[], targets: ShareTarget[]): void {
  const box = $('.journals', root);
  if (!box) return;
  const now = read(root);
  box.hidden = !targets.length;
  $('[data-rows]', box).innerHTML = targets
    .map(
      t =>
        `<label class="chk"><input type="checkbox" data-journal="${esc(t.id)}" ${now[t.id] ? 'checked' : ''}><span>${esc(nameOf(groups, t))}<small>${esc(said(now[t.id]))}</small></span></label>`,
    )
    .join('');
}
/** The picker's shares, with what each does of the journal. */
export const withJournals = (root: ParentNode, targets: ShareTarget[]): ShareInput[] => {
  const now = read(root);
  return targets.map(t => ({ ...t, ...(now[t.id] ? { journal: now[t.id] } : {}) }));
};
/** Once saved: what the server has, unless something else was chosen meanwhile. */
export function savedJournals(root: ParentNode, sent: string, shares: ShareView[]): void {
  if (state(root).value === sent) state(root).value = JSON.stringify(choicesOf(shares));
}
export const journalsNow = (root: ParentNode): string => state(root).value;

/** A draft brought back: what it keeps as it is must still be so on the server; turned on there meanwhile, it stays as it is there. */
export function checkJournals(root: ParentNode, shares: ShareView[]): void {
  const is = choicesOf(shares);
  state(root).value = JSON.stringify(
    Object.fromEntries(
      Object.entries(read(root)).flatMap(([id, c]): [string, JournalInput][] => (is[id] ? [[id, 'keep']] : c === 'keep' ? [] : [[id, c]])),
    ),
  );
}

/** Asks, when a box is ticked, what of the notes already written goes with it; `changed` comes once it is settled. */
export function bindJournals(root: ParentNode, written: () => Written[], changed: () => void): void {
  const box = $('.journals', root);
  if (!box) return;
  // Heard by the form, it would draw the boxes again under the finger.
  box.oninput = e => e.stopPropagation();
  box.onchange = async e => {
    const c = e.target as HTMLInputElement,
      id = c.dataset.journal;
    if (!id) return;
    // The form around it hears of it once it is settled.
    e.stopPropagation();
    const on = c.checked,
      old = written().filter(w => !w.note.alone),
      j = !on ? null : old.length ? await askWhich($('span', c.parentElement!).firstChild!.textContent!, old) : 'new';
    if (!box.isConnected) return;
    if (on && !j) {
      c.checked = false;
      return;
    }
    const now = read(root);
    // Those shown just now, and no other.
    if (j) now[id] = { notes: j === 'all' ? old.map(w => w.note.id) : [] };
    else delete now[id];
    state(root).value = JSON.stringify(now);
    changed();
    $<HTMLInputElement>(`[data-journal="${CSS.escape(id)}"]`, box)?.focus();
  };
}
/** The notes to come only, unless all is chosen; those already written can be read there. */
function askWhich(name: string, old: Written[]): Promise<'new' | 'all' | null> {
  const g = document.createElement('dialog');
  g.innerHTML = `<form method="dialog"><h2>${h('journal.askTitle', { name })}</h2><p class="soft">${h('journal.askHint')}</p>
  <label class="chk"><input type="radio" name="which" value="new" checked><span>${h('journal.askNew')}</span></label>
  <label class="chk"><input type="radio" name="which" value="all"><span>${h('journal.askAll', { n: old.length })}</span></label>
  <details class="sgroup"><summary>${h('journal.reread', { n: old.length })}</summary>${old
    .map(
      w =>
        `<div class="note"><small>${esc(w.title)} · ${esc(longDate(w.note.created))}</small><p class="text">${esc(w.note.text)}</p></div>`,
    )
    .join('')}</details>
  <div class="row mt"><button class="btn" value="yes">${h('journal.share')}</button><button class="btn ghost" value="">${h('common.cancel')}</button></div></form>`;
  document.body.append(g);
  const close = (): void => g.close('');
  addEventListener('hashchange', close, { once: true });
  g.showModal();
  return new Promise(done => {
    g.onclose = () => {
      removeEventListener('hashchange', close);
      const v = g.returnValue === 'yes' ? $$<HTMLInputElement>('[name=which]', g).find(x => x.checked)?.value : null;
      g.remove();
      done(v === 'all' ? 'all' : v === 'new' ? 'new' : null);
    };
  });
}

/** The shares that read the journal of this dream, as things are: none while it is private or to sort. */
export function readers(d: Dream, list: ListView): ShareView[] {
  const own = d.own!,
    all = own.inbox || own.audience === 'private' ? [] : own.audience === 'some' ? own.shares : (list.own?.shares ?? []);
  return all.filter(s => s.journal);
}
/** Whether a note is read by someone this list does not know of: the shares changed elsewhere since it was read. */
export const outdated = (d: Dream, list: ListView): boolean => {
  const known = readers(d, list).map(s => s.id);
  return !!d.own?.notes.some(n => n.readers?.some(id => !known.includes(id)));
};
/** Who will read a note written now. Plain text. */
export const willRead = (to: ShareView[], alone: boolean): string => (alone ? tx('note.you') : tx('note.will', { names: namesOf(to) }));
/** Who reads this note, and the button that changes it. */
export function noteReaders(d: Dream, list: ListView, n: Note): string {
  const to = readers(d, list),
    who = to.filter(s => n.readers?.includes(s.id));
  if (!to.length) return '';
  return `<div class="row between"><small>${esc(who.length ? tx('note.readBy', { names: namesOf(who) }) : tx('note.you'))}</small><button type="button" class="chip" data-alone="${esc(n.id)}" data-to="${who.length ? '1' : ''}">${who.length ? h('note.keep') : h('note.open', { names: namesOf(to) })}</button></div>`;
}
/** Those who read the journal of what follows the list, in a sentence; empty when nobody does. Plain text. */
export const listReaders = (list: ListView): string => {
  const l = (list.own?.shares ?? []).filter(s => s.journal);
  return l.length ? tx('who.journal', { names: namesOf(l) }) : '';
};
