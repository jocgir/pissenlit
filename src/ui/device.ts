// The device in hand, for the help that only suits one (link.ts).
export type Device = 'ios' | 'android' | 'computer';

/** Its windows stand side by side: a photo can be dragged from one to the other, as on a computer. */
export const isIpad = (n: { userAgent: string; maxTouchPoints: number } = navigator): boolean =>
  device(n) === 'ios' && !/iPhone|iPod/.test(n.userAgent);
/** An iPad says it is a Mac, but no Mac has a touch screen. */
export function device(n: { userAgent: string; maxTouchPoints: number } = navigator): Device {
  if (/iPhone|iPad|iPod/.test(n.userAgent) || (/Macintosh/.test(n.userAgent) && n.maxTouchPoints > 1)) return 'ios';
  return /Android/.test(n.userAgent) ? 'android' : 'computer';
}
