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
const LONG = 300_000;
onClose(() => {
  people = null;
});
/** A guest by name who still has a way in, or an invitation; no longer in my groups, they have no name and see nothing. */
const named = (u: GardenGuest): boolean => !u.byMail && !!u.name && u.state !== 'ended';

/** Asks who is who when the ids alone do not tell, as the page that opens a category to someone does, and only once mine are open. */
export async function learn(id: string): Promise<void> {
  const all = ring();
  if (!all || id.startsWith(GUEST) || (people && Date.now() - people.at < LONG)) return;
  if ([...all.guests.values()].every(u => !named(u) || u.member === id)) return;
  const ids = await api<PartnerView[]>('GET', '/partners').then(
    l => l.map(p => p.ids),
    () => null,
  );
  if (ring() === all) people = ids && { at: Date.now(), ids };
}
/** Whether two places are the same person's; null when nothing tells. */
function same(a: string, b: string): boolean | null {
  if (a === b) return true;
  const its = people?.ids.find(l => l.includes(a) || l.includes(b));
  return its ? its.includes(a) && its.includes(b) : null;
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
