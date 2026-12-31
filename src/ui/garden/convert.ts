// A category in clear becomes a locked one, and the other way. Its dreams go one by one, each encrypted (or made in clear),
// saved, read again and compared before the other is erased (source.ts). What is under way is written in the locked category
// itself: stopped anywhere, each dream is whole on one side or the other, and it goes on from there.
import type { CategoryView, Dream, ListView, Ok } from '../../../shared/api.ts';
import { baseOf, compareRanks, DRAWN, isCategory, LIMITS, placeIn } from '../../../shared/dream.ts';
import { GARDEN } from '../../../shared/garden.ts';
import { $, busy, esc, oops, toast, warn } from '../dom.ts';
import { api } from '../api.ts';
import { h, tx, type MessageKey } from '../lang.ts';
import { go, redraw } from '../nav.ts';
import { nameIn } from '../words.ts';
import { forgetList, load, MINE } from '../store.ts';
import { askDoor, asOf, comer, startWith } from './door.ts';
import { begunOn } from './extras.ts';
import { during } from './lock.ts';
import { catOf, closeGarden, isOpen, nameOf, ring, said, shown, whoOf } from './open.ts';
import { Half, moveIn, moveOut, placeOf, saveOrder, withGarden } from './source.ts';
import {
  acceptLast,
  acceptLoss,
  acceptReactions,
  keepReactions,
  endAccess,
  keepTalk,
  lastAccepted,
  losing,
  lossAccepted,
  messagesOf,
  reactionsAccepted,
  reactedIn,
  reactLoss,
  reactText,
  saidIn,
  type Asked,
} from './talk-loss.ts';
import { Unopened } from './crypto.ts';
import type { About, Garden } from './vault.ts';

const changed = (e: unknown): boolean => (e as { code?: string }).code === 'garden.changed';
type Say = (done: number, total: number) => void;
/** What could not go, and why, the last time. */
interface Left {
  n: number;
  why: string;
}
const now = async (): Promise<ListView> => {
  forgetList();
  return load(MINE);
};
/** Puts a category just made where the one it stands for is. */
async function beside(made: string, id: string): Promise<void> {
  const ids = withGarden(await now(), true)
    .categories.map(c => c.id)
    .filter(c => c !== made);
  ids.splice(ids.indexOf(id) + 1, 0, made);
  await saveOrder(ids);
  forgetList();
}
/** Goes over `ids` once; what does not go stays where it is. `on`: false once it is to stop. */
async function each(ids: string[], move: (id: string) => Promise<unknown>, say: Say, on: () => boolean): Promise<Left> {
  const left: Left = { n: 0, why: '' };
  let half = false;
  for (const [i, id] of ids.entries()) {
    if (!on()) return { n: left.n + ids.length - i, why: left.why };
    say(i, ids.length);
    try {
      await move(id);
    } catch (e) {
      if (!ring()) throw e;
      left.n++;
      // A readable copy left behind is said before any other reason.
      if (!left.why || (e instanceof Half && !half)) left.why = (e as Error).message;
      half ||= e instanceof Half;
    }
  }
  return left;
}

