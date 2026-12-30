// « Who sees what » (#who): all my dreams with who sees each, those ticked changed together, and « Undo ». Before anything is
// sent, it says who gains and who loses the sight of them. The dreams of the locked categories are not here: they are shared
// by category, encrypted. The server leaves alone a dream changed elsewhere since this page read it (server/audience.ts).
import type { AudienceInput, AudienceResult, Dream, ListView, ShareGroup, ShareInput, ShareTarget, ShareView } from '../../shared/api.ts';
import { AUDIENCES, placeIn, type Audience } from '../../shared/dream.ts';
import { ApiError, api } from './api.ts';
import { $, $$, app, busy, esc, oops, toast, warn } from './dom.ts';
import { listReaders, nameOf } from './journal.ts';
import { h, tx, type MessageKey } from './lang.ts';
import { fatal, footer, top } from './layout.ts';
import { open, pageTitle } from './list.ts';
import { alsoSeen } from './odds.ts';
import { leftTyped, peopleField, peopleValue, sharedWith, wirePeople } from './people.ts';
import { known, navLinks } from './session.ts';
import { forgetList, load, MINE, shareGroups } from './store.ts';
import { categoryOf, flat, listSeers, nameIn, namesOf, whoSees } from './words.ts';

export const HASH = '#who';
const NAMES = { list: 'form.asList', some: 'form.some', private: 'form.private' } as const satisfies Record<Audience, MessageKey>;
/** One of my dreams, and who saw it before the change. */
interface Was {
  id: string;
  audience: Audience;
  shares: ShareInput[];
}
/** What is chosen here outlasts the page: one may go and see a dream, or « See as… », and come back to undo. */
interface State {
  /** Whose list it is about: another account signed in since starts anew. */
  of: string | null | undefined;
  query: string;
  audience: Audience | '';
  category: string;
  ticked: Set<string>;
  /** What was last done, in words, and how to undo it. */
  said: string;
  undo: { updated: string; was: Was[] } | null;
}
const fresh = (): State => ({
  of: known()?.email,
  query: '',
  audience: '',
  category: '',
  ticked: new Set(),
  said: '',
  undo: null,
});
let state: State | null = null;
/** Opens the page on the dreams of one visibility. */
export const startOn = (audience: Audience): void => {
  state = { ...fresh(), audience };
};

/** The dreams this page is about: not those still to sort, which nobody else sees until they are. */
export const sorted = (list: ListView): Dream[] => list.dreams.filter(d => !d.own!.inbox);
/** How many dreams of each visibility, in a line. Plain text. */
export const counts = (dreams: Dream[]): string =>
  AUDIENCES.map(a => `${tx(NAMES[a])} (${dreams.filter(d => d.own!.audience === a).length})`).join(' · ');

const seenBy = (d: Dream, list: ListView): ShareView[] =>
  d.own!.audience === 'list' ? list.own!.shares : d.own!.audience === 'some' ? d.own!.shares : [];
/** The visibility chosen for the dreams ticked. */
interface Choice {
  audience: Audience;
  shares: ShareTarget[];
}
const already = (d: Dream, to: Choice): boolean =>
  d.own!.audience === to.audience &&
  (to.audience !== 'some' || (d.own!.shares.length === to.shares.length && to.shares.every(s => d.own!.shares.some(x => x.id === s.id))));

