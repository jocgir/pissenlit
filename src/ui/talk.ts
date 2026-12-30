// The discussion on a shared dream's page: what was said, by whom, and who will read it, said before anything is written. Words
// only, always escaped. Nothing of it exists for a dream of a locked category, behind the secret link, nor for one to sort.
import type { Dream, ListView, Message, TalkView } from '../../shared/api.ts';
import { LIMITS } from '../../shared/dream.ts';
import { locale } from 'descaps-common/i18n';
import { api } from './api.ts';
import { $, $$, busy, esc } from './dom.ts';
import { dropDraft, keepDraft, readDraft } from './drafts.ts';
import { inGarden } from './garden/source.ts';
import { h, lang, tx } from './lang.ts';
import { seenTalk, type Place } from './store.ts';
import { namesOf } from './words.ts';

/** The one on this page, so that it shows at once when the page is drawn again; forgotten when the page is left. */
let kept: { id: string; talk: TalkView } | null = null;
addEventListener('hashchange', () => {
  kept = null;
});
const at = (id: string, more = ''): string => `/dreams/${encodeURIComponent(id)}/talk${more}`;
const draftOf = (id: string): string => 'talk:' + id;
const when = (s: string): string =>
  new Intl.DateTimeFormat(locale(lang()), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(s));

/** Its place on the page; empty until it is read, and when there is none. */
export const talkPlace = (p: Place, d: Dream): string =>
  inGarden(d) || d.own?.inbox || p.kind === 'link' || p.kind === 'garden' || (p.kind === 'as' && p.id === 'link')
    ? ''
    : '<section id="talk" hidden></section>';

const said = (m: Message, erase: boolean): string => {
  const date = when(m.created),
    name = m.mine ? tx('talk.you') : m.name;
  return `<li class="said${m.mine ? ' mine' : ''}"><div class="row between"><span><b>${esc(name)}</b> <small>${esc(date)}</small></span>${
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

/** Reads the discussion and keeps its place up to date. */
export function bindTalk(p: Place, d: Dream, list: ListView): void {
  const host = $('#talk'),
    own = p.kind === 'mine',
    // « See as… » shows what that person reads, and nothing is done there.
    only = p.kind === 'as';
  if (!host) return;
  let shown = '';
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
        ? `<form id="say"><p class="hint" id="sayTo">${esc(readers(d, list, talk.name))}</p><textarea rows="2" maxlength="${LIMITS.message}" aria-label="${h('talk.new')}" aria-describedby="sayTo" placeholder="${h('talk.new')}" required></textarea><button class="btn ghost">${h('talk.send')}</button></form>`
        : ''
    }${own && shared ? `<p class="mt"><button type="button" class="link" id="talkClose">${h(closed ? 'talk.open' : 'talk.close')}</button></p>` : ''}`;
    bind(talk);
  };
  /** Refused, the discussion may have been closed, or the dream no longer be shared: it is read again. */
  const change = async (ask: Promise<TalkView>): Promise<void> => {
    try {
      draw(await ask);
    } catch (e) {
      await read();
      throw e;
    }
  };
  const read = (): Promise<void> =>
    api<TalkView>('GET', at(d.id)).then(draw, e => {
      // No longer shared with me, or signed out elsewhere: nothing of it stays on the page.
      if (![401, 404].includes((e as { status?: number }).status ?? 0)) return;
      kept = null;
      host.hidden = true;
      host.innerHTML = '';
      shown = '';
    });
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
            await change(
              api<TalkView>('POST', at(d.id), { text, me: talk.me, name: talk.name }).then(x => {
                dropDraft(draftOf(d.id));
                return x;
              }),
            );
            $<HTMLTextAreaElement>('#say textarea')?.focus();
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
  if (kept?.id === d.id) draw(kept.talk);
  void read();
}
/** What marks a tile that has a message not read yet. */
export const unreadDot = (on: boolean | undefined): string =>
  on ? `<span class="dot"><span class="unseen">${h('talk.unread')}</span></span>` : '';
