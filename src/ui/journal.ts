// The journal, shared if its owner chooses to: per share, on the page of the list and in the form of a dream, whether those
// people read it; on a dream's page, who reads each note. The server decides (server/access.ts, journalOf): this says the same.
import type { Dream, ListView, Note, ShareGroup, ShareTarget, ShareView } from '../../shared/api.ts';
import { $, $$, esc } from './dom.ts';
import { h, tx } from './lang.ts';
import { longDate, namesOf } from './words.ts';

/** What is chosen for a share: as it is on the server (`from`: ShareView.journal), or what to make of it. */
interface Choice {
  j: 'new' | 'all' | 'keep';
  from?: string;
}
type Choices = Record<string, Choice>;
/** A note already written, and the dream it is about. */
export interface Written {
  title: string;
  note: Note;
}

const choicesOf = (shares: ShareView[]): Choices =>
  Object.fromEntries(shares.flatMap(s => (s.journal ? [[s.id, { j: 'keep', from: s.journal } as const]] : [])));
const state = (root: ParentNode): HTMLInputElement => $<HTMLInputElement>('#journals', root);
/** A draft may hold anything: what is not a choice shares nothing. */
function read(root: ParentNode): Choices {
  try {
    const x = JSON.parse(state(root).value) as Choices;
    return Object.fromEntries(Object.entries(x).filter(([, c]) => ['new', 'all', 'keep'].includes(c?.j)));
  } catch {
    return {};
  }
}

/** Under a picker: the shares ticked there, each with its own box. The hidden field holds the choices, and goes with a draft. */
export const journalPicker = (shares: ShareView[]): string =>
  `<fieldset class="plain journals"><legend>${h('journal.title')}</legend><div data-rows></div><p class="hint">${h('journal.rule')}</p><input type="hidden" id="journals" value="${esc(JSON.stringify(choicesOf(shares)))}"></fieldset>`;

const nameOf = (groups: ShareGroup[], t: ShareTarget): string => {
  for (const g of groups) {
    if (t.kind === 'group' && g.id === t.id) return tx('journal.whole', { name: g.name });
    const x = [...g.families, ...g.members].find(y => y.id === t.id);
    if (x) return x.name;
  }
  return '';
};
const said = (c: Choice | undefined): string =>
  !c
    ? tx('journal.off')
    : c.j === 'new'
      ? tx('journal.askNew')
      : c.j === 'all' || c.from === 'all'
        ? tx('journal.all')
        : tx('journal.from', { when: longDate(c.from ?? '') });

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
export const withJournals = (root: ParentNode, targets: ShareTarget[]): ShareTarget[] => {
  const now = read(root);
  return targets.map(t => ({ ...t, journal: now[t.id]?.j ?? null }));
};
/** Once saved: what the server has, unless something else was chosen meanwhile. */
export function savedJournals(root: ParentNode, sent: string, shares: ShareView[]): void {
  if (state(root).value === sent) state(root).value = JSON.stringify(choicesOf(shares));
}
export const journalsNow = (root: ParentNode): string => state(root).value;

/** Asks, when a box is ticked, what of the notes already written goes with it; `changed` comes once it is settled. */
export function bindJournals(root: ParentNode, written: () => Written[], more: boolean, changed: () => void): void {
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
      j = !on ? null : old.length ? await askWhich($('span', c.parentElement!).firstChild!.textContent!, old, more) : 'new';
    if (!box.isConnected) return;
    if (on && !j) {
      c.checked = false;
      return;
    }
    const now = read(root);
    if (j) now[id] = { j };
    else delete now[id];
    state(root).value = JSON.stringify(now);
    changed();
    $<HTMLInputElement>(`[data-journal="${CSS.escape(id)}"]`, box)?.focus();
  };
}
/** The notes to come only, unless all is chosen; those already written can be read there. */
function askWhich(name: string, old: Written[], more: boolean): Promise<'new' | 'all' | null> {
  const g = document.createElement('dialog');
  g.innerHTML = `<form method="dialog"><h2>${h('journal.askTitle', { name })}</h2><p class="soft">${h('journal.askHint')}</p>
  <label class="chk"><input type="radio" name="which" value="new" checked><span>${h('journal.askNew')}</span></label>
  <label class="chk"><input type="radio" name="which" value="all"><span>${h('journal.askAll', { n: old.length })}${more ? `<small>${h('journal.askAllHint')}</small>` : ''}</span></label>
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

/** The shares through which a dream's journal is read; `later`: only once the dream follows the list. */
function readers(d: Dream, list: ListView): { shares: ShareView[]; later: boolean } {
  const own = d.own!,
    given = (l: ShareView[] = []): ShareView[] => l.filter(s => s.journal);
  if (!own.inbox && own.audience === 'some') return { shares: given(own.shares), later: false };
  return { shares: given(list.own?.shares), later: own.inbox || own.audience === 'private' };
}
const reads = (s: ShareView, at: string): boolean => s.journal === 'all' || at >= s.journal!;

/** Who will read a note written now: null when no journal is shared there. Plain text. */
export function willRead(d: Dream, list: ListView, alone: boolean): string | null {
  const { shares, later } = readers(d, list);
  if (!shares.length) return null;
  if (alone) return tx('note.you');
  return tx(later ? 'note.later' : 'note.will', { names: namesOf(shares) });
}
/** Who reads this note, and the button that changes it. */
export function noteReaders(d: Dream, list: ListView, n: Note): string {
  const { shares, later } = readers(d, list),
    who = shares.filter(s => reads(s, n.created));
  if (!shares.length && !n.alone) return '';
  const text = n.alone
    ? tx('note.you')
    : who.length
      ? tx(later ? 'note.later' : 'note.readBy', { names: namesOf(who) })
      : tx('note.before');
  const button =
    n.alone || who.length
      ? `<button type="button" class="chip" data-alone="${esc(n.id)}" data-to="${n.alone ? '' : '1'}">${h(n.alone ? 'note.open' : 'note.keep')}</button>`
      : '';
  return `<div class="row between"><small>${esc(text)}</small>${button}</div>`;
}
/** Those who read the journal of what follows the list, in a sentence; empty when nobody does. Plain text. */
export const listReaders = (list: ListView): string => {
  const l = (list.own?.shares ?? []).filter(s => s.journal);
  return l.length ? tx('who.journal', { names: namesOf(l) }) : '';
};
