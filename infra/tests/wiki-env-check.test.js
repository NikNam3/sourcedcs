'use strict';
// infra/scripts/check-wiki-env.sh, run on the server before the R2 deploy (infra/RUNBOOK.md, "Wiki secrets in .env"):
// every wiki key in .env must equal the old LocalSettings.php's value, and WIKI_DB_PASSWORD must log in as wikiuser.
// Found in the laptop rehearsal (DES-NIXOS §13): prod's .env WIKI_DB_PASSWORD was not the wiki's real password.
// It prints names and ok/DIFFERENT only, never a value. Run against a stub `docker`: node --test infra/tests/*.test.js.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.resolve(__dirname, '../scripts/check-wiki-env.sh');
const REAL = { db: 'db-pass-real', key: 'secret-key-real', up: 'upgrade-real', oidc: 'oidc-real' };

// docker exec: wikiuser logs in only with the password in STUB_DB_PASSWORD.
const DOCKER_STUB = `#!/usr/bin/env bash
[ "$1" = exec ] || exit 1
for a in "$@"; do case "$a" in P=*) p="\${a#P=}" ;; esac; done
[ "$p" = "$STUB_DB_PASSWORD" ]
`;

function setup(env) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdcs-wikienv-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'docker'), DOCKER_STUB, { mode: 0o755 });
  const old = path.join(dir, 'LocalSettings.php');
  fs.writeFileSync(old, `<?php
$wgDBpassword = "${REAL.db}";
$wgSecretKey = "${REAL.key}";
$wgUpgradeKey = "${REAL.up}";
$wgPluggableAuth_Config = [ 'x' => [ 'data' => [
            'clientSecret' => '${REAL.oidc}',
] ] ];
$wgCasdoorSyncClientSecret = '${REAL.oidc}';
`);
  const dotenv = path.join(dir, '.env');
  fs.writeFileSync(dotenv, Object.entries(env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');
  return { dir, bin, old, dotenv };
}

function run(t) {
  return spawnSync('bash', [SCRIPT, t.old], {
    encoding: 'utf8',
    env: { PATH: `${t.bin}:${process.env.PATH}`, SOURCEDCS_DOTENV: t.dotenv, STUB_DB_PASSWORD: REAL.db },
  });
}

const GOOD = {
  WIKI_DB_PASSWORD: REAL.db, WIKI_SECRET_KEY: REAL.key, WIKI_UPGRADE_KEY: REAL.up, WIKI_OIDC_CLIENT_SECRET: REAL.oidc,
};

test('all four keys right: ok, exit 0', () => {
  const t = setup(GOOD);
  const r = run(t);
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /WIKI_DB_PASSWORD: ok/);
  assert.match(r.stdout, /wikiuser logs in with WIKI_DB_PASSWORD: ok/);
  assert.match(r.stdout, /all wiki keys match/);
  fs.rmSync(t.dir, { recursive: true });
});

test('a wrong WIKI_DB_PASSWORD fails twice over and names the key; no value is printed', () => {
  const t = setup({ ...GOOD, WIKI_DB_PASSWORD: 'stale-pass' });
  const r = run(t);
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stdout, /WIKI_DB_PASSWORD: DIFFERENT/);
  assert.match(r.stdout, /wikiuser logs in with WIKI_DB_PASSWORD: DENIED/);
  for (const v of [...Object.values(REAL), 'stale-pass']) {
    assert.ok(!(r.stdout + r.stderr).includes(v), `a value is in the output`);
  }
  fs.rmSync(t.dir, { recursive: true });
});

test('a missing key fails and names it', () => {
  const { WIKI_UPGRADE_KEY, ...rest } = GOOD;
  const t = setup(rest);
  const r = run(t);
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stdout, /WIKI_UPGRADE_KEY: missing from/);
  fs.rmSync(t.dir, { recursive: true });
});

test('the Casdoor sync secret differing from the OIDC one fails', () => {
  const t = setup(GOOD);
  fs.writeFileSync(t.old, fs.readFileSync(t.old, 'utf8').replace(`$wgCasdoorSyncClientSecret = '${REAL.oidc}'`, "$wgCasdoorSyncClientSecret = 'other'"));
  const r = run(t);
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stdout, /\$wgCasdoorSyncClientSecret.*DIFFERENT/);
  fs.rmSync(t.dir, { recursive: true });
});
