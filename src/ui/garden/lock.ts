// When an open garden closes by itself: some minutes without a gesture, on screen or not, or the page left. The time is read
// from the clock, since a device that sleeps stops the timers.

/** Not before the page is left or read again: its keys are in its memory only. */
export const UNTIL_LEFT = 0;
/** The minutes without a gesture one may choose. Kept in this browser: it is about this device. */
export const DELAYS = [5, 15, 30, 60, UNTIL_LEFT] as const;
const USUAL = 15;
const KEY = 'pissenlit-garden-delay';
/** Null: read, and never chosen here. */
let minutes: number | null | undefined;
const chosen = (): number | null => {
  if (minutes === undefined) {
    let kept: string | null = null;
    try {
      kept = localStorage.getItem(KEY);
    } catch {}
    minutes = DELAYS.find(d => String(d) === kept) ?? null;
  }
  return minutes;
};
export const delay = (): number => chosen() ?? USUAL;
/** Whether someone chose it on this device, or was told of the usual one. */
export const delayKnown = (): boolean => chosen() !== null;
export function setDelay(m: number): void {
  minutes = DELAYS.find(d => d === m) ?? USUAL;
  try {
    localStorage.setItem(KEY, String(minutes));
  } catch {}
}

// Chosen in another tab of this browser.
addEventListener('storage', e => {
  if (e.key !== KEY && e.key !== null) return;
  minutes = undefined;
  check();
});

let close: (() => void) | null = null,
  last = 0,
  working = 0,
  timer: ReturnType<typeof setInterval> | undefined;

const over = (): boolean => delay() !== UNTIL_LEFT && Date.now() - last > delay() * 60_000;
const check = (): void => {
  if (!close || !over()) return;
  // Something is under way: the page stays veiled until it ends, and closes.
  if (working) document.documentElement.classList.add('veil');
  else close();
};
const gesture = (): void => {
  // Late: the first gesture on a page left open does not reopen the time.
  check();
  if (!over()) last = Date.now();
};
for (const e of ['pointerdown', 'keydown', 'wheel', 'touchmove', 'input']) addEventListener(e, gesture, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => {
  if (!close) return;
  if (!document.hidden) check();
  // Out of sight, the page shows nothing: neither the list of open apps nor a screenshot of it.
  document.documentElement.classList.toggle('veil', !!close && (document.hidden || over()));
});

/** Watches over an open garden; `onClose` closes it. */
export function watch(onClose: () => void): void {
  close = onClose;
  last = Date.now();
  clearInterval(timer);
  timer = setInterval(check, 5000);
  // Opened once the page was left for another app: out of sight from the start.
  document.documentElement.classList.toggle('veil', document.hidden);
}
export function unwatch(): void {
  close = null;
  clearInterval(timer);
  document.documentElement.classList.remove('veil');
}
/** Something under way (a change of key, a backup) is not cut: a garden that should have closed closes after it. */
export async function during<T>(fn: () => Promise<T>): Promise<T> {
  working++;
  try {
    return await fn();
  } finally {
    working--;
    check();
  }
}