/** Those one thing happens to, by the id of their share: how many dreams it is about. */
type Those = Map<string, { t: ShareTarget | ShareView | null; n: number }>;
/** Who will see the dreams that change, who no longer will, and who no longer reads their journal, each with how many. */
function effect(dreams: Dream[], to: Choice, list: ListView, groups: ShareGroup[]): { gain: Those; lose: Those; unread: Those } {
  const gain: Those = new Map(),
    lose: Those = new Map(),
    unread: Those = new Map(),
    after = to.audience === 'list' ? list.own!.shares : to.shares,
    link = !!list.own!.link;
  const add = (m: Those, t: ShareTarget | null): void => void m.set(t?.id ?? '', { t, n: (m.get(t?.id ?? '')?.n ?? 0) + 1 });
  /** Reached already: by the same share, or by the whole group it is in. */
  const within = (t: ShareTarget, all: ShareTarget[]): boolean =>
    all.some(
      x =>
        x.id === t.id ||
        (x.kind === 'group' && !!groups.find(g => g.id === x.id && [...g.families, ...g.members].some(y => y.id === t.id))),
    );
  /** The journal goes on with the same share, or with what my list gives. */
  const reads = (t: ShareTarget): boolean =>
    to.audience === 'some'
      ? to.shares.some(x => x.id === t.id)
      : within(
          t,
          list.own!.shares.filter(x => x.journal),
        );
  for (const d of dreams) {
    const before = seenBy(d, list);
    for (const t of after) if (!within(t, before)) add(gain, t);
    for (const t of before)
      if (!within(t, after)) add(lose, t);
      else if (t.journal && !reads(t)) add(unread, t);
    if (link && to.audience === 'list' && d.own!.audience !== 'list') add(gain, null);
    if (link && to.audience !== 'list' && d.own!.audience === 'list') add(lose, null);
  }
  return { gain, lose, unread };
}
/** What the change does, in the question asked before it. */
function preview(ticked: Dream[], to: Choice, list: ListView, groups: ShareGroup[]): string {
  const dreams = ticked.filter(d => !already(d, to)),
    { gain, lose, unread } = effect(dreams, to, list, groups),
    name = (t: ShareTarget | ShareView | null): string =>
      !t ? tx('who.anyLink') : 'name' in t ? (t.kind === 'group' ? tx('journal.whole', { name: t.name }) : t.name) : nameOf(groups, t),
    // The same name twice, in two groups: which one it is.
    groupOf = (t: ShareTarget | ShareView | null): string =>
      (t && ('group' in t ? t.group : groups.find(g => [...g.members, ...g.families].some(x => x.id === t.id))?.name)) || '',
    all = new Map([...gain, ...lose, ...unread].map(([id, { t }]) => [id, name(t)])),
    twice = (id: string): boolean => [...all].some(([i, x]) => i !== id && x === all.get(id)),
    said = (title: MessageKey, m: Those): string =>
      m.size
        ? `<h3>${h(title)}</h3><ul class="gains">${[...m].map(([id, { t, n }]) => `<li><b>${esc(name(t) + (twice(id) ? ` (${groupOf(t)})` : ''))}</b> <span class="soft">${h('home.count', { n })}</span></li>`).join('')}</ul>`
        : '',
    line = (text: string, kind = 'hint'): string => (text ? `<p class="${kind}">${esc(text)}</p>` : ''),
    after = to.audience === 'list' ? list.own!.shares.length : to.shares.length;
  if (to.audience === 'some' && !after) return line(tx('sees.pick'));
  if (!dreams.length) return line(tx('sees.nothing', { n: ticked.length }));
  return [
    dreams.length < ticked.length && line(tx('sees.already', { n: ticked.length - dreams.length })),
    said('sees.gain', gain),
    to.audience === 'list' && !after && !list.own!.link && line(tx('share.openLater')),
    to.audience === 'list' && list.own!.link && gain.size && line(tx('sees.link'), 'notice'),
    to.audience === 'list' && line(listReaders(list)),
    // The secret link never says it.
    to.audience !== 'private' && after && line(alsoSeen(dreams), 'notice'),
    said('sees.lose', lose),
    lose.size && after && line(tx('sees.still')),
    lose.size && line(tx('sees.atOnce')),
    !gain.size && !lose.size && line(tx('sees.same')),
    said('sees.unread', unread),
    to.audience === 'some' && line(tx('sees.journal')),
    to.audience === 'list' && dreams.some(d => seenBy(d, list).some(x => x.journal)) && line(tx('sees.listNotes')),
    `<details class="sgroup"><summary>${h('sees.review', { n: dreams.length })}</summary><ul class="gains">${dreams.map(d => `<li>${esc(d.title)}</li>`).join('')}</ul></details>`,
  ]
    .filter(Boolean)
    .join('');
}

