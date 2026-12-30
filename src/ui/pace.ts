// How fast the photos follow one another, on the tiles and on a dream's page: chosen in the settings, and kept in this browser,
// since it is about this screen and who looks at it. Less motion or less data asked of the device goes first (rotate.ts).
export const PACES = ['fast', 'normal', 'slow', 'stopped'] as const;
export type Pace = (typeof PACES)[number];
const KEY = 'pissenlit-pace';
/** How long a photo stays at each pace, compared with « normal »: 2.5, 4 and 7 seconds on a dream's page. */
const TIMES: Record<Exclude<Pace, 'stopped'>, number> = { fast: 0.625, normal: 1, slow: 1.75 };

/** What was chosen where the browser keeps nothing: until the page is left. */
let here: Pace = 'normal';
/** Read each time: it may be changed in another tab. */
export function pace(): Pace {
  try {
    const kept = localStorage.getItem(KEY);
    return PACES.find(p => p === kept) ?? here;
  } catch {
    return here;
  }
}
export function setPace(p: Pace): void {
  here = p;
  try {
    localStorage.setItem(KEY, p);
  } catch {}
}
/** What the « normal » times are multiplied by. */
export const slower = (): number => {
  const p = pace();
  return p === 'stopped' ? 1 : TIMES[p];
};
