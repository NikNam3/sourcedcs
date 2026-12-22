'use strict';

/* Starts the harness's SOT, then crc-sync, for the Playwright run, and restarts crc-sync, on a clean state directory,
 * whenever it exits with 75 (the test reset hook, crc-sync/src/test-reset.js). Any other crc-sync exit ends the
 * supervisor with the same code, so a crash is a crash.
 *
 * The SOT (sot/tools/harness-server.ts, on PGlite) listens on syncPort + 300 and reads the sim from the fake DCS port;
 * crc-sync gets the theater and the mission time only from it. It is started first and kept across crc-sync's resets.
 * Once it listens, refdata/ is imported into it as app admin (sot/tools/import-reference.ts), since crc-sync gets the
 * theaters and airfields only from the SOT, then the station frequencies (sot/tools/import-frequencies.ts, on the SOT's
 * fixtures, crc-sync docs/adr/0171), since crc-sync has no frequency of its own, and one airspace of each kind (airspaces.js),
 * sent as the website does, and the stereo routes (sot/tests/fixtures/routes, put as admin). A failed import stops the supervisor
 * with the tool's message, exit 1. The SOT, and so the frequencies, outlive crc-sync's resets: a spec that changes a
 * frequency puts it back.
 * If the SOT exits, the supervisor stops crc-sync and exits 1. A signal stops both.
 *
 * Used as the webServer command in playwright.config.js; the environment is the one the config
 * builds (state paths, DCS/SRS pointed at closed ports) plus CRCSYNC_TEST_RESET=1.
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { createSotClient } = require('../../../sot-client');
const { seedAirspaces } = require('./airspaces');

const { SYNC_DIR, SOT_DIR, REFDATA_DIR, FREQUENCY_FIXTURES, STEREO_FIXTURE, SOT_PID_FILE, SOT_WEB_KEY, SOT_ADMIN_KEY, sotEnv, importEnv, sotPort, wipeState } = require('./harness-env');
const RESET_EXIT_CODE = 75;
const SOT_START_MS = 30000;
const SYNC_PORT = Number(process.env.PORT);
let child = null;
let sot = null;
let importer = null;
let stopping = false;

// The inherited environment without any SOT_* (a developer's SOT_KEY_*, SOT_URL or database URL), plus `own`.
function withoutSot(own) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('SOT_')));
  return { ...env, ...own };
}

async function waitForSot() {
  const end = Date.now() + SOT_START_MS;
  while (Date.now() < end) {
    if (!sot) throw new Error('the harness SOT exited before it listened');
    try { if ((await fetch(`http://127.0.0.1:${sotPort(SYNC_PORT)}/healthz`)).ok) return; } catch (_) { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`the harness SOT did not listen on ${sotPort(SYNC_PORT)} within ${SOT_START_MS} ms`);
}

function startSot() {
  sot = spawn(process.execPath, ['tools/harness-server.ts'], { cwd: SOT_DIR, stdio: 'inherit', env: withoutSot(sotEnv(SYNC_PORT)) });
  fs.writeFileSync(path.join(process.env.E2E_STATE_DIR, SOT_PID_FILE), String(sot.pid));
  sot.once('exit', (code, signal) => {
    sot = null;
    if (stopping) return;
    console.error(`sync-supervisor: the harness SOT exited (${signal || code}): stopping crc-sync`);
    stopAll(1);
  });
}

// Runs one of the SOT's import tools against the fresh SOT. Resolves when it exits 0; otherwise rejects with what it printed.
function importTool(what, args) {
  return new Promise((resolve, reject) => {
    const tool = spawn(process.execPath, args, {
      cwd: SOT_DIR, stdio: ['ignore', 'pipe', 'pipe'], env: withoutSot(importEnv(SYNC_PORT)),
    });
    importer = tool;
    let output = '';
    tool.stdout.on('data', (d) => { output += d; });
    tool.stderr.on('data', (d) => { output += d; });
    tool.once('error', reject);
    tool.once('exit', (code, signal) => {
      importer = null;
      if (stopping) return; // stopAll killed it and exits itself
      if (code === 0) resolve();
      else reject(new Error(`the ${what} import failed (${signal || code}):\n${output.trim()}`));
    });
  });
}

const importReference = () => importTool('reference', ['tools/import-reference.ts', REFDATA_DIR]);
const fixture = (name) => path.join(FREQUENCY_FIXTURES, name);
const importFrequencies = () => importTool('frequency', ['tools/import-frequencies.ts',
  '--efsp', fixture('efsp-frequencies.json'), '--apt', fixture('apt-config.json'), '--facility', fixture('efsp-facility-incirlik.json')]);

function putAirspaces() {
  const web = createSotClient({ baseUrl: `http://127.0.0.1:${sotPort(SYNC_PORT)}`, appKey: SOT_WEB_KEY });
  return seedAirspaces((body) => web.send('airspaces', 'all', body, { sub: 'e2e-harness', name: 'E2E HARNESS' }));
}

// The stereo routes, one admin put each (the RUNBOOK's "Stereo routes", by hand on the server).
async function putStereoRoutes() {
  const admin = createSotClient({ baseUrl: `http://127.0.0.1:${sotPort(SYNC_PORT)}`, appKey: SOT_ADMIN_KEY });
  for (const { key, record } of JSON.parse(fs.readFileSync(STEREO_FIXTURE, 'utf8'))) {
    const sent = await admin.send('routes', 'stereo', { op: 'put', key, record }, { sub: 'e2e-harness', name: 'E2E HARNESS' });
    if (!sent.ok) throw new Error(`stereo route ${key}: ${sent.status} ${sent.error}`);
  }
}

function run() {
  child = spawn(process.execPath, ['server.js'], { cwd: SYNC_DIR, stdio: 'inherit', env: { ...process.env, CRCSYNC_TEST_RESET: '1' } });
  child.once('exit', (code, signal) => {
    child = null;
    if (stopping) return;
    if (code === RESET_EXIT_CODE) { wipeState(process.env.E2E_STATE_DIR); run(); return; }
    stopAll(signal ? 1 : code);
  });
}

// Stops whatever still runs, then exits with `code`.
function stopAll(code, sig = 'SIGTERM') {
  stopping = true;
  const running = [child, importer, sot].filter(Boolean);
  if (running.length === 0) process.exit(code);
  let left = running.length;
  for (const p of running) {
    p.once('exit', () => { left -= 1; if (left === 0) process.exit(code); });
    p.kill(sig);
  }
}

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => stopAll(0, sig));

startSot();
waitForSot().then(importReference).then(importFrequencies).then(putAirspaces).then(putStereoRoutes).then(run, (err) => { console.error(`sync-supervisor: ${err.message}`); stopAll(1); });