/** The dreams of a category in clear; those to sort are among them. */
const held = (l: ListView, id: string): Dream[] => l.dreams.filter(d => placeIn(l.categories, d) === id);
/** The dreams of the category it comes from go in, then that category goes away: the app's own is hidden, under its own name. */
async function fill(g: Garden, say: Say, on: () => boolean, asked: Asked): Promise<Left> {
  const from = g.about.from!;
  let list = await now(),
    left: Left = { n: 0, why: '' };
  // Again as long as one is planted there meanwhile, on another device.
  for (let ds = held(list, from); ds.length; ds = held(list, from)) {
    left = await each(
      // Each goes after the one before: they keep the order of my priorities.
      ds.sort((a, b) => compareRanks(a.own!.rank, b.own!.rank)).map(d => d.id),
      id => moveIn(id, {}, undefined, g, asked),
      say,
      on,
    );
    if (!on() || left.n) return left;
    list = await now();
  }
  const c = list.categories.find(x => x.id === from),
    at = '/categories/' + encodeURIComponent(from);
  if (isCategory(from)) {
    if (c?.name) await api<Ok>('PUT', at, { name: null });
    if (!list.own!.hidden.includes(from)) await api('PUT', '/list', { hidden: [...list.own!.hidden, from] });
  } else if (c) {
    // What is in the bin keeps a place in the list.
    await api('POST', at + '/remove', c.count ? { to: baseOf(c.drawing!) } : {});
  }
  await g.describe({ from: null });
  return left;
}
/** Its entries come out, private, into a category in clear of the same name; then it is turned off, and kept as it is for a while. */
async function empty(g: Garden, say: Say, on: () => boolean): Promise<Left> {
  const all = ring()!;
  const list = await now();
  let to = g.about.leaving;
  if (!to || !list.categories.some(c => c.id === to)) {
    to = (await api<CategoryView>('POST', '/categories', { name: nameOf(g).slice(0, LIMITS.category), drawing: g.drawing })).id;
    await g.describe({ leaving: to, from: null });
    await beside(to, catOf(g));
  }
  await g.load();
  if (g.wrong.lost.length || g.wrong.index || g.wrong.older) throw new Error(tx('garden.damagedAny'));
  const category = to,
    left = await each(
      [...g.entries.values()].sort((a, b) => compareRanks(placeOf(a.id, a.content), placeOf(b.id, b.content))).map(e => e.id),
      id => moveOut(id, { category }),
      say,
      on,
    );
  if (!on() || left.n) return left;
  await g.load();
  // One added meanwhile, on another device.
  if (g.entries.size) return { n: g.entries.size, why: '' };
  const { name, drawing } = g.about,
    // One came in while it was being turned off: it stays, on its way out.
    back = async (): Promise<Left> => {
      await g.describe({ name, drawing, leaving: category });
      return { n: g.entries.size, why: '' };
    };
  if (g === all.root) {
    // It still opens the others: whoever could read it no longer can.
    if ((await all.root.rings()).guest) await all.changing(g, null, () => endAccess(g));
    await g.describe({ leaving: null, name: null, drawing: null });
    if (g.entries.size) return back();
    await all.stand(false);
  } else
    for (let i = 1; ; i++) {
      await g.describe({ leaving: null });
      if (g.entries.size) return back();
      try {
        // As it was read here, or not at all.
        await all.drop(g);
        break;
      } catch (e) {
        if (!changed(e) || i === 3) throw e;
        await g.load();
      }
    }
  // Another device may have made one that this page has not seen: the server says no then, and all of it stays.
  await all.read();
  if (!all.all.length && !all.broken)
    try {
      await all.root.turnOffEmpty();
      closeGarden();
    } catch (e) {
      if (!changed(e)) throw e;
      await all.read();
    }
  forgetList();
  return left;
}

/** A dialog over the page while `work` goes on; « Stop » lets the dream under way end first. */
async function watched(g: Garden, title: string, work: (say: Say, on: () => boolean) => Promise<Left>, done: string): Promise<void> {
  const d = document.createElement('dialog');
  let on = true;
  d.innerHTML = `<h2>${esc(title)}</h2><p class="mt" id="gGoing" role="status">…</p><progress class="mt" max="1" value="0"></progress><div class="row mt"><button type="button" class="btn ghost" data-stop>${h('cat.stop')}</button></div>`;
  document.body.append(d);
  const stop = (): void => {
    on = false;
    const b = $<HTMLButtonElement>('[data-stop]', d);
    if (b) b.disabled = true;
  };
  $('[data-stop]', d).onclick = stop;
  d.oncancel = e => {
    // Escape: it stops too, and the dialog stays until it has.
    e.preventDefault();
    stop();
  };
  addEventListener('hashchange', stop);
  d.showModal();
  const say: Say = (n, total) => {
    if (!d.isConnected) return;
    $('#gGoing', d).textContent = tx('cat.going', { n: n + 1, total });
    $<HTMLProgressElement>('progress', d).value = n / total;
  };
  try {
    const left = await during(() => work(say, () => on));
    if (left.n) toast(tx('cat.left', { n: left.n }) + (left.why ? ' ' + left.why : ''), 10_000, true);
    else toast(done, 5000);
  } catch (e) {
    toast(said(e, 'garden.closed').message, 8000, true);
  } finally {
    removeEventListener('hashchange', stop);
    d.close();
    d.remove();
    forgetList();
    // Unlocked, it is no longer there to come back to.
    if (isOpen(g) && shown().includes(g)) await redraw();
    else if (location.hash.length > 1) go('');
    else await redraw();
  }
}
/** Who will read the dreams that go in, in a sentence; empty for nobody. Plain text. */
const seenThere = (who: Awaited<ReturnType<typeof comer>>): string =>
  who ? tx(who.open ? 'cat.lockSeen' : 'cat.lockOffered', { name: who.name }) : '';
