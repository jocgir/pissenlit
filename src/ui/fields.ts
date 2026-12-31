// What a dream's owner changes where it is read, on its page (inplace.ts): each thing it says, how it is chosen, and how it is
// saved. The questions are those of a new dream's form.
import type { Dream, DreamInput, ListView, Note, ShareGroup, ShareInput, Time } from '../../shared/api.ts';
import {
  isLocked,
  LIMITS,
  placeIn,
  STATUSES,
  toCome,
  type Audience,
  type Due,
  type PlaceInput,
  type Since,
  type Status,
} from '../../shared/dream.ts';
import { bindNew, categoryOptions, NEW } from './category.ts';
import { $, $$, esc } from './dom.ts';
import { bindDue, dueFields, dueValue, syncDue } from './due.ts';
import { audienceField, audienceValue, bindSince, radio, sinceFields, sinceValue, syncSince } from './form.ts';
import { mayMove } from './garden/door.ts';
import { Changed, inGarden, withGarden } from './garden/source.ts';
import { editable, type Field } from './inplace.ts';
import { bindJournals, checkJournals, journalPicker, syncJournals, withJournals } from './journal.ts';
import { h, tx, type MessageKey } from './lang.ts';
import { oddsPicture } from './odds-pictures.ts';
import {
  alsoSeen,
  likelyOf,
  oddsPanel,
  oddsSeen,
  oddsText,
  toldNow,
  panelValue,
  saveOdds,
  syncPanel,
  watched,
  type Likely,
} from './odds.ts';
import { leftTyped, peopleField, peopleValue, sharedWith, strangers, wirePeople } from './people.ts';
import { prioritized } from './priorities.ts';
import { changeSteps, editNote, place, saveTime, shareGroups, update } from './store.ts';
import { syncWhen, whenField, whenValue } from './when.ts';
import { dueText, longDate, nameIn, sinceText, whenText, whoSees } from './words.ts';

/** Its type is known here; the page only passes it on. */
const field = <V>(f: Field<V>): Field => f as unknown as Field;
/** Every field in sight makes sense to the browser. */
const whole = (box: HTMLElement): boolean =>
  $$<HTMLInputElement>('.edits :is(input, select)', box).every(i => i.disabled || i.checkValidity());
const or = (s: string): string => s || tx('form.unknown');

/** Choices one under the other, the first letter of whose name the browser does not go to: few enough to be read. */
const choices = (name: string, all: { id: string; name: string }[], now: string): string =>
  `<div class="menu">${all.map(c => `<label class="chk" ${isLocked(c.id) ? 'data-garden-name' : ''}><input type="radio" name="${name}" id="${name}-${esc(c.id)}" value="${esc(c.id)}" ${c.id === now ? 'checked' : ''}><span>${esc(c.name)}</span></label>`).join('')}</div>`;
const chosen = (name: string, box: HTMLElement): string | undefined => $<HTMLInputElement>(`[name="${name}"]:checked`, box)?.value;

type Word = 'title' | 'why' | 'url';
const word = (key: Word, label: MessageKey, text: Field['text']): Field =>
  field<string | null>({
    key,
    label: tx(label),
    text,
    now: d => d[key],
    send: (v, was, d) => update(d.id, { [key]: v } as DreamInput, { ...d, [key]: was }),
    says: v => v ?? '',
  });
/** My categories as they are now: the locked ones by their names only while they are open. */
const offered = (list: ListView): ListView => withGarden({ ...list, categories: list.categories.filter(c => !isLocked(c.id)), dreams: [] });
const menuOf = (menu: HTMLSelectElement, now: string): string =>
  choices(
    'inCategory',
    [...menu.options].filter(o => o.value !== NEW).map(o => ({ id: o.value, name: o.text })),
    now,
  );
