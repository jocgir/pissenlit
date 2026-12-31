// Run on `main` before its tests (.github/workflows/tests.yml): did these very files already pass them, on their pull request?
// It decides what goes online without being tested again, so it says yes only when all of this is true, and no at the first doubt:
//  - `main` is now at a merge of two commits, the second one being the head of the pull request;
//  - the tests of that head succeeded, in this workflow, for a pull request, on a branch of this very repository (never a
//    fork's), less than a day ago, and at the first try: what passes only once run again is a doubt;
//  - what they ran on is known (GitHub merges the pull request with its base first: the step « Tested <commit> » of the job
//    « test » names that merge), it is a merge of that same head, and its tree is the one `main` has now. The same tree means the
//    same files to the last byte, this workflow and the packages' versions included.
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const WORKFLOW = '.github/workflows/tests.yml';
const DAY = 24 * 60 * 60 * 1000;

/** The run that tested these files, or null. `get` reads GitHub's API in this repository; `repo`: « owner/name »; `sha`: `main`'s. */
export async function alreadyTested(get, repo, sha, now = Date.now()) {
  const main = await get(`git/commits/${sha}`);
  if (main.sha !== sha || main.parents.length !== 2 || !main.tree.sha) return null;
  const head = main.parents[1].sha;
  const { workflow_runs: runs } = await get(
    `actions/workflows/${WORKFLOW.split('/').at(-1)}/runs?event=pull_request&status=success&head_sha=${head}&per_page=20`,
  );
  for (const run of runs) {
    // What was asked for is checked again: a filter that GitHub would not know is ignored without a word.
    const age = now - Date.parse(run.created_at);
    if (
      run.path !== WORKFLOW ||
      run.event !== 'pull_request' ||
      run.status !== 'completed' ||
      run.conclusion !== 'success' ||
      run.head_sha !== head ||
      run.run_attempt !== 1 ||
      run.repository?.full_name !== repo ||
      run.head_repository?.full_name !== repo ||
      !(age >= 0 && age < DAY)
    )
      continue;
    const { jobs } = await get(`actions/runs/${run.id}/jobs?per_page=100`);
    const tests = jobs.filter(j => j.name === 'test');
    if (tests.length !== 1 || tests[0].conclusion !== 'success') continue;
    const said = tests[0].steps.filter(s => s.conclusion === 'success').flatMap(s => s.name.match(/^Tested ([0-9a-f]{40})$/)?.[1] ?? []);
    if (said.length !== 1) continue;
    const tested = await get(`git/commits/${said[0]}`);
    if (tested.sha === said[0] && tested.parents.length === 2 && tested.parents[1].sha === head && tested.tree.sha === main.tree.sha)
      return run;
  }
  return null;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_OUTPUT, GH_TOKEN } = process.env;
  const get = async path => {
    const r = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${path}`, {
      headers: { authorization: `Bearer ${GH_TOKEN}`, accept: 'application/vnd.github+json' },
      signal: AbortSignal.timeout(20_000),
    });
    if (!r.ok) throw new Error(`${r.status} for ${path}`);
    return r.json();
  };
  let run = null;
  try {
    run = await alreadyTested(get, GITHUB_REPOSITORY, GITHUB_SHA);
  } catch (e) {
    console.log(`::notice::Not known whether these files were tested (${e.message}).`);
  }
  if (run) {
    appendFileSync(GITHUB_OUTPUT, 'tested=yes\n');
    console.log(`::notice::These very files passed the tests on their pull request: ${run.html_url}`);
  } else console.log('::notice::Everything is tested.');
}
