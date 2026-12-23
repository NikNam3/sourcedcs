'use strict';
// One deploy waits for approval at a time, the newest (.github/scripts/supersede-deploys.sh, deploy.yml): run against a stub
// for `gh api`. Run: node --test infra/tests/*.test.js (needs bash, jq).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repo = path.resolve(__dirname, '../..');
const SCRIPT = path.join(repo, '.github/scripts/supersede-deploys.sh');
const deploy = fs.readFileSync(path.join(repo, '.github/workflows/deploy.yml'), 'utf8');

const job = (name, status) => ({ name, status });
const past = (target, ...deployJob) => [job(`supersede (${target})`, 'completed'), ...deployJob.map((status) => job(`deploy (${target})`, status))];

/** runs: [{ id, n, status, jobs }] as GitHub has them; refuses: ids whose cancel fails. @returns the ids cancelled */
function run({ runs, target = 'main', me = 10, refuses = [], listFails = false }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'supersede-'));
  fs.writeFileSync(path.join(dir, 'runs.json'), JSON.stringify({ workflow_runs: runs.map((r) => ({ id: r.id, run_number: r.n, status: r.status })) }));
  for (const r of runs) fs.writeFileSync(path.join(dir, `jobs-${r.id}.json`), JSON.stringify({ jobs: r.jobs }));
  fs.writeFileSync(path.join(dir, 'gh'), `#!/usr/bin/env bash
d="${dir}"
case "$*" in
  *POST*/cancel*) id=$(sed -E 's#.*/runs/([0-9]+)/cancel.*#\\1#' <<<"$*"); case " ${refuses.join(' ')} " in *" $id "*) exit 1;; esac; echo "$id" >> "$d/cancelled" ;;
  */jobs*) id=$(sed -E 's#.*/runs/([0-9]+)/jobs.*#\\1#' <<<"$*"); cat "$d/jobs-$id.json" ;;
  */workflows/deploy.yml/runs*) ${listFails ? 'exit 1' : 'cat "$d/runs.json"'} ;;
  *) echo "unexpected: $*" >&2; exit 2 ;;
esac
`, { mode: 0o755 });
  const r = spawnSync('bash', [SCRIPT], { encoding: 'utf8', env: { PATH: `${dir}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_NUMBER: String(me), TARGET: target } });
  const file = path.join(dir, 'cancelled');
  const cancelled = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim().split('\n').map(Number) : [];
  fs.rmSync(dir, { recursive: true, force: true });
  return { cancelled, status: r.status, log: r.stdout + r.stderr };
}

test('an older deploy that waits for approval, for its turn, or is about to, is cancelled', () => {
  const r = run({ runs: [
    { id: 1, n: 7, status: 'waiting', jobs: past('main', 'waiting') },
    { id: 2, n: 8, status: 'pending', jobs: past('main', 'pending') },
    { id: 3, n: 9, status: 'queued', jobs: past('main') },
  ] });
  assert.deepStrictEqual([r.cancelled, r.status], [[1, 2, 3], 0], r.log);
});

test('a deploy that runs is never touched, nor a finished one, a newer one, this one, or one for the other server', () => {
  const r = run({ runs: [
    { id: 1, n: 5, status: 'in_progress', jobs: past('main', 'in_progress') },
    { id: 2, n: 6, status: 'completed', jobs: past('main', 'completed') },
    { id: 3, n: 7, status: 'waiting', jobs: past('dev', 'waiting') },
    { id: 4, n: 10, status: 'in_progress', jobs: [job('supersede (main)', 'in_progress')] },
    { id: 5, n: 11, status: 'waiting', jobs: past('main', 'waiting') },
  ] });
  assert.deepStrictEqual([r.cancelled, r.status], [[], 0], r.log);
});

test('GitHub refusing never stops this deploy: it warns and goes on', () => {
  const runs = [7, 8].map((n) => ({ id: n, n, status: 'waiting', jobs: past('main', 'waiting') }));
  const refused = run({ runs, refuses: [7] });
  assert.deepStrictEqual([refused.cancelled, refused.status], [[8], 0]);
  assert.match(refused.log, /::warning::/);
  const blind = run({ runs, listFails: true });
  assert.deepStrictEqual([blind.cancelled, blind.status], [[], 0]);
  assert.match(blind.log, /::warning::/);
});

test('deploy.yml: the cancelling stands outside the deploy lock, which waits and never interrupts', () => {
  const [supersede, dep] = [deploy.slice(deploy.indexOf('\n  supersede:'), deploy.indexOf('\n  deploy:')), deploy.slice(deploy.indexOf('\n  deploy:'))];
  assert.ok(!/^concurrency:/m.test(deploy), 'a lock on the whole workflow holds the newer run back until the older is answered');
  assert.match(supersede, /^ {4}name: supersede \(/m);
  assert.match(supersede, /^ {6}cancel-in-progress: true$/m);
  assert.match(supersede, /^ {6}actions: write/m);
  assert.ok(!supersede.includes('environment:'), 'it would need an approval of its own');
  assert.match(dep, /^ {4}name: deploy \(/m);
  assert.match(dep, /^ {4}needs: supersede$/m);
  assert.match(dep, /^ {6}cancel-in-progress: false$/m);
  assert.match(dep, /^ {4}environment: .*'production'/m);
  const groups = [supersede, dep].map((s) => /^ {6}group: (.+)$/m.exec(s)[1]);
  assert.notStrictEqual(groups[0], groups[1]);
});
