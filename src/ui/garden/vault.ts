// An open garden: its keys, held in memory only, and what is done with them. Nothing here touches the page, so that the
// tests run this very code against the real server. The rules of the encryption are in crypto.ts.
import type {
  AcceptInput,
  ChangesInput,
  DeviceInput,
  DeviceSlot,
  EntriesView,
  GardensView,
  GardenView,
  CopiesInput,
  GuestView,
  IncomingView,
  InviteInput,
  MessageInput,
  OwnInput,
  ReadsInput,
  RingInput,
  RingsView,
  RingView,
  RotationStart,
  SealedEntry,
  SealedMessage,
  TalkPage,
  TalkRotation,
  Whom,
} from '../../../shared/garden.ts';
import { isReaction } from '../../../shared/reactions.ts';
import { GARDEN } from '../../../shared/garden.ts';
import type { Note } from '../../../shared/api.ts';
import { compareRanks, isDrawing, LIMITS, rankOf, readOdds, toCome, type Drawing, type Odds } from '../../../shared/dream.ts';
import { alike, asShot, clean, type Content, type PhotoItem, same, type Shot, toldOf, withPhotos, type Words } from './content.ts';
import {
  b64,
  codeProof,
  guestToken,
  lockWithCode,
  lockWithDevice,
  lockWithPassphrase,
  mark,
  newCode,
  newId,
  openWithCode,
  openWithDevice,
  openWithPassphrase,
  random,
  seal,
  sealJson,
  unb64,
  Unopened,
  unseal,
  unsealJson,
  useDataKey,
  useMaster,
  type Bytes,
  type Master,
  type Place,
} from './crypto.ts';

import {
  byEntry,
  cleanReads,
  copyId,
  furthest,
  openAll,
  openSaid,
  sameHand,
  sealSaid,
  standing,
  Unheard,
  Untold,
  type Bound,
  type Heard,
  type Leaving,
  type Reads,
  type Said,
} from './said.ts';

/** How requests are sent; `token`: what shows that the garden is open. A refusal is an error with the server's `code`. */
export interface Wire {
  call<T>(method: string, path: string, body?: unknown, token?: string): Promise<T>;
  /** Raw bytes: GET without a body, else PUT. */
  bytes(path: string, body?: Bytes, token?: string): Promise<Bytes>;
}
/** The highest revision this device saw of a garden, to tell when the server gives back an older one. */
export interface Seen {
  get(garden: string): number;
  set(garden: string, rev: number): void;
  /** Those of its owner's other locked categories, encrypted together: neither their ids nor how many they are. */
  sealed?: { get(garden: string): string | null; set(garden: string, marks: string): void };
}

export interface Entry {
  id: string;
  version: number;
  content: Content;
  /** When it was deleted. */
  deleted?: string;
}
/**
 * What a change sends, the index after it, and what it does here once made. `entry`: one as it will then be; `shows`: whether the
 * priorities will be shown, when it changes that.
 */
type Make = () => Promise<{
  send: Omit<ChangesInput, 'format' | 'gen' | 'rev' | 'index'>;
  index: Index;
  done: () => void;
  entry?: Entry;
  shows?: boolean;
} | null>;
type Line = [version: number, mark: string];
/** `place`: the position among the priorities, for a guest: blank when it is not shown, and always as long. */
type Live = [...Line, place?: string];
const PLACE = 4;
const NOWHERE = ' '.repeat(PLACE);
/** What the garden holds, encrypted and changed with each entry: a missing, older or foreign one is noticed. */
interface Index {
  live: Record<string, Live>;
  bin: Record<string, [...Line, deleted: string]>;
  /** What is said of the category itself. */
  name?: string;
  drawing?: Drawing;
  /** What its owner alone reads (Apart), encrypted by the master key: always there, so that it says nothing by itself. */
  own?: string;
}
interface Apart {
  /** The category in clear whose dreams are coming in, until all of them have; the one its own are going to. */
  from?: string;
  leaving?: string;
  /** For one brought back from a backup: which garden it was. */
  origin?: string;
  /** Whether whoever it is open to sees the priorities. */
  ranks?: 'shown';
}
export type About = Pick<Index, 'name' | 'drawing'> & Apart;
/** The index of a category that says this of itself, `was` being what it holds. */
async function indexed(master: CryptoKey, garden: string, { name, drawing, ...apart }: About, was?: Index): Promise<Index> {
  const { name: _, drawing: __, ...rest } = was ?? { live: {}, bin: {} };
  return {
    ...rest,
    ...(name ? { name } : {}),
    ...(drawing ? { drawing } : {}),
    own: b64(await sealJson(master, ['about', garden], apart)),
  };
}

/** Another device changed (or deleted: null) the entry since it was read here. */
export class Conflict extends Error {
  theirs: Entry | null;
  constructor(theirs: Entry | null) {
    super('conflict');
    this.theirs = theirs;
  }
}
/** Something of the garden does not open: what was asked would lose it. */
export class Damaged extends Error {}
/** The server gave an older garden than one seen here: nothing is written over it until it is accepted. */
export class Older extends Error {}

const codeOf = (e: unknown): string => (e as { code?: string })?.code ?? '';
/** No answer that says anything: the change may have been made or not. */
export const unsure = (e: unknown): boolean => !codeOf(e) || codeOf(e) === 'request.serverError';
/** The key is in its new place, for good: only reading what it opens failed. Nothing is to be done again. */
export class Unread extends Error {
  why: unknown;
  constructor(why: unknown) {
    super((why as Error)?.message ?? 'unread');
    this.why = why;
  }
}
const TRIES = 4;
/** More words than an entry can hold. */
const tooLong = (): Error => Object.assign(new Error(), { code: 'garden.tooLong' });
const refusal = (code: string): Error => Object.assign(new Error(), { code });
/** The garden is no longer as it was read. */
const changed = (): Error => Object.assign(new Error(), { code: 'garden.changed' });
/** What trying again does not change. */
const STOP = [Damaged, Older, Unopened, Unheard];

/**
 * An entry as it is encrypted: its journal within it, under the master key, which a guest does not have; and where it comes
 * from, how likely it is and its place (`kept`), which are not theirs to know. That one is always there, so that it says nothing
 * by itself; so is `told`, how likely it is when its owner shows it, blank otherwise and always as long.
 */
/** What the owner alone reads. `said`, `shown`: how likely it is, and whether that is shown, as long whatever they are. */
type From = Pick<Content, 'origin' | 'moved' | 'rank'>;
type Kept = From & { said?: string; shown?: 0 | 1; odds?: Odds };
type Packed = Omit<Content, 'notes'> & { journal?: string; kept?: string; told?: string };
/** Its size says nothing either: a guest sees it, and one word is longer than another. */
const KEPT = 256;
const TOLD = 16;
const tell = (o?: Odds): string => (o ? `${o.level} ${o.theme}` : '').padEnd(TOLD);
function hear(said = ''): Odds | undefined {
  const [level, theme] = said.split(' ');
  return readOdds({ level: Number(level), theme }) ?? undefined;
}
async function pack(master: CryptoKey, garden: string, id: string, c: Content): Promise<Packed> {
  const { notes, origin, moved, odds, oddsShown, rank, ...x } = c,
    from = { origin, moved, rank, said: tell(odds), shown: oddsShown ? 1 : 0 } satisfies Kept,
    fill = KEPT - (new TextEncoder().encode(JSON.stringify({ ...from, fill: '' })).length % KEPT),
    kept = b64(await sealJson(master, ['kept', garden, id], { ...from, fill: ' '.repeat(fill) }));
  return {
    ...x,
    kept,
    told: tell(toldOf(c)),
    ...(notes.length ? { journal: b64(await sealJson(master, ['journal', garden, id], notes)) } : {}),
  };
}
/**
 * Opens every entry an index names. What does not open is counted, never dropped in silence. `master`: for their journals;
 * null for a guest.
 */
export async function openEntries(
  key: CryptoKey,
  master: CryptoKey | null,
  garden: string,
  gen: number,
  index: Index,
  sealed: { id: string; version: number; data: Bytes }[],
): Promise<{ entries: Entry[]; lost: string[] }> {
  const there = new Map(sealed.map(e => [e.id, e])),
    lost: string[] = [];
  const one = async (id: string, [version, m]: Line, deleted?: string): Promise<Entry[]> => {
    const e = there.get(id);
    try {
      if (!e || e.version !== version || (await mark(e.data)) !== m) throw new Unopened();
      const { journal, kept, told, ...x } = await unsealJson<Packed>(key, ['entry', garden, gen, id, version], e.data),
        notes = journal && master ? await unsealJson<Note[]>(master, ['journal', garden, id], unb64(journal)) : [],
        // `odds`: one written by format 7. A guest, who has no key to `kept`, has `told`.
        {
          said,
          shown,
          odds = hear(said),
          ...from
        }: Kept = kept && master
          ? await unsealJson<Kept>(master, ['kept', garden, id], unb64(kept))
          : master
            ? {}
            : { said: told, shown: 1 },
        content = clean({ ...x, ...from, odds, oddsShown: shown === 1, notes });
      return [{ id, version, content, ...(deleted ? { deleted } : {}) }];
    } catch {
      // A deleted one is erased by the server after 30 days (a day's margin: clocks differ).
      if (deleted && !e && Date.now() - Date.parse(deleted) > (GARDEN.binDays - 1) * 86_400_000) return [];
      lost.push(id);
      return [];
    }
  };
  const all = await Promise.all([
    ...Object.entries(index.live).map(([id, [v, m]]) => one(id, [v, m])),
    ...Object.entries(index.bin).map(([id, [v, m, when]]) => one(id, [v, m], when)),
  ]);
  return { entries: all.flat(), lost };
}

