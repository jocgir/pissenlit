// The dandelion of a list: one seed per dream, those come true flying away, and one grown back for each to do again; and the seeds that cross the page when one does.
import type { Dream } from '../../shared/api.ts';
import { toCome, whenAt } from '../../shared/dream.ts';
import { $, esc } from './dom.ts';
import { h, tx } from './lang.ts';
import { reducedMotion } from './rotate.ts';

/** More seeds than this would only be a blur: those grown back and the oldest dreams have theirs, the list has them all. */
const MOST = 60;
const parachute = (): string =>
  Array.from({ length: 9 }, (_, i) => {
    const a = ((-72 + i * 18) * Math.PI) / 180,
      x = (Math.sin(a) * 25).toFixed(1),
      y = (-Math.cos(a) * 25).toFixed(1);
    return `<path d="M0 0L${x} ${y}"/><circle cx="${x}" cy="${y}" r="2" fill="currentColor"/>`;
  }).join('');
const LEAVES =
  '<path d="M186 392C130 384 92 350 70 318C116 316 134 336 142 330C160 340 180 360 186 392ZM186 392C226 380 262 346 300 340C296 360 270 362 268 372C240 392 210 396 186 392Z" fill="#5fa04a"/>';
/** `back`: grown back, for a dream that came true and is wished for again. Without `link`: one that opens nothing. */
interface Seed {
  back: boolean;
  link?: { name: string; href: string };
}
/** How large the head of one that grew back is: its size says it too, not its colour alone. */
const YOUNG = 0.72;
function seed({ back, link }: Seed, gone: boolean, x: number, y: number, turn: number, len: number): string {
  const drawing = `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn.toFixed(1)})${back ? ` scale(${YOUNG})` : ''}" stroke="currentColor" stroke-width="${back ? 2.5 : 1.8}" stroke-linecap="round" fill="none"><circle cy="-14" r="${back ? 27 / YOUNG : 27}" fill="transparent" stroke="none"/>${parachute()}<path d="M0 0V${len.toFixed(1)}"/><path d="M0 ${(len - 2).toFixed(1)}v9" stroke="#c98a3a" stroke-width="5"/></g>`,
    cls = 'seed' + (gone ? ' gone' : back ? ' back' : '');
  return link
    ? `<a class="${cls}" href="${esc(link.href)}" data-title="${esc(link.name)}" aria-label="${esc(link.name)}">${drawing}</a>`
    : `<g class="${cls}">${drawing}</g>`;
}
/** `tall`: for a phone, the seeds gone under the flower instead of beside it, so that all are large enough for a finger. */
function draw(todo: Seed[], gone: Seed[], tall = false): string {
  const cx = 175,
    cy = 165,
    n = todo.length,
    height = tall ? 340 + Math.max(1, Math.ceil(gone.length / 4)) * 82 : 390,
    place = (i: number): [number, number] =>
      tall ? [[45, 112, 243, 310][i % 4], 375 + Math.floor(i / 4) * 82] : [385 + (i % 3) * 66, 90 + ((i * 83) % 210)];
  return `<svg viewBox="0 0 ${tall ? 350 : 560} ${height}" role="group" aria-label="${h('layout.dandelion')}">
  <circle cx="${cx}" cy="${cy}" r="150" fill="#1d6350"/>
  <path d="M${cx} ${cy}C182 250 170 320 ${tall ? 178 : 186} ${height + 10}" stroke="#8fc45a" stroke-width="10" fill="none"/>
  ${tall ? '' : LEAVES}
  ${todo
    .map((s, i) => {
      const a = n > 1 ? -160 + (i * 320) / (n - 1) : 0,
        r = i % 2 ? 72 : 112,
        t = (a * Math.PI) / 180;
      return seed(s, false, cx + Math.sin(t) * r, cy - Math.cos(t) * r, a, (r - 20) / (s.back ? YOUNG : 1));
    })
    .join('')}
  <circle cx="${cx}" cy="${cy}" r="17" fill="#d9a441"/><circle cx="${cx - 5}" cy="${cy - 5}" r="8" fill="#f2c76a"/>
  ${gone.map((s, i) => seed(s, true, ...place(i), tall ? 12 : 24 + ((i * 9) % 30), 44)).join('')}</svg>`;
}
type Href = (id: string) => string;
/** It came true, whether or not it is wished for again. */
const flown = (d: Dream): boolean => d.status === 'done';
/** And it is: its seed grew back. */
const regrown = (d: Dream): boolean => flown(d) && toCome(d);
/** How many seeds wait, have flown away, and grew back: a dream to do again is among the three. */
export const countSeeds = (dreams: Dream[]): { waiting: number; gone: number; back: number } => ({
  waiting: dreams.filter(toCome).length,
  gone: dreams.filter(flown).length,
  back: dreams.filter(regrown).length,
});
/** The dreams' seeds: those that wait, and the latest gone. One to do again has both, named apart. */
const seeds = (dreams: Dream[], href: Href): [Seed[], Seed[]] => {
  const last = (d: Dream): string => whenAt(d.times[0]?.on ?? ''),
    of = (ds: Dream[], most: number, gone: boolean): Seed[] =>
      ds.slice(0, most).map(d => {
        const both = regrown(d);
        return {
          back: both && !gone,
          link: { name: both ? tx(gone ? 'seed.flown' : 'seed.back', { title: d.title }) : d.title, href: href(d.id) },
        };
      });
  const waiting = dreams.filter(toCome),
    kept = new Set([...waiting.filter(regrown), ...waiting.filter(d => !regrown(d))].slice(0, MOST));
  return [
    of(
      waiting.filter(d => kept.has(d)),
      MOST,
      false,
    ),
    of(
      dreams.filter(flown).sort((a, b) => (last(a) < last(b) ? 1 : last(a) > last(b) ? -1 : 0)),
      9,
      true,
    ),
  ];
};
export const dandelion = (dreams: Dream[], href: Href): string => draw(...seeds(dreams, href));
/** The same one, small, for a phone: a button, as its seeds are too small to touch, which opens it large. */
export function smallDandelion(dreams: Dream[]): string {
  const [todo, gone] = seeds(dreams, () => '').map(l => l.map(({ back }) => ({ back })));
  return `<button type="button" class="small-flower" aria-haspopup="dialog" aria-label="${h('layout.dandelion')}">${draw(todo, gone).replace(/ role="group" aria-label="[^"]*"/, ' aria-hidden="true"')}</button>`;
}
/** Says in `out` the dream of the seed pointed at, or with the keyboard focus. */
export function nameSeeds(flower: HTMLElement, out: HTMLElement): void {
  const say = (e: Event): void => {
    const s = (e.target as Element).closest<SVGElement>('.seed');
    if (s) out.textContent = s.dataset.title ?? '';
  };
  flower.addEventListener('pointerover', say);
  flower.addEventListener('focusin', say);
}
/** The dandelion, large, over the page; a seed opens its dream. */
export function openDandelion(dreams: Dream[], href: Href): void {
  const g = document.createElement('dialog'),
    close = (): void => g.close();
  g.className = 'flower';
  g.setAttribute('aria-label', tx('layout.dandelion'));
  g.innerHTML = `<div class="row"><p class="tip">${h('home.touch')}</p><button type="button" class="x" aria-label="${h('photos.close')}">×</button></div>${draw(...seeds(dreams, href), true)}`;
  document.body.append(g);
  nameSeeds(g, $('.tip', g));
  addEventListener('hashchange', close);
  g.onclose = () => {
    removeEventListener('hashchange', close);
    g.remove();
  };
  g.onclick = e => {
    if (e.target === g || (e.target as Element).closest('.x')) close();
  };
  g.showModal();
}
/** The welcome page's: the same flower, with nothing to open. */
export const welcomeDandelion = (): string => draw(Array(15).fill({ back: false }), Array(4).fill({ back: false }));

