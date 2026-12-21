import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';

// DATA-2 (H88): every tuning default lives in config/*.json. A missing or invalid
// shipped file is a startup error that names it; no code literal stands in.
const ROOT = new URL('..', import.meta.url).pathname;

function load(script, configDir) {
  return spawnSync(process.execPath, ['-e', script], {
    cwd: ROOT, encoding: 'utf8',
    env: { ...process.env, CRCSYNC_CONFIG_DIR: configDir, CRCSYNC_STATE_DIR: configDir },
  });
}

const CASES = [
  ['alerting', "require('./src/alerting-config').loadAlertingConfig()", 'alerting.json'],
  ['session', "require('./src/session-config').loadSessionConfig()", 'sign-on-grace.json'],
  ['surveillance hints', "require('./src/efsp/surveillance-hints-config').getHintsConfig()", 'efsp-surveillance-hints.json'],
  ['carrier hulls', "require('./src/efsp/carrier/hull-config').loadHulls()", 'efsp-carriers.json'],
  ['carrier recovery', "require('./src/efsp/carrier/recovery-tuning').loadRecoveryTuning()", 'efsp-carrier-recovery.json'],
  ['PAR', "require('./src/par/tuning').loadParTuning()", 'par.json'],
  ['sensor specs', "require('./src/radars').loadSensorSpecs()", 'sensor-specs.json'],
  ['server resources', "require('./src/server-resources').loadServerResourcesConfig()", 'server-resources.json'],
];

for (const [label, script, file] of CASES) {
  test(`${label}: an empty config dir is a startup error naming ${file}`, () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'tuning-empty-'));
    const r = load(script, empty);
    assert.notEqual(r.status, 0);
    assert.ok(r.stderr.includes(file), r.stderr.slice(0, 400));
  });
}

test('the shipped files load: the defaults are the JSON values', () => {
  const r = load(`
    const a = require('./src/alerting-config').loadAlertingConfig();
    const s = require('./src/radars').loadSensorSpecs();
    const h = require('./src/efsp/carrier/hull-config').loadHulls()[0];
    console.log(JSON.stringify([a.conflictAlert.lateralNm, s.shipRadarDefault, s.defaultCaps.awacs, h.hullId]));
  `, path.join(ROOT, 'config'));
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.trim().split('\n').pop()), [3, { rangeNm: 40, sweepMs: 5000 }, { height: true, ssr: true, mode4: true }, 'CVN-72']);
});

test('PAR: a state/par.json that still carries defaultGlideslopeDeg stops start-up (the angle is each end\'s own, ADR 0190)', () => {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'tuning-state-'));
  fs.writeFileSync(path.join(state, 'par.json'), JSON.stringify({ defaultGlideslopeDeg: 3.06 }));
  const r = spawnSync(process.execPath, ['-e', "require('./src/par/tuning').loadParTuning()"], {
    cwd: ROOT, encoding: 'utf8', env: { ...process.env, CRCSYNC_CONFIG_DIR: path.join(ROOT, 'config'), CRCSYNC_STATE_DIR: state },
  });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /unknown key "defaultGlideslopeDeg"/);
  const ok = spawnSync(process.execPath, ['-e', "console.log(JSON.stringify(require('./src/par/tuning').loadParTuning()))"], {
    cwd: ROOT, encoding: 'utf8', env: { ...process.env, CRCSYNC_CONFIG_DIR: path.join(ROOT, 'config'), CRCSYNC_STATE_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'tuning-state-')) },
  });
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(Object.keys(JSON.parse(ok.stdout)), ['sampleMs', 'trailPlots', 'coverage']);
});
