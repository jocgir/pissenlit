// A dream's photos on its page: a strip to swipe or to go through with its buttons, each one opened large with its credit;
// for its owner, the list where they are put in order, credited and removed. A photo is loaded once it is about to be seen.
// Several photos follow one another by themselves, turning as the tiles do (rotate.ts), until the reader takes over.
import type { Dream, Photo } from '../../shared/api.ts';
import { LIMITS } from '../../shared/dream.ts';
import { $, $$, busy, esc, oops, val } from './dom.ts';
import { keepTyped, typedOn } from './garden/extras.ts';
import { load as loadPhoto } from './gif.ts';
import { onClose } from './garden/open.ts';
import { inGarden } from './garden/source.ts';
import { h, tx } from './lang.ts';
import { free, moves, orderable, orderHint } from './order.ts';
import { slower } from './pace.ts';
import { offline, reducedMotion, roll, still } from './rotate.ts';
import { creditPhoto, dropPhoto, sortPhotos } from './store.ts';

const count = (i: number, n: number): string => `${i + 1} / ${n}`;
const credited = (p: Photo): boolean => !!(p.author || p.license || p.source);
/** « Photo : Ana Ruiz · CC BY 4.0 · Voir l'original » */
const credit = (p: Photo): string =>
  [
    p.author && h('photos.by', { author: p.author }),
    p.license && esc(p.license),
    p.source && `<a href="${esc(p.source)}" target="_blank" rel="noopener noreferrer">${h('photos.original')}</a>`,
  ]
    .filter(Boolean)
    .join(' · ');

/** What a strip tells: the photo now seen, that the reader is choosing one, and that it scrolls, from this photo to that one. */
type Told = { seen: (i: number) => void; hand?: () => void; moving?: (from: number, to: number) => void };
type Strip = { box: HTMLElement; at: () => number; go: (i: number, smooth?: boolean) => void };

/** Photos side by side, one seen at a time, from the one at `start`; `slide` draws one, `more` goes by the count. */
function strip(host: HTMLElement, photos: Photo[], start: number, slide: (p: Photo, i: number) => string, told: Told, more = ''): Strip {
  const n = photos.length;
  host.innerHTML = `<div class="strip" data-strip><ul>${photos.map((p, i) => `<li>${slide(p, i)}</li>`).join('')}</ul></div>${
    n > 1
      ? `<div class="row between steps-row"><button type="button" class="x" data-go="-1" aria-label="${h('photos.prev')}">‹</button><span class="row">${more}<span aria-live="polite" data-at></span></span><button type="button" class="x" data-go="1" aria-label="${h('photos.next')}">›</button></div>`
      : ''
  }`;
  const box = $('[data-strip]', host);
  let at = -1;
  const here = (i: number): void => {
    if (i === at) return;
    at = i;
    // Only the one seen takes the keyboard: Tab does not go through those out of sight.
    $$('li', box).forEach((li, x) => {
      li.inert = x !== i;
    });
    if (n > 1) {
      $('[data-at]', host).textContent = count(i, n);
      $<HTMLButtonElement>('[data-go="-1"]', host).disabled = i === 0;
      $<HTMLButtonElement>('[data-go="1"]', host).disabled = i === n - 1;
    }
    told.seen(i);
  };
  const go = (i: number, smooth = true): void => {
    const to = Math.max(0, Math.min(n - 1, i));
    box.scrollTo({ left: to * box.clientWidth, behavior: smooth && !reducedMotion().matches ? 'smooth' : 'instant' });
    // At once, for the buttons; the scroll then says the same.
    here(to);
  };
  /** The reader's choice, from the photo seen when it was made. */
  const by = (way: number): void => {
    const to = at + way;
    told.hand?.();
    go(to);
  };
  let settle: ReturnType<typeof setTimeout> | undefined;
  box.onscroll = () => {
    const x = box.scrollLeft / (box.clientWidth || 1);
    told.moving?.(Math.floor(x), Math.ceil(x));
    clearTimeout(settle);
    settle = setTimeout(() => {
      const i = Math.round(box.scrollLeft / (box.clientWidth || 1));
      if (i !== at) told.hand?.();
      here(i);
    }, 90);
  };
  for (const b of $$('[data-go]', host)) b.onclick = () => by(Number(b.dataset.go));
  // Large, from anywhere in the dialog: the focus starts on its « close » button.
  (host.closest('dialog') ?? host).onkeydown = e => {
    // Only touched, the photos leave the arrows to the dreams (trail.ts).
    if (n < 2 || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || 'pointed' in host.dataset) return;
    e.preventDefault();
    by(e.key === 'ArrowLeft' ? -1 : 1);
  };
  go(start, false);
  return { box, at: () => at, go };
}

