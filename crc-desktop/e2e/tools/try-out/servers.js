'use strict';

/* The try-out's servers, as playwright.config.js starts them, on a lane of their own: the SOT and crc-sync (the harness's
   supervisor) and crc-desktop's local server. */

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const harness = require('../../helpers/harness-env');

const LANE = 19;
const SYNC_PORT = harness.syncPortOf(LANE);
const APP_PORT = 3110 + LANE;
const SRS_PORT = 3410 + LANE;
const DESKTOP = path.join(__dirname, '..', '..', '..');
const START_MS = 120000;

const urls = { sync: `http://localhost:${SYNC_PORT}`, app: `http://localhost:${APP_PORT}` };

const up = async (url) => { try { await fetch(url); return true; } catch (_) { return false; } };

async function startServers() {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'crc-try-out-'));
  harness.seedState(stateDir);
  const run = (file, env) => spawn(process.execPath, [file], { cwd: DESKTOP, env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'inherit'] });
  const children = [
    run('e2e/helpers/sync-supervisor.js', { ...harness.syncEnv(stateDir, SYNC_PORT), CRCSYNC_SRS_PORT: String(SRS_PORT), SRS_PORT: String(SRS_PORT), E2E_STATE_DIR: stateDir }),
    run('app/server.js', { WS_PORT: String(APP_PORT), CRCSYNC_URL: urls.sync.replace('http', 'ws'), CASDOOR_CLIENT_ID: 'try-out', CASDOOR_ENDPOINT: 'http://localhost:1' }),
  ];
  const end = Date.now() + START_MS;
  while (!(await up(urls.sync) && await up(urls.app))) {
    if (children.some(c => c.exitCode !== null)) throw new Error('a server stopped while starting');
    if (Date.now() > end) throw new Error('the servers did not start');
    await new Promise((r) => setTimeout(r, 300));
  }
  return { stateDir, stop() { for (const c of children) c.kill(); fs.rmSync(stateDir, { recursive: true, force: true }); } };
}

module.exports = { startServers, up, urls, LANE, SYNC_PORT, SRS_PORT };
