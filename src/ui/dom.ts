// DOM helpers, toasts and copying.
import { tx } from './lang.ts';

/** The first element matching a selector. The callers expect it to exist; use `?.` where it may not. */
export const $ = <E extends Element = HTMLElement>(s: string, el: ParentNode = document): E => el.querySelector(s) as E;
export const $$ = <E extends Element = HTMLElement>(s: string, el: ParentNode = document): E[] => [...el.querySelectorAll<E>(s)];
/** The value of an input, by selector. */
export const val = (s: string): string => $<HTMLInputElement>(s).value;
/** Escapes text for HTML (element content and quoted attributes). */
export const esc = (s: unknown): string =>
  String(s ?? '').replace(
    /[&<>"']/g,
    c => (({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }) as Record<string, string>)[c],
  );
/** Where every view is drawn. */
export const app = $('#app');

let tt: ReturnType<typeof setTimeout> | undefined;
/** A short message at the bottom of the page; `error`: a refusal, in red; `undo`: a button that takes the change back. */
export const toast = (m: string, ms = 2600, error = false, undo?: () => void): void => {
  const t = $('#toast');
  t.textContent = m;
  if (undo) {
    const b = document.createElement('button');
    b.textContent = tx('common.undo');
    b.onclick = () => {
      t.classList.remove('on');
      undo();
    };
    t.append(b);
  }
  t.classList.add('on');
  t.classList.toggle('bad', error);
  clearTimeout(tt);
  tt = setTimeout(() => t.classList.remove('on'), undo ? 8000 : ms);
};
export const oops = (e: unknown): void => toast((e as Error).message, 6000, true);
/** A refusal, said where it is seen: in the dialog an element is in, which covers the page's messages, or else as a toast. */
export function warn(el: Element, why: string): void {
  const g = el.closest('dialog');
  if (!g) {
    oops(new Error(why));
    return;
  }
  $('[data-said]', g)?.remove();
  $('form', g).lastElementChild!.insertAdjacentHTML('beforebegin', '<p class="err" role="alert" data-said></p>');
  $('[data-said]', g).textContent = why;
}
/** Runs something once per tap: its button is off until it is over; a refusal is shown. */
export async function busy(b: HTMLButtonElement | null | undefined, fn: () => Promise<void>): Promise<void> {
  if (b?.disabled) return;
  if (b) b.disabled = true;
  try {
    await fn();
  } catch (e) {
    oops(e);
  } finally {
    if (b) b.disabled = false;
  }
}
/** `said`: what the page says once it is done. */
export async function copy(text: string, said = tx('common.linkCopied')): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(said);
  } catch {
    prompt?.(tx('common.copyThis'), text);
  }
}
