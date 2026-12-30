// How likely a dream is, for its owner, and those who see it if they say so: a level from 1 to 5, said in the words and the pictures of a theme, chosen for each
// dream. On its page, in the form, in the lists; and the theme the others start with, in the settings.
import type { Dream, ListView } from '../../shared/api.ts';
import { ODDS, ODDS_THEMES, toCome, type Level, type Odds, type OddsTheme } from '../../shared/dream.ts';
import { $, $$, esc, oops } from './dom.ts';
import { ApiError, api } from './api.ts';
import type { Draft } from './drafts.ts';
import { onClose } from './garden/open.ts';
import { dreamNow, isEntry } from './garden/source.ts';
import { h, tx } from './lang.ts';
import { oddsPicture } from './odds-pictures.ts';
import { inTurn } from './steps.ts';
import { forgetList, load, MINE, update } from './store.ts';

/** For someone else, only what its owner shows is there. */
const oddsOf = (d: Dream): Odds | null => (toCome(d) && (d.own ? d.own.odds : d.odds)) || null;
/** Someone else's, on its page. */
export function oddsGiven(d: Dream): string {
  const o = oddsOf(d);
  return o ? `<div class="odds given"><b>${h('odds.title')}</b><p>${words(o.theme, o.level)}</p></div>` : '';
}
/** Whether those who see one of mine see that too. */
export const oddsTold = (d: Dream): boolean => !!d.own?.oddsShown && !!oddsOf(d);
/** How many of these show it, wherever more people are about to see them. Plain text, empty when none does. `one`: the page is about that dream. */
export const alsoSeen = (dreams: Dream[], one = false): string => {
  const n = dreams.filter(oddsTold).length;
  return n ? (one ? tx('odds.alsoSeen') : tx('odds.someSeen', { n })) : '';
};
/** In its own words; empty when it is not said, or no longer to come. */
export const oddsText = (d: Dream): string => {
  const o = oddsOf(d);
  return o ? tx(`odds.${o.theme}.${o.level}`) : '';
};
/** The picture beside its title, in a list. */
export const oddsMark = (d: Dream): string => {
  const o = oddsOf(d);
  return o ? oddsPicture(o, h(`odds.${o.theme}.${o.level}`)) : '';
};
/** The theme, small: what counts is the answer. */
const themes = (theme: OddsTheme): string =>
  `<select id="oddsTheme" aria-label="${h('odds.theme')}">${ODDS_THEMES.map(
    t => `<option value="${t}" ${t === theme ? 'selected' : ''}>${h(`odds.${t}`)}</option>`,
  ).join('')}</select>`;
const words = (theme: OddsTheme, level: Level): string => `${oddsPicture({ theme, level })}<span>${h(`odds.${theme}.${level}`)}</span>`;

/** The theme a dream not answered yet starts with. */
export const startTheme = (list: ListView): OddsTheme => list.own?.oddsTheme ?? ODDS_THEMES[0];

/** The answers on their way to be saved, by the dream's id: a page drawn again meanwhile has them. */
interface Said {
  odds: Odds | null;
  shown: boolean;
}
/** `told`: others see it, or may, until all is saved. */
const saving = new Map<string, Said & { left: number; told: boolean }>();
/** Those whose last answer from the server never came, and could not be read again. */
const unsure = new WeakSet<Dream>();
addEventListener('beforeunload', e => {
  if (saving.size) e.preventDefault();
});
/** The page now there. */
let shown: { d: Dream; say: () => void } | null = null;
// It may be a locked category's.
onClose(() => {
  saving.clear();
  shown = null;
});
const now = (d: Dream): Said => saving.get(d.id) ?? { odds: d.own!.odds, shown: !!d.own!.oddsShown };

/** Those who see it, by their names (`link`: and whoever has my secret link, which never says this). */
export interface Seers {
  names: string;
  link: boolean;
}
const who = ({ names, link }: Seers): string =>
  [names ? tx('odds.seers', { names }) : !link && tx('odds.seersNobody'), link && tx('odds.notLink')].filter(Boolean).join(' ');
