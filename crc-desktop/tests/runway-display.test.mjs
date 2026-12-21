/* The tower's runway safety display (STATE-MODEL-PLAN-S4-ALERTS Task 13; ASDE-X): a red octagon around each target of a
   RUNWAY alert, a square around an inhibited target, and the box's rows: runway, callsigns, text. */

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import { runwayAlertFeatures, OCTAGON_M } from '../app/public/js/alerts-layer.js';
import { runwayBoxRows } from '../app/public/js/scope-lists/runway-box.js';

const ALERT = { id: 'RWY:LTAG:05/23:OCC:1|2', kind: 'RUNWAY', runway: '05/23', callsigns: ['VIPER11', 'TUG3'], text: '05 OCC',
  targets: [{ trackId: '1', lat: 37, lon: 35.42 }, { trackId: '2', lat: 37.001, lon: 35.421 }] };

test('one octagon per target of a RUNWAY alert, one square per inhibited target in the picture', () => {
  const fc = runwayAlertFeatures([ALERT, { id: 'c', kind: 'CA', tracks: ['1', '3'] }], ['3', '9'], (id) => (id === '3' ? { lat: 37.01, lon: 35.43 } : null));
  const octagons = fc.features.filter(f => f.properties.shape === 'OCTAGON');
  assert.equal(octagons.length, 2);
  assert.equal(octagons[0].geometry.coordinates[0].length, 9, 'eight corners, closed');
  assert.ok(OCTAGON_M > 0);
  assert.deepEqual(fc.features.filter(f => f.properties.shape === 'SQUARE').map(f => f.properties.trackId), ['3']);
});

test('the box: one row per RUNWAY alert, runway then callsigns then text', () => {
  assert.deepEqual(runwayBoxRows([ALERT, { id: 'c', kind: 'CA' }]).map(r => r.text), ['05/23 VIPER11 TUG3 05 OCC']);
});

import { laInhibitAction, runwayInhibitAction } from '../app/public/js/panels/alert-inhibits.js';

test('the track panel offers the target inhibit only at a tower Position this controller acts at', () => {
  assert.deepEqual(runwayInhibitAction('7', { tower: ['TWR1'], acting: ['TWR1'], inhibited: false }), { label: 'RWY INHIBIT', on: true, at: 'TWR1' });
  assert.deepEqual(runwayInhibitAction('7', { tower: ['TWR1'], acting: ['TWR1'], inhibited: true }), { label: 'RWY ALERTS ON', on: false, at: 'TWR1' });
  assert.equal(runwayInhibitAction('7', { tower: ['TWR1'], acting: ['APP1'], inhibited: false }), null);
  assert.equal(runwayInhibitAction('7', { tower: [], acting: ['APP1'], inhibited: false }), null);
});

test('the LA key: where an LA alert of the track is shown at an acting Position; LA ON once inhibited (S4 Task 15)', () => {
  const la = [{ id: 'LA:7', kind: 'LA', shownAt: ['APP1'] }];
  assert.deepEqual(laInhibitAction('7', { acting: ['APP1'], alerts: la, inhibited: false }), { label: 'LA INHIBIT', on: true, at: 'APP1' });
  assert.equal(laInhibitAction('7', { acting: ['TWR1'], alerts: la, inhibited: false }), null, 'not shown here');
  assert.equal(laInhibitAction('7', { acting: ['APP1'], alerts: [], inhibited: false }), null, 'no LA alert');
  assert.deepEqual(laInhibitAction('7', { acting: ['APP1'], alerts: [], inhibited: true }), { label: 'LA ON', on: false, at: 'APP1' });
});
