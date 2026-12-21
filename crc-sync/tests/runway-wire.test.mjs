import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

/* The tower's runway safety inhibits on the wire (STATE-MODEL-PLAN-S4-ALERTS Task 13). Ids are test data only. */

const require = createRequire(import.meta.url);
const { runwayInhibit, towerState } = require('../src/alerts/runway-wire.js');

function fakeRunway() {
  const inhibited = new Set(); const off = new Set();
  return { inhibitTarget: (id, on) => (on ? inhibited.add(id) : inhibited.delete(id)), inhibitedTargets: () => [...inhibited],
    arrivalsOff: (p, on) => (on ? off.add(p) : off.delete(p)), arrivalsOffAt: (p) => off.has(p) };
}
const roleOf = (p) => ({ TWR1: 'LC', GND1: 'GC' }[p] ?? null);
const session = (pos, primary = true) => ({ coverage: { signedOnPositions: [{ facilityId: 'F', positionId: pos, isPrimary: primary }] }, lastSent: new Map([['7', 1]]) });
const msg = (over) => ({ type: 'efsp-runway-inhibit', what: 'TARGET', trackId: '7', on: true, actingPositionId: 'TWR1', clientMutationId: 'm', ...over });

test('an LC inhibits a target in its picture, and lifts it', () => {
  const runway = fakeRunway();
  assert.deepEqual(runwayInhibit(session('TWR1'), msg(), { runway, roleOf }), { ok: true });
  assert.deepEqual(runway.inhibitedTargets(), ['7']);
  runwayInhibit(session('TWR1'), msg({ on: false }), { runway, roleOf });
  assert.deepEqual(runway.inhibitedTargets(), []);
});

test('an LC turns its arrival alerts off; towerState says so to a session holding an LC only', () => {
  const runway = fakeRunway();
  assert.equal(runwayInhibit(session('TWR1'), msg({ what: 'ARRIVALS', trackId: undefined }), { runway, roleOf }).ok, true);
  assert.deepEqual(towerState(runway, roleOf, [{ positionId: 'TWR1' }]), { towerAt: ['TWR1'], runwayInhibited: [], arrivalsOff: ['TWR1'] });
  assert.deepEqual(towerState(runway, roleOf, [{ positionId: 'GND1' }]), {});
});

test('refusals: not an LC, not Primary, a target not in the picture, a bad message', () => {
  const runway = fakeRunway();
  assert.equal(runwayInhibit(session('GND1'), msg({ actingPositionId: 'GND1' }), { runway, roleOf }).reason, 'PERMISSION_DENIED');
  assert.equal(runwayInhibit(session('TWR1', false), msg(), { runway, roleOf }).reason, 'NOT_HOLDING_POSITION');
  assert.equal(runwayInhibit(session('TWR1'), msg({ trackId: '9' }), { runway, roleOf }).reason, 'NOT_FOUND');
  assert.equal(runwayInhibit(session('TWR1'), msg({ what: 'ALL' }), { runway, roleOf }).reason, 'VALIDATION_ERROR');
  assert.equal(runwayInhibit(session('TWR1'), msg(), { runway: null, roleOf }).reason, 'VALIDATION_ERROR');
});
