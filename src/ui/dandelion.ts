// The dandelion of a list: one seed per dream, those come true flying away; and the seeds that cross the page when one does.
import type { Dream } from '../../shared/api.ts';
import { esc } from './dom.ts';
import { h } from './lang.ts';
import { reducedMotion } from './rotate.ts';

/** More seeds than this would only be a blur: the oldest dreams have theirs, the list has them all. */
const MOST = 60;
const parachute = (): string =>
  Array.from({ length: 9 }, (_, i) => {
    const a = ((-72 + i * 18) * Math.PI) / 180,
      x = (Math.sin(a) * 25).toFixed(1),
      y = (-Math.cos(a) * 25).toFixed(1);
    return `<path d="M0 0L${x} ${y}"/><circle cx="${x}" cy="${y}" r="2" fill="currentColor"/>`;
  }).join('');
type Seed = { title: string; href: string } | null;
function seed(s: Seed, gone: boolean, x: number, y: number, turn: number, len: number): string {
  const drawing = `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${turn.toFixed(1)})" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"><circle cy="-14" r="27" fill="transparent" stroke="none"/>${parachute()}<path d="M0 0V${len}"/><path d="M0 ${len - 2}v9" stroke="#c98a3a" stroke-width="5"/></g>`,
    cls = 'seed' + (gone ? ' gone' : '');
  return s
    ? `<a class="${cls}" href="${esc(s.href)}" data-title="${esc(s.title)}" aria-label="${esc(s.title)}">${drawing}</a>`
    : `<g class="${cls}">${drawing}</g>`;
}
function draw(todo: Seed[], gone: Seed[]): string {
  const cx = 175,
    cy = 165,
    n = todo.length;
  return `<svg viewBox="0 0 560 390" role="group" aria-label="${h('layout.dandelion')}">
  <circle cx="${cx}" cy="${cy}" r="150" fill="#1d6350"/>
  <path d="M${cx} ${cy}C182 250 170 320 186 400" stroke="#8fc45a" stroke-width="10" fill="none"/>
  <path d="M186 392C130 384 92 350 70 318C116 316 134 336 142 330C160 340 180 360 186 392ZM186 392C226 380 262 346 300 340C296 360 270 362 268 372C240 392 210 396 186 392Z" fill="#5fa04a"/>
  ${todo
    .map((s, i) => {
      const a = n > 1 ? -160 + (i * 320) / (n - 1) : 0,
        r = i % 2 ? 72 : 112,
        t = (a * Math.PI) / 180;
      return seed(s, false, cx + Math.sin(t) * r, cy - Math.cos(t) * r, a, r - 20);
    })
    .join('')}
  <circle cx="${cx}" cy="${cy}" r="17" fill="#d9a441"/><circle cx="${cx - 5}" cy="${cy - 5}" r="8" fill="#f2c76a"/>
  ${gone.map((s, i) => seed(s, true, 385 + (i % 3) * 66, 90 + ((i * 83) % 210), 24 + ((i * 9) % 30), 44)).join('')}</svg>`;
}
export function dandelion(dreams: Dream[], href: (id: string) => string): string {
  const of = (done: boolean, most: number): Seed[] =>
    dreams
      .filter(d => (d.status === 'done') === done)
      .slice(0, most)
      .map(d => ({ title: d.title, href: href(d.id) }));
  return draw(of(false, MOST), of(true, 9));
}
/** The welcome page's: the same flower, with nothing to open. */
export const welcomeDandelion = (): string => draw(Array(15).fill(null), Array(4).fill(null));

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
