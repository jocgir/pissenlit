// The garden's rules and what its API sends and takes. The bytes are opaque to the server: only the page encrypts and
// decrypts them (src/ui/garden/crypto.ts).
import { LIMITS } from './dream.ts';

export const GARDEN = {
  /**
   * What an entry may hold (src/ui/garden/content.ts). A page that writes entries says which one it knows: one from before
   * would drop what it does not know, so the server refuses its changes. To raise with any new field.
   */
  format: 12,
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
  /** A message encrypted: LIMITS.message characters, however they are written in JSON, and what encryption adds. */
  messageBytes: 13 * 1024 + 29,
  /** Messages and reactions, which the server cannot tell apart, that each of the two writes with one dream; and in bytes, those of a person's gardens together, and of every garden. */
  messages: 300,
  /** How many of both one person sends in a minute and in a day, in all gardens: as many as on readable dreams, where each has its own count. */
  sendsMinute: LIMITS.messagesMinute + LIMITS.reactionsMinute,
  sendsDay: LIMITS.messagesDay + LIMITS.reactionsDay,
  talkBytes: 20_000_000,
  allTalkBytes: 60_000_000,
  /** What an entry holds at most once some are copied to it: a readable dream's 500 messages, with their reactions, and what is written since. */
  talkEntry: 2200,
  /** Messages in one answer, encrypted again in one request, and copied in one: a value or more each, and D1 takes 100. */
  talkPage: 200,
  talkPageBytes: 400_000,
  talkBatch: 40,
  talkCopies: 25,
  /** How far someone has read, encrypted. */
  readsBytes: 32 * 1024 + 29,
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
  /** For those removed: the last message its owner accepted to lose (its `pos`). One said since refuses it all (garden.talkNew). */
  heard?: { entry: string; last: number }[];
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
  /**
   * Whether the owner was told that there are messages here, which whoever comes will read. When there are and they were not, nobody
   * is invited; absent, the page is from before there were any.
   */
  told?: boolean;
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
/**
 * A message of a discussion, or a reaction to one or to the dream: which of them, only what is encrypted says. `guest`: written by the guest's token, not by the owner's. `since`: the data key it was written
 * under: only the present guest has the present one; 0 when put back from a backup. `how`: 0 written here; copied by the owner's
 * page, 1 with a dream that moved, 2 from a backup.
 */
export interface SealedMessage {
  id: string;
  entry: string;
  pos: number;
  guest: 0 | 1;
  since: number;
  how: 0 | 1 | 2;
  created: string;
  data: string;
}
/** GET /api/garden/:id/messages?after=<pos>: the messages after that one, by pages. A guest gets nothing of a deleted entry. */
export interface TalkPage {
  gen: number;
  /** Whether someone else reads them now: without anyone, nobody writes. */
  shared: boolean;
  messages: SealedMessage[];
  /** Not all of them are here: the rest is asked for after the last one. */
  more: boolean;
  /** With the last page: the pos of all there are, so that one erased goes; and the entries whose discussion is closed. */
  there: number[];
  closed: string[];
  /** How far I have read, encrypted. */
  reads: string | null;
}
/** POST /api/garden/:id/messages. Sent again as it was, it is there once. */
export interface MessageInput {
  format: number;
  gen: number;
  id: string;
  entry: string;
  data: string;
}
/** PUT /api/garden/:id/reads; `was`: as it was read. */
export interface ReadsInput {
  was: string | null;
  data: string;
}
/** Where messages that are copied come from: a dream in clear of mine, an entry of another of my gardens, or a backup. */
export type TalkSource = { dream: string } | { garden: string; of: string } | { backup: true };
/** GET /api/garden/:id/incoming?dream=… or ?garden=…&of=…: what would come with a dream that moves into this garden. */
export interface IncomingView {
  count: number;
  /** Whether all of them are the owner's or the present guest's, someone of their groups: else none can come. */
  kept: boolean;
  /** The last one: its id for a dream in clear, its pos for an entry; null when there is none. */
  last: string | number | null;
  /** Whether its discussion is closed: it stays so. */
  closed: boolean;
  /** When an entry last changed or was brought back; null for a dream in clear. What was copied from it before is of another time. */
  touched: string | null;
  /** Of a dream in clear, when they are kept: this garden's owner opens an entry's by themselves. */
  messages: { id: string; guest: 0 | 1; text: string; created: string }[];
  /**
   * The reactions to a dream in clear and to its messages, with the last one; null for an entry, where they count as messages.
   * `kept`: all of them, and all the messages, are the owner's or the present guest's.
   */
  reactions: {
    count: number;
    kept: boolean;
    last: string | null;
    all: { id: string; on: string | null; guest: 0 | 1; emoji: string; created: string }[];
  } | null;
}
/**
 * POST /api/garden/:id/messages/copies: the owner's page puts messages with an entry. The author of one that moves is read from
 * where it is, by the server; from a backup, `guest` is what the page says, and is shown so.
 */
export interface CopiesInput {
  format: number;
  gen: number;
  entry: string;
  source: TalkSource;
  messages: { id: string; from: string; guest: 0 | 1; data: string }[];
}
/** PUT /api/garden/:id/rotation/messages: messages under the next data key, once their entries are. */
export interface TalkRotation {
  format: number;
  rotation: string;
  messages: { id: string; data: string }[];
}
/** The name of what follows the # in the link of an invitation. */
export const GARDEN_LINK = 'i';
