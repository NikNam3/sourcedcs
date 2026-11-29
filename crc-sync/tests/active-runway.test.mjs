import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import crcLog from '../src/log.js';

// The wind-derived active runway (app/active-runway.js) and when it runs (app/sim-wiring.js), with fakes only.
const require = createRequire(import.meta.url);
const { createActiveRunwayFromWind } = require('../src/app/active-runway.js');
const { wireMissionPicture } = require('../src/app/sim-wiring.js');

const AIRPORT = { name: 'Incirlik AB', icao: 'LTAG', lat: 37, lon: 35.4, elev: 70 };

function fakes() {
  let seq = 1;
  const listeners = [];
  const resets = [];
  const missionSession = {
    currentSeq: () => seq,
    onNewSession: (fn) => { listeners.push(fn); return () => {}; },
    onMissionReset: (fn) => { resets.push(fn); return () => {}; },
    roll() { seq++; for (const fn of listeners) fn({ seq }); },
    reset() { for (const fn of resets) fn({ seq }); },
  };
  const facilityConfig = { getFacilityIds: () => ['F1'], getFacilityConfig: () => ({ runwayStatus: { airportIcao: 'LTAG' } }) };
  const recorded = [];
  const efsp = {
    runwayStatusStore: {
      hasRunwayStatus: () => true,
      setActiveRunwayFromWind: (facilityId, args) => { recorded.push(args.missionSession); return { ok: true, skipped: false, changed: false }; },
    },
    persist: () => {}, nlaStatusMonitor: { tick: () => {} },
  };
  const pending = []; // getAptWeather answers, resolved by the test
  const grpcClient = { getAptWeather: () => new Promise((resolve) => pending.push(resolve)) };
  return { missionSession, facilityConfig, efsp, grpcClient, recorded, pending };
}
const settle = () => new Promise((r) => setImmediate(r));

test('a wind answer for an older session is dropped: it never records that session over the new one', async (t) => {
  { const cap = crcLog.capture(); t.after(() => cap.stop()); }
  const f = fakes();
  const derive = createActiveRunwayFromWind({ ...f, deliver: () => {} });
  derive({ airports: [AIRPORT] });       // session 1
  f.missionSession.roll();
  derive({ airports: [AIRPORT] });       // session 2
  f.pending[1]({ windFrom: 200, windKt: 10 }); // session 2 answers first
  await settle();
  f.pending[0]({ windFrom: 20, windKt: 10 });  // session 1's answer lands last
  await settle();
  assert.deepEqual(f.recorded, [2]);
});

test('a session roll re-derives the runways from the last mission picture (app/sim-wiring.js)', (t) => {
  { const cap = crcLog.capture(); t.after(() => cap.stop()); }
  const { missionSession } = fakes();
  const derived = [];
  const picture = wireMissionPicture({
    airfields: { icaoFor: () => 'LTAG' },
    missionSession,
    wsHub: { setMissionData() {}, broadcastGameTime() {}, broadcastTheater() {} },
    theaterContext: { setMission() {} },
    facilityConfig: { getFacilityIds: () => [] }, currentRadars: () => [],
    terrainStore: { loadTheater() {} }, airportWeather: { reset() {}, refresh() {} },
    deriveActiveRunwaysFromWind: (p) => derived.push(p),
  });
  missionSession.roll();
  assert.equal(derived.length, 0, 'no picture yet: a roll derives nothing');
  picture.noteLoad({ airports: [{ ...AIRPORT, icao: null, dcsNames: ['', 'Incirlik AB'] }], waypoints: [], drawings: [] });
  picture.noteTheater('Syria');
  assert.equal(derived.length, 1, 'the ready picture derives');
  missionSession.roll();
  assert.equal(derived.length, 2, 'and so does every roll after it');
  assert.equal(derived[1], picture.last());
  assert.equal(derived[1].airports[0].icao, 'LTAG');
});

test('a mission reset re-derives the runways from the last mission picture (a PENDING roll that became YES)', (t) => {
  { const cap = crcLog.capture(); t.after(() => cap.stop()); }
  const { missionSession } = fakes();
  const derived = [];
  const picture = wireMissionPicture({
    airfields: { icaoFor: () => 'LTAG' },
    missionSession,
    wsHub: { setMissionData() {}, broadcastGameTime() {}, broadcastTheater() {} },
    theaterContext: { setMission() {} },
    facilityConfig: { getFacilityIds: () => [] }, currentRadars: () => [],
    terrainStore: { loadTheater() {} }, airportWeather: { reset() {}, refresh() {} },
    deriveActiveRunwaysFromWind: (p) => derived.push(p),
  });
  missionSession.reset();
  assert.equal(derived.length, 0, 'no picture yet: a reset derives nothing');
  picture.noteLoad({ airports: [{ ...AIRPORT, icao: null, dcsNames: ['', 'Incirlik AB'] }], waypoints: [], drawings: [] });
  picture.noteTheater('Syria');
  assert.equal(derived.length, 1);
  missionSession.reset();
  assert.equal(derived.length, 2, 'the reset derives again, in the same session');
  assert.equal(derived[1], picture.last());
});
