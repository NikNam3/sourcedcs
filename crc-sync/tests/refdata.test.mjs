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
