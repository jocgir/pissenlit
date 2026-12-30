// How likely a dream is, for its owner alone: a level from 1 to 5, said in the words and the pictures of a theme, chosen for each
// dream. On its page (fields.ts), in the form, in the lists; and the theme the others start with, in the settings.
import type { Dream, ListView } from '../../shared/api.ts';
import { ODDS, ODDS_THEMES, toCome, type Level, type Odds, type OddsTheme } from '../../shared/dream.ts';
import { $, $$, oops } from './dom.ts';
import { api } from './api.ts';
import type { Draft } from './drafts.ts';
import { h, tx } from './lang.ts';
import { oddsPicture } from './odds-pictures.ts';
import { inTurn } from './steps.ts';
import { forgetList } from './store.ts';

/** In its own words; empty when it is not said, or no longer to come. */
export const oddsText = (d: Dream): string => {
  const o = toCome(d) && d.own?.odds;
  return o ? tx(`odds.${o.theme}.${o.level}`) : '';
};
/** The picture beside its title, in a list. */
export const oddsMark = (d: Dream): string => {
  const o = toCome(d) && d.own?.odds;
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

/** Its answers, one of them at most: in the form, and on its page once it is touched (fields.ts). */
export function oddsField(odds: Odds | null | undefined, start: OddsTheme): string {
  const { level, theme = start } = odds ?? {};
  return `<fieldset class="plain odds"><legend>${h('odds.title')}</legend>${themes(theme)}<div class="row">${['' as const, ...ODDS]
    .map(
      o =>
        `<label class="chip"><input type="radio" name="odds" id="odds-${o || 'none'}" value="${o}" ${(level ?? '') === o ? 'checked' : ''}>${o ? `<span class="says" data-level="${o}">${words(theme, o)}</span>` : `<span>${h('form.unknown')}</span>`}</label>`,
    )
    .join('')}</div><p class="hint">${h('odds.hint')}</p></fieldset>`;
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
