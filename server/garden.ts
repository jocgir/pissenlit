// The garden: entries their owner alone, and at most one person they choose, can read. The browser encrypts all of it
// (src/ui/garden/crypto.ts); here are only ids, sizes, times and opaque bytes. A request with anything else is refused, so
// that a mistake in the page never leaves a word in clear in the database.
//
// Who may do what:
// - the owner reads with their session. To change anything they also show the token derived from the garden's master key: a
//   session left open on a device is not enough to damage a closed garden. Turning it off is the exception (someone who
//   forgot everything must be able to start again); it can be undone for 30 days;
// - the guest reads: my partner, chosen by name, as long as they and the owner are in the same group; anyone else, invited by
//   an address of theirs, until the owner ends it, with no group in common. They choose what opens it for them (a passphrase,
//   a passkey, their own garden), showing a token derived from the data key: their session alone cannot shut them out. Which
//   way they chose, and whether they have a garden, is never said to the owner: an access is accepted, or not yet;
// - each turns on their own passkeys, showing the same tokens; a passkey's envelope is one more way to the same key, and it
//   goes away with that person's access;
// - an invitation is accepted with its code, which is never sent here: a proof derived from it is. One bound to an address is
//   for the account that has confirmed it, whoever that is when it accepts. Whether an address has an account is never said,
//   nor looked for: the answer is the same;
// - one of the owner's gardens, the root, opens the others: they are told of, made and turned off only for someone who shows
//   the root's token. A guest of one of them is told nothing of the rest;
// - for anyone else a garden does not exist: 404, whether it does or not.
//
// Changes that go together are one D1 batch (a transaction) whose every statement asks for the revision they were made
// from: another device's change in between makes the whole batch do nothing, and the page is told (409).
import type { DeviceSlot, EntriesView, GardenGuest, GardensView, GuestView, PassSlot, RingsView } from '../shared/garden.ts';
import { GARDEN, isDeviceId, isGardenId, TOKEN_HEADER } from '../shared/garden.ts';
import { cleanEmail, throttle } from 'descaps-common';
import { memberOfMine, partnersOf, reach } from './access.ts';
import { displayName, needAccount, type Account } from './account.ts';
import { fail, HttpError, inJson, json, now, rid } from './util.ts';
import type { Body, Env } from './types.ts';

export type Blob = ArrayBuffer | number[];
interface GardenRow {
  id: string;
  owner: string;
  pass: Blob;
  salt: Blob;
  iterations: number;
  recovery: Blob;
  data_key: Blob;
  token: string;
  gen: number;
  rev: number;
  keys_rev: number;
  idx: Blob;
  rotation: string | null;
  root: string | null;
  ring: Blob | null;
  own: Blob | null;
}
export interface GuestRow {
  garden: string;
  account: string;
  member: string;
  gen: number;
  invite: Blob | null;
  expires: string | null;
  wrap: Blob | null;
  salt: Blob | null;
  iterations: number | null;
  token: string;
  ended: string | null;
}
interface EntryRow {
  id: string;
  version: number;
  data: Blob;
}
const DAY = 86_400_000;
const ago = (days: number): string => new Date(Date.now() - days * DAY).toISOString();

// What a request may hold.
export const bad = (): never => fail(400, 'garden.bad');
/** The fields of an object, refused when it has any other. */
export function only(x: unknown, fields: string[]): Record<string, unknown> {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return bad();
  if (Object.keys(x).some(k => !fields.includes(k))) bad();
  return x as Record<string, unknown>;
}
export const count = (x: unknown): number => (Number.isSafeInteger(x) && (x as number) > 0 ? (x as number) : bad());
export const gardenId = (x: unknown): string => (isGardenId(x) ? x : bad());
/** Refuses a page from before, which would drop what it does not know of an entry. */
export const knows = (format: unknown): void => {
  if (format !== GARDEN.format) fail(409, 'garden.oldPage');
};
export function list<T>(x: unknown, max: number, one: (y: unknown) => T): T[] {
  if (x === undefined) return [];
  return Array.isArray(x) && x.length <= max ? x.map(one) : bad();
}
export function bytes(x: unknown): Uint8Array {
  if (typeof x !== 'string' || !/^[\w-]+$/.test(x)) return bad();
  try {
    return Uint8Array.from(atob(x.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  } catch {
    return bad();
  }
}
/** Encrypted bytes: the format's number, the IV and the tag, 29 bytes in all, around what is hidden. */
const HEAD = 29;
/** A key of 32 bytes, encrypted: how long it is. In an invitation, what its code proves comes after it, as it is kept. */
const KEY = HEAD + 32;
/** A key of 32 bytes, encrypted. */
const sealedKey = (x: unknown): Uint8Array => {
  const b = bytes(x);
  return b[0] === 1 && b.length === KEY ? b : bad();
};
/** An index or an entry, encrypted: whole kilobytes. */
export const sealedText = (x: unknown, max: number): Uint8Array => {
  const b = bytes(x);
  return b[0] === 1 && b.length <= max && b.length > HEAD && (b.length - HEAD) % 1024 === 0 ? b : bad();
};
function passSlot(x: unknown): { wrap: Uint8Array; salt: Uint8Array; iterations: number } {
  const p = only(x, ['wrap', 'salt', 'iterations']),
    salt = bytes(p.salt),
    iterations = count(p.iterations);
  if (salt.length !== 32 || iterations < GARDEN.minIterations || iterations > GARDEN.maxIterations) bad();
  return { wrap: sealedKey(p.wrap), salt, iterations };
}

export function out(b: Blob): string {
  const u = new Uint8Array(b);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
const slot = (wrap: Blob, salt: Blob, iterations: number): PassSlot => ({ wrap: out(wrap), salt: out(salt), iterations });

/** The token of the request, as it is kept. */
const tokenHash = (req: Request): Promise<string> => hashOf(req.headers.get(TOKEN_HEADER));
async function hashOf(t: unknown): Promise<string> {
  if (typeof t !== 'string' || !/^[\w-]{43}$/.test(t)) return fail(403, 'garden.locked');
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t))));
}
const hex = (b: Uint8Array): string => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
const unhex = (s: string): number[] => (s.match(/../g) ?? []).map(x => Number.parseInt(x, 16));
/**
 * The gardens in use, each with its real owner: one opened by another (`root`) is its root's owner's, and goes away with it.
 * What reads a garden for someone starts here.
 */
export const LIVE = `(SELECT g.*, COALESCE(r.owner, g.owner) whose FROM dream_gardens g LEFT JOIN dream_gardens r ON r.id=g.root
  WHERE g.deleted IS NULL AND (g.root IS NULL OR (r.id IS NOT NULL AND r.deleted IS NULL)))`;
export type Live = GardenRow & { whose: string };
const live = async (env: Env, id: string): Promise<Live | null> =>
  env.DB.prepare(`SELECT * FROM ${LIVE} WHERE id=?`).bind(id).first<Live>();
