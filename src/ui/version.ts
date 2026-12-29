// When the « new version » bar (descaps-common/ui/pwa) finds one. By itself it asks on the way back to a page left for half an
// hour; a page open during a deploy could then write for a while, and the server refuses what an old one writes in the garden.
import type { PwaHandle } from 'descaps-common/ui/pwa';
import { $ } from './dom.ts';

const BACK = 60_000,
  OPEN = 10 * 60_000;
let pwa: PwaHandle | undefined,
  last = 0;
async function check(): Promise<void> {
  last = Date.now();
  await pwa?.check();
}
/** Asks on the way back to the page, at most once a minute, and now and then while it is looked at. */
export function watchVersions(handle: PwaHandle): void {
  pwa = handle;
  last = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - last > BACK) void check();
  });
  setInterval(() => {
    if (!document.hidden) void check();
  }, OPEN);
}
/** The server says that this page is too old: the bar is shown whatever is being written, even put off before. */
export async function tooOld(): Promise<void> {
  document.body.classList.add('old-page');
  await check();
  // Still on its way, reloading would give this same version: the bar comes by itself once it is there.
  const at = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  if (!at?.installing) $('.pwa-update').hidden = false;
}
