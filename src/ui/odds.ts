// How likely a dream is, for its owner alone: a level from 1 to 5, said in the words and the pictures of a theme, chosen for each
// dream. On its page, in the form, in the lists; and the theme the others start with, in the settings.
import type { Dream, ListView } from '../../shared/api.ts';
import { ODDS, ODDS_THEMES, toCome, type Level, type Odds, type OddsTheme } from '../../shared/dream.ts';
import { $, $$, busy, oops } from './dom.ts';
import { api } from './api.ts';
import { h, tx } from './lang.ts';
import { oddsPicture } from './odds-pictures.ts';
import { inTurn } from './steps.ts';
import { forgetList, update } from './store.ts';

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

/** On its page: five buttons, one pressed at most. `start`: the theme of one that says nothing yet. */
export function oddsButtons(d: Dream, start: OddsTheme): string {
  const { level, theme = start } = d.own!.odds ?? {};
  return `<div class="odds" role="group" aria-labelledby="oddsTitle"><div class="row between"><b id="oddsTitle">${h('odds.title')}</b>${themes(theme)}</div><div class="row">${ODDS.map(
    o => `<button type="button" class="chip" data-odds="${o}" aria-pressed="${level === o}">${words(theme, o)}</button>`,
  ).join('')}</div><p class="hint">${h('odds.hint')}</p></div>`;
}
export function bindOddsButtons(d: Dream): void {
  const menu = $<HTMLSelectElement>('#oddsTheme');
  if (!menu) return;
  const say = (): void => {
    const theme = menu.value as OddsTheme;
    for (const b of $$<HTMLButtonElement>('.odds [data-odds]')) {
      b.innerHTML = words(theme, Number(b.dataset.odds) as Level);
      b.setAttribute('aria-pressed', String(d.own!.odds?.level === Number(b.dataset.odds)));
    }
  };
  /** One after the other: each starts from what the one before saved. */
  const save = (next: (now: Odds | null) => Odds | null | undefined): Promise<void> =>
    inTurn(async () => {
      const odds = next(d.own!.odds);
      if (odds === undefined) return;
      try {
        d.own!.odds = (await update(d.id, { odds })).own!.odds;
      } catch (e) {
        if (d.own!.odds) menu.value = d.own!.odds.theme;
        oops(e);
      }
      if (menu.isConnected) say();
    });
  // Nothing said yet: only the words change.
  menu.onchange = () => {
    say();
    const theme = menu.value as OddsTheme;
    void save(now => now && { ...now, theme });
  };
  for (const b of $$<HTMLButtonElement>('.odds [data-odds]'))
    b.onclick = () => {
      const level = Number(b.dataset.odds) as Level;
      // Pressed again, it says nothing any more.
      void save(now => (now?.level === level ? null : { level, theme: menu.value as OddsTheme }));
    };
}

/** In the form: the same, as a choice among the others. */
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

/** In the settings: the theme of the dreams not answered yet, each shown with its five answers. */
export const themeCard = (chosen: OddsTheme): string =>
  `<section class="card mt" id="oddsCard"><h2 id="oddsCardTitle">${h('settings.oddsTheme')}</h2><p class="soft">${h('settings.oddsThemeHint')}</p><div class="themes" role="radiogroup" aria-labelledby="oddsCardTitle">${ODDS_THEMES.map(
    theme =>
      `<label class="chk"><input type="radio" name="oddsTheme" value="${theme}" ${theme === chosen ? 'checked' : ''}><span><b>${h(`odds.${theme}`)}</b><small>${ODDS.map(level => `<span>${words(theme, level)}</span>`).join('')}</small></span></label>`,
  ).join('')}</div></section>`;
export function bindThemeCard(list: ListView): void {
  const card = $('#oddsCard');
  card.onchange = e => {
    const oddsTheme = (e.target as HTMLInputElement).value as OddsTheme;
    void inTurn(() =>
      busy(null, async () => {
        try {
          await api('PUT', '/list', { oddsTheme });
          list.own!.oddsTheme = oddsTheme;
          forgetList();
        } catch (x) {
          for (const i of $$<HTMLInputElement>('input', card)) i.checked = i.value === list.own!.oddsTheme;
          throw x;
        }
      }),
    );
  };
}
