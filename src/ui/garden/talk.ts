// The discussion on the page of a dream of a locked category, for its owner and for whoever it is open to: the same as on any
// shared dream (../talk.ts), but its messages are encrypted and opened here (said.ts, vault.ts). What is being typed waits with
// what else is written in the garden, encrypted once it closes, never in the browser's storage.
import type { Dream } from '../../../shared/api.ts';
import { LIMITS } from '../../../shared/dream.ts';
import { $, $$, esc, toast } from '../dom.ts';
import { h, tx } from '../lang.ts';
import { closeReactions, reacting, showReactions, type Reactions } from '../reactions.ts';
import type { Place } from '../store.ts';
import { onScreen, said as line } from '../talk.ts';
import { keepTyped, typedOn } from './extras.ts';
import { attempt, holder, isOpen, ring, whoNow } from './open.ts';
import type { Talk, Voice } from './vault.ts';

/** How long a click may take to come once the finger is up: Safari tells it after, on a phone or a tablet. */
const CLICK = 400;
/** After this, a press is over even if nothing said so. */
const LONG = 5000;
/** What is pressed in the discussion, until its click has been told; null otherwise. */
let press: { over: Promise<void>; end: () => void } | null = null;
/** Whether something of the discussion is being pressed: the page is not drawn again under it. */
export const pressing = (): boolean => !!press;
/** This discussion on the page, and the reactions to its dream: a readable dream's have the same places in it, and are not held back. */
let here: (HTMLElement | null)[] = [];
addEventListener(
  'pointerdown',
  e => {
    // A message too: held, it opens the row of reactions. Another button of the mouse, or ctrl-click on a Mac, opens a menu: it may
    // never be told that it is up.
    const on = (e.target as Element).closest?.('button, .said');
    if (e.button || e.ctrlKey || !on || !here.some(x => x?.contains(on))) return;
    press?.end();
    let told = (): void => {};
    const mine = {
      over: new Promise<void>(r => {
        told = r;
      }),
      end: (): void => {
        if (press === mine) press = null;
        told();
      },
    };
    press = mine;
    setTimeout(mine.end, LONG);
  },
  true,
);
/** After `ms`, and after what is pressed is told. */
const letGo = (ms: number): void => {
  const was = press;
  if (was) setTimeout(was.end, ms);
};
for (const what of ['pointerup', 'pointercancel']) addEventListener(what, () => letGo(CLICK), true);
// A long touch opens a menu too, and no click follows.
for (const what of ['click', 'contextmenu']) addEventListener(what, () => letGo(0), true);

/** Nothing being typed: the words, whom they were begun for, and after which message they were sent without an answer. */
const NOTHING = { talk: '', talkTo: '', talkTried: '' };