/** Whom the page says my list is shared with. */
const told = (list: ListView): AudienceInput['list'] => ({ shares: list.own!.shares.map(s => s.id), link: !!list.own!.link });
/** Those of the same visibility, sent together. */
function setsOf(was: Was[], updated: (id: string) => string): AudienceInput['sets'] {
  const sets = new Map<string, AudienceInput['sets'][number]>();
  for (const { id, audience, shares } of was) {
    const key = JSON.stringify([audience, shares]);
    if (!sets.has(key)) sets.set(key, { audience, shares, dreams: [] });
    sets.get(key)!.dreams.push({ id, updated: updated(id) });
  }
  return [...sets.values()];
}
const targetOf = ({ kind, id }: ShareTarget): ShareTarget => ({ kind, id });
/** A dream's visibility as this page read it, to come back to: its own people, and the notes each of them reads. The server's
 *  answer says it better; this is for when that answer is lost. */
const wasOf = (d: Dream): Was => ({
  id: d.id,
  audience: d.own!.audience,
  shares:
    d.own!.audience === 'some'
      ? d.own!.shares.map(s => ({
          ...targetOf(s),
          ...(s.journal ? { journal: { notes: d.own!.notes.filter(n => n.readers?.includes(s.id)).map(n => n.id) } } : {}),
        }))
      : [],
});
const send = async (sets: AudienceInput['sets'], list: ListView): Promise<AudienceResult> => {
  // Whatever becomes of it, what this page keeps of the list is no longer sure.
  try {
    return await api<AudienceResult>('PUT', '/list/audience', { sets, list: told(list) } satisfies AudienceInput);
  } finally {
    forgetList();
  }
};
/** One of the dreams sent: as it was read, and what was asked for it. */
interface Asked {
  id: string;
  updated: string;
  to: Choice;
}
/** No answer came: whether it was done all the same, as the list now tells; null when it was not. */
async function landed(asked: Asked[]): Promise<{ updated: string; done: string[] } | null> {
  forgetList();
  const now = new Map(sorted(await load(MINE)).map(d => [d.id, d])),
    done = asked.filter(a => {
      const d = now.get(a.id);
      return d && d.own!.updated !== a.updated && already(d, a.to);
    }),
    updated = done.length ? now.get(done[0].id)!.own!.updated : '';
  // All at once, or it is not this change.
  return done.length && done.every(a => now.get(a.id)!.own!.updated === updated) ? { updated, done: done.map(a => a.id) } : null;
}
/** The server said no; anything else leaves one not knowing. */
const isNo = (e: unknown): boolean => e instanceof ApiError && e.status < 500;
const leftAlone = (n: number): string => (n ? tx('sees.left', { n }) : '');

