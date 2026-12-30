// The settings (#settings): the categories (category.ts), how fast the photos change, the dreams deleted lately, and a copy of everything as text.
import type { Deleted, Dream, ListView } from '../../shared/api.ts';
import { LIMITS } from '../../shared/dream.ts';
import { $, $$, app, busy, esc, toast } from './dom.ts';
import { api } from './api.ts';
import { manageCategories } from './category.ts';
import { gardenCard } from './garden/card.ts';
import { mine } from './garden/open.ts';
import { binned, withGarden } from './garden/source.ts';
import { h, tx } from './lang.ts';
import { fatal, footer, top } from './layout.ts';
import { open, pageTitle } from './list.ts';
import { redraw } from './nav.ts';
import { bindThemeCard, startTheme, themeCard } from './odds.ts';
import { pace, PACES, setPace, type Pace } from './pace.ts';
import { calm, reducedMotion } from './rotate.ts';
import { known, navLinks } from './session.ts';
import { forgetList, load, MINE, restore } from './store.ts';
import { categoryOf, dueOf, longDate, sinceDetail, sinceOf, timeText, today, whoSees } from './words.ts';

/** How fast the photos change; and, where the device asks for less motion, that it goes first. */
const paceCard = (): string =>
  `<section class="card" id="pace"><h2 id="paceTitle">${h('settings.pace')}</h2><div class="row radios" role="radiogroup" aria-labelledby="paceTitle">${PACES.map(
    p =>
      `<label class="chk"><input type="radio" name="pace" value="${p}" ${p === pace() ? 'checked' : ''}><span>${h(`pace.${p}`)}</span></label>`,
  ).join(
    '',
  )}</div><p class="notice" id="paceCalm" hidden>${h('settings.paceCalm')}</p><p class="hint">${h('settings.paceHint')}</p></section>`;
function bindPace(): void {
  const card = $('#pace'),
    motion = reducedMotion();
  card.onchange = e => setPace((e.target as HTMLInputElement).value as Pace);
  const say = (): void => {
    $('#paceCalm', card).hidden = !calm();
  };
  say();
  const left = new AbortController();
  motion.addEventListener('change', say, { signal: left.signal });
  addEventListener('hashchange', () => left.abort(), { once: true });
}

export async function viewSettings(): Promise<void> {
  // Read again: how many dreams each category holds is said before one is removed.
  forgetList();
  const o = await open(MINE, async () => withGarden(await load(MINE), true));
  if (!o) return;
  let bin: Deleted[];
  try {
    bin = await api<Deleted[]>('GET', '/bin');
  } catch (e) {
    fatal((e as Error).message, o.nav);
    return;
  }
  if (location.hash !== '#settings') return;
  // Its categories as they are now: the garden may have closed meanwhile.
  const list = withGarden(await load(MINE), true);
  if (location.hash !== '#settings') return;
  bin = [...bin, ...binned()].sort((a, b) => b.deleted.localeCompare(a.deleted));
  pageTitle(tx('settings.title'));
  app.innerHTML = `${top(navLinks(known()))}<main class="wrap" ${mine() ? 'data-garden' : ''}><h1>${h('settings.title')}</h1><div class="two">
  <section class="card" id="cats"></section>
  <div>${paceCard()}${themeCard(startTheme(list))}<section class="card mt"><h2>${h('settings.export')}</h2><p class="soft">${h('settings.exportHint')}${o.list.own?.garden ? ` ${h('garden.notExported')}` : ''}</p><button type="button" class="btn" id="export">${h('settings.download')}</button></section>
  <section class="card mt"><h2>${h('settings.bin')}</h2><p class="soft">${h('settings.binHint', { days: LIMITS.binDays })}</p>${
    bin.length
      ? bin
          .map(
            d =>
              `<div class="row between bin"><span><b>${esc(d.title)}</b><small class="soft">${h('settings.deletedOn', { when: longDate(d.deleted) })}</small></span><button type="button" class="btn ghost sm" data-restore="${esc(d.id)}">${h('settings.restore')}</button></div>`,
          )
          .join('')
      : `<p>${h('settings.binEmpty')}</p>`
  }</section><section class="card mt" id="gardenCard" hidden></section></div></div></main>${footer()}`;
  void gardenCard($('#gardenCard'));
  manageCategories($('#cats'), list);
  bindPace();
  bindThemeCard(list);
  for (const b of $$<HTMLButtonElement>('[data-restore]'))
    b.onclick = () =>
      busy(b, async () => {
        await restore(b.dataset.restore!);
        await redraw();
        toast(tx('settings.restored'));
      });
  $('#export').onclick = e =>
    busy(e.currentTarget as HTMLButtonElement, async () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([asText(await load(MINE))], { type: 'text/plain;charset=utf-8' }));
      a.download = `pissenlit-${today()}.txt`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    });
}

/** My whole list as text: every word of it, private ones and the journal included. Never anything of the garden. */
export function asText(list: ListView): string {
  const one = (d: Dream): string => {
    const part = (title: string, body: string | null | undefined): string => (body ? `\n${title}\n${body}` : '');
    return [
      d.title.toUpperCase(),
      [categoryOf(list, d), tx(`status.${d.status}`), d.status === 'done' && d.again && tx('time.wished'), ...dueOf(d)]
        .filter(Boolean)
        .join(' · '),
      [sinceOf(d), sinceDetail(d)].filter(Boolean).join(' · '),
      d.url,
      whoSees(d, list),
      part(tx('form.why'), d.why),
      part(tx('dream.steps'), d.steps.map(s => `[${s.done ? 'x' : ' '}] ${s.text}`).join('\n')),
      ...(d.times.length > 1
        ? d.times.map(t => part(timeText(t) || tx('dream.memory'), t.memory ?? '…'))
        : [part(tx('dream.memory'), d.times[0]?.memory ?? d.memory)]),
      part(tx('dream.journal'), d.own!.notes.map(n => `${longDate(n.created)}\n${n.text}`).join('\n\n')),
    ]
      .filter(Boolean)
      .join('\n');
  };
  return `${tx('home.title')} · ${list.name} · ${longDate(today())}\n\n${list.dreams.map(one).join('\n\n----------\n\n')}\n`;
}
