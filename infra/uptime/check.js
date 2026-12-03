'use strict';
// The outside check (docs/wip/DES-NIXOS.md §12), run every 15 minutes by .github/workflows/uptime.yml:
//   - every URL in targets.json must answer below 400 within 10 s; a failure is tried again after 30 s;
//   - every RIPE Atlas ping measurement in targets.json must not be in global alert (more than 2 probes failing);
//     Atlas itself not answering is a note, not an outage.
// Discord hears only a change: 🔴 for a new problem, 🟢 for one that is gone. The last run's problems are a JSON
// file (--state), kept between runs by actions/cache; it is written only when there was nothing to send or the
// message went out. No dependencies: Node 22's fetch.
//
//   node infra/uptime/check.js --state <file> [--dry-run]     (DISCORD_WEBHOOK_URL in the environment)
const fs = require('node:fs');
const path = require('node:path');

const TIMEOUT_MS = 10_000;
const RETRY_MS = 30_000;
const ATLAS = 'https://atlas.ripe.net/api/v2/measurements';

async function probe(url, fetch) {
  try {
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
    return res.status < 400 ? null : `${url} answered ${res.status}`;
  } catch (e) {
    return e.name === 'TimeoutError' ? `${url} did not answer within 10 s` : `${url} failed: ${e.cause?.code || e.message}`;
  }
}

async function atlas(id, fetch) {
  const url = `${ATLAS}/${id}/status-check?permitted_total_alerts=2`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.status !== 200) return { note: `RIPE Atlas measurement ${id}: status check answered ${res.status}` };
    const body = await res.json();
    return body.global_alert ? { problem: `RIPE Atlas measurement ${id}: the server does not answer pings` } : {};
  } catch (e) {
    return { note: `RIPE Atlas measurement ${id}: status check failed: ${e.message}` };
  }
}

async function check({ targets, fetch, sleep, previous }) {
  const problems = [];
  const notes = [];
  const first = await Promise.all(targets.urls.map((u) => probe(u, fetch)));
  if (first.some(Boolean)) await sleep(RETRY_MS);
  for (let i = 0; i < targets.urls.length; i++) {
    if (!first[i]) continue;
    const again = await probe(targets.urls[i], fetch);
    if (again) problems.push(again);
  }
  for (const id of targets.atlas) {
    const r = await atlas(id, fetch);
    if (r.problem) problems.push(r.problem);
    if (r.note) notes.push(r.note);
  }
  const down = problems.filter((p) => !previous.includes(p));
  const back = previous.filter((p) => !problems.includes(p));
  const message = down.length || back.length
    ? [...down.map((p) => `🔴 seen from outside: ${p}`), ...back.map((p) => `🟢 seen from outside: ${fixed(p)}`)].join('\n')
    : null;
  return { problems, notes, message };
}

// A problem that is gone, said the right way round.
function fixed(problem) {
  if (problem.startsWith('RIPE Atlas')) return problem.replace(/does not answer pings$/, 'answers pings again');
  return `${problem.split(' ')[0]} answers again`;
}

async function post(webhook, text) {
  const res = await fetch(webhook, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: text.slice(0, 1900), allowed_mentions: { parse: [] } }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`the webhook answered ${res.status}`);
}

async function main(argv) {
  const at = argv.indexOf('--state');
  const stateFile = at >= 0 ? argv[at + 1] : null;
  const dryRun = argv.includes('--dry-run');
  if (!stateFile && !dryRun) throw new Error('usage: check.js --state <file> [--dry-run]');
  const targets = JSON.parse(fs.readFileSync(path.join(__dirname, 'targets.json'), 'utf8'));
  let previous = [];
  if (stateFile && fs.existsSync(stateFile)) previous = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
  const r = await check({ targets, fetch, sleep: (ms) => new Promise((ok) => setTimeout(ok, ms)), previous });
  for (const n of r.notes) console.log(`note: ${n}`);
  console.log(r.problems.length ? r.problems.map((p) => `problem: ${p}`).join('\n') : 'no problems');
  if (dryRun) return;
  if (r.message) {
    const webhook = process.env.DISCORD_WEBHOOK_URL;
    if (!webhook) {
      console.log(`no DISCORD_WEBHOOK_URL: not sent:\n${r.message}`);
      return;
    }
    await post(webhook, r.message);
    console.log('sent');
  }
  fs.writeFileSync(stateFile, JSON.stringify(r.problems));
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`uptime check: ${e.message}`);
    process.exit(1);
  });
}

module.exports = { check };
