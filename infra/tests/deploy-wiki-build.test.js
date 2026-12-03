'use strict';
// The wiki's image is built on the server (infra/mediawiki/Dockerfile), not pulled, so the deploy must build it:
// on 2026-12-03 the R2 deploy recreated the wiki from the old image and its display_errors=Off never arrived
// (DES-NIXOS). Run: node --test infra/tests/*.test.js. Reads deploy.yml as text.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const repo = path.join(__dirname, '..', '..');
const deploy = fs.readFileSync(path.join(repo, '.github/workflows/deploy.yml'), 'utf8');
const script = deploy.slice(deploy.indexOf('          script: |'));
const lines = script.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));

test('every deploy path builds the wiki images before it starts the stack', () => {
  const ups = lines.map((l, i) => [l, i]).filter(([l]) => /^docker compose up -d\b/.test(l));
  assert.strictEqual(ups.length, 2, 'the held and the normal path');
  for (const [, i] of ups) {
    const before = lines.slice(0, i);
    const build = before.findLastIndex((l) => /^docker compose build\b/.test(l));
    assert.notStrictEqual(build, -1, `no docker compose build before: ${lines[i]}`);
    assert.match(before[build], /\bmediawiki\b/);
    assert.match(before[build], /\bmediawiki-jobs\b/);
  }
});

test('a failed wiki build warns and the deploy goes on with the running image', () => {
  // Like the pull of third-party images: one registry hiccup on the wiki's base image must not stop every deploy.
  for (const l of lines.filter((x) => /^docker compose build\b/.test(x))) {
    assert.match(l, /\|\| echo "::warning::/, `a failed build stops the deploy under set -e: ${l}`);
  }
});

test('a change to the wiki starts a deploy on main and dev', () => {
  const on = deploy.slice(deploy.indexOf('\non:'), deploy.indexOf('\nconcurrency:'));
  assert.match(on, /\n {2}push:\n {4}branches: \[main, dev\]\n {4}paths:\n {6}- 'infra\/mediawiki\/\*\*'/);
  const cond = deploy.slice(deploy.indexOf('    if: |'), deploy.indexOf('    environment:'));
  assert.match(cond, /github\.event_name == 'push' && \(github\.ref_name == 'main' \|\| github\.ref_name == 'dev'\)/);
});
