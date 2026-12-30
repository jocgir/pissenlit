// Someone outside my groups, invited by an address: what I share with them waits for the account that has confirmed that
// address, and only once it accepts does it see anything, as someone of my groups would (access.ts, reach). No group is joined.
//
// - Nobody learns whether an address has an account: it is not looked up, and the answer is always the same.
// - Until it is accepted, the invitation goes with the address; after that the access stays with the account, and the address is
//   erased. It is shown to whoever typed it, and to those who have confirmed it.
// - Nothing is emailed: the owner sends the link themselves, and it opens nothing by itself.
// - Either one ends it, at once.
import { cleanEmail, throttle } from 'descaps-common';
import type { GuestInvitation, GuestView, InvitationsView } from '../shared/api.ts';
import { GUEST, LIMITS } from '../shared/dream.ts';
import { displayName, needAccount, type Account } from './account.ts';
import type { Body, Env } from './types.ts';
import { fail, HttpError, inJson, json, now, rid } from './util.ts';

const DAY = 86_400_000;
interface Row {
  id: string;
  email: string | null;
  account: string | null;
  name: string;
  expires: string | null;
}
/** The addresses I have confirmed, in JSON. */
async function addressesOf(env: Env, me: Account): Promise<string[]> {
  if (!env.PL) return [];
  const r = await env.PL.prepare('SELECT email FROM account_emails WHERE account_id=?').bind(me.id).all<{ email: string }>();
  return r.results.map(x => x.email);
}
/** What ends with a guest: their place in every share, and in every note opened to them. `which`: an SQL condition on dream_guests. */
const ended = (env: Env, which: string, ...binds: unknown[]): D1PreparedStatement[] => [
  env.DB.prepare(`DELETE FROM dream_note_readers WHERE target IN (SELECT id FROM dream_guests WHERE ${which})`).bind(...binds),
  env.DB.prepare(`DELETE FROM dream_shares WHERE target IN (SELECT id FROM dream_guests WHERE ${which})`).bind(...binds),
  env.DB.prepare(`DELETE FROM dream_guests WHERE ${which}`).bind(...binds),
];
/** An address is kept as long as someone may accept with it. */
const sweep = (env: Env): D1PreparedStatement[] => ended(env, 'expires<=?', now());

/** What a share may name for this account: the places it has accepted. */
export async function guestTargets(env: Env, account: string): Promise<string[]> {
  return (await env.DB.prepare('SELECT id FROM dream_guests WHERE account=?').bind(account).all<{ id: string }>()).results.map(r => r.id);
}
/** The lists I am a guest of, each with the places I have there. */
export async function guestLists(env: Env, account: string): Promise<Map<string, string[]>> {
  const rows = await env.DB.prepare('SELECT l.id list, g.id FROM dream_guests g JOIN dream_lists l ON l.owner=g.owner WHERE g.account=?')
      .bind(account)
      .all<{ list: string; id: string }>(),
    out = new Map<string, string[]>();
  for (const { list, id } of rows.results) out.set(list, [...(out.get(list) ?? []), id]);
  return out;
}
/** An owner's guests, by id, as that owner sees them. */
export async function guestsOf(env: Env, owner: string): Promise<Map<string, GuestView>> {
  const rows = await env.DB.prepare(`SELECT id, email, account, name, expires FROM dream_guests
    WHERE owner=? AND (expires IS NULL OR expires>?) ORDER BY created, id`)
    .bind(owner, now())
    .all<Row>();
  return new Map(
    rows.results.map(r => [r.id, { id: r.id, name: r.email ?? r.name, ...(r.expires ? { waiting: r.expires } : {}) } satisfies GuestView]),
  );
}
/** Whom one of my guests is: their account once they accepted. 404 for anyone else's. */
export async function guestOfMine(env: Env, me: Account, id: string): Promise<string | null> {
  const r = await env.DB.prepare('SELECT account FROM dream_guests WHERE id=? AND owner=? AND (expires IS NULL OR expires>?)')
    .bind(id, me.id, now())
    .first<{ account: string | null }>();
  return r ? r.account : fail(404, 'share.bad');
}

