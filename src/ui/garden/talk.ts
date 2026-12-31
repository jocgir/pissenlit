// The discussion on the page of a dream of a locked category, for its owner and for whoever it is open to: the same as on any
// shared dream (../talk.ts), but its messages are encrypted and opened here (said.ts, vault.ts). What is being typed waits with
// what else is written in the garden, encrypted once it closes, never in the browser's storage.
import type { Dream } from '../../../shared/api.ts';
import { LIMITS } from '../../../shared/dream.ts';
import { $, $$, esc, toast } from '../dom.ts';
import { h, tx } from '../lang.ts';
import type { Place } from '../store.ts';
import { said as line } from '../talk.ts';
import { keepTyped, typedOn } from './extras.ts';
import { attempt, holder, isOpen, ring, whoOf } from './open.ts';
import type { Talk } from './vault.ts';

export function bindLockedTalk(p: Place, d: Dream): void {
  const host = $('#talk'),
    g = holder(d.id),
    own = p.kind === 'mine',
    // « See as… » shows what that person reads, and nothing is done there.
    only = p.kind === 'as';
  if (!host || !g) return;
  let shown = '';
  /** The other person: whom it is open to, or for them its owner. */
  const them = (): string => whoOf(g) || '?',
    readers = (): string => tx('garden.talkTo', { name: them() });
  const message = (m: Talk['messages'][number]): string =>
    line(
      {
        id: m.id,
        text: m.text,
        created: m.at,
        mine: m.by === 'me',
        // Someone who had access before is never taken for who has it now.
        name: m.by === 'before' ? tx('garden.talkBefore') : them(),
      },
      !only && (own || m.by === 'me'),
      m.how ? (g.owner ? tx('garden.talkCopy') : tx('garden.talkCopyBy', { name: them() })) : '',
    );
  const draw = (): void => {
    if (!host.isConnected || !isOpen(g)) return;
    const talk = g.talkOf(d.id),
      { messages, mute, shared, closed } = talk,
      any = !!messages.length || !!mute.length,
      write = shared && !closed && !only,
      now = JSON.stringify([talk, them()]);
    if (shown === now) return;
    shown = now;
    host.hidden = !any && !write && !(own && shared);
    host.innerHTML = `<h2>${h('talk.title')}</h2>${messages.length ? `<ul class="talk">${messages.map(message).join('')}</ul>` : ''}${
      mute.length
        ? `<div class="notice mt" role="alert">${h('garden.talkMute', { n: mute.length })}${own ? `<div class="row"><button type="button" class="btn ghost sm" id="talkMute">${h('garden.talkMuteErase')}</button></div>` : ''}</div>`
        : ''
    }${own && !shared ? `<p class="notice mt">${h('garden.talkAlone')}</p>` : closed ? `<p class="soft mt">${h('talk.closed')}</p>` : ''}${
      write
        ? `<form id="say"><p class="hint" id="sayTo" aria-live="polite">${esc(readers())}</p><textarea rows="2" maxlength="${LIMITS.message}" aria-label="${h('talk.new')}" aria-describedby="sayTo" placeholder="${h('talk.new')}" required></textarea><button class="btn ghost">${h('talk.send')}</button></form>`
        : ''
    }${own && shared ? `<p class="mt"><button type="button" class="link" id="talkClose">${h(closed ? 'talk.open' : 'talk.close')}</button></p>` : ''}`;
    bind(talk);
  };
  const read = async (): Promise<void> => {
    try {
      await g.loadTalk();
      // Accepted a moment ago: their name comes with the rest.
      if (own && g.talkOf(d.id).shared && !whoOf(g)) await ring()?.read();
    } catch (e) {
      // No longer open to me: nothing of it stays on the page. Without an answer, what was read is still good.
      if (![401, 404].includes((e as { status?: number }).status ?? 0)) return;
      host.hidden = true;
      host.innerHTML = '';
      shown = '';
      return;
    }
    draw();
  };
  /**
   * Refused, the discussion may have been closed, or the access have ended: it is read again. `done`: whether that shows that it
   * went through after all, its answer being lost.
   */
  const change = (b: HTMLButtonElement | null, ask: () => Promise<void>, done: () => boolean = () => false): Promise<void> =>
    attempt(b, async () => {
      try {
        await ask();
      } catch (e) {
        await g.loadTalk().catch(() => {});
        const is = done();
        await read();
        if (!is) throw e;
      }
      draw();
    });
  function bind(talk: Talk): void {
    const f = $<HTMLFormElement>('#say', host!),
      last = $$('.said', host!).at(-1),
      mute = $<HTMLButtonElement>('#talkMute', host!),
      close = $<HTMLButtonElement>('#talkClose', host!);
    for (const b of $$<HTMLButtonElement>('[data-unsay]', host!))
      b.onclick = () => {
        if (confirm(tx('talk.removeAsk'))) void change(b, () => g!.eraseSaid([b.dataset.unsay!]));
      };
    if (mute)
      mute.onclick = () => {
        if (confirm(tx('garden.talkMuteAsk', { n: talk.mute.length }))) void change(mute, () => g!.eraseSaid(talk.mute));
      };
    if (close) close.onclick = () => void change(close, () => g!.closeTalk(d.id, !talk.closed));
    if (f) {
      const field = $<HTMLTextAreaElement>('textarea', f);
      field.value = String(typedOn(d).talk ?? '');
      field.oninput = () => keepTyped(d, { talk: field.value.trim() ? field.value : '' });
      f.onsubmit = e => {
        e.preventDefault();
        const text = field.value.trim(),
          to = $('#sayTo', f);
        if (!text) return;
        // Open to someone else since: it is said, and sent only if asked once more.
        if (to.textContent !== readers()) {
          to.textContent = readers();
          toast(tx('inplace.waits', { why: readers() }), 8000, true);
          return;
        }
        // What would be typed now would not be sent.
        field.readOnly = true;
        const was = new Set(talk.messages.map(m => m.id)),
          there = (): boolean => g!.talkOf(d.id).messages.some(m => m.by === 'me' && m.text === text && !was.has(m.id)),
          sent = (): void => {
            // Before the garden may close: what was sent does not come back as something to send.
            keepTyped(d, { talk: '' });
            field.value = '';
          };
        void change(
          $<HTMLButtonElement>('button', f),
          async () => {
            await g!.say(d.id, text);
            sent();
            if (!there()) await g!.loadTalk().catch(() => {});
          },
          () => {
            if (there()) sent();
            return there();
          },
        ).finally(() => {
          field.readOnly = false;
          if (host!.isConnected) $<HTMLTextAreaElement>('#say textarea', host!)?.focus();
        });
      };
    }
    // Read once its last message is on screen.
    if (!last || only || !talk.unread) return;
    const eye = new IntersectionObserver(l => {
      if (!l.some(x => x.isIntersecting)) return;
      eye.disconnect();
      void g!.readTalk(d.id, talk.last).catch(() => {});
    });
    eye.observe(last);
  }
  draw();
  void read();
}
