// Categories: the menu that chooses one, with « New category… », and the list in the settings that names them, puts them in
// order, hides the app's and removes one's own. Removing never loses a dream: those it holds go where one says first. The
// locked ones are among them, their names encrypted with them (garden/source.ts), and any one can become one (convert.ts).
import type { CategoryView, ListView, Ok } from '../../shared/api.ts';
import { DRAWINGS, isCategory, isLocked, LIMITS, type Drawing } from '../../shared/dream.ts';
import { $, $$, busy, esc, oops, toast, val, warn } from './dom.ts';
import { api } from './api.ts';
import { addLocked, lockCategory, unlockCategory } from './garden/convert.ts';
import { askDoor, startWith } from './garden/door.ts';
import { catOf, ofCat, ring } from './garden/open.ts';
import { describe, saveOrder, withGarden } from './garden/source.ts';
import { h, tx } from './lang.ts';
import { free, moves, orderable, orderHint } from './order.ts';
import { drawing, LOCK } from './scenes.ts';
import { forgetList, load, MINE } from './store.ts';
import { appName, nameIn } from './words.ts';

export const NEW = '+';
const option = (id: string, name: string, on = false): string =>
  `<option value="${esc(id)}" ${on ? 'selected' : ''} ${isLocked(id) ? 'data-garden-name' : ''}>${esc(name)}</option>`;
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
    ask(
      null,
      list,
      c => {
        // Every menu of the page offers it.
        if (!list.categories.some(x => x.id === c.id)) list.categories.push(c);
        // The one kept does not have it.
        forgetList();
        for (const o of $$<HTMLOptionElement>(`option[value="${NEW}"]`)) o.insertAdjacentHTML('beforebegin', option(c.id, c.name!));
        back(c.id);
      },
      true,
    );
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

