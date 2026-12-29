// Categories: the menu that chooses one, with « New category… », and the list in the settings that names them, puts them in
// order, hides the app's and removes one's own. Removing never loses a dream: those it holds go where one says first.
import type { CategoryView, ListView, Ok } from '../../shared/api.ts';
import { DRAWINGS, isCategory, LIMITS, type Drawing } from '../../shared/dream.ts';
import { $, $$, busy, esc, oops, toast, val, warn } from './dom.ts';
import { api } from './api.ts';
import { h, tx } from './lang.ts';
import { drawing } from './scenes.ts';
import { forgetList, load, MINE } from './store.ts';
import { appName, nameIn } from './words.ts';

const NEW = '+';
const option = (id: string, name: string, on = false): string => `<option value="${esc(id)}" ${on ? 'selected' : ''}>${esc(name)}</option>`;
const options = (list: ListView, chosen: string): string =>
  list.categories.map(c => option(c.id, nameIn(list, c.id), c.id === chosen)).join('');
/** A menu's options: every category of mine, those hidden included, then « New category… » (see bindNew). */
export const categoryOptions = (list: ListView, chosen: string): string => options(list, chosen) + option(NEW, tx('cat.new'));
/** « New category… » asks for it, then chooses it; left without one, the menu goes back to what it said. */
export function bindNew(menu: HTMLSelectElement, list: ListView): void {
  let was = menu.value;
  const back = (id: string): void => {
    menu.value = id;
    for (const e of ['input', 'change']) menu.dispatchEvent(new Event(e, { bubbles: true }));
  };
  menu.addEventListener('change', () => {
    if (menu.value !== NEW) {
      was = menu.value;
      return;
    }
    // Back at once, for whoever keeps what the form says.
    back(was);
    ask(null, list, c => {
      // Every menu of the page offers it.
      if (!list.categories.some(x => x.id === c.id)) list.categories.push(c);
      for (const o of $$<HTMLOptionElement>(`option[value="${NEW}"]`)) o.insertAdjacentHTML('beforebegin', option(c.id, c.name!));
      back(c.id);
    });
  });
}

const sending = (g: HTMLDialogElement, b: HTMLButtonElement, fn: () => Promise<void>): Promise<void> =>
  busy(b, async () => {
    try {
      await fn();
    } catch (e) {
      if (!g.isConnected) throw e;
      warn(g, (e as Error).message);
    }
  });
/** A form in a dialog, closed by « Cancel », Escape or another page; `save` closes it when it worked. */
function dialog(html: string, save: (g: HTMLDialogElement) => Promise<void>): HTMLDialogElement {
  const g = document.createElement('dialog'),
    close = (): void => g.close();
  g.innerHTML = `<form>${html}</form>`;
  document.body.append(g);
  addEventListener('hashchange', close);
  g.onclose = () => {
    removeEventListener('hashchange', close);
    g.remove();
  };
  $('[data-no]', g).onclick = close;
  $<HTMLFormElement>('form', g).onsubmit = e => {
    e.preventDefault();
    void sending(g, $<HTMLButtonElement>('.btn:not([type=button])', g), () => save(g));
  };
  g.showModal();
  return g;
}
const cancel = (): string => `<button type="button" class="btn ghost" data-no>${h('common.cancel')}</button>`;

/** Asks for a category's name, and its drawing when it is one of mine: a new one (null), or a change. */
function ask(c: CategoryView | null, list: ListView, done: (c: CategoryView) => void): void {
  const app = c && isCategory(c.id) ? appName(c.id) : null,
    title = c ? h(app ? 'cat.renameOf' : 'cat.editOf', { name: nameIn(list, c.id) }) : h('cat.add');
  const save = async (g: HTMLDialogElement, name: string): Promise<void> => {
    const b = { name, drawing: app ? undefined : ($<HTMLInputElement>('[name=drawing]:checked', g).value as Drawing) };
    const made = c ?? (await api<CategoryView>('POST', '/categories', b));
    if (c) await api<Ok>('PUT', '/categories/' + encodeURIComponent(c.id), b);
    g.close();
    done(made);
  };
  const g = dialog(
    `<h2>${title}</h2>${app ? `<p class="hint">${h('cat.original', { name: app })}</p>` : ''}
  <label class="f" for="catName">${h('cat.name')}</label><input type="text" id="catName" required maxlength="${LIMITS.category}" value="${esc(c ? nameIn(list, c.id) : '')}">
  ${
    app
      ? ''
      : `<fieldset class="plain"><legend>${h('cat.drawing')}</legend><div class="drawings">${DRAWINGS.map(
          (k, i) =>
            `<label><input type="radio" name="drawing" value="${k}" aria-label="${h('cat.drawingN', { n: i + 1 })}" ${k === (c?.drawing ?? DRAWINGS[0]) ? 'checked' : ''}><img src="${esc(drawing(k))}" alt="" decoding="async"></label>`,
        ).join('')}</div></fieldset>`
  }
  <div class="row mt"><button class="btn">${h(c ? 'common.save' : 'cat.make')}</button>${cancel()}${app && c?.name ? `<button type="button" class="chip" data-reset>${h('cat.reset')}</button>` : ''}</div>`,
    // The app's own name, typed again, is the app's own name: translated.
    d => save(d, app && val('#catName').trim() === app ? '' : val('#catName')),
  );
  $('[name=drawing]:checked', g)?.scrollIntoView({ block: 'nearest' });
  const reset = $<HTMLButtonElement>('[data-reset]', g);
  if (reset) reset.onclick = () => sending(g, reset, () => save(g, ''));
}

