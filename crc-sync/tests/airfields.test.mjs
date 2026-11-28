import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';

const { createAirfieldIndex } = await import('../src/airfields.js');
const crcLog = (await import('../src/log.js')).default;

// Every line this file causes is captured, so the run stays quiet; the last test reads them.
const cap = crcLog.capture();

// The checkout's refdata/ (the default directory), so these read the real Syria file.
const airfields = createAirfieldIndex({});

test('a DCS airbase name gives its ICAO code, by dcsName or by an alias', () => {
  assert.equal(airfields.icaoFor('Syria', 'Incirlik'), 'LTAG');
  assert.equal(airfields.icaoFor('Syria', undefined, 'Incirlik AB'), 'LTAG');
});

test('the match is exact: no case folding', () => {
  assert.equal(airfields.icaoFor('Syria', 'incirlik'), null);
});

test('a theater with no refdata file, or no theater, gives no ICAO', () => {
  assert.equal(airfields.icaoFor('Atlantis', 'Incirlik'), null);
  assert.equal(airfields.icaoFor(null, 'Incirlik'), null);
  assert.deepEqual(airfields.namesToIcao('Atlantis'), {});
  assert.deepEqual(airfields.namesToIcao(null), {});
});

test('namesToIcao maps every name of the theater to its ICAO code', () => {
  assert.equal(airfields.namesToIcao('Syria')['Hatay'], 'LTDA');
  assert.equal(airfields.namesToIcao('Syria')['Incirlik AB'], 'LTAG');
});

test('a theater with no file logs once per process, and the file is read on first use only', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'airfields-'));
  fs.mkdirSync(path.join(dir, 'airfields'));
  const index = createAirfieldIndex({ CRCSYNC_REFDATA_DIR: dir });
  // Written after the index is built: nothing is read until the first lookup.
  fs.writeFileSync(path.join(dir, 'airfields', 'Testland.json'), JSON.stringify({
    schemaVersion: 1, _comment: 'test', theater: 'Testland',
    airfields: [{ dcsId: 1, dcsName: 'Alpha', aliases: ['Alpha AB'], icao: 'XXAA', icaoKind: 'ICAO', source: 'test' },
      { dcsId: 2, dcsName: 'Bravo', aliases: [], icao: null, icaoKind: 'NONE', source: 'test' }],
  }));
  cap.clear();
  assert.equal(index.icaoFor('Testland', 'Alpha AB'), 'XXAA');
  assert.equal(index.icaoFor('Testland', 'Bravo'), null);
  assert.equal(index.icaoFor('Nowhere', 'Alpha'), null);
  assert.equal(index.icaoFor('Nowhere', 'Alpha'), null);
  assert.deepEqual(index.namesToIcao('Nowhere'), {});
  // A second index in the same process does not log the theater again.
  assert.equal(createAirfieldIndex({ CRCSYNC_REFDATA_DIR: dir }).icaoFor('Nowhere', 'Alpha'), null);
  assert.equal(cap.records.filter(r => r.ctx.theater === 'Nowhere').length, 1);
  assert.equal(cap.records.filter(r => r.ctx.theater === 'Testland').length, 0);
});

test('a theater name that is not a plain file name is no theater, not a path', () => {
  assert.equal(airfields.icaoFor('../airfields/Syria', 'Incirlik'), null);
});

test('a refdata file that exists but cannot be parsed is an error naming it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'airfields-'));
  fs.mkdirSync(path.join(dir, 'airfields'));
  fs.writeFileSync(path.join(dir, 'airfields', 'Broken.json'), '{');
  assert.throws(() => createAirfieldIndex({ CRCSYNC_REFDATA_DIR: dir }).icaoFor('Broken', 'Alpha'), /\[refdata\] cannot read .*Broken\.json/);
});

test('the gRPC client tags each airport with the ICAO code of the mission theater, by display or internal name', async () => {
  const { createRequire } = await import('node:module');
  const GrpcClient = createRequire(import.meta.url)('../src/grpc-client.js');
  const c = new GrpcClient({ env: {}, airfields });
  const fail = (_req, cb) => cb(new Error('not in this test'));
  c._coalSvc = { GetBullseye: fail };
  c._customSvc = { Eval: fail };
  const airbase = (display_name, name) => ({ display_name, name, category: 'AIRBASE_CATEGORY_AIRDROME', coalition: 'COALITION_BLUE', position: { lat: 37, lon: 35.4, alt: 70 } });
  c._worldSvc = {
    GetTheatre: (_req, cb) => cb(null, { theatre: 'Syria' }),
    GetAirbases: (_req, cb) => cb(null, { airbases: [airbase('', 'Incirlik AB'), airbase('Hatay', 'Hatay'), airbase('', 'Nowhere Strip')] }),
  };
  const md = await c.fetchMissionData();
  assert.equal(md.theatre, 'Syria');
  assert.deepEqual(md.airports.map(a => [a.name, a.icao]), [['Incirlik AB', 'LTAG'], ['Hatay', 'LTDA'], ['Nowhere Strip', null]]);
  assert.deepEqual(Object.keys(md.airports[0]), ['name', 'icao', 'coalition', 'lat', 'lon', 'elev'], 'the airport shape is unchanged');
  c.close();
});
