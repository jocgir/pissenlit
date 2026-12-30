// A list's pages: its home (the dandelion, what is to sort, the search, the categories as tiles, the oldest dreams), a
// category, the lists shared with me, and the welcome page for someone who is not signed in.
import type { Dream, ListView, SharedList } from '../../shared/api.ts';
import { CATEGORIES, isCategory, isLocked, placeIn, toCome, type Status } from '../../shared/dream.ts';
import { $, $$, app, esc } from './dom.ts';
import { api } from './api.ts';
import { hideEmpty, hidesEmpty, shownCategories, tilePhotos } from './categories.ts';
import { dandelion, nameSeeds, openDandelion, smallDandelion, welcomeDandelion } from './dandelion.ts';
import { gardenLinks, gardenNotes, guestGardens } from './garden/extras.ts';
import { mine, ofCat, onClose, theirs } from './garden/open.ts';
import { asTheyOpen, dreamNow, inGarden } from './garden/source.ts';
import { bindInbox, inbox } from './inbox.ts';
import { h, tx } from './lang.ts';
import { fatal, footer, top } from './layout.ts';
import { redraw } from './nav.ts';
import { follow } from './trail.ts';
import { firstPhotos, rotateTiles } from './rotate.ts';
import { drawing, LOCK, scenesOf } from './scenes.ts';
import { getSession, known, loginUrl, navLinks, needSession } from './session.ts';
import { href, see, shareGroups, type Place } from './store.ts';
import { unreadDot } from './talk.ts';
import { appName, categoryOf, cover, drawingsOf, flat, nameIn, picture, pictures, sinceOf, timesText } from './words.ts';

export const pageTitle = (t: string): void => {
  document.title = `${t} · ${tx('layout.appName')}`;
};
const LOUPE =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>';
const WAITS = drawing('sprout');
const FILTERS = ['planned', 'ongoing', 'done'] as const;
let query = '',
  filter: Status | '' = '';

/** The bar that says whose eyes these are, on « See as… ». */
async function asBar(p: Place): Promise<string> {
  if (p.kind !== 'as') return '';
  const who = p.id === 'link' ? null : (await shareGroups()).flatMap(g => g.members).find(m => m.id === p.id);
  return `<div class="seeing"><div class="wrap row between"><span>${p.id === 'link' ? h('view.asLink') : h('view.as', { name: who?.name ?? '?' })}</span><a href="#share">${h('view.back')}</a></div></div>`;
}
/**
 * The frame of a list's page, or undefined when there is nothing to draw: signed out (sent to sign in), refused, or the
 * page was left meanwhile. A secret link needs no session. `read`: what is shown of it, when it is not all of it.
 */
export async function open(
  p: Place,
  read: (p: Place) => Promise<ListView> = see,
): Promise<{ list: ListView; bar: string; nav: string } | undefined> {
  const here = location.hash;
  const s = p.kind === 'link' ? await getSession() : await needSession();
  if (!s || s === 'away') return;
  const nav =
    s === 'down'
      ? ''
      : navLinks(s, p.kind === 'mine' ? 'list' : p.kind === 'list' || p.kind === 'garden' ? 'shared' : p.kind === 'as' ? 'share' : '');
  try {
    const list = await read(p),
      bar = await asBar(p);
    return here === location.hash ? { list, bar, nav } : undefined;
  } catch (e) {
    if (here !== location.hash) return;
    // Closed while it was read: its door.
    if (p.kind === 'garden' && !theirs(p.id)) void redraw();
    else fatal((e as Error).message, nav);
  }
}

const sinceAndStatus = (d: Dream): string =>
  [sinceOf(d), timesText(d) || (d.status !== 'someday' && tx(`status.${d.status}`)), d.status === 'done' && d.again && tx('time.wished')]
    .filter(Boolean)
    .join(' · ');
