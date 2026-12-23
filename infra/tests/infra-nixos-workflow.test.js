// The workflow that deploys host changes (docs/wip/DES-NIXOS.md §6): it builds and checks the NixOS host on every
// change, and on main only, in the production environment, once the server exists, switches it over SSH. It never
// runs beside an app deploy, and it trusts the server's host key from the repo, never from ssh-keyscan.
// Run: node --test infra/tests/*.test.js. Reads the workflows as text, like sot-compose.test.js.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const repo = path.join(__dirname, '..', '..');
const wfPath = path.join(repo, '.github/workflows/infra-nixos.yml');
const read = (p) => fs.readFileSync(p, 'utf8');
const HOST_KEY = 'infra/nixos/hosts/sdcs-prod/ssh_host_ed25519_key.pub';

// The list under `<key>:` inside the `<event>:` block of `on:` (two-space YAML, `- 'item'` lines).
function triggerPaths(wf, event) {
  const lines = wf.split('\n');
  const start = lines.findIndex((l) => l === `  ${event}:`);
  assert.notStrictEqual(start, -1, `no on.${event}`);
  const out = [];
  let inPaths = false;
  for (const l of lines.slice(start + 1)) {
    if (/^ {2}\S/.test(l) || /^\S/.test(l)) break;
    if (/^ {4}paths:/.test(l)) { inPaths = true; continue; }
    if (inPaths && /^ {6}- /.test(l)) out.push(l.replace(/^ {6}- ['"]?|['"]?\s*$/g, ''));
    else if (inPaths && /^ {4}\S/.test(l)) inPaths = false;
  }
  return out;
}

// The `group:` expression under `concurrency:`.
function concurrencyGroup(wf) {
  const m = wf.slice(wf.indexOf('\n  deploy:')).match(/^ {4}concurrency:\n {6}group: (.+)$/m);
  assert.ok(m, 'no concurrency.group');
  return m[1].trim();
}

test('the workflow exists', () => {
  assert.ok(fs.existsSync(wfPath), '.github/workflows/infra-nixos.yml is missing');
});

test('it runs on the host files', () => {
  const wf = read(wfPath);
  for (const event of ['pull_request', 'push']) {
    const paths = triggerPaths(wf, event);
    for (const p of ['infra/nixos/**', 'flake.nix', 'flake.lock', '.github/workflows/infra-nixos.yml']) {
      assert.ok(paths.includes(p), `on.${event}.paths lacks ${p}`);
    }
  }
});

test('it builds and checks everything', () => {
  const wf = read(wfPath);
  assert.match(wf, /nix flake check/);
  assert.match(wf, /nix build[^\n]*\.#nixosConfigurations\.sdcs-prod\.config\.system\.build\.toplevel/);
});

test('it switches only from main, in production, once the host exists', () => {
  const wf = read(wfPath);
  const sw = wf.slice(wf.indexOf('  switch:'));
  assert.ok(wf.includes('  switch:'), 'no switch job');
  assert.match(sw, /environment: production/);
  const cond = (sw.match(/^ {4}if: (.+)$/m) || [])[1] || '';
  assert.match(cond, /refs\/heads\/main/);
  // hashFiles() is not allowed in a job-level if:, so the build job reports whether the key is committed.
  assert.match(cond, /needs\.build\.outputs\.host_ready == 'true'/);
  assert.ok(wf.includes(`hashFiles('${HOST_KEY}')`), `host_ready is not computed from ${HOST_KEY}`);
  assert.match(sw, /nixos-rebuild switch --flake \.#sdcs-prod --target-host deploy@/);
  assert.match(sw, /--use-remote-sudo/);
});

test('only the switch takes the deploy lock', () => {
  const wf = read(wfPath);
  const deploy = read(path.join(repo, '.github/workflows/deploy.yml'));
  // A workflow-level lock would put every PR build (pull_request's ref_name is <n>/merge, so 'main') into
  // production's group, where a newer pending run cancels an older pending Deploy.
  assert.ok(!/^concurrency:/m.test(wf), 'the whole workflow holds the deploy lock');
  const sw = wf.slice(wf.indexOf('\n  switch:'));
  const m = sw.match(/^ {4}concurrency:\n {6}(?:#.*\n {6})*group: (.+)$/m);
  assert.ok(m, 'the switch job has no concurrency.group');
  assert.strictEqual(m[1].trim(), concurrencyGroup(deploy));
  assert.match(sw, /^ {6}cancel-in-progress: false$/m);
});

test('the server key comes from the repo', () => {
  const wf = read(wfPath);
  assert.ok(wf.includes(HOST_KEY), 'known_hosts is not written from the committed host key');
  assert.ok(!wf.includes('ssh-keyscan'), 'ssh-keyscan trusts whatever answers');
});
