// The garden's rules and what its API sends and takes. The bytes are opaque to the server: only the page encrypts and
// decrypts them (src/ui/garden/crypto.ts).
export const GARDEN = {
  /**
   * What an entry may hold (src/ui/garden/content.ts). A page that writes entries says which one it knows: one from before
   * would drop what it does not know, so the server refuses its changes. To raise with any new field.
   */
  format: 10,
  /** Of an entry: LIMITS.photos of the dream, and as many of each of the LIMITS.times it came true. */
  photos: 372,
  entries: 500,
  /** Entries written in one request: a few statements each, and D1 limits those of a request. */
  batch: 10,
  /** An entry encrypted: a dream's words, its steps and a long journal. The page says when it is too much. Raised with
   * `kept` and `told` (formats 3, 7 and 8), so that the longest from before can still be written again. */
  entryBytes: 206_100,
  /** Room for all the entries, and for some three thousand deleted within binDays. Raised with the positions (format 10). */
  indexBytes: 264_000,
  /** A photo of LIMITS.photoBytes, and what encryption adds. */
  photoBytes: 1_000_029,
  /** All the photos of a person's gardens together (those turned off lately too), about sixty… */
  totalBytes: 20_000_000,
  /** …and every garden's: apart from the dreams' photos (LIMITS.allBytes), in the same database. */
  allBytes: 60_000_000,
  binDays: 30,
  inviteDays: 7,
  /** Invitations of an account in a day, to anyone. */
  invites: 20,
  /** Locked categories of a person, beside the first one. */
  ring: 10,
  /** Passkeys that open a garden, for its owner and as many for its guest. */
  devices: 10,
  /** PBKDF2's iterations: for a new passphrase, and what the page and the server accept. */
  iterations: 1_000_000,
  minIterations: 600_000,
  maxIterations: 10_000_000,
} as const;

/** An id made by the page: 16 characters of base64url (96 random bits). */
export const isGardenId = (x: unknown): x is string => typeof x === 'string' && /^[\w-]{16}$/.test(x);
/** A passkey's credential id, in base64url: at most 1023 bytes, says WebAuthn. */
export const isDeviceId = (x: unknown): x is string => typeof x === 'string' && /^[\w-]{16,1364}$/.test(x);
/** The header that carries the token derived from the master key. */
export const TOKEN_HEADER = 'x-garden-token';

// Every « bytes » below is in base64url.
/** A key encrypted by a passphrase's key. */
export interface PassSlot {
  wrap: string;
  salt: string;
  iterations: number;
}
/** A passkey that opens the garden: a key encrypted by the secret it gives, and the device's name, encrypted too. */
export interface DeviceSlot {
  id: string;
  wrap: string;
  name: string;
  created: string;
}
export interface GardenGuest {
  /** The member of one of the owner's groups; empty for someone invited by an address. */
  member: string;
  /** Invited by an address, which is not said: theirs until the owner ends it, with no group in common. */
  byMail: boolean;
  /** Empty when they are no longer in the owner's groups: they then see nothing; and always for someone invited by an address. */
  name: string;
  state: 'invited' | 'expired' | 'open' | 'ended';
}
/** My garden: what opens it. */
export interface GardenView {
  id: string;
  gen: number;
  rev: number;
  keysRev: number;
  pass: PassSlot;
  recovery: string;
  dataKey: string;
  guest: GardenGuest | null;
  /** My passkeys; the guest's are theirs to see. */
  devices: DeviceSlot[];
}
/** The same key, encrypted by the master key of the guest's own garden, whose id it says: opening that one opens this. */
export interface MineSlot {
  garden: string;
  wrap: string;
}
/**
 * Someone's garden opened to me. `invite`: still to accept with the link or the code they give me; else what opens it: my
 * passphrase, my passkeys, or my own garden. None of them any more: only another invitation does.
 */
