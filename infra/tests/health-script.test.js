'use strict';
// sourcedcs-health (infra/nixos/modules/health/sourcedcs-health.sh, docs/wip/DES-NIXOS.md §12): every 5 minutes it
// finds the problems (containers, disk, certificates) and tells Discord only on a change: a problem once it is seen
// on two runs in a row, "resolved" when it is gone, a crash Docker recovered from at once. Run against stub `docker`,
// `df` and `sourcedcs-notify`; certificates are real ones made with openssl. Run: node --test infra/tests/*.test.js.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync, execFileSync } = require('node:child_process');

const SCRIPT = path.resolve(__dirname, '../nixos/modules/health/sourcedcs-health.sh');

// docker: `ps -aq` names one id per line of the containers file, `inspect` prints that file
// ("<name> <status> <health> <restart policy> <restart count>"). df: prints the use given in the df file.
// sourcedcs-notify: appends its text to the sent file, fails when STUB_NOTIFY_FAIL is set.
const DOCKER_STUB = `#!/usr/bin/env bash
case "$1" in
  ps) [ -s "$STUB_CONTAINERS" ] && awk '{print NR}' "$STUB_CONTAINERS"; exit 0 ;;
  inspect) cat "$STUB_CONTAINERS"; exit 0 ;;
esac
exit 1
`;
const DF_STUB = `#!/usr/bin/env bash
echo "Filesystem 1024-blocks Used Available Capacity Mounted on"
echo "/dev/vda2 100 $(cat "$STUB_DF") 0 $(cat "$STUB_DF")% /"
`;
const NOTIFY_STUB = `#!/usr/bin/env bash
[ -n "$STUB_NOTIFY_FAIL" ] && exit 1
printf '%s\\n---\\n' "$1" >> "$STUB_SENT"
`;

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdcs-health-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'docker'), DOCKER_STUB, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'df'), DF_STUB, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, 'sourcedcs-notify'), NOTIFY_STUB, { mode: 0o755 });
  const certs = path.join(dir, 'certs');
  fs.mkdirSync(path.join(certs, 'live'), { recursive: true });
  const t = {
    dir, bin, certs,
    containers: path.join(dir, 'containers'),
    df: path.join(dir, 'df'),
    sent: path.join(dir, 'sent'),
    state: path.join(dir, 'state'),
  };
  fs.writeFileSync(t.containers, '');
  fs.writeFileSync(t.df, '40');
  return t;
}

const OK = [
  '/main-website running healthy unless-stopped 0',
  '/mariadb running healthy unless-stopped 0',
  '/certbot running none no 0',
];
const containers = (t, lines) => fs.writeFileSync(t.containers, lines.length ? `${lines.join('\n')}\n` : '');

function cert(t, domain, days) {
  const d = path.join(t.certs, 'live', domain);
  fs.mkdirSync(d, { recursive: true });
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes',
    '-keyout', path.join(d, 'privkey.pem'), '-out', path.join(d, 'cert.pem'), '-days', String(days),
    '-subj', `/CN=${domain}`], { stdio: 'ignore' });
}

// One health run; returns what it sent this time (messages, in order).
function run(t, extra = {}) {
  const before = fs.existsSync(t.sent) ? fs.readFileSync(t.sent, 'utf8') : '';
  const r = spawnSync('bash', [SCRIPT], {
    encoding: 'utf8',
    env: {
      PATH: `${t.bin}:${process.env.PATH}`,
      STUB_CONTAINERS: t.containers, STUB_DF: t.df, STUB_SENT: t.sent,
      SOURCEDCS_HEALTH_STATE: t.state, SOURCEDCS_HEALTH_CERTS: t.certs, SOURCEDCS_HEALTH_DISK: '/',
      ...extra,
    },
  });
  const after = fs.existsSync(t.sent) ? fs.readFileSync(t.sent, 'utf8') : '';
  const sent = after.slice(before.length).split('\n---\n').filter(Boolean);
  return { ...r, sent };
}

test('no containers yet: nothing to tell', () => {
  const t = setup();
  for (let i = 0; i < 3; i++) {
    const r = run(t);
    assert.strictEqual(r.status, 0, r.stderr);
    assert.deepStrictEqual(r.sent, []);
  }
  fs.rmSync(t.dir, { recursive: true });
});

