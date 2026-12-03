'use strict';
// sourcedcs-notify (infra/nixos/modules/notify/sourcedcs-notify.sh, docs/wip/DES-NIXOS.md §12): one Discord message
// to the webhook in a root-only file. Run against a stub `curl` that logs what it was given. The webhook URL is a
// password: it must never reach stdout, stderr or the command line. Run: node --test infra/tests/*.test.js.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const SCRIPT = path.resolve(__dirname, '../nixos/modules/notify/sourcedcs-notify.sh');
const URL = 'https://discord.invalid/api/webhooks/1/secret-token-that-must-not-leak';

// curl: logs its arguments, the config files it was given (where the URL must be) and the body it sends.
const CURL_STUB = `#!/usr/bin/env bash
echo "ARGS $*" >> "$STUB_LOG"
while [ $# -gt 0 ]; do
  case "$1" in
    --config|-K) echo "CONFIG $(cat "$2")" >> "$STUB_LOG"; shift ;;
    --data-binary) printf '%s' "$2" > "$STUB_BODY"; shift ;;
  esac
  shift
done
exit "\${STUB_CURL_EXIT:-0}"
`;

function setup({ webhook = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdcs-notify-'));
  const bin = path.join(dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'curl'), CURL_STUB, { mode: 0o755 });
  const hook = path.join(dir, 'webhook');
  if (webhook) fs.writeFileSync(hook, `${URL}\n`);
  return { dir, bin, hook, log: path.join(dir, 'log'), body: path.join(dir, 'body') };
}

function run(t, args, extra = {}) {
  const r = spawnSync('bash', [SCRIPT, ...args], {
    encoding: 'utf8',
    env: { PATH: `${t.bin}:${process.env.PATH}`, STUB_LOG: t.log, STUB_BODY: t.body, SOURCEDCS_NOTIFY_WEBHOOK: t.hook, ...extra },
  });
  const log = fs.existsSync(t.log) ? fs.readFileSync(t.log, 'utf8') : '';
  return { ...r, log };
}

test('a missing webhook file fails and names it', () => {
  const t = setup({ webhook: false });
  const r = run(t, ['hello']);
  assert.strictEqual(r.status, 1);
  assert.match(r.stderr, new RegExp(`no webhook in ${t.hook}`));
  assert.match(r.stderr, /hello/, 'the text is not kept in the journal');
  assert.strictEqual(r.log, '', 'it called curl anyway');
  fs.rmSync(t.dir, { recursive: true });
});

test('a message is posted as JSON, quotes and newlines intact, mentions off', () => {
  const t = setup();
  const text = 'sdcs-prod: "main-website" is unhealthy\nsecond line';
  const r = run(t, [text]);
  assert.strictEqual(r.status, 0, r.stderr);
  const body = JSON.parse(fs.readFileSync(t.body, 'utf8'));
  assert.strictEqual(body.content, text);
  assert.deepStrictEqual(body.allowed_mentions, { parse: [] });
  assert.match(r.log, /CONFIG url = "https:\/\/discord\.invalid\/api\/webhooks\/1\/secret-token-that-must-not-leak"/);
  fs.rmSync(t.dir, { recursive: true });
});

test('a long message is cut to 1,900 characters', () => {
  const t = setup();
  const r = run(t, ['x'.repeat(5000)]);
  assert.strictEqual(r.status, 0, r.stderr);
  assert.strictEqual(JSON.parse(fs.readFileSync(t.body, 'utf8')).content.length, 1900);
  fs.rmSync(t.dir, { recursive: true });
});

test('the webhook URL is never on the command line or in the output', () => {
  const t = setup();
  const ok = run(t, ['hello']);
  const failed = run(t, ['hello'], { STUB_CURL_EXIT: '22' });
  assert.notStrictEqual(failed.status, 0, 'a failed post looked sent');
  for (const r of [ok, failed]) {
    assert.ok(!r.stdout.includes('secret-token'), 'the URL is in stdout');
    assert.ok(!r.stderr.includes('secret-token'), 'the URL is in stderr');
  }
  for (const line of ok.log.split('\n').filter((l) => l.startsWith('ARGS '))) {
    assert.ok(!line.includes('secret-token'), 'the URL is on the command line');
  }
  fs.rmSync(t.dir, { recursive: true });
});
