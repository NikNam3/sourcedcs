import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

const { readRefdata } = await import('../src/refdata.js');
const { loadTheaters } = await import('../src/theaters.js');

test('readRefdata reads the checkout\'s refdata/ by default', () => {
  assert.equal(readRefdata('theaters.json', {}).theaters.Syria.utcOffsetHours, 3);
});

test('readRefdata: a missing file is an error naming the path', (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'refdata-empty-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  assert.throws(() => readRefdata('theaters.json', { CRCSYNC_REFDATA_DIR: tmp }), (e) => e.message.includes(tmp));
});

test('loadTheaters refuses a state/theaters.json', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'state-theaters-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'theaters.json'), JSON.stringify({ theaters: {} }));
  assert.throws(() => loadTheaters(undefined, { CRCSYNC_STATE_DIR: dir }), /state\/theaters.json is not allowed/);
});

test('loadTheaters maps refdata tm.lon0 to tmCentralMeridianDeg', () => {
  assert.equal(loadTheaters(undefined, {}).Syria.tmCentralMeridianDeg, 39);
});

test('refdata/theaters.json has no default transition altitude (D10)', () => {
  assert.equal('defaultTransitionAltFt' in readRefdata('theaters.json', {}), false);
  assert.equal(loadTheaters(undefined, {}).Syria.transitionAltFt, 10000);
});

test('loadTheaters reads the injected env\'s refdata dir, not process.env; an entry without a transition altitude has none', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'refdata-env-'));
  fs.mkdirSync(path.join(dir, 'state'));
  fs.writeFileSync(path.join(dir, 'theaters.json'), JSON.stringify({ schemaVersion: 1, theaters: { Kola: { utcOffsetHours: 3 } } }));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.equal(process.env.CRCSYNC_REFDATA_DIR, undefined);
  const table = loadTheaters(undefined, { CRCSYNC_REFDATA_DIR: dir, CRCSYNC_STATE_DIR: path.join(dir, 'state') });
  assert.deepEqual(Object.keys(table), ['Kola']);
  assert.equal(table.Kola.transitionAltFt, undefined);
});
