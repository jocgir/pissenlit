// The page's code for a test file: already built when all of them run (setup.mjs), where building it again would take it
// away from the files that run at the same time; built now for a file run alone.
import { buildUi as build } from '../scripts/build-ui.mjs';

export const buildUi = async () => {
  if (!process.env.PISSENLIT_TEST_READY) await build();
};
