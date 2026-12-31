// The garden's encryption: WebCrypto only, and nothing of the page, so that the tests run this very code.
//
// The keys (format 1), each a random AES-256-GCM key or derived as said:
//   passphrase --PBKDF2-SHA-256--> key --encrypts--> master key
//   recovery code --HKDF-SHA-256--> key --encrypts--> master key
//   a passkey's PRF secret --HKDF-SHA-256--> key --encrypts--> master key (the owner's passkey), or data key (the guest's)
//   master key --encrypts--> the master key of each other locked category, which has its own data keys and its own guest
//   master key --encrypts--> data key (one per « generation »; ending someone's access makes a new one)
//   data key --encrypts--> the index, the entries, the photos, the messages of a discussion (said.ts); a journal, within its entry, is first under
//     the master key, as is where the entry or the category comes from: it would tell a guest that there are others
//   invitation code (in the link, or typed) --HKDF-SHA-256--> key --encrypts--> data key; then, for the guest, one of these:
//     their passphrase --PBKDF2--> key, a passkey's secret --HKDF--> key, or their own garden's master key --encrypts--> data key
// A guest never holds a master key of the garden they are invited to: a new data key is out of their reach, as are the owner's other locked categories, and the
// owner keeps the same passphrase and code.
//
// Encrypted bytes: format (1 byte) · IV (12 bytes, random each time) · AES-GCM's output (with its 16-byte tag). What they are
// (kind, garden, generation, id, version…) is authenticated with them: moved elsewhere, they no longer open.
import { GARDEN, isGardenId, type PassSlot } from '../../../shared/garden.ts';

export type Bytes = Uint8Array<ArrayBuffer>;
const FORMAT = 1;
const subtle = crypto.subtle;
const utf8 = new TextEncoder();

/** The wrong passphrase or code, or bytes changed, moved or cut: AES-GCM does not say which. */
export class Unopened extends Error {}

export const random = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));
export function b64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
export const unb64 = (s: string): Bytes => {
  try {
    return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  } catch {
    throw new Unopened();
  }
};
export const newId = (): string => b64(random(12));

/** What some bytes are. JSON keeps the parts apart whatever they hold. */
export type Place = readonly [
  kind:
    | 'device'
    | 'guest-device'
    | 'device-name'
    | 'pass'
    | 'recovery'
    | 'data'
    | 'invite'
    | 'guest'
    | 'guest-own'
    | 'index'
    | 'entry'
    | 'journal'
    | 'photo'
    | 'draft'
    | 'ring'
    | 'own'
    | 'about'
    | 'kept'
    | 'seen'
    | 'message'
    | 'reads',
  garden: string,
  ...more: (string | number)[],
];
const context = (p: Place): Bytes => utf8.encode(JSON.stringify(['pissenlit-garden', FORMAT, ...p]));

export async function seal(key: CryptoKey, what: Place, clear: Bytes): Promise<Bytes> {
  const iv = random(12),
    out = new Uint8Array(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: context(what) }, key, clear)),
    all = new Uint8Array(13 + out.length);
  all[0] = FORMAT;
  all.set(iv, 1);
  all.set(out, 13);
  return all;
}
export async function unseal(key: CryptoKey, what: Place, sealed: Bytes): Promise<Bytes> {
  if (sealed[0] !== FORMAT || sealed.length < 29) throw new Unopened();
  try {
    return new Uint8Array(
      await subtle.decrypt({ name: 'AES-GCM', iv: sealed.subarray(1, 13), additionalData: context(what) }, key, sealed.subarray(13)),
    );
  } catch {
    throw new Unopened();
  }
}
/** JSON, filled up with spaces to whole kilobytes: its size says little of what it holds. */
export const sealJson = (key: CryptoKey, what: Place, x: unknown): Promise<Bytes> => {
  const text = utf8.encode(JSON.stringify(x)),
    full = new Uint8Array(Math.ceil((text.length + 1) / 1024) * 1024).fill(32);
  full.set(text);
  return seal(key, what, full);
};
/** `strict`: what is not text is refused, rather than mended into other words. */
export const unsealJson = async <T>(key: CryptoKey, what: Place, sealed: Bytes, strict = false): Promise<T> =>
  JSON.parse(new TextDecoder('utf-8', { fatal: strict }).decode(await unseal(key, what, sealed)));
/** What tells some encrypted bytes from any others, for the index. */
export const mark = async (sealed: Bytes): Promise<string> => b64(new Uint8Array(await subtle.digest('SHA-256', sealed)).subarray(0, 16));

