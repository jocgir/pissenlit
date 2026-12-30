// What a dream's owner changes where it is read, on its page (inplace.ts): each thing it says, how it is chosen, and how it is
// saved. The questions are those of a new dream's form.
import type { Dream, DreamInput, ListView, Note, ShareGroup, ShareInput, Time } from '../../shared/api.ts';
import { isLocked, LIMITS, placeIn, STATUSES, type Audience, type Due, type Since, type Status } from '../../shared/dream.ts';
import { bindNew, categoryOptions, NEW } from './category.ts';
import { $, $$, esc } from './dom.ts';
import { bindDue, dueFields, dueValue, syncDue } from './due.ts';
import { audienceField, audienceValue, bindSince, radio, sinceFields, sinceValue, syncSince } from './form.ts';
import { mayMove } from './garden/door.ts';
import { Changed, inGarden } from './garden/source.ts';
import { editable, type Field } from './inplace.ts';
import { bindJournals, journalPicker, syncJournals, withJournals } from './journal.ts';
import { h, tx, type MessageKey } from './lang.ts';
import { leftTyped, peopleField, peopleValue, sharedWith, wirePeople } from './people.ts';
import { changeSteps, editNote, saveTime, shareGroups, update } from './store.ts';
import { syncWhen, whenField, whenValue } from './when.ts';
import { dueText, longDate, nameIn, sinceText, whenText } from './words.ts';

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
const category = (list: ListView): Field =>
  field<string>({
    key: 'category',
    label: tx('form.category'),
    now: d => placeIn(list.categories, d),
    // Where it was, whatever another device made of that category.
    send: (v, was, d) => update(d.id, { category: v }, { ...d, custom: { id: was, drawing: 'tree' } }),
    says: v => nameIn(list, v),
    ask: (v, d) => (isLocked(v) || inGarden(d) ? mayMove(d, v) : Promise.resolve(v)),
    undo: (v, was) => !isLocked(v) && !isLocked(was),
    panel: {
      // The form's own menu knows how to make a new one; it stays out of sight.
      html: v =>
        `${choices(
          'inCategory',
          list.categories.map(c => ({ id: c.id, name: nameIn(list, c.id) })),
          v,
        )}<button type="button" class="more" data-new>+ ${h('cat.new')}</button><select id="category" hidden>${categoryOptions(list, v)}</select>`,
      bind: (box, changed) => {
        const menu = $<HTMLSelectElement>('select', box);
        bindNew(menu, list);
        $('[data-new]', box).onclick = () => {
          menu.value = NEW;
          menu.dispatchEvent(new Event('change'));
        };
        menu.addEventListener('change', () => {
          const id = menu.value;
          if (id === NEW || id === chosen('inCategory', box)) return;
          $('.menu', box).outerHTML = choices(
            'inCategory',
            list.categories.map(c => ({ id: c.id, name: nameIn(list, c.id) })),
            id,
          );
          changed();
        });
      },
      read: box => chosen('inCategory', box),
      whole: () => true,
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
      read: box => chosen('inStatus', box) as Status | undefined,
      whole: () => true,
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
const step = (text: string, i: number): Field =>
  field<string>({
    key: `step:${i}:${text}`,
    label: text,
    text: { max: LIMITS.step, needed: true },
    now: d => (d.steps.some(s => s.text === text) ? text : undefined),
    send: async (v, was, d) => {
      let there = false;
      const x = await changeSteps(d, l => {
        const n = l[i]?.text === was ? i : l.findIndex(s => s.text === was);
        there = n >= 0;
        return l.map((s, k) => (k === n ? { ...s, text: v } : s));
      });
      // Removed, or changed, on another device.
      if (!there && !x.steps.some(s => s.text === v)) throw new Changed(x);
      return x;
    },
    says: v => v,
  });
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
/** Who sees it, as a whole and only once it is confirmed. A dream of a locked category is seen by whoever opens that category. */
const seen = (list: ListView, d: Dream): Field => {
  let groups: ShareGroup[] = [];
  return field<Seen>({
    key: 'seen',
    label: tx('form.audience'),
    // With the notes each of them reads, to put it back as it was.
    now: ({ own }) => ({
      audience: own!.audience,
      shares: own!.shares.map(({ kind, id, journal }) => ({
        kind,
        id,
        ...(journal ? { journal: { notes: own!.notes.filter(n => n.readers?.includes(id)).map(n => n.id) } } : {}),
      })),
    }),
    send: (v, _, now) => update(now.id, { audience: v.audience, shares: v.shares }, now),
    says: () => '',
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
          drawPeople();
          syncJournals(some, groups, peopleValue(some));
        });
      },
      sync: box => {
        $('#some', box).hidden = audienceValue() !== 'some';
        syncJournals($('#some', box), groups, peopleValue($('#some', box)));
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
  times: d.times.map(ofTime),
  steps: d.steps.map((s, i) => step(s.text, i)),
  notes: (d.own?.notes ?? []).map(note),
  ...(inGarden(d) ? {} : { seen: seen(list, d) }),
});
export const allOf = (f: Fields): Field[] =>
  Object.values(f).flatMap((x: Field | Field[] | Fields['times'] | undefined) =>
    !x ? [] : Array.isArray(x) ? x.flatMap(y => ('key' in y ? [y] : Object.values(y))) : [x],
  );

/** A line of the page: what it is called, and what it says; nothing yet, only the way to say it. */
export const line = (f: Field, says: string): string =>
  editable(f, says ? `<p><span class="soft">${esc(f.label)}</span> <b data-says>${esc(says)}</b></p>` : '');
/** Under the title: the category, and what is chosen of a dream. */
export function facts(d: Dream, f: Fields, list: ListView): string {
  const done = d.status === 'done',
    when = { dueOn: d.dueOn ?? null, due: d.due ?? null };
  return `<div class="facts">${line(f.category, nameIn(list, placeIn(list.categories, d)))}${
    done
      ? line(f.since, sinceText(d.since))
      : `${line(f.status, tx(`status.${d.status}`))}${line(f.due, when.dueOn || when.due ? dueSays(when) : '')}`
  }</div>`;
}
