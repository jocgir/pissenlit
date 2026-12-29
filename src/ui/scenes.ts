// The drawings that stand for a photo: each category has two or three, shown until its dreams have photos of their own.
import type { Category } from '../../shared/dream.ts';

const hill = (y: number, c: string, a = 30): string =>
  `<path fill="${c}" d="M0 ${y}C80 ${y - a} 140 ${y - a} 200 ${y}S330 ${y + a} 400 ${y - a / 2}V300H0Z"/>`;
const pine = (x: number, y: number, s: number, c: string): string =>
  `<path fill="${c}" d="M${x} ${y - 70 * s}l${22 * s} ${34 * s}h${-10 * s}l${16 * s} ${36 * s}h${-56 * s}l${16 * s} ${-36 * s}h${-10 * s}Z"/>`;
const stars = Array.from(
  { length: 34 },
  (_, i) => `<circle cx="${(i * 97) % 400}" cy="${(i * 53) % 170}" r="${1 + (i % 3) * 0.6}" fill="#fff" opacity="${0.5 + (i % 3) * 0.2}"/>`,
).join('');
const sun = (x: number, y: number, r: number, c: string): string => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
const balloon = (x: number, y: number, s: number, a: string, b: string): string =>
  `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-14 58L-8 84H8L14 58" fill="none" stroke="#4a2c1a" stroke-width="2"/><path d="M0-60C-62-60-58 14-16 60H16C58 14 62-60 0-60Z" fill="${a}"/><path d="M0-60C-26-60-24 14-7 60H7C24 14 26-60 0-60Z" fill="${b}"/><path d="M0-60C62-60 58 14 16 60H9C44 10 46-50 0-60Z" fill="#0002"/><rect x="-11" y="82" width="22" height="17" rx="3" fill="#7a4a26"/></g>`;
const boot = (x: number, c: string, d: string): string =>
  `<g transform="translate(${x} 0)"><path d="M0 92H66L70 158C96 166 128 172 134 200V218H-4V170Z" fill="${c}"/><path d="M0 92H20L22 218H-4V170Z" fill="${d}"/><path d="M-3 86H69V104H-3Z" fill="#f0d9b0"/><path d="M96 180C116 180 130 186 134 200V218H92Z" fill="${d}"/><path d="M-8 216H138V232H124V226H108V232H92V226H76V232H60V226H44V232H-8Z" fill="#2b211c"/><path d="M40 118L72 124M42 134L74 141M46 150L82 158M54 165L98 171" stroke="#ffcb1f" stroke-width="5" stroke-linecap="round"/></g>`;