const card = (d: Dream, p: Place, small = sinceAndStatus(d)): string =>
  `<li><a class="turns" href="${href(p, 'd', d.id)}"><div class="ph">${picture(cover(d), true)}</div>${unreadDot(d.unread)}<div><b>${esc(d.title)}</b>${small ? `<small>${esc(small)}</small>` : ''}</div></a></li>`;
export const cards = (ds: Dream[], p: Place, small?: (d: Dream) => string): string =>
  ds.length ? `<ul class="list">${ds.map(d => card(d, p, small?.(d))).join('')}</ul>` : `<p class="soft none">${h('home.nothing')}</p>`;

/**
 * Cards whose photos take turns, after `tiles` if there are any (each with its pictures, the one it shows, and the drawing
 * for when none of them loads): together, so that only one thing moves on the page. In a box of their own, which goes away with them when they are drawn again.
 */
function flow(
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
function inPlace(host: HTMLElement, draw: () => void): void {
  if (!host.isConnected) return;
  const at = host.contains(document.activeElement) ? document.activeElement!.getAttribute('href') : null;
  draw();
  if (at)
    $$<HTMLAnchorElement>('a', host)
      .find(a => a.getAttribute('href') === at)
      ?.focus({ preventScroll: true });
}
function drawResults(host: HTMLElement, list: ListView, p: Place): void {
  const words = flat(query).split(/\s+/).filter(Boolean),
    all = list.dreams.filter(d => !d.own?.inbox),
    ds = all.filter(d => {
      const text = flat([d.title, categoryOf(list, d), d.why, ...d.times.flatMap(t => [t.memory, t.thanks])].join(' '));
      return (!filter || d.status === filter) && words.every(w => text.includes(w));
    });
  follow(p, ds);
  if (words.length || filter) {
    flow(host, `<h2 aria-live="polite">${h('home.count', { n: ds.length })}</h2>${cards(ds, p)}`, ds);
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
    .join('')}</div>${oldest.length ? `<h2>${h('home.oldest')}</h2>${cards(oldest, p)}` : ''}`;
  flow(
    host,
    html,
    oldest,
    photos,
    first,
    drawings.map(l => l[0]),
  );
  if (empty)
    $('#empties').onclick = () => {
      hideEmpty(!hiding);
      drawResults(host, list, p);
      $('#empties').focus();
    };
}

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
  const o = await open(p);
  if (!o) return;
  const { list, bar, nav } = o,
    ds = list.dreams.filter(d => !d.own?.inbox),
    gone = ds.filter(d => !toCome(d)).length,
    toDream = (id: string): string => href(p, 'd', id),
    title = p.kind === 'mine' ? tx('home.title') : tx('home.titleOf', { name: list.name });
  pageTitle(title);
  const state =
    ds.length || p.kind !== 'mine' ? `${h('home.seeds', { n: ds.length - gone })} ${h('home.flown', { n: gone })}` : h('home.empty');
  app.innerHTML = `${top(
    nav,
    `<div class="hero${ds.length ? ' compact' : ''}"><div><h1>${esc(title)}</h1><p>${state}</p>${
      p.kind === 'mine'
        ? `<div class="row"><a class="btn" href="#new">${h('home.addDream')}</a><a class="btn line" href="#import">${h('home.addLink')}</a></div>`
        : ''
    }${ds.length ? `<p class="tip" id="tip">${h('home.touch')}</p>` : ''}</div>${dandelion(ds, toDream)}${ds.length ? smallDandelion(ds) : ''}</div>`,
  )}${bar}<main class="wrap" ${p.kind === 'mine' && mine() ? 'data-garden' : ''}>${p.kind === 'mine' ? inbox(list) : ''}
  ${
    ds.length
      ? `<div class="row bar"><label class="find">${LOUPE}<input type="search" id="q" placeholder="${h('home.search')}" aria-label="${h('home.search')}" value="${esc(query)}"></label><div class="row">${(
          ['', ...FILTERS] as const
        )
          .map(
            f =>
              `<button type="button" class="chip" data-f="${f}" aria-pressed="${filter === f}">${f ? h(`filter.${f}`) : h('home.all')}</button>`,
          )
          .join('')}</div></div>`
      : ''
  }<div id="results"></div></main>${footer()}`;
  const host = $('#results');
  drawResults(host, list, p);
  bindInbox(list);
  if (p.kind === 'mine' && mine())
    void asTheyOpen(() =>
      inPlace(host, () => {
        // Their pictures have an address now.
        for (const d of list.dreams) Object.assign(d, inGarden(d) ? dreamNow(d.id) : null);
        drawResults(host, list, p);
      }),
    );
  const q = $<HTMLInputElement>('#q');
  if (q)
    q.oninput = () => {
      query = q.value.trim();
      drawResults(host, list, p);
    };
  for (const b of $$<HTMLButtonElement>('[data-f]'))
    b.onclick = () => {
      filter = b.dataset.f as Status | '';
      for (const x of $$('[data-f]')) x.setAttribute('aria-pressed', String(x === b));
      drawResults(host, list, p);
    };
  if (!ds.length) return;
  nameSeeds($('.hero'), $('#tip'));
  $('.small-flower').onclick = () => openDandelion(ds, toDream);
}
/** A search belongs to the list it was made in: forgotten when another one opens. */
export const forgetSearch = (): void => {
  query = filter = '';
};
// What was looked for may name one of its dreams.
onClose(forgetSearch);

export async function viewCategory(p: Place, c: string): Promise<void> {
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
    guest = p.kind === 'garden';
  if (secret) document.title = tx('layout.appName');
  else pageTitle(name);
  app.innerHTML = `${top(o.nav)}${o.bar}<main class="wrap" ${secret ? 'data-garden' : ''}><p><a href="${guest ? '#shared' : href(p)}">‹ ${h(guest ? 'shared.title' : 'home.categories')}</a></p><div class="row between head"><h1>${esc(name)}</h1><div class="row">${g ? gardenLinks(g) : ''}${
    p.kind === 'mine' ? `<a class="btn" href="#new&c=${encodeURIComponent(c)}">${h('home.addDream')}</a>` : ''
  }</div></div>${secret ? '<div id="gNotes"></div>' : ''}<p class="soft">${h('home.oldestFirst')}</p><div id="results"></div></main>${footer()}`;
  if (g) gardenNotes($('#gNotes'), g);
  const host = $('#results');
  const show = (ds: Dream[]): void => {
    follow(p, ds);
    flow(host, cards(ds, p), ds);
  };
  const ds = o.list.dreams.filter(d => placeIn(categories, d) === c && !d.own?.inbox);
  show(ds);
  if (secret) void asTheyOpen(() => inPlace(host, () => show(ds.flatMap(d => dreamNow(d.id) ?? []))), g ?? undefined);
}

export async function viewShared(): Promise<void> {
  const s = await needSession();
  if (!s) return;
  let lists: SharedList[], gardens: string[];
  try {
    [lists, gardens] = await Promise.all([api<SharedList[]>('GET', '/shared'), guestGardens()]);
  } catch (e) {
    fatal((e as Error).message, navLinks(s));
    return;
  }
  if (location.hash !== '#shared') return;
  pageTitle(tx('shared.title'));
  app.innerHTML = `${top(navLinks(s, 'shared'))}<main class="wrap narrow"><h1>${h('shared.title')}</h1>${
    lists.length || gardens.length
      ? `<ul class="people">${lists
          .map(
            l =>
              `<li><a href="${href({ kind: 'list', id: l.id })}">${unreadDot(l.unread)}<b>${h('home.titleOf', { name: l.name })}</b><small>${h('home.count', { n: l.count })}</small></a></li>`,
          )
          .join('')}${gardens.join('')}</ul>`
      : `<p class="soft none">${h('shared.none')}</p>`
  }</main>${footer()}`;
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
