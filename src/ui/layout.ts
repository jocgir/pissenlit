// The page frame: the top bar (with its links and the account or language menu), the footer, and the error page.
import { app, esc } from './dom.ts';
import { padlock } from './garden/open.ts';
import { appSwitcher } from 'descaps-common/ui/apps';
import { headerEnd } from 'descaps-common/ui/header-end';
import { h, tx, lang } from './lang.ts';
import { accountOptions } from './session.ts';

const LOGO = `<svg viewBox="-34 -34 68 68" aria-hidden="true" stroke="#fff" stroke-width="3" stroke-linecap="round" fill="none">${[
  0, 60, 120, 180, 240, 300,
]
  .map(a => `<g transform="rotate(${a})"><path d="M0 0V-26M-8-28L0-18L8-28"/></g>`)
  .join('')}<circle r="7" fill="#ffcb1f" stroke="none"/></svg>`;
/** The end of the bar (descaps-common/ui/header-end): signed in, the account menu, « My account » holding the language;
 *  signed out, the language menu (main.ts handles the choice). */
const end = (): string =>
  headerEnd({ lang: lang(), account: accountOptions(), picker: { label: tx('layout.language'), className: 'lang' } });
/** The logo, which opens the other apps of descaps.ca (descaps-common/ui/apps): Pissenlit's home first, then the others. */
const brand = (): string => appSwitcher('pissenlit', { lang: lang(), logo: LOGO + h('layout.appName'), home: '#', className: 'brand' });
/** The top bar, with links on the right and, on a list's page, the hero below it. */
export const top = (inner = '', hero = ''): string =>
  `<header class="top"><nav class="nav">${brand()}${inner}${padlock()}${end()}</nav>${hero}</header>`;
export const footer = (): string => `<footer>${h('layout.footer')}</footer>`;
export function fatal(msg: string, inner = ''): void {
  app.innerHTML =
    top(inner) +
    `<main class="wrap narrow"><div class="card center"><h1>${h('layout.oops')}</h1><p>${esc(msg)}</p><a class="btn mt" href="#">${h('layout.backHome')}</a></div></main>`;
}
