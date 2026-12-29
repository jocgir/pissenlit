// A dream's form: a new one (#new[&c=category]) or one of mine (#edit=id). What is typed is kept in this browser until it
// is saved or cancelled; saving a dream sends only what changed, so another device's changes are left alone.
import type { Dream, DreamInput } from '../../shared/api.ts';
import {
  aboutSince,
  agoOf,
  LIMITS,
  placeIn,
  readAgo,
  readNumber,
  STATUSES,
  UNKNOWN,
  type AgoUnit,
  type Audience,
  type Since,
  type Status,
} from '../../shared/dream.ts';
import { $, $$, app, busy, esc, toast, val } from './dom.ts';
import { dropDraft, keepDraft, readDraft, type Draft } from './drafts.ts';
import { bindNew, categoryOptions } from './category.ts';
import { discard } from './inbox.ts';
import { dropHint, takePhotos } from './drop.ts';
import { locale } from 'descaps-common/i18n';
import { h, lang, tx } from './lang.ts';
import { fatal, footer, top } from './layout.ts';
import { open, pageTitle } from './list.ts';
import { go } from './nav.ts';
import { filesOf, sendPhotos } from './photo.ts';
import { pickerValue, sharePicker, wirePickers } from './share.ts';
import { create, href, MINE, shareGroups, update } from './store.ts';
import { listNames, sinceText, today } from './words.ts';

const thisYear = (): number => new Date().getFullYear();
const checked = (name: string): string => $<HTMLInputElement>(`[name=${name}]:checked`)?.value ?? '';
const on = (x: boolean): string => (x ? 'checked' : '');

const UNITS: AgoUnit[] = ['years', 'months'];
/** « Since when? »: not specified, a year, about so many years, childhood, or a day. */
export function sinceFields(s: Since): string {
  const y = thisYear(),
    // What « about » starts with, and comes back to as long as it is not changed: an older one keeps its year alone.
    was = s.kind === 'about' ? s : aboutSince(120, today()),
    { n, unit } = agoOf(was, today()),
    ago = new Intl.NumberFormat(locale(lang()), { maximumFractionDigits: 2, useGrouping: false }).format(n),
    kinds = [
      ['unknown', 'form.unknown'],
      ['year', 'form.year'],
      ['about', 'form.about'],
      ['childhood', 'form.childhood'],
      ['day', 'form.day'],
    ] as const;
  return `<fieldset class="plain"><legend>${h('form.since')}</legend><div class="row radios">${kinds.map(([k, t]) => `<label class="chk"><input type="radio" name="since" id="s-${k}" value="${k}" ${on(s.kind === k)}><span>${h(t)}</span></label>`).join('')}</div>
  <div data-since="year"><input type="number" id="sYear" aria-label="${h('form.year')}" inputmode="numeric" min="1900" max="${y}" value="${s.kind === 'year' ? s.at : y}"></div>
  <div data-since="about" class="row" data-was="${esc(JSON.stringify(was))}"><input type="text" id="sAgo" aria-label="${h('form.howLong')}" inputmode="decimal" autocomplete="off" maxlength="6" value="${ago}" data-was="${ago}"><select id="sUnit" aria-label="${h('form.unit')}" data-was="${unit}">${UNITS.map(u => `<option value="${u}" ${u === unit ? 'selected' : ''}></option>`).join('')}</select></div>
  <div data-since="day"><input type="date" id="sDay" aria-label="${h('form.date')}" min="1900-01-01" max="${today()}" value="${s.kind === 'day' ? s.at : today()}"></div>
  <p class="hint" id="sSay" aria-live="polite"></p></fieldset>`;
}
/** The months of « about », or null when what is typed makes no sense. */
const typedAgo = (): number | null => readAgo(val('#sAgo'), val('#sUnit') as AgoUnit);
export function sinceValue(): Since {
  const kind = checked('since') as Since['kind'];
  if (kind === 'unknown' || kind === 'childhood') return { kind, at: null };
  if (kind === 'day') return { kind, at: val('#sDay') || today() };
  if (kind === 'year') return { kind, at: String(Number(val('#sYear')) || thisYear()) };
  const same = ['#sAgo', '#sUnit'].every(q => val(q) === $(q).dataset.was),
    months = typedAgo();
  // Not a number: the form does not go (syncSince), and nothing is lost meanwhile.
  return same || months === null ? JSON.parse($('[data-since=about]').dataset.was!) : aboutSince(months, today());
}
/** Shows the field of the kind chosen, and what the page will say. */
export function syncSince(): void {
  const kind = checked('since');
  for (const e of $$('[data-since]')) {
    e.hidden = e.dataset.since !== kind;
    // A field out of sight must not stop the form.
    for (const i of $$<HTMLInputElement>('input, select', e)) i.disabled = e.hidden;
  }
  const n = readNumber(val('#sAgo')) || 2,
    bad = kind === 'about' && typedAgo() === null ? tx('form.badAgo') : '';
  for (const o of $$<HTMLOptionElement>('#sUnit option')) o.textContent = tx(o.value === 'years' ? 'form.years' : 'form.months', { n });
  $<HTMLInputElement>('#sAgo').setCustomValidity(bad);
  $('#sSay').textContent = bad || sinceText(sinceValue());
}

