// My locked categories, all open at once. The first one, the root, has the passphrase, the recovery code and the passkeys; its
// master key opens the others, each a garden with its own keys, its own entries and its own guest, or none (vault.ts). The
// server says that there are others only to someone who has opened the root, and never to a guest. Nothing here touches the page.
import { Unopened } from './crypto.ts';
import type { GardenGuest } from '../../../shared/garden.ts';
import type { About, Garden, Seen } from './vault.ts';

/** What the owner alone keeps of them, encrypted by the root's master key. */
interface Own {
  /** Every category of the list, locked or not, in the order it was last put in: the root by the name `ROOT`. */
  order?: string[];
  /** Where the root stood then, as the server knows it: moved since while closed, all of them follow it. */
  at?: number;
  /** The root only holds the keys: it was unlocked as a category. */
  apart?: boolean;
  /** Whom each was opened to by an address, in the owner's own words, by its id: the server does not say who it is. */
  names?: Record<string, string>;
}
export const ROOT = 'garden';
/** One turned off, which can still be brought back. */
export interface Off {
  id: string;
  name: string | null;
  deleted: string;
}
/** What a page showed of whom a category is open to: the data key, the name kept there, and whether there was to be nobody. */
export interface Shown {
  gen: number;
  name: string | null;
  alone?: boolean;
}
const codeOf = (e: unknown): string => (e as { code?: string })?.code ?? '';

export class Ring {
  readonly root: Garden;
  others: Garden[] = [];
  off: Off[] = [];
  /** How many of them do not open. */
  broken = 0;
  /** Whom each is open to, by its id. */
  who = new Map<string, string>();
  /** Whom each was opened to, accepted or not, as the server says it, by its id. */
  guests = new Map<string, GardenGuest>();
  /** Under which data key that was, by its id: someone else has the next one. */
  #gens = new Map<string, number>();
  /** When that was last said. */
  told = 0;
  /** Those whose guest is being changed from here, and how many such changes there were: an answer from before one is not believed. */
  #going = new Map<string, number>();
  #changes = new Map<string, number>();
  /** Those changed without an answer: only another reading says whom they are open to. */
  #doubt = new Set<string>();
  #own: Own = {};
  /** Under which data key each had its guest when `#own` was read or written: another guest's name may be the one before's. */
  #named = new Map<string, number>();
  #was: string | null = null;
  #closed = false;
  #last: Promise<unknown> = Promise.resolve();
  /** The highest revisions seen here of the others: kept by this device encrypted, all together (vault.ts). */
  #marks = new Map<string, number>();
  #noting = false;
  #seen: Seen = {
    get: id => this.#marks.get(id) ?? 0,
    set: (id, rev) => {
      if (this.#marks.get(id) === rev) return;
      this.#marks.set(id, rev);
      this.#note();
    },
  };

