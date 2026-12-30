// How likely a dream is, for its owner, and those who see it if they say so: a level from 1 to 5, said in the words and the pictures
// of a theme, chosen for each dream. On its page (fields.ts), in the form, in the lists; and the theme the others start with, in the
// settings.
import type { Dream, ListView } from '../../shared/api.ts';
import { ODDS, ODDS_THEMES, toCome, type Level, type Odds, type OddsTheme } from '../../shared/dream.ts';
import { $, $$, esc, oops } from './dom.ts';
import { api, refused } from './api.ts';
import type { Draft } from './drafts.ts';
import { holder, onClose, whoOf } from './garden/open.ts';
import { Changed, dreamNow, inGarden, isEntry } from './garden/source.ts';
import { h, tx } from './lang.ts';
import { oddsPicture } from './odds-pictures.ts';
import { inTurn } from './steps.ts';
import { forgetList, load, MINE, update } from './store.ts';
import { namesOf } from './words.ts';

/** For someone else, only what its owner shows is there. */
const oddsOf = (d: Dream): Odds | null => (toCome(d) && (d.own ? d.own.odds : d.odds)) || null;
/** Someone else's, on its page. */
export function oddsGiven(d: Dream): string {
  const o = oddsOf(d);
  return o ? `<div class="odds given"><b>${h('odds.title')}</b><p>${words(o.theme, o.level)}</p></div>` : '';
}
/** Whether those who see one of mine see that too. */
export const oddsTold = (d: Dream): boolean => !!d.own?.oddsShown && !!oddsOf(d);
/** The same as its page has it now: `d` may have been read before the box was ticked there. */
export const toldNow = (d: Dream): boolean => oddsTold(there?.d.id === d.id ? there.d : d);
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

/** What its owner says of it: the answer, and whether those who see the dream read it. */
export interface Likely {
  odds: Odds | null;
  shown: boolean;
}
export const likelyOf = ({ own }: Dream): Likely => ({ odds: own!.odds, shown: own!.oddsShown && !!own!.odds });
const same = (a: Likely, b: Likely): boolean => a.shown === b.shown && a.odds?.level === b.odds?.level && a.odds?.theme === b.odds?.theme;

/** Those who see it, by their names (`link`: and whoever has my secret link, which never says this). */
interface Seers {
  names: string;
  link: boolean;
}
function seersOf(d: Dream, list: ListView): Seers {
  const { audience, inbox, shares } = d.own!;
  if (inGarden(d)) {
    const g = holder(d.id);
    return { names: (g && whoOf(g)) || '', link: false };
  }
  if (inbox || audience === 'private') return { names: '', link: false };
  return audience === 'some' ? { names: namesOf(shares), link: false } : { names: namesOf(list.own!.shares), link: !!list.own!.link };
}
const who = ({ names, link }: Seers): string =>
  [names ? tx('odds.seers', { names }) : !link && tx('odds.seersNobody'), link && tx('odds.notLink')].filter(Boolean).join(' ');

/** Those on their way to be saved, by the dream's id: a page drawn again meanwhile knows. `told`: others see it, or may, until then. */
const saving = new Map<string, { left: number; told: boolean }>();
/**
 * Those whose last answer from the server never came, and could not be read again: by their ids, with what was read before. Read
 * again since, that is another object, and the page knows once more.
 */
const unsure = new Map<string, object>();
const readIn = (d: Dream): object | undefined => (isEntry(d.id) ? holder(d.id)?.entries : d.own);
const isUnsure = (d: Dream): boolean => unsure.has(d.id) && unsure.get(d.id) === readIn(d);
addEventListener('beforeunload', e => {
  if (saving.size) e.preventDefault();
});
/** The page now there. */
let there: { d: Dream; list: ListView } | null = null;
// Only what is of a locked category: another dream may be on screen, or on its way.
onClose(() => {
  for (const all of [saving, unsure]) for (const id of all.keys()) if (isEntry(id)) all.delete(id);
  if (there && isEntry(there.d.id)) there = null;
});
/** What the server did not confirm: until it does, nothing says « nobody ». */
const waits = (d: Dream): string => (saving.get(d.id)?.told ? tx('odds.saving') : isUnsure(d) ? tx('odds.unsure') : '');

/** Beside the answer, on its page: whether others read it, and who. Plain text. */
export function oddsSeen(d: Dream, list: ListView): string {
  const seers = seersOf(d, list);
  if (waits(d)) return waits(d);
  if (!likelyOf(d).shown) return tx('odds.hint');
  return seers.names ? tx('odds.shownTo', { names: seers.names }) : who(seers);
}
/** What the others read of it, in its owner's words; `v`: what is chosen, which they do not read before it is saved. */
function reads(d: Dream, v: Likely, { names }: Seers): string {
  const is = likelyOf(d),
    say = (key: 'odds.reads' | 'odds.willRead' | 'odds.stillRead', o: Odds): string => tx(key, { words: tx(`odds.${o.theme}.${o.level}`) });
  if (waits(d)) return waits(d);
  if (!names) return tx('odds.hint');
  if (v.shown && v.odds) return say(same(v, is) ? 'odds.reads' : 'odds.willRead', v.odds);
  return is.shown && is.odds ? say('odds.stillRead', is.odds) : tx('odds.hint');
}
/** On its page, once it is touched: the answers of the form, and whether those who see the dream read the one given. */
export const oddsPanel = (v: Likely, d: Dream, list: ListView): string =>
  oddsField(
    v.odds,
    startTheme(list),
    `<label class="chk" id="oddsShow" ${v.odds ? '' : 'hidden'}><input type="checkbox" id="oddsShown" ${v.shown ? 'checked' : ''}><span>${h('odds.show')}<small>${esc(who(seersOf(d, list)))}</small></span></label><p class="hint" id="oddsReads" role="status">${esc(reads(d, v, seersOf(d, list)))}</p>`,
  );
