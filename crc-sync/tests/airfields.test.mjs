import { test } from 'node:test';
import assert from 'node:assert/strict';

const { createAirfieldIndex } = await import('../src/airfields.js');
const { airfieldsAnswer } = await import('./helpers/reference-answers.mjs');
const crcLog = (await import('../src/log.js')).default;

// Every line this file causes is captured, so the run stays quiet; the tests read them.
const cap = crcLog.capture();

// The SOT's airfields answer (docs/wip/DES-SSOT-P05.md §5.4), here the checkout's refdata/airfields/Syria.json.
const SYRIA = airfieldsAnswer(['Syria']);
const airfields = createAirfieldIndex({ answer: () => SYRIA });

test('a DCS airbase name gives its ICAO code, by dcsName or by an alias', () => {
  assert.equal(airfields.icaoFor('Syria', 'Incirlik'), 'LTAG');
  assert.equal(airfields.icaoFor('Syria', undefined, 'Incirlik AB'), 'LTAG');
});

test('the match is exact: no case folding', () => {
  assert.equal(airfields.icaoFor('Syria', 'incirlik'), null);
});

test('a theater the answer has no airfield for, or no theater, gives no ICAO', () => {
  assert.equal(airfields.icaoFor('Atlantis', 'Incirlik'), null);
  assert.equal(airfields.icaoFor(null, 'Incirlik'), null);
  assert.deepEqual(airfields.namesToIcao('Atlantis'), {});
  assert.deepEqual(airfields.namesToIcao(null), {});
});

test('namesToIcao maps every name of the theater to its ICAO code, the same object while the answer stands', () => {
  assert.equal(airfields.namesToIcao('Syria')['Hatay'], 'LTDA');
  assert.equal(airfields.namesToIcao('Syria')['Incirlik AB'], 'LTAG');
  assert.equal(airfields.namesToIcao('Syria'), airfields.namesToIcao('Syria'));
});

const TESTLAND = { state: 'OK', asOf: 't', value: [
  { key: 'Testland/1', record: { theater: 'Testland', dcsId: 1, dcsName: 'Alpha', aliases: ['Alpha AB'], icao: 'XXAA', icaoKind: 'ICAO', source: 'test' } },
  { key: 'Testland/2', record: { theater: 'Testland', dcsId: 2, dcsName: 'Bravo', aliases: [], icao: null, icaoKind: 'NONE', source: 'test' } },
] };

test('a theater with no airfield logs once per process; a row with no ICAO is no ICAO', () => {
  const index = createAirfieldIndex({ answer: () => TESTLAND });
  cap.clear();
  assert.equal(index.icaoFor('Testland', 'Alpha AB'), 'XXAA');
  assert.equal(index.icaoFor('Testland', 'Bravo'), null);
  assert.equal(index.icaoFor('Nowhere', 'Alpha'), null);
  assert.equal(index.icaoFor('Nowhere', 'Alpha'), null);
  assert.deepEqual(index.namesToIcao('Nowhere'), {});
  // A second index in the same process does not log the theater again.
  assert.equal(createAirfieldIndex({ answer: () => TESTLAND }).icaoFor('Nowhere', 'Alpha'), null);
  assert.equal(cap.records.filter(r => r.ctx.theater === 'Nowhere').length, 1);
  assert.equal(cap.records.filter(r => r.ctx.theater === 'Testland').length, 0);
});

test('no answer or a NONE: no ICAO anywhere, and no per-theater line (the reader logs it once)', () => {
  cap.clear();
  let known = null;
  const index = createAirfieldIndex({ answer: () => known });
  assert.equal(index.icaoFor('Syria', 'Incirlik'), null);
  known = { state: 'NONE', reason: 'UNREACHABLE' };
  assert.equal(index.icaoFor('Syria', 'Incirlik'), null);
  assert.equal(cap.records.length, 0);
  assert.equal(createAirfieldIndex().icaoFor('Syria', 'Incirlik'), null, 'no answer source at all');
});

test('a later answer is read at the next lookup: the codes it names apply at once', () => {
  let known = null;
  const index = createAirfieldIndex({ answer: () => known });
  assert.equal(index.icaoFor('Testland', 'Alpha'), null);
  known = TESTLAND;
  assert.equal(index.icaoFor('Testland', 'Alpha'), 'XXAA');
  known = { ...TESTLAND, old: true };
  assert.equal(index.icaoFor('Testland', 'Alpha'), 'XXAA', 'an old answer still names the codes');
});

test('the gRPC client gives each airport its DCS names; the mission picture tags it with the SOT theater\'s ICAO code', async () => {
  const { createRequire } = await import('node:module');
  const require = createRequire(import.meta.url);
  const GrpcClient = require('../src/grpc-client.js');
  const { createMissionPicture } = require('../src/sim/mission-picture.js');
  const c = new GrpcClient({ env: {} });
  const fail = (_req, cb) => cb(new Error('not in this test'));
  c._coalSvc = { GetBullseye: fail };
  c._customSvc = { Eval: fail };
  const airbase = (display_name, name) => ({ display_name, name, category: 'AIRBASE_CATEGORY_AIRDROME', coalition: 'COALITION_BLUE', position: { lat: 37, lon: 35.4, alt: 70 } });
  c._worldSvc = {
    GetAirbases: (_req, cb) => cb(null, { airbases: [airbase('', 'Incirlik AB'), airbase('Hatay', 'Hatay'), airbase('', 'Nowhere Strip')] }),
  };
  const md = await c.fetchMissionData();
  assert.equal('theatre' in md, false, 'the theater is the SOT\'s');
  assert.deepEqual(md.airports.map(a => [a.name, a.icao, a.dcsNames]), [['Incirlik AB', null, ['', 'Incirlik AB']], ['Hatay', null, ['Hatay', 'Hatay']], ['Nowhere Strip', null, ['', 'Nowhere Strip']]]);
  let ready = null;
  const picture = createMissionPicture({ airfields, onReady: (p) => { ready = p; } });
  picture.noteLoad(md);
  picture.noteTheater('Syria');
  assert.equal(ready.theatre, 'Syria');
  assert.deepEqual(ready.airports.map(a => [a.name, a.icao]), [['Incirlik AB', 'LTAG'], ['Hatay', 'LTDA'], ['Nowhere Strip', null]]);
  assert.deepEqual(Object.keys(ready.airports[0]), ['name', 'icao', 'coalition', 'lat', 'lon', 'elev'], 'the airport shape on the wire is unchanged');
  c.close();
});

test('nameFor: the DCS name of an ICAO code, null for one the theater does not have', () => {
  assert.equal(airfields.nameFor('Syria', 'LTAG'), 'Incirlik');
  assert.equal(airfields.nameFor('Syria', 'KEMER'), null);
  assert.equal(airfields.nameFor(null, 'LTAG'), null);
  assert.equal(createAirfieldIndex().nameFor('Syria', 'LTAG'), null);
});