const read = (): Draft =>
  Object.fromEntries(
    $$<HTMLInputElement>('#dreamForm :is(input, select, textarea)')
      .filter(e => e.type !== 'file')
      .map(e => [e.id || `${e.dataset.share}:${e.dataset.id}`, /radio|checkbox/.test(e.type) ? e.checked : e.value]),
  );
function write(d: Draft): void {
  for (const e of $$<HTMLInputElement>('#dreamForm :is(input, select, textarea)')) {
    const v = d[e.id || `${e.dataset.share}:${e.dataset.id}`];
    if (typeof v === 'boolean') e.checked = v;
    else if (typeof v === 'string' && e.type !== 'file') e.value = v;
  }
}
/** What the form holds, as the API takes it. */
function input(isDone: boolean): DreamInput {
  const audience = checked('audience') as Audience;
  return {
    title: val('#title').trim(),
    category: val('#category'),
    since: sinceValue(),
    why: val('#why').trim() || null,
    url: val('#url').trim() || null,
    audience,
    shares: audience === 'some' ? pickerValue($('#some')) : [],
    ...(isDone
      ? { doneOn: val('#doneOn'), thanks: val('#thanks').trim() || null, memory: val('#memory').trim() || null }
      : { status: val('#status') as Status, due: val('#due').trim() || null }),
  };
}