export interface GuestView {
  id: string;
  name: string;
  gen: number;
  invite: string | null;
  /** Invited by my address, not as a person of a group. */
  byMail: boolean;
  pass: PassSlot | null;
  devices: DeviceSlot[];
  mine: MineSlot | null;
}
/** GET /api/garden */
export interface GardensView {
  mine: GardenView | null;
  /** My gardens turned off, which can still be brought back. */
  off: { id: string; deleted: string }[];
  others: GuestView[];
}
export interface SealedEntry {
  id: string;
  version: number;
  data: string;
}
/** GET /api/garden/:id/entries. Deleted ones are there for the owner only. */
export interface EntriesView {
  gen: number;
  rev: number;
  index: string;
  /** For the owner: the data key may have changed since the garden was opened. */
  dataKey: string | null;
  entries: SealedEntry[];
}
/** Another locked category of mine: its master key, encrypted by the root's. */
export interface RingView {
  id: string;
  gen: number;
  rev: number;
  ring: string;
  dataKey: string;
  guest: GardenGuest | null;
}
/** GET /api/garden/:root/ring, once the root is open: nothing else tells that there are others. */
export interface RingsView {
  /** What the owner alone keeps of them, encrypted by the root's master key; null before anything is kept. */
  own: string | null;
  gen: number;
  guest: GardenGuest | null;
  others: RingView[];
  /** Those turned off, which can still be brought back. */
  off: (RingView & { deleted: string; index: string })[];
}
/** POST /api/garden/:root/ring; `token`: the new one's, as the header has the root's. */
export interface RingInput {
  id: string;
  ring: string;
  dataKey: string;
  index: string;
  token: string;
}
/** PUT /api/garden/:root/own; `was`: as it was read, so that another device's is not written over. */
export interface OwnInput {
  was: string | null;
  own: string;
}
/** POST /api/garden */
export interface GardenInput {
  id: string;
  pass: PassSlot;
  recovery: string;
  dataKey: string;
  index: string;
}
/** PUT /api/garden/:id/keys: a new passphrase or a new recovery code, or both. */
export interface KeysInput {
  keysRev: number;
  pass?: PassSlot;
  recovery?: string;
}
/** POST /api/garden/:id/devices: one more passkey, mine. `gen`: the data key in use, which is the one a guest's holds. */
export interface DeviceInput {
  id: string;
  gen: number;
  wrap: string;
  name: string;
}
/** POST /api/garden/:id/changes: all of it or nothing, and only on the revision it was made from. */
export interface ChangesInput {
  format: number;
  gen: number;
  rev: number;
  index: string;
  /** Entries written; `photos`: all the ids of each one's photos (sent before). */
  put?: (SealedEntry & { photos: string[] })[];
  remove?: string[];
  restore?: string[];
  /** Entries that no longer open, given up: erased, if they are there at all. */
  forget?: string[];
}
/** POST /api/garden/:id/rotation. `gen`: the key to replace; when it already is, nobody's access ends. */
export interface RotationStart {
  gen: number;
}
/** POST /api/garden/:id/guest */
export type InviteInput = Whom & {
  gen: number;
  invite: string;
  /** Derived from the code, for the guest to show with it; the server keeps its SHA-256. */
  proof: string;
  /** What the guest will show to set their passphrase: derived from the data key, which the invitation opens. */
  token: string;
};
/** My partner, as a person of one of my groups; anyone, by an address; or whoever already is the guest, once more. */
export type Whom = { member: string } | { email: string } | { again: true };
/**
 * PUT /api/garden/:id/guest: how the guest opens it, one way at a time. A passphrase, a first time (with the invitation) or
 * changed; a passkey, with the invitation; their own garden, which takes the place of all the other ways. `proof`: with an invitation, what its code gives.
 */
export type AcceptInput = { gen: number; proof?: string } & (
  | { pass: PassSlot }
  | { device: Omit<DeviceInput, 'gen'> }
  | { mine: MineSlot }
);
/** PUT /api/garden/:id/rotation: entries under the next data key; then POST …/rotation/finish. */
export interface RotationInput {
  format: number;
  rotation: string;
  entries: SealedEntry[];
}
export interface RotationEnd {
  format: number;
  rotation: string;
  rev: number;
  dataKey: string;
  index: string;
}
/** The name of what follows the # in the link of an invitation. */
export const GARDEN_LINK = 'i';