export async function viewAudience(): Promise<void> {
  const o = await open(MINE, () => load(MINE));
  if (!o) return;
  const groups = await shareGroups().catch(() => null);
  if (location.hash !== HASH) return;
  const nav = navLinks(known(), 'share');
  if (!groups) return fatal(tx('common.serverDown'), nav);
  if (!state || state.of !== known()?.email) state = fresh();
  const s = state;
  let list = o.list,
    dreams = sorted(list);
  const { garden } = list.own!,
    finds = list.dreams.length - dreams.length;
  pageTitle(tx('sees.title'));
  app.innerHTML = `${top(nav)}<main class="wrap narrow sees"><p><a href="#share">‹ ${h('share.title')}</a></p><h1>${h('sees.title')}</h1><p class="intro">${h('sees.intro')}</p>
  <p class="soft" id="listSeers"></p>
  <input type="search" id="sq" placeholder="${h('home.search')}" aria-label="${h('home.search')}" value="${esc(s.query)}">
  <div class="row" role="group" aria-label="${h('sees.filter')}" id="kinds"></div>
  <select id="sc" aria-label="${h('form.category')}"></select>
  <div class="row between"><h2 id="shownCount" role="status"></h2><label class="chk"><input type="checkbox" id="allShown" value="on"><span>${h('share.all')}</span></label></div>
  <ul class="ticks" id="ticks"></ul>
  ${finds ? `<p class="hint">${h('sees.inbox', { n: finds })}</p>` : ''}${
    // Hidden while it is closed, nothing here tells that there is one.
    garden && !garden.hidden ? `<p class="hint">${h('sees.locked')}</p>` : ''
  }
  <section class="acts" id="acts" aria-label="${h('sees.acts')}"><div id="done" tabindex="-1"></div><div class="row between"><span id="count" role="status"></span><button type="button" class="link" id="untick">${h('sees.untick')}</button></div>
  <div class="row" id="to">${AUDIENCES.map(a => `<button type="button" class="btn sm" data-to="${a}">${h(NAMES[a])}${a === 'some' ? '…' : ''}</button>`).join('')}</div></section></main>${footer()}`;
  const main = $('main'),
    all = $<HTMLInputElement>('#allShown');

  const matches = (): Dream[] => {
    const words = flat(s.query).split(/\s+/).filter(Boolean);
    return dreams.filter(d => {
      const text = flat([d.title, categoryOf(list, d), d.why, ...d.times.flatMap(t => [t.memory, t.thanks])].join(' '));
      return (
        (!s.audience || d.own!.audience === s.audience) &&
        (!s.category || placeIn(list.categories, d) === s.category) &&
        words.every(w => text.includes(w))
      );
    });
  };
  const ticked = (): Dream[] => dreams.filter(d => s.ticked.has(d.id));
  let shown: Dream[] = [];
  /** What follows from the ticks: how many, the actions, « tick all ». */
  const drawTicks = (): void => {
    const n = s.ticked.size,
      here = shown.filter(d => s.ticked.has(d.id)).length;
    $('#count').textContent = [n && tx('sees.ticked', { n }), n > here && tx('sees.away', { n: n - here })].filter(Boolean).join(' ');
    $('#untick').hidden = $('#to').hidden = !n;
    $('#acts').hidden = !n && !s.said;
    all.checked = !!here && here === shown.length;
    all.indeterminate = !!here && here < shown.length;
    all.disabled = !shown.length;
    $('#done').innerHTML = s.said
      ? `<p>${esc(s.said)}</p>${s.undo ? `<button type="button" class="chip" id="undo">${h('common.undo')}</button>` : ''}`
      : '';
    if (s.undo) $('#undo').onclick = e => void takeBack(e.currentTarget as HTMLButtonElement);
  };
  const drawList = (): void => {
    shown = matches();
    $('#shownCount').textContent = tx('home.count', { n: shown.length });
    $('#ticks').innerHTML =
      shown
        .map(
          d =>
            `<li><label class="chk"><input type="checkbox" value="${esc(d.id)}" ${s.ticked.has(d.id) ? 'checked' : ''}><span>${esc(d.title)}<small>${esc(d.own!.audience === 'list' ? tx('form.asList') : whoSees(d, list))}</small></span></label></li>`,
        )
        .join('') || `<li class="soft">${h('home.nothing')}</li>`;
    for (const b of $$('#kinds button')) b.setAttribute('aria-pressed', String(b.dataset.kind === s.audience));
    drawTicks();
  };
  /** All that the list says: after a change too, the page itself staying as it is. */
  const draw = (): void => {
    dreams = sorted(list);
    const there = new Set(dreams.map(d => d.id)),
      used = list.categories.filter(c => dreams.some(d => placeIn(list.categories, d) === c.id));
    // Gone meanwhile, a dream is no longer counted among those ticked.
    for (const id of s.ticked) if (!there.has(id)) s.ticked.delete(id);
    if (!used.some(c => c.id === s.category)) s.category = '';
    const names = listSeers(list);
    $('#listSeers').textContent = names ? tx('sees.list', { names }) : tx('sees.listNobody');
    $('#kinds').innerHTML = (['', ...AUDIENCES] as const)
      .map(
        a =>
          `<button type="button" class="chip" data-kind="${a}">${h(a ? NAMES[a] : 'home.all')} (${a ? dreams.filter(d => d.own!.audience === a).length : dreams.length})</button>`,
      )
      .join('');
    for (const b of $$('#kinds button'))
      b.onclick = () => {
        s.audience = b.dataset.kind as Audience | '';
        drawList();
      };
    $('#sc').innerHTML =
      `<option value="">${h('sees.anyCategory')}</option>${used.map(c => `<option value="${esc(c.id)}" ${c.id === s.category ? 'selected' : ''}>${esc(nameIn(list, c.id))}</option>`).join('')}`;
    drawList();
  };
  /** Reads the list again and shows it; the page may have been left, or drawn anew, meanwhile. */
  let asked = 0;
  const again = async (): Promise<void> => {
    const n = ++asked,
      l = await load(MINE);
    // One asked before, and answered after, tells what was.
    if (!main.isConnected || n !== asked) return;
    list = l;
    draw();
  };
  /** A change is over: said on the page, where the keyboard then is. */
  const over = async (said: string, undo: State['undo']): Promise<void> => {
    s.said = said;
    s.undo = undo;
    if (!main.isConnected) {
      // Drawn anew meanwhile, or left.
      if (location.hash === HASH) return viewAudience();
      return toast(said, 6000);
    }
    drawTicks();
    await again().catch(oops);
    if (main.isConnected) $('#done').focus();
  };
  /** Refused: what is on screen may not be so. */
  const refused = async (e: unknown): Promise<void> => {
    await again().catch(() => {});
    oops(e);
    // Drawn again, the button that had the keyboard is another one.
    if (main.isConnected && document.activeElement === document.body) ($('#undo') ?? all).focus();
  };

  const takeBack = (b: HTMLButtonElement): Promise<void> =>
    busy(b, async () => {
      const { updated, was } = s.undo!;
      try {
        // Someone who left a group since can no longer be shared with: the others are put back.
        forgetList();
        const l = list,
          mine = new Map((await load(MINE)).dreams.map(d => [d.id, d.own!])),
          now = (await shareGroups()).flatMap(g => [g.id, ...g.families.map(f => f.id), ...g.members.map(m => m.id)]),
          // Whoever still reads its journal goes on, the notes written since too.
          reads = (id: string, x: ShareInput): boolean =>
            mine.get(id)?.audience === 'some' && mine.get(id)!.shares.some(y => y.id === x.id && y.journal),
          back = was.map(w => ({
            ...w,
            shares: w.shares
              .filter(x => now.includes(x.id))
              .map(x => (x.journal && reads(w.id, x) ? { ...x, journal: 'keep' as const } : x)),
          })),
          fewer = back.some((w, i) => w.shares.length < was[i].shares.length),
          { done } = await send(
            setsOf(back, () => updated),
            l,
          ).catch(async e => {
            const r = isNo(e) ? null : await landed(back.map(w => ({ id: w.id, updated, to: w }))).catch(() => null);
            if (!r) throw e;
            return r;
          });
        await over(
          [tx('sees.undone', { n: done.length }), leftAlone(was.length - done.length), fewer && tx('sees.fewer')].filter(Boolean).join(' '),
          null,
        );
      } catch (e) {
        await refused(e);
      }
    });

  /** Asks before changing the dreams ticked; for « some », whom to share them with first. */
  const ask = (audience: Audience): void => {
    // As it is said here, whatever this page reads meanwhile: the server refuses if it is no longer so.
    const asIs = list,
      those = ticked(),
      g = document.createElement('dialog'),
      own = those[0].own!,
      // All of them kept for the same people: these are where one starts from.
      common = audience === 'some' && those.every(d => already(d, { audience, shares: own.shares })) ? own.shares : [];
    g.setAttribute('aria-labelledby', 'askTitle');
    g.innerHTML = `<form><h2 id="askTitle">${h('sees.ask', { n: those.length, how: tx(NAMES[audience]) })}</h2>${audience === 'some' ? peopleField('whom', groups, common) : ''}<div id="effect" aria-live="polite"></div>
    <div class="row mt"><button class="btn"></button><button type="button" class="btn ghost" data-no>${h('common.cancel')}</button></div></form>`;
    document.body.append(g);
    const f = $<HTMLFormElement>('form', g),
      yes = $<HTMLButtonElement>('.btn', f),
      choice = (): Choice => ({ audience, shares: audience === 'some' ? peopleValue(f) : [] });
    const sync = (): void => {
      const to = choice(),
        n = to.audience === 'some' && !to.shares.length ? 0 : those.filter(d => !already(d, to)).length;
      $('#effect', f).innerHTML = preview(those, to, asIs, groups);
      yes.disabled = !n;
      yes.textContent = tx('sees.change', { n });
    };
    sync();
    if (audience === 'some') wirePeople(f, groups, sharedWith(asIs), sync);
    let unsure = false;
    const close = (): void => g.close();
    addEventListener('hashchange', close, { once: true });
    g.onclose = () => {
      removeEventListener('hashchange', close);
      g.remove();
      // Given up without knowing whether it was done.
      if (unsure) {
        forgetList();
        void again().catch(oops);
      }
    };
    $('[data-no]', g).onclick = close;
    f.onsubmit = e => {
      e.preventDefault();
      if (audience === 'some' && leftTyped(f)) return;
      const to = choice(),
        change = those.filter(d => !already(d, to)),
        asked = change.map(d => ({ id: d.id, updated: d.own!.updated, to })),
        // Those who read the journal of a dream go on reading it; nobody else starts to.
        shares = to.shares.map(x => ({ ...targetOf(x), journal: 'keep' as const })),
        who = namesOf(to.shares.map(x => ({ name: nameOf(groups, x) })));
      void busy(yes, async () => {
        f.inert = true;
        try {
          const r: Pick<AudienceResult, 'updated' | 'done'> & Partial<AudienceResult> =
              (unsure && (await landed(asked))) ||
              (await send([{ audience, shares, dreams: asked.map(({ id, updated }) => ({ id, updated })) }], asIs).catch(async e => {
                if (isNo(e)) throw e;
                unsure = true;
                const done = await landed(asked).catch(() => null);
                if (!done) throw e;
                return done;
              })),
            { updated, done } = r,
            n = done.length,
            was = change.filter(d => done.includes(d.id)).map(d => (r.was ? { ...wasOf(d), shares: r.was[d.id] ?? [] } : wasOf(d)));
          unsure = false;
          for (const id of done) s.ticked.delete(id);
          // Those that were so already have nothing left to wait for.
          for (const d of those) if (already(d, to)) s.ticked.delete(d.id);
          g.close();
          await over(
            [
              n && tx(audience === 'list' ? 'share.opened' : audience === 'some' ? 'sees.nowSome' : 'sees.nowPrivate', { n, names: who }),
              leftAlone(change.length - n),
            ]
              .filter(Boolean)
              .join(' '),
            n ? { updated, was } : null,
          );
        } catch (x) {
          f.inert = false;
          // Not sent, or not answered: what was chosen is still there to try again.
          if (g.open && !isNo(x)) return warn(yes, (x as Error).message);
          unsure = false;
          g.close();
          await refused(x);
        }
      });
    };
    g.showModal();
  };

  draw();
  $<HTMLInputElement>('#sq').oninput = e => {
    s.query = (e.target as HTMLInputElement).value;
    drawList();
  };
  $<HTMLSelectElement>('#sc').onchange = e => {
    s.category = (e.target as HTMLSelectElement).value;
    drawList();
  };
  const tick = (id: string, on: boolean): void => void (on ? s.ticked.add(id) : s.ticked.delete(id));
  $('#ticks').onchange = e => {
    const c = e.target as HTMLInputElement;
    tick(c.value, c.checked);
    drawTicks();
  };
  const tickAll = (these: Dream[], on: boolean): void => {
    for (const d of these) tick(d.id, on);
    for (const c of $$<HTMLInputElement>('#ticks input')) c.checked = s.ticked.has(c.value);
    drawTicks();
  };
  all.onchange = () => tickAll(shown, all.checked);
  $('#untick').onclick = () => {
    tickAll(dreams, false);
    all.focus();
  };
  for (const b of $$('[data-to]', $('#to'))) b.onclick = () => ask(b.dataset.to as Audience);
}