export function panelValue(): Likely {
  const odds = oddsValue() ?? null;
  return { odds, shown: !!odds && $<HTMLInputElement>('#oddsShown').checked };
}
export function syncPanel(d: Dream, list: ListView): void {
  syncOdds();
  const v = panelValue(),
    text = reads(d, v, seersOf(d, list));
  // Nothing said, nothing to show.
  $('#oddsShow').hidden = !v.odds;
  if ($('#oddsReads').textContent !== text) $('#oddsReads').textContent = text;
}
/** Which page is there: it says at once what becomes of a change. */
export function showOdds(d: Dream, list: ListView): void {
  there = d.own ? { d, list } : null;
}
function say(): void {
  if (!there) return;
  const { d, list } = there,
    seen = $('#oddsSeen');
  if (seen) seen.textContent = oddsSeen(d, list);
  if ($('#oddsReads')) syncPanel(d, list);
}
/** No answer came: what is saved now, read again; null when that fails too. */
async function saved(id: string): Promise<Dream | null> {
  try {
    if (isEntry(id)) {
      // Not what this page remembers of it.
      await holder(id)!.load();
      return dreamNow(id);
    }
    forgetList();
    return (await load(MINE)).dreams.find(x => x.id === id) ?? null;
  } catch {
    return null;
  }
}
/**
 * Saves something that decides who reads the answer. `told`: others read it, before or after. `says`: what is changed, as a text, in
 * the dream as it was, as it is asked, or as it is read again.
 */
export async function watched(
  d: Dream,
  told: boolean,
  ask: () => Promise<Dream>,
  says: { was: string; v: string; of: (d: Dream) => string },
): Promise<Dream> {
  const turn = saving.get(d.id) ?? { left: 0, told: false };
  turn.told ||= told;
  turn.left++;
  saving.set(d.id, turn);
  say();
  let is: Dream | null = null,
    lost = false;
  try {
    is = await ask();
    return is;
  } catch (e) {
    if (e instanceof Changed) is = e.theirs;
    else if (!refused(e)) {
      // Without an answer, it may be saved all the same.
      is = await saved(d.id);
      lost = !is;
      if (is && says.of(is) === says.v) return is;
      if (is && says.of(is) !== says.was) throw new Changed(is);
    }
    throw e;
  } finally {
    if (!--turn.left && saving.get(d.id) === turn) saving.delete(d.id);
    // Even with another page there: one of a locked category is drawn again from what is remembered of it.
    if (is) unsure.delete(d.id);
    const now = lost && readIn(isEntry(d.id) || there?.d.id !== d.id ? d : there.d);
    if (now) unsure.set(d.id, now);
    // Drawn again since, maybe, from another reading of it.
    if (there?.d.id === d.id) {
      if (is?.own) {
        const { odds, oddsShown, audience, shares } = is.own;
        // Another object: what is open on the page keeps what it started from.
        there.d.own = { ...there.d.own!, odds, oddsShown, audience, shares };
      }
      say();
    }
  }
}
const inWords = ({ odds, shown }: Likely): string => JSON.stringify([odds?.level, odds?.theme, shown]);
/** Both at once: neither is written over what another device made of the other, which would show what was not meant to be. */
export const saveOdds = (d: Dream, v: Likely, was: Likely): Promise<Dream> =>
  watched(
    d,
    v.shown || was.shown,
    () => update(d.id, { odds: v.odds, oddsShown: v.shown }, { ...d, own: { ...d.own!, odds: was.odds, oddsShown: was.shown } }),
    { was: inWords(was), v: inWords(v), of: x => inWords(likelyOf(x)) },
  );

/** Its answers, one of them at most: in the form, and on its page once it is touched (fields.ts). `more`: HTML, what follows. */
export function oddsField(odds: Odds | null | undefined, start: OddsTheme, more: string): string {
  const { level, theme = start } = odds ?? {};
  return `<fieldset class="plain odds"><legend>${h('odds.title')}</legend>${themes(theme)}<div class="row">${['' as const, ...ODDS]
    .map(
      o =>
        `<label class="chip"><input type="radio" name="odds" id="odds-${o || 'none'}" value="${o}" ${(level ?? '') === o ? 'checked' : ''}>${o ? `<span class="says" data-level="${o}">${words(theme, o)}</span>` : `<span>${h('form.unknown')}</span>`}</label>`,
    )
    .join('')}</div>${more}</fieldset>`;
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