const path = (id: string, more = ''): string => `/garden/${encodeURIComponent(id)}${more}`;
/** `invite`: the garden of an invitation held here; one sent to an address of mine is told of only then. */
export const readGardens = (wire: Wire, invite?: string): Promise<GardensView> =>
  wire.call<GardensView>('GET', '/garden' + (invite ? '?invite=' + encodeURIComponent(invite) : ''));

/** Makes a garden, once its recovery code is known to be kept. */
export async function createGarden(wire: Wire, seen: Seen, passphrase: string, code: string, about: About = {}): Promise<Garden> {
  const id = newId(),
    master = random(32),
    data = random(32),
    use = await useMaster(master),
    key = await useDataKey(data),
    index = await indexed(use.key, id, about);
  const dataKey = b64(await seal(use.key, ['data', id, 1], data));
  await wire.call(
    'POST',
    '/garden',
    {
      id,
      pass: await lockWithPassphrase(passphrase, ['pass', id], master),
      recovery: await lockWithCode(code, ['recovery', id], master),
      dataKey,
      index: b64(await sealJson(key, ['index', id, 1, 1], index)),
    },
    use.token,
  );
  master.fill(0);
  data.fill(0);
  const g = new Garden(wire, seen, id, 1, key, use);
  await g.load();
  return g;
}

/** What a passkey answers: which one it is, and its secret for this garden. */
export interface DeviceSecret {
  device: string;
  prf: Bytes;
  /** Its password manager says that it keeps copies of it. */
  synced?: boolean;
  /** The passkey's own user id: what names it again (passkey.ts). */
  user?: Bytes;
}
/** After the name of a passkey that is synced: it shows nothing, so that a page that does not know it reads the name. */
const SYNCED = '\u2063';
const calledOf = (name: string, synced?: boolean): string => name.replaceAll(SYNCED, '').slice(0, 60) + (synced ? SYNCED : '');
/** What opens my garden: the passphrase, the recovery code, or a passkey. A backup has no passkey. */
export type Secret = { passphrase: string } | { code: string } | DeviceSecret;
function masterOf(v: Pick<GardenView, 'id' | 'pass' | 'recovery'> & { devices?: DeviceSlot[] }, s: Secret): Promise<Bytes> {
  if ('device' in s) return openWithDevice(s.prf, ['device', v.id, s.device], slotOf(v.devices ?? [], s));
  return 'code' in s ? openWithCode(s.code, ['recovery', v.id], v.recovery) : openWithPassphrase(s.passphrase, ['pass', v.id], v.pass);
}
function slotOf(devices: DeviceSlot[], s: DeviceSecret): string {
  const d = devices.find(x => x.id === s.device);
  // Taken out since.
  if (!d) throw new Unopened();
  return d.wrap;
}
/** What opens for me a garden I was invited to: my passphrase, a passkey, or my own garden, open. */
export type GuestSecret = { passphrase: string } | DeviceSecret | { mine: Garden };
/** The data key, as the guest gets it. */
async function dataOf(v: GuestView, s: GuestSecret): Promise<Bytes> {
  if ('mine' in s) return s.mine.openGuest(v);
  if ('device' in s) return openWithDevice(s.prf, ['guest-device', v.id, v.gen, s.device], slotOf(v.devices, s));
  if (!v.pass) throw new Unopened();
  return openWithPassphrase(s.passphrase, ['guest', v.id, v.gen], v.pass);
}

export async function openMine(wire: Wire, seen: Seen, v: GardenView, s: Secret): Promise<Garden> {
  const raw = await masterOf(v, s),
    use = await useMaster(raw);
  raw.fill(0);
  const g = new Garden(wire, seen, v.id, v.gen, await useDataKey(await unseal(use.key, ['data', v.id, v.gen], unb64(v.dataKey))), use);
  await g.load();
  return g;
}
async function openAsGuest(wire: Wire, seen: Seen, v: GuestView, raw: Bytes): Promise<Garden> {
  const g = new Garden(wire, seen, v.id, v.gen, await useDataKey(raw), null, await guestToken(raw));
  raw.fill(0);
  await g.load();
  return g;
}
export async function openTheirs(
  wire: Wire,
  seen: Seen,
  v: GuestView,
  s: string | Exclude<GuestSecret, { passphrase: string }>,
): Promise<Garden> {
  return openAsGuest(wire, seen, v, await dataOf(v, typeof s === 'string' ? { passphrase: s } : s));
}
/** What the code of an invitation opens, from the link or typed: the data key, to put under what will open it for me. */
export async function openInvite(v: GuestView, code: string): Promise<Bytes> {
  if (!v.invite) throw new Unopened();
  return openWithCode(code, ['invite', v.id, v.gen], v.invite);
}
/** How I choose to open it: my own passphrase, a passkey just made (and what to call the device), or my own garden, open. */
export type Way = { passphrase: string } | (DeviceSecret & { name: string }) | { mine: Garden };
/**
 * Accepts an invitation (with its `code`), or changes what opens a garden opened to me. The key given stays as it is, to try
 * again; without an answer, the server is asked whether it is done. Once it is, only an `Unread` can come out.
 */
export async function guestKey(wire: Wire, seen: Seen, v: GuestView, key: Bytes, way: Way, code?: string): Promise<Garden> {
  // A copy: the page may forget its own meanwhile, and zeros must not be encrypted in its place.
  const raw = key.slice();
  try {
    let send: AcceptInput, wrap: string;
    if ('mine' in way) {
      wrap = await way.mine.sealGuest(v, raw);
      send = { gen: v.gen, mine: { garden: way.mine.id, wrap } };
    } else if ('device' in way) {
      const at: Place = ['guest-device', v.id, v.gen, way.device];
      wrap = await lockWithDevice(way.prf, at, raw);
      const back = await openWithDevice(way.prf, at, wrap);
      if (b64(back) !== b64(raw)) throw new Damaged();
      back.fill(0);
      const name = b64(await sealJson(await useDataKey(raw), ['device-name', v.id, way.device], calledOf(way.name, way.synced)));
      send = { gen: v.gen, device: { id: way.device, wrap, name } };
    } else {
      const pass = await lockWithPassphrase(way.passphrase, ['guest', v.id, v.gen], raw);
      wrap = pass.wrap;
      send = { gen: v.gen, pass };
    }
    try {
      if (code) send.proof = await codeProof(code, v.id);
      await wire.call('PUT', path(v.id, '/guest'), send, await guestToken(raw));
    } catch (e) {
      if (!unsure(e)) throw e;
      // No answer: is it there?
      const is = (await readGardens(wire, v.id).catch(() => null))?.others.find(o => o.id === v.id);
      if (!is || ![is.pass?.wrap, is.mine?.wrap, ...is.devices.map(d => d.wrap)].includes(wrap)) throw e;
    }
    return await openAsGuest(wire, seen, v, raw).catch(e => {
      throw new Unread(e);
    });
  } finally {
    raw.fill(0);
  }
}
/** Accepts an invitation with the code its owner gave, and puts the data key under my own passphrase. */
export const acceptInvite = async (wire: Wire, seen: Seen, v: GuestView, code: string, passphrase: string): Promise<Garden> =>
  guestKey(wire, seen, v, await openInvite(v, code), { passphrase }, code);
/** Another way to open a garden opened to me, shown with one I have (`now`). Mine takes the place of all the others. */
export async function changeGuestWay(wire: Wire, seen: Seen, v: GuestView, now: GuestSecret, way: Way): Promise<Garden> {
  const raw = await dataOf(v, now);
  try {
    return await guestKey(wire, seen, v, raw, way);
  } finally {
    raw.fill(0);
  }
}
export const changeGuestPassphrase = (wire: Wire, seen: Seen, v: GuestView, now: string, next: string): Promise<Garden> =>
  changeGuestWay(wire, seen, v, { passphrase: now }, { passphrase: next });

/**
 * Another passphrase, another recovery code, or both. Only what surrounds the master key changes, in one write: when it
 * fails, what opened the garden still does.
 */
export async function changeKeys(wire: Wire, id: string, s: Secret, next: { passphrase?: string; code?: string }): Promise<void> {
  const mine = async (): Promise<GardenView> => {
    const v = (await readGardens(wire)).mine;
    if (v?.id !== id) throw new Unopened();
    return v;
  };
  const v = await mine(),
    raw = await masterOf(v, s),
    pass = next.passphrase === undefined ? undefined : await lockWithPassphrase(next.passphrase, ['pass', id], raw),
    recovery = next.code === undefined ? undefined : await lockWithCode(next.code, ['recovery', id], raw),
    { token } = await useMaster(raw);
  raw.fill(0);
  try {
    await wire.call('PUT', path(id, '/keys'), { keysRev: v.keysRev, pass, recovery }, token);
  } catch (e) {
    if (!unsure(e)) throw e;
    // No answer: is it there?
    const is = await mine().catch(() => null);
    if (!is || (pass && is.pass.wrap !== pass.wrap) || (recovery && is.recovery !== recovery)) throw e;
  }
}