/** Asks for a category's name, and its drawing when it is one of mine: a new one (null), locked or not, or a change. */
function ask(c: CategoryView | null, list: ListView, done: (c: CategoryView) => void, form = false): void {
  const locked = isLocked(c?.id),
    app = c && isCategory(c.id) ? appName(c.id) : null,
    title = c ? h(app ? 'cat.renameOf' : 'cat.editOf', { name: nameIn(list, c.id) }) : h('cat.add');
  const save = async (g: HTMLDialogElement, name: string): Promise<void> => {
    const b = { name, drawing: app ? undefined : ($<HTMLInputElement>('[name=drawing]:checked', g).value as Drawing) };
    if (c && locked) {
      await describe(c.id, name, b.drawing!);
      g.close();
      done(c);
      return;
    }
    if ($<HTMLInputElement>('#catLock', g)?.checked) {
      // Without a garden yet, it is made with this one.
      if (!list.own?.garden) {
        g.close();
        startWith({ name, drawing: b.drawing });
        return;
      }
      if (!(await askDoor())) return;
      const one = await addLocked({ name, drawing: b.drawing });
      g.close();
      done({ id: catOf(one), name, drawing: b.drawing!, count: 0 });
      return;
    }
    const made = c ?? (await api<CategoryView>('POST', '/categories', b));
    if (c) await api<Ok>('PUT', '/categories/' + encodeURIComponent(c.id), b);
    g.close();
    done(made);
  };
  const g = dialog(
    `<h2>${title}</h2>${app ? `<p class="hint">${h('cat.original', { name: app })}</p>` : ''}${locked ? `<p class="hint">${h('cat.gardenName')}</p>` : ''}
  <label class="f" for="catName">${h('cat.name')}</label><input type="text" id="catName" autocomplete="off" required maxlength="${LIMITS.category}" value="${esc(c ? nameIn(list, c.id) : '')}">
  ${
    app
      ? ''
      : `<fieldset class="plain"><legend>${h('cat.drawing')}</legend><div class="drawings">${DRAWINGS.map(
          (k, i) =>
            `<label><input type="radio" name="drawing" value="${k}" aria-label="${h('cat.drawingN', { n: i + 1 })}" ${k === (c?.drawing ?? DRAWINGS[0]) ? 'checked' : ''}><img src="${esc(drawing(k))}" alt="" decoding="async"></label>`,
        ).join('')}</div></fieldset>`
  }
  ${!c && (list.own?.garden || !form) ? `<label class="chk"><input type="checkbox" id="catLock"><span>${h('cat.lockNew')}<small>${h('cat.lockNewHint')}</small></span></label>` : ''}
  <div class="row mt"><button class="btn">${h(c ? 'common.save' : 'cat.make')}</button>${cancel()}${app && c?.name && c.name !== app ? `<button type="button" class="chip" data-reset>${h('cat.reset')}</button>` : ''}${c ? `<button type="button" class="chip" data-lock>${h(locked ? 'cat.unlockGo' : 'cat.lockGo')}</button>` : ''}</div>`,
    // The app's own name, typed again, is the app's own name: translated.
    d => save(d, app && val('#catName').trim() === app ? '' : val('#catName')),
  );
  $('[name=drawing]:checked', g)?.scrollIntoView({ block: 'nearest' });
  const lock = $('[data-lock]', g);
  if (lock && c)
    lock.onclick = () => {
      g.close();
      const one = ofCat(c.id);
      if (!locked) void lockCategory(c, list).catch(oops);
      else if (one) void unlockCategory(one).catch(oops);
    };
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
        ? `<p>${h('cat.moveHint', { n: c.count })}</p><label class="f" for="catTo">${h('cat.moveTo')}</label><select id="catTo" required><option value=""></option>${options({ ...list, categories: list.categories.filter(x => x.id !== c.id && !isLocked(x.id)) }, '')}</select>`
        : `<p>${h('cat.emptyAsk')}</p>`
    }<div class="row mt"><button class="btn">${h(c.count ? 'cat.moveAndRemove' : 'form.delete')}</button>${cancel()}</div>`,
    async g => {
      await remove(c.count ? val('#catTo') : undefined);
      g.close();
    },
  );
}

/** Says that a line can be picked up; the whole line can. */
const GRIP =
  '<svg class="grip" viewBox="0 0 10 16" aria-hidden="true"><path d="M2 2h.01M8 2h.01M2 8h.01M8 8h.01M2 14h.01M8 14h.01" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>';
/** The categories in the settings, put in order by drag and drop (order.ts). */
export function manageCategories(host: HTMLElement, first: ListView): void {
  let list = first,
    saving: Promise<void> = Promise.resolve(),
    /** The orders asked for, and the last one saved. */
    asked = 0,
    kept: string[] = [];
  const mine = (): CategoryView[] => list.categories.filter(c => !isCategory(c.id) && !isLocked(c.id));
  const read = async (): Promise<ListView> => withGarden(await load(MINE), true);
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
  /** Saves the order on screen; refused, the one before comes back, even without a connection. */
  const sendOrder = (): void => {
    const n = ++asked,
      ids = list.categories.map(c => c.id);
    saving = saving.then(async () => {
      // A later one says it all.
      if (n !== asked) return;
      try {
        await saveOrder(ids);
        kept = ids;
        forgetList();
      } catch (e) {
        await free();
        if (n !== asked) return;
        oops(e);
        const rank = (c: CategoryView): number => (kept.includes(c.id) ? kept.indexOf(c.id) : kept.length);
        list.categories.sort((x, y) => rank(x) - rank(y));
        draw();
        await reload().catch(() => {});
      }
    });
  };
  const reload = async (focus = ''): Promise<void> => {
    forgetList();
    const n = asked,
      now = await read();
    await free();
    // Put in another order meanwhile: that one is being saved, and stays on screen.
    if (n !== asked) return;
    list = now;
    kept = list.categories.map(c => c.id);
    draw(focus);
  };
  /** Once what was sent is saved, before this or while the list was read, or it would show what was there before. */
  const again = async (focus = ''): Promise<void> => {
    let now: ListView, sent: Promise<void>;
    do {
      sent = saving;
      await sent;
      forgetList();
      now = await read();
      await free();
    } while (sent !== saving);
    list = now;
    kept = list.categories.map(c => c.id);
    draw(focus);
  };
  const button = (what: string, c: CategoryView, label: string, says: string): string =>
    `<button type="button" class="${label.length > 1 ? 'chip' : 'x'}" data-do="${what}" data-id="${esc(c.id)}" aria-label="${esc(says)}">${esc(label)}</button>`;
  function draw(focus = ''): void {
    // Their names are on the page, and go when they close.
    if (list.categories.some(c => isLocked(c.id) && !c.locked)) host.closest('main')?.setAttribute('data-garden', '');
    const { hidden, garden } = list.own!,
      last = list.categories.length - 1,
      full = mine().length >= LIMITS.categories;
    host.innerHTML = `<h2>${h('settings.categories')}</h2><p class="soft">${h('cat.hint')}</p><p class="hint">${orderHint()}</p><ol class="cats" data-order>${list.categories
      .map((c, i) => {
        const name = nameIn(list, c.id),
          app = isCategory(c.id),
          locked = isLocked(c.id);
        return `<li data-id="${esc(c.id)}">${GRIP}${
          isCategory(c.id)
            ? `<label class="chk"><input type="checkbox" data-c="${c.id}" ${hidden.includes(c.id) ? '' : 'checked'}><span>${esc(name)}${c.name ? `<small>${h('cat.original', { name: appName(c.id) })}</small>` : ''}</span></label>`
            : `<span class="own"><img src="${esc(drawing(c.drawing!))}" alt="" decoding="async" draggable="false"><b>${locked ? LOCK : ''}${esc(name)}</b></span>`
        }${moves([
          { what: 'up', id: c.id, label: '↑', says: tx('cat.up', { name }), off: !i },
          { what: 'down', id: c.id, label: '↓', says: tx('cat.down', { name }), off: i === last },
        ])}<div class="row">${button('edit', c, tx(app ? 'cat.rename' : 'dream.edit'), tx(app ? 'cat.renameOf' : 'cat.editOf', { name }))}${app || locked ? '' : button('remove', c, '×', tx('cat.removeOf', { name }))}</div></li>`;
      })
      .join(
        '',
      )}</ol><button type="button" class="btn ghost" id="newCat" ${full ? 'disabled' : ''}>${h('cat.add')}</button>${full ? `<p class="hint">${h('cat.full', { max: LIMITS.categories })}</p>` : ''}${garden ? `<label class="chk mt"><input type="checkbox" id="showGarden" ${garden.hidden ? '' : 'checked'}><span>${h('garden.showTile')}<small>${h('cat.gardenHint')}</small></span></label>` : ''}`;
    for (const x of $$<HTMLInputElement>('[data-c]', host))
      x.onchange = () => {
        list.own!.hidden = $$<HTMLInputElement>('[data-c]:not(:checked)', host).map(y => y.dataset.c as (typeof hidden)[number]);
        send({ hidden: list.own!.hidden });
      };
    const shows = $<HTMLInputElement>('#showGarden', host);
    if (shows)
      shows.onchange = () => {
        garden!.hidden = !shows.checked;
        send({ hideGarden: garden!.hidden });
      };
    for (const b of $$<HTMLButtonElement>('[data-do]', host)) b.onclick = () => act(b.dataset.do!, b.dataset.id!);
    orderable($('.cats', host), ({ was, at: to }) => {
      list.categories.splice(to, 0, ...list.categories.splice(was, 1));
      // It is already in its place: only the ends change.
      $$('.cats > li', host).forEach((li, i) => {
        $<HTMLButtonElement>('[data-do="up"]', li).disabled = !i;
        $<HTMLButtonElement>('[data-do="down"]', li).disabled = i === last;
      });
      sendOrder();
    });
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
    if (what === 'edit' && c.locked)
      // Its name is behind its door.
      void askDoor()
        .then(async open => {
          if (!open) return;
          await again();
          const all = ring()?.all ?? [];
          if (all.length === 1) act(what, catOf(all[0]));
        })
        .catch(oops);
    else if (what === 'edit') ask(c, list, () => void again(at('edit', id)).catch(oops));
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
        $$<HTMLButtonElement>(`button[data-id="${CSS.escape(id)}"]`, host)
          .find(b => !b.disabled)
          ?.focus();
      sendOrder();
    }
  }
  kept = list.categories.map(c => c.id);
  draw();
}
