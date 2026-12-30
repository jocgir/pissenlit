// The field that says when a dream came true: a day, a month, a year, or about so long ago. Its parts are named after `id`,
// which is the day's own field.
import { aboutSince, agoOf, readAgo, readNumber, sinceAt, sinceFrom, whenAt, type AgoUnit } from '../../shared/dream.ts';
import { locale } from 'descaps-common/i18n';
import { $, $$, esc, val } from './dom.ts';
import { h, lang, tx } from './lang.ts';
import { today, whenText } from './words.ts';

const KINDS = [
  ['day', 'form.day'],
  ['month', 'when.month'],
  ['year', 'form.year'],
  ['about', 'when.ago'],
] as const;
type Kind = (typeof KINDS)[number][0];
const kindOf = (on: string): Kind => (on.startsWith('~') ? 'about' : on.length === 4 ? 'year' : on.length === 7 ? 'month' : 'day');
const chosen = (on: boolean): string => (on ? 'selected' : '');

/** `on`: what it says at first; today when empty. */
export function whenField(id: string, on: string): string {
  const kind = kindOf(on),
    now = today(),
    at = on ? whenAt(on) : now,
    // In years, unless it says otherwise.
    { n, unit } = kind === 'about' ? agoOf(sinceFrom('about', at), now) : { n: 0, unit: 'years' },
    ago = kind === 'about' ? new Intl.NumberFormat(locale(lang()), { maximumFractionDigits: 2, useGrouping: false }).format(n) : '',
    name = new Intl.DateTimeFormat(locale(lang()), { month: 'long', timeZone: 'UTC' }),
    year = (key: string): string =>
      `<input type="number" id="${id}${key}" aria-label="${h('form.year')}" inputmode="numeric" min="1900" max="${now.slice(0, 4)}" value="${at.slice(0, 4)}" required>`;
  return `<fieldset class="plain when" id="${id}When" data-was="${esc(on)}"><legend>${h('done.on')}</legend>
  <select id="${id}Kind" aria-label="${h('when.kind')}">${KINDS.map(([k, t]) => `<option value="${k}" ${chosen(k === kind)}>${h(t)}</option>`).join('')}</select>
  <div data-when="day"><input type="date" id="${id}" aria-label="${h('form.date')}" min="1900-01-01" max="${now}" value="${kind === 'day' ? at : now}" required></div>
  <div data-when="month" class="row"><select id="${id}Month" aria-label="${h('when.month')}">${Array.from({ length: 12 }, (_, i) => {
    const m = String(i + 1).padStart(2, '0');
    return `<option value="${m}" ${chosen(m === (at.slice(5, 7) || now.slice(5, 7)))}>${esc(name.format(new Date(`2024-${m}-01`)))}</option>`;
  }).join('')}</select>${year('MonthYear')}</div>
  <div data-when="year">${year('Year')}</div>
  <div data-when="about" class="row"><input type="text" id="${id}Ago" aria-label="${h('when.howLong')}" inputmode="decimal" autocomplete="off" maxlength="6" placeholder="10" value="${ago}" data-was="${ago}"><select id="${id}Unit" aria-label="${h('form.unit')}" data-was="${unit}">${(
    ['years', 'months'] as const
  )
    .map(u => `<option value="${u}" ${chosen(u === unit)}></option>`)
    .join('')}</select></div>
  <p class="hint" id="${id}Say" aria-live="polite"></p></fieldset>`;
}
const kindNow = (id: string): Kind => val(`#${id}Kind`) as Kind;
const months = (id: string): number | null => readAgo(val(`#${id}Ago`), val(`#${id}Unit`) as AgoUnit);
/** What it says (isWhen); what it said at first as long as what is typed makes no sense, which stops the form (syncWhen). */
export function whenValue(id: string): string {
  const { was = '' } = $(`#${id}When`).dataset,
    kind = kindNow(id),
    year = (key: string): string => (/^(19|20)\d\d$/.test(val(`#${id}${key}`)) ? val(`#${id}${key}`) : '');
  if (kind === 'day') return val(`#${id}`) || was || today();
  if (kind === 'year') return year('Year') || was || today().slice(0, 4);
  if (kind === 'month') return year('MonthYear') ? `${year('MonthYear')}-${val(`#${id}Month`)}` : was || today().slice(0, 7);
  const same = kindOf(was) === 'about' && ['Ago', 'Unit'].every(k => val(`#${id}${k}`) === $(`#${id}${k}`).dataset.was),
    n = months(id);
  return same ? was : n === null ? was || today() : '~' + sinceAt(aboutSince(n, today()));
}
/** Shows the parts of the kind chosen, and what will be kept; what makes no sense stops the form and is said. */
export function syncWhen(id: string): void {
  const kind = kindNow(id),
    field = $(`#${id}When`);
  for (const e of $$('[data-when]', field)) {
    e.hidden = e.dataset.when !== kind;
    for (const i of $$<HTMLInputElement>('input, select', e)) i.disabled = e.hidden;
  }
  const n = readNumber(val(`#${id}Ago`)) || 2,
    badAgo = kind === 'about' && months(id) === null ? tx('form.badAgo') : '',
    later = kind === 'month' && whenValue(id) > today().slice(0, 7) ? tx('when.later') : '';
  for (const o of $$<HTMLOptionElement>(`#${id}Unit option`)) o.textContent = tx(o.value === 'years' ? 'form.years' : 'form.months', { n });
  $<HTMLInputElement>(`#${id}Ago`).setCustomValidity(badAgo);
  $<HTMLSelectElement>(`#${id}Month`).setCustomValidity(later);
  // Nothing typed yet is not a mistake to point out.
  $(`#${id}Say`).textContent = later || (badAgo && val(`#${id}Ago`) ? badAgo : kind === 'about' && !badAgo ? whenText(whenValue(id)) : '');
}
