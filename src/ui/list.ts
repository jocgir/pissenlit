// A list's pages: its home (the dandelion, what is to sort, the search, the categories as tiles, the oldest dreams), a
// category, the lists shared with me, and the welcome page for someone who is not signed in.
import type { Dream, InvitationsView, ListView, SharedList } from '../../shared/api.ts';
import { CATEGORIES, dueRank, isCategory, isLocked, ODDS, placeIn, toCome, type Level, type Status } from '../../shared/dream.ts';
import { $, $$, app, esc } from './dom.ts';
import { api } from './api.ts';
import { hideEmpty, hidesEmpty, shownCategories, tilePhotos } from './categories.ts';
import { countSeeds, dandelion, nameSeeds, openDandelion, smallDandelion, welcomeDandelion } from './dandelion.ts';
import { asGuests, gardenLinks, gardenNotes, guestGardens, guestNotes } from './garden/extras.ts';
import { mine, ofCat, onClose, theirs } from './garden/open.ts';
import { asTheyOpen, dreamNow, inGarden, together } from './garden/source.ts';
import { bindInbox, inbox } from './inbox.ts';
import { h, tx } from './lang.ts';
import { bindInvitations, invitationsCards, leaveButton } from './guest.ts';
import { fatal, footer, top } from './layout.ts';
import { redraw } from './nav.ts';
import { oddsMark, oddsText, startTheme } from './odds.ts';
import { free } from './order.ts';
import { orderSeen } from './order-shown.ts';
import { bindPriorities, fulfilled, hasOrder, prioritized, priorityHandle, priorityHint } from './priorities.ts';
import { follow } from './trail.ts';
import { firstPhotos, rotateTiles } from './rotate.ts';
import { drawing, LOCK, scenesOf } from './scenes.ts';
import { getSession, known, loginUrl, navLinks, needSession } from './session.ts';
import { aboutGarden, asOf, asSomeone, href, see, shareGroups, type Place } from './store.ts';
import { unreadDot } from './talk.ts';
import {
  appName,
  categoryOf,
  cover,
  drawingsOf,
  dueOf,
  flat,
  LOCKED,
  nameIn,
  picture,
  pictures,
  sinceOf,
  timesText,
  today,
} from './words.ts';

export const pageTitle = (t: string): void => {
  document.title = `${t} · ${tx('layout.appName')}`;
};
const LOUPE =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>';
const WAITS = drawing('sprout');
const FILTERS = ['planned', 'ongoing', 'done'] as const;
let query = '',
  filter: Status | '' = '',
  /** How likely, whatever the words of each dream: of my own list only. */
  likely: Level | 0 = 0;
/** Whether the lists are shown by « for when », the soonest first, rather than from the oldest dream: until the page is loaded again. */
let soonest = false;
/** Whether my categories are shown by my priorities: this browser remembers it. */
const BY_MINE = 'pissenlit-by-priority';
let byMine: boolean | undefined;
function mineFirst(): boolean {
  try {
    byMine ??= localStorage.getItem(BY_MINE) === '1';
  } catch {}
  return !!byMine;
}
function setMineFirst(on: boolean): void {
  byMine = on;
  try {
    if (on) localStorage.setItem(BY_MINE, '1');
    else localStorage.removeItem(BY_MINE);
  } catch {}
}

/** Whose eyes these are, on « See as… », by name. */
const seenAs = async (p: Place): Promise<string> =>
  asSomeone(p) ? ((await shareGroups()).flatMap(g => g.members).find(m => m.id === p.id)?.name ?? '?') : '';
/** The bar that says it. */
function asBar(p: Place, who: string): string {
  if (p.kind !== 'as') return '';
  return `<div class="seeing"><div class="wrap row between"><span>${p.id === 'link' ? h('view.asLink') : h('view.as', { name: who })}</span><a href="#share">${h('view.back')}</a></div></div>`;
}
/**
 * The frame of a list's page, or undefined when there is nothing to draw: signed out (sent to sign in), refused, or the
 * page was left meanwhile. A secret link needs no session. `read`: what is shown of it, when it is not all of it.
 */
