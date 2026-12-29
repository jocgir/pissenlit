// What the garden's category has that the others do not: the way to manage it, what is wrong with it, and the forms that were
// not saved. And the gardens opened to me, among the lists shared with me.
import type { Dream } from '../../../shared/api.ts';
import { GARDEN_ID } from '../../../shared/dream.ts';
import { $, $$, esc } from '../dom.ts';
import type { Draft } from '../drafts.ts';
import { h, tx } from '../lang.ts';
import { redraw } from '../nav.ts';
import { href } from '../store.ts';
import { delay, delayKnown, setDelay } from './lock.ts';
import { attempt, draftOf, dropSecret, garden, keepSecret, mine, pending, resume } from './open.ts';
import { inGarden } from './source.ts';
import { readGardens } from './vault.ts';
import { wire } from './wire.ts';

/** The dream as it was when « let it fly » was asked. */
export const typedBase = (d: Dream): Dream | undefined => (inGarden(d) ? draftOf('page:' + d.id)?.base : undefined);
/** What is being typed on the page of a dream of the garden: the garden may close by itself, and gives it back (open.ts). */
export function keepTyped(d: Dream, fields: Draft, files?: Blob[], base?: Dream | null): void {
  if (!inGarden(d) || !mine()) return;
  const key = 'page:' + d.id,
    was = draftOf(key),
    all = { ...was?.fields, ...fields },
    kept = files ?? was?.files ?? [],
    begun = base === undefined ? was?.base : base;
  if (kept.length || Object.values(all).some(Boolean)) keepSecret(key, { fields: all, files: kept, ...(begun ? { base: begun } : {}) });
  else dropSecret(key);
}
export const typedOn = (d: Dream): Draft => (inGarden(d) && draftOf('page:' + d.id)?.fields) || {};
export const typedFiles = (d: Dream): Blob[] => (inGarden(d) && draftOf('page:' + d.id)?.files) || [];

export const gardenLinks = (): string => {
  const g = garden()!.g;
  return `<a class="btn ghost" href="#garden${g.owner ? '' : '=' + g.id}">${h('garden.manage')}</a>`;
};

export function gardenNotes(host: HTMLElement): void {
  const { g } = garden()!,
    { lost, index, older } = g.wrong,
    button = (id: string, label: string): string =>
      g.owner && !index ? `<div class="row"><button type="button" class="btn ghost sm" id="${id}">${label}</button></div>` : '';
  const bad = [
    index && h('garden.indexBad'),
    lost.length && h('garden.lost', { n: lost.length }) + (older ? '' : button('gForget', h('garden.forget'))),
    older && h('garden.older') + button('gOlder', h('garden.olderAccept')),
  ].filter(Boolean);
  const drafts = mine() ? pending() : [];
  host.innerHTML = `${
    delayKnown()
      ? ''
      : `<div class="notice mt" id="gTold">${h('garden.delayTold', { n: delay() })}<div class="row"><button type="button" class="btn sm" data-told>${h('garden.delayFine')}</button><a class="btn ghost sm" href="#garden${g.owner ? '' : '=' + g.id}">${h('garden.delayOther')}</a></div></div>`
  }${bad.map(t => `<div class="notice mt" role="alert">${t}</div>`).join('')}${drafts
    .map(
      k =>
        `<div class="notice mt">${h('garden.draft')} <b>${esc(draftOf(k)!.fields.title)}</b><div class="row"><button type="button" class="btn sm" data-resume="${esc(k)}">${h('garden.draftResume')}</button><button type="button" class="btn ghost sm" data-throw="${esc(k)}">${h('garden.draftDrop')}</button></div></div>`,
    )
    .join('')}`;
  // Told once on each device: the time was shorter before it could be chosen.
  const told = $('[data-told]', host);
  if (told)
    told.onclick = () => {
      setDelay(delay());
      $('#gTold', host).remove();
    };
  for (const b of $$('[data-resume]', host))
    b.onclick = () => {
      const [key] = b.dataset.resume!.split('~');
      resume(b.dataset.resume!);
      location.hash = key === 'new' ? 'new&c=' + GARDEN_ID : 'edit=' + encodeURIComponent(key);
    };
  for (const b of $$('[data-throw]', host))
    b.onclick = () => {
      if (!confirm(tx('garden.draftDropAsk'))) return;
      dropSecret(b.dataset.throw!);
      gardenNotes(host);
    };
  const forget = $<HTMLButtonElement>('#gForget', host),
    accept = $('#gOlder', host);
  if (forget)
    forget.onclick = () => {
      if (!confirm(tx('garden.forgetAsk', { n: lost.length }))) return;
      void attempt(forget, async () => {
        await g.forget();
        if (host.isConnected) await redraw();
      });
    };
  if (accept)
    accept.onclick = () => {
      if (!confirm(tx('garden.olderAsk'))) return;
      g.acceptOlder();
      void redraw();
    };
}

/** The gardens opened to me, as lines of « Shared with me ». Without an answer, that page does without them. */
export async function guestGardens(): Promise<string[]> {
  const { others } = await readGardens(wire).catch(() => ({ others: [] }));
  return others.map(
    o =>
      `<li><a href="${href({ kind: 'garden', id: o.id })}"><b>${h('garden.of', { name: o.name })}</b><small>${h(o.pass ? 'garden.locked' : 'garden.invitation')}</small></a></li>`,
  );
}
