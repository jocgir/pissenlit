// Once before all the test files (package.json's « test »): the page's code is built, and the two databases are made by
// wrangler, with Pissenlit's real migrations and the shared database's real schema. Each file then starts from a copy of
// them (server.mjs), so that the files can run side by side.
import { rmSync } from 'node:fs';
import { buildUi } from '../scripts/build-ui.mjs';
import { warmChrome } from './chrome.mjs';
import { prepare } from './server.mjs';

let dir;
export async function globalSetup() {
  [dir] = await Promise.all([prepare(), buildUi(), warmChrome()]);
  process.env.PISSENLIT_TEST_READY = dir;
}
export function globalTeardown() {
  if (dir) rmSync(dir, { recursive: true, force: true });
}