export async function open(
  p: Place,
  read: (p: Place) => Promise<ListView> = see,
): Promise<{ list: ListView; bar: string; nav: string; who: string } | undefined> {
  const here = location.hash;
  const s = p.kind === 'link' ? await getSession() : await needSession();
  if (!s || s === 'away') return;
  const nav =
    s === 'down'
      ? ''
      : navLinks(s, p.kind === 'mine' ? 'list' : p.kind === 'list' || p.kind === 'garden' ? 'shared' : p.kind === 'as' ? 'share' : '');
  try {
    const list = await read(p),
      who = await seenAs(p);
    if (here !== location.hash) return;
    // Closed while it was read: its door.
    if (p.kind === 'as' && p.of && !mine()) return void redraw();
    return { list, bar: asBar(p, who), nav, who };
  } catch (e) {
    if (here !== location.hash) return;
    // Closed while it was read: its door.
    if (p.kind === 'garden' && !theirs(p.id)) void redraw();
    else fatal((e as Error).message, nav);
  }
}

/** Where it stands: how many times it came true when there are several, and whether it is to do again. */
const statusOf = (d: Dream): (string | false)[] => [
  timesText(d) || (d.status !== 'someday' && tx(`status.${d.status}`)),
  d.status === 'done' && d.again && tx('time.wished'),
];
const sinceAndStatus = (d: Dream): string => [sinceOf(d), ...statusOf(d)].filter(Boolean).join(' · ');
/** `locked`: a dream of a locked category, among others, says so. */
const card = (d: Dream, p: Place, small = sinceAndStatus(d), locked = false, handle = ''): string =>
  `<li data-id="${esc(d.id)}">${handle}<a class="turns" href="${href(p, 'd', d.id)}"><div class="ph">${picture(cover(d), true)}</div>${unreadDot(d.unread)}<div><b>${esc(d.title)}${oddsMark(d)}</b>${small || (locked && inGarden(d)) ? `<small>${locked && inGarden(d) ? LOCKED() : ''}${esc(small)}</small>` : ''}</div></a></li>`;
/** The dreams in the order chosen; within a same time, from the oldest. */
const inOrder = (ds: Dream[]): Dream[] => (soonest ? bySoonest(ds) : ds);
export const bySoonest = (ds: Dream[]): Dream[] => {
  const day = today(),
    rank = new Map(ds.map(d => [d, dueRank(d, day)]));
  return [...ds].sort((a, b) => rank.get(a)!.localeCompare(rank.get(b)!));
};
/** In that order, a card says for when. */
export const dueAndStatus = (d: Dream): string =>
  [...(d.status === 'done' ? [] : dueOf(d)), ...statusOf(d)].filter(Boolean).join(' · ') || sinceOf(d);
const saying = (): ((d: Dream) => string) | undefined => (soonest ? dueAndStatus : undefined);
/** The button from one order to the other, where some dream says for when. */
const orderButton = (ds: Dream[]): string =>
  soonest || ds.some(d => d.dueOn && d.status !== 'done')
    ? `<button type="button" class="link" data-order>${h(soonest ? 'home.byOldest' : 'home.bySoonest')}</button>`
    : '';
/** The buttons that leave my priorities for another order. */
const byTime = (ds: Dream[]): string =>
  `<button type="button" class="link" data-by="oldest">${h('home.byOldest')}</button>${ds.some(d => d.dueOn && d.status !== 'done') ? `<button type="button" class="link" data-by="soonest">${h('home.bySoonest')}</button>` : ''}`;
function bindOrder(host: HTMLElement, draw: () => void): void {
  const b = $('[data-order]', host);
  if (b)
    b.onclick = () => {
      soonest = !soonest;
      draw();
      $('[data-order]', host)?.focus();
    };
}
/** `mine`: they are my priorities, to be put in order. */
export const cards = (ds: Dream[], p: Place, small?: (d: Dream) => string, locked = false, mine = false): string =>
  ds.length
    ? `<ul class="list" ${mine && ds.length > 1 ? 'data-order="grip"' : ''}>${ds.map((d, i) => card(d, p, small?.(d), locked, mine ? priorityHandle(d, i, ds.length) : '')).join('')}</ul>`
    : `<p class="soft none">${h('home.nothing')}</p>`;

