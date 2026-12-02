// docs/adr/0174 (DES-RELEASE-2 §3.4, §3.5): the departure controller's answer on the flight data, written only by
// setDepartureRelease; CD's EDCT and call-for-release windows from their own times.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { FlightDataStore, VOID_DEADLINE_MINUTES, EDCT_WINDOW_MINUTES, DEPARTURE_RELEASE_STATES } = await import('../src/efsp/flight-data-store.js');

const MIN = 60 * 1000;
const seed = { callsign: 'VIPER11', flightSize: 2, aircraftType: 'F16', route: 'DCT', requestedAltitude: '240', departureAirport: 'LTAG', destinationAirport: 'LTAG' };
function fresh() {
  const store = new FlightDataStore();
  const { flightData } = store.createFlightData(seed, { by: 'OPS' });
  return { store, id: flightData.flightDataId, flightData };
}

test('the answer states are RELEASED, HOLD_FOR_RELEASE and RELEASE_TIME; a new flight has none', () => {
  assert.deepEqual([...DEPARTURE_RELEASE_STATES], ['RELEASED', 'HOLD_FOR_RELEASE', 'RELEASE_TIME']);
  const { flightData } = fresh();
  assert.equal(flightData.assigned.departureRelease, null);
  assert.equal(flightData.assigned.expectDelayMin, null);
  assert.equal(flightData.assigned.releaseAnsweredBy, null);
});

test('no Block writes the answer: 14A, 14 and 14D are the release ops\'', () => {
  const { store, id } = fresh();
  for (const [path, value] of [['assigned.departureRelease', 'RELEASED'], ['assigned.releaseTimeUtc', 1], ['assigned.voidTimeUtc', 1], ['assigned.expectDelayMin', 5]]) {
    const r = store.setField(id, path, value, { by: 'CD' });
    assert.equal(r.ok, false, path);
    assert.match(r.detail, /written by the departure release answer/);
  }
});

test('RELEASED with a void time derives the void deadline (+30 min) and names who answered', () => {
  const { store, id } = fresh();
  const voidAt = Date.UTC(2026, 0, 1, 14, 32);
  const r = store.setDepartureRelease(id, { departureRelease: 'RELEASED', voidTimeUtc: voidAt, answeredBy: { facilityId: 'INCIRLIK', positionId: 'AP' } }, { by: 'c-ap' });
  assert.equal(r.ok, true);
  assert.equal(r.flightData.assigned.voidDeadlineUtc, voidAt + VOID_DEADLINE_MINUTES * MIN);
  assert.deepEqual(r.flightData.assigned.releaseAnsweredBy, { facilityId: 'INCIRLIK', positionId: 'AP' });
});

test('HOLD_FOR_RELEASE takes an expected delay and clears the void and the release time', () => {
  const { store, id } = fresh();
  store.setDepartureRelease(id, { departureRelease: 'RELEASED', voidTimeUtc: Date.UTC(2026, 0, 1, 14, 32) });
  const r = store.setDepartureRelease(id, { departureRelease: 'HOLD_FOR_RELEASE', expectDelayMin: 10 });
  assert.equal(r.ok, true);
  assert.equal(r.flightData.assigned.expectDelayMin, 10);
  assert.equal(r.flightData.assigned.voidTimeUtc, null);
  assert.equal(r.flightData.assigned.voidDeadlineUtc, null);
});

test('refusals: a release time without RELEASE_TIME and vice versa, a void on a hold, a bad delay, an old state', () => {
  const { store, id } = fresh();
  assert.equal(store.setDepartureRelease(id, { departureRelease: 'RELEASE_TIME' }).ok, false);
  assert.equal(store.setDepartureRelease(id, { departureRelease: 'RELEASED', releaseTimeUtc: 5 }).ok, false);
  assert.equal(store.setDepartureRelease(id, { departureRelease: 'HOLD_FOR_RELEASE', voidTimeUtc: 5 }).ok, false);
  assert.equal(store.setDepartureRelease(id, { departureRelease: 'HOLD_FOR_RELEASE', expectDelayMin: 2.5 }).ok, false);
  assert.equal(store.setDepartureRelease(id, { departureRelease: 'RELEASED', expectDelayMin: 5 }).ok, false);
  for (const old of ['CLEARANCE_VOID_TIME', 'EDCT', 'CALL_FOR_RELEASE']) assert.equal(store.setDepartureRelease(id, { departureRelease: old }).ok, false, old);
  assert.equal(store.setDepartureRelease('nope', { departureRelease: 'RELEASED' }).reason, 'NOT_FOUND');
});

test('RELEASE_TIME takes a typed HHMM, dated on the mission clock', () => {
  const now = Date.UTC(2026, 0, 1, 14, 0);
  const store = new FlightDataStore(undefined, { clock: { now: () => now } });
  const { flightData } = store.createFlightData(seed, { by: 'OPS' });
  const r = store.setDepartureRelease(flightData.flightDataId, { departureRelease: 'RELEASE_TIME', releaseTimeUtc: '1440' });
  assert.equal(r.ok, true);
  assert.equal(r.flightData.assigned.releaseTimeUtc, Date.UTC(2026, 0, 1, 14, 40));
});

test('null clears the answer whole', () => {
  const { store, id } = fresh();
  store.setDepartureRelease(id, { departureRelease: 'RELEASED', answeredBy: { facilityId: 'INCIRLIK', positionId: 'AP' } });
  const r = store.setDepartureRelease(id, { departureRelease: null });
  assert.equal(r.ok, true);
  assert.equal(r.flightData.assigned.departureRelease, null);
  assert.equal(r.flightData.assigned.releaseAnsweredBy, null);
});

test('CD\'s EDCT window follows the EDCT time alone (no 14A value names it)', () => {
  const { store, id } = fresh();
  const edct = Date.UTC(2026, 0, 1, 15, 0);
  const r = store.setField(id, 'assigned.edctTimeUtc', edct, { by: 'CD' });
  assert.equal(r.flightData.assigned.edctWindowStartUtc, edct - EDCT_WINDOW_MINUTES * MIN);
  assert.equal(r.flightData.assigned.edctWindowEndUtc, edct + EDCT_WINDOW_MINUTES * MIN);
  const cleared = store.setField(id, 'assigned.edctTimeUtc', '', { by: 'CD' });
  assert.equal(cleared.flightData.assigned.edctWindowStartUtc, null);
});

test('a snapshot holding a retired departureRelease value stops the restore, naming the flight (docs/adr/0174)', () => {
  for (const old of ['EDCT', 'CALL_FOR_RELEASE', 'CLEARANCE_VOID_TIME']) {
    const store = new FlightDataStore();
    const { flightData } = store.createFlightData({ ...seed }, { by: 'OPS' });
    const snap = structuredClone(store.snapshot());
    snap.flightDataList[0].assigned.departureRelease = old;
    assert.throws(() => new FlightDataStore().restore(snap), new RegExp(`${flightData.flightDataId} with departureRelease "${old}"`));
  }
});

test('a snapshot written before the answer fields restores them as null', () => {
  const store = new FlightDataStore();
  store.createFlightData({ ...seed }, { by: 'OPS' });
  const snap = structuredClone(store.snapshot());
  for (const k of ['expectDelayMin', 'releaseAnsweredBy', 'releaseAnsweredAt']) delete snap.flightDataList[0].assigned[k];
  const back = new FlightDataStore();
  back.restore(snap);
  const a = back.getAll()[0].assigned;
  assert.deepEqual([a.expectDelayMin, a.releaseAnsweredBy, a.releaseAnsweredAt], [null, null, null]);
});
