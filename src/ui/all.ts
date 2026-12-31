// All the dreams of a list on one page, whatever their category: in the order chosen, which this browser keeps; with the search and
// the status of the home page, and the categories to keep. It says nothing of a closed garden, and has the dreams of an open one
// among the others, each with its lock. By my priorities, those of each category one after the other, as on its own page.
import type { Dream, ListView } from '../../shared/api.ts';
import { placeIn, toCome } from '../../shared/dream.ts';
import { locale } from 'descaps-common/i18n';
import { $, $$, app, esc } from './dom.ts';
import { mine, onClose } from './garden/open.ts';
import { asTheyOpen, dreamNow, inGarden, together } from './garden/source.ts';
import { h, lang, tx } from './lang.ts';
import { footer, top } from './layout.ts';
import { bindSearch, bySoonest, cards, dueAndStatus, flow, found, inPlace, open, pageTitle, searchBar } from './list.ts';
import { free } from './order.ts';
import { orderSeen } from './order-shown.ts';
import { bindPriorities, fulfilled, hasOrder, prioritized, priorityHint } from './priorities.ts';
import { href, type Place } from './store.ts';
import { follow } from './trail.ts';
import { allTitle, LOCKED, nameIn } from './words.ts';

const ORDERS = {
  oldest: 'all.oldest',
  soonest: 'all.soonest',
  added: 'all.added',
  title: 'all.byTitle',
  category: 'form.category',
  mine: 'order.mine',
  likely: 'order.likely',
} as const;
type Order = keyof typeof ORDERS;
/** What only my own list says; and what someone else's does when its owner shows it. */
const can = (o: string, own: boolean, ranked: boolean): boolean => (o === 'mine' ? ranked : own || o !== 'likely');
const isOrder = (x: unknown): x is Order => typeof x === 'string' && Object.hasOwn(ORDERS, x);
/** Kept in this browser: it is about how this screen looks. */
const KEY = 'pissenlit-all-order';
let chosen: Order | undefined;
function order(own: boolean, ranked: boolean): Order {
  try {
    const kept = localStorage.getItem(KEY);
    if (isOrder(kept)) chosen ??= kept;
  } catch {}
  return chosen && can(chosen, own, ranked) ? chosen : 'oldest';
}
function setOrder(o: Order): void {
  chosen = o;
  try {
    localStorage.setItem(KEY, o);
  } catch {}
}
/** The categories to keep, of one list; none: all of them. */
let only: { place: string; ids: Set<string> } = { place: '', ids: new Set() };
// One of them may be locked.
onClose(() => {
  only = { place: '', ids: new Set() };
});

/** `id`: its category, if it stands for one; `done`: those that came true, after my priorities. */
type Group = { id: string; of: Dream[]; done?: boolean };
/** The dreams in the order chosen, in one piece or by category. */
function sorted(list: ListView, ds: Dream[], by: Order): Group[] {
  const all = (of: Dream[]): Group[] => [{ id: '', of }],
    apart = (of: Dream[]): Group[] =>
      list.categories.map(({ id }) => ({ id, of: of.filter(d => placeIn(list.categories, d) === id) })).filter(g => g.of.length);
  if (by === 'category') return apart(ds);
  if (by === 'mine') return [...apart(prioritized(ds)), { id: '', of: fulfilled(ds), done: true }].filter(g => g.of.length);
  if (by === 'likely') {
    // Those that do not say it, then those that came true, last.
    const at = (d: Dream): number => (toCome(d) ? (d.own!.odds?.level ?? 6) : 7);
    return all([...ds].sort((a, b) => at(a) - at(b)));
  }
  if (by === 'soonest') return all(bySoonest(ds));
  if (by === 'added') return all([...ds].sort((a, b) => b.created.localeCompare(a.created)));
  if (by === 'title') {
    const { compare } = new Intl.Collator(locale(lang()), { numeric: true });
    return all([...ds].sort((a, b) => compare(a.title, b.title)));
  }
  // As the list comes.
  return all(ds);
}