/**
 * Cards whose photos take turns, after `tiles` if there are any (each with its pictures, the one it shows, and the drawing
 * for when none of them loads): together, so that only one thing moves on the page. In a box of their own, which goes away with them when they are drawn again.
 */
export function flow(
  host: HTMLElement,
  html: string,
  ds: Dream[],
  tiles: string[][] = [],
  first: (string | null)[] = [],
  spares: string[] = [],
): void {
  host.innerHTML = `<div>${html}</div>`;
  rotateTiles(host.firstElementChild as HTMLElement, [...tiles, ...ds.map(pictures)], [...first, ...ds.map(cover)], spares);
}
/** Draws part of a page again, the keyboard's focus staying where it was. */
export function inPlace(host: HTMLElement, draw: () => void): void {
  if (!host.isConnected) return;
  const on = host.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null,
    at = on?.getAttribute('href'),
    // One of the buttons that put a dream in order.
    by = on?.dataset.do && [on.closest('li')?.dataset.id, on.dataset.do];
  draw();
  if (by)
    $$<HTMLButtonElement>(`[data-do="${by[1]}"]`, host)
      .find(b => b.closest('li')?.dataset.id === by[0])
      ?.focus({ preventScroll: true });
  if (at)
    $$<HTMLAnchorElement>('a', host)
      .find(a => a.getAttribute('href') === at)
      ?.focus({ preventScroll: true });
}
/** Those of a list that are shown together, and that the search and the status keep. */
export function found(list: ListView): Dream[] {
  const words = flat(query).split(/\s+/).filter(Boolean);
  return together(list).filter(d => {
    if ((filter && d.status !== filter) || (likely && (d.own?.odds?.level !== likely || !toCome(d)))) return false;
    if (!words.length) return true;
    const text = flat([d.title, categoryOf(list, d), d.why, ...d.times.flatMap(t => [t.memory, t.thanks])].join(' '));
    return words.every(w => text.includes(w));
  });
}
/** The search, the status, and how likely where some dream of mine says it, for a page that lists dreams. */
export const searchBar = (list: ListView): string =>
  `<div class="row bar"><label class="find">${LOUPE}<input type="search" id="q" placeholder="${h('home.search')}" aria-label="${h('home.search')}" value="${esc(query)}"></label><div class="row">${(
    ['', ...FILTERS] as const
  )
    .map(
      f =>
        `<button type="button" class="chip" data-f="${f}" aria-pressed="${filter === f}">${f ? h(`filter.${f}`) : h('home.all')}</button>`,
    )
    .join('')}</div></div>${
    list.own && (likely || together(list).some(oddsText))
      ? `<p class="likely"><select id="likely" aria-label="${h('odds.title')}"><option value="0">${h('odds.any')}</option>${ODDS.map(
          o => `<option value="${o}" ${likely === o ? 'selected' : ''}>${h(`odds.${startTheme(list)}.${o}`)}</option>`,
        ).join('')}</select></p>`
      : ''
  }`;
