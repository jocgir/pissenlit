// Who is signed in: the session, read once per page load (GET /api/session), and the top bar's links.
// The accounts are descaps.ca's shared accounts: Pissenlit serves sign-up and sign-in itself (#signin, signin.ts) and the
// account page (#account, account.ts). The session cookie is for the whole domain, so a sign-in in another app of
// descaps.ca is valid here too.
import type { HeaderEndOptions } from 'descaps-common/ui/header-end';
import { signOut } from 'descaps-common/ui/signin';
import type { SessionView } from '../../shared/api.ts';
import { api } from './api.ts';
import { setBirth } from './birth.ts';
import { app, esc } from './dom.ts';
import { dropDrafts } from './drafts.ts';
import { closeGarden, forgetDrafts } from './garden/open.ts';
import { setLast } from './garden/passkey.ts';
import { fatal } from './layout.ts';
import { go } from './nav.ts';
import { forgetList } from './store.ts';
import { h, tx, lang, choose, useLang } from './lang.ts';

let session: SessionView | null = null;
/** Who was signed in last on this page: another account starts from nothing. */
let last: string | null = null;
/** Pissenlit's sign-in page, coming back to this page once signed in. */
export const loginUrl = (_?: SessionView | null): string => {
  const here = location.hash.slice(1);
  return '#signin' + (here && !/^(signin|account)\b/.test(here) ? '&back=' + encodeURIComponent(here) : '');
};
/** The session's cookie is for the shared domain (descaps.ca): on another address (pages.dev), go to Pissenlit's own. */
const sameDomain = (url: string): boolean => {
  const tail = (x: string) => x.split('.').slice(-2).join('.');
  try {
    return tail(new URL(url).hostname) === tail(location.hostname);
  } catch {
    return false;
  }
};
/** Locally (npm run dev), the page stays where it is. */
const local = (): boolean => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);

/**
 * The session: 'down' when the API does not answer, 'away' when the page is leaving (to Pissenlit's own address, or to
 * the account page), else the session (its `email` is null when nobody is signed in).
 */
export async function getSession(): Promise<SessionView | 'down' | 'away'> {
  if (session) return session;
  const s = await api<SessionView>('GET', '/session').catch(() => null);
  if (!s) return 'down';
  if (s.site && !local() && !sameDomain(s.site) && new URL(s.site).origin !== location.origin) {
    location.replace(s.site + '/' + location.hash);
    return 'away';
  }
  // Signed in: without a lang cookie, the language chosen on the account (on another device) wins over the browser's.
  if (s.signedIn && choose(s.lang) !== lang()) await useLang(choose(s.lang));
  // Signed out elsewhere, in another app or by the server, or someone else since.
  if (!s.signedIn || (last !== null && last !== s.email)) setLast(null);
  if (s.signedIn) last = s.email;
  session = s;
  setBirth(s.signedIn ? s.birthDate : undefined);
  // An old account without a confirmed address: first, add one (the account page says why).
  if (s.signedIn && s.needsEmail && !/^#(account|signin)\b/.test(location.hash)) {
    location.hash = 'account';
    return 'away';
  }
  return s;
}
/** The session already read, if any. */
export const known = (): SessionView | null => session;
/** Forgets the session read: the next getSession() asks again (after signing in or out, or a change on the account). */
export const forget = (): void => {
  session = null;
  setBirth(undefined);
  forgetList();
};

/** Signed out, by any way: nothing of the account stays on this page nor in this browser. */
export function signedOut(): void {
  closeGarden();
  forget();
  forgetDrafts();
  dropDrafts();
  setLast(null);
  go('');
}
/** Tells the other tabs of this browser, whose garden could stay open for long. */
const tabs = new BroadcastChannel('pissenlit-signed-out');
tabs.onmessage = () => closeGarden(true);
/** Signs out of every app of descaps.ca (the server removes the cookie for the whole domain and this host), then home. */
export async function signOutNow(): Promise<void> {
  // Before the server answers: nothing of it waits on screen.
  closeGarden();
  tabs.postMessage(null);
  await signOut('/api/auth');
  signedOut();
}
// Every « Sign out » (the account menu's, the account page's): one handler.
app.addEventListener('click', e => {
  const t = e.target as Element;
  if (!t.closest('[data-signout]')) return;
  e.preventDefault();
  void signOutNow();
});

/** The account's menu, last in the top bar (descaps-common/ui/account-menu, the same in every app): My account, the
 *  settings, « Manage the group » for each group it manages, Sign out. Null signed out: the language menu takes its place. */
export function accountOptions(): HeaderEndOptions['account'] {
  if (!session?.signedIn) return null;
  return {
    image: session.image,
    email: session.email,
    account: { href: '#account', current: /^#account\b/.test(location.hash) },
    items: [
      { label: tx('nav.settings'), href: '#settings', current: location.hash === '#settings' },
      ...session.groups
        .filter(g => g.admin)
        .map(g => ({ label: tx('nav.manageGroup', { name: g.name }), href: '#manage=' + encodeURIComponent(g.id) })),
    ],
  };
}

/** The top bar's links: my list, those shared with me, sharing mine; or signing in. (The account menu: accountOptions().) */
export function navLinks(s: SessionView | null, here: 'list' | 'shared' | 'share' | 'account' | '' = ''): string {
  const a = (href: string, key: Parameters<typeof h>[0], on: boolean) =>
    `<a class="l${on ? ' on' : ''}" href="${href}"${on ? ' aria-current="page"' : ''}>${h(key)}</a>`;
  if (s?.signedIn)
    return a('#', 'nav.list', here === 'list') + a('#shared', 'nav.shared', here === 'shared') + a('#share', 'nav.share', here === 'share');
  return s?.enabled ? `<a class="btn sm" href="${esc(loginUrl(s))}">${h('nav.login')}</a>` : '';
}

/** The session of a page that needs one; undefined once the person was sent elsewhere (or told that nothing answers). */
export async function needSession(): Promise<SessionView | undefined> {
  const s = await getSession();
  if (s === 'away') return;
  if (s === 'down') fatal(tx('common.serverDown'));
  else if (s.signedIn) return s;
  else go(loginUrl(s).slice(1));
}
