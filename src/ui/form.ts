// A dream's form: a new one (#new[&c=category]) or one of mine (#edit=id). What is typed is kept in this browser until it
// is saved or cancelled; saving a dream sends only what changed, so another device's changes are left alone. In the garden, or
// about to go there, what is typed is kept in the open garden's memory only (garden/open.ts).
import type { Dream, DreamInput, ListView } from '../../shared/api.ts';
import {
  FIRST,
  aboutSince,
  agoOf,
  isLocked,
  LIMITS,
  MAX_AGE,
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
import { birth } from './birth.ts';
import { download } from './api.ts';
import { $, $$, app, busy, esc, oops, toast, val } from './dom.ts';
import { dropDraft, keepDraft, readDraft, type Draft } from './drafts.ts';
import { bindNew, categoryOptions, NEW } from './category.ts';
import { ageField, askBirth, bindDue, dueFields, dueValue, myAge, ofAge, readyToType, syncDue, typedAge, UNITS, written } from './due.ts';
import { discard } from './inbox.ts';
import { dropHint, pastePhoto, put, takePhotos } from './drop.ts';
import { askConflict } from './garden/conflict.ts';
import { askInto, mayMove, viewDoor } from './garden/door.ts';
import { closedError, draftOf, dropSecret, keepSecret, mine, setAside } from './garden/open.ts';
import { during } from './garden/lock.ts';
import { begunAs, begunFrom, Changed, inGarden } from './garden/source.ts';
import { h, tx } from './lang.ts';
import { fatal, footer, top } from './layout.ts';
import { open, pageTitle } from './list.ts';
import { go, redraw } from './nav.ts';
import { alsoSeen, dropOldOdds, oddsField, oddsTold, oddsValue, oddsWere, startTheme, syncOdds } from './odds.ts';
import { choose, leftTyped, peopleField, peopleValue, sharedWith, strangers, wirePeople } from './people.ts';
import { filesOf, sendPhotos } from './photo.ts';
import { bindJournals, checkJournals, journalPicker, listReaders, syncJournals, withJournals } from './journal.ts';
import { create, href, MINE, shareGroups, update } from './store.ts';
import { syncWhen, whenField, whenValue } from './when.ts';
import { firstAudience, listSeers, sinceText, today } from './words.ts';

const thisYear = (): number => new Date().getFullYear();
const checked = (name: string): string => $<HTMLInputElement>(`[name=${name}]:checked`)?.value ?? '';
const on = (x: boolean): string => (x ? 'checked' : '');

/** « Since when? »: not specified, a year, about so many years, an age, or a day; childhood, only where it is said already. */
export function sinceFields(s: Since): string {
  const y = thisYear(),
    // « About » starts empty, or with what the dream says, and that is kept as long as it is not changed: an older one keeps
    // its year alone.
    { n, unit } = s.kind === 'about' ? agoOf(s, today()) : { n: null, unit: 'years' },
    ago = n === null ? '' : written(n),
    kinds = (
      [
        ['unknown', 'form.unknown'],
        ['year', 'form.year'],
        ['about', 'form.about'],
        ['childhood', 'form.childhood'],
        ['age', 'form.sinceAge'],
        ['day', 'form.day'],
      ] as const
    ).filter(([k]) => (k !== 'childhood' && k !== 'age') || s.kind === k || (k === 'age' && birth()));
  return `<fieldset class="plain"><legend>${h('form.since')}</legend><div class="row radios">${kinds.map(([k, t]) => `<label class="chk"><input type="radio" name="since" id="s-${k}" value="${k}" ${on(s.kind === k)}><span>${h(t)}</span></label>`).join('')}</div>
  <div data-since="year"><input type="number" id="sYear" aria-label="${h('form.year')}" inputmode="numeric" min="1900" max="${y}" value="${s.kind === 'year' ? s.at : y}"></div>
  <div data-since="about" class="row" data-was="${esc(JSON.stringify(s))}"><input type="text" id="sAgo" class="ago" aria-label="${h('form.howLong')}" inputmode="decimal" autocomplete="off" maxlength="6" value="${ago}" data-was="${ago}"><select id="sUnit" class="unit" aria-label="${h('form.unit')}" data-was="${unit}">${UNITS.map(u => `<option value="${u}" ${u === unit ? 'selected' : ''}></option>`).join('')}</select></div>
  <div data-since="age">${ageField('sAge', s.age)}</div>
  <div data-since="day"><input type="date" id="sDay" aria-label="${h('form.date')}" min="1900-01-01" max="${today()}" value="${s.kind === 'day' ? s.at : today()}"></div>
  <p class="hint" id="sSay" aria-live="polite"></p>${askBirth()}</fieldset>`;
}
const typedSince = (): number | null => typedAge('#sAge', 1, birth() ? myAge() : MAX_AGE);
/** The months of « about », or null when what is typed makes no sense. */
const typedAgo = (): number | null => readAgo(val('#sAgo'), val('#sUnit') as AgoUnit);
export function sinceValue(): Since {
  const kind = checked('since') as Since['kind'];
  if (kind === 'unknown' || kind === 'childhood') return { kind, at: null };
  if (kind === 'day') return { kind, at: val('#sDay') || today() };
  if (kind === 'year') return { kind, at: String(Number(val('#sYear')) || thisYear()) };
  if (kind === 'age') {
    const was = JSON.parse($('[data-since=about]').dataset.was!) as Since,
      age = typedSince();
    return age === null || was.age === age ? was : ofAge(age);
  }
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
    bad = kind === 'about' && typedAgo() === null ? tx('form.badAgo') : '',
    badAge = kind === 'age' && typedSince() === null ? tx('form.badAge', { max: birth() ? myAge() : MAX_AGE }) : '';
  for (const o of $$<HTMLOptionElement>('#sUnit option')) o.textContent = tx(o.value === 'years' ? 'form.years' : 'form.months', { n });
  $<HTMLInputElement>('#sAgo').setCustomValidity(bad);
  $<HTMLInputElement>('#sAge').setCustomValidity(badAge);
  $('#sSay').textContent = bad || badAge || sinceText(sinceValue());
}

export function bindSince(): void {
  readyToType($('#s-about'), $<HTMLInputElement>('#sAgo'));
  if ($('#s-age')) readyToType($('#s-age'), $<HTMLInputElement>('#sAge'));
}

export const radio = (v: Audience, checked: Audience, title: string, hint: string): string =>
  `<label class="chk"><input type="radio" name="audience" id="a-${v}" value="${v}" ${on(checked === v)}><span>${title}<small>${hint}</small></span></label>`;
/** Who can see a dream: like my list, with whom that is; `some`, the choice of certain people; or me alone. */
export const audienceField = (list: ListView, audience: Audience, some = '', more = ''): string =>
  `<fieldset class="plain" id="audience"><legend>${h('form.audience')}</legend>${radio('list', audience, h('form.asList'), esc([listSeers(list) || tx('form.nobodyYet'), listReaders(list)].filter(Boolean).join('. ')))}${some}${radio('private', audience, h('form.private'), h('form.privateHint'))}${more && `<p class="notice">${esc(more)}</p>`}</fieldset>`;
export const audienceValue = (): Audience => checked('audience') as Audience;

const read = (): Draft =>
  Object.fromEntries(
    $$<HTMLInputElement>('#dreamForm :is(input, select, textarea)')
      .filter(e => e.type !== 'file' && !e.dataset.journal && e.dataset.typed === undefined)
      .map(e => [e.id, /radio|checkbox/.test(e.type) ? e.checked : e.value]),
  );
function write(d: Draft): void {
  for (const e of $$<HTMLInputElement>('#dreamForm :is(input, select, textarea)')) {
    const v = d[e.id];
    if (typeof v === 'boolean') e.checked = v;
    else if (typeof v === 'string' && e.type !== 'file') e.value = v;
  }
  // The choice it was on is no longer offered (childhood; an age, the date of birth erased): what the form started on.
  for (const name of ['since', 'when']) {
    const all = $$<HTMLInputElement>(`[name=${name}]`),
      first = all.find(e => e.defaultChecked);
    if (first && !all.some(e => e.checked)) first.checked = true;
  }
}
/** What a draft says of who sees the dream. */
const WHO = ['a-list', 'a-some', 'a-private', 'whom', 'journals'];
const whoIn = (d: Draft): string => JSON.stringify(WHO.map(k => d[k]));
/** What the form holds, as the API takes it. */
function input(isDone: boolean, first?: string): DreamInput {
  const audience = audienceValue(),
    // The garden is shared as a whole, and what comes out of it is private.
    apart = $('#audience').hidden;
  return {
    title: val('#title').trim(),
    category: val('#category'),
    since: sinceValue(),
    why: val('#why').trim() || null,
    url: val('#url').trim() || null,
    ...(apart ? {} : { audience, shares: audience === 'some' ? withJournals($('#some'), peopleValue($('#some'))) : [] }),
    ...(isDone
      ? // Several times: each is changed on the dream's page.
        first
        ? { doneOn: whenValue('doneOn'), thanks: val('#thanks').trim() || null, memory: val('#memory').trim() || null }
        : {}
      : {
          status: val('#status') as Status,
          due: val('#due').trim() || null,
          dueOn: dueValue(),
        }),
    // Not there for one that came true, unless it is to do again.
    ...(oddsValue() === undefined ? {} : { odds: oddsValue() }),
  };
}

export async function viewForm(id: string | null, category: string | null): Promise<void> {
  const o = await open(MINE);
  if (!o) return;
  const here = location.hash,
    // Begun in the garden, and gone from it on another device since: what was typed is still there to keep.
    d = id ? (o.list.dreams.find(x => x.id === id) ?? draftOf(id)?.base) : undefined,
    opened = mine();
  if (id && !d) {
    // The form of a dream of the garden, loaded again: it cannot tell (dream.ts).
    if (o.list.categories.some(c => c.locked)) return viewDoor('');
    fatal(tx('dream.gone'), o.nav);
    return;
  }
  const groups = await shareGroups().catch(() => null);
  if (here !== location.hash) return;
  if (!groups) {
    fatal(tx('common.serverDown'), o.nav);
    return;
  }
  const secret = !!d && inGarden(d);
  // Closed while the form was being prepared: the list still names it.
  if (mine() !== opened) return void redraw();
  const draftKey = id ?? 'new';
  // Another new dream than the one begun in the garden, which waits there.
  if (!d && !isLocked(category) && (category || readDraft(draftKey)) && draftOf(draftKey) && draftOf(draftKey)!.at !== here)
    setAside(draftKey);
  const kept = draftOf(draftKey),
    // A copy: what is left out of it below stays in what the garden keeps.
    draft = kept ? { ...kept.fields } : readDraft(draftKey),
    /**
     * The dream when this was begun, a copy: its page changes the one of the list. Undefined when the draft does not say it, one kept
     * by a page of before.
     */
    base = d && (kept ? kept.base : !draft ? structuredClone(d) : typeof draft.was === 'string' ? begunFrom(d, draft.was) : undefined),
    // Only what is changed here is sent. A readable dream’s odds are those of now, a draft says apart what it began on (`oddsWere`);
    // come true since, or its first time another, so is what is asked of the one and not of the other.
    then =
      !base || secret
        ? base
        : (base.status === 'done') === (d.status === 'done') && base.first === d.first
          ? { ...base, own: d.own }
          : { ...d, title: base.title, since: base.since, why: base.why, url: base.url },
    e: Partial<Dream> = then || d || {},
    done = e.status === 'done',
    one = done && e.times!.length === 1 ? e.times![0] : undefined,
    inCategory = d ? placeIn(o.list.categories, d) : (o.list.categories.find(c => c.id === category)?.id ?? 'travel'),
    audience = d ? (e.own?.audience ?? 'private') : firstAudience(o.list),
    back = d ? href(MINE, 'd', d.id) : href(MINE);
  pageTitle(tx(d ? 'form.edit' : 'form.new'));
  app.innerHTML = `${top(o.nav)}<main class="wrap narrow"><h1>${h(d ? 'form.edit' : 'form.new')}</h1><form id="dreamForm">
  <label class="f" for="title">${h('form.title')}</label><input type="text" id="title" required maxlength="${LIMITS.title}" value="${esc(e.title)}" placeholder="${h('form.titleHint')}">
  <label class="f" for="category">${h('form.category')}</label><select id="category">${categoryOptions(o.list, inCategory)}</select>
  ${sinceFields(e.since ?? UNKNOWN)}
  ${
    done
      ? one
        ? `${whenField('doneOn', one.on)}
  <label class="f" for="thanks">${h('done.thanks')}</label><input type="text" id="thanks" maxlength="${LIMITS.thanks}" value="${esc(one.thanks)}" placeholder="${h('done.thanksHint')}">
  <label class="f" for="memory">${h('done.memory')}</label><textarea id="memory" rows="4" maxlength="${LIMITS.memory}">${esc(one.memory)}</textarea>`
        : `<p class="hint mt">${h('time.onPage')}</p>`
      : `<label class="f" for="status">${h('form.status')}</label><select id="status">${STATUSES.filter(s => s !== 'done')
          .map(s => `<option value="${s}" ${s === e.status ? 'selected' : ''}>${h(`status.${s}`)}</option>`)
          .join('')}</select>
  ${dueFields(e.dueOn ?? null, e.due)}`
  }
  ${done && !e.again ? '' : oddsField(e.own?.odds, startTheme(o.list), `<p class="hint">${h(oddsTold(e as Dream) ? 'odds.alsoSeen' : 'odds.hint')}</p>`)}
  <label class="f" for="why">${h('form.why')}</label><textarea id="why" rows="3" maxlength="${LIMITS.why}" aria-describedby="whyHint">${esc(e.why)}</textarea><p class="hint" id="whyHint">${h(d ? 'form.whyHint' : 'form.whyHintNew')}</p>
  <label class="f" for="url">${h('form.link')}</label><input type="text" inputmode="url" id="url" maxlength="${LIMITS.url}" value="${esc(e.url)}" placeholder="https://">
  ${d ? '' : `<label class="f" for="file">${h('form.photo')}</label><input type="file" id="file" accept="image/*" multiple><div class="paste">${pastePhoto()}</div>${dropHint()}`}
  <p class="notice mt" id="apart" hidden></p>
  ${audienceField(o.list, audience, `${radio('some', audience, h('form.some'), h('form.someHint'))}<div id="some">${peopleField('whom', groups, e.own?.shares ?? [])}${journalPicker(e.own?.shares ?? [])}</div>`, alsoSeen([e as Dream], true))}
  <div class="row mt"><button class="btn">${h(d ? 'common.save' : 'form.plant')}</button><a class="btn ghost" id="cancel" href="${back}">${h('common.cancel')}</a>${d ? `<button type="button" class="chip" id="delete">${h('form.delete')}</button>` : ''}</div></form></main>${footer()}`;

  const f = $<HTMLFormElement>('#dreamForm'),
    menu = $<HTMLSelectElement>('#category'),
    files = $<HTMLInputElement>('#file');
  const sync = (): void => {
    syncSince();
    if (one) syncWhen('doneOn');
    if (!done) syncDue();
    syncOdds();
    const into = isLocked(menu.value),
      apart = into || secret;
    $('#audience').hidden = apart;
    $('#apart').hidden = !apart;
    if (apart) $('#apart').textContent = tx(into ? 'form.inGarden' : 'form.outOfGarden');
    // Closing the garden takes this page away with it; what the browser would remember of it, it does not.
    $('main').toggleAttribute('data-garden', apart);
    f.autocomplete = apart ? 'off' : 'on';
    f.spellcheck = !apart;
    // Written in the garden, a new dream that leaves it before it is saved does not become visible for that.
    if (into && !d && mine()) $<HTMLInputElement>('#a-private').checked = true;
    $('#some').hidden = checked('audience') !== 'some';
    syncJournals($('#some'), groups, peopleValue($('#some')));
  };
  // Heard once there is something to keep it in.
  let onPeople = (): void => {};
  const drawPeople = wirePeople($('#some'), groups, sharedWith(o.list), () => onPeople());
  sync();
  bindSince();
  if (!done) bindDue();
  const strange = strangers($('#some')),
    before = input(done, one?.id),
    /** What the form started on when this was begun. */
    first = typeof draft?.first === 'string' ? draft.first : audience,
    /** Its category and who sees it as this form starts: left as they are, the next one starts from those of then. */
    began: Draft = { cat: val('#category'), who: whoIn(read()) };
  if (draft) {
    // One kept by a page of before says only which of the three it first started on: private, it may have been chosen again since.
    const sameWho = !!d && (draft.who === undefined ? first === 'list' && draft['a-list'] === true : draft.who === whoIn(draft));
    if (sameWho) for (const k of WHO) delete draft[k];
    if (d && draft.cat === draft.category) delete draft.category;
    // Begun when another time was the one here: its words are not this one's.
    if (!secret && done && (draft.one ?? FIRST) !== one?.id)
      for (const k of Object.keys(draft)) if (/^(doneOn|thanks$|memory$)/.test(k)) delete draft[k];
    // From before there were categories of one's own: it names the app's the dream went by, not a choice.
    if (!draft.v && d?.custom && draft.category === d.category) delete draft.category;
    dropOldOdds(draft);
    write(draft);
    // From before one typed names: a box for each.
    if (draft.whom === undefined && !sameWho) choose($('#some'), groups, t => draft[`${t.kind}:${t.id}`] === true);
    drawPeople();
    checkJournals($('#some'), e.own?.shares ?? []);
    // It said « like my list » by itself, and new dreams no longer do.
    if (!d && first === 'list' && audience === 'private' && audienceValue() === 'list') $<HTMLInputElement>('#a-private').checked = true;
    // The one chosen then is gone.
    if (!val('#category')) $<HTMLSelectElement>('#category').value = inCategory;
    sync();
    if (files && kept) put(files, kept.files as File[]);
    if (JSON.stringify(input(done, one?.id)) !== JSON.stringify(before)) toast(tx('form.restored'));
  }
  // Whether the draft this browser keeps is of this form: one begun in the garden leaves alone another that waits there.
  let own = !kept;
  const dropOwn = (): void => {
    if (own) dropDraft(draftKey);
  };
  const forget = (): void => {
    dropOwn();
    dropSecret(draftKey);
  };
  const keep = (): void => {
    // « New category… » only asks for one: the menu goes back at once (category.ts).
    if (menu.value === NEW) return;
    sync();
    const fields = { ...read(), ...began, v: '2', first, one: one?.id ?? FIRST, oddsWere: oddsWere(e.own?.odds) };
    if (!secret && !isLocked(menu.value) && (own || !readDraft(draftKey))) {
      own = true;
      dropSecret(draftKey);
      keepDraft(draftKey, { ...fields, ...(base ? { was: begunAs(base) } : {}) });
      return;
    }
    // Chosen, and its door still closed: what was kept stays until it opens.
    if (!mine()) return;
    // Not even what was typed before the garden was chosen.
    dropOwn();
    keepSecret(draftKey, { fields, files: filesOf(files), at: here, ...(base ? { base } : {}) });
  };
  /** The garden, chosen while it is closed, opens first; else the menu goes back to what it said. */
  let was = menu.value;
  menu.addEventListener('change', () => {
    if (!isLocked(menu.value) || mine()) {
      was = menu.value;
      return;
    }
    void askInto()
      .catch(x => {
        oops(x);
        return null;
      })
      .then(into => {
        if (!menu.isConnected) return;
        if (into) setAside(draftKey);
        menu.value = into ?? was;
        for (const x of ['input', 'change']) menu.dispatchEvent(new Event(x, { bubbles: true }));
      });
  });
  bindNew(menu, o.list);
  if (!d) takePhotos(f, '#file', { waits: true, web: () => !isLocked(menu.value) });
  onPeople = keep;
  bindJournals($('#some'), () => (d ? (d.own?.notes ?? []).map(note => ({ title: d.title, note })) : []), keep);
  f.addEventListener('input', keep);
  files?.addEventListener('change', keep);
  $('#cancel').onclick = forget;
  if ($('#delete'))
    $('#delete').onclick = ev =>
      busy(ev.currentTarget as HTMLButtonElement, async () => {
        await discard(d!.id, tx('dream.deleted'));
        forget();
        go(secret ? 'c=' + encodeURIComponent(inCategory) : '');
      });
  f.onsubmit = ev => {
    ev.preventDefault();
    if (!$('#audience').hidden && audienceValue() === 'some' && leftTyped($('#some'))) return;
    void busy($<HTMLButtonElement>('.btn:not([type=button])', f), async () => {
      const now = input(done, one?.id);
      if (isLocked(now.category) && !mine()) {
        const into = await askInto();
        if (!into) return;
        now.category = into;
      }
      // What is typed once it is on its way would go with the form; what is begun again elsewhere stays.
      const sent = draftOf(draftKey);
      const saved = (x: Dream, said = ''): void => {
        dropOwn();
        if (draftOf(draftKey) === sent) dropSecret(draftKey);
        if (location.hash === here) go(href(MINE, 'd', x.id).slice(1));
        if (said) toast(said, 6000);
      };
      if (d) {
        const changed = Object.fromEntries(
          Object.entries(now).filter(
            ([k, v]) =>
              JSON.stringify(v) !== JSON.stringify(before[k as keyof DreamInput]) || (k === 'shares' && strangers($('#some')) !== strange),
          ),
        ) as DreamInput;
        // Which time those are of, for the one who saves them.
        if (one && ['doneOn', 'thanks', 'memory'].some(k => k in changed)) changed.first = one.id;
        const to = changed.category;
        if (to && !(await mayMove(d, to))) return;
        const between = secret && isLocked(to);
        f.inert = true;
        try {
          const x = Object.keys(changed).length
            ? await update(d.id, changed, secret || isLocked(to) ? (base ?? begunFrom(d, null)) : undefined)
            : d;
          saved(x, between ? tx('garden.saved') : isLocked(to) ? tx('garden.movedIn') : to && secret ? tx('garden.movedOut') : '');
        } catch (x) {
          if (!(x instanceof Changed) || !(secret || isLocked(to))) throw x;
          if (!mine()) throw closedError();
          if (f.isConnected) askConflict(base ?? d, changed, x.theirs, saved);
        } finally {
          f.inert = false;
        }
        return;
      }
      f.inert = true;
      try {
        await plant(now, filesOf(files), () => {
          dropOwn();
          if (draftOf(draftKey) === sent) dropSecret(draftKey);
        });
      } finally {
        f.inert = false;
      }
    });
  };
}
/** Makes a dream, then sends its photos, then shows it: a photo refused loses neither the dream nor the others. */
export async function plant(b: DreamInput, photos: Blob[], made: () => void): Promise<void> {
  const here = location.hash,
    { photoUrl, ...what } = b,
    d = await create(what);
  made();
  // The page's own photo comes here first, to be made lighter as any other. In a locked category, asking for it tells the server
  // which one it is: not by itself.
  let lost = '';
  await during(async () => {
    if (photoUrl && (!isLocked(what.category) || confirm(tx('paste.askSite'))))
      try {
        photos = [await download('/photo', { url: photoUrl }), ...photos];
      } catch (e) {
        lost = tx('photo.notSaved', { why: tx((e as Error).message === '413' ? 'photo.tooBig' : 'photo.unreadable') });
      }
    const { failed } = await sendPhotos(d.id, 'dream', photos);
    lost ||= failed;
  });
  if (here === location.hash) go(b.inbox ? '' : href(MINE, 'd', d.id).slice(1));
  toast(lost || tx(b.inbox ? 'link.kept' : 'dream.planted'), lost ? 8000 : 2600, !!lost);
}
