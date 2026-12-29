// A dream's page: its picture, since when, its steps; for its owner, the journal, who sees it, and the day it comes true.
import type { Dream, ListView } from '../../shared/api.ts';
import type { PhotoKind } from '../../shared/dream.ts';
import { $, $$, app, busy, esc, toast, val } from './dom.ts';
import { fly } from './dandelion.ts';
import { h, tx } from './lang.ts';
import { fatal, footer, top } from './layout.ts';
import { open, pageTitle } from './list.ts';
import { shrink } from './photo.ts';
import { reducedMotion, roll } from './rotate.ts';
import { addNote, dropPhoto, href, removeNote, setPhoto, update, type Place } from './store.ts';
import { categoryName, cover, dreamPhoto, longDate, picture, sinceDetail, sinceOf, today, whoSees } from './words.ts';

/** Turns the big picture to another one, as the tiles do. */
async function turn(src: string): Promise<void> {
  const ph = $('#big'),
    img = new Image();
  img.alt = '';
  img.src = src;
  await img.decode().catch(() => {});
  if (!ph?.isConnected) return;
  if (reducedMotion().matches) ph.replaceChildren(img);
  else roll(ph, img, () => {});
}
const lines = (s: string): string => `<p class="text">${esc(s)}</p>`;

const steps = (d: Dream, own: boolean): string =>
  `<section><h2>${h('dream.steps')}</h2><ul class="steps">${d.steps
    .map(
      (s, i) =>
        `<li><label class="chk"><input type="checkbox" data-step="${i}" ${s.done ? 'checked' : ''} ${own ? '' : 'disabled'}><span>${esc(s.text)}</span></label>${own ? `<button type="button" class="x" data-unstep="${i}" aria-label="${h('dream.removeStep', { name: s.text })}">×</button>` : ''}</li>`,
    )
    .join(
      '',
    )}</ul>${own ? `<form class="add" id="addStep"><input type="text" maxlength="200" aria-label="${h('dream.newStep')}" placeholder="${h('dream.newStep')}" required><button class="btn ghost">${h('common.add')}</button></form>` : ''}</section>`;
const journal = (d: Dream): string =>
  `<section><h2>${h('dream.journal')}</h2>${d
    .own!.notes.map(
      n =>
        `<div class="note"><div class="row between"><small>${esc(longDate(n.created))}</small><button type="button" class="x" data-unnote="${esc(n.id)}" aria-label="${h('dream.removeNote', { when: longDate(n.created) })}">×</button></div>${lines(n.text)}</div>`,
    )
    .join(
      '',
    )}<form class="add" id="addNote"><textarea rows="2" maxlength="4000" aria-label="${h('dream.newNote')}" placeholder="${h('dream.newNote')}" required></textarea><button class="btn ghost">${h('dream.addNote')}</button></form><p class="hint">${h('dream.journalHint')}</p></section>`;

export async function viewDream(p: Place, id: string): Promise<void> {
  const o = await open(p);
  if (!o) return;
  const d = o.list.dreams.find(x => x.id === id);
  if (!d) {
    fatal(tx('dream.gone'), o.nav);
    return;
  }
  draw(p, d, o.list, o.nav, o.bar);
}