/** Without the garden's token: closed; and one opened by another is not even said to be there. */
const locked = (g: Live): never => (g.root ? none() : fail(403, 'garden.locked'));
const shows = async (req: Request, g: Live): Promise<boolean> => (await tokenHash(req).catch(() => '')) === g.token;
/** My garden, opened: needed for anything that changes it. */
export async function opened(env: Env, req: Request, id: string): Promise<{ me: Account; g: Live }> {
  const me = await needAccount(env, req),
    g = await live(env, id);
  if (g?.whose !== me.id) return none();
  if (!(await shows(req, g))) locked(g);
  return { me, g };
}

/** Accepted, by any way, and not over: an invitation is erased once used, and only then. */
export const ACCEPTED = 'invite IS NULL AND ended IS NULL';
/** The id, among the guest's passkeys, of the envelope that their own garden opens: « : » is in no passkey's id. */
const OWN = 'own:';

/**
 * Whom an invitation waits for when it is for an address: this and the address, in place of the account, until that one
 * accepts it; this alone once the address is erased. And, in place of the member, someone who is not invited as one. « : » is
 * in no account's nor member's id: code from before sees nobody there.
 */
export const MAIL = 'mail:';
/** An SQL condition: the row still says an address. Written so that the index on the accounts serves. */
const ADDRESSED = `account>'${MAIL}' AND account<'mail;'`;
/** What a row may say in place of its account and still mean me: my confirmed addresses. */
const addressesOf = async (env: Env, account: string): Promise<string[]> =>
  env.PL
    ? (await env.PL.prepare('SELECT email FROM account_emails WHERE account_id=?').bind(account).all<{ email: string }>()).results.map(
        r => r.email,
      )
    : [];
const asMe = async (env: Env, me: Account): Promise<string> => JSON.stringify((await addressesOf(env, me.id)).map(e => MAIL + e));

/**
 * A guest still sees the garden: invited by an address, until the owner ends it; as a person of a group, while they are that
 * active person, in a group its owner is in too.
 */
export async function sees(env: Env, owner: string, guest: Pick<GuestRow, 'account' | 'member' | 'ended'>): Promise<boolean> {
  if (guest.ended || !env.PL) return false;
  if (guest.member === MAIL) return true;
  // Not accepted yet by whoever has that address: the group's own word is enough to name them.
  if (!guest.account.startsWith(MAIL) && !(await reach(env, guest.account)).members.includes(guest.member)) return false;
  const at = await env.PL.prepare('SELECT group_id FROM members WHERE id=? AND active=1').bind(guest.member).first<{ group_id: string }>();
  return !!at && (await reach(env, owner)).groups.includes(at.group_id);
}
/** A garden I may read, mine or opened to me; 404 otherwise. */
export async function readable(env: Env, req: Request, id: string): Promise<{ g: Live; mine: boolean }> {
  const me = await needAccount(env, req);
  const g = (await live(env, id)) || none();
  // One opened by another: only once it is, or the session alone would tell of it.
  if (g.whose === me.id) return g.root && !(await shows(req, g)) ? none() : { g, mine: true };
  const guest = await env.DB.prepare(`SELECT * FROM dream_garden_guests WHERE garden=? AND account=? AND ${ACCEPTED}`)
    .bind(id, me.id)
    .first<GuestRow>();
  return guest && (await sees(env, g.whose, guest)) ? { g, mine: false } : none();
}
export const none = (): never => fail(404, 'garden.notFound');

/**
 * Erases what was deleted more than 30 days ago, and the photos sent for an entry that was never saved: everyone's, since
 * someone who turned their garden off may never come back to this page.
 */
async function sweep(env: Env): Promise<void> {
  const old = ago(GARDEN.binDays),
    // Those opened by one that goes away go with it, or after it when code from before erased it alone.
    gone = `SELECT g.id FROM dream_gardens g LEFT JOIN dream_gardens r ON r.id=g.root
      WHERE g.deleted<?1 OR r.deleted<?1 OR (g.root IS NOT NULL AND r.id IS NULL)`;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM dream_garden_photos WHERE kept=0 AND created<?').bind(ago(1)),
    env.DB.prepare(`DELETE FROM dream_garden_photos WHERE (garden, gen, entry) IN
      (SELECT garden, gen, id FROM dream_garden_entries WHERE deleted<?)`).bind(old),
    env.DB.prepare(`DELETE FROM dream_garden_messages WHERE (garden, gen, entry) IN
      (SELECT garden, gen, id FROM dream_garden_entries WHERE deleted<?)`).bind(old),
    env.DB.prepare('DELETE FROM dream_garden_entries WHERE deleted<?').bind(old),
    ...['photos', 'messages', 'reads', 'entries', 'guests', 'keys'].map(t =>
      env.DB.prepare(`DELETE FROM dream_garden_${t} WHERE garden IN (${gone})`).bind(old),
    ),
    env.DB.prepare(`DELETE FROM dream_gardens WHERE root IS NOT NULL AND id IN (${gone})`).bind(old),
    env.DB.prepare('DELETE FROM dream_gardens WHERE deleted<?').bind(old),
    // An address is kept as long as someone may accept with it.
    env.DB.prepare(
      `UPDATE dream_garden_guests SET account='${MAIL}', invite=x'' WHERE ${ADDRESSED} AND (expires IS NULL OR expires<=?)`,
    ).bind(now()),
    // What a garden gone for good opened: nothing can open it any more.
    env.DB.prepare(`DELETE FROM dream_garden_keys WHERE guest=1 AND id LIKE '${OWN}%'
      AND substr(id, ${OWN.length + 1}) NOT IN (SELECT id FROM dream_gardens)`),
  ]);
}

/**
 * GET /api/garden[?invite=<id>]: mine (the root: that there are others is said once it is open), those turned off lately, and
 * those opened to me. One that someone outside my groups invites my address to is there only when asked for, as its link does:
 * nobody can show me something by typing my address.
 */
export async function gardensView(env: Env, req: Request): Promise<Response> {
  const me = await needAccount(env, req);
  await sweep(env);
  const g = await env.DB.prepare('SELECT * FROM dream_gardens WHERE owner=? AND deleted IS NULL').bind(me.id).first<GardenRow>();
  const off = await env.DB.prepare('SELECT id, deleted FROM dream_gardens WHERE owner=? AND deleted IS NOT NULL ORDER BY deleted DESC')
    .bind(me.id)
    .all<{ id: string; deleted: string }>();
  const guests = await env.DB.prepare(`SELECT u.*, g.whose owner, g.gen current FROM dream_garden_guests u JOIN ${LIVE} g ON g.id=u.garden
    WHERE (u.account=?1 OR (u.account IN (SELECT value FROM json_each(?2)) AND (u.member<>'${MAIL}' OR u.garden=?3)))
      AND g.whose<>?1 AND u.ended IS NULL ORDER BY u.created, u.garden`)
    .bind(me.id, await asMe(env, me), new URL(req.url).searchParams.get('invite') ?? '')
    .all<GuestRow & { owner: string; current: number }>();
  const others: GuestView[] = [];
  for (const u of guests.results) {
    if (!(await sees(env, u.owner, { ...u, account: me.id }))) continue;
    const invite = u.invite && (u.expires ?? '') > now() ? out(new Uint8Array(u.invite).slice(0, KEY).buffer) : null;
    if (!invite && u.invite) continue;
    const keys = u.invite ? [] : await devicesOf(env, u.garden, true),
      own = keys.find(d => d.id.startsWith(OWN));
    others.push({
      id: u.garden,
      // Without a group, the owner signs as they do everywhere: with the start of their address.
      name: await displayName(env, { id: u.owner, email: u.member === MAIL ? await primaryOf(env, u.owner) : null }),
      gen: u.current,
      invite,
      byMail: u.member === MAIL,
      pass: u.wrap ? slot(u.wrap, u.salt!, u.iterations!) : null,
      devices: keys.filter(d => d !== own),
      mine: own ? { garden: own.id.slice(OWN.length), wrap: own.wrap } : null,
    });
  }
  return json({
    mine: g && {
      id: g.id,
      gen: g.gen,
      rev: g.rev,
      keysRev: g.keys_rev,
      pass: slot(g.pass, g.salt, g.iterations),
      recovery: out(g.recovery),
      dataKey: out(g.data_key),
      guest: await guestOf(env, { id: g.id, whose: me.id }),
      devices: await devicesOf(env, g.id, false),
    },
    off: off.results,
    others,
  } satisfies GardensView);
}
const primaryOf = async (env: Env, account: string): Promise<string | null> =>
  (await env.PL!.prepare('SELECT email FROM accounts WHERE id=?').bind(account).first<{ email: string | null }>())?.email ?? null;