export function bindLockedTalk(p: Place, d: Dream): void {
  const host = $('#talk'),
    onDream = $('#reactions'),
    g = holder(d.id),
    own = p.kind === 'mine',
    // « See as… » shows what that person reads, and nothing is done there.
    only = p.kind === 'as';
  if (!host || !g) return;
  here = [host, onDream];
  let shown = '';
  /** Who was said to read what is in the field now, when it was begun; kept with it. */
  let begun = '';
  /** The other person: whom it is open to, or for them its owner. Never a name read under another data key: « ? » meanwhile. */
  const them = (): string => whoNow(g) || '?',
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
    // What is pressed stays where it is, or its click would go to nothing; and what a row of reactions is open on.
    const held = press?.over ?? reacting();
    if (held) return void held.then(draw);
    const talk = g.talkOf(d.id),
      { messages, mute, shared, closed } = talk,
      any = !!messages.length || !!mute.length,
      write = shared && !closed && !only,
      now = JSON.stringify([talk, them(), g.gen]);
    if (shown === now) return;
    shown = now;
    host.hidden = !any && !write && !(own && shared);
    const back = focused(),
      drawn = document.createElement('div');
    drawn.innerHTML = `<h2>${h('talk.title')}</h2>${messages.length ? `<ul class="talk">${messages.map(message).join('')}</ul>` : ''}${
      mute.length
        ? `<div class="notice mt" role="alert">${h('garden.talkMute', { n: mute.length })}${own ? `<div class="row"><button type="button" class="btn ghost sm" id="talkMute">${h('garden.talkMuteErase')}</button></div>` : ''}</div>`
        : ''
    }${own && !shared ? `<p class="notice mt">${h('garden.talkAlone')}</p>` : closed ? `<p class="soft mt">${h('talk.closed')}</p>` : ''}${
      write
        ? `<form id="say"><p class="hint" id="sayTo" aria-live="polite">${esc(readers())}</p><textarea rows="2" maxlength="${LIMITS.message}" aria-label="${h('talk.new')}" aria-describedby="sayTo" placeholder="${h('talk.new')}" required></textarea><button class="btn ghost">${h('talk.send')}</button></form>`
        : ''
    }${own && shared ? `<p class="mt"><button type="button" class="link" id="talkClose">${h(closed ? 'talk.open' : 'talk.close')}</button></p>` : ''}`;
    const f = $('#say', host),
      next = $('#say', drawn);
    if (f && next) {
      // The field stays the same one, with the keyboard, the word being composed, and where one is in it.
      $('#sayTo', f).textContent = readers();
      for (const x of [...host.childNodes]) if (x !== f) x.remove();
      const all = [...drawn.childNodes],
        at = all.indexOf(next);
      f.before(...all.slice(0, at));
      f.after(...all.slice(at + 1));
    } else host.replaceChildren(...drawn.childNodes);
    react(talk, g.gen);
    bind(talk, g.gen, f && next ? f : null);
    back?.();
  };
  /** Gives the focus back to the same pill or button, drawn anew, or to the button when that pill is gone. */
  const focused = (): (() => void) | null => {
    const on = document.activeElement as HTMLElement | null,
      key = here.some(x => x?.contains(on))
        ? (on!.closest<HTMLElement>('[data-reacts-of]')?.dataset.reactsOf ?? on!.dataset.reactTo)
        : undefined;
    if (key === undefined) return null;
    const who = on!.dataset.who,
      button = `[data-react-to="${CSS.escape(key)}"]`;
    return () => ((who && $(`[data-reacts-of="${CSS.escape(key)}"] [data-who="${who}"]`)) || $(button))?.focus({ preventScroll: true });
  };
  /** The reactions to the dream, which its owner only reads, and those to each message. `gen`: as for bind. */
  function react(talk: Talk, gen: number): void {
    const to = readers(),
      open = talk.shared && !talk.closed && !only,
      of = (on: string, may: boolean): Reactions => {
        const all = new Map(talk.reactions.filter(r => r.on === on).map(r => [r.id, r]));
        return {
          key: on,
          list: [...all.values()].map(r => ({
            id: r.id,
            emoji: r.text,
            mine: r.by === 'me',
            name: r.by === 'before' ? tx('garden.talkBefore') : them(),
          })),
          note: to,
          choose: may ? emoji => choose(on, emoji, gen, to) : undefined,
          drop: ({ id }) => change(null, () => g!.unreact(all.get(id)!)),
          mayDrop: r => !only && (own || r.mine),
        };
      };
    if (onDream) showReactions(onDream, of('', open && !own));
    for (const [i, li] of $$('.said', host!).entries()) {
      const { id, text } = talk.messages[i];
      showReactions($('[data-reacts]', li), { ...of(id, open), button: $('.tools', li), press: { on: li, text } });
    }
  }
  const choose = async (on: string, emoji: string | null, gen: number, to: string): Promise<void> => {
    const mine = (): Voice | undefined => g.talkOf(d.id).reactions.find(r => r.on === on && r.by === 'me');
    if (!emoji) {
      const is = mine();
      return is ? change(null, () => g.unreact(is)) : undefined;
    }
    // As for a message: open to someone else since, or it is not known to whom, nothing is sent, and it is said who would see it.
    const other = (): Error => new Error(g.talkOf(d.id).shared ? `${tx('garden.changed')} ${readers()}` : tx('garden.talkAlone'));
    if (g.gen !== gen || !whoNow(g) || to !== readers())
      return change(null, async () => {
        await read();
        throw other();
      });
    await change(
      null,
      () => g.react(d.id, on, emoji, gen),
      () => mine()?.text === emoji,
      e => (g.gen !== gen ? other() : (e as { code?: string }).code === 'react.gone' ? new Error(tx('react.gone')) : e),
    );
  };
  const read = async (): Promise<void> => {
    try {
      for (let i = 0; i < 3; i++) {
        await g.loadTalk(!only);
        // Accepted a moment ago, or opened to someone else since: their name comes with the rest. And then the key once more.
        if (!g.owner || !g.talkOf(d.id).shared || whoNow(g)) break;
        await ring()?.read();
      }
    } catch (e) {
      // No longer open to me: nothing of it stays on the page. Without an answer, what was read is still good.
      if (![401, 404].includes((e as { status?: number }).status ?? 0)) return draw();
      closeReactions();
      for (const x of [host, onDream]) {
        if (!x) continue;
        x.hidden = true;
        x.innerHTML = '';
      }
      shown = '';
      return;
    }
    draw();
  };
  /**
   * Refused, the discussion may have been closed, or the access have ended: it is read again. `done`: whether that shows that it
   * went through after all, its answer being lost. `why`: what to say of it otherwise, once it is read again.
   */
  const change = (
    b: HTMLButtonElement | null,
    ask: () => Promise<void>,
    done: () => boolean = () => false,
    why: (e: unknown) => unknown = e => e,
  ): Promise<void> =>
    attempt(b, async () => {
      try {
        await ask();
      } catch (e) {
        await g.loadTalk().catch(() => {});
        const is = done();
        await read();
        if (!is) throw why(e);
      }
      draw();
    });
  /** It is for whoever is named now: pressed once more, it goes. */
  const again = (): string => {
    begun = readers();
    if (typedOn(d).talk) keepTyped(d, { talkTo: begun });
    return tx('inplace.waits', { why: begun });
  };
  /** The same, unless nobody else has access any more. */
  const waits = (): string => (g.talkOf(d.id).shared ? again() : tx('garden.talkAlone'));
  /** `gen`: the data key under which whoever reads it was named; `kept`: the form that was there already. */
  function bind(talk: Talk, gen: number, kept: Element | null): void {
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
      const field = $<HTMLTextAreaElement>('textarea', f),
        sent = (): void => {
          // Before the garden may close: what was sent does not come back as something to send.
          keepTyped(d, NOTHING);
          field.value = begun = '';
        };
      const typed = (): void => {
        if (!field.value.trim()) begun = '';
        else if (whoNow(g!)) begun ||= readers();
        const left = typedOn(d);
        if (left.talk && begun && left.talkTo !== begun) keepTyped(d, { talkTo: begun });
      };
      if (!kept) {
        const left = typedOn(d);
        field.value = String(left.talk ?? '');
        begun = String(left.talkTo ?? '');
      }
      // Sent without an answer, and there after all: it is not to be sent again.
      const { talkTried: tried } = typedOn(d);
      if (tried && talk.messages.some(m => m.by === 'me' && m.pos > Number(tried) && m.text === field.value.trim())) sent();
      typed();
      field.oninput = () => {
        typed();
        keepTyped(d, field.value.trim() ? { talk: field.value, talkTo: begun, talkTried: '' } : NOTHING);
      };
      f.onsubmit = e => {
        e.preventDefault();
        const text = field.value.trim();
        if (!text) return;
        // Open to someone else since, or it is not known to whom: it is said, and sent only if asked once more.
        if (g!.gen !== gen || !whoNow(g!) || (begun && begun !== readers())) {
          void read().then(() => {
            if (host!.isConnected && isOpen(g)) toast(waits(), 8000, true);
          });
          return;
        }
        // What would be typed now would not be sent.
        field.readOnly = true;
        const was = new Set(talk.messages.map(m => m.id)),
          there = (): boolean => g!.talkOf(d.id).messages.some(m => m.by === 'me' && m.text === text && !was.has(m.id));
        keepTyped(d, { talk: field.value, talkTo: begun, talkTried: String(talk.last) });
        void change(
          $<HTMLButtonElement>('button', f),
          async () => {
            await g!.say(d.id, text, gen);
            sent();
            if (!there()) await g!.loadTalk().catch(() => {});
          },
          () => {
            if (there()) sent();
            return there();
          },
          // The key changed meanwhile: someone else would read it.
          e => (g!.gen === gen ? e : new Error(waits())),
        ).finally(() => {
          field.readOnly = false;
          if (host!.isConnected) $<HTMLTextAreaElement>('#say textarea', host!)?.focus();
        });
      };
    }
    if (only || !talk.unread) return;
    // Read once its last message is on screen, when one is new, and all the reactions for me that are: there is one mark for both.
    const on = new Set(talk.reactions.filter(r => r.news).map(r => r.on)),
      places = [onDream, ...$$('[data-reacts]', host!)].filter((_, i) => on.has(i ? talk.messages[i - 1].id : '')) as Element[];
    if (last && talk.messages.some(m => m.news)) places.push(last);
    onScreen(places, () => void g!.readTalk(d.id, talk.last).catch(() => {}));
  }
  draw();
  void read();
}
