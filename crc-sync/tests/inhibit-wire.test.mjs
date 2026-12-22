import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/* The tower's runway safety inhibits on the wire (STATE-MODEL-PLAN-S4-ALERTS Task 13). Ids are test data only. */

const require = createRequire(import.meta.url);
const { alertInhibit, towerState } = require('../src/alerts/inhibit-wire.js');

function fakeRunway() {
  const inhibited = new Set(); const off = new Set();
  return { inhibitTarget: (id, on) => (on ? inhibited.add(id) : inhibited.delete(id)), inhibitedTargets: () => [...inhibited],
    arrivalsOff: (p, on) => (on ? off.add(p) : off.delete(p)), arrivalsOffAt: (p) => off.has(p) };
}
const roleOf = (p) => ({ TWR1: 'LC', GND1: 'GC' }[p] ?? null);
const session = (pos, primary = true) => ({ coverage: { signedOnPositions: [{ facilityId: 'F', positionId: pos, isPrimary: primary }] }, lastSent: new Map([['7', 1]]) });
const msg = (over) => ({ type: 'efsp-alert-inhibit', what: 'TARGET', trackId: '7', on: true, actingPositionId: 'TWR1', clientMutationId: 'm', ...over });

test('an LC inhibits a target in its picture, and lifts it', () => {
  const runway = fakeRunway();
  assert.deepEqual(alertInhibit(session('TWR1'), msg(), { runway, roleOf }), { ok: true });
  assert.deepEqual(runway.inhibitedTargets(), ['7']);
  alertInhibit(session('TWR1'), msg({ on: false }), { runway, roleOf });
  assert.deepEqual(runway.inhibitedTargets(), []);
});

test('an LC turns its arrival alerts off; towerState says so to a session holding an LC only', () => {
  const runway = fakeRunway();
  assert.equal(alertInhibit(session('TWR1'), msg({ what: 'ARRIVALS', trackId: undefined }), { runway, roleOf }).ok, true);
  assert.deepEqual(towerState(runway, roleOf, [{ positionId: 'TWR1' }]), { towerAt: ['TWR1'], runwayInhibited: [], arrivalsOff: ['TWR1'] });
  assert.deepEqual(towerState(runway, roleOf, [{ positionId: 'GND1' }]), {});
});

test('refusals: not an LC, not Primary, a target not in the picture, a bad message', () => {
  const runway = fakeRunway();
  assert.equal(alertInhibit(session('GND1'), msg({ actingPositionId: 'GND1' }), { runway, roleOf }).refusal.refusal, 'PERMISSION_DENIED');
  assert.equal(alertInhibit(session('TWR1', false), msg(), { runway, roleOf }).refusal.refusal, 'NOT_HOLDING_POSITION');
  assert.equal(alertInhibit(session('TWR1'), msg({ trackId: '9' }), { runway, roleOf }).refusal.refusal, 'NOT_FOUND');
  assert.equal(alertInhibit(session('TWR1'), msg({ what: 'ALL' }), { runway, roleOf }).refusal.refusal, 'VALIDATION_ERROR');
  assert.equal(alertInhibit(session('TWR1'), msg(), { runway: null, roleOf }).refusal.refusal, 'VALIDATION_ERROR');
});

test('LA: the per-track inhibit, by a Position with track control of it (S4 Task 15)', () => {
  const inhibited = new Set();
  const lowAltitude = { inhibitTrack: (id, on) => (on ? inhibited.add(id) : inhibited.delete(id)) };
  const controlsTrack = (p, id) => p === 'TWR1' && id === '7';
  const la = (over) => msg({ what: 'LA', ...over });
  assert.deepEqual(alertInhibit(session('TWR1'), la(), { runway: null, lowAltitude, roleOf, controlsTrack }), { ok: true });
  assert.deepEqual([...inhibited], ['7']);
  assert.equal(alertInhibit(session('TWR1'), la({ trackId: '8' }), { runway: null, lowAltitude, roleOf, controlsTrack }).refusal.refusal, 'PERMISSION_DENIED');
  assert.equal(alertInhibit(session('TWR1'), la(), { runway: null, lowAltitude: null, roleOf, controlsTrack }).refusal.refusal, 'VALIDATION_ERROR');
});