/** A dream comes true: seeds cross the page. Nothing with « reduce motion ». */
export function fly(): void {
  if (reducedMotion().matches) return;
  const sky = document.createElement('div');
  sky.id = 'fly';
  sky.setAttribute('aria-hidden', 'true');
  document.body.append(sky);
  let left = 16;
  for (let i = 0; i < 16; i++) {
    sky.insertAdjacentHTML(
      'beforeend',
      `<svg viewBox="-30 -30 60 96" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">${parachute()}<path d="M0 0V50"/><path d="M0 48v10" stroke="#c98a3a" stroke-width="5"/></svg>`,
    );
    const s = sky.lastElementChild!,
      x = Math.random() * innerWidth * 0.5,
      y = innerHeight * (0.55 + Math.random() * 0.5);
    s.animate(
      [
        { transform: `translate(${x}px,${y}px) rotate(0deg)`, opacity: 0 },
        { opacity: 1, offset: 0.12 },
        { opacity: 1, offset: 0.75 },
        {
          transform: `translate(${x + innerWidth * (0.35 + Math.random() * 0.5)}px,${-140 - Math.random() * 200}px) rotate(${30 + Math.random() * 50}deg)`,
          opacity: 0,
        },
      ],
      { duration: 2600 + Math.random() * 1700, delay: i * 70, easing: 'ease-in', fill: 'both' },
    ).onfinish = () => {
      if (!--left) sky.remove();
    };
  }
}