test('a stopped container: told on the second run, once, and resolved once', () => {
  const t = setup();
  containers(t, OK);
  assert.deepStrictEqual(run(t).sent, []);
  containers(t, ['/main-website exited none unless-stopped 0', ...OK.slice(1)]);
  assert.deepStrictEqual(run(t).sent, [], 'told on the first sighting (a deploy recreating it looks the same)');
  const second = run(t).sent;
  assert.strictEqual(second.length, 1);
  // The webhook's own name (sdcs-prod) is the sender; the text does not repeat it.
  assert.strictEqual(second[0], '🔴 main-website is down (exited)');
  assert.deepStrictEqual(run(t).sent, [], 'told twice');
  containers(t, OK);
  const back = run(t).sent;
  assert.strictEqual(back.length, 1);
  assert.strictEqual(back[0], '🟢 main-website is back');
  assert.deepStrictEqual(run(t).sent, []);
  fs.rmSync(t.dir, { recursive: true });
});

test('a container seen down once only is never told', () => {
  const t = setup();
  containers(t, ['/main-website exited none unless-stopped 0']);
  run(t);
  containers(t, OK);
  assert.deepStrictEqual(run(t).sent, []);
  assert.deepStrictEqual(run(t).sent, []);
  fs.rmSync(t.dir, { recursive: true });
});

test('unhealthy and restarting count; a container without a restart policy does not', () => {
  const t = setup();
  containers(t, [
    '/main-website running unhealthy unless-stopped 0',
    '/crc-sync restarting none always 0',
    '/certbot exited none no 0',
  ]);
  run(t);
  const [msg] = run(t).sent;
  assert.match(msg, /^🔴 main-website is unhealthy$/m);
  assert.match(msg, /^🔴 crc-sync keeps restarting$/m);
  assert.doesNotMatch(msg, /certbot/);
  fs.rmSync(t.dir, { recursive: true });
});

test('the disk above 85 % is a problem', () => {
  const t = setup();
  fs.writeFileSync(t.df, '86');
  run(t);
  const [msg] = run(t).sent;
  assert.strictEqual(msg, '🔴 disk / is 86 % full');
  fs.writeFileSync(t.df, '85');
  assert.strictEqual(run(t).sent[0], '🟢 disk / is below 85 % again');
  fs.rmSync(t.dir, { recursive: true });
});

test('a certificate within 14 days of expiry is a problem; one with 60 days is not', () => {
  const t = setup();
  cert(t, 'wiki.example.org', 10);
  cert(t, 'example.org', 60);
  run(t);
  const [msg] = run(t).sent;
  assert.match(msg, /^🔴 certificate wiki\.example\.org expires in [0-9]+ days$/);
  assert.doesNotMatch(msg, /certificate example\.org /);
  fs.rmSync(t.dir, { recursive: true });
});

test('a crash Docker recovered from is told at once, as an event', () => {
  const t = setup();
  containers(t, OK);
  run(t);
  containers(t, ['/main-website running healthy unless-stopped 2', ...OK.slice(1)]);
  const [msg] = run(t).sent;
  assert.strictEqual(msg, '🟠 main-website crashed and Docker restarted it (2 times since the last check)');
  containers(t, ['/main-website running healthy unless-stopped 3', ...OK.slice(1)]);
  assert.strictEqual(run(t).sent[0], '🟠 main-website crashed and Docker restarted it (once since the last check)');
  assert.deepStrictEqual(run(t).sent, []);
  fs.rmSync(t.dir, { recursive: true });
});

test('a message that could not be sent is sent on the next run', () => {
  const t = setup();
  containers(t, ['/main-website exited none unless-stopped 0']);
  run(t);
  const failed = run(t, { STUB_NOTIFY_FAIL: '1' });
  assert.notStrictEqual(failed.status, 0, 'a failed notify looked fine');
  const [msg] = run(t).sent;
  assert.strictEqual(msg, '🔴 main-website is down (exited)');
  fs.rmSync(t.dir, { recursive: true });
});
