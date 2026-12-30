// The link of an invitation to a garden: #i=<garden>.<code>. The code opens the garden, so the address loses it here, in the
// first module that runs, before any request; what comes after a # is in no request anyway. It then lives in this page's memory
// only, for #invite (garden/accept.ts).
// Someone who has to sign in first may load the page again: only then is it written down, encrypted, for an hour at most. Its
// key is in IndexedDB, and cannot be read out of it, only used, by this site. It protects from whoever reads the browser's
// files or its storage panel; not from a script running in this page, nor from the browser having noted the link's address.
import { GARDEN_LINK } from '../../shared/garden.ts';

export interface Invite {
  garden: string;
  code: string;
  /** When its link was opened: writing it down again later gives it no more time. */
  since?: number;
}
const KEPT = 'pissenlit-invite',
  LONGEST = 3_600_000;
let held: Invite | null = null;

/** The address given to the person invited. The code is without its dashes. */
export const inviteLink = (garden: string, code: string): string =>
  `${location.origin}/#${GARDEN_LINK}=${garden}.${code.replaceAll('-', '')}`;
/** What a link says, or null. */
export function readLink(link: string): Invite | null {
  const m = new RegExp(`#${GARDEN_LINK}=([\\w-]{16})\\.([\\w-]{28,40})$`).exec(link.trim());
  return m && { garden: m[1], code: m[2] };
}
export const hold = (i: Invite): void => {
  held = { since: Date.now(), ...i };
};

/** What this tab wrote down. A browser may refuse even to be asked: it then has nothing. */
function kept(): string | null {
  try {
    return sessionStorage.getItem(KEPT);
  } catch {
    return null;
  }
}
/** Nothing written stays, nor its key; what this page holds does. */
function erase(): void {
  clearTimeout(timer);
  try {
    sessionStorage.removeItem(KEPT);
    indexedDB.deleteDatabase(KEPT);
  } catch (e) {
    console.error(e);
  }
}
let timer: ReturnType<typeof setTimeout> | undefined;
/** On a page left open too, the hour ends. */
const eraseAt = (since: number): void => {
  clearTimeout(timer);
  timer = setTimeout(erase, Math.max(0, since + LONGEST - Date.now()));
};

/** The key's drawer. Made only when it is needed. */
const store = <T>(ask: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> =>
  new Promise((ok, no) => {
    const open = indexedDB.open(KEPT, 1);
    open.onupgradeneeded = () => void open.result.createObjectStore('key');
    open.onerror = () => no(open.error);
    open.onsuccess = () => {
      const db = open.result,
        t = db.transaction('key', 'readwrite'),
        r = ask(t.objectStore('key'));
      t.oncomplete = () => {
        db.close();
        ok(r.result);
      };
      t.onabort = () => {
        db.close();
        no(t.error);
      };
    };
  });
/** Used, refused, over, or given up: nothing of it stays. */
export function forgetInvite(): void {
  held = null;
  if (kept() !== null) erase();
}
/** Before signing in. A browser that refuses to keep it asks for the link again, no more. */
export async function keepInvite(): Promise<void> {
  const i = held,
    at = i?.since ?? Date.now();
  if (!i || Date.now() - at >= LONGEST) return;
  try {
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']),
      iv = crypto.getRandomValues(new Uint8Array(12)),
      data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(i)));
    await store(s => s.put(key, 'key'));
    if (held === i) {
      sessionStorage.setItem(KEPT, JSON.stringify({ at, iv: [...iv], data: [...new Uint8Array(data)] }));
      eraseAt(at);
    } else indexedDB.deleteDatabase(KEPT);
  } catch (e) {
    console.error(e);
  }
}
/** The invitation this page was opened with, or that it kept while signing in. */
export async function invited(): Promise<Invite | null> {
  const was = kept();
  if (held || !was) return held;
  try {
    const { at, iv, data } = JSON.parse(was);
    if (!(Date.now() - at < LONGEST)) throw new Error('too late');
    const key = await store<CryptoKey>(s => s.get('key')),
      i = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(iv) }, key, new Uint8Array(data));
    held ??= { ...(JSON.parse(new TextDecoder().decode(i)) as Invite), since: at };
    eraseAt(at);
  } catch {
    forgetInvite();
  }
  return held;
}

function look(): void {
  if (location.hash.startsWith(`#${GARDEN_LINK}=`)) {
    const i = readLink(location.hash);
    history.replaceState(null, '', location.pathname + '#invite');
    forgetInvite();
    if (i) hold(i);
  } else if (!/^#(invite|signin|account)\b/.test(location.hash)) forgetInvite();
}
look();
addEventListener('hashchange', look);
