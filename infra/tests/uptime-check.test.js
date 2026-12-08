'use strict';
// The outside check (infra/uptime/check.js, .github/workflows/uptime.yml, docs/wip/DES-NIXOS.md §12): every 15 min
// from GitHub, the public URLs and the RIPE Atlas pings, told to Discord only when the problem list changed.
// check() gets fetch and sleep injected; no network here. Run: node --test infra/tests/*.test.js.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const repo = path.join(__dirname, '..', '..');
const { check } = require('../uptime/check.js');

const noSleep = async () => {};
// A fake fetch: answers per URL from a table of queued responses ({status}, {json}, or 'timeout').
function fakeFetch(table) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    const queue = table[url] || table[url.split('?')[0]];
    assert.ok(queue, `unexpected fetch ${url}`);
    const r = queue.length > 1 ? queue.shift() : queue[0];
    if (r === 'timeout') throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
    return { status: r.status ?? 200, json: async () => r.json };
  };
  fn.calls = calls;
  return fn;
}
const A = 'https://a.example/health';
const B = 'https://b.example/';
const ATLAS = 'https://atlas.ripe.net/api/v2/measurements/42/status-check';

test('every URL below 400 and Atlas quiet: no problem, no message', async () => {
  const fetch = fakeFetch({ [A]: [{ status: 200 }], [B]: [{ status: 301 }], [ATLAS]: [{ json: { global_alert: false } }] });
  const r = await check({ targets: { urls: [A, B], atlas: [42] }, fetch, sleep: noSleep, previous: [] });
  assert.deepStrictEqual(r.problems, []);
  assert.strictEqual(r.message, null);
  assert.ok(fetch.calls.some((u) => u.startsWith(`${ATLAS}?`) && u.includes('permitted_total_alerts=2')));
});

test('a 503 that answers on the retry is not a problem', async () => {
  const fetch = fakeFetch({ [A]: [{ status: 503 }, { status: 200 }] });
  const r = await check({ targets: { urls: [A], atlas: [] }, fetch, sleep: noSleep, previous: [] });
  assert.deepStrictEqual(r.problems, []);
});

test('a 503 twice, or a timeout twice, is a problem naming the URL', async () => {
  const fetch = fakeFetch({ [A]: [{ status: 503 }], [B]: ['timeout'] });
  const r = await check({ targets: { urls: [A, B], atlas: [] }, fetch, sleep: noSleep, previous: [] });
  assert.deepStrictEqual(r.problems, [`${A} answered 503`, `${B} did not answer within 10 s`]);
  assert.match(r.message, /^🔴 seen from outside: https:\/\/a\.example\/health answered 503$/m);
  assert.match(r.message, /^🔴 seen from outside: https:\/\/b\.example\/ did not answer/m);
  assert.doesNotMatch(r.message, /sdcs-prod/, 'the webhook name is the sender already');
});

test('an Atlas global alert is a problem; Atlas itself failing is only a note', async () => {
  const alert = await check({
    targets: { urls: [], atlas: [42] }, sleep: noSleep, previous: [],
    fetch: fakeFetch({ [ATLAS]: [{ json: { global_alert: true } }] }),
  });
  assert.deepStrictEqual(alert.problems, ['RIPE Atlas measurement 42: the server does not answer pings']);
  const down = await check({
    targets: { urls: [], atlas: [42] }, sleep: noSleep, previous: [],
    fetch: fakeFetch({ [ATLAS]: [{ status: 500 }] }),
  });
  assert.deepStrictEqual(down.problems, []);
  assert.match(down.notes.join('\n'), /Atlas measurement 42/);
  assert.strictEqual(down.message, null);
});

test('the same problems as last time: no message; a change: one listing both', async () => {
  const fetch = () => fakeFetch({ [A]: [{ status: 503 }], [B]: [{ status: 200 }] });
  const same = await check({ targets: { urls: [A, B], atlas: [] }, fetch: fetch(), sleep: noSleep, previous: [`${A} answered 503`] });
  assert.strictEqual(same.message, null);
  const changed = await check({ targets: { urls: [A, B], atlas: [] }, fetch: fetch(), sleep: noSleep, previous: [`${B} answered 502`] });
  assert.strictEqual(changed.message,
    '🔴 seen from outside: https://a.example/health answered 503\n🟢 seen from outside: https://b.example/ answers again');
});

test('an Atlas alert that is gone reads as answering pings again', async () => {
  const atlasDown = 'RIPE Atlas measurement 42: the server does not answer pings';
  const r = await check({
    targets: { urls: [], atlas: [42] }, sleep: noSleep, previous: [atlasDown],
    fetch: fakeFetch({ [ATLAS]: [{ json: { global_alert: false } }] }),
  });
  assert.strictEqual(r.message, '🟢 seen from outside: RIPE Atlas measurement 42: the server answers pings again');
});

test('targets.json names the six public URLs', () => {
  const t = JSON.parse(fs.readFileSync(path.join(repo, 'infra/uptime/targets.json'), 'utf8'));
  assert.deepStrictEqual(t.urls, [
    'https://sourcedcs.page/api/health',
    'https://wiki.sourcedcs.page/',
    'https://auth.sourcedcs.page/',
    'https://ato.sourcedcs.page/',
    'https://asacs.sourcedcs.page/js/config.js',
    'https://perf.sourcedcs.page/f16/',
  ]);
  assert.ok(Array.isArray(t.atlas) && t.atlas.every(Number.isInteger));
});

test('uptime.yml: every 15 min and by hand, the webhook secret, the state kept in the cache', () => {
  const wf = fs.readFileSync(path.join(repo, '.github/workflows/uptime.yml'), 'utf8');
  assert.match(wf, /cron: '\*\/15 \* \* \* \*'/);
  assert.match(wf, /^ {2}workflow_dispatch:/m);
  assert.match(wf, /DISCORD_WEBHOOK_URL: \$\{\{ secrets\.DISCORD_WEBHOOK_URL \}\}/);
  assert.match(wf, /uses: actions\/cache\/restore@v4/);
  assert.match(wf, /uses: actions\/cache\/save@v4/);
  assert.match(wf, /node infra\/uptime\/check\.js --state /);
});

test('atlas-create asks for a 5-minute ping of sourcedcs.page from 10 probes, 4 or 6 only', () => {
  const { request } = require('../uptime/atlas-create.js');
  const r = request(4);
  assert.deepStrictEqual(r.probes, [{ requested: 10, type: 'area', value: 'WW' }]);
  assert.strictEqual(r.is_oneoff, false);
  const d = r.definitions[0];
  assert.deepStrictEqual({ type: d.type, af: d.af, target: d.target, interval: d.interval },
    { type: 'ping', af: 4, target: 'sourcedcs.page', interval: 300 });
  assert.strictEqual(request(6).definitions[0].af, 6);
  assert.throws(() => request(5), /--af must be 4 or 6/);
});