/** How long each photo stays before the next one comes, at the « normal » pace. */
export const HOLD = 4000;
const hold = (): number => HOLD * slower();
/** How often the page looks at whether to go on. */
export const TICK = 250;
const PAUSE = '<path d="M8 5v14M16 5v14"/>',
  PLAY = '<path d="M8 5l11 7-11 7z" fill="currentColor"/>';

type Options = {
  /** While something else is going on in the page, the photos wait. */
  busy?: () => boolean;
  /** Whether a photo is still closed, or did not open: it is not turned to. */
  closed?: (p: Photo) => boolean;
  /** Drawn again for the same photos: from the one that was seen, and still if it was. */
  stay?: boolean;
};
/** Where each frame is: the photo seen, and whether they follow one another. */
const places = new WeakMap<HTMLElement, { id: string; on: boolean; paused: boolean }>();
/** Takes the photos of the page away at once. */
let empty: (() => void) | null = null;
// Their addresses are no longer good; neither what is shown nor what was loaded for later waits for that.
onClose(() => empty?.());

/** The photos of a dream's page, in `host`; a touch opens one large. */
export function gallery(host: HTMLElement, photos: Photo[], { busy: other, closed, stay }: Options = {}): void {
  const n = photos.length,
    was = stay ? places.get(host) : undefined,
    start = Math.max(
      0,
      photos.findIndex(p => p.id === was?.id),
    ),
    /** Those that can be drawn at once, and those that do not load. */
    good = new Set<number>(),
    failed = new Set<number>(),
    asked = new Set<number>();
  let on = was?.on ?? true,
    /** Stopped with its button, and not only because the reader picked a photo: what moves in a photo stops too. */
    paused = was?.paused ?? false,
    left = hold(),
    timer: ReturnType<typeof setTimeout> | undefined,
    turning: { from: number; to: number; imgs: HTMLImageElement[] } | null = null;
  const frame = (i: number): HTMLElement => $(`[data-open="${i}"]`, host);
  const images: HTMLImageElement[] = [];

  /** Asks for a photo, once. */
  const load = (i: number): void => {
    const img = images[i];
    if (!img || asked.has(i)) return;
    asked.add(i);
    loadPhoto(img, photos[i].url).then(
      () => {
        good.add(i);
        const mark = box.isConnected && $(`[data-show="${i}"]`, host);
        if (mark && !closed?.(photos[i])) mark.innerHTML = `<img src="${esc(photos[i].url)}" alt="">`;
      },
      () => {
        // Offline, it is not the photo's fault: it may be asked for again.
        if (offline()) asked.delete(i);
        else failed.add(i);
      },
    );
  };
  /** The one that comes after, going round: not one that does not load. */
  const nextOf = (i: number): number | undefined =>
    photos.map((_, x) => (i + x) % n).find((x, k) => k > 0 && !failed.has(x) && !closed?.(photos[x]));
  /** Ends the turn, over or not: each photo in its own place, and the next one seen. */
  const land = (): void => {
    // Drawn again meanwhile, the frame has other photos.
    if (!turning || !box.isConnected) return;
    const { from, to, imgs } = turning;
    turning = null;
    for (const img of imgs) for (const a of img.getAnimations()) a.cancel();
    frame(from).classList.remove('turning');
    frame(from).replaceChildren(imgs[0]);
    frame(to).replaceChildren(imgs[1]);
    go(to, false);
  };
  const say = (): void => {
    places.set(host, { id: photos[at()]?.id, on, paused });
    host.toggleAttribute('data-still', paused);
    const b = $('[data-play]', host);
    if (!b) return;
    // Nothing to stop where nothing moves by itself.
    b.hidden = still();
    b.setAttribute('aria-label', tx(on ? 'photos.pause' : 'photos.play'));
    b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${on ? PAUSE : PLAY}</svg>`;
    // A screen reader is not told of what comes by itself.
    $('[data-at]', host).setAttribute('aria-live', on && !still() ? 'off' : 'polite');
  };
  const hand = (): void => {
    land();
    on = false;
    say();
  };

  let at = (): number => start,
    go: Strip['go'] = () => {},
    box = host;
  const seen = (i: number): void => {
    left = hold();
    if (!images.length) images.push(...$$<HTMLImageElement>('[data-open] img', host));
    load(i);
    const next = nextOf(i);
    if (next !== undefined) load(next);
    $$('[data-show]', host).forEach((b, x) => {
      if (x === i) b.setAttribute('aria-current', 'true');
      else b.removeAttribute('aria-current');
    });
    $$('.credits p', host).forEach((p, x) => {
      p.classList.toggle('on', x === i);
    });
    places.set(host, { id: photos[i].id, on, paused });
  };
  const s = strip(
    host,
    photos,
    start,
    (_, i) =>
      `<button type="button" class="ph" data-open="${i}" aria-label="${h('photos.open', { n: i + 1, total: n })}"><img alt="" decoding="sync"></button>`,
    {
      seen,
      hand,
      moving: (a, b) => {
        // Only a finger or a wheel scrolls while a photo turns.
        land();
        left = hold();
        load(a);
        load(b);
      },
    },
    n > 1 ? '<button type="button" class="x play" data-play></button>' : '',
  );
  ({ at, go, box } = s);
  // On the whole strip: a photo that turns is put back in its place under the finger.
  box.onclick = () => large(photos, at(), paused);
  const leave = (): void => {
    clearTimeout(timer);
    turning = null;
    for (const img of [...images, ...$$<HTMLImageElement>('img', host)]) img.removeAttribute('src');
    host.replaceChildren();
    empty = null;
  };
  // The garden may also close behind the page of an ordinary dream, which keeps its photos.
  empty = host.closest('[data-garden]') ? leave : null;
  host.toggleAttribute('data-still', paused);
  if (n < 2) return;

  host.insertAdjacentHTML(
    'beforeend',
    `${photos.some(credited) ? `<div class="credits">${photos.map(p => `<p>${credit(p)}</p>`).join('')}</div>` : ''}<div class="marks" data-still>${photos
      .map((_, i) => `<button type="button" data-show="${i}" aria-label="${h('photos.show', { n: i + 1, total: n })}">${i + 1}</button>`)
      .join('')}</div>`,
  );
  for (const b of $$('[data-show]', host))
    b.onclick = () => {
      hand();
      go(Number(b.dataset.show));
    };
  $('[data-play]', host).onclick = () => {
    const play = !on;
    hand();
    on = play;
    paused = !play;
    // Asked for: it is seen to start.
    left = 2 * TICK;
    say();
  };
  box.onpointerdown = () => {
    land();
    left = hold();
  };
  seen(start);
  say();

  /** Whether the reader looks elsewhere, or has asked for less motion. A mouse that only rests on the photo stops nothing. */
  const waits = (): boolean => {
    const { top, bottom } = box.getBoundingClientRect();
    return (
      document.hidden ||
      still() ||
      offline() ||
      bottom <= 0 ||
      top >= innerHeight ||
      !!document.querySelector('dialog[open]') ||
      !!host.querySelector(':focus-visible:not([data-play])') ||
      !!other?.()
    );
  };
  let quiet = still();
  const step = (): void => {
    if (!box.isConnected) return;
    timer = setTimeout(step, TICK);
    if (still() !== quiet) {
      quiet = !quiet;
      say();
    }
    if (waits()) {
      land();
      left = hold();
      return;
    }
    if (!on || turning) return;
    // A faster pace chosen in another tab counts at once.
    left = Math.min(left, hold()) - TICK;
    const from = at(),
      to = nextOf(from);
    if (to === undefined) return;
    load(to);
    if ((left > 0 && !failed.has(from)) || !good.has(to)) return;
    turning = { from, to, imgs: [images[from], images[to]] };
    roll(frame(from), images[to], land);
  };
  timer = setTimeout(step, TICK);
}

/** The photos over the whole page, each with its credit. */
function large(photos: Photo[], start: number, paused: boolean): void {
  const g = document.createElement('dialog');
  g.className = 'viewer';
  g.toggleAttribute('data-still', paused);
  g.setAttribute('aria-label', tx('photos.large'));
  g.innerHTML = `<button type="button" class="x close" aria-label="${h('photos.close')}">×</button><div></div><p class="credit"></p>`;
  document.body.append(g);
  g.onclose = () => g.remove();
  $('.close', g).onclick = () => g.close();
  addEventListener('hashchange', () => g.close(), { once: true });
  // Before the strip, which measures itself.
  g.showModal();
  strip($('div', g), photos, start, (p, i) => `<img src="${esc(p.url)}" alt="" decoding="async" ${i === start ? '' : 'loading="lazy"'}>`, {
    seen: i => {
      $('.credit', g).innerHTML = credit(photos[i]);
    },
  });
}

/** What each list to arrange shows now: the same again is not drawn again, so what was just dropped does not blink. */
const arranged = new WeakMap<HTMLElement, string>();
/** One order is saved after another. */
let saving: Promise<void> = Promise.resolve();
/** What puts my photos in order, by drag and drop (order.ts), and credits or removes them. Nothing without a photo. */
export function arrange(host: HTMLElement, d: Dream, photos: Photo[], changed: (d: Dream) => void): void {
  const now = JSON.stringify(photos);
  if (arranged.get(host) === now) return;
  arranged.set(host, now);
  host.innerHTML = photos.length
    ? `<summary>${h('photos.arrange')}</summary><p class="hint">${h('photos.hint', { max: LIMITS.photos })}${photos.length > 1 ? ` ${orderHint()}` : ''}</p><ol data-still ${photos.length > 1 ? 'data-order' : ''}>${photos
        .map(
          p =>
            `<li data-photo="${esc(p.id)}"><div class="ph"><img src="${esc(p.url)}" alt="" decoding="async" loading="lazy" draggable="false"><span class="tag">${h('photos.main')}</span></div>${
              photos.length > 1
                ? moves(
                    [
                      { what: 'main', label: '⇤' },
                      { what: 'up', label: '←' },
                      { what: 'down', label: '→' },
                    ].map(b => ({ ...b, id: p.id, says: '', off: false })),
                  )
                : ''
            }<div class="row"><button type="button" class="chip" data-do="credit">${credited(p) ? '✓ ' : ''}${h('photos.credit')}</button><button type="button" class="x" data-do="remove">×</button></div></li>`,
        )
        .join('')}</ol>`
    : '';
  host.hidden = !photos.length;
  const list = $('ol', host);
  if (!list) return;
  const items = (): HTMLElement[] => $$('li', list),
    by = new Map(photos.map(p => [p.id, p])),
    inOrder = (): Photo[] => items().map(li => by.get(li.dataset.photo!)!);
  /** What each button says and can do, by the place its photo has now. */
  const number = (): void => {
    const all = items();
    all.forEach((li, i) => {
      const says = {
        main: tx('photos.mainOf', { n: i + 1 }),
        up: tx('photos.earlier', { n: i + 1 }),
        down: tx('photos.later', { n: i + 1 }),
        credit: tx('photos.creditOf', { n: i + 1 }),
        remove: tx('photos.remove', { n: i + 1 }),
      };
      for (const b of $$<HTMLButtonElement>('[data-do]', li)) {
        const what = b.dataset.do as keyof typeof says;
        b.setAttribute('aria-label', says[what]);
        b.disabled = what === 'down' ? i === all.length - 1 : (what === 'main' || what === 'up') && !i;
      }
    });
  };
  number();
  let asked = 0,
    kept: Dream | null = null;
  /** Saves the order on screen; refused, the last one saved comes back. */
  const save = (): void => {
    const n = ++asked,
      order = inOrder();
    number();
    arranged.set(host, JSON.stringify(order));
    saving = saving
      .then(async () => {
        // A later one says it all.
        if (n !== asked) return;
        let why: unknown;
        try {
          kept = await sortPhotos(
            d.id,
            order.map(p => p.id),
          );
        } catch (e) {
          why = e;
        }
        await free();
        if (n !== asked) return;
        if (why) oops(why);
        // Drawn again meanwhile, it shows what is saved.
        if (why && !list.isConnected) return;
        if (kept) changed(kept);
        else arrange(host, d, photos, changed);
      })
      .catch(oops);
  };
  orderable(list, save);
  for (const b of $$<HTMLButtonElement>('[data-do]', list)) {
    const li = b.closest('li')!,
      p = by.get(li.dataset.photo!)!;
    b.onclick = () => {
      const all = items(),
        i = all.indexOf(li);
      if (b.dataset.do === 'credit') askCredit(d, p, i + 1, changed);
      else if (b.dataset.do === 'remove') {
        if (confirm(tx('photos.removeAsk')))
          void busy(b, async () => {
            await saving;
            changed(await dropPhoto(d.id, p.id));
            ($('[data-do]:not(:disabled)', host) ?? $('#photo'))?.focus();
          });
      } else {
        if (b.dataset.do === 'main') all[0].before(li);
        else if (b.dataset.do === 'up') all[i - 1].before(li);
        else all[i + 1].after(li);
        save();
        // The focus follows the photo, on a button that still does something.
        [b, ...$$<HTMLButtonElement>('.moves button', li)].find(x => !x.disabled)?.focus();
      }
    };
  }
}

function askCredit(d: Dream, p: Photo, n: number, changed: (d: Dream) => void): void {
  const g = document.createElement('dialog');
  const field = (id: string, label: string, v: string | null, max: number, more = ''): string =>
    `<label class="f" for="${id}">${label}</label><input type="text" id="${id}" maxlength="${max}" value="${esc(v)}" ${more}>`;
  const typed = typedOn(d),
    kept = typed.cPhoto === p.id;
  if (kept) p = { ...p, author: String(typed.cAuthor), license: String(typed.cLicense), source: String(typed.cSource) };
  g.innerHTML = `<form ${inGarden(d) ? 'autocomplete="off" spellcheck="false"' : ''}><h2>${h('photos.creditOf', { n })}</h2><p class="hint">${h('photos.creditHint')}</p>
  ${field('cAuthor', h('photos.author'), p.author, LIMITS.credit)}${field('cLicense', h('photos.license'), p.license, LIMITS.credit, 'placeholder="CC BY 4.0"')}${field('cSource', h('photos.source'), p.source, LIMITS.url, 'inputmode="url" placeholder="https://"')}
  <div class="row mt"><button class="btn">${h('common.save')}</button><button type="button" class="btn ghost" data-no>${h('common.cancel')}</button></div></form>`;
  document.body.append(g);
  g.oninput = () => keepTyped(d, { cPhoto: p.id, cAuthor: val('#cAuthor'), cLicense: val('#cLicense'), cSource: val('#cSource') });
  g.onclose = () => {
    keepTyped(d, { cPhoto: '', cAuthor: '', cLicense: '', cSource: '' });
    g.remove();
  };
  $('[data-no]', g).onclick = () => g.close();
  addEventListener('hashchange', () => g.close(), { once: true });
  $<HTMLFormElement>('form', g).onsubmit = e => {
    e.preventDefault();
    void busy($<HTMLButtonElement>('.btn', g), async () => {
      const x = await creditPhoto(d.id, p.id, { author: val('#cAuthor'), license: val('#cLicense'), source: val('#cSource') });
      g.close();
      changed(x);
    });
  };
  g.showModal();
}