/** Each scene: the sky's two colors, then its drawing (400 × 300). */
const SCENES = {
  aurora: [
    '#0b1f45',
    '#1d5a6b',
    stars +
      '<path d="M-10 150C70 40 130 170 210 80S340 30 420 90V40C330-10 290 60 210 30S70 0-10 90Z" fill="#57e6a4" opacity=".65"/><path d="M-10 185C90 110 150 190 240 120S360 90 420 130V100C340 50 280 110 220 90S70 90-10 140Z" fill="#b7f58a" opacity=".45"/>' +
      hill(235, '#dcecf5') +
      [30, 75, 320, 372].map((x, i) => pine(x, 262, 1 + (i % 2) * 0.5, '#0c2a33')).join(''),
  ],
  fjord: [
    '#ffd9a0',
    '#ff9e7a',
    sun(270, 95, 30, '#fff2c4') +
      '<path d="M0 190L80 60L160 190Z" fill="#8a7fa8"/><path d="M80 60L104 100L84 94L66 104L58 96Z" fill="#fff"/><path d="M190 190L310 40L420 190Z" fill="#6b6796"/><path d="M310 40L345 88L318 80L296 92L280 78Z" fill="#fff"/><path d="M0 190L40 120L150 190Z" fill="#3f4a72"/><path d="M270 190L390 110V190Z" fill="#3f4a72"/><rect y="188" width="400" height="112" fill="#2f7f93"/><path d="M225 200H315M240 216H300M252 232H288" stroke="#ffe6b5" stroke-width="5" stroke-linecap="round"/><path d="M96 238H176L160 258H112Z" fill="#c8402f"/><path d="M134 236V176L170 230Z" fill="#fff"/>',
  ],
  desert: [
    '#ffcf7a',
    '#ff8f5a',
    sun(110, 90, 38, '#fff0b8') + hill(180, '#e8774a', 44) + hill(215, '#cf5a3a', -36) + hill(262, '#9c3b34', 40),
  ],
  balloon: [
    '#8fd4ee',
    '#fdf0c8',
    balloon(140, 105, 1.05, '#ff6b4a', '#ffcb1f') +
      balloon(300, 84, 0.55, '#5a4fc0', '#ff9ec0') +
      balloon(352, 150, 0.32, '#12806a', '#fff') +
      hill(235, '#7cb567') +
      hill(268, '#3f8a57', -22),
  ],
  diving: [
    '#36bfd0',
    '#0a4f86',
    '<path d="M120 0L60 300H150L180 0ZM250 0L280 300H350L290 0Z" fill="#fff" opacity=".12"/>' +
      [
        [90, 90, 1, '#ffcb1f'],
        [250, 70, 0.7, '#ff7a59'],
        [300, 170, 1.1, '#ffcb1f'],
        [150, 200, 0.8, '#ff7a59'],
      ]
        .map(
          ([x, y, s, c]) =>
            `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-26 0C-10-20 18-18 30 0C18 18-10 20-26 0Z" fill="${c}"/><path d="M-20 0L-42-15V15Z" fill="${c}"/><path d="M2-15V15" stroke="#fff" stroke-width="6"/><circle cx="19" cy="-3" r="3" fill="#0a2f4f"/></g>`,
        )
        .join('') +
      '<path d="M0 300V262C40 240 60 270 100 258S180 280 220 262S330 250 400 274V300Z" fill="#083a61"/><path d="M40 270C30 230 52 220 44 190M62 272C60 240 80 236 74 210M340 276C330 240 356 226 346 196" stroke="#ff6f91" stroke-width="9" stroke-linecap="round" fill="none"/>',
  ],
  whale: [
    '#ffd3b0',
    '#f7a8a8',
    sun(300, 110, 34, '#fff4cf') +
      '<rect y="180" width="400" height="120" fill="#1f6a86"/><path d="M178 214C186 160 184 130 172 112C136 112 112 88 104 56C146 60 172 74 186 98C200 74 228 60 270 56C262 88 238 112 202 112C192 130 198 160 214 214Z" fill="#17344f"/><path d="M130 214C150 200 240 200 262 214C240 226 150 226 130 214Z" fill="#dff3f5"/><path d="M20 240H90M290 236H380M60 268H160M230 272H330" stroke="#5fa7ba" stroke-width="5" stroke-linecap="round"/>',
  ],
  eclipse: [
    '#120f33',
    '#5b2f63',
    stars +
      sun(200, 105, 62, '#ffcb1f') +
      sun(200, 105, 54, '#fff3c0') +
      sun(200, 105, 50, '#0d0b26') +
      hill(240, '#2a1a44') +
      hill(268, '#150e2b', -20) +
      '<path d="M96 262V236M112 262V230" stroke="#0a0618" stroke-width="11" stroke-linecap="round"/><circle cx="96" cy="222" r="8" fill="#0a0618"/><circle cx="112" cy="215" r="9" fill="#0a0618"/>',
  ],
  summit: [
    '#7cc7ee',
    '#e6f5fa',
    '<path d="M-20 300L110 130L230 300Z" fill="#9db9cf"/><path d="M70 300L220 62L400 300Z" fill="#4c6a8c"/><path d="M220 62L292 158L250 142L222 168L190 140L158 160Z" fill="#fff"/><path d="M220 62L400 300H270Z" fill="#0002"/><path d="M220 66V18" stroke="#4a2c1a" stroke-width="5"/><path d="M222 18L264 30L222 44Z" fill="#ff5a3c"/>' +
      hill(276, '#2f7f58'),
  ],
  race: [
    '#ffe08a',
    '#ffb35c',
    '<path d="M0 170H50V110H90V170H130V80H180V170H230V120H275V170H320V95H365V170H400V300H0Z" fill="#e58a4f"/><path d="M0 300L150 170H250L400 300Z" fill="#3b4660"/><path d="M200 180V200M200 216V242M200 260V296" stroke="#fff" stroke-width="7"/><path d="M70 190V96M330 190V96" stroke="#7a2230" stroke-width="9"/><path d="M62 80H338V122H62Z" fill="#d8344a"/>' +
      Array.from({ length: 12 }, (_, i) => `<rect x="${70 + i * 22}" y="${i % 2 ? 101 : 84}" width="18" height="16" fill="#fff"/>`).join(
        '',
      ),
  ],
  piano: [
    '#5b2346',
    '#a63d5e',
    '<rect y="110" width="400" height="190" fill="#2a1020"/><rect y="126" width="400" height="174" fill="#fff8ea"/>' +
      Array.from({ length: 9 }, (_, i) => `<path d="M${i * 50} 126V300" stroke="#c9b9a6" stroke-width="3"/>`).join('') +
      [1, 2, 4, 5, 6, 8].map(i => `<rect x="${i * 50 - 15}" y="126" width="30" height="104" rx="4" fill="#1d0d17"/>`).join('') +
      '<path d="M80 92V40L130 28V80" stroke="#ffcb1f" stroke-width="7" fill="none"/><circle cx="70" cy="92" r="12" fill="#ffcb1f"/><circle cx="120" cy="80" r="12" fill="#ffcb1f"/>',
  ],
  book: [
    '#2c4f86',
    '#6fa0c9',
    '<rect y="225" width="400" height="75" fill="#8a5632"/><path d="M200 110C160 84 100 84 60 100V236C100 222 160 222 200 246C240 222 300 222 340 236V100C300 84 240 84 200 110Z" fill="#fffaf0"/><path d="M200 110V246C240 222 300 222 340 236V100C300 84 240 84 200 110Z" fill="#eadfc8"/><path d="M84 128C116 118 150 120 180 132M84 152C116 142 150 144 180 156M84 176C116 166 150 168 180 180M220 132C250 120 284 118 316 128M220 156C250 144 284 142 316 152" stroke="#8fa0b5" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M250 210L340 60L356 70L268 220L246 230Z" fill="#ffcb1f"/>',
  ],
  cabin: [
    '#ffb88a',
    '#ffe5b8',
    hill(170, '#7d9fa5', 50) +
      hill(205, '#3f7a62') +
      '<rect y="236" width="400" height="64" fill="#4fa3b5"/><path d="M200 74L300 240H100Z" fill="#7a3d22"/><path d="M200 104L272 240H128Z" fill="#c67a3f"/><path d="M200 128L232 188H168Z" fill="#ffe28a"/><rect x="180" y="198" width="40" height="42" fill="#5a2a18"/>' +
      pine(60, 244, 1.5, '#1d4f40') +
      pine(345, 244, 1.3, '#1d4f40'),
  ],
  stage: [
    '#1b1038',
    '#6b1f6e',
    '<path d="M70 0L20 240H190ZM200 0L120 240H280ZM330 0L210 240H380Z" fill="#ffcb1f" opacity=".3"/><rect y="222" width="400" height="78" fill="#120a26"/><circle cx="200" cy="124" r="14" fill="#fff"/><path d="M200 140V188M200 188L184 224M200 188L218 224" stroke="#fff" stroke-width="12" stroke-linecap="round"/><path d="M166 176L238 140" stroke="#ff5a3c" stroke-width="13" stroke-linecap="round"/>' +
      Array.from({ length: 14 }, (_, i) => `<circle cx="${i * 31}" cy="${268 + (i % 3) * 7}" r="16" fill="#2b1850"/>`).join(''),
  ],
  vineyard: [
    '#ffe3a1',
    '#ffc06e',
    sun(320, 70, 28, '#fff5cf') +
      hill(150, '#9fb36a', 34) +
      '<rect y="158" width="400" height="142" fill="#b98a4a"/>' +
      [0, 1, 2, 3, 4, 5]
        .map(
          i =>
            `<path d="M${200 + (i - 2.5) * 26} 160L${200 + (i - 2.5) * 150} 300" stroke="#4f8a3c" stroke-width="${22 - Math.abs(i - 2.5) * 2}"/>`,
        )
        .join('') +
      [
        [70, 70],
        [92, 70],
        [114, 70],
        [81, 89],
        [103, 89],
        [92, 108],
      ]
        .map(([x, y]) => sun(x, y, 12, '#6b2a6e'))
        .join('') +
      '<path d="M92 60V38C110 30 126 38 128 52C112 58 100 54 92 44" fill="#4f8a3c" stroke="#4f8a3c" stroke-width="4"/>',
  ],
  table: [
    '#26305c',
    '#c9688a',
    '<path d="M0 50C100 100 300 100 400 50" stroke="#f7e3c0" stroke-width="3" fill="none"/>' +
      [40, 100, 160, 220, 280, 340].map((x, i) => sun(x, 72 + [2, 13, 18, 19, 15, 6][i], 10, '#ffe28a')).join('') +
      hill(200, '#3b2a52') +
      '<path d="M40 206H360L390 300H10Z" fill="#fff6e6"/><path d="M40 206H360L364 220H36Z" fill="#e9d6b8"/>' +
      [90, 165, 240, 315]
        .map(x => `<ellipse cx="${x}" cy="252" rx="26" ry="10" fill="#fff"/><ellipse cx="${x}" cy="251" rx="16" ry="6" fill="#ff7a4a"/>`)
        .join('') +
      '<path d="M196 214V178H212V214Z" fill="#12806a"/>',
  ],
  tent: [
    '#0f2147',
    '#3c4f8c',
    stars +
      hill(220, '#1d3a4a') +
      hill(252, '#12332a', -14) +
      '<path d="M200 130L290 256H110Z" fill="#ff9f3f"/><path d="M200 130L226 256H174Z" fill="#ffe28a"/><path d="M200 130L290 256H250Z" fill="#d86f2a"/>' +
      pine(50, 262, 1.6, '#0a2420') +
      pine(355, 262, 1.8, '#0a2420'),
  ],
  sprout: [
    '#ffe9a8',
    '#ffd06b',
    '<path d="M60 300C70 232 130 206 200 206S330 232 340 300Z" fill="#6b4226"/><path d="M200 212C196 170 200 140 204 106" stroke="#2f7f4a" stroke-width="11" fill="none" stroke-linecap="round"/><path d="M202 140C160 146 126 122 118 80C166 78 198 100 202 140Z" fill="#4fae5c"/><path d="M203 118C206 74 240 48 288 50C288 96 252 124 203 118Z" fill="#7ccb5f"/>',
  ],
  boots: [
    '#bfe3ee',
    '#f5f0d2',
    '<path d="M0 220L90 120L170 210L260 96L400 230V300H0Z" fill="#8fb7ad"/><path d="M0 300V236C80 218 320 218 400 236V300Z" fill="#7d8a78"/>' +
      boot(58, '#8a5a34', '#6b4224') +
      boot(196, '#a56d3f', '#7d4f2b'),
  ],
  trail: [
    '#8fd0ea',
    '#f7f3cf',
    '<path d="M0 190L110 70L200 180L290 90L400 200V300H0Z" fill="#6f9fb0"/><path d="M110 70L134 100L108 96L88 104Z" fill="#fff"/>' +
      hill(205, '#5aa36b') +
      '<path d="M170 300C150 262 250 248 214 214C206 206 214 200 222 196C250 214 240 232 262 250C280 268 270 290 268 300Z" fill="#f0dca8"/><circle cx="222" cy="206" r="8" fill="#5a2a18"/><path d="M222 216V240" stroke="#e24a35" stroke-width="15" stroke-linecap="round"/><path d="M219 248V266M227 248V266" stroke="#23324a" stroke-width="7" stroke-linecap="round"/>' +
      pine(60, 270, 1.6, '#1f5f48') +
      pine(345, 276, 1.9, '#1f5f48'),
  ],
  bike: [
    '#ff9f8a',
    '#ffe0b0',
    hill(200, '#3c8f86') +
      '<rect y="232" width="400" height="68" fill="#445065"/><g fill="none" stroke="#1c2436" stroke-width="7"><circle cx="122" cy="212" r="46"/><circle cx="282" cy="212" r="46"/></g><path d="M122 212L166 142H252L198 212ZM166 142L198 212M252 142L282 212M246 122L252 142M246 122H274M160 130H184M166 142L162 130" stroke="#ffcb1f" stroke-width="8" fill="none" stroke-linejoin="round" stroke-linecap="round"/>',
  ],
  tree: [
    '#cfe8f2',
    '#fdf3d0',
    hill(250, '#7fb069') +
      '<path d="M186 262C194 220 190 180 184 150H216C210 180 208 220 216 262Z" fill="#6b4226"/>' +
      [
        [200, 90, 62],
        [140, 120, 44],
        [260, 120, 44],
        [170, 66, 40],
        [236, 66, 40],
      ]
        .map(([x, y, r]) => sun(x, y, r, '#3f8a4f'))
        .join('') +
      [
        [160, 84],
        [204, 60],
        [246, 92],
        [136, 128],
        [262, 132],
        [204, 116],
      ]
        .map(
          ([x, y], i) =>
            `<rect x="${x - 13}" y="${y - 13}" width="26" height="26" rx="5" fill="#fff6dd"/><circle cx="${x}" cy="${y - 3}" r="6" fill="${['#e07a4a', '#5a4fc0', '#c8402f'][i % 3]}"/><path d="M${x - 9} ${y + 11}C${x - 7} ${y + 3} ${x + 7} ${y + 3} ${x + 9} ${y + 11}Z" fill="${['#e07a4a', '#5a4fc0', '#c8402f'][i % 3]}"/>`,
        )
        .join(''),
  ],
} satisfies Record<string, [string, string, string]>;
type Scene = keyof typeof SCENES;
const OF: Record<Category, Scene[]> = {
  travel: ['fjord', 'desert'],
  adventure: ['balloon', 'diving'],
  nature: ['aurora', 'whale', 'eclipse'],
  challenge: ['summit', 'race'],
  object: ['boots', 'bike'],
  learn: ['piano', 'book'],
  create: ['book', 'cabin'],
  culture: ['stage', 'piano'],
  food: ['vineyard', 'table'],
  family: ['table', 'tent'],
  give: ['sprout', 'tree'],
  career: ['cabin', 'sprout'],
  dare: ['stage', 'balloon'],
  joy: ['tent', 'whale'],
  legacy: ['tree', 'book'],
};
const made = new Map<Scene, string>();
function address(k: Scene): string {
  let u = made.get(k);
  if (!u) {
    const [top, bottom, drawing] = SCENES[k];
    u =
      'data:image/svg+xml,' +
      encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" width="800" height="600" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient></defs><rect width="400" height="300" fill="url(#s)"/>${drawing}</svg>`,
      );
    made.set(k, u);
  }
  return u;
}
/** A category's drawings, as image addresses. */
export const scenesOf = (c: Category): string[] => OF[c].map(address);
/** The drawing of a dream without a photo: always the same one of its category's. */
export const sceneFor = (c: Category, id: string): string =>
  address(OF[c][[...id].reduce((n, x) => n + x.charCodeAt(0), 0) % OF[c].length]);