/** The passkeys of the owner, or of the guest. */
async function devicesOf(env: Env, garden: string, guest: boolean): Promise<DeviceSlot[]> {
  const r = await env.DB.prepare('SELECT id, wrap, name, created FROM dream_garden_keys WHERE garden=? AND guest=? ORDER BY created, id')
    .bind(garden, Number(guest))
    .all<{ id: string; wrap: Blob; name: Blob; created: string }>();
  return r.results.map(d => ({ id: d.id, wrap: out(d.wrap), name: out(d.name), created: d.created }));
}
/** Whom my garden is open to, as I see it. */
async function guestOf(env: Env, g: Pick<Live, 'id' | 'whose'>): Promise<GardenGuest | null> {
  const u = await env.DB.prepare('SELECT * FROM dream_garden_guests WHERE garden=?').bind(g.id).first<GuestRow>();
  if (!u) return null;
  const byMail = u.member === MAIL,
    m = byMail ? null : await env.PL?.prepare('SELECT name FROM members WHERE id=?').bind(u.member).first<{ name: string }>();
  return {
    // Neither the address nor who accepted: the owner has their own name for them, encrypted (src/ui/garden/ring.ts).
    member: byMail ? '' : u.member,
    byMail,
    name: u.ended || (await sees(env, g.whose, u)) ? (m?.name ?? '') : '',
    state: u.ended ? 'ended' : !u.invite ? 'open' : (u.expires ?? '') > now() ? 'invited' : 'expired',
  };
}