export function bindSearch(draw: () => void): void {
  const q = $<HTMLInputElement>('#q');
  if (q)
    q.oninput = () => {
      query = q.value.trim();
      draw();
    };
  for (const b of $$<HTMLButtonElement>('[data-f]'))
    b.onclick = () => {
      filter = b.dataset.f as Status | '';
      for (const x of $$('[data-f]')) x.setAttribute('aria-pressed', String(x === b));
      draw();
    };
  const odds = $<HTMLSelectElement>('#likely');
  if (odds)
    odds.onchange = () => {
      likely = Number(odds.value) as Level | 0;
      draw();
    };
}
function drawResults(host: HTMLElement, list: ListView, p: Place): void {
  const ds = inOrder(found(list));
  follow(p, ds);
  if (query || filter || likely) {
    flow(
      host,
      `<div class="row between"><h2 aria-live="polite">${h('home.count', { n: ds.length })}</h2>${orderButton(ds)}</div>${cards(ds, p, saying(), true)}`,
      ds,
    );
    bindOrder(host, () => drawResults(host, list, p));
    return;
  }
  const hiding = hidesEmpty(),
    { shown, empty } = shownCategories(list, hiding);
  const drawings = shown.map(c => drawingsOf(list, c.id)),
    photos = shown.map((c, i) => {
      // A photo of the garden not open yet has a drawing in its place: it waits.
      const own = tilePhotos(c.of).filter(u => u !== WAITS);
      return own.length ? own : [...new Set([...c.of.map(cover), ...drawings[i]])];
    }),
    first = firstPhotos(photos);
  const oldest = ds.filter(toCome).slice(0, 4);
  const html = `<div class="row between"><h2>${h('home.categories')}</h2>${
    empty ? `<button type="button" class="link" id="empties">${h(hiding ? 'home.showEmpty' : 'home.hideEmpty', { n: empty })}</button>` : ''
  }</div><div class="tiles">${shown
    .map(
      (c, i) =>
        `<a class="tile turns" href="${href(p, 'c', c.id)}"><div class="ph">${picture(first[i]!)}</div>${unreadDot(c.of.some(d => d.unread))}<b>${esc(nameIn(list, c.id))}</b><small>${isLocked(c.id) && list.categories.some(x => x.id === c.id && !x.locked) ? LOCK : ''}${list.categories.some(x => x.id === c.id && x.locked) ? LOCK + h('garden.open') : c.of.length ? h('home.count', { n: c.of.length }) : h('home.toFill')}</small></a>`,
    )
    .join(
      '',
    )}</div>${oldest.length ? `<div class="row between"><h2>${h(soonest ? 'home.soonest' : 'home.oldest')}</h2>${orderButton(ds)}</div>${cards(oldest, p, saying(), true)}<p><a class="btn ghost" href="${href(p, 'all')}">${seeAll(p)}</a></p>` : ''}`;
  flow(
    host,
    html,
    oldest,
    photos,
    first,
    drawings.map(l => l[0]),
  );
  bindOrder(host, () => drawResults(host, list, p));
  if (empty)
    $('#empties').onclick = () => {
      hideEmpty(!hiding);
      drawResults(host, list, p);
      $('#empties').focus();
    };
}

const seeAll = (p: Place): string => h(p.kind === 'mine' ? 'all.see' : 'all.seeOf');

export async function viewList(p: Place): Promise<void> {
  if (p.kind === 'mine') {
    const s = await getSession();
    if (s === 'away') return;
    if (s === 'down') {
      fatal(tx('common.serverDown'));
      return;
    }
    if (!s.signedIn) {
      viewWelcome();
      return;
    }
  }
  let about: Promise<void> | undefined;
  const o = await open(p, async x => {
    const list = see(x);
    if (!asSomeone(x)) return list;
    about = aboutGarden(x);
    // Closed, there is only a line to add: the list hardly waits for it.
    return (await Promise.all([list, mine() ? about : Promise.race([about, list.then(() => new Promise(r => setTimeout(r, 300)))])]))[0];
  });
  if (!o) return;
  const { list, bar, nav, who } = o,
    ds = together(list),
    { waiting, gone, back } = countSeeds(ds),
    toDream = (id: string): string => href(p, 'd', id),
    title = p.kind === 'mine' ? tx('home.title') : tx('home.titleOf', { name: list.name });
  pageTitle(title);
  const state =
    ds.length || p.kind !== 'mine'
      ? `${h('home.seeds', { n: waiting })} ${back ? h('home.flownBack', { n: gone, back }) : h('home.flown', { n: gone })}`
      : h('home.empty');
  app.innerHTML = `${top(
    nav,
    `<div class="hero${ds.length ? ' compact' : ''}"><div><h1>${esc(title)}</h1><p>${state}</p>${
      p.kind === 'mine'
        ? `<div class="row"><a class="btn" href="#new">${h('home.addDream')}</a><a class="btn line" href="#import">${h('home.addLink')}</a></div>`
        : ''
    }${ds.length ? `<p class="tip" id="tip">${h('home.touch')}</p>` : ''}</div>${dandelion(ds, toDream)}${ds.length ? smallDandelion(ds) : ''}</div>`,
  )}${bar}<main class="wrap" ${(p.kind === 'mine' || asSomeone(p)) && mine() ? 'data-garden' : ''}>${p.kind === 'mine' ? inbox(list) : ''}${asSomeone(p) ? '<section id="apart"></section>' : ''}
  ${
    ds.length
      ? `${searchBar(list)}<p class="home-ways"><a class="to-all" href="${href(p, 'all')}">${seeAll(p)}</a>${p.kind === 'mine' ? `<a class="to-who" href="#who">${h('sees.title')}</a>` : ''}</p>`
      : ''
  }<div id="results"></div></main>${footer()}`;
  const host = $('#results');
  drawResults(host, list, p);
  bindInbox(list);
  if (asSomeone(p)) {
    const apart = $('#apart');
    asGuests(apart, p, who, list);
    if (!mine() && !apart.firstChild)
      void about?.then(() => {
        // Another page, or the garden opened since.
        if (!apart.isConnected || mine()) return;
        // Come late, it is said after the list: nothing that is being read moves.
        host.after(apart);
        asGuests(apart, p, who, list);
      });
  }
  if (p.kind === 'mine' && mine())
    void asTheyOpen(() =>
      inPlace(host, () => {
        // Their pictures have an address now.
        for (const d of list.dreams) Object.assign(d, inGarden(d) ? dreamNow(d.id) : null);
        drawResults(host, list, p);
      }),
    );
  bindSearch(() => drawResults(host, list, p));
  if (!ds.length) return;
  nameSeeds($('.hero'), $('#tip'));
  $('.small-flower').onclick = () => openDandelion(ds, toDream);
}
/** A search belongs to the list it was made in: forgotten when another one opens. */
export const forgetSearch = (): void => {
  query = filter = '';
  likely = 0;
};
// What was looked for may name one of its dreams; not in someone else's list, whose page stays as it is.
onClose(() => {
  if (!$('#q') || $('main[data-garden]')) forgetSearch();
});

