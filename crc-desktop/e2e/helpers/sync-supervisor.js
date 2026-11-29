'use strict';

/* Starts the harness's SOT, then crc-sync, for the Playwright run, and restarts crc-sync, on a clean state directory,
 * whenever it exits with 75 (the test reset hook, crc-sync/src/test-reset.js). Any other crc-sync exit ends the
 * supervisor with the same code, so a crash is a crash.
 *
 * The SOT (sot/tools/harness-server.ts, on PGlite) listens on syncPort + 300 and reads the sim from the fake DCS port;
 * crc-sync gets the theater and the mission time only from it. It is started first and kept across crc-sync's resets.
 * If it exits, the supervisor stops crc-sync and exits 1. A signal stops both.
 *
 * Used as the webServer command in playwright.config.js; the environment is the one the config
 * builds (state paths, DCS/SRS pointed at closed ports) plus CRCSYNC_TEST_RESET=1.
 */

const { spawn } = require('child_process');

const { SYNC_DIR, SOT_DIR, sotEnv, sotPort, wipeState } = require('./harness-env');
const RESET_EXIT_CODE = 75;
const SOT_START_MS = 30000;
const SYNC_PORT = Number(process.env.PORT);
let child = null;
let sot = null;
let stopping = false;

// The SOT's environment: the inherited one without any SOT_* (a developer's SOT_KEY_* or database URL), plus the harness's.
function sotProcessEnv() {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('SOT_')));
  return { ...env, ...sotEnv(SYNC_PORT) };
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
  sot = spawn(process.execPath, ['tools/harness-server.ts'], { cwd: SOT_DIR, stdio: 'inherit', env: sotProcessEnv() });
  sot.once('exit', (code, signal) => {
    sot = null;
    if (stopping) return;
    console.error(`sync-supervisor: the harness SOT exited (${signal || code}): stopping crc-sync`);
    stopAll(1);
  });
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
  const running = [child, sot].filter(Boolean);
  if (running.length === 0) process.exit(code);
  let left = running.length;
  for (const p of running) {
    p.once('exit', () => { left -= 1; if (left === 0) process.exit(code); });
    p.kill(sig);
  }
}

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => stopAll(0, sig));

startSot();
waitForSot().then(run, (err) => { console.error(`sync-supervisor: ${err.message}`); stopAll(1); });
