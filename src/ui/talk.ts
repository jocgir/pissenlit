// The discussion on a shared dream's page: what was said, by whom, and who will read it, said before anything is written. Words
// only, always escaped. Nothing of it exists behind the secret link, nor for one to sort. That of a dream of a locked category has
// the same place and the same look, and nothing else in common: garden/talk.ts.
import type { Dream, ListView, Message, TalkView } from '../../shared/api.ts';
import { LIMITS } from '../../shared/dream.ts';
import { locale } from 'descaps-common/i18n';
import { api } from './api.ts';
import { $, $$, busy, esc, toast } from './dom.ts';
import { dropDraft, keepDraft, readDraft } from './drafts.ts';
import { h, lang, tx } from './lang.ts';
import { already, arriving, seenTalk, type Place } from './store.ts';
import { namesOf } from './words.ts';

/** The one on this page, so that it shows at once when the page is drawn again; forgotten when the page is left. */
let kept: { id: string; talk: TalkView } | null = null;
/** The one on screen: the page may be drawn again while a message is on its way, whose answer is for this one. */
let live: { id: string; draw: (talk: TalkView) => void; read: () => Promise<void>; readers: (d: Dream, l: ListView) => void } | null = null;
/** By dream: how many times a change was asked or answered, how many are not answered, and whether two went at once. */
const turns = new Map<string, { n: number; going: number; mixed: boolean }>();
addEventListener('hashchange', () => {
  kept = live = null;
});
const at = (id: string, more = ''): string => `/dreams/${encodeURIComponent(id)}/talk${more}`;
const draftOf = (id: string): string => 'talk:' + id;
export const when = (s: string): string =>
  new Intl.DateTimeFormat(locale(lang()), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(s));

/** Its place on the page; empty until it is read, and when there is none. */
export const talkPlace = (p: Place, d: Dream): string =>
  d.own?.inbox || p.kind === 'link' || (p.kind === 'as' && p.id === 'link') ? '' : '<section id="talk" hidden></section>';

/** One message; `note`: what else is said of it, in a word. */
export const said = (m: Message, erase: boolean, note = ''): string => {
  const date = when(m.created),
    name = m.mine ? tx('talk.you') : m.name;
  return `<li class="said${m.mine ? ' mine' : ''}"><div class="row between"><span><b>${esc(name)}</b> <small>${esc(date)}${note ? ` · ${esc(note)}` : ''}</small></span>${
    erase
      ? `<button type="button" class="x" data-unsay="${esc(m.id)}" aria-label="${h('talk.remove', { name, when: date })}">×</button>`
      : ''
  }</div><p class="text">${esc(m.text)}</p></li>`;
};
/** Who will read what is written, and that it is signed. Someone else is not told who sees the dream, only that others may. */
function readers(d: Dream, list: ListView, name: string): string {
  if (!d.own) return tx('talk.readBy', { owner: list.name, name });
  return tx('talk.readByOwn', { names: namesOf(d.own.audience === 'some' ? d.own.shares : (list.own?.shares ?? [])), name });
}