/** What the others read of it, in its owner's words; never « nobody » before it is so. */
function reads(d: Dream, { names }: Seers): string {
  const { odds, shown } = now(d);
  if (saving.get(d.id)?.told) return tx('odds.saving');
  if (unsure.has(d)) return tx('odds.unsure');
  return shown && odds && names ? tx('odds.reads', { words: tx(`odds.${odds.theme}.${odds.level}`) }) : tx('odds.hint');
}
/** No answer came: what is saved now, read again; null when that fails too. */
async function saved(id: string): Promise<Dream | null> {
  if (isEntry(id)) return dreamNow(id);
  forgetList();
  return (await load(MINE).catch(() => null))?.dreams.find(x => x.id === id) ?? null;
}

/** On its page: five buttons, one pressed at most. `start`: the theme of one that says nothing yet. */
export function oddsButtons(d: Dream, start: OddsTheme, seers: Seers): string {
  const is = now(d),
    { level, theme = start } = is.odds ?? {};
  return `<div class="odds" role="group" aria-labelledby="oddsTitle"><div class="row between"><b id="oddsTitle">${h('odds.title')}</b>${themes(theme)}</div><div class="row">${ODDS.map(
    o => `<button type="button" class="chip" data-odds="${o}" aria-pressed="${level === o}">${words(theme, o)}</button>`,
  ).join(
    '',
  )}</div><label class="chk" id="oddsShow" ${is.odds ? '' : 'hidden'}><input type="checkbox" ${is.shown ? 'checked' : ''}><span>${h('odds.show')}<small>${esc(who(seers))}</small></span></label><p class="hint" id="oddsReads" role="status">${esc(reads(d, seers))}</p></div>`;
}
export function bindOddsButtons(d: Dream, seers: Seers): void {
  const menu = $<HTMLSelectElement>('#oddsTheme');
  if (!menu) return;
  const buttons = $$<HTMLButtonElement>('.odds [data-odds]'),
    show = $('#oddsShow'),
    box = $<HTMLInputElement>('input', show),
    { id } = d;
  let drawn = menu.value;
  const say = (): void => {
    const is = now(d),
      text = reads(d, seers);
    for (const b of buttons) b.setAttribute('aria-pressed', String(is.odds?.level === Number(b.dataset.odds)));
    // Nothing said, nothing to show.
    show.hidden = !is.odds;
    box.checked = is.shown;
    if ($('#oddsReads').textContent !== text) $('#oddsReads').textContent = text;
    if (drawn === menu.value) return;
    drawn = menu.value;
    for (const b of buttons) b.innerHTML = words(drawn as OddsTheme, Number(b.dataset.odds) as Level);
  };
  shown = {
    d,
    say: () => {
      menu.value = now(d).odds?.theme ?? menu.value;
      say();
    },
  };
  /** Shown at once; saved one after the other. Once the last one is, what is shown is what was saved. */
  const save = (b: { odds: Odds | null } | { oddsShown: boolean }): void => {
    const turn = saving.get(id) ?? { ...now(d), left: 0, told: now(d).shown };
    if ('oddsShown' in b) turn.shown = b.oddsShown;
    else {
      turn.odds = b.odds;
      // Said again later, it is shown only if that is said again too.
      turn.shown &&= !!b.odds;
    }
    turn.told ||= turn.shown;
    turn.left++;
    saving.set(id, turn);
    say();
    void inTurn(async () => {
      let is: Dream | null = null,
        no = false;
      try {
        is = await update(id, b);
      } catch (e) {
        oops(e);
        no = e instanceof ApiError && e.status < 500;
        // Without an answer, it may be saved all the same.
        if (!no) is = await saved(id);
      }
      // `shown`: drawn again since, from another reading of it.
      for (const x of new Set([d, ...(shown?.d.id === id ? [shown.d] : [])]))
        if (is) {
          Object.assign(x.own!, { odds: is.own!.odds, oddsShown: is.own!.oddsShown });
          unsure.delete(x);
        } else if (!no) unsure.add(x);
      if (--turn.left) return;
      if (saving.get(id) === turn) saving.delete(id);
      if (shown?.d.id === id) shown.say();
    });
  };
  menu.onchange = () => {
    const is = now(d).odds;
    // Nothing said yet: only the words change, and nothing is sent.
    if (is) save({ odds: { ...is, theme: menu.value as OddsTheme } });
    else say();
  };
  box.onchange = () => save({ oddsShown: box.checked });
  for (const b of buttons)
    b.onclick = () => {
      const level = Number(b.dataset.odds) as Level;
      // Pressed again, it says nothing any more.
      save({ odds: now(d).odds?.level === level ? null : { level, theme: menu.value as OddsTheme } });
    };
}

