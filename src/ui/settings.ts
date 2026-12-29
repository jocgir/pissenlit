// The settings (#settings): the categories shown, the dreams deleted lately, and a copy of everything as text.
import type { Deleted, Dream, ListView } from '../../shared/api.ts';
import { CATEGORIES, LIMITS } from '../../shared/dream.ts';
import { $, $$, app, busy, esc, toast } from './dom.ts';
import { api } from './api.ts';
import { gardenCard } from './garden/card.ts';
import { h, tx } from './lang.ts';
import { fatal, footer, top } from './layout.ts';
import { open, pageTitle } from './list.ts';
import { redraw } from './nav.ts';
import { known, navLinks } from './session.ts';
import { forgetList, load, MINE, restore } from './store.ts';
import { categoryName, longDate, sinceDetail, sinceOf, today, whoSees } from './words.ts';

export async function viewSettings(): Promise<void> {
  const o = await open(MINE);
  if (!o) return;
  let bin: Deleted[];
  try {
    bin = await api<Deleted[]>('GET', '/bin');
  } catch (e) {
    fatal((e as Error).message, o.nav);
    return;
  }
  if (location.hash !== '#settings') return;
  const { hidden } = o.list.own!;
  pageTitle(tx('settings.title'));
  app.innerHTML = `${top(navLinks(known()))}<main class="wrap"><h1>${h('settings.title')}</h1><div class="two">
  <section class="card"><h2>${h('settings.categories')}</h2><p class="soft">${h('settings.categoriesHint')}</p>${CATEGORIES.map(c => `<label class="chk"><input type="checkbox" data-c="${c}" ${hidden.includes(c) ? '' : 'checked'}><span>${esc(categoryName(c))}</span></label>`).join('')}</section>
  <div><section class="card"><h2>${h('settings.export')}</h2><p class="soft">${h('settings.exportHint')}</p><button type="button" class="btn" id="export">${h('settings.download')}</button></section>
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
  let saving = Promise.resolve();
  for (const c of $$<HTMLInputElement>('[data-c]'))
    c.onchange = () => {
      const off = $$<HTMLInputElement>('[data-c]:not(:checked)').map(x => x.dataset.c);
      saving = saving.then(() =>
        busy(null, async () => {
          await api('PUT', '/list', { hidden: off });
          forgetList();
        }),
      );
    };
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

/** My whole list as text: every word of it, private ones and the journal included. */
export function asText(list: ListView): string {
  const one = (d: Dream): string => {
    const part = (title: string, body: string | null | undefined): string => (body ? `\n${title}\n${body}` : '');
    return [
      d.title.toUpperCase(),
      [categoryName(d.category), tx(`status.${d.status}`), d.due].filter(Boolean).join(' · '),
      [sinceOf(d), sinceDetail(d)].filter(Boolean).join(' · '),
      d.url,
      whoSees(d, list),
      part(tx('form.why'), d.why),
      part(tx('dream.steps'), d.steps.map(s => `[${s.done ? 'x' : ' '}] ${s.text}`).join('\n')),
      part(tx('dream.memory'), d.memory),
      part(tx('dream.journal'), d.own!.notes.map(n => `${longDate(n.created)}\n${n.text}`).join('\n\n')),
    ]
      .filter(Boolean)
      .join('\n');
  };
  return `${tx('home.title')} · ${list.name} · ${longDate(today())}\n\n${list.dreams.map(one).join('\n\n----------\n\n')}\n`;
}
