// Whether the dreams of my open garden go among the others: on the home page, in searches, on « All my dreams » and from one dream
// to the next. Off at first. It is chosen with the garden open and kept in this browser, encrypted by the garden: closed, neither
// the page nor what the browser keeps says what was chosen. What does not open is « no ».
import { b64, unb64 } from './crypto.ts';
import type { Garden } from './vault.ts';

export const KEY = 'pissenlit-view';
let on = false;
/** Always false once the garden is closed. */
export const mixed = (): boolean => on;
export const mix = (yes: boolean): void => {
  on = yes;
};
export async function mixOf(g: Garden): Promise<boolean> {
  try {
    const kept = localStorage.getItem(KEY);
    return !!kept && (await g.openDraft<number>([unb64(kept)])).draft === 1;
  } catch {
    return false;
  }
}
let asked = 0;
export async function keepMix(g: Garden, yes: boolean): Promise<void> {
  const n = ++asked;
  const [sealed] = await g.sealDraft(Promise.resolve({ x: yes ? 1 : 0, photos: [] }));
  // Changed again meanwhile.
  if (n !== asked) return;
  try {
    localStorage.setItem(KEY, b64(sealed));
  } catch {}
}
