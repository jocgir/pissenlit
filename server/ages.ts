// The years worked out from an age (« since the age of 8 », « before I am 50 »). The date of birth is read by the session of the
// person signed in, for their own dreams: it is never kept here, logged, or sent to anyone else (descaps-common).
import { sessionAccount, sessionBirthDate } from 'descaps-common';
import { yearOfAge } from '../shared/dream.ts';
import type { DreamRow, Env } from './types.ts';

/** The date of birth of the person signed in, or null when there is none. */
export async function birthDate(env: Env, req: Request): Promise<string | null> {
  return env.PL ? sessionBirthDate(env.PL, await sessionAccount(env.PL, req)) : null;
}
/** Works out again the years of all of an owner's ages, those in the bin included; without a date, none is claimed. */
export async function saveYears(env: Env, owner: string, birth: string | null): Promise<void> {
  // The year alone, as an integer: a number is bound as a real one.
  const year = birth && Number(birth.slice(0, 4)),
    at = (age: string): string => `CAST(CAST(?2 AS INTEGER)+${age} AS TEXT)`;
  await env.DB.batch(
    (['since', 'due'] as const).map(k =>
      env.DB.prepare(
        `UPDATE dreams SET ${k}_at=${at(`${k}_age`)} WHERE owner=?1 AND ${k}_age IS NOT NULL AND ${k}_at IS NOT ${at(`${k}_age`)}`,
      ).bind(owner, year),
    ),
  );
}
/** An owner's own dreams, as they are read: their years follow a date changed in another app since. */
export async function withYears(env: Env, req: Request, owner: string, rows: DreamRow[]): Promise<DreamRow[]> {
  if (!rows.some(d => d.since_age ?? d.due_age)) return rows;
  const birth = await birthDate(env, req),
    now = rows.map(d => ({
      ...d,
      ...(d.since_age ? { since_at: yearOfAge(birth, d.since_age) } : {}),
      ...(d.due_age ? { due_at: yearOfAge(birth, d.due_age) } : {}),
    }));
  if (now.some((d, i) => d.since_at !== rows[i].since_at || d.due_at !== rows[i].due_at)) await saveYears(env, owner, birth);
  return now;
}
