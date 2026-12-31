// Calls to the API. The session cookie (descaps.ca's shared accounts, for the whole domain) says who is signed in; the server answers in
// the language of the `lang` cookie, which the browser sends. Response types are in shared/api.ts.
import type { ErrorResponse, Ok } from '../../shared/api.ts';
import { tx } from './lang.ts';

/** An API error: its message (in the page's language) and its stable code. */
export class ApiError extends Error {
  code: string;
  status: number;
  constructor(message: string, code: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
/** Whether the server said no. Anything else, no answer at all or a failure, may have been saved. */
export const refused = (e: unknown): boolean => e instanceof ApiError && e.status >= 400 && e.status < 500;
/** What this page asks the server to change: how many are on their way, and how many are over. A list read meanwhile may be without them. */
export const writes = { going: 0, over: 0 };
export async function written<T>(method: string, ask: () => Promise<T>): Promise<T> {
  if (method === 'GET') return ask();
  writes.going++;
  try {
    return await ask();
  } finally {
    writes.going--;
    writes.over++;
  }
}
const send = <T>(method: string, path: string, body?: BodyInit, type?: string, more?: RequestInit): Promise<T> =>
  written(method, () => ask<T>(method, path, body, type, more));
async function ask<T>(method: string, path: string, body?: BodyInit, type?: string, more: RequestInit = {}): Promise<T> {
  const headers = { ...(type ? { 'content-type': type } : {}), ...more.headers };
  const r = await fetch('/api' + path, { ...more, method, headers, body, credentials: 'same-origin' });
  let d: unknown = {};
  try {
    d = await r.json();
  } catch {}
  if (!r.ok) throw new ApiError((d as ErrorResponse).error || tx('common.serverDown'), (d as ErrorResponse).code || '', r.status);
  return d as T;
}
/** `more`: what fetch takes besides (other headers, keepalive). */
export const api = <T = Ok>(method: string, path: string, body?: unknown, more?: RequestInit): Promise<T> =>
  send<T>(method, path, body === undefined ? undefined : JSON.stringify(body), body === undefined ? undefined : 'application/json', more);
/** Asks for a file's bytes; an error's message is not read. */
export async function download(path: string, body: unknown): Promise<Blob> {
  const r = await fetch('/api' + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    credentials: 'same-origin',
  });
  if (!r.ok) throw new Error(String(r.status));
  return r.blob();
}
/** Sends a file's bytes as the body (a photo). */
export const upload = <T = Ok>(path: string, blob: Blob): Promise<T> => send<T>('PUT', path, blob, blob.type || 'application/octet-stream');
