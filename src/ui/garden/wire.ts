// The garden's requests from the page, and the highest revision this browser saw of each garden: a number, under an id that
// says nothing. Those of someone's other locked categories are encrypted together, and written even when there is none.
import { TOKEN_HEADER } from '../../../shared/garden.ts';
import type { ErrorResponse } from '../../../shared/api.ts';
import { ApiError, written } from '../api.ts';
import { tx } from '../lang.ts';
import { tooOld } from '../version.ts';
import type { Bytes } from './crypto.ts';
import type { Seen, Wire } from './vault.ts';

/** A request that never answers would keep the garden from closing. */
const LONGEST = 120_000;

const send = (method: string, path: string, body?: BodyInit, token?: string, type?: string): Promise<Response> =>
  written(method, () => ask(method, path, body, token, type));
async function ask(method: string, path: string, body?: BodyInit, token?: string, type?: string): Promise<Response> {
  const headers: Record<string, string> = {};
  if (token) headers[TOKEN_HEADER] = token;
  if (type) headers['content-type'] = type;
  const r = await fetch('/api' + path, {
    method,
    headers,
    body,
    credentials: 'same-origin',
    cache: 'no-store',
    signal: AbortSignal.timeout(LONGEST),
  }).catch(() => {
    throw new ApiError(tx('common.serverDown'), '', 0);
  });
  if (r.ok) return r;
  const e = (await r.json().catch(() => ({}))) as Partial<ErrorResponse>;
  if (e.code === 'garden.oldPage') void tooOld();
  throw new ApiError(e.error || tx('common.serverDown'), e.code || '', r.status);
}
export const wire: Wire = {
  call: async (method, path, body, token) =>
    (
      await send(
        method,
        path,
        body === undefined ? undefined : JSON.stringify(body),
        token,
        body === undefined ? undefined : 'application/json',
      )
    ).json(),
  bytes: async (path, body, token) =>
    new Uint8Array(await (await send(body ? 'PUT' : 'GET', path, body, token, body && 'application/octet-stream')).arrayBuffer()) as Bytes,
};

const KEY = 'pissenlit-seen:',
  OTHERS = 'pissenlit-seen-more:';
export const seen: Seen = {
  get: id => {
    try {
      return Number(localStorage.getItem(KEY + id)) || 0;
    } catch {
      return 0;
    }
  },
  set: (id, rev) => {
    try {
      localStorage.setItem(KEY + id, String(rev));
    } catch {}
  },
  sealed: {
    get: id => {
      try {
        return localStorage.getItem(OTHERS + id);
      } catch {
        return null;
      }
    },
    set: (id, marks) => {
      try {
        localStorage.setItem(OTHERS + id, marks);
      } catch {}
    },
  },
};
