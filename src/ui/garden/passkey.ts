// Face ID, Touch ID, a fingerprint: a passkey that gives a secret (WebAuthn's PRF extension) which opens the garden's
// envelope. It is no screen in front of a key kept here: without the passkey's answer there is no key at all.
//
// The passkeys belong to this very host (rp.id), not to descaps.ca: no other site of the series can ask for their secret,
// and a sign-in by passkey for all of descaps.ca, whose rp.id would be « descaps.ca », will neither see them nor offer them.
// The other side of it: at another address they no longer answer (unless that address is named in this one's
// /.well-known/webauthn); the passphrase and the recovery code still open the garden there.
//
// The server checks nothing of WebAuthn, since the passkey signs nobody in: what it gives is the secret, never sent.
import { b64, prfInput, random, unb64, type Bytes } from './crypto.ts';
import type { DeviceSecret } from './vault.ts';
import { lang, tx } from '../lang.ts';

/** This device or browser cannot give the secret. `made`: it kept a passkey, of no use. */
export class NoPrf extends Error {
  made: boolean;
  constructor(made = false) {
    super('no prf');
    this.made = made;
  }
}
/** A passkey of this list is on this device already. */
export class Already extends Error {}
/** Cancelled, too late, or no passkey here: browsers do not say which. */
export class NotGiven extends Error {}
/** The question was taken back (`stopAsking`, or the browser): nobody refused anything. */
export class Aborted extends NotGiven {}

const LONGEST = 90_000;

/**
 * What a password manager calls it, in the page's language: never a category's name, which anyone who looks there would read.
 * `who`: whose garden it is, for a guest. Every name starts like one's own, which is the one the pages quote. The passkey that
 * signs in to the account has a name of the same shape (« DesCaps – Connexion · address »).
 */
export const keyName = (who = ''): string => tx('garden.keyName') + (who && ` · ${who}`);
/** With its time, where there are several. */
export const datedName = (name: string, when: Date): string =>
  `${name}, ${when.toLocaleString(lang(), { dateStyle: 'medium', timeStyle: 'short' })}`;

/** Whether to offer it at all. What the browser's name promises does not count: the PRF is known by trying. */
export async function possible(): Promise<boolean> {
  try {
    return await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
  } catch {
    return false;
  }
}

const failed = (e: unknown): never => {
  const name = (e as Error)?.name;
  if (name === 'InvalidStateError') throw new Already();
  if (name === 'NotSupportedError' || name === 'SecurityError' || name === 'ConstraintError') throw new NoPrf();
  if (name === 'AbortError') throw new Aborted();
  if (name === 'NotAllowedError') throw new NotGiven();
  throw e;
};
/** In some password manager's copies: said only when the passkey itself says so (« backup eligible » and « backup state »). */
const isSynced = (data: ArrayBuffer): boolean => (new Uint8Array(data)[32] & 0x18) === 0x18;
/**
 * The bytes of a secret, copied, and wiped where they were. A password manager's extension may give them as a plain list of
 * numbers, whatever the standard says: taken only when it is exactly 32 bytes, never filled in nor cut.
 */
function bytesOf(given: unknown): Bytes | null {
  let from: Uint8Array;
  if (Array.isArray(given)) {
    const whole =
      given.length === 32 && Array.from({ length: 32 }, (_, i) => given[i]).every(n => Number.isInteger(n) && n >= 0 && n <= 255);
    from = Uint8Array.from(whole ? given : []);
    // One that cannot be written to is still the secret.
    try {
      given.fill(0);
    } catch {}
  } else if (ArrayBuffer.isView(given)) from = new Uint8Array(given.buffer, given.byteOffset, given.byteLength);
  // Not `instanceof`: an extension's comes from a window of its own.
  else if (Object.prototype.toString.call(given) === '[object ArrayBuffer]') from = new Uint8Array(given as ArrayBuffer);
  else return null;
  const secret = from.slice() as Bytes;
  from.fill(0);
  return secret.length === 32 ? secret : null;
}
/** The secret, only from an answer for which the person was verified. */
function secretOf(c: PublicKeyCredential, data: ArrayBuffer): Bytes | null {
  const verified = !!(new Uint8Array(data)[32] & 4);
  return verified ? bytesOf(c.getClientExtensionResults().prf?.results?.first) : null;
}

/** The question the device is asked, which can be taken back. */
let pending: AbortController | null = null;
/** Takes it back: the page or the door that asked is left, the garden is open, or something else is asked. */
export function stopAsking(): void {
  pending?.abort();
  pending = null;
}
addEventListener('hashchange', stopAsking);

/**
 * Makes a passkey on this device. `prf`: null when the secret is only given at the next question (`ask`), as some do.
 * `who`: a passkey made with the same one takes the place of the first, so it is another for each that may be of use.
 * To be called from a click, before anything else that takes time.
 */
export async function make(
  garden: string,
  who: Bytes,
  label: string,
  have: string[],
): Promise<Omit<DeviceSecret, 'prf'> & { prf: Bytes | null }> {
  stopAsking();
  const c = (await navigator.credentials
    .create({
      publicKey: {
        // The same name in each: which one is shown depends on the password manager.
        rp: { id: location.hostname, name: label },
        user: { id: who, name: label, displayName: label },
        challenge: random(32),
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 },
          { type: 'public-key', alg: -257 },
        ],
        authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'required', userVerification: 'required' },
        excludeCredentials: have.map(id => ({ type: 'public-key', id: unb64(id) })),
        timeout: LONGEST,
        extensions: { prf: { eval: { first: prfInput(garden) } } },
      },
    })
    .catch(failed)) as PublicKeyCredential;
  const device = b64(new Uint8Array(c.rawId)),
    data = (c.response as AuthenticatorAttestationResponse).getAuthenticatorData(),
    prf = secretOf(c, data);
  if (!prf && !c.getClientExtensionResults().prf?.enabled) throw new NoPrf(true);
  // Named as it should be: `rename` leaves it alone.
  void firstTime(device);
  return { device, prf, synced: isSynced(data) };
}
/**
 * Asks one of these passkeys for its secret. To be called from a click. One question at a time: it takes back the one before.
 * `stays`: it is not taken back, since something under way waits for it (a passkey just made, a change of what opens a garden).
 */
