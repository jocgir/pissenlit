// A garden's backup: one file, encrypted as the garden is. It opens with the passphrase or the recovery code the garden had
// that day, even without the server, and goes back into any garden, this one or another person's: that is how a garden is
// handed over.
//
// The file: « PLGARDEN » · the header's length (4 bytes) · the header (JSON: the keys as the server keeps them, the index,
// the ids and sizes) · the entries and the photos, one after the other. Nothing in it is in clear but ids, sizes and times.
// With several locked categories: « PLGARDNS » · a header's length · the header (their sizes) · such a file for each, the root
// first. Those after it have no passphrase in theirs: their master key is encrypted by the root's.
import { GARDEN, isGardenId, type GardenView, type PassSlot } from '../../../shared/garden.ts';
import type { Drawing } from '../../../shared/dream.ts';
import { b64, mark, newId, readCode, unb64, Unopened, unseal, unsealJson, useDataKey, useMaster, type Bytes } from './crypto.ts';
import { ageless, type Content, same, shotsOf, unplaced, type Shot } from './content.ts';
import type { Ring } from './ring.ts';
import { masterOf, openEntries, type Entry, type Garden, type Index, type Secret } from './vault.ts';

const MAGIC = 'PLGARDEN',
  SEVERAL = 'PLGARDNS';
interface Part {
  id: string;
  size: number;
}
interface Header {
  format: 1;
  made: string;
  id: string;
  gen: number;
  rev: number;
  /** What opens the root; for another, its master key encrypted by the root's. */
  pass?: PassSlot;
  recovery?: string;
  ring?: string;
  dataKey: string;
  index: string;
  entries: (Part & { version: number })[];
  photos: Part[];
}
/** Not a backup, or a part of one. */
export class NotBackup extends Error {}

const framed = (magic: string, header: object, parts: BlobPart[]): Blob => {
  const text = new TextEncoder().encode(JSON.stringify(header)),
    size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, text.length);
  return new Blob([magic, size, text, ...parts], { type: 'application/octet-stream' });
};
/** All of them in one file, `v` being the root as the server has it. Those that do not open (`ring.broken`) are not in it. */
export async function makeBackup(ring: Pick<Ring, 'root' | 'others' | 'broken' | 'read'>, v: GardenView | null): Promise<Blob> {
  const { root } = ring;
  if (v?.id !== root.id) throw Object.assign(new Error(), { code: 'garden.changed' });
  // One made on another device since.
  await ring.read();
  const { others, broken } = ring;
  const first = await copyOf(root, { pass: v.pass, recovery: v.recovery });
  const rings = (await root.rings()).others,
    files = [first];
  if (rings.length !== others.length + broken) throw Object.assign(new Error(), { code: 'garden.changed' });
  if (!others.length) return first;
  for (const g of others) {
    const ring = rings.find(o => o.id === g.id)?.ring;
    if (!ring) throw Object.assign(new Error(), { code: 'garden.changed' });
    files.push(await copyOf(g, { ring }));
  }
  return framed(SEVERAL, { format: 1, sizes: files.map(f => f.size) }, files);
}
async function copyOf(g: Garden, keys: Pick<Header, 'pass' | 'recovery' | 'ring'>): Promise<Blob> {
  // The bin stays behind: a backup is of what the garden shows.
  const { dataKey, index, entries, photos } = await g.sealedCopy(),
    kept = entries.map(e => ({ ...e, data: unb64(e.data) }));
  const header: Header = {
    format: 1,
    made: new Date().toISOString(),
    id: g.id,
    gen: index.gen,
    rev: index.rev,
    ...keys,
    dataKey,
    index: index.index,
    entries: kept.map(e => ({ id: e.id, version: e.version, size: e.data.length })),
    photos: photos.map(p => ({ id: p.id, size: p.data.length })),
  };
  return framed(MAGIC, header, [...kept.map(e => e.data), ...photos.map(p => p.data)]);
}

export interface Backup {
  made: string;
  origin: string;
  /** The garden's own name, if it had one. */
  name?: string;
  drawing?: Drawing;
  /** The other locked categories of the file. */
  others: Backup[];
  entries: Entry[];
  /** What is damaged in the file: entries, or their index. */
  lost: number;
  /** Says which entry this is, and which state of it: its bytes. */
  mark(id: string): string;
  photo(id: string): Promise<Bytes>;
}
const read = async (b: Blob): Promise<Bytes> => new Uint8Array(await b.arrayBuffer());

