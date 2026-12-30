// A small picture for each answer to « how likely is it? »: four themes of five levels (shared/dream.ts). Each is a tile of its
// own colours, like the categories' pictures, so that it reads as well on a light page as on a dark one; and each has its own
// shape: none is told from another by its colour alone.
import type { Odds, OddsTheme, Level } from '../../shared/dream.ts';

const NAVY = '#17344f',
  GREEN = '#2f7d4f',
  LEAF = '#7cb567',
  YELLOW = '#ffcb1f',
  CORAL = '#ff6b4a',
  CREAM = '#fff6dc';
const path = (d: string, fill: string, more = ''): string => `<path d="${d}" fill="${fill}" ${more}/>`;
const line = (d: string, color: string, width = 3): string =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const dot = (x: number, y: number, r: number, fill: string): string => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
/** `n` strokes around a point, from `a` to `b` away. */
const rays = (x: number, y: number, n: number, a: number, b: number, color: string, width: number): string =>
  line(
    Array.from({ length: n }, (_, i) => {
      const t = (i * 2 * Math.PI) / n,
        at = (r: number): string => `${+(x + r * Math.sin(t)).toFixed(1)} ${+(y - r * Math.cos(t)).toFixed(1)}`;
      return `M${at(a)}L${at(b)}`;
    }).join(''),
    color,
    width,
  );
const ground = (c: string, y = 39): string => path(`M0 ${y}Q24 ${y - 5} 48 ${y}V48H0Z`, c);
const cloud = (x: number, y: number, s: number, c: string): string =>
  `<path transform="translate(${x} ${y}) scale(${s})" d="M-12 8a7 7 0 0 1 0-14a10 10 0 0 1 19-3a8.5 8.5 0 0 1 5 17Z" fill="${c}"/>`;
const person = (x: number, c: string): string => dot(x, 17, 6, c) + path(`M${x - 9} 40V34a9 9 0 0 1 18 0V40Z`, c);

