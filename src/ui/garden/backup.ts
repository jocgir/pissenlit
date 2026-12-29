// A garden's backup: one file, encrypted as the garden is. It opens with the passphrase or the recovery code the garden had
// that day, even without the server, and goes back into any garden, this one or another person's: that is how a garden is
// handed over.
//
// The file: « PLGARDEN » · the header's length (4 bytes) · the header (JSON: the keys as the server keeps them, the index,
// the ids and sizes) · the entries and the photos, one after the other. Nothing in it is in clear but ids, sizes and times.
import { GARDEN, isGardenId, type PassSlot } from '../../../shared/garden.ts';
import { mark, readCode, unb64, Unopened, unseal, unsealJson, useDataKey, useMaster, type Bytes } from './crypto.ts';
import { same, shotsOf, type Shot } from './content.ts';
import { masterOf, openEntries, type Entry, type Garden, type Index, type Secret } from './vault.ts';

const MAGIC = 'PLGARDEN';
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
  pass: PassSlot;
  recovery: string;
  dataKey: string;
  index: string;
  entries: (Part & { version: number })[];
  photos: Part[];
}
/** Not a backup, or a part of one. */
export class NotBackup extends Error {}

export async function makeBackup(g: Garden): Promise<Blob> {
  // The bin stays behind: a backup is of what the garden shows.
  const { view, index, entries, photos } = await g.sealedCopy(),
    kept = entries.map(e => ({ ...e, data: unb64(e.data) }));
  const header: Header = {
    format: 1,
    made: new Date().toISOString(),
    id: view.id,
    gen: index.gen,
    rev: index.rev,
    pass: view.pass,
    recovery: view.recovery,
    dataKey: view.dataKey,
    index: index.index,
    entries: kept.map(e => ({ id: e.id, version: e.version, size: e.data.length })),
    photos: photos.map(p => ({ id: p.id, size: p.data.length })),
  };
  const text = new TextEncoder().encode(JSON.stringify(header)),
    size = new Uint8Array(4);
  new DataView(size.buffer).setUint32(0, text.length);
  return new Blob([MAGIC, size, text, ...kept.map(e => e.data), ...photos.map(p => p.data)], { type: 'application/octet-stream' });
}

export interface Backup {
  made: string;
  origin: string;
  /** The garden's own name, if it had one. */
  name?: string;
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
/** Opens a backup and checks its entries; each photo is checked when it is read. */
export async function openBackup(file: Blob, s: Secret): Promise<Backup> {
  const start = await read(file.slice(0, 12)),
    bad = (): never => {
      throw new NotBackup();
    };
  if (start.length < 12 || new TextDecoder().decode(start.subarray(0, 8)) !== MAGIC) bad();
  const length = new DataView(start.buffer).getUint32(8);
  if (length > 1_000_000 || 12 + length > file.size) bad();
  let head: Header;
  try {
    head = JSON.parse(await file.slice(12, 12 + length).text());
  } catch {
    return bad();
  }
  const parts = (x: unknown): x is Part[] =>
    Array.isArray(x) && x.every(p => isGardenId(p?.id) && Number.isSafeInteger(p.size) && p.size > 0 && p.size <= GARDEN.photoBytes);
  if (head?.format !== 1 || !isGardenId(head.id) || !head.pass || !parts(head.entries) || !parts(head.photos)) bad();
  let at = 12 + length;
  const place = new Map<string, Blob>();
  for (const p of [...head.entries, ...head.photos]) {
    place.set(p.id, file.slice(at, at + p.size));
    at += p.size;
  }
  if (at !== file.size) bad();
  const raw = await masterOf(head, s),
    { key: master } = await useMaster(raw);
  raw.fill(0);
  const key = await useDataKey(await unseal(master, ['data', head.id, head.gen], unb64(head.dataKey))),
    sealed = await Promise.all(head.entries.map(async e => ({ id: e.id, version: e.version, data: await read(place.get(e.id)!) }))),
    marks = new Map(await Promise.all(sealed.map(async e => [e.id, await mark(e.data)] as const)));
  let index: Index['live'],
    name: string | undefined,
    noIndex = 0;
  try {
    ({ live: index, name } = await unsealJson<Index>(key, ['index', head.id, head.gen, head.rev], unb64(head.index)));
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
    // A version's number is not enough: an older garden went on from there with other words.
    if ((own?.version === e.version && same(own.content, e.content)) || origins.has(whole)) kept++;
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
        await g.save(null, 0, { ...e.content, origin }, photos);
        added++;
      }
    }
    progress(i + 1, b.entries.length);
  }
  if (b.name && !g.name) await g.rename(b.name);
  return { added, kept, damaged };
}
