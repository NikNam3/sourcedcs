'use strict';
// One secrets file (docs/wip/DES-NIXOS.md, R2): the wiki's LocalSettings.php is tracked and reads every secret from
// the environment, compose hands those from .env to both wiki containers, and a missing one stops the wiki instead of
// running with an empty password. Run: node --test infra/tests/*.test.js. Reads the files as text.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const repo = path.join(__dirname, '..', '..');
const SETTINGS = 'infra/mediawiki/LocalSettings.php';
const KEYS = ['WIKI_DB_PASSWORD', 'WIKI_SECRET_KEY', 'WIKI_UPGRADE_KEY', 'WIKI_OIDC_CLIENT_SECRET'];
const settings = () => fs.readFileSync(path.join(repo, SETTINGS), 'utf8');
const compose = fs.readFileSync(path.join(repo, 'infra/docker-compose.yml'), 'utf8');

// A service's own lines (everything indented under `  <name>:`).
function service(name) {
  const lines = compose.split('\n');
  const start = lines.indexOf(`  ${name}:`);
  assert.notStrictEqual(start, -1, `compose has no service ${name}`);
  const out = [];
  for (const line of lines.slice(start + 1)) {
    if (/^ {2}\S/.test(line) || /^\S/.test(line)) break;
    out.push(line);
  }
  return out;
}

test('LocalSettings.php is in the repo', () => {
  assert.ok(fs.existsSync(path.join(repo, SETTINGS)), `${SETTINGS} is missing`);
  const r = spawnSync('git', ['ls-files', '--error-unmatch', SETTINGS], { cwd: repo, encoding: 'utf8' });
  assert.strictEqual(r.status, 0, `${SETTINGS} is not tracked`);
});

test('its secrets come from the environment', () => {
  const s = settings();
  assert.match(s, /\$wgDBpassword\s*=\s*\$?\w*\(?\s*'WIKI_DB_PASSWORD'/);
  assert.match(s, /\$wgSecretKey\s*=\s*\$?\w*\(?\s*'WIKI_SECRET_KEY'/);
  assert.match(s, /\$wgUpgradeKey\s*=\s*\$?\w*\(?\s*'WIKI_UPGRADE_KEY'/);
  assert.match(s, /'clientSecret'\s*=>\s*\$?\w*\(?\s*'WIKI_OIDC_CLIENT_SECRET'/);
  for (const v of ['wgDBpassword', 'wgSecretKey', 'wgUpgradeKey']) {
    assert.ok(!new RegExp(`\\$${v}\\s*=\\s*["']`).test(s), `$${v} is assigned a string literal`);
  }
  assert.ok(!/'clientSecret'\s*=>\s*["']/.test(s), 'clientSecret is a string literal');
});

test('a missing secret stops the wiki', () => {
  const s = settings();
  assert.match(s, /getenv\(/);
  assert.match(s, /throw new RuntimeException\(/);
});

test('compose passes them to both wiki services', () => {
  for (const name of ['mediawiki', 'mediawiki-jobs']) {
    const lines = service(name);
    for (const k of KEYS) {
      assert.ok(lines.some((l) => l.trim() === `- ${k}=\${${k}}`), `${name} lacks ${k}`);
    }
  }
});

test('.env.example names the new keys', () => {
  const env = fs.readFileSync(path.join(repo, '.env.example'), 'utf8');
  for (const k of ['WIKI_SECRET_KEY', 'WIKI_UPGRADE_KEY', 'WIKI_OIDC_CLIENT_SECRET']) {
    assert.match(env, new RegExp(`^${k}=$`, 'm'), `.env.example lacks ${k}=`);
  }
});

test('PHP errors are logged, never shown to a visitor', () => {
  const df = fs.readFileSync(path.join(repo, 'infra/mediawiki/Dockerfile'), 'utf8');
  assert.match(df, /display_errors\s*=\s*Off/, 'the wiki image does not turn display_errors off');
});