function askRemove(c: CategoryView, list: ListView, done: () => void): void {
  const remove = async (to?: string): Promise<void> => {
    await api('POST', `/categories/${encodeURIComponent(c.id)}/remove`, { to });
    done();
  };
  const name = nameIn(list, c.id);
  dialog(
    `<h2>${h('cat.removeOf', { name })}</h2>${
      c.count
        ? `<p>${h('cat.moveHint', { n: c.count })}</p><label class="f" for="catTo">${h('cat.moveTo')}</label><select id="catTo" required><option value=""></option>${options({ ...list, categories: list.categories.filter(x => x.id !== c.id) }, '')}</select>`
        : `<p>${h('cat.emptyAsk')}</p>`
    }<div class="row mt"><button class="btn">${h(c.count ? 'cat.moveAndRemove' : 'form.delete')}</button>${cancel()}</div>`,
    async g => {
      await remove(c.count ? val('#catTo') : undefined);
      g.close();
    },
  );
}

/** The categories in the settings. Every button is for a finger as well as the keyboard. */
export function manageCategories(host: HTMLElement, first: ListView): void {
  let list = first,
    saving: Promise<void> = Promise.resolve();
  const mine = (): CategoryView[] => list.categories.filter(c => !isCategory(c.id));
  /** Sends a change after the one before; refused, the page says so and shows what is saved. */
  const send = (b: object): void => {
    saving = saving
      .then(async () => {
        await api('PUT', '/list', b);
        forgetList();
      })
      .catch(async e => {
        oops(e);
        await reload().catch(() => {});
      });
  };
  const reload = async (focus = ''): Promise<void> => {
    forgetList();
    list = await load(MINE);
    draw(focus);
  };
  /** Once what was sent is saved, before this or while the list was read, or it would show what was there before. */
  const again = async (focus = ''): Promise<void> => {
    let read: ListView, sent: Promise<void>;
    do {
      sent = saving;
      await sent;
      forgetList();
      read = await load(MINE);
    } while (sent !== saving);
    list = read;
    draw(focus);
  };
  const button = (what: string, c: CategoryView, label: string, says: string, off = false): string =>
    `<button type="button" class="${label.length > 1 ? 'chip' : 'x'}" data-do="${what}" data-id="${esc(c.id)}" aria-label="${esc(says)}" ${off ? 'disabled' : ''}>${esc(label)}</button>`;
  function draw(focus = ''): void {
    const { hidden } = list.own!,
      last = list.categories.length - 1,
      full = mine().length >= LIMITS.categories;
    host.innerHTML = `<h2>${h('settings.categories')}</h2><p class="soft">${h('cat.hint')}</p><ol class="cats">${list.categories
      .map((c, i) => {
        const name = nameIn(list, c.id),
          app = isCategory(c.id);
        return `<li>${
          isCategory(c.id)
            ? `<label class="chk"><input type="checkbox" data-c="${c.id}" ${hidden.includes(c.id) ? '' : 'checked'}><span>${esc(name)}${c.name ? `<small>${h('cat.original', { name: appName(c.id) })}</small>` : ''}</span></label>`
            : `<span class="own"><img src="${esc(drawing(c.drawing!))}" alt="" decoding="async"><b>${esc(name)}</b></span>`
        }<div class="row">${button('up', c, '↑', tx('cat.up', { name }), !i)}${button('down', c, '↓', tx('cat.down', { name }), i === last)}${button('edit', c, tx(app ? 'cat.rename' : 'dream.edit'), tx(app ? 'cat.renameOf' : 'cat.editOf', { name }))}${app ? '' : button('remove', c, '×', tx('cat.removeOf', { name }))}</div></li>`;
      })
      .join(
        '',
      )}</ol><button type="button" class="btn ghost" id="newCat" ${full ? 'disabled' : ''}>${h('cat.add')}</button>${full ? `<p class="hint">${h('cat.full', { max: LIMITS.categories })}</p>` : ''}`;
    for (const x of $$<HTMLInputElement>('[data-c]', host))
      x.onchange = () => {
        list.own!.hidden = $$<HTMLInputElement>('[data-c]:not(:checked)', host).map(y => y.dataset.c as (typeof hidden)[number]);
        send({ hidden: list.own!.hidden });
      };
    for (const b of $$<HTMLButtonElement>('[data-do]', host)) b.onclick = () => act(b.dataset.do!, b.dataset.id!);
    $('#newCat', host).onclick = () => ask(null, list, c => void again(at('edit', c.id)).catch(oops));
    if (focus)
      $$<HTMLButtonElement>(focus, host)
        .find(b => !b.disabled)
        ?.focus();
  }
  const at = (what: string, id: string): string => `[data-do="${what}"][data-id="${CSS.escape(id)}"]`;
  function act(what: string, id: string): void {
    const i = list.categories.findIndex(c => c.id === id),
      c = list.categories[i];
    if (what === 'edit') ask(c, list, () => void again(at('edit', id)).catch(oops));
    else if (what === 'remove')
      askRemove(c, list, () => {
        toast(tx('cat.removed'));
        void again('#newCat').catch(oops);
      });
    else {
      const to = i + (what === 'up' ? -1 : 1);
      // On screen at once; the focus follows, on the other arrow once at the end.
      list.categories.splice(to, 0, ...list.categories.splice(i, 1));
      draw(at(what, id));
      if (document.activeElement === document.body)
        $$<HTMLButtonElement>(`[data-id="${CSS.escape(id)}"]`, host)
          .find(b => !b.disabled)
          ?.focus();
      send({ order: list.categories.map(x => x.id) });
    }
  }
  draw();
}
