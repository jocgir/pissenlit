// Face ID, Touch ID, a fingerprint: a passkey that gives a secret (WebAuthn's PRF extension) which opens the garden's
// envelope. It is no screen in front of a key kept here: without the passkey's answer there is no key at all.
//
// The passkeys belong to this very host (rp.id), not to descaps.ca: no other site of the series can ask for their secret,
// and a sign-in by passkey for all of descaps.ca, whose rp.id would be « descaps.ca », will neither see them nor offer them.
// The other side of it: at another address they no longer answer (unless that address is named in this one's
// /.well-known/webauthn); the passphrase and the recovery code still open the garden there.
//
// The server checks nothing of WebAuthn, since the passkey signs nobody in: what it gives is the secret, never sent.
import { b64, prfInput, unb64, type Bytes } from './crypto.ts';
import type { DeviceSecret } from './vault.ts';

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

const LONGEST = 90_000;
const utf8 = (s: string): Bytes => new TextEncoder().encode(s);
const challenge = (): Bytes => crypto.getRandomValues(new Uint8Array(32));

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
  if (name === 'NotAllowedError' || name === 'AbortError') throw new NotGiven();
  throw e;
};
/** The secret, only from an answer for which the person was verified. */
function secretOf(c: PublicKeyCredential, data: ArrayBuffer): Bytes | null {
  const verified = !!(new Uint8Array(data)[32] & 4),
    first = c.getClientExtensionResults().prf?.results?.first;
  if (!verified || !first) return null;
  const from = first instanceof ArrayBuffer ? new Uint8Array(first) : new Uint8Array(first.buffer, first.byteOffset, first.byteLength),
    secret = from.slice();
  from.fill(0);
  return secret.length === 32 ? secret : null;
}

/**
 * Makes a passkey on this device. `prf`: null when the secret is only given at the next question (`ask`), as some do.
 * To be called from a click, before anything else that takes time.
 */
export async function make(garden: string, guest: boolean, label: string, have: string[]): Promise<{ device: string; prf: Bytes | null }> {
  const c = (await navigator.credentials
    .create({
      publicKey: {
        rp: { id: location.hostname, name: 'Pissenlit' },
        // The same person's for the same garden: one made again replaces the useless one, and the guest's is not the owner's.
        user: { id: utf8(`${guest ? 'guest' : 'garden'}:${garden}`), name: label, displayName: label },
        challenge: challenge(),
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
    prf = secretOf(c, (c.response as AuthenticatorAttestationResponse).getAuthenticatorData());
  if (!prf && !c.getClientExtensionResults().prf?.enabled) {
    forget(device);
    throw new NoPrf(true);
  }
  return { device, prf };
}
/** Asks one of these passkeys for its secret. To be called from a click. */
export async function ask(garden: string, devices: string[]): Promise<DeviceSecret> {
  const c = (await navigator.credentials
    .get({
      publicKey: {
        rpId: location.hostname,
        challenge: challenge(),
        // On this device: no code to scan with another one.
        allowCredentials: devices.map(id => ({ type: 'public-key', id: unb64(id), transports: ['internal'] })),
        userVerification: 'required',
        timeout: LONGEST,
        extensions: { prf: { eval: { first: prfInput(garden) } } },
      },
    })
    .catch(failed)) as PublicKeyCredential;
  const prf = secretOf(c, (c.response as AuthenticatorAssertionResponse).authenticatorData);
  if (!prf) throw new NoPrf();
  return { device: b64(new Uint8Array(c.rawId)), prf };
}
/** Tells this device's passwords that a passkey is of no use any more, where the browser knows how. */
export function forget(device: string): void {
  const api = globalThis.PublicKeyCredential as unknown as {
    signalUnknownCredential?: (x: { rpId: string; credentialId: string }) => Promise<void>;
  };
  void api?.signalUnknownCredential?.({ rpId: location.hostname, credentialId: device }).catch(() => {});
}
/** What to call this device, for a start. */
export function deviceName(): string {
  const ua = navigator.userAgent;
  // An iPad says it is a Mac, but has a touch screen.
  if (/Macintosh/.test(ua)) return navigator.maxTouchPoints > 1 ? 'iPad' : 'Mac';
  return /iPhone|iPad|Android|Windows|CrOS|Linux/.exec(ua)?.[0].replace('CrOS', 'Chromebook') ?? '';
}
