// « For when? » in a dream's form, chosen as « since when? » is; and a field whose number is ready to be typed over.
import {
  aboutDue,
  aheadOf,
  isSeason,
  isSouthern,
  LIMITS,
  nextSeason,
  readAgo,
  readDue,
  readNumber,
  SEASONS,
  seasonDue,
  type AgoUnit,
  type Due,
} from '../../shared/dream.ts';
import { locale } from 'descaps-common/i18n';
import { $, $$, esc, val } from './dom.ts';
import { southern } from './hemisphere.ts';
import { h, lang, tx } from './lang.ts';
import { dueText, seasonMonths, today } from './words.ts';

export const UNITS: AgoUnit[] = ['years', 'months'];
/** A number of years or months, as it is written in a field. */
export const written = (n: number): string =>
  new Intl.NumberFormat(locale(lang()), { maximumFractionDigits: 2, useGrouping: false }).format(n);

/** « About… » is ready to type in: chosen with a finger or the mouse, its field takes the keyboard, and what it says is selected. */
export function readyToType(choice: HTMLElement, field: HTMLInputElement): void {
  let pointed = false,
    entered = false;
  // From key to key among the choices, the keyboard stays on them.
  choice.closest('label')!.addEventListener('pointerdown', () => (pointed = true));
  choice.addEventListener('keydown', () => (pointed = false));
  // After « input », which shows the field.
  choice.addEventListener('change', () => {
    if (pointed) field.focus();
    pointed = false;
  });
  field.addEventListener('focus', () => {
    entered = true;
    field.select();
  });
  // The click that enters the field would leave the cursor in the middle of the number.
  field.addEventListener('click', () => {
    if (entered && field.selectionStart === field.selectionEnd) field.select();
    entered = false;
  });
}

const KINDS = [
  ['', 'form.unknown'],
  ['year', 'form.year'],
  ['about', 'form.within'],
  ['part', 'form.part'],
  ['day', 'form.day'],
] as const;
type Kind = (typeof KINDS)[number][0];
/** A season or a month is one choice, its field telling them apart. */
const kindOf = (d: Due | null): Kind => (!d ? '' : d.kind === 'month' || isSeason(d.kind) ? 'part' : d.kind);

/** For when, and its owner's own words for what no date says. */
export function dueFields(d: Due | null, words: string | null | undefined): string {
  const now = today(),
    kind = kindOf(d),
    first = now.slice(0, 4),
    { n, unit } = d && kind === 'about' ? aheadOf(d, now) : { n: null, unit: 'years' },
    ahead = n === null ? '' : written(Math.max(1, n)),
    part = d && kind === 'part' ? d : nextSeason(now, southern()),
    chosen = isSeason(part.kind) ? part.kind : part.at.slice(5),
    month = new Intl.DateTimeFormat(locale(lang()), { month: 'long', timeZone: 'UTC' }),
    option = (v: string, name: string): string => `<option value="${v}" ${v === chosen ? 'selected' : ''}>${esc(name)}</option>`,
    // What it already says can be saved again, even gone by.
    year = (id: string, at: string): string =>
      `<input type="number" id="${id}" aria-label="${h('form.year')}" inputmode="numeric" required min="${at && at < first ? at : first}" max="2199" value="${at}">`;
  return `<fieldset class="plain" id="when" data-was="${esc(JSON.stringify(d))}"><legend>${h('form.when')}</legend><div class="row radios">${KINDS.map(([k, t]) => `<label class="chk"><input type="radio" name="when" id="w-${k || 'unknown'}" value="${k}" ${k === kind ? 'checked' : ''}><span>${h(t)}</span></label>`).join('')}</div>
  <div data-when="year">${year('wYear', kind === 'year' ? d!.at : '')}</div>
  <div data-when="about" class="row"><input type="text" id="wAgo" class="ago" aria-label="${h('form.howSoon')}" inputmode="decimal" autocomplete="off" maxlength="6" value="${ahead}" data-was="${ahead}"><select id="wUnit" class="unit" aria-label="${h('form.unit')}" data-was="${unit}">${UNITS.map(u => `<option value="${u}" ${u === unit ? 'selected' : ''}></option>`).join('')}</select></div>
  <div data-when="part" class="row"><select id="wPart" class="unit" aria-label="${h('form.part')}"><optgroup label="${h('form.seasons')}">${SEASONS.map(s => option(s, tx('form.season', { season: s }))).join('')}</optgroup><optgroup label="${h('form.eachMonth')}">${Array.from({ length: 12 }, (_, i) => option(String(i + 1).padStart(2, '0'), month.format(Date.UTC(2026, i)))).join('')}</optgroup></select>${year('wPartYear', part.at.slice(0, 4))}</div>
  <div data-when="day"><input type="date" id="wDay" aria-label="${h('form.date')}" required min="${kind === 'day' && d!.at < now ? d!.at : now}" max="2199-12-31" value="${kind === 'day' ? d!.at : ''}"></div>
  <p class="hint" id="wSay" aria-live="polite"></p>
  <label class="f" for="due">${h('form.due')}</label><input type="text" id="due" maxlength="${LIMITS.due}" value="${esc(words)}" placeholder="${h('form.dueHint')}"></fieldset>`;
}
const chosen = (): Kind => ($<HTMLInputElement>('[name=when]:checked')?.value ?? '') as Kind;
const typedAhead = (): number | null => readAgo(val('#wAgo'), val('#wUnit') as AgoUnit);
/** What is chosen, or null while it is not whole: the form then does not go. */
function typedDue(kind: Kind, was: Due | null): Due | null {
  if (kind === 'year' || kind === 'day') return readDue({ kind, at: val(kind === 'year' ? '#wYear' : '#wDay') });
  if (kind === 'about') {
    // As it was, it goes on from the day it was said.
    if (was?.kind === 'about' && ['#wAgo', '#wUnit'].every(q => val(q) === $(q).dataset.was)) return was;
    const months = typedAhead();
    return months === null ? null : aboutDue(months, today());
  }
  const part = val('#wPart'),
    year = val('#wPartYear');
  // A season keeps the hemisphere it was chosen in.
  return readDue(isSeason(part) ? seasonDue(part, year, (was && isSouthern(was)) ?? southern()) : { kind: 'month', at: `${year}-${part}` });
}
export function dueValue(): Due | null {
  const was = JSON.parse($('#when').dataset.was!) as Due | null,
    kind = chosen();
  // Not whole yet: nothing is lost meanwhile.
  return kind ? (typedDue(kind, was) ?? was) : null;
}
/** Shows the field of the kind chosen, and what the page will say. */
export function syncDue(): void {
  const kind = chosen();
  for (const e of $$('[data-when]')) {
    e.hidden = e.dataset.when !== kind;
    // A field out of sight must not stop the form.
    for (const i of $$<HTMLInputElement>('input, select', e)) i.disabled = e.hidden;
  }
  const n = readNumber(val('#wAgo')) || 2,
    bad = kind === 'about' && typedAhead() === null ? tx('form.badAgo') : '',
    d = kind ? typedDue(kind, JSON.parse($('#when').dataset.was!)) : null;
  for (const o of $$<HTMLOptionElement>('#wUnit option')) o.textContent = tx(o.value === 'years' ? 'form.years' : 'form.months', { n });
  $<HTMLInputElement>('#wAgo').setCustomValidity(bad);
  $('#wSay').textContent = bad || (d ? (isSeason(d.kind) ? seasonMonths(d) : dueText(d)) : '');
}
export const bindDue = (): void => readyToType($('#w-about'), $<HTMLInputElement>('#wAgo'));
