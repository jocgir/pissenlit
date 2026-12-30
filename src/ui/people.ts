// Whom to share with: a field where one types a name, and those chosen as chips above it. It suggests the people, the
// sub-groups and the whole groups of my own groups, which the page has already, and nobody else; an address typed whole offers
// to invite it (server/guests.ts), and nothing says whether it has an account. The « combobox » pattern: the
// keyboard stays in the field, the arrows go through the suggestions, Enter takes one, Escape closes them, and Backspace in the
// empty field goes to the last chip. What is chosen is in a hidden field, so that it goes with a form's draft.
import type { GuestView, ListView, ShareGroup, ShareKind, ShareTarget, ShareView } from '../../shared/api.ts';
import { GUEST } from '../../shared/dream.ts';
import { api } from './api.ts';
import { $, $$, busy, esc } from './dom.ts';
import { tellGuest } from './guest.ts';
import { h, tx } from './lang.ts';
import { flat, longDate } from './words.ts';

/** One of those that can be chosen, or that is. `group`: the name of the group it is in, or that it is. */
interface Choice extends ShareTarget {
  name: string;
  group: string;
  /** A guest who has not accepted: until when it waits. */
  waiting?: string;
  /** The id of that group; empty when it is none of mine any more: it can only be taken away. */
  of: string;
}
/** What each kind says of itself, under its name. */
const SAYS: Record<ShareKind, (c: Choice) => string> = {
  member: c => c.group,
  family: c => tx('whom.family', { group: c.group }),
  group: () => tx('share.wholeGroupReadHint'),
  guest: c => (!c.id ? tx('whom.inviteHint') : c.waiting ? tx('whom.waiting', { date: longDate(c.waiting) }) : tx('whom.guests')),
};
const named = (c: Choice): string =>
  c.kind === 'group' ? tx('journal.whole', { name: c.name }) : c.kind === 'guest' && !c.id ? tx('whom.invite', { email: c.name }) : c.name;
/** Everyone who can be chosen, group by group: the whole group, its people, its sub-groups. */
const everyone = (groups: ShareGroup[]): Choice[] =>
  groups.flatMap((g): Choice[] => {
    const at = { group: g.name, of: g.id };
    if (g.id === GUEST) return g.members.map(m => ({ kind: 'guest' as const, ...m, ...at }));
    return [
      { kind: 'group' as const, id: g.id, name: g.name, ...at },
      ...g.members.map(m => ({ kind: 'member' as const, ...m, ...at })),
      ...g.families.map(f => ({ kind: 'family' as const, ...f, ...at })),
    ];
  });
/** Those I share the list or some dream with, the most often first: offered before anything is typed. */
export function sharedWith(list: ListView): ShareTarget[] {
  const times = new Map<string, { t: ShareTarget; n: number }>();
  for (const t of [...(list.own?.shares ?? []), ...list.dreams.flatMap(d => d.own?.shares ?? [])]) {
    const x = times.get(t.id);
    if (x) x.n++;
    else times.set(t.id, { t, n: 1 });
  }
  return [...times.values()].sort((a, b) => b.n - a.n).map(x => x.t);
}

const held = (root: ParentNode): HTMLInputElement => $<HTMLInputElement>('.whom input[type=hidden]', root);
/** A draft may hold anything: what is not a choice is none. */
function read(root: ParentNode): Choice[] {
  try {
    const l = JSON.parse(held(root).value) as Choice[];
    return l.filter(c => typeof c?.id === 'string' && c.kind in SAYS && typeof c.name === 'string');
  } catch {
    return [];
  }
}
/** Someone chosen before, as they are in my groups now; or in none of them. */
const found = (all: Choice[], { kind, id, name, group }: Omit<Choice, 'of'>): Choice =>
  all.find(c => c.id === id && c.kind === kind) ?? { kind, id, name, group, of: '' };
