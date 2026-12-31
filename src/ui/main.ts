// Entry point: reads the address's hash and draws the matching view.
//   (empty) my list, or the welcome page · #c=<category> · #d=<dream>
//   #all all my dreams on one page, across categories
//   #as=<member|link> my list as that person sees it · #l=<list> a list shared with me · #s=<token> one behind a secret
//   link: each alone, or with &c=…, &d=… or &all · #g=<garden> the garden of someone who opened it to me, or with &d=…
//   #new[&c=<category>] · #edit=<dream> · #import[&url=<page>] « Paste a link »
//   #i=<garden>.<code> an invitation to someone's garden, at once #invite (invite.ts)
//   #garden[=<someone's garden>][&step=<what is done with it>] · #share · #who « Who sees what » · #shared · #settings
//   #signin[&back=…] · #account · #manage=<group>
// First: it takes the code of an invitation out of the address.
import './invite.ts';
import { sharedHash } from '../../shared/address.ts';
import { setRouter, redraw } from './nav.ts';
import { langOf } from 'descaps-common/i18n';
import { bindAppSwitchers } from 'descaps-common/ui/apps';
import { bindHeaderEnds } from 'descaps-common/ui/header-end';
import { startPwa } from 'descaps-common/ui/pwa';
import { lang, setLang, useLang, onLang, tx } from './lang.ts';
import { api } from './api.ts';
import { known } from './session.ts';
import { asSomeone, href, placeOf, stale } from './store.ts';
import { viewAll } from './all.ts';
import { forgetSearch, viewCategory, viewList, viewShared } from './list.ts';
import { viewDream } from './dream.ts';
import { viewForm } from './form.ts';
import { startDrops } from './drop.ts';
import { backTo, passing } from './trail.ts';
import { startGifs } from './gif.ts';
import { viewLink } from './link.ts';
import { viewShare } from './share.ts';
import { viewAudience } from './audience.ts';
import { viewSettings } from './settings.ts';
import { GARDEN_ID, isLocked } from '../../shared/dream.ts';
import { viewInvite } from './garden/accept.ts';
import { viewDoor, viewGarden } from './garden/door.ts';
import { closedHere, mine, theirs } from './garden/open.ts';
import { isEntry } from './garden/source.ts';
import { viewSignIn } from './signin.ts';
import { watchVersions } from './version.ts';
import { viewAccount } from './account.ts';
import { viewManage } from './group.ts';
import css from './style.css';

// The styles come in app.js, not in a file of their own: while a deploy spreads, two files could come from two versions.
const style = document.createElement('style');
style.textContent = css;
document.head.append(style);

let searched = '',
  shown = '';
async function show(): Promise<void> {
  const back = shown === location.hash ? null : backTo(shown);
  // The same page drawn again (another language, a change made in it) stays where it was scrolled; a list one comes back to
  // goes where it was left.
  if (shown !== location.hash && !back) scrollTo(0, 0);
  shown = location.hash;
  await view();
  back?.();
}
function view(): Promise<void> {
  const h = new URLSearchParams(location.hash.slice(1)),
    place = placeOf(h),
    edit = h.get('edit'),
    manage = h.get('manage'),
    dream = h.get('d'),
    category = h.get('c');
  if (searched !== href(place)) forgetSearch();
  searched = href(place);
  // What a garden holds is behind its door: once open, the same address is drawn.
  if (place.kind === 'garden') {
    if (!theirs(place.id)) return viewDoor(place.id);
    return dream ? viewDream(place, dream) : viewCategory(place, GARDEN_ID);
  }
  if ((place.kind === 'mine' || asSomeone(place)) && !mine()) {
    const one = edit ?? dream;
    if (isLocked(category) || (one && isEntry(one)) || ((one || h.has('new')) && closedHere())) return viewDoor('');
  }
  if (edit) return viewForm(edit, null);
  if (h.has('new')) return viewForm(null, category);
  if (h.has('import')) return viewLink();
  if (h.has('share')) return viewShare();
  if (h.has('who')) return viewAudience();
  if (h.has('shared')) return viewShared();
  if (h.has('settings')) return viewSettings();
  if (h.has('garden')) return viewGarden(h.get('garden') ?? '');
  if (h.has('invite')) return viewInvite();
  if (h.has('signin')) return viewSignIn();
  if (h.has('account')) return viewAccount();
  if (manage) return viewManage(manage);
  if (dream) return viewDream(place, dream);
  if (category) return viewCategory(place, category);
  if (h.has('all')) return viewAll(place);
  return viewList(place);
}
// Opened from the system's share menu (the manifest's share_target): what it sent becomes the link to read, before
// anything else, so that signing in comes back to it.
const sent = sharedHash(location.search);
if (sent !== null) history.replaceState(null, '', location.pathname + '#' + sent);
setRouter(show);
addEventListener('hashchange', e => {
  // On the way to another dream, which has its own event.
  if (!passing(e.newURL)) void show();
});
// Back on a page left open: another device may have changed the list. Never while something is being written.
document.addEventListener('visibilitychange', () => {
  const writing = [...document.querySelectorAll<HTMLInputElement>('main :is(input, textarea)')].some(
    e => e.value !== e.defaultValue || (e.id === 'noteAlone' && e.checked),
  );
  if (
    !document.hidden &&
    stale() &&
    !writing &&
    !document.querySelector('dialog[open]') &&
    /^#?((as|l|s|g|c|d)=.*|all|who)?$/.test(location.hash)
  )
    void show();
});
const describe = (): void => {
  document.querySelector('meta[name="description"]')?.setAttribute('content', tx('layout.description'));
};
bindAppSwitchers();
startDrops();
startGifs();
// The language menu, in the top bar or on « My account »: the page is drawn again in the chosen language (the API answers
// in it too). Signed in, the choice is kept on the account, so it follows the person to their other devices and apps.
bindHeaderEnds(async l => {
  await setLang(l);
  if (known()?.signedIn) api('PUT', '/lang', { lang: langOf(l) }).catch(() => {});
  describe();
  await redraw();
});
await useLang(lang());
describe();
// Installable: the service worker (dist/sw.js), the « new version » bar, the manifest in the page's language.
const pwa = startPwa({ lang: lang(), name: tx('layout.appName'), classes: { button: 'btn sm', secondary: 'btn ghost sm' } });
watchVersions(pwa);
onLang(l => pwa.setLang(l, tx('layout.appName')));
void show();
