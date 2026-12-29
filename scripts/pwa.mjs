// What makes Pissenlit installable (« Add to Home Screen »), read by scripts/build.mjs and by the icon script:
//   node node_modules/descaps-common/scripts/pwa-icons.mjs scripts/pwa.mjs public/icons
// The icon is the page's logo (index.html's favicon): a dandelion on Pissenlit's green.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { buildPwa, textsFromCatalogs } from 'descaps-common/pwa/build';
import { SHARE_PARAMS } from '../shared/address.ts';

export const icon = {
  background: '#12483a',
  glyph:
    '<g transform="translate(32 32)" stroke="#fff" stroke-width="3" stroke-linecap="round" fill="none"><g transform="rotate(0)"><path d="M0 0V-24M-7-26L0-17L7-26"/></g><g transform="rotate(60)"><path d="M0 0V-24M-7-26L0-17L7-26"/></g><g transform="rotate(120)"><path d="M0 0V-24M-7-26L0-17L7-26"/></g><g transform="rotate(180)"><path d="M0 0V-24M-7-26L0-17L7-26"/></g><g transform="rotate(240)"><path d="M0 0V-24M-7-26L0-17L7-26"/></g><g transform="rotate(300)"><path d="M0 0V-24M-7-26L0-17L7-26"/></g><circle r="7" fill="#ffcb1f" stroke="none"/></g>',
};

export const app = {
  id: 'pissenlit',
  // The accent (src/ui/style.css: --deep, also index.html's theme-color) and the page's background (--bg).
  themeColor: '#12483a',
  backgroundColor: '#ffffff',
  texts: textsFromCatalogs(new URL('../locales/ui/', import.meta.url), { name: 'layout.appName', description: 'layout.description' }),
};

/**
 * The installed app in the system's share menu (Android; Chrome and Edge on some computers): a shared page opens
 * /?share_url=…&share_text=…, which src/ui/main.ts turns into #import&url=…. A GET to « / », so the service worker answers
 * it with the kept page like any other opening of the app, and nothing is sent to a route of its own.
 */
export const shareTarget = { action: '/', method: 'GET', enctype: 'application/x-www-form-urlencoded', params: SHARE_PARAMS };

/** buildPwa's files in dist/, with share_target in every language's manifest (descaps-common's manifests have none). */
export function buildInstallable(dist) {
  const dir = dist instanceof URL ? fileURLToPath(dist) : dist,
    built = buildPwa(dir, app);
  for (const name of readdirSync(dir).filter(n => n.endsWith('.webmanifest'))) {
    const file = join(dir, name);
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, 'utf8')), share_target: shareTarget }, null, 2) + '\n');
  }
  return built;
}