/** GET /api/guests: mine. */
export async function guests(env: Env, req: Request): Promise<Response> {
  const me = await needAccount(env, req);
  await env.DB.batch(sweep(env));
  return json([...(await guestsOf(env, me.id)).values()]);
}
/** POST /api/guests { email }: waits for whoever has confirmed that address; asked again, for as long anew. */
export async function inviteGuest(env: Env, req: Request, b: Body): Promise<Response> {
  const me = await needAccount(env, req),
    email = cleanEmail(b.email);
  // Only mine are looked at.
  if ((await addressesOf(env, me)).includes(email)) fail(400, 'garden.ownAddress');
  await throttle(env.PL!, `dream-invite:${me.id}`, LIMITS.guestInvites, DAY, 'account.tooManyCodes').catch(e => {
    throw (e as { status?: number }).status === 429 ? new HttpError(429, 'garden.tooManyInvites') : e;
  });
  const steps = await env.DB.batch<Row>([
    ...sweep(env),
    // The limits are checked as it is written.
    env.DB.prepare(`INSERT INTO dream_guests (id, owner, email, expires, created) SELECT ?1,?2,?3,?4,?5
      WHERE (SELECT COUNT(*) FROM dream_guests WHERE owner=?2 AND email<>?3) < ${LIMITS.guestsWaiting}
        AND (SELECT COUNT(*) FROM dream_guests WHERE owner=?2 AND email IS NOT ?3) < ${LIMITS.guests}
      ON CONFLICT (owner, email) WHERE email IS NOT NULL DO UPDATE SET expires=excluded.expires
      RETURNING id, email, expires`).bind(GUEST + rid(), me.id, email, new Date(Date.now() + LIMITS.guestDays * DAY).toISOString(), now()),
  ]);
  const r = steps.at(-1)!.results[0] ?? fail(400, 'guest.tooMany');
  return json({ id: r.id, name: r.email!, waiting: r.expires! } satisfies GuestView);
}
/** GET /api/invitations: what waits for an address of mine, once something is shared with it. */
export async function invitations(env: Env, req: Request): Promise<Response> {
  const me = await needAccount(env, req),
    rows = await env.DB.prepare(`SELECT g.id, g.email, l.name FROM dream_guests g JOIN dream_lists l ON l.owner=g.owner
      WHERE g.email ${inJson} AND g.expires>? AND g.owner<>? AND EXISTS (SELECT 1 FROM dream_shares s WHERE s.owner=g.owner AND s.target=g.id)
      ORDER BY g.created, g.id`)
      .bind(JSON.stringify(await addressesOf(env, me)), now(), me.id)
      .all<GuestInvitation>();
  // What whoever invited them will call them, said before they accept.
  return json({ invitations: rows.results, me: rows.results.length ? await displayName(env, me) : '' } satisfies InvitationsView);
}
/** POST /api/invitations/:id: accepted, by an account that has confirmed the address. Once: it is then theirs alone. */
export async function acceptInvitation(env: Env, req: Request, id: string): Promise<Response> {
  const me = await needAccount(env, req),
    r = await env.DB.prepare(`UPDATE dream_guests SET account=?1, name=?2, email=NULL, expires=NULL
      WHERE id=?3 AND owner<>?1 AND email ${inJson.replace('?', '?4')} AND expires>?5`)
      .bind(me.id, await displayName(env, me), id, JSON.stringify(await addressesOf(env, me)), now())
      .run();
  if (!r.meta.changes) fail(404, 'guest.notFound');
  return json({ ok: true });
}
/** DELETE /api/guests/:id: by who invited, everywhere at once; or by the guest, who refuses it or leaves. */
export async function endGuest(env: Env, req: Request, id: string): Promise<Response> {
  const me = await needAccount(env, req),
    steps = await env.DB.batch(
      ended(env, `id=? AND (owner=? OR account=? OR email ${inJson})`, id, me.id, me.id, JSON.stringify(await addressesOf(env, me))),
    );
  if (!steps.at(-1)!.meta.changes) fail(404, 'guest.notFound');
  return json({ ok: true });
}
/** The name I go by now, where I am a guest. */
export const renameGuest = (env: Env, account: string, name: string): Promise<unknown> =>
  env.DB.prepare('UPDATE dream_guests SET name=? WHERE account=? AND name<>?').bind(name, account, name).run();