/** By theme, then by level: the tile's colour, and what is drawn on it (48 × 48). */
const PICTURES: Record<OddsTheme, Record<Level, [string, string]>> = {
  plain: {
    // The flag at the end of the race.
    1: [
      '#8fd4ee',
      ground(GREEN) +
        path('M15 9H39V27H15Z', '#fff') +
        path('M15 9h8v6h8v-6h8v6h-8v6h8v6h-8v-6h-8v6h-8v-6h8v-6h-8Z', NAVY) +
        line('M14 8V41', NAVY, 3.5),
    ],
    // A star just above an open hand.
    2: [
      '#5a4fc0',
      path('M24 3l3.3 6.9 7.6 1-5.5 5.3 1.3 7.5L24 20.1l-6.7 3.6 1.3-7.5-5.5-5.3 7.6-1Z', YELLOW) +
        line('M17 38V29M22.5 38V27M28 38V28M33 38V31', '#ffd9b8', 4.6) +
        path('M14.7 35H35.3V41Q35 48 30 48H20Q17 48 14 44L8 37.5Q7 34.5 10 34.5Q12 34.5 14.7 37.5Z', '#ffd9b8'),
    ],
    // An open road.
    3: [
      '#ffd9a0',
      dot(24, 17, 8, CORAL) +
        path('M0 23Q24 17 48 23V48H0Z', LEAF) +
        path('M22.5 21H25.5L40 48H8Z', NAVY) +
        line('M24 25V28M24 33V37M24 42V48', '#fff', 2.5),
    ],
    // A clover with four leaves.
    4: [
      '#fdf0c8',
      line('M24 24Q26 36 33 43', GREEN, 3.5) +
        [0, 90, 180, 270]
          .map(
            a =>
              `<path transform="rotate(${a} 24 22)" d="M24 22C12 17 14 4 20.5 5Q23.5 5.5 24 9Q24.5 5.5 27.5 5C34 4 36 17 24 22Z" fill="${GREEN}"/>`,
          )
          .join('') +
        rays(24, 22, 4, 3, 9, LEAF, 1.8),
    ],
    // A rocket.
    5: [
      '#1d2350',
      dot(8, 12, 1.6, '#fff') +
        dot(39, 36, 1.6, '#fff') +
        dot(12, 27, 1.2, '#fff') +
        `<g transform="rotate(40 24 24)">${
          path('M24 3Q33 12 32 30H16Q15 12 24 3Z', '#fff') +
          path('M24 3Q29.5 8.5 31.2 15H16.8Q18.5 8.5 24 3Z', CORAL) +
          path('M16 21L9 34L16 31ZM32 21L39 34L32 31Z', CORAL) +
          dot(24, 20.5, 3.6, '#2f7f93') +
          path('M18.5 31.5H29.5Q29 40 24 46Q19 40 18.5 31.5Z', YELLOW)
        }</g>`,
    ],
  },
  dandelion: {
    // The whole white globe, and a first seed that leaves.
    1: [
      '#2b7a8c',
      line('M20 24Q21 36 19 48', LEAF, 3.2) +
        rays(20, 20, 14, 4, 13, '#fff', 1.7) +
        Array.from({ length: 14 }, (_, i) => {
          const t = (i * Math.PI) / 7;
          return dot(+(20 + 14 * Math.sin(t)).toFixed(1), +(20 - 14 * Math.cos(t)).toFixed(1), 2.1, '#fff');
        }).join('') +
        dot(20, 20, 4, '#e2b97a') +
        line('M42 13L38.5 19.5M42 13L38 11M42 13L42.5 8.5M42 13L46 12', '#fff', 1.9),
    ],
    // In flower.
    2: [
      '#8fd4ee',
      line('M24 24V48', GREEN, 3.5) +
        path('M24 44Q12 43 7 34Q18 33 24 44ZM24 46Q36 44 41 36Q30 35 24 46Z', GREEN) +
        rays(24, 19, 16, 5, 14, YELLOW, 4.2) +
        dot(24, 19, 8, '#ffb000'),
    ],
    // In bud: closed, a yellow tip.
    3: [
      '#fde2c4',
      line('M24 28V48', GREEN, 3.5) +
        path('M18 16L19 7L22 11L24 5L26 11L29 7L30 16Z', '#ffb000') +
        path('M24 34C13 34 13 21 18 12Q21 16 24 12Q27 16 30 12C35 21 35 34 24 34Z', GREEN) +
        line('M24 17V29M19.5 19Q18.5 24 20 28M28.5 19Q29.5 24 28 28', LEAF, 1.8),
    ],
    // A shoot, just out of the ground.
    4: [
      '#d5efe0',
      line('M24 38V25', GREEN, 3.5) +
        path('M24 27C12 28 8 21 8 14C18 13 24 18 24 27Z', GREEN) +
        path('M24 25C24 17 30 12 40 13C40 21 34 26 24 25Z', LEAF) +
        path('M0 37Q24 31 48 37V48H0Z', '#7a4a26'),
    ],
    // One seed alone, in the wind.
    5: [
      '#5a4fc0',
      line('M4 35H15Q20 35 19 31M5 42H26Q31 42 30 38M3 28H9', '#b9b2f0', 2.4) +
        `<g transform="rotate(28 28 20)">${
          line('M28 19V35', '#fff', 2) + line('M28 19L15 10M28 19L20.5 6.5M28 19V5M28 19L35.5 6.5M28 19L41 10', '#fff', 2.2)
        }<ellipse cx="28" cy="36.5" rx="2.6" ry="4.6" fill="#e2b97a"/></g>`,
    ],
  },
  weather: {
    1: ['#6cc5ea', rays(24, 24, 10, 15.5, 20.5, YELLOW, 4) + dot(24, 24, 11.5, YELLOW)],
    // The sun comes out from behind a cloud.
    2: ['#6cc5ea', rays(19, 19, 10, 12, 16, YELLOW, 3.4) + dot(19, 19, 9, YELLOW) + cloud(29, 33, 0.85, '#fff')],
    3: ['#a9bccb', cloud(32, 17, 0.7, '#e9f0f5') + cloud(23, 30, 1.25, '#fff')],
    // A cloud and its lightning.
    4: ['#56687e', cloud(24, 18, 1.25, '#dbe4ec') + path('M27 23L16 36H23L20 46L33 32H26L30 23Z', YELLOW)],
    // The whirlwind.
    5: [
      '#28324a',
      line('M9 9H39', '#fff', 4.6) +
        line('M12 16.5H36', '#cdd9e6', 4.6) +
        line('M17 24H34', '#fff', 4.6) +
        line('M20 31.5H30', '#cdd9e6', 4.6) +
        line('M21 39H25', '#fff', 4.6) +
        line('M7 27L4 33M41 30L38 36M10 38L7 44M36 41L34 45', '#6cc5ea', 2.6),
    ],
  },
  needs: {
    // A switch, on.
    1: [
      '#d5efe0',
      `<rect x="4" y="13" width="40" height="22" rx="11" fill="${GREEN}"/>` +
        dot(33, 24, 8, '#fff') +
        line('M11 24L14.5 27.5L20 20.5', '#fff', 3),
    ],
    // An hourglass.
    2: [
      '#fde2c4',
      path('M13 9H35C35 18 28 20 28 24S35 30 35 39H13C13 30 20 28 20 24S13 18 13 9Z', '#fff') +
        path('M16 14.5H32C30 19 25.5 20 25 24H23C22.5 20 18 19 16 14.5ZM15 39C16 33 21 32 24 29C27 32 32 33 33 39Z', '#f08a24') +
        line('M11 7.5H37M11 40.5H37', NAVY, 4),
    ],
    // A piggy bank, and a coin.
    3: [
      '#8fd4ee',
      dot(24, 8, 5, YELLOW) +
        dot(24, 8, 2.2, '#e09a00') +
        path('M14 36H20V43H14ZM29 36H35V43H29Z', '#d9527a') +
        `<ellipse cx="24" cy="28" rx="16" ry="12" fill="#ff86a6"/>` +
        path('M31 14L39 13L38 22ZM37 23H45V33H37Z', '#ff86a6') +
        line('M20 18.5H28', '#8c2347', 2.8) +
        dot(34, 25, 1.9, '#5a1530') +
        line('M8 27Q3 27 4 22', '#d9527a', 2.6),
    ],
    // Two people.
    4: ['#fdf0c8', person(33, CORAL) + `<g stroke="#fdf0c8" stroke-width="2.5">${person(17, NAVY)}</g>`],
    // A die.
    5: [
      '#ff6b4a',
      `<g transform="rotate(-12 24 24)"><rect x="9" y="9" width="30" height="30" rx="7" fill="${CREAM}"/>${[
        [17, 17],
        [31, 17],
        [24, 24],
        [17, 31],
        [31, 31],
      ]
        .map(([x, y]) => dot(x, y, 3.2, NAVY))
        .join('')}</g>`,
    ],
  },
};
/** `says`: its words (escaped), where they are not written beside it. */
export const oddsPicture = ({ theme, level }: Odds, says = ''): string =>
  `<svg class="odd" viewBox="0 0 48 48" ${says ? `role="img" aria-label="${says}"` : 'aria-hidden="true"'}><path d="M0 0H48V48H0Z" fill="${PICTURES[theme][level][0]}"/>${PICTURES[theme][level][1]}</svg>`;