export async function viewForm(id: string | null, category: string | null): Promise<void> {
  const o = await open(MINE);
  if (!o) return;
  const here = location.hash,
    d = id ? o.list.dreams.find(x => x.id === id) : undefined;
  if (id && !d) {
    fatal(tx('dream.gone'), o.nav);
    return;
  }
  const groups = await shareGroups().catch(() => null);
  if (here !== location.hash) return;
  if (!groups) {
    fatal(tx('common.serverDown'), o.nav);
    return;
  }
  const e: Partial<Dream> = d ?? {},
    done = e.status === 'done',
    audience = e.own?.audience ?? 'private',
    inCategory = d ? placeIn(o.list.categories, d) : (o.list.categories.find(c => c.id === category)?.id ?? 'travel'),
    draftKey = id ?? 'new',
    back = d ? href(MINE, 'd', d.id) : href(MINE);
  const radio = (v: Audience, title: string, hint: string): string =>
    `<label class="chk"><input type="radio" name="audience" id="a-${v}" value="${v}" ${on(audience === v)}><span>${title}<small>${hint}</small></span></label>`;
  pageTitle(tx(d ? 'form.edit' : 'form.new'));
  app.innerHTML = `${top(o.nav)}<main class="wrap narrow"><h1>${h(d ? 'form.edit' : 'form.new')}</h1><form id="dreamForm">
  <label class="f" for="title">${h('form.title')}</label><input type="text" id="title" required maxlength="${LIMITS.title}" value="${esc(e.title)}" placeholder="${h('form.titleHint')}">
  <label class="f" for="category">${h('form.category')}</label><select id="category">${categoryOptions(o.list, inCategory)}</select>
  ${sinceFields(e.since ?? UNKNOWN)}
  ${
    done
      ? `<label class="f" for="doneOn">${h('done.on')}</label><input type="date" id="doneOn" max="${today()}" value="${esc(e.doneOn)}" required>
  <label class="f" for="thanks">${h('done.thanks')}</label><input type="text" id="thanks" maxlength="${LIMITS.thanks}" value="${esc(e.thanks)}" placeholder="${h('done.thanksHint')}">
  <label class="f" for="memory">${h('done.memory')}</label><textarea id="memory" rows="4" maxlength="${LIMITS.memory}">${esc(e.memory)}</textarea>`
      : `<label class="f" for="status">${h('form.status')}</label><select id="status">${STATUSES.filter(s => s !== 'done')
          .map(s => `<option value="${s}" ${s === e.status ? 'selected' : ''}>${h(`status.${s}`)}</option>`)
          .join('')}</select>
  <label class="f" for="due">${h('form.due')}</label><input type="text" id="due" maxlength="${LIMITS.due}" value="${esc(e.due)}" placeholder="${h('form.dueHint')}">`
  }
  <label class="f" for="why">${h('form.why')}</label><textarea id="why" rows="3" maxlength="${LIMITS.why}">${esc(e.why)}</textarea>
  <label class="f" for="url">${h('form.link')}</label><input type="text" inputmode="url" id="url" maxlength="${LIMITS.url}" value="${esc(e.url)}" placeholder="https://">
  ${d ? '' : `<label class="f" for="file">${h('form.photo')}</label><input type="file" id="file" accept="image/*" multiple>${dropHint()}`}
  <fieldset class="plain"><legend>${h('form.audience')}</legend>${radio('list', h('form.asList'), esc(listNames(o.list)))}${groups.length ? radio('some', h('form.some'), h('form.someHint')) : ''}<div id="some">${sharePicker(groups, e.own?.shares ?? [])}</div>${radio('private', h('form.private'), h('form.privateHint'))}</fieldset>
  <div class="row mt"><button class="btn">${h(d ? 'common.save' : 'form.plant')}</button><a class="btn ghost" id="cancel" href="${back}">${h('common.cancel')}</a>${d ? `<button type="button" class="chip" id="delete">${h('form.delete')}</button>` : ''}</div></form></main>${footer()}`;

  const sync = (): void => {
    syncSince();
    $('#some').hidden = checked('audience') !== 'some';
    wirePickers();
  };
  sync();
  const before = input(done),
    draft = readDraft(draftKey);
  if (draft) {
    // From before there were categories of one's own: it names the app's the dream went by, not a choice.
    if (!draft.v && d?.custom && draft.category === d.category) delete draft.category;
    write(draft);
    // The one chosen then is gone.
    if (!val('#category')) $<HTMLSelectElement>('#category').value = inCategory;
    sync();
    if (JSON.stringify(input(done)) !== JSON.stringify(before)) toast(tx('form.restored'));
  }
  bindNew($('#category'), o.list);
  const f = $<HTMLFormElement>('#dreamForm');
  if (!d) takePhotos(f, '#file', { waits: true });
  f.addEventListener('input', () => {
    sync();
    keepDraft(draftKey, { ...read(), v: '2' });
  });
  $('#cancel').onclick = () => dropDraft(draftKey);
  if ($('#delete'))
    $('#delete').onclick = ev =>
      busy(ev.currentTarget as HTMLButtonElement, async () => {
        await discard(d!.id, tx('dream.deleted'));
        dropDraft(draftKey);
        go('');
      });
  f.onsubmit = ev => {
    ev.preventDefault();
    void busy($<HTMLButtonElement>('.btn', f), async () => {
      const now = input(done);
      if (d) {
        const changed = Object.fromEntries(
          Object.entries(now).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k as keyof DreamInput])),
        ) as DreamInput;
        if (Object.keys(changed).length) await update(d.id, changed);
        dropDraft(draftKey);
        go(back.slice(1));
        return;
      }
      await plant(now, filesOf($<HTMLInputElement>('#file')), () => dropDraft(draftKey));
    });
  };
}
/** Makes a dream, then sends its photos, then shows it: a photo refused loses neither the dream nor the others. */
export async function plant(b: DreamInput, photos: Blob[], made: () => void): Promise<void> {
  const d = await create(b);
  made();
  // The page's own photo, which the server fetches: too big or refused, it is said.
  const why =
    (b.photoUrl && !d.photos.length ? tx('photo.notSaved', { why: tx('photo.unreadable') }) : '') ||
    (await sendPhotos(d.id, 'dream', photos)).failed;
  go(b.inbox ? '' : href(MINE, 'd', d.id).slice(1));
  toast(why || tx(b.inbox ? 'link.kept' : 'dream.planted'), why ? 8000 : 2600, !!why);
}