const category = (list: ListView): Field =>
  field<string>({
    key: 'category',
    label: tx('form.category'),
    now: d => placeIn(list.categories, d),
    // Where it was, whatever another device made of that category.
    send: (v, was, d) => update(d.id, { category: v }, { ...d, custom: { id: was, drawing: 'tree' } }),
    says: v => nameIn(offered(list), v),
    ask: (v, d) => (isLocked(v) || inGarden(d) ? mayMove(d, v) : Promise.resolve(v)),
    away: (v, d) => isLocked(v) || inGarden(d),
    undo: (v, was) => !isLocked(v) && !isLocked(was),
    // Its place among my priorities: beside the one it was next to.
    back: async (d, before) => {
      if (!toCome(before)) return;
      const at = placeIn(list.categories, before),
        all = prioritized([...list.dreams.filter(x => x.id !== d.id && !inGarden(x) && placeIn(list.categories, x) === at), before]),
        i = all.indexOf(before),
        where: PlaceInput | null = i > 0 ? { after: all[i - 1].id } : all[1] ? { before: all[1].id } : null;
      if (where) d.own!.rank = await place(d.id, where);
    },
    panel: {
      simple: true,
      // The form's own menu knows how to make a new one, and what is open; it stays out of sight.
      html: v => {
        const now = offered(list);
        return `${choices(
          'inCategory',
          now.categories.map(c => ({ id: c.id, name: nameIn(now, c.id) })),
          v,
        )}<button type="button" class="more" data-new>+ ${h('cat.new')}</button><select id="category" hidden>${categoryOptions(now, v)}</select>`;
      },
      bind: box => {
        const menu = $<HTMLSelectElement>('select', box),
          draw = (id: string): void => {
            const on = $('.menu', box).contains(document.activeElement);
            // Taken away with what it is on, the keyboard would leave the panel, which closes it.
            if (on) $('[data-new]', box).focus({ preventScroll: true });
            $('.menu', box).outerHTML = menuOf(menu, id);
            if (on) $(':checked', $('.menu', box)).focus({ preventScroll: true });
          };
        // It speaks to this alone.
        for (const e of ['input', 'change']) menu.addEventListener(e, x => x.stopPropagation());
        bindNew(menu, list);
        $('[data-new]', box).onclick = () => {
          menu.value = NEW;
          menu.dispatchEvent(new Event('change'));
        };
        let was = menu.value;
        menu.addEventListener('change', () => {
          if (menu.value === NEW || menu.value === was) return;
          was = menu.value;
          draw(was);
          // Just made: it goes there.
          $<HTMLInputElement>(':checked', $('.menu', box)).click();
        });
        // The garden opened or closed meanwhile: its names come and go (garden/open.ts).
        new MutationObserver(() => {
          const id = chosen('inCategory', box);
          draw([...menu.options].some(o => o.value === id) ? id! : was);
        }).observe(menu, { childList: true });
      },
      read: box => chosen('inCategory', box),
    },
  });
const status = (): Field =>
  field<Status>({
    key: 'status',
    label: tx('form.status'),
    now: d => (d.status === 'done' ? undefined : d.status),
    send: (v, was, d) => update(d.id, { status: v }, { ...d, status: was }),
    says: v => tx(`status.${v}`),
    panel: {
      html: v =>
        choices(
          'inStatus',
          STATUSES.filter(s => s !== 'done').map(id => ({ id, name: tx(`status.${id}`) })),
          v,
        ),
      simple: true,
      read: box => chosen('inStatus', box) as Status | undefined,
    },
  });
const since = (): Field =>
  field<Since>({
    key: 'since',
    label: tx('form.since'),
    now: d => d.since,
    send: (v, was, d) => update(d.id, { since: v }, { ...d, since: was }),
    says: v => or(sinceText(v)),
    panel: {
      html: sinceFields,
      bind: bindSince,
      sync: syncSince,
      read: box => (whole(box) ? sinceValue() : undefined),
      whole: () => ['unknown', 'childhood'].includes(sinceValue().kind),
    },
  });
interface When {
  dueOn: Due | null;
  due: string | null;
}
const dueSays = ({ dueOn, due }: When): string => or([dueOn && dueText(dueOn), due].filter(Boolean).join(' · '));
const due = (): Field =>
  field<When>({
    key: 'due',
    label: tx('form.when'),
    now: d => (d.status === 'done' ? undefined : { dueOn: d.dueOn ?? null, due: d.due ?? null }),
    send: (v, was, d) => update(d.id, v, { ...d, ...was }),
    says: dueSays,
    panel: {
      html: v => dueFields(v.dueOn, v.due),
      bind: bindDue,
      sync: syncDue,
      read: box => (whole(box) ? { dueOn: dueValue(), due: $<HTMLInputElement>('#due', box).value.trim() || null } : undefined),
    },
  });

/** How likely it is: its answer, and who reads it; the others, the theme and whether it is shown, once it is touched. */
const odds = (list: ListView, d: Dream): Field =>
  field<Likely>({
    key: 'odds',
    label: tx('odds.title'),
    now: x => (toCome(x) && x.own ? likelyOf(x) : undefined),
    send: (v, was, x) => saveOdds(x, v, was),
    says: (v, x) => (v.odds ? `${tx(`odds.${v.odds.theme}.${v.odds.level}`)} · ${oddsSeen(x, list)}` : or('')),
    panel: { html: v => oddsPanel(v, d, list), sync: () => syncPanel(d, list), read: panelValue },
  });

