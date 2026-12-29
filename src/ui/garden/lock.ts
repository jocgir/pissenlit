// When an open garden closes by itself: some minutes without a gesture, a while out of sight, or the page left. The time is
// read from the clock, since a device that sleeps stops the timers.

/** The minutes without a gesture one may choose; out of sight, a fifth of that. Kept in this browser: it is about this device. */
export const DELAYS = [5, 10, 30, 60] as const;
const KEY = 'pissenlit-garden-delay';
let minutes: number | undefined;
export function delay(): number {
  try {
    minutes ??= Number(localStorage.getItem(KEY));
  } catch {}
  return DELAYS.find(d => d === minutes) ?? 10;
}
export function setDelay(m: number): void {
  minutes = m;
  try {
    localStorage.setItem(KEY, String(m));
  } catch {}
}
const idle = (): number => delay() * 60_000;
export const hiddenFor = (): number => delay() / 5;

let close: (() => void) | null = null,
  last = 0,
  hiddenAt = 0,
  working = 0,
  timer: ReturnType<typeof setInterval> | undefined;

const over = (): boolean => Date.now() - last > idle() || (!!hiddenAt && Date.now() - hiddenAt > hiddenFor() * 60_000);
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
  if (document.hidden) hiddenAt ||= Date.now();
  else {
    check();
    if (!over()) hiddenAt = 0;
  }
  // Out of sight, the page shows nothing: neither the list of open apps nor a screenshot of it.
  document.documentElement.classList.toggle('veil', !!close && (!!hiddenAt || over()));
});

/** Watches over an open garden; `onClose` closes it. */
export function watch(onClose: () => void): void {
  close = onClose;
  last = Date.now();
  hiddenAt = document.hidden ? Date.now() : 0;
  clearInterval(timer);
  timer = setInterval(check, 5000);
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
