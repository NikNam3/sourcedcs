'use strict';
// The server's nightly off-site backup (infra/nixos/modules/backup/sourcedcs-backup.sh, docs/wip/DES-NIXOS.md §7),
// run against stub `docker` and `restic` that log their arguments. It must fail loudly on anything missing, send one
// snapshot holding everything, never forget or prune (the repository is append-only), and never put the database
// password on a command line. Run: node --test infra/tests/*.test.js (needs bash and tar).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.resolve(__dirname, '../nixos/modules/backup/sourcedcs-backup.sh');
const VOLUMES = [
  'infra_sourcedcs-web-data',
  'infra_crc-sync-state',
  'infra_mediawiki-images',
  'infra_casdoor-conf',
  'infra_certbot-certs',
];
const DB_PASSWORD = 'pw-that-must-not-leak';

// docker: `exec` prints a dump (or fails with STUB_EXEC_FAIL, or for sot-postgres only with STUB_SOT_FAIL);
// `volume inspect` names a directory under VOLROOT.
// restic: logs its arguments and the files in the directory it was given, which the script removes afterwards.
const DOCKER_STUB = `#!/usr/bin/env bash
echo "docker $*" >> "$STUB_LOG"
case "$1" in
  exec) [ -n "$STUB_EXEC_FAIL" ] && exit 1
        [ -n "$STUB_SOT_FAIL" ] && [[ " $* " == *" sot-postgres "* ]] && exit 1
        echo "-- dump"; exit 0 ;;
  volume) echo "$VOLROOT/\${@: -1}"; exit 0 ;;
esac
exit 1
`;
// curl: logs its arguments and the URL from its config file, fails with STUB_CURL_EXIT.
const CURL_STUB = `#!/usr/bin/env bash
echo "curl $*" >> "$STUB_LOG"
while [ $# -gt 0 ]; do [ "$1" = --config ] && echo "curl-url $(cat "$2")" >> "$STUB_LOG"; shift; done
exit "\${STUB_CURL_EXIT:-0}"
`;
const RESTIC_STUB = `#!/usr/bin/env bash
echo "restic $*" >> "$STUB_LOG"
echo "repo=$RESTIC_REPOSITORY" >> "$STUB_LOG"
ls "\${@: -1}" > "$STUB_STAGED"
`;

function setup({ envFile = true, healthcheck = '', dbPassword = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdcs-backup-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'docker'), DOCKER_STUB, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'restic'), RESTIC_STUB, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'curl'), CURL_STUB, { mode: 0o755 });
  const volroot = path.join(dir, 'volumes');
  for (const v of VOLUMES) {
    fs.mkdirSync(path.join(volroot, v), { recursive: true });
    fs.writeFileSync(path.join(volroot, v, 'data'), v);
  }
  const env = path.join(dir, 'restic.env');
  if (envFile) {
    fs.writeFileSync(env, 'RESTIC_REPOSITORY=rest:https://backup.invalid/sdcs-prod\nRESTIC_PASSWORD=x\n' +
      (dbPassword ? `BACKUP_DB_PASSWORD=${DB_PASSWORD}\n` : '') +
      (healthcheck ? `HEALTHCHECK_URL=${healthcheck}\n` : ''));
  }
  const dotenv = path.join(dir, 'dot.env');
  fs.writeFileSync(dotenv, 'OTHER=1\nMYSQL_ROOT_PASSWORD=root-pass-never-used\nWIKI_DB_PASSWORD=y\n');
  const staging = path.join(dir, 'staging');
  return { dir, bin, volroot, env, dotenv, staging, log: path.join(dir, 'log'), staged: path.join(dir, 'staged') };
}

function run(t, extra = {}) {
  const r = spawnSync('bash', [SCRIPT], {
    encoding: 'utf8',
    env: {
      PATH: `${t.bin}:${process.env.PATH}`,
      STUB_LOG: t.log,
      STUB_STAGED: t.staged,
      VOLROOT: t.volroot,
      SOURCEDCS_BACKUP_ENV: t.env,
      SOURCEDCS_BACKUP_STAGING: t.staging,
      SOURCEDCS_DOTENV: t.dotenv,
      ...extra,
    },
  });
  const log = fs.existsSync(t.log) ? fs.readFileSync(t.log, 'utf8') : '';
  return { ...r, log };
}