export class Garden {
  readonly id: string;
  readonly owner: boolean;
  gen: number;
  rev = 0;
  entries = new Map<string, Entry>();
  bin = new Map<string, Entry>();
  /** What was noticed: entries that do not open or are not there, an index that does not open, an older garden than before. */
  wrong = { lost: [] as string[], index: false, older: false };
  #wire: Wire;
  #seen: Seen;
  #data: CryptoKey | null;
  #master: Master | null;
  /** What shows the server that the garden is open: the master key's token, or the guest's. */
  #token: string;
  /** The key itself, from the passphrase typed again until the passkey made just after encrypts it. */
  #raw: Bytes | null = null;
  #index: Index = { live: {}, bin: {} };
  #apart: Apart = {};
  #dataKey = '';
  /** The photos already sent for an entry: saved again after a failure, they keep their ids. */
  #sent = new WeakMap<Bytes, { entry: string; id: string; gen: number }>();
  #last: Promise<unknown> = Promise.resolve();
  /** The messages read, under which data key, and up to where: only what came since is asked for. */
  #said = new Map<string, Said>();
  #mute = new Map<string, SealedMessage>();
  /** The same by entry, in order; null: to be done again, once for all that ask. */
  #byEntry: Map<string, OfEntry> | null = null;
  #heard = { gen: 0, pos: 0 };
  /** Whether none of those the server has was missing the last time: read by pages, one may come back from the bin between two. */
  #whole = false;
  /** Those that `#tidy` asked to erase. */
  #tidied = new Set<string>();
  #closed = new Set<string>();
  #shared = false;
  #reads: Reads = {};
  /** As the server has it. */
  #marks: string | null = null;
  /** By entry, and by what a reaction is on, the last one whose sending is not known to be done: sent again, it is the same one. */
  #sending = new Map<string, { gen: number; text: string; send: MessageInput }>();

  constructor(wire: Wire, seen: Seen, id: string, gen: number, data: CryptoKey, master: Master | null, token = master?.token ?? '') {
    this.id = id;
    this.gen = gen;
    this.owner = !!master;
    this.#wire = wire;
    this.#seen = seen;
    this.#data = data;
    this.#master = master;
    this.#token = token;
  }
  /** Forgets the keys and all that was decrypted. */
  close(): void {
    this.#data = this.#master = null;
    this.#token = '';
    this.dropKey();
    this.#index = { live: {}, bin: {} };
    this.#apart = {};
    this.entries.clear();
    this.bin.clear();
    this.#hush();
    this.#sending.clear();
  }
  get #key(): CryptoKey {
    if (!this.#data) throw new Unopened();
    return this.#data;
  }
  get #mine(): Master {
    if (!this.#master) throw new Unopened();
    return this.#master;
  }

