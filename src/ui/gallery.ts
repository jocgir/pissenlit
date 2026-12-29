// A dream's photos on its page: a strip to swipe or to go through with its buttons, each one opened large with its credit;
// for its owner, the list where they are put in order, credited and removed. A photo is loaded once it is about to be seen.
import type { Dream, Photo } from '../../shared/api.ts';
import { LIMITS } from '../../shared/dream.ts';
import { $, $$, busy, esc, val } from './dom.ts';
import { keepTyped, typedOn } from './garden/extras.ts';
import { inGarden } from './garden/source.ts';
import { h, tx } from './lang.ts';
import { reducedMotion } from './rotate.ts';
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

/** Photos side by side, one seen at a time, from the one at `start`; `slide` draws one, `seen` is told which is there. */
function strip(host: HTMLElement, photos: Photo[], start: number, slide: (p: Photo, i: number) => string, seen: (i: number) => void): void {
  const n = photos.length;
  host.innerHTML = `<div class="strip" data-strip><ul>${photos.map((p, i) => `<li>${slide(p, i)}</li>`).join('')}</ul></div>${
    n > 1
      ? `<div class="row between steps-row"><button type="button" class="x" data-go="-1" aria-label="${h('photos.prev')}">‹</button><span aria-live="polite" data-at></span><button type="button" class="x" data-go="1" aria-label="${h('photos.next')}">›</button></div>`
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
    seen(i);
  };
  const go = (i: number, smooth = true): void => {
    const to = Math.max(0, Math.min(n - 1, i));
    box.scrollTo({ left: to * box.clientWidth, behavior: smooth && !reducedMotion().matches ? 'smooth' : 'instant' });
    // At once, for the buttons; the scroll then says the same.
    here(to);
  };
  let settle: ReturnType<typeof setTimeout> | undefined;
  box.onscroll = () => {
    clearTimeout(settle);
    settle = setTimeout(() => here(Math.round(box.scrollLeft / (box.clientWidth || 1))), 90);
  };
  for (const b of $$('[data-go]', host)) b.onclick = () => go(at + Number(b.dataset.go));
  // Large, from anywhere in the dialog: the focus starts on its « close » button.
  (host.closest('dialog') ?? host).onkeydown = e => {
    if (n < 2 || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
    e.preventDefault();
    go(at + (e.key === 'ArrowLeft' ? -1 : 1));
  };
  go(start, false);
}

/** The photos of a dream's page, in `host`; a touch opens one large. */
export function gallery(host: HTMLElement, photos: Photo[]): void {
  const n = photos.length;
  strip(
    host,
    photos,
    0,
    (p, i) =>
      `<button type="button" class="ph" data-open="${i}" aria-label="${h('photos.open', { n: i + 1, total: n })}"><img src="${esc(p.url)}" alt="" decoding="async" ${i ? 'loading="lazy"' : ''}></button>`,
    () => {},
  );
  for (const b of $$('[data-open]', host)) b.onclick = () => large(photos, Number(b.dataset.open));
}

/** The photos over the whole page, each with its credit. */
function large(photos: Photo[], start: number): void {
  const g = document.createElement('dialog');
  g.className = 'viewer';
  g.setAttribute('aria-label', tx('photos.large'));
  g.innerHTML = `<button type="button" class="x close" aria-label="${h('photos.close')}">×</button><div></div><p class="credit"></p>`;
  document.body.append(g);
  g.onclose = () => g.remove();
  $('.close', g).onclick = () => g.close();
  addEventListener('hashchange', () => g.close(), { once: true });
  // Before the strip, which measures itself.
  g.showModal();
  strip(
    $('div', g),
    photos,
    start,
    (p, i) => `<img src="${esc(p.url)}" alt="" decoding="async" ${i === start ? '' : 'loading="lazy"'}>`,
    i => {
      $('.credit', g).innerHTML = credit(photos[i]);
    },
  );
}

/** What puts my photos in order: every button is for a finger as well as the keyboard. Nothing without a photo. */
export function arrange(host: HTMLElement, d: Dream, photos: Photo[], changed: (d: Dream) => void): void {
  host.innerHTML = photos.length
    ? `<summary>${h('photos.arrange')}</summary><p class="hint">${h('photos.hint', { max: LIMITS.photos })}</p><ol>${photos
        .map(
          (p, i) =>
            `<li><div class="ph"><img src="${esc(p.url)}" alt="" decoding="async" loading="lazy"></div><div>${
              i
                ? `<button type="button" class="chip" data-do="main" data-i="${i}">${h('photos.makeMain')}</button>`
                : `<span class="tag">${h('photos.main')}</span>`
            }<div class="row"><button type="button" class="x" data-do="up" data-i="${i}" ${i ? '' : 'disabled'} aria-label="${h('photos.earlier', { n: i + 1 })}">↑</button><button type="button" class="x" data-do="down" data-i="${i}" ${i < photos.length - 1 ? '' : 'disabled'} aria-label="${h('photos.later', { n: i + 1 })}">↓</button><button type="button" class="chip" data-do="credit" data-i="${i}" aria-label="${h('photos.creditOf', { n: i + 1 })}">${credited(p) ? '✓ ' : ''}${h('photos.credit')}</button><button type="button" class="x" data-do="remove" data-i="${i}" aria-label="${h('photos.remove', { n: i + 1 })}">×</button></div></div></li>`,
        )
        .join('')}</ol>`
    : '';
  host.hidden = !photos.length;
  const ids = photos.map(p => p.id);
  /** The focus follows the photo moved, on a button that still does something. */
  const moved = async (from: number, to: number, what: string): Promise<void> => {
    const order = ids.filter((_, i) => i !== from);
    order.splice(to, 0, ids[from]);
    changed(await sortPhotos(d.id, order));
    const at = (w: string) => $<HTMLButtonElement>(`[data-do="${w}"][data-i="${to}"]`, host);
    [at(what), at('down'), at('up')].find(b => b && !b.disabled)?.focus();
  };
  for (const b of $$<HTMLButtonElement>('[data-do]', host)) {
    const i = Number(b.dataset.i),
      p = photos[i];
    b.onclick = () => {
      if (b.dataset.do === 'credit') askCredit(d, p, i + 1, changed);
      else if (b.dataset.do !== 'remove' || confirm(tx('photos.removeAsk')))
        void busy(b, async () => {
          if (b.dataset.do === 'remove') {
            changed(await dropPhoto(d.id, p.id));
            ($('[data-do]:not(:disabled)', host) ?? $('#photo'))?.focus();
          } else await moved(i, b.dataset.do === 'main' ? 0 : i + (b.dataset.do === 'up' ? -1 : 1), b.dataset.do!);
        });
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
