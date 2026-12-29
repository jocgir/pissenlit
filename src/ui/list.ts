// A list's pages: its home (the dandelion, what is to sort, the search, the categories as tiles, the oldest dreams), a
// category, the lists shared with me, and the welcome page for someone who is not signed in.
import type { Dream, ListView, SharedList } from '../../shared/api.ts';
import { CATEGORIES, isCategory, placeIn, type Status } from '../../shared/dream.ts';
import { $, $$, app, esc } from './dom.ts';
import { api } from './api.ts';
import { hideEmpty, hidesEmpty, shownCategories, tilePhotos } from './categories.ts';
import { dandelion, nameSeeds, openDandelion, smallDandelion, welcomeDandelion } from './dandelion.ts';
import { bindInbox, inbox } from './inbox.ts';
import { h, tx } from './lang.ts';
import { fatal, footer, top } from './layout.ts';
import { firstPhotos, rotateTiles } from './rotate.ts';
import { scenesOf } from './scenes.ts';
import { getSession, known, loginUrl, navLinks, needSession } from './session.ts';
import { href, load, shareGroups, type Place } from './store.ts';
import { appName, categoryOf, cover, drawingsOf, flat, nameIn, picture, pictures, sinceOf } from './words.ts';

export const pageTitle = (t: string): void => {
  document.title = `${t} · ${tx('layout.appName')}`;
};
const LOUPE =
  '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg>';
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
 * page was left meanwhile. A secret link needs no session.
 */
export async function open(p: Place): Promise<{ list: ListView; bar: string; nav: string } | undefined> {
  const here = location.hash;
  const s = p.kind === 'link' ? await getSession() : await needSession();
  if (!s || s === 'away') return;
  const nav = s === 'down' ? '' : navLinks(s, p.kind === 'mine' ? 'list' : p.kind === 'list' ? 'shared' : p.kind === 'as' ? 'share' : '');
  try {
    const list = await load(p),
      bar = await asBar(p);
    return here === location.hash ? { list, bar, nav } : undefined;
  } catch (e) {
    if (here === location.hash) fatal((e as Error).message, nav);
  }
}

const sinceAndStatus = (d: Dream): string => [sinceOf(d), d.status !== 'someday' && tx(`status.${d.status}`)].filter(Boolean).join(' · ');
const card = (d: Dream, p: Place, small = sinceAndStatus(d)): string =>
  `<li><a class="turns" href="${href(p, 'd', d.id)}"><div class="ph">${picture(cover(d), true)}</div><div><b>${esc(d.title)}</b>${small ? `<small>${esc(small)}</small>` : ''}</div></a></li>`;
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
function drawResults(host: HTMLElement, list: ListView, p: Place): void {
  const words = flat(query).split(/\s+/).filter(Boolean),
    all = list.dreams.filter(d => !d.own?.inbox),
    ds = all.filter(d => {
      const text = flat([d.title, categoryOf(list, d), d.why, d.memory].join(' '));
      return (!filter || d.status === filter) && words.every(w => text.includes(w));
    });
  if (words.length || filter) {
    flow(host, `<h2 aria-live="polite">${h('home.count', { n: ds.length })}</h2>${cards(ds, p)}`, ds);
    return;
  }
  const hiding = hidesEmpty(),
    { shown, empty } = shownCategories(list, hiding);
  const drawings = shown.map(c => drawingsOf(list, c.id)),
    photos = shown.map((c, i) => {
      const own = tilePhotos(c.of);
      return own.length ? own : [...new Set([...c.of.map(cover), ...drawings[i]])];
    }),
    first = firstPhotos(photos);
  const oldest = ds.filter(d => d.status !== 'done').slice(0, 4);
  const html = `<div class="row between"><h2>${h('home.categories')}</h2>${
    empty ? `<button type="button" class="link" id="empties">${h(hiding ? 'home.showEmpty' : 'home.hideEmpty', { n: empty })}</button>` : ''
  }</div><div class="tiles">${shown
    .map(
      (c, i) =>
        `<a class="tile turns" href="${href(p, 'c', c.id)}"><div class="ph">${picture(first[i]!)}</div><b>${esc(nameIn(list, c.id))}</b><small>${c.of.length ? h('home.count', { n: c.of.length }) : h('home.toFill')}</small></a>`,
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
    gone = ds.filter(d => d.status === 'done').length,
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
  )}${bar}<main class="wrap">${p.kind === 'mine' ? inbox(list) : ''}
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

export async function viewCategory(p: Place, c: string): Promise<void> {
  const o = await open(p);
  if (!o) return;
  const { categories } = o.list;
  if (!isCategory(c) && !categories.some(x => x.id === c)) {
    location.replace(href(p));
    return;
  }
  const name = nameIn(o.list, c);
  pageTitle(name);
  app.innerHTML = `${top(o.nav)}${o.bar}<main class="wrap"><p><a href="${href(p)}">‹ ${h('home.categories')}</a></p><div class="row between head"><h1>${esc(name)}</h1>${
    p.kind === 'mine' ? `<a class="btn" href="#new&c=${encodeURIComponent(c)}">${h('home.addDream')}</a>` : ''
  }</div><p class="soft">${h('home.oldestFirst')}</p><div id="results"></div></main>${footer()}`;
  const ds = o.list.dreams.filter(d => placeIn(categories, d) === c && !d.own?.inbox);
  flow($('#results'), cards(ds, p), ds);
}

export async function viewShared(): Promise<void> {
  const s = await needSession();
  if (!s) return;
  let lists: SharedList[];
  try {
    lists = await api<SharedList[]>('GET', '/shared');
  } catch (e) {
    fatal((e as Error).message, navLinks(s));
    return;
  }
  if (location.hash !== '#shared') return;
  pageTitle(tx('shared.title'));
  app.innerHTML = `${top(navLinks(s, 'shared'))}<main class="wrap narrow"><h1>${h('shared.title')}</h1>${
    lists.length
      ? `<ul class="people">${lists
          .map(
            l =>
              `<li><a href="${href({ kind: 'list', id: l.id })}"><b>${h('home.titleOf', { name: l.name })}</b><small>${h('home.count', { n: l.count })}</small></a></li>`,
          )
          .join('')}</ul>`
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