/** A key the page can use but not read back. */
const aesKey = (raw: Bytes): Promise<CryptoKey> => subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
const hkdf = async (secret: Bytes, info: string): Promise<Bytes> =>
  new Uint8Array(
    await subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: utf8.encode('pissenlit-garden'), info: utf8.encode(info) },
      await subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']),
      256,
    ),
  );

/** Too short, too simple, or null when it will do. The database could be copied and tried at leisure: length is what counts. */
export function weakness(passphrase: string): 'short' | 'simple' | null {
  const p = passphrase.normalize('NFKC');
  if ([...p].length < 14) return 'short';
  return new Set(p.toLowerCase()).size < 7 || /^[\d\s.\-/]*$/.test(p) ? 'simple' : null;
}
async function passKey(passphrase: string, salt: Bytes, iterations: number): Promise<CryptoKey> {
  // The server must not make a passphrase cheap to guess, nor the page wait for ever.
  if (!(iterations >= GARDEN.minIterations && iterations <= GARDEN.maxIterations) || salt.length < 16) throw new Unopened();
  const from = await subtle.importKey('raw', utf8.encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, from, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
}
export async function lockWithPassphrase(passphrase: string, what: Place, raw: Bytes): Promise<PassSlot> {
  const salt = random(32),
    { iterations } = GARDEN;
  return { wrap: b64(await seal(await passKey(passphrase, salt, iterations), what, raw)), salt: b64(salt), iterations };
}
export const openWithPassphrase = async (passphrase: string, what: Place, s: PassSlot): Promise<Bytes> =>
  unseal(await passKey(passphrase, unb64(s.salt), s.iterations), what, unb64(s.wrap));

/** No I, L, O or U: read aloud or copied by hand, a code stays the same. 32 signs, so each is 5 random bits. */
const SIGNS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** A code of 140 random bits, in 7 groups of 4 signs: too many to guess, so it needs no slow derivation. */
export const newCode = (): string => Array.from(random(28), (x, i) => (i && i % 4 === 0 ? '-' : '') + SIGNS[x & 31]).join('');
/** A code as typed, made regular; null when it cannot be one. */
export function readCode(typed: string): string | null {
  const c = typed
    .toUpperCase()
    .replace(/[\s\-–—]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  return c.length === 28 && [...c].every(x => SIGNS.includes(x)) ? c : null;
}
const codeKey = async (code: string, what: Place): Promise<CryptoKey> => {
  const c = readCode(code);
  if (!c) throw new Unopened();
  return aesKey(await hkdf(utf8.encode(c), 'code:' + what[0]));
};
export const lockWithCode = async (code: string, what: Place, raw: Bytes): Promise<string> =>
  b64(await seal(await codeKey(code, what), what, raw));
export const openWithCode = async (code: string, what: Place, sealed: string): Promise<Bytes> =>
  unseal(await codeKey(code, what), what, unb64(sealed));
/** From an invitation's code, apart from the key it gives: shown to the server to accept, and nothing can be opened with it. */
export async function codeProof(code: string, garden: string): Promise<string> {
  const c = readCode(code);
  if (!c) throw new Unopened();
  return b64(await hkdf(utf8.encode(c), 'invite-proof:' + garden));
}

/** What a passkey is asked for (src/ui/garden/passkey.ts): the same for a garden always, so nobody chooses it. */
export const prfInput = (garden: string): Bytes => context(['device', garden]);
/** The key from what the passkey answers: 32 bytes that only it can give, for this garden and this passkey. */
const deviceKey = async (prf: Bytes, what: Place): Promise<CryptoKey> => {
  if (prf.length !== 32) throw new Unopened();
  return aesKey(await hkdf(prf, 'device:' + JSON.stringify(what)));
};
export const lockWithDevice = async (prf: Bytes, what: Place, raw: Bytes): Promise<string> =>
  b64(await seal(await deviceKey(prf, what), what, raw));
export const openWithDevice = async (prf: Bytes, what: Place, sealed: string): Promise<Bytes> =>
  unseal(await deviceKey(prf, what), what, unb64(sealed));

/** The owner's master key, ready to use: it opens the data keys and the drafts, and gives the token that changes ask for. */
export interface Master {
  key: CryptoKey;
  token: string;
}
export const useMaster = async (raw: Bytes): Promise<Master> => ({ key: await aesKey(raw), token: b64(await hkdf(raw, 'token')) });
export const useDataKey = aesKey;
/** From the data key: what the guest shows to set their passphrase. */
export const guestToken = async (raw: Bytes): Promise<string> => b64(await hkdf(raw, 'guest-token'));
export const checkId = (id: string): string => {
  if (!isGardenId(id)) throw new Unopened();
  return id;
};