export async function viewAll(p: Place): Promise<void> {
  // A garden opened to me is one category: its own page has them all.
  if (p.kind === 'garden') return void location.replace(href(p));
  const o = await open(p);
  if (!o) return;
  const { list, bar, nav } = o,
    own = p.kind === 'mine',
    /** Closed, nothing of it is here, and the page stays as it is. */
    secret = own && !!mine(),
    all = together(list),
    ranked = hasOrder(own, all),
    title = allTitle(own, list),
    // Only those that hold a dream shown here: neither an empty one, nor one that is locked.
    within = list.categories.filter(c => all.some(d => placeIn(list.categories, d) === c.id));
  if (only.place !== href(p)) only = { place: href(p), ids: new Set() };
  const { ids } = only;
  for (const id of ids) if (!within.some(c => c.id === id)) ids.delete(id);
  pageTitle(title);
  app.innerHTML = `${top(nav)}${bar}<main class="wrap" ${secret ? 'data-garden' : ''}><p><a href="${href(p)}">‹ ${h('home.categories')}</a></p><h1 class="head">${esc(title)}</h1>${
    all.length
      ? `${searchBar(list)}<div class="row sort"><p class="soft" id="count" role="status"></p><label>${h('all.order')}<select id="by">${Object.entries(
          ORDERS,
        )
          .filter(([k]) => can(k, own, ranked))
          .map(
            ([k, name]) =>
              `<option value="${k}" ${k === order(own, ranked) ? 'selected' : ''}>${k === 'mine' && !own ? h('order.theirs', { name: list.name }) : h(name)}</option>`,
          )
          .join('')}</select></label></div>${
          within.length > 1
            ? `<details class="only" ${ids.size ? 'open' : ''}><summary>${h('home.categories')}<span id="kept"></span></summary><div class="picks" role="group" aria-label="${h('home.categories')}">${within
                .map(
                  c =>
                    `<label class="pick"><input type="checkbox" value="${esc(c.id)}" ${ids.has(c.id) ? 'checked' : ''}><span>${esc(nameIn(list, c.id))}</span></label>`,
                )
                .join('')}</div><button type="button" class="link" id="every">${h('all.every')}</button></details>`
            : ''
        }`
      : ''
  }<div id="results"></div></main>${footer()}`;
  const host = $('#results');
  const draw = (): void => {
    const by = order(own, ranked),
      first = by === 'mine',
      groups = sorted(
        list,
        found(list).filter(d => !ids.size || ids.has(placeIn(list.categories, d))),
        by,
      ),
      ds = groups.flatMap(g => g.of),
      small = by === 'soonest' ? dueAndStatus : undefined;
    follow(p, ds);
    flow(
      host,
      ds.length
        ? (own && first && groups.some(g => !g.done && g.of.length > 1) ? priorityHint(orderSeen(list, ds)) : '') +
            groups
              .map(
                g =>
                  `${g.done ? `<h2 class="group">${h('filter.done')}</h2>` : ''}${g.id ? `<h2 class="group">${inGarden(g.of[0]) ? LOCKED() : ''}${esc(nameIn(list, g.id))}</h2>` : ''}${cards(g.of, p, small, true, own && first && !g.done)}`,
              )
              .join('')
        : cards([], p),
      ds,
    );
    if (own && first)
      bindPriorities(
        host,
        ds,
        () =>
          follow(
            p,
            sorted(list, ds, by).flatMap(g => g.of),
          ),
        () => inPlace(host, draw),
      );
    if (!all.length) return;
    $('#count').textContent = tx('home.count', { n: ds.length });
    if ($('#kept')) {
      $('#kept').textContent = ids.size ? ` (${ids.size})` : '';
      $('#every').hidden = !ids.size;
    }
  };
  draw();
  bindSearch(draw);
  if (all.length)
    $<HTMLSelectElement>('#by').onchange = e => {
      setOrder((e.target as HTMLSelectElement).value as Order);
      draw();
    };
  const boxes = $$<HTMLInputElement>('.only input');
  for (const b of boxes)
    b.onchange = () => {
      if (b.checked) ids.add(b.value);
      else ids.delete(b.value);
      draw();
    };
  if ($('#every'))
    $('#every').onclick = () => {
      ids.clear();
      for (const b of boxes) b.checked = false;
      draw();
      // The button is gone.
      boxes[0].focus();
    };
  if (secret)
    void asTheyOpen(
      () =>
        void free().then(() =>
          inPlace(host, () => {
            // Their pictures have an address now.
            for (const d of list.dreams) Object.assign(d, inGarden(d) ? dreamNow(d.id) : null);
            draw();
          }),
        ),
    );
}