/** Says who will read a message, as the list just read says it, without touching what is being typed. */
export function readersNow(d: Dream, list: ListView): void {
  if (live?.id === d.id) live.readers(d, list);
}
/** Reads the discussion and keeps its place up to date. */
export function bindTalk(p: Place, d: Dream, list: ListView): void {
  const host = $('#talk'),
    own = p.kind === 'mine',
    // « See as… » shows what that person reads, and nothing is done there.
    only = p.kind === 'as';
  if (!host) return;
  let shown = '',
    /** What says who reads it. */
    by = { d, list };
  const turn = turns.get(d.id) ?? { n: 0, going: 0, mixed: false };
  turns.set(d.id, turn);
  const draw = (talk: TalkView): void => {
    if (!host.isConnected) return;
    kept = { id: d.id, talk };
    if (shown === JSON.stringify(talk)) return;
    shown = JSON.stringify(talk);
    const { messages, shared, closed } = talk,
      write = shared && !closed && !only;
    host.hidden = !messages.length && !write && !(own && shared);
    host.innerHTML = `<h2>${h('talk.title')}</h2>${
      messages.length ? `<ul class="talk">${messages.map(m => said(m, !only && (own || m.mine))).join('')}</ul>` : ''
    }${own && !shared ? `<p class="notice mt">${h('talk.alone')}</p>` : closed ? `<p class="soft mt">${h('talk.closed')}</p>` : ''}${
      write
        ? `<form id="say"><p class="hint" id="sayTo" aria-live="polite">${esc(readers(by.d, by.list, talk.name))}</p><textarea rows="2" maxlength="${LIMITS.message}" aria-label="${h('talk.new')}" aria-describedby="sayTo" placeholder="${h('talk.new')}" required></textarea><button class="btn ghost">${h('talk.send')}</button></form>`
        : ''
    }${own && shared ? `<p class="mt"><button type="button" class="link" id="talkClose">${h(closed ? 'talk.open' : 'talk.close')}</button></p>` : ''}`;
    bind(talk);
  };
  /** Refused, the discussion may have been closed, or the dream no longer be shared: it is read again. */
  const change = async (ask: Promise<TalkView>): Promise<void> => {
    turn.n++;
    if (turn.going++) turn.mixed = true;
    let talk: TalkView | null = null,
      why: unknown;
    try {
      talk = await ask;
    } catch (e) {
      why = e;
    }
    turn.n++;
    // Of two at once, the last answer may be without the other's change.
    const again = !--turn.going && turn.mixed;
    if (again) turn.mixed = false;
    // The page may have been drawn again meanwhile, or left.
    if (live?.id === d.id) {
      if (talk) live.draw(talk);
      if (!talk || again) await live.read();
    }
    if (!talk) throw why;
  };
  const read = (): Promise<void> => {
    const { n } = turn;
    // Asked before a change was over, it may be without it: the change's own answer is the one to show.
    return api<TalkView>('GET', at(d.id)).then(
      talk => {
        if (n === turn.n) draw(talk);
      },
      e => {
        // No longer shared with me, or signed out elsewhere: nothing of it stays on the page.
        if (![401, 404].includes((e as { status?: number }).status ?? 0)) return;
        kept = null;
        host.hidden = true;
        host.innerHTML = '';
        shown = '';
      },
    );
  };
  function bind(talk: TalkView): void {
    const f = $<HTMLFormElement>('#say', host),
      last = $$('.said', host).at(-1);
    for (const b of $$<HTMLButtonElement>('[data-unsay]', host))
      b.onclick = () => {
        if (confirm(tx('talk.removeAsk'))) void busy(b, () => change(api('DELETE', at(d.id, '/' + encodeURIComponent(b.dataset.unsay!)))));
      };
    const close = $<HTMLButtonElement>('#talkClose', host);
    if (close) close.onclick = () => busy(close, () => change(api('PUT', at(d.id), { closed: !talk.closed })));
    if (f) {
      const field = $<HTMLTextAreaElement>('textarea', f);
      const left = readDraft(draftOf(d.id));
      // Someone else's, who used this browser before.
      if (left && left.me !== talk.me) dropDraft(draftOf(d.id));
      else field.value = String(left?.text ?? '');
      field.oninput = () => (field.value.trim() ? keepDraft(draftOf(d.id), { text: field.value, me: talk.me }) : dropDraft(draftOf(d.id)));
      f.onsubmit = e => {
        e.preventDefault();
        const text = field.value.trim();
        if (!text) return;
        void busy($<HTMLButtonElement>('button', f), async () => {
          // What would be typed now would not be sent.
          field.readOnly = true;
          try {
            // The list is being read again: others than those said may read it. Then it is said, and sent only if asked once more.
            const to = readers(by.d, by.list, talk.name);
            await arriving(p);
            const l = already(p),
              now = l?.dreams.find(x => x.id === d.id);
            if (l && now && readers(now, l, talk.name) !== to) {
              readersNow(now, l);
              toast(tx('inplace.waits', { why: readers(now, l, talk.name) }), 8000, true);
              return;
            }
            await change(
              api<TalkView>('POST', at(d.id), { text, me: talk.me, name: talk.name }).then(x => {
                dropDraft(draftOf(d.id));
                return x;
              }),
            );
            // Left meanwhile, it went all the same.
            if (host.isConnected) $<HTMLTextAreaElement>('#say textarea', host)?.focus();
          } finally {
            field.readOnly = false;
          }
        });
      };
    }
    // Read once its last message is on screen.
    if (!last || only || talk.messages.every(m => m.mine)) return;
    const eye = new IntersectionObserver(l => {
      if (!l.some(x => x.isIntersecting)) return;
      eye.disconnect();
      api('PUT', at(d.id, '/read'), { last: talk.messages.at(-1)!.id }).then(
        () => seenTalk(d.id),
        () => {},
      );
    });
    eye.observe(last);
  }
  live = {
    id: d.id,
    draw,
    read,
    readers: (now, l) => {
      by = { d: now, list: l };
      const to = $('#sayTo', host),
        says = kept?.id === d.id ? readers(now, l, kept.talk.name) : '';
      if (to && says && to.textContent !== says) to.textContent = says;
    },
  };
  if (kept?.id === d.id) draw(kept.talk);
  void read();
}
/** What marks a tile that has a message not read yet. */
export const unreadDot = (on: boolean | undefined): string =>
  on ? `<span class="dot"><span class="unseen">${h('talk.unread')}</span></span>` : '';
