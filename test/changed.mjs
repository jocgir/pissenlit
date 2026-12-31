// Which tests a change touches: those changed themselves, and those that import what changed, however far. The page's own code
// and the server's are not imported by the tests that go through a browser or through the network: those are left to the CI,
// and said.
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

/** What a file imports of this repository, from its text; `read` gives a file's, or null. */
const imports = (file, text) =>
  [...text.matchAll(/^(?:import|export)\b[^'"]*?['"](\.[^'"]+)['"]/gm)].map(([, to]) => normalize(join(dirname(file), to)));

export function touched(tests, changed, read = f => (statSync(f, { throwIfNoEntry: false })?.isFile() ? readFileSync(f, 'utf8') : null)) {
  const seen = new Map();
  const reaches = f => {
    if (changed.includes(f)) return true;
    if (seen.has(f)) return seen.get(f);
    // Two files that import each other.
    seen.set(f, false);
    const text = read(f),
      yes = text !== null && imports(f, text).some(reaches);
    seen.set(f, yes);
    return yes;
  };
  // Each from nothing: in a circle, what is known halfway is not the whole answer.
  return tests.filter(t => {
    seen.clear();
    return reaches(t);
  });
}
/** What changed since `main`, committed or not. */
export function changes() {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).split('\n').filter(Boolean),
    [from] = git('merge-base', 'origin/main', 'HEAD');
  return [...new Set([...git('diff', '--name-only', from), ...git('ls-files', '--others', '--exclude-standard')])];
}
