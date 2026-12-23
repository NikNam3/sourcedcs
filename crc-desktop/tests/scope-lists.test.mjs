/* The STARS system lists on the scope (STATE-MODEL-PLAN-S4-ALERTS Task 7; TC-17-61, vNAS): the LA/CA/MCI list (one row
   per alert shown at this scope, `LA OFF` in its title when crc-sync says LA is off) and the Coast/Suspend list (own
   tracks coasting at least 30 s). Rows are pure; the frame is a small draggable box whose place is kept. Ids are test
   data only (ADR 0132). */

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import { alertListRows, alertListTitle } from '../app/public/js/scope-lists/alert-list.js';
import { coastListRows, COAST_LIST_AFTER_MS } from '../app/public/js/scope-lists/coast-list.js';
import { listsOf } from '../app/public/js/maps/map-types.js';
import { boxDrawn, clampPlace, listShown, setListShown } from '../app/public/js/scope-lists/list-frame.js';

test('LA/CA/MCI: one row per alert of those kinds shown here, kind then callsigns; suppressed ones are gone', () => {
  const rows = alertListRows([
    { id: '1|2', kind: 'CA', aCallsign: 'VIPER11', bCallsign: 'COLT21', shownAt: ['P1'] },
    { id: '1|3', kind: 'MCI', aCallsign: 'VIPER11', bCallsign: '4521', shownAt: ['P1'] },
    { id: 'LA:5', kind: 'LA', callsign: 'HAWK1', shownAt: ['P1'] },
    { id: 'x', kind: 'CA', aCallsign: 'A', bCallsign: 'B', shownAt: ['P1'], suppressedAt: ['P1'] },
    { id: 'r', kind: 'RUNWAY', callsigns: ['C'], shownAt: ['P1'] },
  ]);
  assert.deepEqual(rows.map(r => r.text), ['CA VIPER11 COLT21', 'MCI VIPER11 4521', 'LA HAWK1']);
  assert.equal(alertListTitle(false), 'LA/CA/MCI');
  assert.equal(alertListTitle(true), 'LA/CA/MCI  LA OFF');
});

test('Coast/Suspend: own tracks coasting 30 s or more, oldest first, with the time since the last return', () => {
  assert.equal(COAST_LIST_AFTER_MS, 30000);
  const rows = coastListRows([
    { callsign: 'VIPER11', mine: true, coast: true, sinceMs: 45000 },
    { callsign: 'COLT21', mine: true, coast: true, sinceMs: 29000 },
    { callsign: 'HAWK1', mine: false, coast: true, sinceMs: 90000 },
    { callsign: 'DUKE1', mine: true, coast: true, sinceMs: 125000 },
  ]);
  assert.deepEqual(rows.map(r => r.text), ['DUKE1 2:05', 'VIPER11 0:45']);
});

test('a frame\'s place is kept inside the map', () => {
  assert.deepEqual(clampPlace({ x: -10, y: 5000 }, { width: 800, height: 600 }, { width: 120, height: 40 }), { x: 0, y: 560 });
  assert.deepEqual(clampPlace(null, { width: 800, height: 600 }, { width: 120, height: 40 }, { x: 8, y: 8 }), { x: 8, y: 8 });
});

test('an empty list is not drawn, unless its title says something or the Lists menu is open to place it', () => {
  const at = { present: true, shown: true, rowCount: 0, keepsEmpty: false, placing: false };
  assert.equal(boxDrawn(at), false);
  assert.equal(boxDrawn({ ...at, rowCount: 1 }), true);
  assert.equal(boxDrawn({ ...at, keepsEmpty: true }), true);
  assert.equal(boxDrawn({ ...at, placing: true }), true);
  assert.equal(boxDrawn({ ...at, rowCount: 1, shown: false }), false);
  assert.equal(boxDrawn({ ...at, rowCount: 1, present: false }), false);
});

test('each map keeps its own lists', () => {
  let saves = 0;
  const one = { show: {}, save: () => { saves += 1; } }, two = { show: {}, save() {} };
  setListShown(one, 'alerts', false);
  assert.equal(listShown(one, 'alerts'), false);
  assert.equal(listShown(two, 'alerts'), true);
  assert.equal(saves, 1);
});

test('the lists by map type: alerts and coast on every radar map, the runway box not at a Center, none on a Ground map', () => {
  assert.deepEqual(listsOf('CENTER'), ['alerts', 'coast']);
  assert.deepEqual(listsOf('APPROACH'), ['alerts', 'coast', 'runway']);
  assert.deepEqual(listsOf('GROUND'), []);
});