/** The field, `id` being that of what it holds; wirePeople() brings it to life. */
export function peopleField(id: string, groups: ShareGroup[], chosen: ShareView[]): string {
  const all = everyone(groups),
    now = chosen.map(c => found(all, c));
  return `<div class="whom" tabindex="-1"><input type="hidden" id="${id}" value="${esc(JSON.stringify(now))}"><ul class="picks" aria-label="${h('whom.chosen')}"></ul>
  <button type="button" class="link" data-everyone>${h('whom.everyone')}</button>
  <div class="ask"><input type="text" data-typed role="combobox" aria-label="${h('whom.add')}" aria-autocomplete="list" aria-expanded="false" aria-controls="${id}List" placeholder="${h('whom.type')}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done"><ul class="offers" id="${id}List" role="listbox" aria-label="${h('whom.offers')}" hidden></ul></div>
  <p class="err" role="alert" data-left hidden></p><p class="unseen" role="status"></p></div>`;
}
/** What it holds, to send: a whole group stands for all that is in it, and the server refuses what is in none of my groups. */
export function peopleValue(root: ParentNode): ShareTarget[] {
  const l = read(root),
    whole = l.filter(c => c.kind === 'group').map(c => c.of);
  return (
    l
      .filter(c => c.of && (c.kind === 'group' || !whole.includes(c.of)))
      .map(({ kind, id }) => ({ kind, id }))
      // Taken away and put back, it is the same.
      .sort((a, b) => (a.id < b.id ? -1 : 1))
  );
}
/** A name typed and none chosen: said, before anything is sent as if it were. */
export function leftTyped(root: ParentNode): boolean {
  const field = $<HTMLInputElement>('.whom [data-typed]', root),
    said = $('.whom [data-left]', root);
  if (!field.value.trim()) return false;
  said.textContent = tx('whom.left');
  said.hidden = false;
  field.focus();
  return true;
}
/** Those shown that are in none of my groups any more: one taken away is a change, though peopleValue() says the same. */
export const strangers = (root: ParentNode): string =>
  read(root)
    .filter(c => !c.of)
    .map(c => c.id)
    .join();
/** Puts these in it, as the boxes of a draft from before this field had them; it had none for those of no group of mine: they stay. */
export function choose(root: ParentNode, groups: ShareGroup[], is: (t: ShareTarget) => boolean): void {
  held(root).value = JSON.stringify([...read(root).filter(c => !c.of), ...everyone(groups).filter(is)]);
}