test('a missing env file fails and names it', () => {
  const t = setup({ envFile: false });
  const r = run(t);
  assert.notStrictEqual(r.status, 0);
  assert.ok(r.stderr.includes(t.env), r.stderr);
  assert.ok(!r.log.includes('restic'), 'restic ran');
  fs.rmSync(t.dir, { recursive: true });
});

test('a failed database dump stops the backup', () => {
  const t = setup();
  const r = run(t, { STUB_EXEC_FAIL: '1' });
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /mariadb/i);
  assert.ok(!r.log.includes('restic'), 'restic ran');
  fs.rmSync(t.dir, { recursive: true });
});

test('a failed SOT dump stops the backup', () => {
  const t = setup();
  const r = run(t, { STUB_SOT_FAIL: '1' });
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /the SOT dump failed/);
  assert.ok(!r.log.includes('restic'), 'restic ran');
  fs.rmSync(t.dir, { recursive: true });
});

test('the SOT dump is taken in the run, inside sot-postgres, with no password', () => {
  // The backup server is on only in the evening: sot-backup's 03:00 dump would leave the day's changes out.
  const t = setup();
  const r = run(t);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.log, /^docker exec sot-postgres pg_dump -U sot -d sot -Fc$/m);
  assert.doesNotMatch(fs.readFileSync(SCRIPT, 'utf8'), /SOT_DB_PASSWORD|PGPASSWORD|backups\/sot/);
  fs.rmSync(t.dir, { recursive: true });
});

test('a good run sends one snapshot with everything', () => {
  const t = setup();
  const r = run(t);
  assert.strictEqual(r.status, 0, r.stderr);
  const calls = r.log.split('\n').filter((l) => l.startsWith('restic '));
  assert.strictEqual(calls.length, 1, r.log);
  assert.match(calls[0], /^restic backup --host sdcs-prod --tag nightly /);
  assert.ok(r.log.includes('repo=rest:https://backup.invalid/sdcs-prod'), 'restic did not get the env file');
  const staged = fs.readFileSync(t.staged, 'utf8').trim().split('\n').sort();
  assert.deepStrictEqual(staged, ['mariadb.sql', 'sot.dump', ...VOLUMES.map((v) => `${v}.tar`)].sort());
  assert.deepStrictEqual(fs.readdirSync(t.staging), [], 'the staging directory was left behind');
  fs.rmSync(t.dir, { recursive: true });
});

test('every night stages at the same path, cleared first', () => {
  // restic finds its parent snapshot, and a retention grouped by host and paths sees one series, only when the
  // path is the same every night. A run killed before its cleanup must not leak into the next snapshot.
  const t = setup();
  fs.mkdirSync(path.join(t.staging, 'current'), { recursive: true });
  fs.writeFileSync(path.join(t.staging, 'current', 'left-from-a-killed-run'), 'x');
  const paths = [];
  for (let i = 0; i < 2; i++) {
    const r = run(t);
    assert.strictEqual(r.status, 0, r.stderr);
    paths.push(r.log.split('\n').filter((l) => l.startsWith('restic ')).pop().split(' ').pop());
    const staged = fs.readFileSync(t.staged, 'utf8');
    assert.ok(!staged.includes('left-from-a-killed-run'), 'an old run was sent again');
  }
  assert.strictEqual(paths[0], paths[1]);
  assert.strictEqual(paths[0], path.join(t.staging, 'current'));
  fs.rmSync(t.dir, { recursive: true });
});

test('a file that changes while tarred does not fail the night, a tar error does', () => {
  // GNU tar exits 1 for "file changed as we read it" (live app state), 2 for a real error.
  const t = setup();
  fs.writeFileSync(
    path.join(t.bin, 'tar'),
    '#!/usr/bin/env bash\nwhile [ "$1" != "-cf" ]; do shift; done; : > "$2"\n' +
      'echo "tar: ./x: file changed as we read it" >&2; exit "$STUB_TAR_EXIT"\n',
    { mode: 0o755 },
  );
  assert.strictEqual(run(t, { STUB_TAR_EXIT: '1' }).status, 0);
  const r = run(t, { STUB_TAR_EXIT: '2' });
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /could not tar volume infra_sourcedcs-web-data/);
  fs.rmSync(t.dir, { recursive: true });
});