/** Opens a backup with what was typed: some passphrases have the shape of a recovery code, so one is tried, then the other. */
export async function openBackupWith(file: Blob, typed: string): Promise<Backup> {
  if (readCode(typed))
    try {
      return await openBackup(file, { code: typed });
    } catch (e) {
      if (!(e instanceof Unopened)) throw e;
    }
  return openBackup(file, { passphrase: typed });
}
const bad = (): never => {
  throw new NotBackup();
};
/** A file's header, and where what follows starts; null when it is not one of these. */
async function headOf<T>(file: Blob, magic: string): Promise<{ head: T; at: number } | null> {
  const start = await read(file.slice(0, 12));
  if (start.length < 12 || new TextDecoder().decode(start.subarray(0, 8)) !== magic) return null;
  const length = new DataView(start.buffer).getUint32(8);
  if (length > 1_000_000 || 12 + length > file.size) bad();
  try {
    return { head: JSON.parse(await file.slice(12, 12 + length).text()), at: 12 + length };
  } catch {
    return bad();
  }
}
/** Opens a backup and checks its entries; each photo is checked when it is read. */
export async function openBackup(file: Blob, s: Secret): Promise<Backup> {
  const several = await headOf<{ format: 1; sizes: number[] }>(file, SEVERAL),
    { sizes, format } = several?.head ?? { sizes: [file.size], format: 1 };
  let at = several?.at ?? 0;
  if (format !== 1 || !Array.isArray(sizes) || !sizes.length || !sizes.every(n => Number.isSafeInteger(n) && n > 0)) bad();
  if (at + sizes.reduce((a, b) => a + b, 0) !== file.size) bad();
  const [first, ...rest] = sizes.map(n => file.slice(at, (at += n)));
  let root: { id: string; key: CryptoKey } | undefined;
  const b = await openOne(first, async head => {
    if (!head.pass || !head.recovery) return bad();
    const raw = await masterOf({ id: head.id, pass: head.pass, recovery: head.recovery }, s),
      { key } = await useMaster(raw);
    raw.fill(0);
    root = { id: head.id, key };
    return key;
  });
  for (const f of rest)
    try {
      b.others.push(
        await openOne(f, async head => {
          const raw = await unseal(root!.key, ['ring', root!.id, head.id], unb64(head.ring ?? '')),
            { key } = await useMaster(raw);
          raw.fill(0);
          return key;
        }),
      );
    } catch (e) {
      // Damaged: the others still come back.
      if (!(e instanceof Unopened || e instanceof NotBackup)) throw e;
      b.lost++;
    }
  return b;
}
async function openOne(file: Blob, masterFor: (head: Header) => Promise<CryptoKey>): Promise<Backup> {
  const { head, at: start } = (await headOf<Header>(file, MAGIC)) ?? bad();
  const parts = (x: unknown): x is Part[] =>
    Array.isArray(x) && x.every(p => isGardenId(p?.id) && Number.isSafeInteger(p.size) && p.size > 0 && p.size <= GARDEN.photoBytes);
  if (head?.format !== 1 || !isGardenId(head.id) || !parts(head.entries) || !parts(head.photos)) bad();
  let at = start;
  const place = new Map<string, Blob>();
  for (const p of [...head.entries, ...head.photos]) {
    place.set(p.id, file.slice(at, at + p.size));
    at += p.size;
  }
  if (at !== file.size) bad();
  const master = await masterFor(head),
    key = await useDataKey(await unseal(master, ['data', head.id, head.gen], unb64(head.dataKey))),
    sealed = await Promise.all(head.entries.map(async e => ({ id: e.id, version: e.version, data: await read(place.get(e.id)!) }))),
    marks = new Map(await Promise.all(sealed.map(async e => [e.id, await mark(e.data)] as const)));
  let index: Index['live'],
    name: string | undefined,
    drawing: Drawing | undefined,
    noIndex = 0;
  try {
    ({ live: index, name, drawing } = await unsealJson<Index>(key, ['index', head.id, head.gen, head.rev], unb64(head.index)));
  } catch {
    // Without it, what opens still comes back.
    index = Object.fromEntries(sealed.map(e => [e.id, [e.version, marks.get(e.id)!]]));
    noIndex = 1;
  }
  const { entries, lost } = await openEntries(key, master, head.id, head.gen, { live: index, bin: {} }, sealed);
  return {
    made: head.made,
    origin: head.id,
    name,
    drawing,
    others: [],
    entries,
    lost: lost.length + noIndex,
    mark: id => marks.get(id) ?? '',
    photo: async id => {
      const b = place.get(id);
      if (!b) throw new Unopened();
      return unseal(key, ['photo', head.id, head.gen, id], await read(b));
    },
  };
}

