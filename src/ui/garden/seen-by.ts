// Which of my locked categories someone reads, for « See as… »: worked out here, from what the open garden was told of its guests.
// Whom a category is open to is a place in one of my groups, and the same person may have a place in several: only ids say who is
// who, never a name. What cannot be told is neither said nor denied.
import type { PartnerView } from '../../../shared/api.ts';
import { GUEST } from '../../../shared/dream.ts';
import type { GardenGuest } from '../../../shared/garden.ts';
import { api } from '../api.ts';
import { onClose, ring } from './open.ts';
import type { Garden } from './vault.ts';

/** The places in my groups of those who may be invited by name, person by person: all of each one's. */
let people: { at: number; ids: string[][] } | null = null;
/** What says that two places are not the same person's must not be from before this: they may have joined another group since. */
let due = 0;
onClose(() => {
  people = null;
  due = 0;
});
/** A guest by name who still has a way in, or an invitation; no longer in my groups, they have no name and see nothing. */
const named = (u: GardenGuest): boolean => !u.byMail && !!u.name && u.state !== 'ended';

/**
 * Asks who is who when the ids alone do not tell, as the page that opens a category to someone does, and only once mine are open.
 * `since`: when the list that is shown was asked for; no older answer is good enough.
 */
export async function learn(id: string, since: number): Promise<void> {
  const all = ring();
  if (!all || id.startsWith(GUEST)) return;
  if (all.doubtful) await all.read().catch(() => {});
  if (ring() !== all) return;
  due = Math.max(due, since, all.told);
  if (people && people.at >= due) return;
  if ([...all.guests.values()].every(u => !named(u) || u.member === id)) return;
  const at = Date.now(),
    ids = await api<PartnerView[]>('GET', '/partners').then(
      l => l.map(p => p.ids),
      () => null,
    );
  // Without an answer, what was known to be the same person still is; nothing is denied from it (due).
  if (ids && ring() === all && (people?.at ?? 0) <= at) people = { at, ids };
}
/** Whether two places are the same person's; null when nothing tells. */
function same(a: string, b: string): boolean | null {
  if (a === b) return true;
  const its = people?.ids.find(l => l.includes(a) || l.includes(b));
  if (its?.includes(a) && its.includes(b)) return true;
  return its && people!.at >= due ? false : null;
}

export interface SeenBy {
  open: Garden[];
  /** Invited, and not there yet. */
  waiting: { g: Garden; state: 'invited' | 'expired' }[];
  /** One is open to an address: the server does not say whose, and it is never taken for this person's. */
  mail: boolean;
  /** Nothing is open to them, for sure. */
  none: boolean;
}
/** `id`: a place in one of my groups. Null while my garden is closed. */
export function seenBy(id: string): SeenBy | null {
  const all = ring();
  if (!all) return null;
  const out: SeenBy = { open: [], waiting: [], mail: false, none: !id.startsWith(GUEST) && !all.broken };
  for (const g of all.all) {
    if (!all.sure(g.id)) {
      out.none = false;
      continue;
    }
    const u = all.guests.get(g.id);
    if (!u || u.state === 'ended') continue;
    if (u.byMail) {
      out.none = false;
      out.mail ||= u.state === 'open';
    } else if (named(u)) {
      const is = same(u.member, id);
      if (is !== false) out.none = false;
      if (!is) continue;
      if (u.state === 'open') out.open.push(g);
      else out.waiting.push({ g, state: u.state });
    }
  }
  return out;
}