function draw(p: Place, d: Dream, list: ListView, nav: string, bar: string): void {
  const own = p.kind === 'mine',
    done = d.status === 'done',
    kind: PhotoKind = done ? 'memory' : 'dream',
    photo = done ? d.memoryPhoto : d.photo,
    [since, detail] = [sinceOf(d), sinceDetail(d)].filter(Boolean);
  pageTitle(d.title);
  app.innerHTML = `${top(nav)}${bar}<main class="wrap"><p><a href="${href(p, 'c', d.category)}">‹ ${esc(categoryName(d.category))}</a></p><div class="dream"><div>
  <div class="ph" id="big">${picture(cover(d))}</div>
  <div class="row mt">${done && d.memoryPhoto ? `<button type="button" class="btn ghost" id="flip">${h('dream.seeDream')}</button>` : ''}${
    own
      ? `<label class="btn ghost file">${h(done ? 'dream.memoryPhoto' : photo ? 'dream.changePhoto' : 'dream.addPhoto')}<input type="file" id="photo" accept="image/*"></label>${photo ? `<button type="button" class="chip" id="unphoto">${h('dream.removePhoto')}</button>` : ''}`
      : ''
  }</div>
  ${done ? `<section><h2>${h('dream.memory')}</h2>${d.memory ? lines(d.memory) : `<p class="soft">${h('dream.noMemory')}</p>`}</section>` : ''}
  </div><div><h1>${esc(d.title)}</h1>${since ? `<div class="since">${esc(since)}${detail ? `<small>${esc(detail)}</small>` : ''}</div>` : ''}
  ${d.why ? lines(d.why) : ''}${d.url ? `<p class="url">${h('dream.link')} <a href="${esc(d.url)}" target="_blank" rel="noopener noreferrer">${esc(d.url.replace(/^https?:\/\//, ''))}</a></p>` : ''}
  ${done ? '' : `<p class="mt"><b>${h(`status.${d.status}`)}</b>${d.due ? ` · ${esc(d.due)}` : ''}</p>`}
  ${own ? `<div class="row mt">${done ? `<button type="button" class="btn ghost" id="undone">${h('dream.notDone')}</button>` : `<button type="button" class="btn" id="done">${h('dream.markDone')}</button>`}<a class="btn ghost" href="#edit=${encodeURIComponent(d.id)}">${h('dream.edit')}</a></div>` : ''}
  ${(own && !done) || d.steps.length ? steps(d, own && !done) : ''}
  ${own ? `${journal(d)}<section><h2>${h('dream.whoSees')}</h2><p>${esc(whoSees(d, list))}</p></section>` : ''}</div></div></main>${footer()}`;

  if ($('#flip'))
    $('#flip').onclick = () => {
      const memory = $('#flip').dataset.on !== '1';
      $('#flip').dataset.on = memory ? '1' : '';
      $('#flip').textContent = tx(memory ? 'dream.seeMemory' : 'dream.seeDream');
      void turn(memory ? dreamPhoto(d) : cover(d));
    };
  if (!own) return;
  /** Draws the page again with the dream as the server has it now, unless it was left meanwhile. */
  const here = location.hash;
  const again = (x: Dream): void => {
    if (location.hash === here) draw(p, x, list, nav, bar);
  };
  $<HTMLInputElement>('#photo').onchange = e => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (!f) return;
    void busy(null, async () => {
      const x = await setPhoto(d.id, kind, await shrink(f));
      again(x);
    });
  };
  if ($('#unphoto'))
    $('#unphoto').onclick = e => busy(e.currentTarget as HTMLButtonElement, async () => again(await dropPhoto(d.id, kind)));
  for (const c of $$<HTMLInputElement>('[data-step]'))
    c.onchange = () =>
      busy(null, async () => {
        const next = d.steps.map((s, i) => (i === Number(c.dataset.step) ? { ...s, done: c.checked } : s));
        d.steps = next;
        try {
          await update(d.id, { steps: next });
        } catch (e) {
          c.checked = !c.checked;
          d.steps = next.map((s, i) => (i === Number(c.dataset.step) ? { ...s, done: c.checked } : s));
          throw e;
        }
      });
  for (const b of $$<HTMLButtonElement>('[data-unstep]'))
    b.onclick = () => busy(b, async () => again(await update(d.id, { steps: d.steps.filter((_, i) => i !== Number(b.dataset.unstep)) })));
  for (const b of $$<HTMLButtonElement>('[data-unnote]'))
    b.onclick = () => {
      if (confirm(tx('dream.removeNoteAsk'))) void busy(b, async () => again(await removeNote(d.id, b.dataset.unnote!)));
    };
  /** A one-field form: what is typed stays there when the server refuses it, and the field is ready for the next one. */
  const adding = (form: string, field: string, send: (text: string) => Promise<Dream>): void => {
    const f = $<HTMLFormElement>(form);
    if (!f) return;
    f.onsubmit = e => {
      e.preventDefault();
      const text = $<HTMLInputElement>(field, f).value.trim();
      if (!text) return;
      void busy($<HTMLButtonElement>('button', f), async () => {
        again(await send(text));
        $<HTMLInputElement>(`${form} ${field}`)?.focus();
      });
    };
  };
  adding('#addStep', 'input', text => update(d.id, { steps: [...d.steps, { text, done: false }] }));
  adding('#addNote', 'textarea', text => addNote(d.id, text));
  if ($('#undone'))
    $('#undone').onclick = e =>
      busy(e.currentTarget as HTMLButtonElement, async () => {
        again(await update(d.id, { status: 'ongoing' }));
        toast(tx('dream.back'));
      });
  if ($('#done'))
    $('#done').onclick = () =>
      askDone(d, async x => {
        again(x);
        scrollTo({ top: 0, behavior: reducedMotion().matches ? 'auto' : 'smooth' });
        fly();
        if (x.memoryPhoto && !reducedMotion().matches) {
          $('#big').innerHTML = picture(dreamPhoto(x));
          setTimeout(() => void turn(cover(x)), 900);
        }
      });
}

/** « Let it fly »: the day, thanks to whom, a word and a photo. */
function askDone(d: Dream, then: (d: Dream) => void): void {
  const g = document.createElement('dialog');
  g.innerHTML = `<form><h2>${h('done.title')}</h2><p class="soft">${esc(d.title)}</p>
  <label class="f" for="dOn">${h('done.on')}</label><input type="date" id="dOn" max="${today()}" value="${esc(d.doneOn ?? today())}" required>
  <label class="f" for="dThanks">${h('done.thanks')}</label><input type="text" id="dThanks" maxlength="120" placeholder="${h('done.thanksHint')}" value="${esc(d.thanks)}">
  <label class="f" for="dMemory">${h('done.memory')}</label><textarea id="dMemory" rows="3" maxlength="4000">${esc(d.memory)}</textarea>
  <label class="f" for="dPhoto">${h('done.photo')}</label><input type="file" id="dPhoto" accept="image/*">
  <div class="row mt"><button class="btn">${h('done.blow')}</button><button type="button" class="btn ghost" data-no>${h('done.later')}</button></div></form>`;
  document.body.append(g);
  g.onclose = () => g.remove();
  $('[data-no]', g).onclick = () => g.close();
  addEventListener('hashchange', () => g.close(), { once: true });
  $<HTMLFormElement>('form', g).onsubmit = e => {
    e.preventDefault();
    void busy($<HTMLButtonElement>('.btn', g), async () => {
      const file = $<HTMLInputElement>('#dPhoto').files?.[0],
        // Read before anything is saved: a photo that does not open is said while it can still be changed.
        photo = file ? await shrink(file) : null;
      let x = await update(d.id, { status: 'done', doneOn: val('#dOn'), thanks: val('#dThanks'), memory: val('#dMemory') });
      let why = '';
      if (photo)
        try {
          x = await setPhoto(d.id, 'memory', photo);
        } catch (err) {
          why = tx('photo.notSaved', { why: (err as Error).message });
        }
      g.close();
      then(x);
      if (why) toast(why, 8000, true);
    });
  };
  g.showModal();
}