export async function ask(garden: string, devices: string[], stays = false): Promise<DeviceSecret> {
  stopAsking();
  const asking = new AbortController(),
    { signal } = asking;
  if (!stays) pending = asking;
  const answer = navigator.credentials.get({
      signal,
      publicKey: {
        rpId: location.hostname,
        challenge: random(32),
        // On this device: no code to scan with another one.
        allowCredentials: devices.map(id => ({ type: 'public-key', id: unb64(id), transports: ['internal'] })),
        userVerification: 'required',
        timeout: LONGEST,
        extensions: { prf: { eval: { first: prfInput(garden) } } },
      },
    }) as Promise<PublicKeyCredential>,
    // Some browsers and password managers go on whatever the signal says: the page does not wait for them.
    left = new Promise<never>((_, no) => signal.addEventListener('abort', () => no(new Aborted())));
  // What they give too late is wiped, and of no use.
  void answer
    .then(c => signal.aborted && secretOf(c, (c.response as AuthenticatorAssertionResponse).authenticatorData)?.fill(0))
    .catch(() => {});
  const c = await Promise.race([answer.catch(failed), left]).finally(() => {
    if (pending === asking) pending = null;
  });
  const { authenticatorData: data, userHandle } = c.response as AuthenticatorAssertionResponse,
    prf = secretOf(c, data);
  if (!prf) throw new NoPrf();
  return {
    device: b64(new Uint8Array(c.rawId)),
    prf,
    synced: isSynced(data),
    user: userHandle ? (new Uint8Array(userHandle) as Bytes) : undefined,
  };
}

const LAST = 'pissenlit-ask';
/** How it went in this browser the last time: a garden opened, nothing was given or it opened nothing, or no secret (NoPrf). */
export type Last = 'yes' | 'no' | 'cannot';
/** What the browser refused to keep: good until the page is left. */
let unkept: Last | null = null;
export function lastTime(): Last | null {
  if (unkept) return unkept;
  try {
    const kept = localStorage.getItem(LAST);
    return kept === 'yes' || kept === 'no' || kept === 'cannot' ? kept : null;
  } catch {
    return null;
  }
}
/** Kept as one word, of this browser only: neither the passkey nor the garden is in it. Null forgets it (session.ts). */
export function setLast(l: Last | null): void {
  unkept = null;
  try {
    if (l) localStorage.setItem(LAST, l);
    else localStorage.removeItem(LAST);
  } catch {
    unkept = l;
  }
}
/**
 * Whether the passkey comes before the passphrase: where it opened a garden, and, while nothing is known, on a phone or a
 * tablet, where it mostly does. On a computer it is often a window to close before one can type.
 */
export const keyFirst = (): boolean => {
  const l = lastTime();
  return l ? l === 'yes' : matchMedia('(pointer: coarse)').matches;
};

const NAMED = 'pissenlit-key-names';
/** Whether this browser has not named this passkey yet; it has, from now on. A mark is kept, not the passkey's id. */
async function firstTime(device: string): Promise<boolean> {
  try {
    const mark = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', unb64(device))).subarray(0, 9)),
      all = JSON.parse(localStorage.getItem(NAMED) ?? '[]') as string[];
    if (all.includes(mark)) return false;
    localStorage.setItem(NAMED, JSON.stringify([...all, mark].slice(-50)));
    return true;
  } catch {
    // Not known: a name someone chose since would be written over each time.
    return false;
  }
}
/** Not one that an extension put in its place, bound or wrapped: what a password manager would change with it is not known. */
const isBrowsers = (f: unknown): boolean =>
  typeof f === 'function' &&
  /^function signalCurrentUserDetails\(\)\s*\{\s*\[native code\]\s*\}$/.test(Function.prototype.toString.call(f).trim());
/**
 * Gives a passkey made under an older name (« Pissenlit ») the present one, where the browser can: once, so that a name the
 * person chose stays. Only by the browser's own function. It only changes the words shown; the signals that make a password manager hide or remove passkeys are
 * never sent. Nothing waits for it, and a failure says nothing.
 */
export async function rename({ device, user }: DeviceSecret, name: string): Promise<void> {
  const Key = globalThis.PublicKeyCredential as unknown as
    | { signalCurrentUserDetails?: (o: Record<string, string>) => Promise<void> }
    | undefined;
  if (!user || !Key || !isBrowsers(Key.signalCurrentUserDetails) || !(await firstTime(device))) return;
  try {
    await Key.signalCurrentUserDetails!({ rpId: location.hostname, userId: b64(user), name, displayName: name });
  } catch {}
}
/** What the list calls a passkey made here, for a start: where it was made, since it may open elsewhere too. */
export const madeHere = (): string => {
  const device = deviceName();
  return device && tx('garden.deviceFrom', { device });
};
/** This device, or nothing when it does not say. */
export function deviceName(): string {
  const ua = navigator.userAgent;
  // An iPad says it is a Mac, but has a touch screen.
  if (/Macintosh/.test(ua)) return navigator.maxTouchPoints > 1 ? 'iPad' : 'Mac';
  return /iPhone|iPad|Android|Windows|CrOS|Linux/.exec(ua)?.[0].replace('CrOS', 'Chromebook') ?? '';
}