  /** What its owner calls it, if not « Garden ». */
  get name(): string | null {
    return this.#index.name || null;
  }
  get drawing(): Drawing {
    return isDrawing(this.#index.drawing) ? this.#index.drawing : 'sprout';
  }
  get about(): About {
    const { name, drawing } = this.#index;
    return { name, drawing, ...this.#apart };
  }
  /**
   * Says something else of it, encrypted with the rest; null: no longer. `gen`: only under that key. What is said for the person
   * it is open to is not for the next one, whether the key changed on another device or while this waited its turn.
   */
  async describe(what: { [K in keyof About]?: About[K] | null }, gen?: number): Promise<void> {
    let late = false;
    const all = Object.entries(what) as [keyof About, string | null | undefined][];
    await this.#change(async () => {
      // Asked at each try: it was read again in between.
      late = gen !== undefined && this.gen !== gen;
      if (late) return null;
      const is = this.about;
      if (all.every(([k, v]) => (is[k] ?? null) === (v || null))) return null;
      const about = Object.fromEntries(Object.entries({ ...is, ...what }).filter(([, v]) => v)) as About,
        { name: _, drawing: __, ...apart } = about;
      return {
        send: {},
        shows: !!apart.ranks,
        index: await indexed(this.#mine.key, this.id, about, this.#index),
        done: () => {
          this.#apart = apart;
        },
      };
    });
    if (late) throw changed();
  }

  // Someone else's garden, opened by mine: its data key under my master key, so that my passphrase, my recovery code and my
  // passkeys all open it, whatever becomes of them.

  async sealGuest(v: GuestView, raw: Bytes): Promise<string> {
    const { key } = this.#mine,
      at: Place = ['guest-own', v.id, v.gen],
      wrap = await seal(key, at, raw),
      back = await unseal(key, at, wrap);
    if (b64(back) !== b64(raw)) throw new Damaged();
    back.fill(0);
    return b64(wrap);
  }
  async openGuest(v: GuestView): Promise<Bytes> {
    if (v.mine?.garden !== this.id) throw new Unopened();
    return unseal(this.#mine.key, ['guest-own', v.id, v.gen], unb64(v.mine.wrap));
  }

  // The other locked categories: only the first one, which the passphrase opens, does this (ring.ts).

  rings(): Promise<RingsView> {
    return this.#wire.call<RingsView>('GET', path(this.id, '/ring'), undefined, this.#mine.token);
  }
  async #ringKeys(v: RingView): Promise<{ use: Master; data: CryptoKey }> {
    const raw = await unseal(this.#mine.key, ['ring', this.id, v.id], unb64(v.ring)),
      use = await useMaster(raw);
    raw.fill(0);
    return { use, data: await useDataKey(await unseal(use.key, ['data', v.id, v.gen], unb64(v.dataKey))) };
  }
  async openRing(v: RingView, seen: Seen): Promise<Garden> {
    const { use, data } = await this.#ringKeys(v),
      g = new Garden(this.#wire, seen, v.id, v.gen, data, use);
    await g.load();
    // Closed meanwhile.
    if (!this.#data) {
      g.close();
      throw new Unopened();
    }
    return g;
  }
  /** What one turned off was called. */
  async peekRing(v: RingView & { index: string }): Promise<About> {
    return unsealJson<Index>((await this.#ringKeys(v)).data, ['index', v.id, v.gen, v.rev], unb64(v.index));
  }
  /** The highest revisions this device saw of the others, by id. */
  async readSeen(): Promise<Record<string, number>> {
    const marks = this.#seen.sealed?.get(this.id);
    if (!marks) return {};
    const { key } = this.#mine;
    return unsealJson<Record<string, number>>(key, ['seen', this.id], unb64(marks)).catch(() => ({}));
  }
  async saveSeen(marks: Record<string, number>): Promise<void> {
    if (!this.#seen.sealed) return;
    const all = b64(await sealJson(this.#mine.key, ['seen', this.id], marks));
    this.#seen.sealed.set(this.id, all);
  }
  /** Makes another locked category: its keys are its own, and its master key is encrypted by this one's. */
  async addRing(about: About, seen: Seen): Promise<Garden> {
    const id = newId(),
      master = random(32),
      data = random(32),
      mine = this.#mine,
      use = await useMaster(master),
      key = await useDataKey(data),
      at: Place = ['ring', this.id, id],
      ring = await seal(mine.key, at, master),
      index = await indexed(use.key, id, about);
    // What would lose everything if it were wrong is checked before anything depends on it.
    if (b64(await unseal(mine.key, at, ring)) !== b64(master)) throw new Damaged();
    const send: RingInput = {
      id,
      ring: b64(ring),
      dataKey: b64(await seal(use.key, ['data', id, 1], data)),
      index: b64(await sealJson(key, ['index', id, 1, 1], index)),
      token: use.token,
    };
    master.fill(0);
    data.fill(0);
    try {
      await this.#wire.call('POST', path(this.id, '/ring'), send, mine.token);
    } catch (e) {
      // No answer: is it there?
      if (!unsure(e) || !(await this.rings().catch(() => null))?.others.some(o => o.id === id)) throw e;
    }
    const g = new Garden(this.#wire, seen, id, 1, key, use);
    await g.load();
    if (!this.#data) {
      g.close();
      throw new Unopened();
    }
    return g;
  }
  /** Turns one off as it is here: changed since on another device, it is not (garden.changed). */
  async dropRing({ id, rev }: Garden): Promise<void> {
    await this.#wire.call('DELETE', path(this.id, `/ring/${encodeURIComponent(id)}?rev=${rev}`), undefined, this.#mine.token);
  }
  /** Turns all of it off, but only when nothing is left in it nor beside it (garden.changed). */
  async turnOffEmpty(): Promise<void> {
    await this.#wire.call('DELETE', path(this.id, '?empty'), undefined, this.#mine.token);
  }
  async takeRing(id: string): Promise<void> {
    await this.#wire.call('POST', path(this.id, `/ring/${encodeURIComponent(id)}/restore`), {}, this.#mine.token);
  }
  /** What its owner alone keeps of all of them. Another device's is not written over: garden.changed. */
  async readOwn<T>(own: string): Promise<T> {
    return unsealJson<T>(this.#mine.key, ['own', this.id], unb64(own));
  }
  async saveOwn(was: string | null, x: unknown): Promise<string> {
    const { key, token } = this.#mine,
      own = b64(await sealJson(key, ['own', this.id], x));
    await this.#wire.call('PUT', path(this.id, '/own'), { was, own } satisfies OwnInput, token);
    return own;
  }

  /** One thing at a time: an index made from what is here must not go out after something else changed it. */
  #turn<T>(fn: () => Promise<T>): Promise<T> {
    const mine = this.#last.then(fn);
    this.#last = mine.catch(() => {});
    return mine;
  }
  /** Reads the garden as the server has it now, and checks all of it. */
  load(): Promise<void> {
    return this.#turn(() => this.#load());
  }
  async #load(): Promise<void> {
    const ask = (): Promise<EntriesView> => this.#wire.call<EntriesView>('GET', path(this.id, '/entries'), undefined, this.#master?.token),
      older = (x: EntriesView): boolean => x.rev < Math.max(this.rev, this.#seen.get(this.id));
    let v = await ask();
    // Another tab may have saved while this was on its way: only a second answer says so for good.
    if (older(v)) v = await ask();
    let key = this.#key;
    if (v.gen !== this.gen) {
      // The data key changed on another of my devices. A guest has no way to the new one.
      if (!v.dataKey) throw new Unopened();
      key = await useDataKey(await unseal(this.#mine.key, ['data', this.id, v.gen], unb64(v.dataKey)));
    }
    const wrong = { lost: [] as string[], index: false, older: older(v) };
    let index: Index = { live: {}, bin: {} },
      open: Entry[] = [];
    const sealed = v.entries.map(e => ({ ...e, data: unb64(e.data) }));
    try {
      index = await unsealJson<Index>(key, ['index', this.id, v.gen, v.rev], unb64(v.index));
    } catch {
      // Without its index, nothing can be changed any more, but what opens can still be read.
      wrong.index = true;
      for (const e of sealed) index.live[e.id] = [e.version, await mark(e.data)];
    }
    let apart: Apart = {};
    if (index.own && this.#master)
      try {
        apart = await unsealJson<Apart>(this.#master.key, ['about', this.id], unb64(index.own));
      } catch {
        wrong.index = true;
      }
    // A guest is not sent the deleted ones.
    const read = await openEntries(key, this.#master?.key ?? null, this.id, v.gen, this.owner ? index : { ...index, bin: {} }, sealed);
    // One the index does not name is not shown, but not kept quiet either.
    wrong.lost = [...read.lost, ...sealed.map(e => e.id).filter(id => !(id in index.live) && !(id in index.bin))];
    // Closed meanwhile: nothing comes back.
    if (!this.#data) throw new Unopened();
    open = read.entries;
    this.#data = key;
    this.#dataKey = v.dataKey ?? '';
    this.#index = index;
    this.#apart = apart;
    this.gen = v.gen;
    this.rev = v.rev;
    this.wrong = wrong;
    this.entries = new Map(open.filter(e => !e.deleted).map(e => [e.id, e]));
    this.bin = new Map(open.filter(e => e.deleted).map(e => [e.id, e]));
    if (!wrong.index && !wrong.older) this.#seen.set(this.id, v.rev);
  }

  /**
   * Makes a change on the garden as it is here; when another device changed something meanwhile, reads it and makes it again
   * on what is there now. `make` gives null when there is nothing left to do, and throws when it no longer can be done.
   */
  #change(make: Make): Promise<void> {
    return this.#turn(() => this.#changeNow(make));
  }
  async #changeNow(make: Make): Promise<void> {
    for (let i = 1; ; i++) {
      if (this.wrong.index) throw new Damaged();
      if (this.wrong.older) throw new Older();
      try {
        const c = await make();
        if (!c) return;
        const { gen, rev } = this,
          next = this.#placed(c.index, c.shows ?? !!this.#apart.ranks, c.entry),
          index = b64(await sealJson(this.#key, ['index', this.id, gen, rev + 1], next));
        await this.#wire.call('POST', path(this.id, '/changes'), { format: GARDEN.format, gen, rev, index, ...c.send }, this.#mine.token);
        // Closed meanwhile: it is saved, and nothing comes back here.
        if (!this.#data) return;
        this.rev = rev + 1;
        this.#index = next;
        c.done();
        this.#seen.set(this.id, this.rev);
        return;
      } catch (e) {
        if (e instanceof Conflict || e instanceof Unopened || i === TRIES || !(codeOf(e) === 'garden.changed' || unsure(e))) throw e;
        // When even this fails, the first reason is the one to say.
        await this.#load().catch(() => {
          throw e;
        });
      }
    }
  }

  /** The index with each position among the priorities, worked out anew each time: no gap says that something else was there. */
  #placed(index: Index, shows: boolean, changed?: Entry): Index {
    const of = (id: string): Content | undefined =>
        changed?.id === id ? changed.content : (this.entries.get(id) ?? this.bin.get(id))?.content,
      ranks = shows
        ? Object.keys(index.live)
            .flatMap(id => {
              const c = of(id);
              return c && toCome(c) ? [{ id, rank: rankOf({ ...c, id }) }] : [];
            })
            .sort((a, b) => compareRanks(a.rank, b.rank))
        : [],
      at = new Map(ranks.map(({ id }, i) => [id, String(i + 1).padStart(PLACE)]));
    return {
      ...index,
      live: Object.fromEntries(Object.entries(index.live).map(([id, [v, m]]) => [id, [v, m, at.get(id) ?? NOWHERE]])),
    };
  }
  /** An entry's position among the priorities, as a guest is told of it. */
  placeOf(id: string): number | undefined {
    return Number(this.#index.live[id]?.[2]) || undefined;
  }

  /**
   * Saves an entry read at version `base` (0: a new one). Its photos are sent first, encrypted: until the entry is saved with
   * them, nothing has changed. Throws a Conflict, and changes nothing, when the entry is no longer the one read. Tried again
   * after a failure, a new one is saved once only when its `id` (of newId) and the photos are the same. `gen`: the data key of
   * whoever was said to read it. No longer the one in use, nothing is sent (garden.changed): someone else would. `last`: asked
   * once all is ready, just before it goes; what it throws stops it.
   */
  async save(id: string | null, base: number, what: Words, photos: PhotoItem[], gen?: number, last?: () => Promise<void>): Promise<string> {
    const at = id ?? newId(),
      updated = new Date().toISOString(),
      sent: (Omit<Shot, 'is'> & { id: string; clear: Bytes | null; gen: number })[] = photos.map(asShot).map(({ is, ...more }) => ({
        ...more,
        ...(typeof is === 'string' ? { id: is, clear: null, gen: 0 } : { id: '', gen: 0, ...this.#before(at, is), clear: is }),
      }));
    const make: Make = async () => {
      if (gen !== undefined && this.gen !== gen) throw changed();
      const now = this.entries.get(at);
      if (now && sent.every(p => p.id) && same(now.content, withPhotos(what, sent, updated))) return null;
      if ((now?.version ?? 0) !== base || this.bin.has(at)) throw new Conflict(now ?? null);
      for (const p of sent)
        if (p.clear && p.gen !== this.gen) {
          // A new id each time: one whose answer was lost is swept by the server.
          p.id = newId();
          await this.#wire.bytes(
            path(this.id, `/photos/${p.id}?entry=${at}&gen=${this.gen}`),
            await seal(this.#key, ['photo', this.id, this.gen, p.id], p.clear),
            this.#mine.token,
          );
          p.gen = this.gen;
          this.#sent.set(p.clear, { entry: at, id: p.id, gen: p.gen });
        }
      const next = withPhotos(what, sent, updated),
        // A guest reads when it changed: not when it was put elsewhere among my priorities, nor given a word they do not get.
        content = now && alike(now.content, next) ? { ...next, updated: now.content.updated } : next,
        version = base + 1,
        data = await sealJson(this.#key, ['entry', this.id, this.gen, at, version], await pack(this.#mine.key, this.id, at, content));
      if (data.length > GARDEN.entryBytes) throw tooLong();
      await last?.();
      return {
        send: { put: [{ id: at, version, data: b64(data), photos: content.photos }] },
        index: { ...this.#index, live: { ...this.#index.live, [at]: [version, await mark(data)] } },
        entry: { id: at, version, content },
        done: () => this.entries.set(at, { id: at, version, content }),
      };
    };
    try {
      await this.#change(make);
    } catch (e) {
      // The server has erased photos sent long ago: they are sent again next time.
      if (codeOf(e) === 'garden.bad') for (const p of sent) if (p.clear) this.#sent.delete(p.clear);
      throw e;
    }
    return at;
  }
  #before(entry: string, photo: Bytes): { id: string; gen: number } | null {
    const s = this.#sent.get(photo);
    return s?.entry === entry ? { id: s.id, gen: s.gen } : null;
  }
  /** Saves as a new entry what could not be saved over another. Gives how many of its photos are no longer there. `gen`, `last`: see save. */
  async saveCopy(
    what: Words,
    photos: PhotoItem[],
    id = newId(),
    gen?: number,
    last?: () => Promise<void>,
  ): Promise<{ id: string; missing: number }> {
    const got: Shot[] = [];
    let missing = 0;
    for (const p of photos.map(asShot))
      try {
        got.push(typeof p.is === 'string' ? { ...p, is: await this.photo(p.is) } : p);
      } catch (e) {
        if (codeOf(e) !== 'garden.notFound') throw e;
        missing++;
      }
    return { id: await this.save(id, 0, what, got, gen, last), missing };
  }
  /**
   * Puts an entry in the bin, as it was read: changed since, it is a Conflict. `heard`: the last message (its pos, 0: none) that was
   * copied, or whose loss its owner accepted; one said since refuses it all (garden.talkNew), and is not tried again here. Null:
   * whatever was said stays with it, and nothing depends on it.
   */
  async remove(id: string, base: number, heard: number | null): Promise<void> {
    const when = new Date().toISOString();
    await this.#change(async () => {
      if (this.bin.has(id)) return null;
      const now = this.entries.get(id);
      if (now?.version !== base) throw new Conflict(now ?? null);
      const { [id]: line, ...live } = this.#index.live;
      return {
        send: { remove: [id], ...(typeof heard !== 'number' ? {} : { heard: [{ entry: id, last: heard }] }) },
        index: { ...this.#index, live, bin: { ...this.#pruned(), [id]: [line[0], line[1], when] } },
        done: () => {
          this.entries.delete(id);
          this.bin.set(id, { ...now, deleted: when });
        },
      };
    });
  }
  async restore(id: string): Promise<void> {
    await this.#change(async () => {
      const now = this.bin.get(id);
      if (!now) {
        if (this.entries.has(id)) return null;
        // Erased since.
        throw new Conflict(null);
      }
      const { [id]: line, ...bin } = this.#index.bin,
        { deleted: _, ...e } = now;
      return {
        send: { restore: [id] },
        index: { ...this.#index, live: { ...this.#index.live, [id]: [line[0], line[1]] }, bin },
        done: () => {
          this.bin.delete(id);
          this.entries.set(id, e);
        },
      };
    });
  }
  /** Gives up what does not open (`wrong.lost`), which otherwise stays in the way of a change of key. */
  async forget(): Promise<void> {
    const ids = new Set(this.wrong.lost);
    await this.#change(async () => {
      // Read again meanwhile, one may open after all.
      const gone = this.wrong.lost.filter(id => ids.has(id));
      if (!gone.length) return null;
      const without = <T>(x: Record<string, T>): Record<string, T> =>
        Object.fromEntries(Object.entries(x).filter(([id]) => !gone.includes(id)));
      return {
        send: { forget: gone },
        index: { ...this.#index, live: without(this.#index.live), bin: without(this.#pruned()) },
        done: () => {
          this.wrong.lost = this.wrong.lost.filter(id => !gone.includes(id));
        },
      };
    });
  }
  /** How many do not open for a guest either, who is not sent the deleted ones. */
  get lostToGuest(): number {
    return this.wrong.lost.filter(id => !(id in this.#index.bin)).length;
  }
  /** Goes on from an older garden than the last one seen here. */
  acceptOlder(): void {
    this.wrong.older = false;
    this.#seen.set(this.id, this.rev);
  }
  /** The index's bin without what the server has erased. */
  #pruned(): Index['bin'] {
    return Object.fromEntries(Object.entries(this.#index.bin).filter(([id]) => this.bin.has(id) || this.wrong.lost.includes(id)));
  }
  async photo(id: string): Promise<Bytes> {
    const { gen } = this,
      sealed = await this.#wire.bytes(path(this.id, '/photos/' + encodeURIComponent(id)), undefined, this.#master?.token);
    try {
      return await unseal(this.#key, ['photo', this.id, gen, id], sealed);
    } catch (e) {
      // The data key may have just changed on another of my devices.
      await this.load();
      if (this.gen === gen) throw e;
      return this.photo(id);
    }
  }

  /**
   * Invites someone: gives the code to hand to them, which the server never sees. `told`: the owner knows that they will read the
   * messages there are (`hasTalk`); otherwise, when there are any, it is Untold. `gen`: the data key it was asked under. No longer
   * the one in use, nobody is invited (garden.changed): someone else may be there, whose way in this would take away.
   */
  invite(who: Whom, told = false, gen?: number): Promise<string> {
    return this.#turn(async () => {
      await this.#load();
      if (gen !== undefined && this.gen !== gen) throw changed();
      await this.#listen();
      if (this.hasTalk && !told) throw new Untold();
      const code = newCode(),
        raw = await unseal(this.#mine.key, ['data', this.id, this.gen], unb64(this.#dataKey)),
        invite = await lockWithCode(code, ['invite', this.id, this.gen], raw),
        token = await guestToken(raw);
      raw.fill(0);
      await this.#wire.call(
        'POST',
        path(this.id, '/guest'),
        { ...who, gen: this.gen, invite, proof: await codeProof(code, this.id), token, told } satisfies InviteInput,
        this.#mine.token,
      );
      return code;
    });
  }
  /**
   * Ends the guest's access: at once on the server, then everything goes under a new data key, sent beside the present one
   * and put in use in one step at the end. Stopped anywhere before, the garden stays as it was, and this can be done again.
   * `from`: the data key that guest has; if it is no longer in use, theirs is over, and a later guest's is not touched.
   */
  endAccess(progress: (done: number, total: number) => void = () => {}, from = this.gen): Promise<void> {
    return this.#turn(async () => {
      for (let i = 1; ; i++)
        try {
          // Another try, whose answer was lost, or another device did it.
          if (i > 1) {
            await this.#load();
            if (this.gen > from) return;
          }
          // The access ends first, whatever happens to the rest.
          const { rotation } = await this.#wire.call<{ rotation: string }>(
            'POST',
            path(this.id, '/rotation'),
            { gen: from } satisfies RotationStart,
            this.#mine.token,
          );
          await this.#load();
          await this.#rotate(rotation, progress);
          return;
        } catch (e) {
          if (i === TRIES || !(codeOf(e) === 'garden.changed' || unsure(e)) || STOP.some(c => e instanceof c)) throw e;
        }
    });
  }
  async #rotate(rotation: string, progress: (done: number, total: number) => void): Promise<void> {
    if (this.wrong.index || this.wrong.lost.length) throw new Damaged();
    if (this.wrong.older) throw new Older();
    // Nobody writes any more: these are all there are. One that does not open is asked for again, then stops everything here:
    // it is never dropped unless its owner gives it up (`eraseSaid`).
    const hear = async () => {
      const { sealed, last } = await this.#pages(0),
        have = new Set(sealed.map(m => m.pos));
      return { ...(await openAll(this.#key, this.id, this.gen, sealed)), whole: last.there.every(pos => have.has(pos)) };
    };
    let talk = await hear();
    if (talk.mute.length) talk = await hear();
    if (talk.mute.length) throw new Unheard(talk.mute);
    // What no longer counts is not carried; when it cannot be erased, it is.
    const spent = new Set(talk.whole ? byEntry(talk.said).flatMap(([, some]) => standing(some, []).spent) : []);
    if (spent.size)
      await this.#erase([...spent]).then(
        () => {
          talk.said = talk.said.filter(m => !spent.has(m.id));
        },
        () => {},
      );
    const { gen, rev } = this,
      next = gen + 1,
      { key: master, token } = this.#mine,
      raw = random(32),
      key = await useDataKey(raw),
      dataKey = await seal(master, ['data', this.id, next], raw);
    // What would lose everything if it were wrong is checked before anything depends on it.
    if (b64(await unseal(master, ['data', this.id, next], dataKey)) !== b64(raw)) throw new Damaged();
    raw.fill(0);
    const all = [...this.entries.values(), ...this.bin.values()],
      total = all.reduce((n, e) => n + 1 + e.content.photos.length, talk.said.length),
      // The priorities were shown to that person: to the next one, only if it is said again.
      { ranks: _, ...about } = this.about,
      index = await indexed(master, this.id, about, { ...this.#index, live: {}, bin: {} });
    let done = 0;
    const lot: { id: string; version: number; data: string }[] = [];
    const flush = async (): Promise<void> => {
      if (lot.length)
        await this.#wire.call('PUT', path(this.id, '/rotation'), { format: GARDEN.format, rotation, entries: lot.splice(0) }, token);
    };
    for (const e of all) {
      for (const p of e.content.photos) {
        let clear: Bytes;
        try {
          clear = await unseal(
            this.#key,
            ['photo', this.id, gen, p],
            await this.#wire.bytes(path(this.id, '/photos/' + p), undefined, token),
          );
        } catch (x) {
          if (!(x instanceof Unopened) && codeOf(x) !== 'garden.notFound') throw x;
          // Another device changed the garden, and this is tried again; or the photo is damaged, and its entry is named.
          const before = this.rev;
          await this.#load();
          if (this.rev !== before) throw changed();
          // Deleted for long, and just erased by the server.
          if (e.deleted && !this.bin.has(e.id)) throw changed();
          if (!e.deleted) throw new Damaged(e.content.title);
          // Nothing can be taken out of a deleted entry: it counts with those to give up.
          this.bin.delete(e.id);
          this.wrong.lost.push(e.id);
          throw new Damaged();
        }
        await this.#wire.bytes(
          path(this.id, `/photos/${p}?entry=${e.id}&gen=${next}&rotation=${encodeURIComponent(rotation)}`),
          await seal(key, ['photo', this.id, next, p], clear),
          token,
        );
        progress(++done, total);
      }
      const data = await sealJson(key, ['entry', this.id, next, e.id, e.version], await pack(master, this.id, e.id, e.content)),
        m = await mark(data);
      if (e.deleted) index.bin[e.id] = [e.version, m, e.deleted];
      else index.live[e.id] = [e.version, m, NOWHERE];
      lot.push({ id: e.id, version: e.version, data: b64(data) });
      if (lot.length === GARDEN.batch || lot.reduce((n, x) => n + x.data.length, 0) > 80_000) await flush();
      progress(++done, total);
    }
    await flush();
    // After their entries, without which the server refuses them.
    const words = await Promise.all(talk.said.map(async m => ({ id: m.id, data: await sealSaid(key, this.id, next, m, m) })));
    for (const messages of lots(words, GARDEN.talkBatch)) {
      const send: TalkRotation = { format: GARDEN.format, rotation, messages };
      await this.#wire.call('PUT', path(this.id, '/rotation/messages'), send, token);
      progress((done += messages.length), total);
    }
    await this.#wire.call(
      'POST',
      path(this.id, '/rotation/finish'),
      {
        format: GARDEN.format,
        rotation,
        rev,
        dataKey: b64(dataKey),
        index: b64(await sealJson(key, ['index', this.id, next, rev + 1], index)),
      },
      token,
    );
    await this.#load();
  }

  // The discussions (said.ts). Read by whoever opened the garden; its owner and its present guest write.

  #hush(): void {
    this.#said.clear();
    this.#mute.clear();
    this.#byEntry = null;
    this.#closed.clear();
    this.#heard = { gen: 0, pos: 0 };
    this.#whole = false;
    this.#shared = false;
    this.#reads = {};
    this.#marks = null;
  }
  #page(after: number): Promise<TalkPage> {
    return this.#wire.call<TalkPage>('GET', path(this.id, `/messages?after=${after}`), undefined, this.#master?.token);
  }
  /** Those after `from`, and what the last page says of all of them; they are of one data key, the one in use here. */
  async #pages(from: number): Promise<{ sealed: SealedMessage[]; last: TalkPage }> {
    const sealed: SealedMessage[] = [];
    for (let after = from; ; ) {
      const p = await this.#page(after);
      if (p.gen !== this.gen) throw changed();
      sealed.push(...p.messages);
      if (!p.more) return { sealed, last: p };
      const next = p.messages.at(-1)?.pos ?? 0;
      // It must go forward, or it would never end.
      if (!(next > after)) throw new Unopened();
      after = next;
    }
  }
  /**
   * Reads what was said since the last time, and what was erased. `tidy`: then erases, quietly, the reactions that no longer count
   * and that one may erase: never shown, they would take up room with nothing to erase. Never where one only looks.
   */
  loadTalk(tidy = false): Promise<void> {
    return new Promise((read, no) => {
      // In the same turn: it goes by what was just read, and nobody waits for it, nor hears that it failed.
      void this.#turn(async () => {
        try {
          await this.#listen();
          read();
        } catch (e) {
          return no(e);
        }
        if (tidy) await this.#tidy().catch(() => {});
      });
    });
  }
  /**
   * What makes one no longer count is for good, once all there is was read at one moment (`#whole`): the one that took its place
   * came after it, and what it is on, always written before it (react, bringSaid), was erased. What does not open is not erased.
   */
  async #tidy(): Promise<void> {
    if (!this.#whole) return;
    const ids = [...this.#entries().values()]
      .flatMap(e => e.spent)
      .filter(id => !this.#tidied.has(id) && (this.owner || this.#byOf(this.#said.get(id)!) === 'me'));
    // Once each, whatever comes of it.
    for (const id of ids) this.#tidied.add(id);
    if (ids.length) await this.#erase(ids);
  }
  async #listen(): Promise<void> {
    for (let i = 1; ; i++)
      try {
        // Under another data key, all of it is read again.
        if (this.#heard.gen !== this.gen) this.#hush();
        this.#whole = false;
        const { gen } = this,
          { sealed, last } = await this.#pages(this.#heard.pos),
          { said, mute } = await openAll(this.#key, this.id, gen, sealed),
          reads = last.reads === null ? {} : await this.#openReads(last.reads);
        if (!this.#data) throw new Unopened();
        const there = new Set(last.there);
        this.#byEntry = null;
        for (const m of said) this.#said.set(m.id, m);
        // Its answer was lost, and it is there: the same words said again are another message.
        for (const [entry, { send }] of this.#sending) if (this.#said.has(send.id)) this.#sending.delete(entry);
        for (const m of sealed) if (mute.includes(m.id)) this.#mute.set(m.id, m);
        for (const all of [this.#said, this.#mute]) for (const [id, m] of all) if (!there.has(m.pos)) all.delete(id);
        const have = new Set([...this.#said.values(), ...this.#mute.values()].map(m => m.pos)),
          whole = last.there.every(pos => have.has(pos));
        // One from before that is not here: its entry came back from the bin. All of them are read again, once.
        if (this.#heard.pos && !whole) {
          this.#heard.pos = 0;
          i--;
          continue;
        }
        this.#heard = { gen, pos: Math.max(this.#heard.pos, ...sealed.map(m => m.pos)) };
        this.#closed = new Set(last.closed);
        this.#shared = last.shared;
        this.#reads = furthest(this.#reads, reads);
        this.#marks = last.reads;
        this.#whole = whole;
        return;
      } catch (e) {
        if (codeOf(e) !== 'garden.changed' || i === TRIES) throw e;
        // The data key changed on another device: a guest has no way to the new one.
        await this.#load();
      }
  }
  /** Where how far I have read is encrypted: the owner's outlives a change of data key, the guest's ends with their access. */
  get #readsAt(): [CryptoKey, Place] {
    return this.owner ? [this.#mine.key, ['reads', this.id, 'owner']] : [this.#key, ['reads', this.id, this.gen]];
  }
  async #openReads(sealed: string): Promise<Reads> {
    // Damaged, everything is new again: nothing is lost.
    return cleanReads(await unsealJson<unknown>(...this.#readsAt, unb64(sealed)).catch(() => ({})));
  }
  /** Whether it is mine; the other person's who is there now; or, for either of us, that of someone who had access before. */
  #byOf = ({ guest, since }: Bound): 'me' | 'them' | 'before' =>
    // Their access over, they are no longer who is there, even before the key has changed.
    !guest ? (this.owner ? 'me' : 'them') : since !== this.gen || !this.#shared ? 'before' : this.owner ? 'them' : 'me';
  #of = (entry: string): OfEntry => this.#entries().get(entry) ?? EMPTY;
  #entries(): Map<string, OfEntry> {
    if (!this.#byEntry) {
      const all = (this.#byEntry = new Map<string, OfEntry>()),
        at = (id: string) => all.get(id) ?? all.set(id, { ...EMPTY, said: [], mute: [] }).get(id)!;
      for (const m of [...this.#said.values()].sort((a, b) => a.pos - b.pos)) at(m.entry).said.push(m);
      for (const m of this.#mute.values()) at(m.entry).mute.push(m);
      for (const e of all.values())
        Object.assign(
          e,
          standing(
            e.said,
            e.mute.map(m => m.id),
          ),
        );
    }
    return this.#byEntry;
  }
  /** The discussion of an entry, as it was last read. */
  talkOf(entry: string): Talk {
    const { said, mute, ...all } = this.#of(entry),
      seen = this.#reads[entry] ?? 0,
      // What the owner's own page copied is not news to them.
      heard = (m: Said, news: (by: Voice['by']) => boolean): Voice => {
        const by = this.#byOf(m);
        return { ...m, by, news: m.pos > seen && !(this.owner && m.how) && by !== 'me' && news(by) };
      },
      messages = all.messages.map(m => heard(m, () => true)),
      mine = new Set(messages.filter(m => m.by === 'me').map(m => m.id)),
      // One on my dream, or on my message, is for me; the others are not news.
      reactions = all.reactions.map(r => heard(r, () => (r.on ? mine.has(r.on) : this.owner)));
    return {
      messages,
      reactions,
      mute: mute.map(m => m.id),
      closed: this.#closed.has(entry),
      shared: this.#shared,
      unread: [...messages, ...reactions].some(m => m.news),
      last: Math.max(0, ...[...said, ...mute].map(m => m.pos)),
    };
  }
  #count(of: (e: OfEntry) => number): number {
    return [...new Set([...this.#said.values(), ...this.#mute.values()].map(m => m.entry))]
      .filter(id => !this.bin.has(id))
      .reduce((n, id) => n + of(this.#of(id)), 0);
  }
  /** How many messages there are in all of them, those that do not open too: not in the bin, which a guest does not read. */
  get talkCount(): number {
    return this.#count(e => e.messages.length + e.mute.length);
  }
  get reactCount(): number {
    return this.#count(e => e.reactions.length);
  }
  /** As the server counts them, which cannot tell a reaction, nor one that is no longer shown. */
  get hasTalk(): boolean {
    return this.#count(e => e.said.length + e.mute.length) > 0;
  }
  /** All that does not open, of whatever entry. */
  get mute(): string[] {
    return [...this.#mute.keys()];
  }
  /**
   * Says something. Without an answer it is sent again as it was, now or when the same words are said again: it is there once.
   * `gen`: the data key of whoever was said to read it. No longer the one in use, it is refused: someone else would.
   */
  say(entry: string, words: string, gen = this.gen): Promise<void> {
    return this.#turn(async () => {
      const text = words.trim();
      if (!text || text.length > LIMITS.message) throw refusal('talk.tooLong');
      await this.#send(entry, text, gen);
    });
  }
  async #send(entry: string, text: string, gen: number, on?: string): Promise<void> {
    if (this.gen !== gen) throw changed();
    const key = on === undefined ? entry : `${entry}/${on}`;
    let is = this.#sending.get(key);
    if (is?.text !== text || is.gen !== gen) {
      const m: Bound = { id: newId(), entry, guest: this.owner ? 0 : 1, since: gen, how: 0 },
        data = await sealSaid(this.#key, this.id, gen, m, { text, at: new Date().toISOString(), on });
      is = { gen, text, send: { format: GARDEN.format, gen, id: m.id, entry, data } };
      this.#sending.set(key, is);
    }
    for (let i = 1; ; i++)
      try {
        if (this.gen !== gen) throw changed();
        await this.#wire.call('POST', path(this.id, '/messages'), is.send, this.#token);
        break;
      } catch (e) {
        if (!unsure(e)) this.#sending.delete(key);
        if (!unsure(e) || i === TRIES || !this.#data) throw e;
      }
    this.#sending.delete(key);
    // Said: only reading it back may fail, and will be done again.
    await this.#listen().catch(() => {});
  }
  /**
   * Reacts to a message, or to the dream (`on`: ''), as say does. The one before goes once this one is there: stopped in between,
   * the last one counts, and the others go the next time.
   */
  react(entry: string, on: string, emoji: string, gen = this.gen): Promise<void> {
    return this.#turn(async () => {
      if (!isReaction(emoji) || (!on && this.owner)) throw refusal('dream.bad');
      // What it is on may have been erased, which the server cannot tell.
      await this.#listen();
      if (this.gen !== gen) throw changed();
      if (on && !this.#of(entry).messages.some(m => m.id === on)) throw refusal('react.gone');
      await this.#send(entry, emoji, gen, on);
      const mine = this.#of(entry).said.filter(m => m.on === on && this.#byOf(m) === 'me');
      if (mine.length > 1) await this.#erase(mine.slice(0, -1).map(m => m.id)).catch(() => {});
    });
  }
  /** Takes a reaction away: mine, or any for the owner; with those of the same person that it stands for. */
  unreact(r: Said): Promise<void> {
    return this.#turn(async () => {
      this.#sending.delete(`${r.entry}/${r.on}`);
      await this.#listen();
      await this.#erase(
        this.#of(r.entry)
          .said.filter(m => m.on === r.on && sameHand(m, r))
          .map(m => m.id),
      );
    });
  }
  /** Erases messages for good: mine, or any for the owner, those that do not open too; with the reactions to them that one may erase. */
  eraseSaid(ids: string[]): Promise<void> {
    return this.#turn(() => {
      const on = new Set(ids),
        reactions = [...this.#said.values()].filter(m => m.on && on.has(m.on) && (this.owner || this.#byOf(m) === 'me'));
      return this.#erase([...ids, ...reactions.map(m => m.id)]);
    });
  }
  async #erase(ids: string[]): Promise<void> {
    for (let i = 0; i < ids.length; i += 1000) {
      const lot = ids.slice(i, i + 1000);
      await this.#wire.call('POST', path(this.id, '/messages/erase'), { ids: lot }, this.#token);
      this.#byEntry = null;
      for (const id of lot) {
        const is = this.#said.get(id);
        // The server leaves what is not a guest's own.
        if (!this.owner && (!is || this.#byOf(is) !== 'me')) continue;
        this.#said.delete(id);
        this.#mute.delete(id);
      }
    }
  }
  /** The owner closes the discussion of an entry, or opens it again. */
  closeTalk(entry: string, closed: boolean): Promise<void> {
    return this.#turn(async () => {
      await this.#wire.call('PUT', path(this.id, `/entries/${encodeURIComponent(entry)}/talk`), { closed }, this.#mine.token);
      if (closed) this.#closed.add(entry);
      else this.#closed.delete(entry);
    });
  }
  /** The messages of an entry were seen, up to `pos`. Another device's marks are read first when they changed, and kept. */
  readTalk(entry: string, pos: number): Promise<void> {
    return this.#turn(async () => {
      if (pos <= (this.#reads[entry] ?? 0)) return;
      this.#reads = furthest(this.#reads, { [entry]: pos });
      for (let i = 1; ; i++) {
        // Not of those deleted: they would add up without end. Brought back, one is new again.
        const there = Object.entries(this.#reads).filter(([id]) => this.entries.has(id)),
          data = b64(await sealJson(...this.#readsAt, Object.fromEntries(there)));
        try {
          await this.#wire.call('PUT', path(this.id, '/reads'), { was: this.#marks, data } satisfies ReadsInput, this.#token);
          this.#marks = data;
          return;
        } catch (e) {
          if (i === TRIES || !(codeOf(e) === 'garden.changed' || unsure(e))) throw e;
          await this.#listen();
          // Written after all, or read as far elsewhere.
          if (this.#marks === data) return;
        }
      }
    });
  }

  /** What would come with a dream in clear, or an entry of another of my gardens, that moves here. */
  incoming(source: { dream: string } | { garden: string; of: string }): Promise<IncomingView> {
    return this.#wire.call<IncomingView>(
      'GET',
      path(this.id, '/incoming?' + new URLSearchParams(source as Record<string, string>)),
      undefined,
      this.#mine.token,
    );
  }
  /** Whether something was written with an entry where it is, and not only copied there; one that does not open may be. */
  wroteIn(entry: string): boolean {
    const { said, mute } = this.#of(entry);
    return !!mute.length || said.some(m => !m.how);
  }
  /**
   * The discussion of an entry as the server has it now, all of it read at once, to go elsewhere with it. Its owner's page erases
   * the reactions that no longer count: whose they were would be taken for a part of it.
   */
  leaving(entry: string): Promise<Leaving> {
    return this.#turn(async () => {
      await this.#listen();
      const { spent } = this.#of(entry);
      if (this.owner && spent.length) await this.#erase(spent);
      const { messages, reactions, mute, last, closed } = this.talkOf(entry),
        out = (all: Said[]): Heard[] => all.map(({ id, guest, text, at, on }) => ({ from: id, guest, text, at, on }));
      return { messages: out(messages), reactions: out(reactions), mute, last, closed };
    });
  }
  /**
   * Copies messages to an entry that is here: with a dream that moves, or from a backup (`backup`: which garden it was of). Done
   * again, each is there once. When this returns, all of them were read back from the server, opened, and are the same: only
   * then may what they were copied from be erased. With a dream that moves, they are then the only ones copied there: one brought
   * by a try that stopped, and erased since where it came from or given up, does not stay. What was written there does.
   * `under`: the only data key they may go under, as for save. A reaction comes only with what it is on; from a backup, only where
   * that person has none now; with a dream that moves, not over one that they chose here since an earlier try.
   */
  bringSaid(
    entry: string,
    source: { dream: string } | { garden: string; of: string } | { backup: string },
    all: Heard[],
    under?: number,
  ): Promise<void> {
    return this.#turn(async () => {
      const { token } = this.#mine,
        backup = 'backup' in source,
        how = backup ? 2 : 1,
        from = 'dream' in source ? ['dream', source.dream] : backup ? ['backup', source.backup] : ['garden', source.garden, source.of];
      const ids = new Map<string, string>(),
        naming = async (some: Heard[]): Promise<void> => {
          for (const m of some)
            ids.set(m.from, await copyId(token, this.id, entry, from, m.state === undefined ? m.from : `${m.from}/${m.state}`));
        },
        words = all.filter(m => m.on === undefined),
        there = new Set(words.map(m => m.from)),
        reactions = all.filter(m => m.on === '' || (m.on !== undefined && there.has(m.on)));
      await naming([...words, ...reactions]);
      const ours = new Set(ids.values()),
        /** Where they are here: under their own id, or for those of a backup, the one that is there already. */
        where = (): Map<string, string> => (backup ? this.#likeness(entry, words, ids) : ids),
        same = (m: Heard, at: Map<string, string>, is?: Said): boolean =>
          !!is &&
          is.entry === entry &&
          is.guest === m.guest &&
          is.text === m.text &&
          is.at === m.at &&
          is.on === (m.on ? at.get(m.on) : m.on) &&
          (backup || is.how === how),
        /** Whether whoever this reaction is from wrote another here, on the same thing: that one is the newer. */
        chosen = (m: Heard, at: Map<string, string>): boolean =>
          m.on !== undefined &&
          this.#of(entry).said.some(
            is => !is.how && is.on === (m.on ? at.get(m.on) : m.on) && sameHand(is, { ...is, id: '', guest: m.guest, since: this.gen }),
          ),
        missing = (): Heard[] => {
          const at = where(),
            left = backup
              ? words.filter(m => !at.has(m.from))
              : [...words, ...reactions].filter(m => !same(m, at, this.#said.get(ids.get(m.from)!)) && !chosen(m, at));
          // What they are on comes first.
          return backup && !left.length ? this.#lacking(entry, reactions, at, ids) : left;
        },
        extra = (): string[] => {
          const { said, mute } = this.#of(entry);
          return backup ? [] : [...said, ...mute].filter(m => m.how === 1 && !ours.has(m.id)).map(m => m.id);
        };
      for (let i = 1; ; i++)
        try {
          await this.#listen();
          if (under !== undefined && this.gen !== under) throw changed();
          const left = missing(),
            // There, and not what it should be: nothing is written over it, and nothing is erased elsewhere.
            taken = left.some(m => this.#said.has(ids.get(m.from)!) || this.#mute.has(ids.get(m.from)!));
          if (taken) throw new Damaged();
          const more = extra();
          if (more.length) {
            await this.#wire.call('POST', path(this.id, '/messages/erase'), { ids: more }, token);
            await this.#listen();
            if (extra().length) throw changed();
          }
          if (!left.length) return;
          const { gen } = this,
            at = where(),
            messages = await Promise.all(
              left.map(async m => {
                const id = ids.get(m.from)!,
                  to: Bound = { id, entry, guest: m.guest, since: backup ? 0 : gen, how },
                  on = m.on ? at.get(m.on) : m.on;
                return { id, from: m.from, guest: m.guest, data: await sealSaid(this.#key, this.id, gen, to, { ...m, on }) };
              }),
            );
          for (const lot of lots(messages, GARDEN.talkCopies)) {
            const send: CopiesInput = {
              format: GARDEN.format,
              gen,
              entry,
              source: backup ? { backup: true } : (source as { dream: string } | { garden: string; of: string }),
              messages: lot,
            };
            await this.#wire.call('POST', path(this.id, '/messages/copies'), send, token);
          }
          await this.#listen();
          const rest = missing();
          if (!rest.length) return;
          if (!backup || rest.some(m => left.includes(m))) throw changed();
          // The messages of a backup are there: now the reactions to them.
        } catch (e) {
          if (i === TRIES || !(codeOf(e) === 'garden.changed' || unsure(e)) || STOP.some(c => e instanceof c)) throw e;
          await this.#load();
        }
    });
  }
  /**
   * Of the messages of a backup, those that are there, and as which: by their own id (`ids`), or by the same person, of the same
   * words and the same moment, whatever it was copied from. Two of them in the file stay two.
   */
  #likeness(entry: string, all: Heard[], ids: Map<string, string>): Map<string, string> {
    const key = (m: Pick<Said, 'guest' | 'text' | 'at'>): string => JSON.stringify([m.guest, m.text, m.at]),
      at = new Map<string, string>(),
      there = new Map(this.#of(entry).messages.map(m => [m.id, key(m)])),
      // Each stands for one only: those that are there by their own id first.
      take = (m: Heard, id?: string): void => {
        if (id && there.delete(id)) at.set(m.from, id);
      };
    for (const m of all) if (there.get(ids.get(m.from) ?? '') === key(m)) take(m, ids.get(m.from));
    for (const m of all) if (!at.has(m.from)) take(m, [...there].find(([, k]) => k === key(m))?.[0]);
    return at;
  }
  /**
   * Of the reactions of a backup, those to put back: what is on the same thing now, from the same side, stays as it is. One whose
   * message did not come back is missing too.
   */
  #lacking(entry: string, all: Heard[], at: Map<string, string>, ids: Map<string, string>): Heard[] {
    const { said } = this.#of(entry),
      ours = new Set(ids.values());
    return all.filter(m => {
      const on = m.on ? at.get(m.on) : m.on,
        id = ids.get(m.from);
      return on === undefined || !said.some(is => is.id === id || (is.on === on && is.guest === m.guest && !ours.has(is.id)));
    });
  }
  /** How many of these messages and reactions of a backup are not with that entry, as the server has it now. */
  unsaid(entry: string, all: Heard[]): Promise<{ messages: number; reactions: number }> {
    return this.#turn(async () => {
      await this.#listen();
      const words = all.filter(m => m.on === undefined),
        at = this.#likeness(entry, words, new Map());
      return {
        messages: words.length - at.size,
        reactions: this.#lacking(
          entry,
          all.filter(m => m.on !== undefined),
          at,
          new Map(),
        ).length,
      };
    });
  }
  /** For a backup: the messages of these entries as the server has them, still encrypted, and only those that open; and the entries whose discussion is closed. */
  sealedTalk(entries: ReadonlySet<string>): Promise<{ gen: number; messages: SealedMessage[]; mute: string[]; closed: string[] }> {
    return this.#turn(async () => {
      for (let i = 1; ; i++)
        try {
          const { sealed: all, last } = await this.#pages(0),
            sealed = all.filter(m => entries.has(m.entry)),
            { said, mute } = await openAll(this.#key, this.id, this.gen, sealed),
            kept = new Set(
              byEntry(said).flatMap(([, some]) => {
                const { messages, reactions } = standing(some, mute);
                return [...messages, ...reactions].map(m => m.id);
              }),
            );
          return {
            gen: this.gen,
            messages: sealed.filter(m => kept.has(m.id)),
            mute,
            closed: last.closed.filter(id => entries.has(id)),
          };
        } catch (e) {
          // The data key changed on another device meanwhile.
          if (codeOf(e) !== 'garden.changed' || i === TRIES) throw e;
          await this.#load();
        }
    });
  }

  /**
   * Something not saved yet, encrypted under the master key: it outlives a change of data key, not the page. The key is taken
   * at once, for a draft still waiting for its photos when the garden closes. A guest's, a message, is under the data key: it
   * ends with their access.
   */
  async sealDraft(draft: Promise<{ x: unknown; photos: Bytes[] }>): Promise<Bytes[]> {
    const key = this.#master?.key ?? this.#key,
      { x, photos } = await draft;
    return Promise.all([sealJson(key, ['draft', this.id, 0], x), ...photos.map((p, i) => seal(key, ['draft', this.id, i + 1], p))]);
  }
  async openDraft<T>(sealed: Bytes[]): Promise<{ draft: T; photos: Bytes[] }> {
    const key = this.#master?.key ?? this.#key;
    return {
      draft: await unsealJson<T>(key, ['draft', this.id, 0], sealed[0]),
      photos: await Promise.all(sealed.slice(1).map((p, i) => unseal(key, ['draft', this.id, i + 1], p))),
    };
  }

  // Passkeys. Each opens what the passphrase opens: the master key for the owner, which no change of data key touches; the
  // data key for the guest, whose passkeys end with their access.

  /** The garden as the server has it now, with the envelopes of the person here. */
  async #slots(): Promise<GardenView | GuestView> {
    const all = await readGardens(this.#wire),
      v = this.owner ? all.mine : all.others.find(o => o.id === this.id);
    if (v?.id !== this.id) throw changed();
    return v;
  }
  #deviceAt(id: string, gen: number): Place {
    return this.owner ? ['device', this.id, id] : ['guest-device', this.id, gen, id];
  }
  get #nameKey(): CryptoKey {
    return this.owner ? this.#mine.key : this.#key;
  }
  /** My passkeys. `name`: null when it does not open. */
  async devices(): Promise<{ id: string; name: string | null; synced: boolean; created: string }[]> {
    const { devices } = await this.#slots(),
      key = this.#nameKey;
    return Promise.all(
      devices.map(async ({ id, name, created }) => {
        const called = await unsealJson<string>(key, ['device-name', this.id, id], unb64(name)).catch(() => null);
        return { id, created, name: called === null ? null : calledOf(called), synced: !!called?.endsWith(SYNCED) };
      }),
    );
  }
  /**
   * Holds the key for the passkey about to be made. The passphrase is asked: an open garden is not enough to add a device.
   * Gives the passkeys there are now, of which this device may have one.
   */
  async holdKey(passphrase: string): Promise<string[]> {
    await this.load();
    const v = await this.#slots(),
      raw = 'invite' in v ? await dataOf(v, { passphrase }) : await masterOf(v, { passphrase });
    this.dropKey();
    // Closed, or its data key changed, meanwhile.
    if (!this.#data || v.gen !== this.gen) {
      raw.fill(0);
      throw changed();
    }
    this.#raw = raw;
    return v.devices.map(d => d.id);
  }
  dropKey(): void {
    this.#raw?.fill(0);
    this.#raw = null;
  }
  /** Turns a passkey on: the key held is encrypted by its secret, checked, and sent. */
  async addDevice({ device: id, prf, synced }: DeviceSecret, name: string): Promise<void> {
    // A copy: closing the garden erases the one held, which must not be encrypted as zeros.
    const raw = this.#raw?.slice(),
      nameKey = this.#nameKey,
      { gen } = this,
      token = this.#token;
    this.dropKey();
    if (!raw) throw new Unopened();
    try {
      const at = this.#deviceAt(id, gen),
        wrap = await lockWithDevice(prf, at, raw),
        send: DeviceInput = { id, gen, wrap, name: b64(await sealJson(nameKey, ['device-name', this.id, id], calledOf(name, synced))) },
        back = await openWithDevice(prf, at, wrap);
      if (b64(back) !== b64(raw)) throw new Damaged();
      back.fill(0);
      try {
        await this.#wire.call('POST', path(this.id, '/devices'), send, token);
      } catch (e) {
        if (!unsure(e)) throw e;
        // No answer: is it there?
        const is = await this.#slots().catch(() => null);
        if (!is?.devices.some(d => d.wrap === wrap)) throw e;
      }
    } finally {
      prf.fill(0);
      raw.fill(0);
    }
  }
  async removeDevice(id: string): Promise<void> {
    await this.#wire.call('DELETE', path(this.id, '/devices/' + encodeURIComponent(id)), undefined, this.#token);
  }

  /** What a backup copies, as the server has it: still encrypted, but checked. Nothing changes here meanwhile. */
  sealedCopy(): Promise<{
    dataKey: string;
    index: Pick<EntriesView, 'gen' | 'rev' | 'index'>;
    entries: SealedEntry[];
    photos: SealedPhoto[];
  }> {
    return this.#turn(async () => {
      await this.#load();
      if (this.wrong.index) throw new Damaged();
      const sent = await this.#wire.call<EntriesView>('GET', path(this.id, '/entries'), undefined, this.#master?.token),
        // Closed meanwhile, a copy would be empty.
        still = (): void => void this.#key;
      still();
      if (!sent.dataKey || sent.gen !== this.gen || sent.rev !== this.rev) throw changed();
      const shown = [...this.entries.values()],
        photos: SealedPhoto[] = [];
      for (const e of shown)
        for (const id of e.content.photos) {
          let data: Bytes;
          try {
            data = await this.#wire.bytes(path(this.id, '/photos/' + id), undefined, this.#master?.token);
          } catch (x) {
            // Taken out on another device meanwhile, or gone from the server.
            if (codeOf(x) !== 'garden.notFound') throw x;
            await this.#load();
            throw this.rev === sent.rev ? new Damaged(e.content.title) : changed();
          }
          still();
          try {
            await unseal(this.#key, ['photo', this.id, this.gen, id], data);
          } catch {
            throw new Damaged(e.content.title);
          }
          photos.push({ id, entry: e.id, data });
        }
      still();
      const { gen, rev, index, dataKey } = sent,
        ids = new Set(shown.map(e => e.id));
      return { dataKey, index: { gen, rev, index }, entries: sent.entries.filter(e => ids.has(e.id)), photos };
    });
  }
}
/** What was said of one entry; `mute`: what of it does not open. */
interface OfEntry extends ReturnType<typeof standing<Said>> {
  said: Said[];
  mute: SealedMessage[];
}
const EMPTY: OfEntry = { said: [], mute: [], messages: [], reactions: [], spent: [] };
/** `by`: 'before' is someone who had access and no longer has. `news`: for me, and not seen. */
export type Voice = Said & { by: 'me' | 'them' | 'before'; news: boolean };
/** A discussion, as it was last read. */
export interface Talk {
  messages: Voice[];
  /** One for each person on each thing. */
  reactions: Voice[];
  /** The ids of those that do not open: said, never dropped in silence. */
  mute: string[];
  closed: boolean;
  /** Whether someone else reads it now: without anyone, nobody writes. */
  shared: boolean;
  unread: boolean;
  /** The pos of the last one, a reaction or not, readable or not; 0: nothing was said. */
  last: number;
}
/** By lots of `max` at most, each within what a request takes. */
function lots<T extends { data: string }>(all: T[], max: number): T[][] {
  const out: T[][] = [];
  let size = 0;
  for (const m of all) {
    if (!out.length || out.at(-1)!.length === max || size + m.data.length > 500_000) {
      out.push([]);
      size = 0;
    }
    out.at(-1)!.push(m);
    size += m.data.length;
  }
  return out;
}
interface SealedPhoto {
  id: string;
  entry: string;
  data: Bytes;
}
export type { Content, Heard, Index, Leaving, PhotoItem, Said };
export { masterOf, openSaid, Unheard, Untold };