/**
 * Goes on with what was begun: the dreams that are not in yet, or those not out yet. `told`: who reads them, when its owner was
 * asked just now; without it nothing was, and what was accepted earlier was for another move.
 */
export async function goOn(g: Garden, told?: string): Promise<void> {
  const name = nameOf(g);
  if (g.about.from) {
    // Begun on another day, or something was said since.
    const all = held(await now(), g.about.from),
      ask = told === undefined ? all : all.filter(d => !lossAccepted(d)),
      { talk: lost } = await during(() => losing(ask, g)),
      asking = all.filter(d => told === undefined || !reactionsAccepted(d)),
      { react } = await during(() => losing(asking, g)),
      who = all.length ? await comer(g) : null,
      seen = seenThere(who),
      asked = asOf(g, who);
    // Someone may have been given access to it since: named even when nothing is lost.
    if (lost.length || reactText(react) || seen !== (told ?? '')) {
      const inner = `${lossNotice(lost, who?.mail)}${reactNotice(react)}${seen ? `<p class="notice mt">${esc(seen)}</p>` : ''}`;
      if (inner && !(await sure(tx('cat.lockOf', { name }), inner, 'cat.goOn'))) return void (await redraw());
      acceptLoss(lost);
      acceptReactions(react);
    }
    // Those that can come along do.
    keepTalk(ask.filter(d => !lost.includes(d)).map(d => d.id));
    keepReactions(asking.filter(d => !react.includes(d)).map(d => d.id));
    await watched(g, tx('cat.lockOf', { name }), (say, on) => fill(g, say, on, asked), tx('cat.lockDone'));
  } else {
    await during(() => g.loadTalk());
    const more = [...g.entries.keys()].filter(id => !lastAccepted(id, g.talkOf(id)));
    // Without anything that shows, there is nothing to ask.
    const inner = outNotice(g, more);
    if (inner && !(await sure(tx('cat.unlockOf', { name }), inner, 'cat.goOn'))) return void (await redraw());
    for (const id of more) acceptLast(id, g.talkOf(id));
    await watched(g, tx('cat.unlockOf', { name }), (say, on) => empty(g, say, on), tx('cat.unlockDone'));
  }
}

/** A question in a dialog; true for yes. `inner`: HTML. `grave`: it names what is in the garden, and « Cancel » is what Enter does. */
export function sure(title: string, inner: string, yes: MessageKey, grave = false): Promise<boolean> {
  const d = document.createElement('dialog'),
    leave = (): void => d.close();
  d.innerHTML = `<h2>${esc(title)}</h2>${inner}<div class="row mt"><button type="button" class="btn" data-yes>${h(yes)}</button><button type="button" class="btn ghost" data-no>${h('common.cancel')}</button></div>`;
  document.body.append(d);
  addEventListener('hashchange', leave);
  let ok = false;
  $('[data-no]', d).onclick = leave;
  $('[data-yes]', d).onclick = () => {
    ok = true;
    d.close();
  };
  if (grave) {
    d.setAttribute('data-garden', '');
    $('[data-no]', d).autofocus = true;
  }
  d.showModal();
  return new Promise(r => {
    d.onclose = () => {
      removeEventListener('hashchange', leave);
      d.remove();
      r(ok);
    };
  });
}

/** How many messages go with these dreams; empty without any. */
const lossNotice = (ds: Dream[], mail = false): string =>
  messagesOf(ds) ? `<p class="notice mt">${h('talk.lossAsk', { n: messagesOf(ds) })}${mail ? ' ' + h('garden.moveMail') : ''}</p>` : '';