/** `near`: whom to offer first; `changed`: something was chosen, or taken away. Returns what draws it anew, after a draft or with the shares saved. */
export function wirePeople(
  root: HTMLElement,
  groups: ShareGroup[],
  near: ShareTarget[],
  changed: () => void,
): (saved?: ShareView[]) => void {
  const box = $('.whom', root),
    field = $<HTMLInputElement>('[data-typed]', box),
    list = $('.offers', box),
    chips = $('.picks', box),
    all = everyone(groups),
    /** Set aside by a whole group, by its id: back if it is taken away. */
    aside = new Map<string, Choice[]>();
  let offered: Choice[] = [],
    at = -1,
    /** « See everyone »: until something is typed. */
    whole = false;
  const covered = (c: Choice, l = read(root)): boolean => c.kind !== 'group' && l.some(x => x.kind === 'group' && x.of === c.of);

  /** What tells it from another of the same name. */
  const more = (c: Choice): string => {
    if (!c.of) return tx('whom.gone');
    const twice = c.kind !== 'group' && all.some(x => x.id !== c.id && x.kind !== 'group' && x.name === c.name);
    return twice || c.waiting ? SAYS[c.kind](c) : '';
  };
  const full = (c: Choice): string => named(c) + (c.of && more(c) ? ` (${more(c)})` : '');
  const draw = (): void => {
    const on = chips.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset.id : null;
    chips.innerHTML = read(root)
      .map(c => {
        return `<li class="pick"><span>${esc(named(c))}${more(c) ? `<small>${esc(more(c))}</small>` : ''}${c.waiting ? `<button type="button" class="link" data-tell="${esc(c.name)}" aria-label="${h('guest.tellTitle', { email: c.name })}">${h('garden.linkShare')}</button>` : ''}</span><button type="button" class="x" data-id="${esc(c.id)}" aria-label="${h('whom.remove', { name: full(c) })}">×</button></li>`;
      })
      .join('');
    chips.hidden = !chips.childElementCount;
    if (on) ($$('[data-id]', chips).find(b => b.dataset.id === on) ?? $('[data-id]', chips) ?? box).focus();
  };
  const say = (text: string): void => {
    $('[role=status]', box).textContent = text;
  };
  const put = (l: Choice[], said: string): void => {
    held(root).value = JSON.stringify(l);
    draw();
    say(said);
    changed();
  };
  const close = (): void => {
    list.hidden = true;
    whole = false;
    at = -1;
    field.setAttribute('aria-expanded', 'false');
    field.removeAttribute('aria-activedescendant');
  };
  const mark = (i: number): void => {
    at = i;
    for (const [n, o] of $$('[role=option]', list).entries()) o.setAttribute('aria-selected', String(n === i));
    const o = i < 0 ? null : $$('[role=option]', list)[i];
    if (o) {
      field.setAttribute('aria-activedescendant', o.id);
      o.scrollIntoView({ block: 'nearest' });
    } else field.removeAttribute('aria-activedescendant');
  };
  /** Above the keyboard of a phone: no longer than what is seen under the field, or over it where there is more room. */
  const fit = (): void => {
    const v = visualViewport,
      start = v ? v.offsetTop : 0,
      // A dialog cuts off what goes past it.
      end = Math.min(v ? v.offsetTop + v.height : innerHeight, box.closest('dialog')?.getBoundingClientRect().bottom ?? Infinity),
      at = field.getBoundingClientRect(),
      [over, under] = [at.top - start - 12, end - at.bottom - 12],
      up = under < 180 && over > under;
    list.classList.toggle('up', up);
    list.style.maxHeight = `${Math.max(90, Math.min(340, up ? over : under))}px`;
  };
  const show = (): void => {
    const l = read(root),
      words = flat(field.value).split(/\s+/).filter(Boolean),
      free = all.filter(c => !l.some(x => x.id === c.id)),
      starts = (c: Choice): boolean => flat(c.name).startsWith(words[0]);
    const email = field.value.trim().toLowerCase();
    if (words.length)
      // Who a whole group brings already is found, and it is said.
      offered = free
        .filter(c => words.every(w => flat(c.name).includes(w)))
        .sort((a, b) => Number(starts(b)) - Number(starts(a)) || Number(a.kind === 'group') - Number(b.kind === 'group'));
    // Written whole, and not one I invited already.
    if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && !all.some(c => c.kind === 'guest' && c.name === email))
      offered.push({ kind: 'guest', id: '', name: email, group: '', of: GUEST });
    if (words.length) whole = false;
    else if (whole) offered = free;
    else {
      const first = near.flatMap(t => free.find(c => c.id === t.id && c.kind !== 'group' && !covered(c, l)) ?? []).slice(0, 5);
      offered = [...first, ...free.filter(c => c.kind === 'group')];
    }
    list.innerHTML =
      offered
        .map(
          (c, i) =>
            `<li role="option" id="${list.id}${i}" aria-selected="false" ${covered(c, l) ? 'aria-disabled="true"' : ''}><b>${esc(named(c))}</b><small>${esc(covered(c, l) ? tx('whom.covered', { group: c.group }) : SAYS[c.kind](c))}</small></li>`,
        )
        .join('') || `<li role="presentation" class="soft">${h(words.length || !all.length ? 'whom.none' : 'whom.nobodyLeft')}</li>`;
    list.hidden = false;
    field.setAttribute('aria-expanded', 'true');
    fit();
    // Typed, the first one is the one Enter takes.
    mark(words.length ? offered.findIndex(c => !covered(c, l)) : -1);
    say(words.length ? tx('whom.found', { n: offered.length }) : '');
  };
  /** Invited now, chosen as anyone is, and its owner given the link to send. */
  const invite = (email: string): Promise<void> =>
    busy(null, async () => {
      field.readOnly = true;
      try {
        const g = await api<GuestView>('POST', '/guests', { email }),
          mine = groups.find(x => x.id === GUEST)!;
        if (!mine.members.some(m => m.id === g.id)) mine.members.push(g);
        const c = everyone([mine]).find(x => x.id === g.id)!;
        if (!all.some(x => x.id === c.id)) all.push(c);
        if (!box.isConnected) return;
        take(c);
        // Where the keyboard comes back to: in the field, the suggestions would hide them.
        $$('[data-id]', chips)
          .find(b => b.dataset.id === g.id)
          ?.focus();
        tellGuest(g.name);
      } catch (e) {
        if (!box.isConnected) throw e;
        const said = $('[data-left]', box);
        said.textContent = (e as Error).message;
        said.hidden = false;
      } finally {
        field.readOnly = false;
      }
    });
  const take = (c: Choice | undefined): void => {
    const l = read(root);
    if (c && !c.id) {
      close();
      if (!field.readOnly) void invite(c.name);
      return;
    }
    if (!c || covered(c, l) || l.some(x => x.id === c.id)) return;
    field.value = '';
    $('[data-left]', box).hidden = true;
    close();
    if (c.kind === 'group')
      aside.set(
        c.id,
        l.filter(x => x.of === c.of),
      );
    put([...l.filter(x => !(c.kind === 'group' && x.of === c.of)), c], tx('whom.added', { name: full(c) }));
  };
  const drop = (id: string): void => {
    const l = read(root),
      i = l.findIndex(c => c.id === id);
    if (i < 0) return;
    put(
      l.flatMap(c => (c.id === id ? (aside.get(id) ?? []) : [c])),
      tx('whom.removed', { name: full(l[i]) }),
    );
    aside.delete(id);
    // On the next one: in the field, a phone would open its keyboard.
    const left = $$('[data-id]', chips);
    (left[Math.min(i, left.length - 1)] ?? $('[data-everyone]', box)).focus();
  };

  chips.onclick = e => {
    const b = (e.target as Element).closest('button');
    if (b?.dataset.tell) tellGuest(b.dataset.tell);
    else if (b) drop(b.dataset.id!);
  };
  chips.onkeydown = e => {
    if (e.key !== 'Backspace' && e.key !== 'Delete') return;
    e.preventDefault();
    drop((e.target as Element).closest('.pick')?.querySelector<HTMLElement>('[data-id]')?.dataset.id ?? '');
  };
  // What is typed is no choice yet: the form or the page around it hears only of what is chosen.
  for (const on of ['input', 'change']) box.addEventListener(on, e => e.stopPropagation());
  field.oninput = () => {
    whole = false;
    $('[data-left]', box).hidden = true;
    show();
  };
  field.onfocus = () => {
    if (matchMedia('(max-width: 700px), (max-height: 500px)').matches) field.scrollIntoView({ block: 'start' });
    if (list.hidden) show();
  };
  field.onclick = () => {
    if (list.hidden) show();
  };
  field.onblur = close;
  field.onkeydown = e => {
    // Composing (Japanese, Chinese…), Enter and the arrows are the keyboard's own. Safari says it by 229 only.
    if (e.isComposing || e.keyCode === 229) return;
    const n = offered.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (list.hidden) show();
      if (offered.length) mark(e.key === 'ArrowDown' ? (at + 1) % offered.length : (at <= 0 ? offered.length : at) - 1);
    } else if (e.key === 'Enter') {
      // Never the form's own.
      e.preventDefault();
      if (!list.hidden && n) take(offered[at]);
    } else if (e.key === 'Escape' && (!list.hidden || field.value)) {
      // The dialog it may be in stays.
      e.preventDefault();
      e.stopPropagation();
      if (list.hidden) field.value = '';
      close();
    } else if (e.key === 'Backspace' && !field.value) {
      const last = $$('[data-id]', chips).at(-1);
      if (last) {
        e.preventDefault();
        last.focus();
      }
    }
  };
  // The field keeps the keyboard: leaving it would close the list before the touch is over.
  list.onpointerdown = e => {
    if (e.pointerType === 'mouse') e.preventDefault();
  };
  list.onmousedown = e => e.preventDefault();
  list.onclick = e => {
    const o = (e.target as Element).closest('[role=option]');
    if (o) take(offered[$$('[role=option]', list).indexOf(o as HTMLElement)]);
  };
  $('[data-everyone]', box).onclick = () => {
    field.value = '';
    whole = true;
    field.focus();
    show();
  };
  const seen = (): void => {
    if (!box.isConnected) for (const on of ['resize', 'scroll']) visualViewport?.removeEventListener(on, seen);
    else if (!list.hidden) fit();
  };
  for (const on of ['resize', 'scroll']) visualViewport?.addEventListener(on, seen);
  draw();
  return saved => {
    // Kept in a draft, and gone from my groups since.
    held(root).value = JSON.stringify((saved ?? read(root)).map(c => found(all, c)));
    draw();
  };
}