/** One of the times it came true: its day, thanks to whom, and the memory. */
const ofTime = (t: Time, n: number): Record<'on' | 'thanks' | 'memory', Field> => {
  const id = `t${n}On`,
    at = (d: Dream): Time | undefined => d.times.find(x => x.id === t.id),
    send = (k: 'on' | 'thanks' | 'memory') => (v: string | null, was: string | null, d: Dream) =>
      saveTime(d, t.id, { [k]: v }, { ...(at(d) ?? t), [k]: was });
  return {
    on: field<string>({
      key: 'on:' + t.id,
      label: tx('done.on'),
      now: d => at(d)?.on,
      send: send('on'),
      says: v => whenText(v) || tx('time.noDate'),
      panel: {
        html: v => whenField(id, v),
        sync: () => syncWhen(id),
        read: box => (whole(box) ? whenValue(id) : undefined),
      },
    }),
    thanks: field<string | null>({
      key: 'thanks:' + t.id,
      label: tx('done.thanks'),
      text: { max: LIMITS.thanks },
      now: d => at(d)?.thanks,
      send: send('thanks'),
      says: v => v ?? '',
    }),
    memory: field<string | null>({
      key: 'memory:' + t.id,
      label: tx('done.memory'),
      text: { max: LIMITS.memory, many: true },
      now: d => at(d)?.memory,
      send: send('memory'),
      says: v => v ?? '',
    }),
  };
};
const step = (text: string, i: number): Field => {
  // What was asked last: with no answer, it may be its name by now.
  let asked: string | null = null;
  return field<string>({
    key: `step:${i}:${text}`,
    label: text,
    text: { max: LIMITS.step, needed: true },
    now: d => (d.steps.some(s => s.text === text) ? text : undefined),
    send: async (v, was, d) => {
      let there = false;
      const before = asked;
      asked = v;
      const x = await changeSteps(d, l => {
        const at = (name: string): number => (l[i]?.text === name ? i : l.findIndex(s => s.text === name)),
          n = at(was) < 0 && before !== null ? at(before) : at(was);
        there = n >= 0;
        return l.map((s, k) => (k === n ? { ...s, text: v } : s));
      });
      // Removed, or changed, on another device.
      if (!there && !x.steps.some(s => s.text === v)) throw new Changed(x);
      return x;
    },
    says: v => v,
  });
};
const note = (n: Note): Field =>
  field<string>({
    key: 'note:' + n.id,
    label: `${tx('dream.journal')}, ${longDate(n.created)}`,
    text: { max: LIMITS.note, many: true, needed: true },
    now: d => d.own?.notes.find(x => x.id === n.id)?.text,
    send: (v, was, d) => editNote(d, n.id, v, was),
    says: v => v,
  });

