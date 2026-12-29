// When an open garden closes by itself: a few minutes without a gesture, a while out of sight, or the page left. The time is
// read from the clock, since a device that sleeps stops the timers.
const IDLE = 5 * 60_000;
const HIDDEN = 60_000;

let close: (() => void) | null = null,
  last = 0,
  hiddenAt = 0,
  working = 0,
  timer: ReturnType<typeof setInterval> | undefined;

const check = (): void => {
  if (!close || working) return;
  const now = Date.now();
  if (now - last > IDLE || (hiddenAt && now - hiddenAt > HIDDEN)) close();
};
const gesture = (): void => {
  // Late: the first gesture on a page left open does not reopen the time.
  check();
  last = Date.now();
};
for (const e of ['pointerdown', 'keydown', 'wheel', 'touchmove', 'input']) addEventListener(e, gesture, { capture: true, passive: true });
document.addEventListener('visibilitychange', () => {
  if (!close) return;
  // Out of sight, the page shows nothing: neither the list of open apps nor a screenshot of it.
  document.documentElement.classList.toggle('veil', document.hidden);
  if (document.hidden) hiddenAt = Date.now();
  else {
    check();
    hiddenAt = 0;
  }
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
/** Something long under way (a change of key, a backup) is not cut: the time starts again after it. */
export async function during<T>(fn: () => Promise<T>): Promise<T> {
  working++;
  try {
    return await fn();
  } finally {
    working--;
    last = Date.now();
    if (hiddenAt) hiddenAt = Date.now();
  }
}
