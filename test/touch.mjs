// A finger on the page, in a Chrome without a window: it presses, picks up what is put in order (src/ui/order.ts) and carries it.
import { cdp, page } from './chrome.mjs';

/** The middle of an element once it is on screen. Chrome answers a touch once it draws, and it only draws what changes. */
export const middle = on =>
  page(
    `if (!window.beat) { const b = document.body.appendChild(document.createElement('i')); b.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px'; let n = 0; window.beat = () => { b.style.background = n++ % 2 ? '#000' : '#fff'; requestAnimationFrame(beat); }; beat(); }
    // Those still sliding to their place are not there yet.
    await until(() => !document.getAnimations().some(a => a.id === 'order'));
    const r = (${on}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }`,
  );
export const center = on => page(`(${on}).scrollIntoView({ block: 'center' }); await wait(80)`);
export const touch = (type, ...at) =>
  cdp('Input.dispatchTouchEvent', { type, touchPoints: at.map(({ x, y }, id) => ({ x: Math.round(x), y: Math.round(y), id: id + 1 })) });
export async function glide(move, a, b) {
  for (let i = 1; i <= 8; i++) await move({ x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 });
}
/** Picks up `on` with a finger and takes it to the middle of `to`, without letting go. */
export async function carry(on, to, hold = true) {
  const a = await middle(on),
    b = typeof to === 'string' ? await middle(to) : to(a);
  await touch('touchStart', a);
  // Not a time: a busy machine takes longer.
  if (hold) await page("await until(() => q('[data-held]'))");
  await glide(p => touch('touchMove', p), a, b);
  return b;
}
/** A list once one of its things was moved. */
export const moved = (l, from, to) => {
  const x = l.filter((_, i) => i !== from);
  x.splice(to, 0, l[from]);
  return x;
};