/** What an entry says, but for where it stands and where it comes from; its photos by what they are of, without their ids. */
const saying = (c: Content): Content => ({ ...unplaced(c), photos: [], memoryPhotos: [], timed: {}, credits: {}, origin: undefined });
const about = (c: Content): string => JSON.stringify(shotsOf(c).map(({ is: _, ...of }) => of));
/** Whether an entry put back before, from another backup of the same one, is this one: only its place changed in between. */
async function again(g: Garden, b: Backup, e: Entry, from: string): Promise<boolean> {
  for (const { content: c } of g.entries.values()) {
    if (
      !c.origin?.startsWith(from) ||
      c.origin.includes('/without/') ||
      !same(saying(c), saying(e.content)) ||
      about(c) !== about(e.content)
    )
      continue;
    try {
      let n = 0;
      while (n < c.photos.length && b64(await g.photo(c.photos[n])) === b64(await b.photo(e.content.photos[n]))) n++;
      if (n === c.photos.length) return true;
    } catch (x) {
      // One of them does not open: not known to be the same.
      if (!(x instanceof Unopened)) throw x;
    }
  }
  return false;
}

/**
 * Puts back what a garden no longer has, and only adds: an entry changed since the backup stays as it is, and the one of the
 * backup comes beside it. Done again (or again after it stopped halfway), it adds nothing twice.
 */
export async function restoreBackup(
  g: Garden,
  b: Backup,
  progress: (done: number, total: number) => void = () => {},
): Promise<{ added: number; kept: number; damaged: number }> {
  let added = 0,
    kept = 0,
    damaged = b.lost;
  await g.load();
  const origins = new Set([...g.entries.values()].map(e => e.content.origin));
  for (const [i, e] of b.entries.entries()) {
    const whole = e.content.origin ?? `${b.origin}/${e.id}/${e.version}/${b.mark(e.id)}`,
      own = b.origin === g.id ? g.entries.get(e.id) : undefined;
    // A version's number says little: an older garden went on from there with other words, and one only put elsewhere among the
    // priorities, or whose years were worked out again since, is the same one.
    if (
      (own && same(unplaced(ageless(own.content)), unplaced(ageless(e.content)))) ||
      origins.has(whole) ||
      (await again(g, b, e, whole.split('/').slice(0, 2).join('/') + '/'))
    )
      kept++;
    else {
      const photos: Shot[] = [],
        missing: string[] = [];
      for (const p of shotsOf(e.content))
        try {
          photos.push({ ...p, is: await b.photo(p.is as string) });
        } catch (x) {
          if (!(x instanceof Unopened)) throw x;
          damaged++;
          missing.push(p.is as string);
        }
      // Without some of its photos, it stands for that only: another copy may still bring them.
      const origin = missing.length ? `${whole}/without/${missing.join()}` : whole;
      if (origins.has(origin)) kept++;
      else {
        const { rank } = e.content,
          // Beside the one it was, never at the very same place.
          taken = !!rank && [...g.entries.values()].some(x => x.content.rank === rank);
        await g.save(
          null,
          0,
          { ...e.content, oddsShown: undefined, origin, ...(taken ? { rank: rank + newId().slice(0, 4) } : {}) },
          photos,
        );
        added++;
      }
    }
    progress(i + 1, b.entries.length);
  }
  if (b.name && !g.name) await g.describe({ name: b.name, drawing: b.drawing });
  return { added, kept, damaged };
}

/**
 * Puts back all that a file holds: each locked category in the one it was, else in a new one. The file's root goes in this one
 * when that is empty, says nothing and is open to nobody: never beside other dreams that someone else may read. Done again, it
 * adds nothing twice, not even a category.
 */
export async function restoreAll(
  ring: Ring,
  b: Backup,
  progress: (done: number, total: number) => void = () => {},
): Promise<{ added: number; kept: number; damaged: number }> {
  const sum = { added: 0, kept: 0, damaged: 0 },
    all = [b, ...b.others],
    total = all.reduce((n, x) => n + x.entries.length, 0);
  let done = 0;
  for (const x of all) {
    const { root } = ring,
      // Invited is enough: they may come in at any time.
      alone = x === b && !(await root.rings()).guest,
      // Put back in the root by a page from before, which did not write it there.
      before = alone && [...root.entries.values()].some(e => e.content.origin?.startsWith(x.origin + '/')),
      there = ring.every.find(g => g.id === x.origin) ?? ring.every.find(g => g.about.origin === x.origin) ?? (before ? root : undefined),
      free = alone && !root.entries.size && !root.name && !root.about.origin,
      g = there ?? (free ? root : await ring.add({ name: x.name, drawing: x.drawing, origin: x.origin }));
    if (!there && free) await root.describe({ origin: x.origin });
    const r = await restoreBackup(g, x, n => progress(done + n, total));
    done += x.entries.length;
    for (const k of ['added', 'kept', 'damaged'] as const) sum[k] += r[k];
    // It holds something again.
    if (g === ring.root && r.added) await ring.stand(true);
  }
  return sum;
}