/** In the form: the same, as a choice among the others. `told`: those who see the dream see it. */
export function oddsField(odds: Odds | null | undefined, start: OddsTheme, told: boolean): string {
  const { level, theme = start } = odds ?? {};
  return `<fieldset class="plain odds"><legend>${h('odds.title')}</legend>${themes(theme)}<div class="row">${['' as const, ...ODDS]
    .map(
      o =>
        `<label class="chip"><input type="radio" name="odds" id="odds-${o || 'none'}" value="${o}" ${(level ?? '') === o ? 'checked' : ''}>${o ? `<span class="says" data-level="${o}">${words(theme, o)}</span>` : `<span>${h('form.unknown')}</span>`}</label>`,
    )
    .join('')}</div><p class="hint">${told ? h('odds.alsoSeen') : h('odds.hint')}</p></fieldset>`;
}
/** The words of the theme chosen there. */
export function syncOdds(): void {
  const theme = $<HTMLSelectElement>('#oddsTheme')?.value as OddsTheme | undefined;
  if (theme) for (const s of $$('[data-level]')) s.innerHTML = words(theme, Number(s.dataset.level) as Level);
}
/** What the form says; undefined where it does not ask. */
export function oddsValue(): Odds | null | undefined {
  const menu = $<HTMLSelectElement>('#oddsTheme');
  if (!menu) return;
  const level = Number($<HTMLInputElement>('[name=odds]:checked')?.value);
  return level ? { level: level as Level, theme: menu.value as OddsTheme } : null;
}

/** What a draft remembers of the answer the form started from. */
export const oddsWere = (odds: Odds | null | undefined): string => JSON.stringify(odds ?? null);
/** A draft that did not touch the answer leaves it as it is now: it may have been given on the dream's page since. */
export function dropOldOdds(draft: Draft): void {
  const level = ODDS.find(o => draft[`odds-${o}`] === true);
  if (oddsWere(level && ({ level, theme: draft.oddsTheme } as Odds)) !== draft.oddsWere) return;
  for (const k of Object.keys(draft)) if (k === 'oddsTheme' || k.startsWith('odds-')) delete draft[k];
}

/** In the settings: the theme of the dreams not answered yet, each shown with its five answers. */
export const themeCard = (chosen: OddsTheme): string =>
  `<section class="card mt" id="oddsCard"><h2 id="oddsCardTitle">${h('settings.oddsTheme')}</h2><p class="soft">${h('settings.oddsThemeHint')}</p><div class="themes" role="radiogroup" aria-labelledby="oddsCardTitle">${ODDS_THEMES.map(
    theme =>
      `<label class="chk"><input type="radio" name="oddsTheme" value="${theme}" ${theme === chosen ? 'checked' : ''}><span><b>${h(`odds.${theme}`)}</b><small>${ODDS.map(level => `<span>${words(theme, level)}</span>`).join('')}</small></span></label>`,
  ).join('')}</div></section>`;
export function bindThemeCard(list: ListView): void {
  const card = $('#oddsCard');
  let left = 0;
  card.onchange = e => {
    const oddsTheme = (e.target as HTMLInputElement).value as OddsTheme;
    left++;
    void inTurn(async () => {
      try {
        await api('PUT', '/list', { oddsTheme });
        list.own!.oddsTheme = oddsTheme;
        forgetList();
      } catch (x) {
        oops(x);
      }
      // What is chosen is what was saved.
      if (!--left) for (const i of $$<HTMLInputElement>('input', card)) i.checked = i.value === startTheme(list);
    });
  };
}
