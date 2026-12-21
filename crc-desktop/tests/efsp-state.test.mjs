/* Unit tests for the client-side EFSP state (efsp-state.js) since state model stage 2 (Task 17): the snapshot's
   Positions, letters and self, the efsp-positions frame, the frequency delta's Position frequencies and the conflict
   alerts, exercised directly without DOM/Electron/network. The Strips, flight data, Bays and pending Mutations went
   with the old Board. */

import test from 'node:test';
import assert from 'node:assert/strict';

import './helpers/client-env.mjs';
import {
  applyEfspSnapshot, applyEfspPositions, applyEfspFrequencyDelta, applyEfspAlerts,
  getEfspPosition, getAllEfspPositions, getEfspPositionLetter, getEfspSelf, getAllEfspConflicts, alertsOfKind, alertsForTrack,
  _resetEfspStateForTest,
} from '../app/public/js/panels/efsp/efsp-state.js';
import * as state from '../app/public/js/panels/efsp/efsp-state.js';

test.beforeEach(() => _resetEfspStateForTest());

test('applyEfspSnapshot holds the Positions, the scope letters and who "I" am', () => {
  applyEfspSnapshot({
    positions: [{ positionId: 'OPS', facilityId: 'INCIRLIK' }], positionLetters: { INCIRLIK: { AP: 'A' } },
    self: { controllerId: 'me' },
  });
  assert.ok(getEfspPosition('OPS'));
  assert.equal(getEfspPositionLetter('AP'), 'A');
  assert.equal(getEfspPositionLetter('LC'), null);
  assert.deepEqual(getEfspSelf(), { controllerId: 'me' });
});

test('applyEfspSnapshot replaces prior Positions wholesale, not merges', () => {
  applyEfspSnapshot({ positions: [{ positionId: 'OLD' }] });
  applyEfspSnapshot({ positions: [{ positionId: 'NEW' }] });
  assert.equal(getEfspPosition('OLD'), null);
  assert.deepEqual(getAllEfspPositions().map(p => p.positionId), ['NEW']);
});

test('an efsp-positions frame replaces that Facility\'s Positions and leaves the others', () => {
  applyEfspSnapshot({ positions: [
    { positionId: 'LC', facilityId: 'INCIRLIK', primary: null }, { positionId: 'GC', facilityId: 'INCIRLIK', primary: null },
    { positionId: 'CTR', facilityId: 'CENTER', primary: null },
  ] });
  applyEfspPositions('INCIRLIK', [{ positionId: 'LC', facilityId: 'INCIRLIK', primary: { controllerId: 'c1' } }]);
  assert.deepEqual(getEfspPosition('LC').primary, { controllerId: 'c1' });
  assert.equal(getEfspPosition('GC'), null, 'the frame is the Facility whole');
  assert.ok(getEfspPosition('CTR'), 'another Facility\'s stay');
  applyEfspPositions(null, [{ positionId: 'X' }]);
  assert.equal(getEfspPosition('X'), null, 'a frame naming no Facility changes nothing');
});

test('a frequency delta moves its Facility\'s Positions\' frequencies; one whose all went has none', () => {
  applyEfspSnapshot({ positions: [{ positionId: 'GC', facilityId: 'INCIRLIK', frequencies: [{ mhz: 1 }] }, { positionId: 'CTR', facilityId: 'CENTER', frequencies: [{ mhz: 2 }] }] });
  applyEfspFrequencyDelta({ facilityId: 'INCIRLIK', state: 'OK', frequencies: [] });
  assert.deepEqual(getEfspPosition('GC').frequencies, []);
  assert.deepEqual(getEfspPosition('CTR').frequencies, [{ mhz: 2 }]);
});

test('efsp-alerts carries one list of every kind, replaced whole each time; the conflicts are its CA and MCI', () => {
  applyEfspAlerts({ alerts: [{ id: 'c1', kind: 'CA', a: '1', b: '2', tracks: ['1', '2'] }, { id: 'r1', kind: 'RUNWAY', tracks: ['3'] }] });
  assert.equal(getAllEfspConflicts().length, 1);
  assert.deepEqual(alertsOfKind('RUNWAY').map(a => a.id), ['r1']);
  assert.deepEqual(alertsForTrack('3').map(a => a.id), ['r1']);
  assert.deepEqual(alertsForTrack(1).map(a => a.id), ['c1']);
  applyEfspAlerts({});
  assert.deepEqual(getAllEfspConflicts(), []);
  assert.deepEqual(alertsOfKind('RUNWAY'), []);
});

test('the Board readers are gone with the Board (stage 3 reads the flight wire)', () => {
  for (const name of ['applyEfspDelta', 'applyEfspMutationAck', 'getEfspStrip', 'getEfspFlightData', 'getEfspBays', 'getPendingMutations']) {
    assert.equal(state[name], undefined, name);
  }
});
