'use strict';
// The SOT's nightly backup (infra/sot-backup/backup.sh) and restore (infra/scripts/sot-restore.sh),
// docs/wip/DES-SSOT-P04.md §5.4. The prune runs against a temp dir with a fixed NOW; the restore is checked as text.
// Run: node --test infra/tests/*.test.js (needs sh and a date that knows `-d @<seconds>`).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const BACKUP = path.resolve(__dirname, '../sot-backup/backup.sh');
const RESTORE = path.resolve(__dirname, '../scripts/sot-restore.sh');
const DAY = 86400;

function day(seconds) {
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}

function prune(dir, now, extraEnv = {}) {
  const r = spawnSync('sh', [BACKUP, 'prune'], {
    env: { ...process.env, BACKUP_DIR: dir, NOW: String(now), ...extraEnv },
    encoding: 'utf8',
  });
  assert.strictEqual(r.status, 0, r.stderr);
  return fs.readdirSync(dir).sort();
}

test('the prune keeps the 14 newest days of dumps and removes older ones and leftover parts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sot-backup-'));
  const now = Date.UTC(2026, 10, 30, 3, 0, 5) / 1000;
  const all = [];
  for (let i = 0; i < 20; i++) all.push(`sot-${day(now - i * DAY)}.dump`);
  for (const f of [...all, 'notes.txt', 'sot-latest.txt', `.sot-${day(now)}.dump.part`]) {
    fs.writeFileSync(path.join(dir, f), 'x');
  }
  const kept = prune(dir, now);
  assert.deepStrictEqual(kept, [...all.slice(0, 14), 'notes.txt', 'sot-latest.txt'].sort());
  fs.rmSync(dir, { recursive: true });
});

test('backup.sh writes dumps 0600 and stops on SIGTERM', () => {
  const text = fs.readFileSync(BACKUP, 'utf8');
  assert.match(text, /^umask 077$/m);
  assert.match(text, /^trap 'exit 0' TERM INT$/m);
  assert.match(text, /sleep "\$wait" &\n\s*wait \$!/);
});

test('KEEP_DAYS overrides how many days are kept', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sot-backup-'));
  const now = Date.UTC(2026, 0, 2, 3, 0, 0) / 1000;
  const all = [];
  for (let i = 0; i < 5; i++) all.push(`sot-${day(now - i * DAY)}.dump`);
  for (const f of all) fs.writeFileSync(path.join(dir, f), 'x');
  assert.deepStrictEqual(prune(dir, now, { KEEP_DAYS: '3' }), all.slice(0, 3).sort());
  fs.rmSync(dir, { recursive: true });
});

test('the restore writes a new epoch the way the core migration makes it', () => {
  const text = fs.readFileSync(RESTORE, 'utf8');
  assert.match(text, /update sot_core\.meta set value = gen_random_uuid\(\)::text where key = 'epoch'/);
  assert.match(text, /if not found then raise exception/, 'an update of 0 rows must fail the restore');
  assert.match(text, /pg_restore --clean --if-exists/);
  assert.match(text, /docker compose stop sot/);
  assert.match(text, /docker compose start sot/);
});

test('the restore refuses to run with no argument or a missing file', () => {
  const cases = [
    [[], /^usage: .*sot-restore\.sh <dump file>$/m],
    [['/nonexistent/sot-2026-01-01.dump'], /^sot-restore: no such file: \/nonexistent\/sot-2026-01-01\.dump$/m],
  ];
  // Root reads every file, so the unreadable case only runs as another user.
  let dir = null;
  if (process.getuid() !== 0) {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sot-restore-'));
    const locked = path.join(dir, 'sot-2026-01-01.dump');
    fs.writeFileSync(locked, 'x', { mode: 0o000 });
    cases.push([[locked], /^sot-restore: cannot read .*\(the dumps are root's: run with sudo\)$/m]);
  }
  for (const [args, message] of cases) {
    const r = spawnSync('/bin/bash', [RESTORE, ...args], { encoding: 'utf8' });
    assert.strictEqual(r.error, undefined, String(r.error));
    assert.strictEqual(r.status, 2, `exit for ${JSON.stringify(args)}: ${r.status}, ${r.stderr}`);
    assert.match(r.stderr, message);
  }
  if (dir) fs.rmSync(dir, { recursive: true });
});