export async function viewCategory(at: Place, c: string): Promise<void> {
  const p = asOf(at, { category: c });
  const o = await open(p);
  if (!o) return;
  const { categories } = o.list;
  if (!isCategory(c) && !categories.some(x => x.id === c)) {
    location.replace(href(p));
    return;
  }
  const secret = isLocked(c),
    g = p.kind === 'garden' ? theirs(p.id) : ofCat(c);
  // Closed while it was read: its door.
  if (secret && !g) return void redraw();
  const name = nameIn(o.list, c),
    guest = p.kind === 'garden',
    /** One of mine as its guest reads it: without what is mine to do there. */
    seen = p.kind === 'as';
  if (secret) document.title = tx('layout.appName');
  else pageTitle(name);
  app.innerHTML = `${top(o.nav)}${o.bar}<main class="wrap" ${secret ? 'data-garden' : ''}><p><a href="${guest ? '#shared' : href(p)}">‹ ${h(guest ? 'shared.title' : 'home.categories')}</a></p><div class="row between head"><h1>${esc(name)}</h1><div class="row">${g && !seen ? gardenLinks(g) : ''}${
    p.kind === 'mine' ? `<a class="btn" href="#new&c=${encodeURIComponent(c)}">${h('home.addDream')}</a>` : ''
  }</div></div>${secret && !seen ? '<div id="gNotes"></div>' : ''}${secret && seen ? `<p class="soft">${LOCKED()}${h('view.lockedWhere', { name: o.who, shared: tx('nav.shared') })}</p>${guestNotes(g!)}` : ''}<div class="row between" id="order"></div><div id="results"></div></main>${footer()}`;
  if (g && !seen) gardenNotes($('#gNotes'), g);
  const host = $('#results');
  const show = (all: Dream[]): void => {
    const order = $('#order'),
      own = p.kind === 'mine',
      ranked = hasOrder(own, all);
    if (ranked && mineFirst()) {
      const first = prioritized(all),
        done = fulfilled(all),
        followed = (): void => follow(p, [...prioritized(all), ...done]);
      followed();
      flow(
        host,
        `${own && first.length > 1 ? priorityHint(orderSeen(o.list, first)) : ''}${first.length || !done.length ? cards(first, p, undefined, false, own) : ''}${done.length ? `<h2 class="group">${h('filter.done')}</h2>${cards(done, p)}` : ''}`,
        [...first, ...done],
      );
      if (own) bindPriorities(host, all, followed, () => inPlace(host, () => show(all)));
      order.innerHTML = `<p class="soft">${own ? h('order.mine') : h('order.theirs', { name: o.list.name })}</p><div class="row">${byTime(all)}</div>`;
      for (const b of $$<HTMLButtonElement>('[data-by]', order))
        b.onclick = () => {
          setMineFirst(false);
          soonest = b.dataset.by === 'soonest';
          show(all);
          $('[data-mine]', order)?.focus();
        };
      return;
    }
    const ds = inOrder(all);
    follow(p, ds);
    flow(host, cards(ds, p, saying()), ds);
    order.innerHTML = `<p class="soft">${h(soonest ? 'home.soonestFirst' : 'home.oldestFirst')}</p><div class="row">${orderButton(ds)}${ranked && ds.length > 1 ? `<button type="button" class="link" data-mine>${h('order.byMine')}</button>` : ''}</div>`;
    bindOrder(order, () => show(all));
    if ($('[data-mine]', order))
      $('[data-mine]', order).onclick = () => {
        setMineFirst(true);
        show(all);
        $('[data-by]', order)?.focus();
      };
  };
  const ds = o.list.dreams.filter(d => placeIn(categories, d) === c && !d.own?.inbox);
  show(ds);
  if (secret)
    void asTheyOpen(
      () => void free().then(() => inPlace(host, () => show(ds.flatMap(d => dreamNow(d.id, seen || undefined) ?? [])))),
      g ?? undefined,
    );
}