test('a good backup pings healthchecks.io, after restic, the URL never on the command line', () => {
  const HC = 'https://hc-ping.invalid/uuid-that-must-not-leak';
  const t = setup({ healthcheck: HC });
  const r = run(t);
  assert.strictEqual(r.status, 0, r.stderr);
  const lines = r.log.split('\n');
  const restic = lines.findIndex((l) => l.startsWith('restic backup'));
  const curl = lines.findIndex((l) => l.startsWith('curl '));
  assert.ok(curl > restic && restic >= 0, `the ping is not after the backup:\n${r.log}`);
  assert.strictEqual(lines.filter((l) => l.startsWith('curl ')).length, 1);
  assert.ok(r.log.includes(`curl-url url = "${HC}"`), 'curl did not get the URL');
  assert.ok(!lines.find((l) => l.startsWith('curl ')).includes('uuid-that'), 'the URL is on the command line');
  fs.rmSync(t.dir, { recursive: true });
});

test('no HEALTHCHECK_URL: no ping; a failed ping does not fail the backup', () => {
  const none = setup();
  const r1 = run(none);
  assert.strictEqual(r1.status, 0, r1.stderr);
  assert.ok(!r1.log.includes('curl '), 'it pinged without a URL');
  fs.rmSync(none.dir, { recursive: true });
  const t = setup({ healthcheck: 'https://hc-ping.invalid/x' });
  const r2 = run(t, { STUB_CURL_EXIT: '6' });
  assert.strictEqual(r2.status, 0, 'a failed ping failed the backup');
  assert.match(r2.stderr, /could not ping healthchecks/);
  assert.ok(!r2.stderr.includes('hc-ping.invalid'), 'the URL is in the output');
  fs.rmSync(t.dir, { recursive: true });
});

test('it never forgets or prunes', () => {
  const text = fs.readFileSync(SCRIPT, 'utf8');
  assert.ok(!/\bforget\b/.test(text), 'the script mentions forget');
  assert.ok(!/\bprune\b/.test(text), 'the script mentions prune');
});

test('the dump runs as the read-only backup user, its password never on a command line', () => {
  // DES-NIXOS §7 (human, 2026-12-03, option b): prod's .env root password is stale, and the backup needs no root.
  const t = setup();
  const r = run(t);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(!r.log.includes(DB_PASSWORD), r.log);
  assert.match(r.log, /docker exec -e MYSQL_PWD mariadb mariadb-dump -ubackup /);
  assert.ok(!r.log.includes('root-pass-never-used'), 'the stack .env root password was used');
  assert.doesNotMatch(fs.readFileSync(SCRIPT, 'utf8'), /MYSQL_ROOT_PASSWORD|SOURCEDCS_DOTENV/);
  fs.rmSync(t.dir, { recursive: true });
});

test('no BACKUP_DB_PASSWORD in the env file fails and names it', () => {
  const t = setup({ dbPassword: false });
  const r = run(t);
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /sets no BACKUP_DB_PASSWORD/);
  assert.ok(!r.log.includes('restic backup'), 'it sent a backup anyway');
  fs.rmSync(t.dir, { recursive: true });
});

test('the unit gives the script every command it runs', () => {
  // The tests above put stubs in front of this machine's PATH, so they cannot see the unit's own PATH (backups.nix
  // `path`). On 2026-12-05 curl was missing there: the backup worked, the healthchecks.io ping never went out.
  const unit = fs.readFileSync(path.resolve(__dirname, '../nixos/modules/backups.nix'), 'utf8');
  const listed = unit.match(/path = with pkgs; \[([^\]]*)\]/);
  assert.ok(listed, 'backups.nix has no `path = with pkgs; [ ... ]`');
  const pkgs = listed[1].trim().split(/\s+/);
  const script = fs.readFileSync(SCRIPT, 'utf8');
  // Each command the script runs outside coreutils, and the package that has it.
  for (const [cmd, pkg] of Object.entries({ docker: 'docker', restic: 'restic', tar: 'gnutar', curl: 'curl' })) {
    assert.match(script, new RegExp(`(^|[!;&|(])\\s*${cmd} `, 'm'), `the script no longer runs ${cmd}: update this list`);
    assert.ok(pkgs.includes(pkg), `the script runs ${cmd}, but backups.nix's path has no ${pkg}`);
  }
  assert.ok(pkgs.includes('coreutils'), "backups.nix's path has no coreutils");
});