interface Seen {
  audience: Audience;
  shares: ShareInput[];
}
/** With the notes each of them reads, to put it back as it was. */
const seenNow = ({ own }: Dream): Seen => ({
  audience: own!.audience,
  shares: own!.shares.map(({ kind, id, journal }) => ({
    kind,
    id,
    ...(journal ? { journal: { notes: own!.notes.filter(n => n.readers?.includes(id)).map(n => n.id) } } : {}),
  })),
});
/** The same whatever their order. A journal kept as it is, is the one there `was`. */
const inWords = ({ audience, shares }: Seen, was?: Seen): string => {
  const notes = ({ kind, id, journal }: ShareInput): string[] | null => {
    if (journal !== 'keep') return journal ? [...journal.notes].sort() : null;
    const before = was?.shares.find(s => s.kind === kind && s.id === id);
    return before ? notes(before) : null;
  };
  return JSON.stringify([audience, ...shares.map(s => JSON.stringify([s.kind, s.id, notes(s)])).sort()]);
};
/** Who sees it, as a whole and only once it is confirmed. A dream of a locked category is seen by whoever opens that category. */
const seen = (list: ListView, d: Dream): Field => {
  let groups: ShareGroup[] = [];
  return field<Seen>({
    key: 'seen',
    label: tx('form.audience'),
    now: seenNow,
    // Who reads how likely it is changes with it.
    send: (v, was, now) =>
      watched(
        now,
        toldNow(now) && (v.audience !== 'private' || was.audience !== 'private'),
        () => update(now.id, { audience: v.audience, shares: v.shares }, now),
        { was: inWords(was), v: inWords(v, was), of: x => inWords(seenNow(x)) },
      ),
    says: (_, x) => whoSees(x, list),
    // Not what would let someone see it again without being asked.
    undo: (_, was) => was.audience === 'private',
    panel: {
      asks: true,
      ready: async () => {
        groups = await shareGroups();
      },
      html: () =>
        audienceField(
          list,
          d.own!.audience,
          `${radio('some', d.own!.audience, h('form.some'), h('form.someHint'))}<div id="some">${peopleField('whom', groups, d.own!.shares)}${journalPicker(d.own!.shares)}</div>`,
          alsoSeen([d], true),
        ),
      bind: (box, changed) => {
        const some = $('#some', box),
          drawPeople = wirePeople(some, groups, sharedWith(list), () => {
            syncJournals(some, groups, peopleValue(some));
            changed();
          });
        bindJournals(some, () => (d.own?.notes ?? []).map(n => ({ title: d.title, note: n })), changed);
        // Brought back with what was chosen before.
        queueMicrotask(() => {
          checkJournals(some, d.own!.shares);
          drawPeople();
          syncJournals(some, groups, peopleValue(some));
        });
      },
      sync: box => {
        $('#some', box).hidden = audienceValue() !== 'some';
        syncJournals($('#some', box), groups, peopleValue($('#some', box)));
      },
      holds: box => {
        const some = $('#some', box),
          audience = audienceValue();
        if (audience !== 'some') return audience;
        return JSON.stringify([
          inWords({ audience, shares: withJournals(some, peopleValue(some)) }, seenNow(d)),
          strangers(some),
          $<HTMLInputElement>('[data-typed]', some).value.trim(),
        ]);
      },
      read: box => {
        const audience = audienceValue(),
          some = $('#some', box);
        if (audience === 'some' && leftTyped(some)) return;
        return { audience, shares: audience === 'some' ? withJournals(some, peopleValue(some)) : [] };
      },
    },
  });
};

export interface Fields {
  title: Field;
  why: Field;
  url: Field;
  category: Field;
  status: Field;
  since: Field;
  due: Field;
  odds: Field;
  times: ReturnType<typeof ofTime>[];
  steps: Field[];
  notes: Field[];
  seen?: Field;
}
export const fieldsOf = (d: Dream, list: ListView): Fields => ({
  title: word('title', 'inplace.title', { max: LIMITS.title, needed: true }),
  why: word('why', 'form.why', { max: LIMITS.why, many: true }),
  url: word('url', 'form.link', { max: LIMITS.url, mode: 'url' }),
  category: category(list),
  status: status(),
  since: since(),
  due: due(),
  odds: odds(list, d),
  times: d.times.map(ofTime),
  steps: d.steps.map((s, i) => step(s.text, i)),
  notes: (d.own?.notes ?? []).map(note),
  ...(inGarden(d) ? {} : { seen: seen(list, d) }),
});
export const allOf = (f: Fields): Field[] =>
  Object.values(f).flatMap((x: Field | Field[] | Fields['times'] | undefined) =>
    !x ? [] : Array.isArray(x) ? x.flatMap(y => ('key' in y ? [y] : Object.values(y))) : [x],
  );

/** A line of the page: what it is called, and what it says; nothing yet, only the way to say it. `picture`, `under`: HTML. */
export const line = (f: Field, says: string, picture = '', under = ''): string =>
  editable(f, says ? `<p><span class="soft">${esc(f.label)}</span> <b data-says>${picture}${esc(says)}</b></p>` : '', under);
/** Under the title: the category, and what is chosen of a dream. */
export function facts(d: Dream, f: Fields, list: ListView): string {
  const done = d.status === 'done',
    when = { dueOn: d.dueOn ?? null, due: d.due ?? null },
    likely = d.own?.odds;
  return `<div class="facts">${line(f.category, nameIn(list, placeIn(list.categories, d)))}${
    done
      ? line(f.since, sinceText(d.since))
      : `${line(f.status, tx(`status.${d.status}`))}${line(f.due, when.dueOn || when.due ? dueSays(when) : '')}`
  }${toCome(d) ? line(f.odds, oddsText(d), ...(likely ? [oddsPicture(likely), `<small class="soft" id="oddsSeen">${esc(oddsSeen(d, list))}</small>`] : [])) : ''}</div>`;
}