export async function viewShared(): Promise<void> {
  const s = await needSession();
  if (!s) return;
  let lists: SharedList[], gardens: string[], waiting: InvitationsView;
  try {
    [lists, gardens, waiting] = await Promise.all([
      api<SharedList[]>('GET', '/shared'),
      guestGardens(),
      api<InvitationsView>('GET', '/invitations'),
    ]);
  } catch (e) {
    fatal((e as Error).message, navLinks(s));
    return;
  }
  if (location.hash !== '#shared') return;
  const all = [...lists, ...waiting.quiet];
  pageTitle(tx('shared.title'));
  app.innerHTML = `${top(navLinks(s, 'shared'))}<main class="wrap narrow"><h1>${h('shared.title')}</h1>${invitationsCards(waiting)}${
    all.length || gardens.length
      ? `<ul class="people">${lists
          .map(
            l =>
              `<li><a href="${href({ kind: 'list', id: l.id })}">${unreadDot(l.unread)}<b>${h('home.titleOf', { name: l.name })}</b><small>${h('home.count', { n: l.count })}</small></a>${leaveButton(l)}</li>`,
          )
          .join('')}${waiting.quiet
          .map(l => `<li><b>${h('home.titleOf', { name: l.name })}</b><small>${h('home.count', { n: 0 })}</small>${leaveButton(l)}</li>`)
          .join('')}${gardens.join('')}</ul>`
      : waiting.invitations.length
        ? ''
        : `<p class="soft none">${h('shared.none')}</p>`
  }</main>${footer()}`;
  bindInvitations(waiting, all);
}

function viewWelcome(): void {
  const s = known();
  document.title = tx('layout.appName');
  app.innerHTML = `${top(
    navLinks(s),
    `<div class="hero"><div><h1>${h('home.headline')}</h1><p>${h('home.pitch')}</p>${
      s?.enabled
        ? `<a class="btn" href="${esc(loginUrl(s))}">${h('nav.login')}</a><p class="sub">${h('home.loginHint')}</p>`
        : `<p class="sub">${h('home.noLogin')}</p>`
    }</div>${welcomeDandelion()}</div>`,
  )}<main class="wrap"><div class="tiles">${CATEGORIES.map(
    c => `<div class="tile turns"><div class="ph">${picture(scenesOf(c)[0])}</div><b>${esc(appName(c))}</b></div>`,
  ).join('')}</div></main>${footer()}`;
  rotateTiles(
    $('.tiles'),
    CATEGORIES.map(scenesOf),
    CATEGORIES.map(c => scenesOf(c)[0]),
  );
}
