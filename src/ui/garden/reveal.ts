// « Show what I type », in every form with a secret: one box for all the secret fields of its own form. They hide again once
// the form is sent, when the garden closes, and as soon as the page is out of sight.
import { $$ } from '../dom.ts';
import { h } from '../lang.ts';
import { onClose } from './open.ts';

/** On the fields it shows: `passField` puts it. */
export const SECRET = 'data-secret';
export const revealBox = (): string =>
  `<label class="chk"><input type="checkbox" data-reveal autocomplete="off"><span>${h('garden.reveal')}</span></label>`;

function show(form: ParentNode, on: boolean): void {
  for (const i of $$<HTMLInputElement>(`[${SECRET}]`, form)) {
    const type = on ? 'text' : 'password';
    if (i.type === type) continue;
    const { selectionStart: from, selectionEnd: to } = i;
    i.type = type;
    // Only where one is typing: elsewhere, Safari would take the focus there.
    if (document.activeElement === i) i.setSelectionRange(from, to);
  }
}
const hide = (from: ParentNode): void => {
  for (const b of $$<HTMLInputElement>('[data-reveal]', from)) b.checked = false;
  show(from, false);
};

/** Where one was typing when the box was touched, which takes the focus: it goes back there, and the keyboard of a phone stays. */
let typing: { field: HTMLInputElement; from: number | null; to: number | null } | null = null;
document.addEventListener('mousedown', e => {
  const box = (e.target as Element).closest('label')?.querySelector<HTMLInputElement>('[data-reveal]'),
    field = document.activeElement as HTMLInputElement | null;
  typing =
    box && field?.matches(`[${SECRET}]`) && field.form === box.form ? { field, from: field.selectionStart, to: field.selectionEnd } : null;
});
document.addEventListener('change', e => {
  const b = e.target as HTMLInputElement;
  if (!b.matches('[data-reveal]')) return;
  show(b.form!, b.checked);
  if (!typing) return;
  typing.field.focus({ preventScroll: true });
  typing.field.setSelectionRange(typing.from, typing.to);
  typing = null;
});
document.addEventListener('submit', e => hide(e.target as HTMLFormElement), true);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hide(document);
});
addEventListener('pagehide', () => hide(document));
onClose(() => hide(document));