/** POST /api/garden */
export async function create(env: Env, req: Request, b: Body): Promise<Response> {
  const me = await needAccount(env, req),
    x = only(b, ['id', 'pass', 'recovery', 'dataKey', 'index']),
    p = passSlot(x.pass),
    at = now();
  const r =
    await env.DB.prepare(`INSERT OR IGNORE INTO dream_gardens (id, owner, pass, salt, iterations, recovery, data_key, token, idx, created, updated)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(
        gardenId(x.id),
        me.id,
        p.wrap,
        p.salt,
        p.iterations,
        sealedKey(x.recovery),
        sealedKey(x.dataKey),
        await tokenHash(req),
        sealedText(x.index, GARDEN.indexBytes),
        at,
        at,
      )
      .run();
  if (!r.meta.changes) fail(409, 'garden.exists');
  return json({ ok: true });
}
/** GET /api/garden/:root/ring: my other locked categories, once the root is open. */
export async function ringView(env: Env, req: Request, id: string): Promise<Response> {
  const { me, g } = await opened(env, req, id);
  if (g.root) return none();
  const rows = await env.DB.prepare('SELECT * FROM dream_gardens WHERE root=? ORDER BY created, id')
    .bind(id)
    .all<GardenRow & { deleted: string | null }>();
  const others = await Promise.all(
    rows.results.map(async r => ({
      id: r.id,
      gen: r.gen,
      rev: r.rev,
      ring: out(r.ring!),
      dataKey: out(r.data_key),
      guest: await guestOf(env, { id: r.id, whose: me.id }),
      deleted: r.deleted,
      index: out(r.idx),
    })),
  );
  return json({
    own: g.own && out(g.own),
    gen: g.gen,
    guest: await guestOf(env, g),
    others: others.flatMap(({ deleted, index, ...r }) => (deleted ? [] : [r])),
    off: others.flatMap(({ deleted, ...r }) => (deleted ? [{ ...r, deleted }] : [])),
  } satisfies RingsView);
}
/** POST /api/garden/:root/ring: one more, opened by the root. Asked for again without an answer, it is there once. */
export async function addRing(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const { g } = await opened(env, req, id),
    x = only(b, ['id', 'ring', 'dataKey', 'index', 'token']),
    at = now(),
    nothing = new Uint8Array(0);
  if (g.root) return none();
  const r = await env.DB.prepare(`INSERT OR IGNORE INTO dream_gardens
      (id, owner, pass, salt, iterations, recovery, data_key, token, idx, created, updated, root, ring)
    SELECT ?1,?1,?2,?2,0,?2,?3,?4,?5,?6,?6,?7,?8 WHERE EXISTS (SELECT 1 FROM dream_gardens WHERE id=?7 AND deleted IS NULL)
      AND (SELECT COUNT(*) FROM dream_gardens WHERE root=?7 AND deleted IS NULL) < ${GARDEN.ring}`)
    .bind(
      gardenId(x.id),
      nothing,
      sealedKey(x.dataKey),
      await hashOf(x.token),
      sealedText(x.index, GARDEN.indexBytes),
      at,
      g.id,
      sealedKey(x.ring),
    )
    .run();
  if (!r.meta.changes) {
    const n = await env.DB.prepare('SELECT COUNT(*) n FROM dream_gardens WHERE root=? AND deleted IS NULL')
      .bind(g.id)
      .first<{ n: number }>();
    if (n!.n >= GARDEN.ring) fail(400, 'garden.ringMax', { max: GARDEN.ring });
    fail(409, 'garden.changed');
  }
  return json({ ok: true });
}
/** PUT /api/garden/:root/own */
export async function saveOwn(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const { g } = await opened(env, req, id),
    x = only(b, ['was', 'own']);
  if (g.root) return none();
  const r = await env.DB.prepare('UPDATE dream_gardens SET own=? WHERE id=? AND own IS ? AND deleted IS NULL')
    .bind(sealedText(x.own, HEAD + 8 * 1024), id, x.was === null ? null : bytes(x.was))
    .run();
  if (!r.meta.changes) fail(409, 'garden.changed');
  return json({ ok: true });
}
/** The root of a garden opened by another, for its owner once the root is open; `of`: that one, in use or turned off. */
async function ringOf(env: Env, req: Request, root: string, of: string): Promise<void> {
  const { g } = await opened(env, req, root);
  const is = await env.DB.prepare('SELECT 1 FROM dream_gardens WHERE id=? AND root=?').bind(of, g.id).first();
  if (!is) none();
}
/** DELETE /api/garden/:root/ring/:id?rev=…: that one alone is turned off, as it was read, and kept 30 days as it is. */
export async function dropRing(env: Env, req: Request, root: string, id: string): Promise<Response> {
  await ringOf(env, req, root, id);
  const rev = count(Number(new URL(req.url).searchParams.get('rev'))),
    r = await env.DB.prepare('UPDATE dream_gardens SET deleted=? WHERE id=? AND deleted IS NULL AND rev=?').bind(now(), id, rev).run();
  // Turned off already is fine; changed since, what was added would go with it.
  if (!r.meta.changes && (await env.DB.prepare('SELECT 1 FROM dream_gardens WHERE id=? AND deleted IS NULL').bind(id).first()))
    fail(409, 'garden.changed');
  return json({ ok: true });
}
/** POST /api/garden/:root/ring/:id/restore */
export async function takeRing(env: Env, req: Request, root: string, id: string): Promise<Response> {
  await ringOf(env, req, root, id);
  const r = await env.DB.prepare(`UPDATE dream_gardens SET deleted=NULL WHERE id=?1 AND (deleted IS NULL OR
      (deleted>=?3 AND (SELECT COUNT(*) FROM dream_gardens WHERE root=?2 AND deleted IS NULL) < ${GARDEN.ring}))`)
    .bind(id, root, ago(GARDEN.binDays))
    .run();
  if (!r.meta.changes) fail(400, 'garden.ringMax', { max: GARDEN.ring });
  return json({ ok: true });
}
/**
 * DELETE /api/garden/:id: the root is turned off, with those it opens, and kept 30 days as it is. `?empty`: only when nothing
 * is left in it nor beside it, nor someone else's that it opens.
 */
export async function turnOff(env: Env, req: Request, id: string): Promise<Response> {
  const me = await needAccount(env, req);
  const empty = new URL(req.url).searchParams.has('empty');
  // Its answer would tell of the others.
  if (empty) await opened(env, req, id);
  const r = await env.DB.prepare(
    `UPDATE dream_gardens SET deleted=?1 WHERE id=?2 AND owner=?3 AND deleted IS NULL ${
      empty
        ? `AND NOT EXISTS (SELECT 1 FROM dream_gardens o WHERE o.root=?2 AND o.deleted IS NULL)
        AND NOT EXISTS (SELECT 1 FROM dream_garden_entries e WHERE e.garden=?2 AND e.gen=dream_gardens.gen AND e.deleted IS NULL)
        AND NOT EXISTS (SELECT 1 FROM dream_garden_keys k WHERE k.guest=1 AND k.id='${OWN}'||?2)`
        : ''
    }`,
  )
    .bind(now(), id, me.id)
    .run();
  if (!r.meta.changes) {
    if (empty && (await live(env, id))?.whose === me.id) fail(409, 'garden.changed');
    none();
  }
  return json({ ok: true });
}
export async function turnOn(env: Env, req: Request, id: string): Promise<Response> {
  const me = await needAccount(env, req);
  const off = await env.DB.prepare('SELECT 1 FROM dream_gardens WHERE id=? AND owner=? AND deleted>=?')
    .bind(id, me.id, ago(GARDEN.binDays))
    .first();
  if (!off) none();
  // One garden at a time: the unique index refuses a second.
  const r = await env.DB.prepare('UPDATE OR IGNORE dream_gardens SET deleted=NULL WHERE id=? AND owner=?').bind(id, me.id).run();
  if (!r.meta.changes) fail(409, 'garden.exists');
  return json({ ok: true });
}
/** PUT /api/garden/:id/keys: another passphrase or recovery code around the same master key. */
export async function saveKeys(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const { g } = await opened(env, req, id),
    x = only(b, ['keysRev', 'pass', 'recovery']),
    set: string[] = [],
    binds: unknown[] = [];
  if (x.pass !== undefined) {
    const p = passSlot(x.pass);
    set.push('pass=?', 'salt=?', 'iterations=?');
    binds.push(p.wrap, p.salt, p.iterations);
  }
  if (x.recovery !== undefined) {
    set.push('recovery=?');
    binds.push(sealedKey(x.recovery));
  }
  if (!set.length) bad();
  const r = await env.DB.prepare(`UPDATE dream_gardens SET ${set.join(', ')}, keys_rev=keys_rev+1, updated=? WHERE id=? AND keys_rev=?`)
    .bind(...binds, now(), g.id, count(x.keysRev))
    .run();
  if (!r.meta.changes) fail(409, 'garden.changed');
  return json({ ok: true });
}

/** The person who shows they opened the garden, its owner or its guest; `who`: what asks for it again in a statement. */
export async function openedByEither(env: Env, req: Request, id: string): Promise<{ guest: boolean; who: string; ask: unknown[] }> {
  const { g, mine } = await readable(env, req, id),
    token = await tokenHash(req);
  if (mine) {
    if (token !== g.token) locked(g);
    return { guest: false, who: 'EXISTS (SELECT 1 FROM dream_gardens WHERE id=? AND token=? AND deleted IS NULL)', ask: [id, token] };
  }
  const who = `EXISTS (SELECT 1 FROM dream_garden_guests WHERE garden=? AND token=? AND ${ACCEPTED})`;
  if (!(await env.DB.prepare(`SELECT 1 WHERE ${who}`).bind(id, token).first())) fail(403, 'garden.locked');
  return { guest: true, who, ask: [id, token] };
}
/** POST /api/garden/:id/devices: one more passkey for whoever asks. */
export async function addDevice(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const { guest, who, ask } = await openedByEither(env, req, id),
    x = only(b, ['id', 'gen', 'wrap', 'name']),
    device = isDeviceId(x.id) ? x.id : bad(),
    gen = count(x.gen),
    mine = [id, Number(guest)];
  const r = await env.DB.prepare(`INSERT OR IGNORE INTO dream_garden_keys (garden, id, guest, gen, wrap, name, created) SELECT ?,?,?,?,?,?,?
    WHERE ${who} AND EXISTS (SELECT 1 FROM dream_gardens WHERE id=? AND gen=?)
      AND (SELECT COUNT(*) FROM dream_garden_keys WHERE garden=? AND guest=?) < ?`)
    .bind(
      id,
      device,
      Number(guest),
      gen,
      sealedKey(x.wrap),
      sealedText(x.name, HEAD + 1024),
      now(),
      ...ask,
      id,
      gen,
      ...mine,
      GARDEN.devices,
    )
    .run();
  if (!r.meta.changes) {
    const n = await env.DB.prepare('SELECT COUNT(*) n FROM dream_garden_keys WHERE garden=? AND guest=?')
      .bind(...mine)
      .first<{ n: number }>();
    if (n!.n >= GARDEN.devices) fail(400, 'garden.devicesMax', { max: GARDEN.devices });
    fail(409, 'garden.changed');
  }
  return json({ ok: true });
}
/** DELETE /api/garden/:id/devices/:device: one of mine, from any device where the garden is open. Gone already is fine. */
export async function removeDevice(env: Env, req: Request, id: string, device: string): Promise<Response> {
  const { guest } = await openedByEither(env, req, id);
  await env.DB.prepare('DELETE FROM dream_garden_keys WHERE garden=? AND id=? AND guest=?').bind(id, device, Number(guest)).run();
  return json({ ok: true });
}

/** GET /api/garden/:id/entries: the index and the entries, read together. */
export async function entriesView(env: Env, req: Request, id: string): Promise<Response> {
  const { mine } = await readable(env, req, id);
  const [garden, rows] = await env.DB.batch([
    env.DB.prepare('SELECT gen, rev, idx, data_key FROM dream_gardens WHERE id=?').bind(id),
    env.DB.prepare(`SELECT id, version, data FROM dream_garden_entries WHERE garden=?1 AND gen=(SELECT gen FROM dream_gardens WHERE id=?1)
      ${mine ? '' : 'AND deleted IS NULL'}`).bind(id),
  ]);
  const g = (garden.results as Pick<GardenRow, 'gen' | 'rev' | 'idx' | 'data_key'>[])[0] ?? none();
  return json({
    gen: g.gen,
    rev: g.rev,
    index: out(g.idx),
    dataKey: mine ? out(g.data_key) : null,
    entries: (rows.results as EntryRow[]).map(e => ({ id: e.id, version: e.version, data: out(e.data) })),
  } satisfies EntriesView);
}

/** POST /api/garden/:id/changes: entries written, deleted or brought back, with the index that says so. */
export async function change(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const { g } = await opened(env, req, id),
    x = only(b, ['format', 'gen', 'rev', 'index', 'put', 'remove', 'restore', 'forget', 'heard']);
  knows(x.format);
  const gen = count(x.gen),
    rev = count(x.rev),
    index = sealedText(x.index, GARDEN.indexBytes),
    at = now();
  const put = list(x.put, GARDEN.batch, y => {
    const e = only(y, ['id', 'version', 'data', 'photos']);
    return {
      id: gardenId(e.id),
      version: count(e.version),
      data: sealedText(e.data, GARDEN.entryBytes),
      photos: list(e.photos, GARDEN.photos, gardenId),
    };
  });
  const remove = list(x.remove, GARDEN.entries, gardenId),
    restore = list(x.restore, GARDEN.entries, gardenId),
    // Those may not be there: that can be what is wrong with them.
    forget = list(x.forget, 5000, gardenId),
    heard = list(x.heard, GARDEN.batch, y => {
      const e = only(y, ['entry', 'last']);
      return { entry: gardenId(e.entry), last: e.last === 0 ? 0 : count(e.last) };
    });
  if (gen !== g.gen || rev !== g.rev) fail(409, 'garden.changed');
  // Read before the batch: what is read here only changes with the revision, which the batch asks for.
  const rows = await env.DB.prepare('SELECT id, version, deleted FROM dream_garden_entries WHERE garden=? AND gen=?')
    .bind(id, gen)
    .all<{ id: string; version: number; deleted: string | null }>();
  const live = new Map(rows.results.filter(r => !r.deleted).map(r => [r.id, r.version])),
    binned = new Set(rows.results.filter(r => r.deleted).map(r => r.id));
  if (put.some(e => binned.has(e.id) || e.version !== (live.get(e.id) ?? 0) + 1)) fail(409, 'garden.changed');
  if (remove.some(e => !live.has(e)) || restore.some(e => !binned.has(e))) fail(409, 'garden.changed');
  for (const e of forget) live.delete(e);
  if (live.size + put.filter(e => !live.has(e.id)).length + restore.length - remove.length > GARDEN.entries)
    fail(400, 'garden.tooMany', { max: GARDEN.entries });
  const wanted = put.flatMap(e => e.photos.map(p => [e.id, p].join()));
  if (wanted.length) {
    const there = await env.DB.prepare('SELECT entry, id FROM dream_garden_photos WHERE garden=? AND gen=?')
      .bind(id, gen)
      .all<{ entry: string; id: string }>();
    const have = new Set(there.results.map(p => [p.entry, p.id].join()));
    if (wanted.some(p => !have.has(p))) bad();
  }
  // Nothing said since what the owner accepted to lose: messages do not change the revision.
  const since = `SELECT 1 FROM json_each(?) h JOIN dream_garden_messages m ON m.garden=? AND m.gen=? AND m.entry=json_extract(h.value, '$.entry')
      AND m.pos>json_extract(h.value, '$.last')`,
    said = [JSON.stringify(heard), id, gen];
  const same = `EXISTS (SELECT 1 FROM dream_gardens WHERE id=? AND gen=? AND rev=? AND deleted IS NULL) AND NOT EXISTS (${since})`,
    ask = [id, gen, rev, ...said];
  const mark = (deleted: string | null, ids: string[]): D1PreparedStatement =>
    env.DB.prepare(`UPDATE dream_garden_entries SET deleted=?, updated=? WHERE garden=? AND gen=? AND id ${inJson} AND ${same}`).bind(
      deleted,
      at,
      id,
      gen,
      JSON.stringify(ids),
      ...ask,
    );
  const done = await env.DB.batch([
    ...put.flatMap(e => [
      env.DB.prepare(`INSERT INTO dream_garden_entries (garden, gen, id, version, updated, data) SELECT ?,?,?,?,?,? WHERE ${same}
        ON CONFLICT (garden, gen, id) DO UPDATE SET version=excluded.version, updated=excluded.updated, data=excluded.data`).bind(
        id,
        gen,
        e.id,
        e.version,
        at,
        e.data,
        ...ask,
      ),
      env.DB.prepare(`UPDATE dream_garden_photos SET kept=1 WHERE garden=? AND gen=? AND entry=? AND id ${inJson} AND ${same}`).bind(
        id,
        gen,
        e.id,
        JSON.stringify(e.photos),
        ...ask,
      ),
      env.DB.prepare(
        `DELETE FROM dream_garden_photos WHERE garden=? AND gen=? AND entry=? AND kept=1 AND id NOT ${inJson} AND ${same}`,
      ).bind(id, gen, e.id, JSON.stringify(e.photos), ...ask),
    ]),
    ...(remove.length ? [mark(at, remove)] : []),
    ...(restore.length ? [mark(null, restore)] : []),
    ...(forget.length
      ? [
          ['photos', 'entry'],
          ['messages', 'entry'],
          ['entries', 'id'],
        ].map(([t, c]) =>
          env.DB.prepare(`DELETE FROM dream_garden_${t} WHERE garden=? AND gen=? AND ${c} ${inJson} AND ${same}`).bind(
            id,
            gen,
            JSON.stringify(forget),
            ...ask,
          ),
        )
      : []),
    env.DB.prepare(
      `UPDATE dream_gardens SET rev=rev+1, idx=?, updated=? WHERE id=? AND gen=? AND rev=? AND deleted IS NULL AND NOT EXISTS (${since})`,
    ).bind(index, at, ...ask),
  ]);
  if (!done.at(-1)!.meta.changes) {
    if (
      heard.length &&
      (await env.DB.prepare(since)
        .bind(...said)
        .first())
    )
      fail(409, 'garden.talkNew');
    fail(409, 'garden.changed');
  }
  return json({ ok: true });
}

/** GET /api/garden/:id/photos/:photo */
export async function getPhoto(env: Env, req: Request, id: string, photo: string): Promise<Response> {
  const { g, mine } = await readable(env, req, id);
  const p =
    (await env.DB.prepare(`SELECT p.data FROM dream_garden_photos p JOIN dream_garden_entries e ON e.garden=p.garden AND e.gen=p.gen AND e.id=p.entry
      WHERE p.garden=? AND p.gen=? AND p.id=? AND p.kept=1 ${mine ? '' : 'AND e.deleted IS NULL'}`)
      .bind(id, g.gen, photo)
      .first<{ data: Blob }>()) || none();
  return new Response(new Uint8Array(p.data), {
    headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' },
  });
}
/**
 * PUT /api/garden/:id/photos/:photo?entry=…&gen=…[&rotation=…]: a photo's encrypted bytes. It is kept once its entry is
 * saved with it, or, sent for the next data key, once that key is in use.
 */
export async function putPhoto(env: Env, req: Request, id: string, photo: string): Promise<Response> {
  const { g } = await opened(env, req, id),
    q = new URL(req.url).searchParams,
    entry = gardenId(q.get('entry')),
    gen = count(Number(q.get('gen'))),
    rotation = q.get('rotation');
  if (Number(req.headers.get('content-length') || 0) > GARDEN.photoBytes) fail(413, 'photo.tooBig');
  const data = new Uint8Array(await req.arrayBuffer());
  if (data.length > GARDEN.photoBytes) fail(413, 'photo.tooBig');
  if (data[0] !== 1 || data.length <= HEAD) bad();
  const add = `INSERT INTO dream_garden_photos (garden, gen, id, entry, bytes, created, data) SELECT ?,?,?,?,?,?,?
    WHERE EXISTS (SELECT 1 FROM dream_gardens WHERE id=? AND gen=?`;
  const values = [id, gen, gardenId(photo), entry, data.length, now(), data];
  if (rotation) {
    // Only a photo there is, as big: a change of key adds nothing.
    const r =
      await env.DB.prepare(`${add} AND rotation=?) AND EXISTS (SELECT 1 FROM dream_garden_photos WHERE garden=? AND gen=? AND id=? AND entry=? AND bytes=?)
      ON CONFLICT (garden, gen, id) DO UPDATE SET data=excluded.data`)
        .bind(...values, id, gen - 1, rotation, id, gen - 1, photo, entry, data.length)
        .run();
    if (!r.meta.changes) fail(409, 'garden.changed');
    return json({ ok: true });
  }
  if (gen !== g.gen) fail(409, 'garden.changed');
  // Those of a garden turned off count too: making one after another gives no more room.
  const sum = env.DB.prepare(`SELECT COALESCE(SUM(bytes), 0) every, (SELECT COALESCE(SUM(p.bytes), 0)
      FROM dream_gardens g LEFT JOIN dream_gardens r ON r.id=g.root JOIN dream_garden_photos p ON p.garden=g.id AND p.gen=g.gen
      WHERE COALESCE(r.owner, g.owner)=?) mine FROM dream_garden_photos`).bind(g.whose);
  const full = async (): Promise<boolean> => {
    const s = (await sum.first<{ every: number; mine: number }>())!;
    return s.mine + data.length > GARDEN.totalBytes || s.every + data.length > GARDEN.allBytes;
  };
  if (await full()) {
    // Those of a save or a restore that stopped are erased first, without waiting for a day.
    await env.DB.prepare('DELETE FROM dream_garden_photos WHERE garden=? AND gen=? AND kept=0 AND created<?')
      .bind(id, gen, new Date(Date.now() - 10 * 60_000).toISOString())
      .run();
    if (await full()) fail(413, 'photo.full');
  }
  const r = await env.DB.prepare(`${add}) ON CONFLICT DO NOTHING`)
    .bind(...values, id, gen)
    .run();
  if (!r.meta.changes) fail(409, 'garden.changed');
  return json({ ok: true });
}

/** Whom an invitation is for, as a row says it. */
type Invited = Pick<GuestRow, 'account' | 'member'>;
/** My partner. Without an account yet, by the address the group knows: the answer is the same. */
async function partner(env: Env, me: Account, id: unknown): Promise<Invited> {
  const { member, account, email } = await memberOfMine(env, me, typeof id === 'string' ? id : bad());
  if (account === me.id) bad();
  if (!(await partnersOf(env, me)).some(p => p.ids.includes(member.id))) fail(409, 'garden.notPartner');
  return { member: member.id, account: account ?? (email ? MAIL + email : fail(409, 'garden.noAddress')) };
}
/** Anyone, by an address. Only mine are looked at. */
async function someone(env: Env, me: Account, address: unknown): Promise<Invited> {
  const email = cleanEmail(address);
  if ((await addressesOf(env, me.id)).includes(email)) fail(400, 'garden.ownAddress');
  return { member: MAIL, account: MAIL + email };
}
/**
 * POST /api/garden/:id/guest: invites my partner (`member`), or anyone by an address (`email`); or the same person again
 * (`again`: a link lost, a passphrase forgotten), whoever they are: they had been invited already.
 */
export async function invite(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const { me, g } = await opened(env, req, id);
  // A page from before invited anyone of the groups, and gave no proof.
  if (b.other !== undefined || b.proof === undefined) fail(409, 'garden.oldPage');
  const x = only(b, ['member', 'email', 'again', 'gen', 'invite', 'proof', 'token', 'told']);
  if ([x.member, x.email, x.again].filter(y => y !== undefined).length !== 1 || (x.again !== undefined && x.again !== true)) bad();
  if (x.told !== undefined && typeof x.told !== 'boolean') bad();
  // Someone new would read what was said here before, and so would one who never came in: a page that does not say so to the
  // owner is too old to invite them.
  if (
    x.told !== true &&
    (await env.DB.prepare(`SELECT 1 FROM dream_garden_messages WHERE garden=?1 AND gen=?2
      AND NOT (?3 AND EXISTS (SELECT 1 FROM dream_garden_guests WHERE garden=?1 AND gen=?2 AND invite IS NULL)) LIMIT 1`)
      .bind(id, g.gen, Number(x.again === true))
      .first())
  )
    fail(409, x.told === undefined ? 'garden.oldPage' : 'garden.changed');
  const who = x.member !== undefined ? await partner(env, me, x.member) : x.email !== undefined ? await someone(env, me, x.email) : null,
    gen = count(x.gen),
    key = Uint8Array.from([...sealedKey(x.invite), ...unhex(await hashOf(x.proof))]),
    token = await hashOf(x.token),
    expires = new Date(Date.now() + GARDEN.inviteDays * DAY).toISOString();
  await throttle(env.PL!, `garden-invite:${me.id}`, GARDEN.invites, DAY, 'account.tooManyCodes').catch(e => {
    throw (e as { status?: number }).status === 429 ? new HttpError(429, 'garden.tooManyInvites') : e;
  });
  const there = 'EXISTS (SELECT 1 FROM dream_gardens WHERE id=? AND gen=? AND deleted IS NULL)',
    afresh = 'wrap=NULL, salt=NULL, iterations=NULL';
  let add: D1PreparedStatement;
  if (who)
    // Someone else had the key, or could have: it must change first (the end of their access does it). My partner is the same
    // one with an account made since, or once the address of an invitation that expired is erased.
    add = env.DB.prepare(`INSERT INTO dream_garden_guests (garden, account, member, gen, invite, expires, token, created)
      SELECT ?1,?2,?3,?4,?5,?6,?7,?8 WHERE EXISTS (SELECT 1 FROM dream_gardens WHERE id=?1 AND gen=?4 AND deleted IS NULL)
      ON CONFLICT (garden) DO UPDATE SET account=excluded.account, member=excluded.member, invite=excluded.invite, expires=excluded.expires, token=excluded.token, ${afresh}
        WHERE gen=excluded.gen AND ended IS NULL AND ((account=excluded.account AND (member='${MAIL}')=(excluded.member='${MAIL}'))
          OR (member=excluded.member AND member<>'${MAIL}' AND substr(account,1,${MAIL.length})='${MAIL}'))`).bind(
      id,
      who.account,
      who.member,
      gen,
      key,
      expires,
      token,
      now(),
    );
  else {
    const u = await env.DB.prepare('SELECT * FROM dream_garden_guests WHERE garden=?').bind(id).first<GuestRow>();
    if (!u || !(await sees(env, g.whose, u))) return fail(409, 'garden.changed');
    // An address erased is typed again, once the key has changed.
    add =
      env.DB.prepare(`UPDATE dream_garden_guests SET invite=?, expires=?, token=?, ${afresh} WHERE garden=? AND gen=? AND account=? AND ended IS NULL
      AND account<>'${MAIL}' AND NOT (${ADDRESSED} AND expires<=?) AND ${there}`).bind(
        key,
        expires,
        token,
        id,
        gen,
        u.account,
        now(),
        id,
        gen,
      );
  }
  // Invited again, the guest starts afresh: neither their passphrase nor their passkeys open it any more.
  const [r] = await env.DB.batch([
    add,
    env.DB.prepare(`DELETE FROM dream_garden_keys WHERE garden=? AND guest=1
      AND EXISTS (SELECT 1 FROM dream_garden_guests WHERE garden=? AND invite IS NOT NULL)`).bind(id, id),
  ]);
  if (!r.meta.changes) fail(409, who && gen === g.gen ? 'garden.guestTaken' : 'garden.changed');
  return json({ ok: true });
}
/**
 * PUT /api/garden/:id/guest: as the guest, the data key under what opens it for me: my passphrase, a passkey, or my own garden,
 * which takes the place of the rest. The invitation is then used up. While one waits, the proof of its code is needed: what
 * opened the garden before it no longer does.
 */
export async function accept(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const me = await needAccount(env, req),
    x = only(b, ['gen', 'proof', 'pass', 'device', 'mine']),
    gen = count(x.gen);
  if ([x.pass, x.device, x.mine].filter(y => y !== undefined).length !== 1) bad();
  const u = await env.DB.prepare(`SELECT u.*, g.whose owner FROM dream_garden_guests u JOIN ${LIVE} g ON g.id=u.garden
    WHERE u.garden=? AND (u.account=? OR u.account IN (SELECT value FROM json_each(?)))`)
    .bind(id, me.id, await asMe(env, me))
    .first<GuestRow & { owner: string }>();
  if (!u || u.owner === me.id || !(await sees(env, u.owner, { ...u, account: me.id }))) return none();
  const token = await tokenHash(req),
    at = now();
  if (token !== u.token) fail(403, 'garden.locked');
  // Kept as it was read: one from before the proofs has none.
  const was = u.invite && new Uint8Array(u.invite);
  // Meant for an invitation that another acceptance has used since: it is not one more way in.
  if (!was && x.proof !== undefined) fail(409, 'garden.changed');
  if (was && was.length > KEY && hex(was.slice(KEY)) !== (await hashOf(x.proof))) fail(403, 'garden.locked');
  // The invitation as it was read, or none: whoever comes second, or after another invitation, changes nothing.
  const same = 'token=? AND gen=? AND ended IS NULL AND invite IS ? AND (invite IS NULL OR expires>?)',
    mine = `garden=? AND account=? AND ${same}`,
    ask = [id, me.id, token, gen, was, at],
    key = (device: string, wrap: Uint8Array, name: Uint8Array, more: string, ...binds: unknown[]): D1PreparedStatement =>
      env.DB.prepare(`INSERT INTO dream_garden_keys (garden, id, guest, gen, wrap, name, created) SELECT ?,?,1,?,?,?,?
        WHERE EXISTS (SELECT 1 FROM dream_garden_guests WHERE ${mine}) ${more}`).bind(id, device, gen, wrap, name, at, ...ask, ...binds);
  let steps: D1PreparedStatement[],
    onlyIf = '',
    ifBinds: unknown[] = [];
  if (x.pass !== undefined) {
    const p = passSlot(x.pass);
    steps = [
      env.DB.prepare(`UPDATE dream_garden_guests SET wrap=?, salt=?, iterations=?, invite=NULL, expires=NULL WHERE ${mine}`).bind(
        p.wrap,
        p.salt,
        p.iterations,
        ...ask,
      ),
    ];
  } else if (x.device !== undefined) {
    const d = only(x.device, ['id', 'wrap', 'name']);
    // With the invitation only: one more is for POST …/devices, which counts them.
    steps = [
      key(isDeviceId(d.id) ? d.id : bad(), sealedKey(d.wrap), sealedText(d.name, HEAD + 1024), 'AND ?', Number(!!u.invite)),
      env.DB.prepare(`UPDATE dream_garden_guests SET invite=NULL, expires=NULL WHERE ${mine} AND invite IS NOT NULL`).bind(...ask),
    ];
  } else {
    const o = only(x.mine, ['garden', 'wrap']),
      root = gardenId(o.garden),
      // Mine, in use, and the one that opens the others.
      there = 'EXISTS (SELECT 1 FROM dream_gardens WHERE id=? AND owner=? AND root IS NULL AND deleted IS NULL)',
      both = `EXISTS (SELECT 1 FROM dream_garden_guests WHERE ${mine}) AND ${there}`;
    onlyIf = `AND ${there}`;
    ifBinds = [root, me.id];
    steps = [
      env.DB.prepare(`DELETE FROM dream_garden_keys WHERE garden=? AND guest=1 AND ${both}`).bind(id, ...ask, root, me.id),
      key(OWN + root, sealedKey(o.wrap), new Uint8Array(0), `AND ${there}`, root, me.id),
      env.DB.prepare(`UPDATE dream_garden_guests SET wrap=NULL, salt=NULL, iterations=NULL, invite=NULL, expires=NULL
        WHERE ${mine} AND ${there}`).bind(...ask, root, me.id),
    ];
  }
  // From here on it is that account's, whatever becomes of the address, which is erased.
  if (u.account !== me.id)
    steps.unshift(
      env.DB.prepare(
        `UPDATE dream_garden_guests SET account=? WHERE garden=? AND account=? AND ${same} AND invite IS NOT NULL ${onlyIf}`,
      ).bind(me.id, id, u.account, ...ask.slice(2), ...ifBinds),
    );
  const done = await env.DB.batch(steps);
  if (!done.at(-1)!.meta.changes) fail(409, 'garden.changed');
  return json({ ok: true });
}

/**
 * POST /api/garden/:id/rotation: begins a change of data key, and ends the guest's access there and then. The entries and
 * photos under the next key are sent beside the present ones, which stay in use until all of them are there.
 */
export async function startRotation(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const { g } = await opened(env, req, id),
    gen = count(only(b, ['gen']).gen),
    rotation = rid();
  // The key already changed: whoever has the new one was invited since, and is not the one meant.
  if (gen !== g.gen) fail(409, 'garden.changed');
  const begun = 'EXISTS (SELECT 1 FROM dream_gardens WHERE id=? AND rotation=?)';
  const done = await env.DB.batch([
    env.DB.prepare('UPDATE dream_gardens SET rotation=? WHERE id=? AND gen=?').bind(rotation, id, gen),
    env.DB.prepare(`UPDATE dream_garden_guests SET ended=COALESCE(ended, ?), invite=NULL, wrap=NULL,
      account=CASE WHEN ${ADDRESSED} THEN '${MAIL}' ELSE account END WHERE garden=? AND ${begun}`).bind(now(), id, id, rotation),
    env.DB.prepare(`DELETE FROM dream_garden_keys WHERE garden=? AND guest=1 AND ${begun}`).bind(id, id, rotation),
    ...['entries', 'photos', 'messages'].map(t =>
      env.DB.prepare(`DELETE FROM dream_garden_${t} WHERE garden=? AND gen>? AND ${begun}`).bind(id, gen, id, rotation),
    ),
    env.DB.prepare(`DELETE FROM dream_garden_reads WHERE garden=? AND guest=1 AND ${begun}`).bind(id, id, rotation),
    // Of an entry that code from before erased without them: nothing shows them any more, and they would stop the change.
    env.DB.prepare(`DELETE FROM dream_garden_messages WHERE garden=?1 AND gen=?2 AND EXISTS (SELECT 1 FROM dream_gardens WHERE id=?1 AND rotation=?3)
      AND entry NOT IN (SELECT id FROM dream_garden_entries WHERE garden=?1 AND gen=?2)`).bind(id, gen, rotation),
  ]);
  if (!done[0].meta.changes) fail(409, 'garden.changed');
  return json({ rotation });
}
/** PUT /api/garden/:id/rotation: some entries under the next key. */
export async function rotateEntries(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const { g } = await opened(env, req, id),
    x = only(b, ['format', 'rotation', 'entries']);
  knows(x.format);
  const rotation = typeof x.rotation === 'string' ? x.rotation : bad();
  const entries = list(x.entries, GARDEN.batch, y => {
    const e = only(y, ['id', 'version', 'data']);
    return { id: gardenId(e.id), version: count(e.version), data: sealedText(e.data, GARDEN.entryBytes) };
  });
  if (!entries.length) bad();
  const done = await env.DB.batch(
    entries.map(e =>
      env.DB.prepare(`INSERT INTO dream_garden_entries (garden, gen, id, version, updated, deleted, data)
        SELECT e.garden, e.gen+1, e.id, e.version, e.updated, e.deleted, ? FROM dream_garden_entries e JOIN dream_gardens g ON g.id=e.garden AND g.gen=e.gen
        WHERE e.garden=? AND e.id=? AND e.version=? AND g.rotation=?
        ON CONFLICT (garden, gen, id) DO UPDATE SET version=excluded.version, deleted=excluded.deleted, data=excluded.data`).bind(
        e.data,
        g.id,
        e.id,
        e.version,
        rotation,
      ),
    ),
  );
  if (done.some(r => !r.meta.changes)) fail(409, 'garden.changed');
  return json({ ok: true });
}
/** POST /api/garden/:id/rotation/finish: the next key is in use, if everything is under it and nothing changed meanwhile. */
export async function finishRotation(env: Env, req: Request, id: string, b: Body): Promise<Response> {
  const { g } = await opened(env, req, id),
    x = only(b, ['format', 'rotation', 'rev', 'dataKey', 'index']);
  knows(x.format);
  const rev = count(x.rev),
    key = sealedKey(x.dataKey),
    index = sealedText(x.index, GARDEN.indexBytes),
    next = g.gen + 1;
  if (typeof x.rotation !== 'string' || x.rotation !== g.rotation || rev !== g.rev) fail(409, 'garden.changed');
  const all = async (sql: string): Promise<string> =>
    JSON.stringify((await env.DB.prepare(sql).bind(id, g.gen).all()).results.map(r => Object.values(r)));
  const entries = 'SELECT id, version, deleted FROM dream_garden_entries WHERE garden=? AND gen=?',
    photos = 'SELECT id, entry FROM dream_garden_photos WHERE garden=? AND gen=?';
  const ready =
    (await all(`${entries} ORDER BY id`)) === (await all(`${entries}+1 ORDER BY id`)) &&
    (await all(`${photos} AND kept=1 ORDER BY id`)) === (await all(`${photos}+1 ORDER BY id`));
  if (!ready) fail(409, 'garden.changed');
  // Messages change without the revision (one may be erased meanwhile): theirs are compared within the batch. The first
  // statement does it, and leaves a mark that each of the others asks for: they are erased on the way, and would no longer be alike.
  const settled = `${x.rotation}:ready`,
    same = 'EXISTS (SELECT 1 FROM dream_gardens WHERE id=? AND rotation=?)',
    ask = [id, settled],
    without = (gen: string, other: string): string => `NOT EXISTS (SELECT 1 FROM dream_garden_messages m WHERE m.garden=?1 AND m.gen=${gen}
      AND NOT EXISTS (SELECT 1 FROM dream_garden_messages n WHERE n.garden=m.garden AND n.gen=${other} AND n.id=m.id AND n.pos=m.pos))`;
  const done = await env.DB.batch([
    env.DB.prepare(`UPDATE dream_gardens SET rotation=?5 WHERE id=?1 AND gen=?2 AND rev=?3 AND rotation=?4 AND deleted IS NULL
      AND ${without('?2', '?2+1')} AND ${without('?2+1', '?2')}`).bind(id, g.gen, rev, x.rotation, settled),
    // Closed or opened again since it was copied.
    env.DB.prepare(`UPDATE dream_garden_entries SET closed=COALESCE((SELECT o.closed FROM dream_garden_entries o
      WHERE o.garden=dream_garden_entries.garden AND o.gen=dream_garden_entries.gen-1 AND o.id=dream_garden_entries.id), 0)
      WHERE garden=? AND gen=? AND ${same}`).bind(id, next, ...ask),
    ...['entries', 'photos', 'messages'].map(t =>
      env.DB.prepare(`DELETE FROM dream_garden_${t} WHERE garden=? AND gen<? AND ${same}`).bind(id, next, ...ask),
    ),
    env.DB.prepare(`UPDATE dream_garden_photos SET kept=1 WHERE garden=? AND gen=? AND ${same}`).bind(id, next, ...ask),
    env.DB.prepare(`DELETE FROM dream_garden_guests WHERE garden=? AND ended IS NOT NULL AND ${same}`).bind(id, ...ask),
    env.DB.prepare(`UPDATE dream_gardens SET gen=gen+1, rev=rev+1, data_key=?, idx=?, rotation=NULL, updated=?
      WHERE id=? AND rotation=?`).bind(key, index, now(), ...ask),
  ]);
  if (!done.at(-1)!.meta.changes) fail(409, 'garden.changed');
  return json({ ok: true });
}
