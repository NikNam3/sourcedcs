// The release store (docs/adr/0174, DES-RELEASE-2 §3.2, §3.4): the per-runway switch and the requests.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { ReleaseStore } = await import('../src/efsp/release/release-store.js');

const clockAt = (t) => ({ now: () => t, source: 'MISSION' });
const AP = { facilityId: 'INCIRLIK', positionId: 'AP' };
const LC = { facilityId: 'INCIRLIK', positionId: 'LC' };
const request = (flightDataId, extra = {}) => ({
  flightDataId, stripId: `s-${flightDataId}`, facilityId: 'INCIRLIK', requestedBy: LC, auto: true,
  airportIcao: 'LTAG', runwayEnd: '23', releasePositions: [AP],
  flight: { acid: 'VIPER11', aircraftType: 'F16', flightSize: 2, stereoRouteName: '', requestedAltitude: '240', initialAltitude: null },
  ...extra,
});

test('every runway end is AUTO until a switch is set, and AUTO again when it is set back', () => {
  const store = new ReleaseStore();
  assert.equal(store.modeOf('LTAG', '23'), 'AUTO');
  assert.deepEqual(store.modesOf('LTAG', ['05', '23']), { '05': 'AUTO', '23': 'AUTO' });
  const seq = store.currentSeq;
  assert.equal(store.setMode('LTAG', '23', 'ON_REQ'), true);
  assert.equal(store.currentSeq, seq + 1);
  assert.equal(store.setMode('LTAG', '23', 'ON_REQ'), false, 'no move, no seq');
  assert.equal(store.currentSeq, seq + 1);
  assert.deepEqual(store.modesOf('LTAG', ['05', '23']), { '05': 'AUTO', '23': 'ON_REQ' });
  assert.deepEqual(store.drainChanges(), { updated: [], gone: [], airfields: true });
  assert.equal(store.setMode('LTAG', '23', 'AUTO'), true);
  assert.deepEqual(store.snapshot().modes, {}, 'AUTO is not stored');
  assert.throws(() => store.setMode('LTAG', '23', 'MAYBE'), /unknown mode/);
});

test('a request opens, is answered, and closes; each change moves its rev and the store seq', () => {
  const store = new ReleaseStore({ clock: clockAt(1000) });
  const opened = store.open(request('fd1'));
  assert.equal(opened.state, 'OPEN');
  assert.equal(opened.rev, 1);
  assert.equal(opened.requestedAt, 1000);
  assert.equal(opened.answer, null);
  const held = store.answer('fd1', { state: 'HOLD', answer: { departureRelease: 'HOLD_FOR_RELEASE', expectDelayMin: 10, by: AP } });
  assert.equal(held.state, 'HOLD');
  assert.equal(held.rev, 2);
  assert.deepEqual(store.drainChanges(), { updated: [held], gone: [], airfields: false });
  const released = store.answer('fd1', { state: 'RELEASED', answer: { departureRelease: 'RELEASED', by: AP } });
  assert.equal(released.rev, 3);
  assert.equal(store.markRevoked('fd1', true), true);
  assert.equal(store.markRevoked('fd1', true), false);
  assert.equal(store.close('fd1'), true);
  assert.equal(store.get('fd1'), null);
  assert.deepEqual(store.drainChanges(), { updated: [], gone: ['fd1'], airfields: false });
  assert.equal(store.close('fd1'), false);
  assert.equal(store.answer('fd1', { state: 'RELEASED', answer: null }), null);
  assert.throws(() => { store.open(request('fd2')); store.answer('fd2', { state: 'OPEN', answer: null }); }, /cannot be "OPEN"/);
});

test('asking again re-opens the flight\'s request with no answer, its rev going on', () => {
  const store = new ReleaseStore();
  store.open(request('fd1'));
  store.answer('fd1', { state: 'RELEASED', answer: { departureRelease: 'RELEASED' } });
  const again = store.open(request('fd1', { auto: false }));
  assert.deepEqual([again.state, again.answer, again.rev, again.auto], ['OPEN', null, 3, false]);
});

test('records are copies: changing what the store returned changes nothing in it', () => {
  const store = new ReleaseStore();
  const r = store.open(request('fd1'));
  r.state = 'RELEASED';
  r.releasePositions.push(LC);
  assert.equal(store.get('fd1').state, 'OPEN');
  assert.deepEqual(store.get('fd1').releasePositions, [AP]);
});

test('the snapshot round-trips the switches and the requests', () => {
  const store = new ReleaseStore();
  store.setMode('LTAG', '23', 'ON_REQ');
  store.open(request('fd1'));
  store.answer('fd1', { state: 'HOLD', answer: { departureRelease: 'HOLD_FOR_RELEASE', expectDelayMin: 5 } });
  const back = new ReleaseStore();
  back.restore(JSON.parse(JSON.stringify(store.snapshot())));
  assert.deepEqual(back.snapshot(), store.snapshot());
  assert.equal(back.modeOf('LTAG', '23'), 'ON_REQ');
});

test('a snapshot with an unknown mode or request state stops the restore', () => {
  assert.throws(() => new ReleaseStore().restore({ modes: { 'LTAG/23': 'SOMETIMES' }, requests: [] }), /releases\.modes\["LTAG\/23"\]/);
  assert.throws(() => new ReleaseStore().restore({ modes: {}, requests: [{ ...request('fd1'), state: 'PENDING' }] }), /release request fd1 in state "PENDING"/);
});

test('a restored request whose flight data is gone is dropped', () => {
  const store = new ReleaseStore({ flightDataExists: (id) => id === 'fd1' });
  store.restore({ modes: {}, requests: [{ ...request('fd1'), rev: 1, state: 'OPEN', answer: null, revoked: false, requestedAt: 0 },
    { ...request('fd2'), rev: 1, state: 'OPEN', answer: null, revoked: false, requestedAt: 0 }] });
  assert.equal(store.evictMissing(), 1);
  assert.deepEqual(store.getAll().map(r => r.flightDataId), ['fd1']);
});

test('the mission reset puts every switch back to AUTO and clears every request', () => {
  const store = new ReleaseStore();
  assert.equal(store.resetForMission(), false, 'nothing to reset');
  store.setMode('LTAG', '23', 'ON_REQ');
  store.open(request('fd1'));
  store.drainChanges();
  const seq = store.currentSeq;
  assert.equal(store.resetForMission(), true);
  assert.equal(store.currentSeq, seq + 1);
  assert.equal(store.modeOf('LTAG', '23'), 'AUTO');
  assert.deepEqual(store.getAll(), []);
  assert.deepEqual(store.drainChanges(), { updated: [], gone: ['fd1'], airfields: true });
});
