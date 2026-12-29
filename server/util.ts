// Small helpers: responses, errors, ids and validation.
import type { MessageKey, Params } from './i18n.ts';

export { clip, safeUrl } from '../shared/text.ts';

export const now = (): string => new Date().toISOString();
export const rid = (n = 12): string => {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return btoa(String.fromCharCode(...b))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
};
export const json = (data: unknown, status = 200): Response =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
/** A refusal to show the person: an HTTP status and a message key. The router sends it in the request's language. */
export class HttpError extends Error {
  status: number;
  key: MessageKey;
  params: Params;
  constructor(status: number, key: MessageKey, params: Params = {}) {
    super(key);
    this.status = status;
    this.key = key;
    this.params = params;
  }
}
export function fail(status: number, key: MessageKey, params?: Params): never {
  throw new HttpError(status, key, params);
}
/** `IN (…)` with one bound value, a JSON array: no limit on how many ids, unlike one `?` per id. */
export const inJson = 'IN (SELECT value FROM json_each(?))';
export const parseList = <T>(s: string): T[] => {
  try {
    const v = JSON.parse(s);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};
