// When `main` may skip its tests (scripts/already-tested.mjs): only for the very files that passed them on a pull request of this
// repository. Everything else, what is not understood included, is tested.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { alreadyTested, WORKFLOW } from '../scripts/already-tested.mjs';

const id = c => c.repeat(40),
  REPO = 'jocgir/pissenlit',
  NOW = Date.parse('2027-01-02T12:00:00Z'),
  [MAIN, BASE, HEAD, MERGE, TREE, OTHER] = ['a', 'b', 'c', 'd', 'e', 'f'].map(id);

/** GitHub as it answers after an ordinary merge, once `change` has altered it; asked for anything else, it fails. */
function github(change = () => {}) {
  const g = {
    commits: {
      [MAIN]: { sha: MAIN, tree: { sha: TREE }, parents: [{ sha: BASE }, { sha: HEAD }] },
      [MERGE]: { sha: MERGE, tree: { sha: TREE }, parents: [{ sha: BASE }, { sha: HEAD }] },
    },
    runs: [
      {
        id: 7,
        path: WORKFLOW,
        event: 'pull_request',
        status: 'completed',
        conclusion: 'success',
        head_sha: HEAD,
        run_attempt: 1,
        created_at: '2027-01-02T11:00:00Z',
        repository: { full_name: REPO },
        head_repository: { full_name: REPO },
      },
    ],
    jobs: [
      { name: 'suite (1)', conclusion: 'success', steps: [] },
      {
        name: 'test',
        conclusion: 'success',
        steps: [
          { name: 'Set up job', conclusion: 'success' },
          { name: `Tested ${MERGE}`, conclusion: 'success' },
        ],
      },
    ],
  };
  change(g);
  return async path => {
    const commit = path.match(/^git\/commits\/(\w+)$/);
    if (commit && g.commits[commit[1]]) return g.commits[commit[1]];
    if (path.startsWith('actions/workflows/tests.yml/runs?')) return { workflow_runs: g.runs };
    if (path === 'actions/runs/7/jobs?per_page=100') return { jobs: g.jobs };
    throw new Error(`404 for ${path}`);
  };
}
const asks = change => alreadyTested(github(change), REPO, MAIN, NOW);

test('the same files, that passed on their pull request: not tested again', async () => {
  assert.equal((await asks())?.id, 7);
  // Another base than `main` had, for the same files in the end.
  assert.equal((await asks(g => (g.commits[MERGE].parents[0].sha = OTHER)))?.id, 7);
  // An older run that says nothing does not hide the good one.
  assert.equal((await asks(g => g.runs.unshift({ ...g.runs[0], id: 6, conclusion: 'failure' })))?.id, 7);
});

const REFUSED = {
  'other files than those tested': g => (g.commits[MERGE].tree.sha = OTHER),
  'a push that is no merge': g => g.commits[MAIN].parents.pop(),
  'a merge of three': g => g.commits[MAIN].parents.push({ sha: OTHER }),
  'no run': g => (g.runs = []),
  'a fork': g => (g.runs[0].head_repository.full_name = 'someone/pissenlit'),
  'a fork that is gone': g => (g.runs[0].head_repository = null),
  'a run of another repository': g => (g.runs[0].repository.full_name = 'someone/pissenlit'),
  'another workflow': g => (g.runs[0].path = '.github/workflows/other.yml'),
  'a run that is not of a pull request': g => (g.runs[0].event = 'push'),
  'a run that failed': g => (g.runs[0].conclusion = 'failure'),
  'a run cancelled': g => (g.runs[0].conclusion = 'cancelled'),
  'a run begun again': g => Object.assign(g.runs[0], { status: 'in_progress', conclusion: null }),
  'a run of another commit': g => (g.runs[0].head_sha = OTHER),
  'a run of the day before': g => (g.runs[0].created_at = '2027-01-01T11:59:59Z'),
  'a run of tomorrow': g => (g.runs[0].created_at = '2027-01-02T12:00:01Z'),
  'a run without a time': g => delete g.runs[0].created_at,
  'a run that passed only once run again': g => (g.runs[0].run_attempt = 2),
  'no job « test »': g => g.jobs.pop(),
  'two jobs « test »': g => g.jobs.push(g.jobs[1]),
  'a job « test » that did not pass': g => (g.jobs[1].conclusion = 'skipped'),
  'a run that does not say what it tested': g => g.jobs[1].steps.pop(),
  'one that says it without having done it': g => (g.jobs[1].steps[1].conclusion = 'skipped'),
  'one that names two commits': g => g.jobs[1].steps.push({ name: `Tested ${OTHER}`, conclusion: 'success' }),
  'one whose name was not filled in': g => (g.jobs[1].steps[1].name = 'Tested github.sha'),
  'a commit named by another job': g => g.jobs[0].steps.push(g.jobs[1].steps.pop()),
  'a merge of another head': g => (g.commits[MERGE].parents[1].sha = OTHER),
  'a commit that is no merge': g => g.commits[MERGE].parents.shift(),
};
for (const [what, change] of Object.entries(REFUSED))
  test(`everything is tested again: ${what}`, async () => assert.equal(await asks(change), null));

test('everything is tested again: GitHub does not answer, or not as expected', async () => {
  // The script takes an error for a no.
  await assert.rejects(asks(g => delete g.commits[MERGE]));
  await assert.rejects(asks(g => delete g.runs));
  await assert.rejects(asks(g => delete g.commits[MAIN]));
});

test('the workflow says what it tested as the script reads it, and one check only is named « test »', () => {
  const yml = readFileSync(new URL(`../${WORKFLOW}`, import.meta.url), 'utf8');
  assert.equal(yml.match(/- name: Tested \$\{\{ github\.sha \}\}\n\s+if: github\.event_name == 'pull_request'\n/g)?.length, 1);
  assert.equal(yml.match(/^ {2}test:$/gm)?.length, 1);
  assert.doesNotMatch(yml, /pull_request_target|continue-on-error/);
});
