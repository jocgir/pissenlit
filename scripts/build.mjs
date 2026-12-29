// Builds dist/ for deployment: bundles the UI, styles included, into public/app.js (scripts/build-ui.mjs), then makes a
// copy of public/ where index.html points to app.js with a content hash (/app.js?v=…). index.html is never cached, so
// each deploy loads the new file right away, whatever the domain's browser cache setting is. The hash only gets around
// caches: Cloudflare Pages ignores it, and while a deploy spreads may still answer with the previous app.js.
// Then the installable app (scripts/pwa.mjs, with descaps-common's buildPwa): the manifests, the offline page and the
// service worker, versioned by the content of the shell it keeps.
// Usage: node scripts/build.mjs (run by npm run deploy)
import { cpSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildUi } from './build-ui.mjs';
import { buildInstallable } from './pwa.mjs';

await buildUi();

const src = new URL('../public/', import.meta.url);
const out = new URL('../dist/', import.meta.url);
rmSync(out, { recursive: true, force: true });
cpSync(src, out, { recursive: true });

const hash = createHash('sha256')
  .update(readFileSync(new URL('app.js', src)))
  .digest('hex')
  .slice(0, 10);
let html = readFileSync(new URL('index.html', out), 'utf8');
const ref = '"/app.js"';
if (html.split(ref).length !== 2) throw new Error(`index.html should reference ${ref} exactly once`);
html = html.replace(ref, `"/app.js?v=${hash}"`);
writeFileSync(new URL('index.html', out), html);
const { version } = buildInstallable(out);
console.log(`dist/ ready (service worker ${version})`);
