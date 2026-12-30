// « Paste a link » (#import[&url=…]): a page is read for its title, its photo and its category, then planted or kept to
// sort. The system's share menu opens it too (main.ts).
import type { ListView, PageRead } from '../../shared/api.ts';
import { addressIn, importAddress, importHash } from '../../shared/address.ts';
import { isLocked, LIMITS, UNKNOWN } from '../../shared/dream.ts';
import { $, app, busy, esc, oops, val } from './dom.ts';
import { api } from './api.ts';
import { device } from './device.ts';
import { dropHint, pastePhoto, takePhotos } from './drop.ts';
import { audienceField, audienceValue, bindSince, plant, sinceFields, sinceValue, syncSince } from './form.ts';
import { bindNew, categoryOptions } from './category.ts';
import { h, tx } from './lang.ts';
import { footer, top } from './layout.ts';
import { pageTitle } from './list.ts';
import { go } from './nav.ts';
import { bindPaste, pasteButton } from './paste.ts';
import { addressOf, forget } from './gif.ts';
import { readyOne } from './photo.ts';
import { navLinks, needSession } from './session.ts';
import { load, MINE } from './store.ts';
import { drawingsOf, firstAudience, picture } from './words.ts';

export async function viewLink(): Promise<void> {
  const s = await needSession();
  if (!s) return;
  const address = importAddress(location.hash);
  pageTitle(tx('link.title'));
  app.innerHTML = `${top(navLinks(s, 'list'))}<main class="wrap"><h1>${h('link.title')}</h1><p class="intro">${h('link.intro')}</p>
  <form class="add wide" id="readForm"><input type="text" inputmode="url" id="address" aria-label="${h('link.address')}" placeholder="https://" required value="${esc(address)}"><button class="btn">${h('link.read')}</button>${pasteButton()}</form><p class="err" id="readErr" role="alert">${address === null ? h('link.incomplete') : ''}</p>
  <div id="found">${device() === 'android' ? `<p class="card wide mt">${h('link.android')}</p>` : ''}</div></main>${footer()}`;
  const refuse = (why: string): void => {
    $('#readErr').textContent = why;
    $('#address').focus();
  };
  const use = (a: string): void => go(importHash(a));
  $<HTMLFormElement>('#readForm').onsubmit = e => {
    e.preventDefault();
    const a = addressIn(val('#address'));
    if (a) use(a);
    else refuse(tx('link.incomplete'));
  };
  bindPaste(use, refuse);
  if (!address) return;
  const here = location.hash;
  $('#found').innerHTML = `<p class="soft" role="status">${h('link.reading')}</p>`;
  try {
    const [page, list] = await Promise.all([api<PageRead>('POST', '/read', { url: address }), load(MINE)]);
    if (here === location.hash && $('#found')) found(page, list);
  } catch (e) {
    if (here !== location.hash || !$('#found')) return;
    $('#found').innerHTML = '';
    refuse((e as Error).message);
  }
}

function found(page: PageRead, list: ListView): void {
  let photo: Blob | null = null,
    /** Where the page shows it from. */
    shot = '',
    image = page.image;
  $('#found').innerHTML =
    `<div class="dream"><div><div class="ph" id="shot"></div><div class="row mt"><label class="btn ghost file">${h('link.otherPhoto')}<input type="file" id="other" accept="image/*"></label>${pastePhoto()}</div>${dropHint()}</div>
  <form id="foundForm">${page.blocked ? `<p class="notice">${h('link.blocked')}</p>` : ''}<label class="f" for="title">${h('form.title')}</label><input type="text" id="title" required maxlength="${LIMITS.title}" value="${esc(page.title)}">
  <label class="f" for="category">${h('form.category')}</label><select id="category">${categoryOptions(list, page.category)}</select>${sinceFields(UNKNOWN)}${audienceField(list, firstAudience(list))}<p class="hint url">${esc(page.site)}</p>
  <div class="row mt"><button class="btn">${h('form.plant')}</button><button class="btn ghost" value="keep">${h('link.keep')}</button></div></form></div>`;
  /** The page's photo, straight from its site and without saying where it is asked from; a drawing when it does not come. */
  const show = (): void => {
    $('#shot').innerHTML = picture(photo ? shot : (image ?? drawingsOf(list, val('#category'))[0]));
    const img = $<HTMLImageElement>('#shot img');
    img.referrerPolicy = 'no-referrer';
    img.onerror = () => {
      if (!image || photo) return;
      image = null;
      show();
    };
  };
  show();
  takePhotos($('.dream', $('#found')), '#other');
  syncSince();
  bindSince();
  const f = $<HTMLFormElement>('#foundForm');
  f.oninput = syncSince;
  bindNew($('#category'), list);
  $('#category').onchange = () => {
    // Nobody sees what is in a locked category; out of it again, the dream is not made visible for that.
    const apart = isLocked(val('#category'));
    $('#audience').hidden = apart;
    if (apart) $<HTMLInputElement>('#a-private').checked = true;
    if (!photo && !image) show();
  };
  $<HTMLInputElement>('#other').onchange = async e => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const chosen = await readyOne(file);
      // The page left meanwhile keeps nothing.
      if (!chosen || !f.isConnected) return;
      const before = shot;
      shot = addressOf(new Uint8Array(await chosen.arrayBuffer()), chosen.type);
      photo = chosen;
      show();
      if (before) forget(before);
    } catch (err) {
      oops(err);
    }
  };
  f.onsubmit = e => {
    e.preventDefault();
    const b = (e.submitter ?? $('.btn', f)) as HTMLButtonElement;
    void busy(b, async () => {
      // The other button too: it would make a second one.
      f.inert = true;
      try {
        await plant(
          {
            title: val('#title'),
            category: val('#category'),
            since: sinceValue(),
            url: page.url,
            photoUrl: photo ? null : page.image,
            inbox: b.value === 'keep',
            audience: audienceValue(),
          },
          photo ? [photo] : [],
          () => {},
        );
      } finally {
        f.inert = false;
      }
    });
  };
}