  constructor(root: Garden) {
    this.root = root;
  }
  static async open(root: Garden): Promise<Ring> {
    const r = new Ring(root);
    for (const [id, rev] of Object.entries(await root.readSeen())) r.#marks.set(id, rev);
    await r.read();
    // Even with nothing to say: its being there tells nothing.
    r.#note();
    return r;
  }
  close(): void {
    this.#closed = true;
    for (const g of this.every) g.close();
    this.others = [];
    this.off = [];
    this.who.clear();
    this.guests.clear();
    this.#gens.clear();
    this.#doubt.clear();
    this.#named.clear();
    this.#own = {};
  }
  /** Once for all that is seen at the same time. */
  #note(): void {
    if (this.#noting) return;
    this.#noting = true;
    setTimeout(() => {
      this.#noting = false;
      if (this.#closed) return;
      // Those there are: their number is what bounds its size.
      void this.root
        .saveSeen(Object.fromEntries(this.others.flatMap(g => (this.#marks.has(g.id) ? [[g.id, this.#marks.get(g.id)!]] : []))))
        .catch(() => {});
    });
  }
  /** One thing at a time: an answer on its way must not drop a category made since. */
  #turn<T>(fn: () => Promise<T>): Promise<T> {
    const mine = this.#last.then(fn);
    this.#last = mine.catch(() => {});
    return mine;
  }
  /** Those there are now: another device may have made one, or turned one off. */
  read(): Promise<void> {
    return this.#turn(() => this.#read());
  }
  async #read(): Promise<void> {
    const before = new Map(this.#changes),
      v = await this.root.rings();
    let own: Own = {};
    if (v.own)
      try {
        own = (await this.root.readOwn<Own>(v.own)) ?? {};
      } catch (e) {
        // Only an order: without it, they are still there.
        if (!(e instanceof Unopened)) throw e;
      }
    let broken = 0;
    const others = await Promise.all(
      v.others.map(async o => {
        const there = this.others.find(g => g.id === o.id);
        if (there) return there;
        try {
          return await this.root.openRing(o, this.#seen);
        } catch (e) {
          // Turned off just now.
          if (codeOf(e) === 'garden.notFound') return null;
          if (!(e instanceof Unopened)) throw e;
          broken++;
          return null;
        }
      }),
    );
    const off = await Promise.all(
      v.off.map(async o => ({ id: o.id, deleted: o.deleted, name: (await this.root.peekRing(o).catch(() => null))?.name || null })),
    );
    const now = others.filter(g => g !== null);
    if (this.#closed) {
      for (const g of now) g.close();
      throw new Unopened();
    }
    for (const g of this.others) if (!now.includes(g)) g.close();
    this.others = now;
    this.off = off;
    this.broken = broken;
    this.#own = own;
    this.#was = v.own;
    const all = [{ id: this.root.id, gen: v.gen, guest: v.guest }, ...v.others];
    this.#named = new Map(all.flatMap(o => (o.guest ? [[o.id, o.gen]] : [])));
    for (const id of [...this.who.keys()]) if (!all.some(o => o.id === id)) this.#forget(id);
    for (const o of all) if (!this.#going.get(o.id) && this.#changes.get(o.id) === before.get(o.id)) this.setGuest(o.id, o.guest, o.gen);
    this.told = Date.now();
    this.#note();
  }
  /** Whether the root is one of the categories, and not only what opens the others. One that holds something always is. */
  get stands(): boolean {
    return !this.#own.apart || this.root.entries.size > 0;
  }
  /** The root and the others, whether or not the root is a category. */
  get every(): Garden[] {
    return [this.root, ...this.others];
  }
  #key = (g: Garden): string => (g === this.root ? ROOT : g.id);
  /** The locked categories, in order. */
  get all(): Garden[] {
    const order = this.#own.order ?? [],
      rank = (g: Garden): number => (order.includes(this.#key(g)) ? order.indexOf(this.#key(g)) : order.length);
    return (this.stands ? this.every : this.others).sort((a, b) => rank(a) - rank(b));
  }
  /**
   * The categories in clear with these among them. `at`: where the server says that the closed tile stands. Each comes after
   * the category it was after; when that is not known, they are together there.
   */
  among<T extends { id: string }>(clear: T[], at: number, make: (g: Garden) => T): T[] {
    const order = this.#own.at === at ? (this.#own.order ?? []) : [],
      out = clear.map(c => ({ key: c.id, c }));
    let next = at;
    for (const g of this.all) {
      const key = this.#key(g),
        i = order.indexOf(key),
        // The nearest one before it that is still there.
        before =
          i < 0
            ? undefined
            : order
                .slice(0, i)
                .reverse()
                .find(k => out.some(x => x.key === k)),
        to = i < 0 ? next : before === undefined ? 0 : out.findIndex(x => x.key === before) + 1;
      out.splice(to, 0, { key, c: make(g) });
      next = to + 1;
    }
    return out.map(x => x.c);
  }
  /** Keeps something of them all; another device's change is read first, and this is made on it. */
  #keep(make: (own: Own) => Own): Promise<void> {
    return this.#turn(() => this.#keepNow(make));
  }
  async #keepNow(make: (own: Own) => Own): Promise<void> {
    for (let i = 1; ; i++) {
      const own = make(this.#own);
      try {
        this.#was = await this.root.saveOwn(this.#was, own);
        this.#own = own;
        return;
      } catch (e) {
        if (codeOf(e) !== 'garden.changed' || i === 3) throw e;
        await this.#read();
      }
    }
  }
  /** `keys`: of every category, these by `keyOf`; `at`: where the closed tile stands with it. */
  saveOrder(keys: string[], at: number): Promise<void> {
    return this.#keep(own => ({ ...own, order: keys, at }));
  }
  keyOf(g: Garden): string {
    return this.#key(g);
  }
  /** The root is a category, or no longer. */
  async stand(yes: boolean): Promise<void> {
    if (yes === !this.#own.apart) return;
    return this.#keep(({ apart: _, ...own }) => (yes ? own : { ...own, apart: true }));
  }
  /** The guest of a garden, as I call them; « ? » when that was lost, or was read for another data key than theirs (`gen`). */
  nameOf(garden: string, u: GardenGuest, gen = this.#gens.get(garden)): string {
    if (!u.byMail) return u.name;
    return (this.#named.get(garden) === gen && this.#own.names?.[garden]) || '?';
  }
  /** Under which data key whom it is open to was last read. */
  genOf(garden: string): number | undefined {
    return this.#gens.get(garden);
  }
  #forget(garden: string): void {
    this.who.delete(garden);
    this.guests.delete(garden);
    this.#gens.delete(garden);
    this.#named.delete(garden);
    this.#doubt.delete(garden);
  }
  /** Whether what is known of whom it is open to can be said: not while that changes, nor after a change without an answer. */
  sure(garden: string): boolean {
    return !this.#going.get(garden) && !this.#doubt.has(garden);
  }
  /** Whether another reading would say more. */
  get doubtful(): boolean {
    return [...this.#doubt].some(id => !this.#going.get(id));
  }
  /** Changes whom one is open to; `then`: who it is once done. */
  async changing<T>(g: Garden, then: GardenGuest | null, act: () => Promise<T>): Promise<T> {
    const { id } = g,
      count = (all: Map<string, number>, n: number): void => void all.set(id, (all.get(id) ?? 0) + n);
    count(this.#going, 1);
    count(this.#changes, 1);
    this.#doubt.add(id);
    try {
      const r = await act();
      if (!this.#closed) this.setGuest(id, then, g.gen);
      return r;
    } catch (e) {
      // Read meanwhile, it may have been from before.
      if (!this.#closed) this.#doubt.add(id);
      throw e;
    } finally {
      count(this.#going, -1);
      count(this.#changes, 1);
    }
  }
  /** Someone invited by an address whose name was not read with them stays in doubt, without a name, until all is read again. */
  setGuest(garden: string, u: GardenGuest | null, gen: number): void {
    // An answer from before what is known.
    if (gen < (this.#gens.get(garden) ?? 0)) return;
    const unnamed = !!u?.byMail && this.#named.get(garden) !== gen;
    this.told = Date.now();
    this.#gens.set(garden, gen);
    if (unnamed) this.#doubt.add(garden);
    else this.#doubt.delete(garden);
    this.who.set(garden, u?.state === 'open' && !unnamed ? this.nameOf(garden, u, gen) : '');
    if (u) this.guests.set(garden, u);
    else this.guests.delete(garden);
  }
  /** Whether whom it is open to was read under the data key in use here: otherwise `who` may name the one before. */
  knows(g: Garden): boolean {
    return this.#gens.get(g.id) === g.gen;
  }
  named(g: Garden): string | null {
    return this.#own.names?.[g.id] ?? null;
  }
  /**
   * Before someone is invited by an address; null: there is nobody any more. `seen`: what the page showed; all is read again, and
   * the name of someone it has not seen is left as it is (garden.changed).
   */
  call(g: Garden, name: string | null, seen?: Shown): Promise<void> {
    const { id } = g;
    return this.#turn(async () => {
      if (seen) await this.#read();
      if (this.named(g) !== name)
        await this.#keepNow(({ names, ...own }) => {
          const { [id]: is, ...others } = names ?? {};
          if (seen && (this.#gens.get(id) !== seen.gen || (seen.alone && this.guests.has(id)) || (is !== undefined && is !== seen.name)))
            throw Object.assign(new Error(), { code: 'garden.changed' });
          return { ...own, names: name === null ? others : { ...others, [id]: name.slice(0, 240) } };
        });
      if (name === null) this.#named.delete(id);
      else this.#named.set(id, seen?.gen ?? g.gen);
    });
  }
  add(about: About): Promise<Garden> {
    return this.#turn(async () => {
      const g = await this.root.addRing(about, this.#seen);
      if (this.#closed) {
        g.close();
        throw new Unopened();
      }
      this.others.push(g);
      this.#note();
      return g;
    });
  }
  /** Turns one off as it was read here: garden.changed when it no longer is. */
  drop(g: Garden): Promise<void> {
    return this.#turn(async () => {
      await this.root.dropRing(g);
      await this.#read();
    });
  }
  take(id: string): Promise<void> {
    return this.#turn(async () => {
      await this.root.takeRing(id);
      await this.#read();
    });
  }
}
