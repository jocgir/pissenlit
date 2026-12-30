// The same thing of a dream of the garden changed on two devices: both are there to read, and nothing goes away unasked.
import type { Dream, DreamInput } from '../../../shared/api.ts';
import { isLocked, memories } from '../../../shared/dream.ts';
import { $, $$, busy, esc, toast, warn } from '../dom.ts';
import { h, tx } from '../lang.ts';
import { update } from '../store.ts';
import { dueOf, sinceOf } from '../words.ts';
import { newId } from './crypto.ts';
import { saveCopy } from './source.ts';

/** `base`: the dream as it was when the form was begun; `b`: what the form changes; `theirs`: as it is now, null once deleted. */
export function askConflict(
  base: Dream,
  b: DreamInput,
  theirs: Dream | null,
  saved: (d: Dream, said?: string) => void | Promise<void>,
): void {
  const d = document.createElement('dialog'),
    { category, ...fields } = b,
    copy = newId(),
    leaves = !!category && !isLocked(category),
    // Another time is now in the place of the one it speaks of: it would write over that one's words.
    over = !!theirs && (theirs.first === base.first || ![b.doneOn, b.thanks, b.memory].some(x => x !== undefined)),
    small = theirs
      ? [tx(`status.${theirs.status}`), ...dueOf(theirs), sinceOf(theirs), theirs.own?.odds && tx(`odds.${theirs.own.odds}`)]
          .filter(Boolean)
          .join(' · ')
      : '',
    text = theirs ? [theirs.why, theirs.url, ...theirs.times.map(t => t.memory)].filter(Boolean).join('\n\n') : '';
  d.innerHTML = `<form><h2>${h('garden.conflict')}</h2><p class="mt">${h(theirs ? 'garden.conflictHint' : 'garden.conflictGone')}</p>${
    theirs
      ? `<div class="card mt"><b>${esc(theirs.title)}</b><p class="soft">${esc(small)}</p>${text ? `<p class="text mt">${esc(text)}</p>` : ''}<p class="soft">${h('garden.photoCount', { n: theirs.photos.length + memories(theirs).length })}</p></div>`
      : ''
  }<div class="row mt"><button type="button" class="btn" data-both>${h(theirs ? 'garden.keepBoth' : 'garden.keepMine')}</button>${over ? `<button type="button" class="btn ghost" data-over>${h('garden.overwrite')}</button>` : ''}<button type="button" class="btn ghost" data-no>${h('common.cancel')}</button></div></form>`;
  document.body.append(d);
  const leave = (): void => d.close();
  addEventListener('hashchange', leave);
  d.onclose = () => {
    removeEventListener('hashchange', leave);
    d.remove();
  };
  const send = (what: string, fn: () => Promise<void>): void => {
    const button = $<HTMLButtonElement>(what, d);
    if (button)
      button.onclick = () =>
        busy(button, async () => {
          // What it sends is the form, which waits, even once the dialog is closed (Escape).
          const forms = $$<HTMLFormElement>('#dreamForm, dialog form').filter(f => !d.contains(f));
          for (const f of forms) f.inert = true;
          try {
            await fn();
            d.close();
          } catch (e) {
            if (!d.isConnected) throw e;
            warn(d.firstElementChild!, (e as Error).message);
          } finally {
            for (const f of forms) f.inert = false;
          }
        });
  };
  $('[data-no]', d).onclick = leave;
  send('[data-both]', async () => {
    const { dream, missing } = await saveCopy(base, fields, copy);
    const done = saved(dream);
    d.close();
    toast(missing ? tx('garden.photosGone', { n: missing }) : tx('garden.saved'), missing ? 6000 : 2600);
    await done;
  });
  send('[data-over]', async () => {
    const done = saved(await update(base.id, b), tx(leaves ? 'garden.movedOut' : 'garden.saved'));
    d.close();
    await done;
  });
  d.showModal();
}
