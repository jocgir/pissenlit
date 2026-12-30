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
import { peopleField, peopleValue, sharedWith, wirePeople } from './people.ts';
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

/** Who will see the dreams that change, and who no longer will, each with how many of them. */
function effect(
  dreams: Dream[],
  to: Choice,
  list: ListView,
  groups: ShareGroup[],
): { gain: Map<string, number>; lose: Map<string, number> } {
  const gain = new Map<string, number>(),
    lose = new Map<string, number>(),
    after = to.audience === 'list' ? list.own!.shares : to.shares,
    link = list.own!.link && tx('who.anyLink');
  const add = (m: Map<string, number>, name: string): void => void m.set(name, (m.get(name) ?? 0) + 1);
  /** Reached already: by the same share, or by the whole group it is in. */
  const within = (t: ShareTarget, all: ShareTarget[]): boolean =>
    all.some(
      x =>
        x.id === t.id ||
        (x.kind === 'group' && !!groups.find(g => g.id === x.id && [...g.families, ...g.members].some(y => y.id === t.id))),
    );
  const name = (t: ShareTarget | ShareView): string =>
    'name' in t ? (t.kind === 'group' ? tx('journal.whole', { name: t.name }) : t.name) : nameOf(groups, t);
  for (const d of dreams) {
    const before = seenBy(d, list);
    for (const t of after) if (!within(t, before)) add(gain, name(t));
    for (const t of before) if (!within(t, after)) add(lose, name(t));
    if (link && to.audience === 'list' && d.own!.audience !== 'list') add(gain, link);
    if (link && to.audience !== 'list' && d.own!.audience === 'list') add(lose, link);
  }
  return { gain, lose };
}
/** What the change does, in the question asked before it. */
function preview(ticked: Dream[], to: Choice, list: ListView, groups: ShareGroup[]): string {
  const dreams = ticked.filter(d => !already(d, to)),
    { gain, lose } = effect(dreams, to, list, groups),
    said = (title: MessageKey, m: Map<string, number>): string =>
      m.size
        ? `<h3>${h(title)}</h3><ul class="gains">${[...m].map(([name, n]) => `<li><b>${esc(name)}</b> <span class="soft">${h('home.count', { n })}</span></li>`).join('')}</ul>`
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
    said('sees.lose', lose),
    lose.size && after && line(tx('sees.still')),
    lose.size && line(tx('sees.atOnce')),
    !gain.size && !lose.size && line(tx('sees.same')),
    to.audience === 'some' && line(tx('sees.journal')),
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
/** A dream's visibility now, to come back to: its own people, and the notes each of them reads. */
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
  <div class="row between"><h2 id="shownCount" role="status"></h2><label class="chk"><input type="checkbox" id="allShown"><span>${h('share.all')}</span></label></div>
  <ul class="ticks" id="ticks"></ul>
  ${finds ? `<p class="hint">${h('sees.inbox', { n: finds })}</p>` : ''}${
    // Hidden while it is closed, nothing here tells that there is one.
    garden && !garden.hidden ? `<p class="hint">${h('sees.locked')}</p>` : ''
  }
  <section class="acts" id="acts" aria-label="${h('sees.acts')}"><div id="done" tabindex="-1"></div><div class="row between"><span id="count" role="status"></span><button type="button" class="link" id="untick">${h('sees.untick')}</button></div>
  <div class="row" id="to">${(['list', ...(groups.length ? ['some' as const] : []), 'private'] as Audience[]).map(a => `<button type="button" class="btn sm" data-to="${a}">${h(NAMES[a])}${a === 'some' ? '…' : ''}</button>`).join('')}</div></section></main>${footer()}`;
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
  const again = async (): Promise<void> => {
    const l = await load(MINE);
    if (!main.isConnected) return;
    list = l;
    draw();
  };
  /** A change is over: said on the page, where the keyboard then is. */
  const over = async (said: string, undo: State['undo']): Promise<void> => {
    s.said = said;
    s.undo = undo;
    if (!main.isConnected) return toast(said, 6000);
    drawTicks();
    await again().catch(oops);
    if (main.isConnected) $('#done').focus();
  };
  /** Refused: what is on screen may not be so. */
  const refused = async (e: unknown): Promise<void> => {
    await again().catch(() => {});
    oops(e);
  };

  const takeBack = (b: HTMLButtonElement): Promise<void> =>
    busy(b, async () => {
      const { updated, was } = s.undo!;
      try {
        // Someone who left a group since can no longer be shared with: the others are put back.
        forgetList();
        const now = (await shareGroups()).flatMap(g => [g.id, ...g.families.map(f => f.id), ...g.members.map(m => m.id)]),
          back = was.map(w => ({ ...w, shares: w.shares.filter(x => now.includes(x.id)) })),
          fewer = back.some((w, i) => w.shares.length < was[i].shares.length),
          { done } = await send(
            setsOf(back, () => updated),
            list,
          );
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
    const those = ticked(),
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
      $('#effect', f).innerHTML = preview(those, to, list, groups);
      yes.disabled = !n;
      yes.textContent = tx('sees.change', { n });
    };
    sync();
    if (audience === 'some') wirePeople(f, groups, sharedWith(list), sync);
    const close = (): void => g.close();
    addEventListener('hashchange', close, { once: true });
    g.onclose = () => {
      removeEventListener('hashchange', close);
      g.remove();
    };
    $('[data-no]', g).onclick = close;
    f.onsubmit = e => {
      e.preventDefault();
      const to = choice(),
        change = those.filter(d => !already(d, to)),
        // Those who read the journal of a dream go on reading it; nobody else starts to.
        shares = to.shares.map(x => ({ ...targetOf(x), journal: 'keep' as const })),
        who = namesOf(to.shares.map(x => ({ name: nameOf(groups, x) })));
      void busy(yes, async () => {
        f.inert = true;
        try {
          const { updated, done } = await send(
              [{ audience, shares, dreams: change.map(d => ({ id: d.id, updated: d.own!.updated })) }],
              list,
            ),
            n = done.length,
            was = change.filter(d => done.includes(d.id)).map(wasOf);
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
            n ? { updated, was } : s.undo,
          );
        } catch (x) {
          f.inert = false;
          // Not sent, or not answered: what was chosen is still there to try again.
          if (g.open && !(x instanceof ApiError && x.status < 500)) return warn(yes, (x as Error).message);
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
