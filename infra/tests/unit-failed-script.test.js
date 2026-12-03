'use strict';
// sourcedcs-unit-failed (infra/nixos/modules/notify/sourcedcs-unit-failed.sh, docs/wip/DES-NIXOS.md §12): the message
// for a failed unit, run by sourcedcs-notify@<unit>. One line saying why in plain words, then only the failed run's
// own log lines, without systemd's routine ones. Run against stub `systemctl`, `journalctl` and `sourcedcs-notify`.
// Run: node --test infra/tests/*.test.js.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.resolve(__dirname, '../nixos/modules/notify/sourcedcs-unit-failed.sh');

// systemctl show -p <P> --value [...] <unit>: Result from STUB_RESULT, InactiveExitTimestamp as @1700000000.
// journalctl: records its arguments, prints the journal file.
const SYSTEMCTL_STUB = `#!/usr/bin/env bash
case "$*" in
  *"-p Result"*) echo "$STUB_RESULT" ;;
  *"-p InactiveExitTimestamp"*) echo "@1700000000" ;;
  *) exit 1 ;;
esac
`;
const JOURNALCTL_STUB = `#!/usr/bin/env bash
printf '%s\\n' "$*" > "$STUB_JOURNAL_ARGS"
cat "$STUB_JOURNAL"
`;
const NOTIFY_STUB = `#!/usr/bin/env bash
printf '%s' "$1" > "$STUB_SENT"
`;

const BACKUP_LOG = [
  'Starting Nightly backup to the backup server...',
  'Job for wg-quick-wg-backup.service failed because the control process exited with error code.',
  'See "systemctl status wg-quick-wg-backup.service" and "journalctl -xeu wg-quick-wg-backup.service" for details.',
  'sourcedcs-backup.service: Control process exited, code=exited, status=1/FAILURE',
  "sourcedcs-backup.service: Failed with result 'exit-code'.",
  'Failed to start Nightly backup to the backup server.',
  'sourcedcs-backup.service: Triggering OnFailure= dependencies.',
];

function run(unit, result, journal) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdcs-unit-failed-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'systemctl'), SYSTEMCTL_STUB, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'journalctl'), JOURNALCTL_STUB, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'sourcedcs-notify'), NOTIFY_STUB, { mode: 0o755 });
  const f = (n) => path.join(dir, n);
  fs.writeFileSync(f('journal'), journal.length ? `${journal.join('\n')}\n` : '');
  const r = spawnSync('bash', [SCRIPT, unit], {
    encoding: 'utf8',
    env: {
      PATH: `${bin}:${process.env.PATH}`, STUB_RESULT: result,
      STUB_JOURNAL: f('journal'), STUB_JOURNAL_ARGS: f('args'), STUB_SENT: f('sent'),
    },
  });
  const out = {
    status: r.status, stderr: r.stderr,
    sent: fs.existsSync(f('sent')) ? fs.readFileSync(f('sent'), 'utf8') : null,
    args: fs.existsSync(f('args')) ? fs.readFileSync(f('args'), 'utf8') : '',
  };
  fs.rmSync(dir, { recursive: true });
  return out;
}

test('a failed backup: why in plain words, then only the lines that say what went wrong', () => {
  const r = run('sourcedcs-backup.service', 'exit-code', BACKUP_LOG);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(r.sent, [
    '🔴 sourcedcs-backup failed: it stopped with an error',
    '```',
    'Job for wg-quick-wg-backup.service failed because the control process exited with error code.',
    '```',
  ].join('\n'));
});

test('only the failed run is read: the journal from when the unit last started', () => {
  const r = run('sourcedcs-backup.service', 'exit-code', BACKUP_LOG);
  assert.match(r.args, /-u sourcedcs-backup\.service/);
  assert.match(r.args, /--since @1700000000/);
});

test('a unit started too often has no log of its own to show', () => {
  const r = run('sourcedcs-health.service', 'start-limit-hit', [
    'Finished Check containers, disk and certificates.',
    'sourcedcs-health.service: Consumed 258ms CPU time over 897ms wall clock time, 10.9M memory peak.',
  ]);
  assert.strictEqual(r.sent, '🔴 sourcedcs-health failed: it was started too often in a row');
});

test('each result reads in plain words', () => {
  for (const [result, words] of [
    ['timeout', 'it ran too long and was stopped'],
    ['signal', 'it crashed'],
    ['core-dump', 'it crashed'],
    ['oom-kill', 'it ran out of memory'],
    ['something-new', 'result something-new'],
  ]) {
    assert.strictEqual(run('docker.service', result, []).sent, `🔴 docker failed: ${words}`);
  }
});

test('a long log keeps its last 8 lines', () => {
  const lines = Array.from({ length: 12 }, (_, i) => `line ${i + 1}`);
  const sent = run('sourcedcs-docker-prune.service', 'exit-code', lines).sent.split('\n');
  assert.deepStrictEqual(sent.slice(2, -1), lines.slice(4));
});