/** The same for their reactions. */
const reactNotice = (ds: Dream[]): string => (reactText(ds) ? `<p class="notice mt">${esc(reactText(ds))}</p>` : '');
/** The same for those that go out of a locked category; HTML. */
const outNotice = (g: Garden, ids: string[]): string => {
  const n = saidIn(g, ids),
    reactions = reactLoss(reactedIn(g, ids));
  return (
    (n ? `<p class="notice mt">${h('cat.unlockTalk', { n })}</p>` : '') +
    (reactions ? `<p class="notice mt">${esc(reactions)}</p>` : '') +
    (begunOn(g.entries.keys()) ? `<p class="notice mt">${h('garden.moveOutTyped')}</p>` : '')
  );
};
/** Locks a category in clear, once its owner has read what it means. The first one: the garden is made with it. */
export async function lockCategory(c: CategoryView, list: ListView): Promise<void> {
  const name = nameIn(list, c.id),
    drawing = isCategory(c.id) ? DRAWN[c.id][0] : c.drawing!,
    ds = held(await now(), c.id),
    // Begun before, and stopped: someone may have been given access to it since.
    there = ring()?.every.find(x => x.about.from === c.id),
    { talk: lost, react } = await during(() => losing(ds, there)),
    who = there && ds.length ? await comer(there) : null,
    seen = seenThere(who),
    kept = ds.filter(d => messagesOf([d]) && !lost.includes(d));
  const yes = await sure(
    tx('cat.lockOf', { name }),
    `<p class="mt">${h('cat.lockAsk', { n: ds.length })}</p>${kept.length ? `<p class="mt">${h('cat.lockTalk', { n: messagesOf(kept) })}</p>` : ''}${lossNotice(lost, who?.mail)}${reactNotice(react)}${seen ? `<p class="notice mt">${esc(seen)}</p>` : ''}<p class="notice mt">${h('cat.lockWarn')}</p>`,
    'cat.lock',
  );
  if (!yes) return;
  acceptLoss(lost);
  acceptReactions(react);
  keepTalk(kept.map(d => d.id));
  keepReactions(ds.filter(d => !react.includes(d)).map(d => d.id));
  const about = { name, drawing, from: c.id };
  const begin = async (g: Garden): Promise<void> => {
    await beside(catOf(g), c.id);
    if (isOpen(g)) await goOn(g, seen);
  };
  if (!list.own?.garden) return startWith(about, begin);
  if (!(await askDoor())) return;
  // Begun before, and stopped.
  const begun = ring()!.every.find(x => x.about.from === c.id);
  if (begun) await goOn(begun, seen);
  else await begin(await addLocked(about));
}
/** Makes a locked category, once the garden is open. */
export async function addLocked(about: About): Promise<Garden> {
  const all = ring();
  if (!all) throw new Unopened();
  if (all.others.length >= GARDEN.ring) throw new Error(tx('cat.lockFull', { max: all.all.length }));
  return during(() => all.add(about));
}
/** Unlocks one: its dreams are readable by the server again. */
export async function unlockCategory(g: Garden): Promise<void> {
  const name = nameOf(g),
    who = whoOf(g);
  await during(() => g.loadTalk());
  const talks = new Map([...g.entries.keys()].map(id => [id, g.talkOf(id)]));
  const yes = await sure(
    tx('cat.unlockOf', { name }),
    `<p class="notice mt">${h('cat.unlockAsk', { n: g.entries.size })}</p>${outNotice(g, [...talks.keys()])}${who ? `<p class="mt">${h('cat.unlockGuest', { name: who })}</p>` : ''}<p class="mt">${h('cat.unlockBin', { days: GARDEN.binDays })}</p>`,
    'cat.unlock',
  );
  if (!yes || !isOpen(g)) return;
  for (const [id, talk] of talks) acceptLast(id, talk);
  // While it is on its way, the page says nothing more of it.
  if (!g.about.leaving) await during(() => g.describe({ from: null }));
  await watched(g, tx('cat.unlockOf', { name }), (say, on) => empty(g, say, on), tx('cat.unlockDone'));
}

/** What says, on its page, that a category is between the two; `[data-go]` goes on, `[data-leave]` leaves it at that. */
export const halfway = (what: 'from' | 'leaving'): string =>
  `${h(what === 'from' ? 'cat.lockLeft' : 'cat.unlockLeft')}<div class="row"><button type="button" class="btn sm" data-go>${h('cat.goOn')}</button><button type="button" class="btn ghost sm" data-leave>${h('cat.leave')}</button></div>`;
export function wireHalfway(host: HTMLElement, g: Garden): void {
  const on = $('[data-go]', host),
    leave = $<HTMLButtonElement>('[data-leave]', host);
  if (on) on.onclick = () => void goOn(g).catch(oops);
  if (leave)
    leave.onclick = () =>
      busy(leave, async () => {
        try {
          await during(() => g.describe({ from: null, leaving: null }));
          await redraw();
        } catch (e) {
          warn(host, said(e, 'garden.closed').message);
        }
      });
}
