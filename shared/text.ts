// Text that comes from outside, made safe: for the server, and for the garden, which the server cannot check.
import { LIMITS } from './dream.ts';

export const clip = (s: unknown, n: number): string | null => (typeof s === 'string' ? s.trim().slice(0, n) : '') || null;
/** A web address: « example.com/x » becomes https://example.com/x ; anything else (javascript:, data:…) is dropped. */
export const safeUrl = (raw: unknown, max: number = LIMITS.url): string | null => {
  let u = clip(raw, max);
  if (!u) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(u) && !/^https?:/i.test(u)) return null;
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u.replace(/^\/+/, '');
  try {
    const x = new URL(u);
    return x.hostname.includes('.') ? x.href : null;
  } catch {
    return null;
  }
};
