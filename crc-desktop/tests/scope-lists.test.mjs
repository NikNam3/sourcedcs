/* The STARS system lists on the scope (STATE-MODEL-PLAN-S4-ALERTS Task 7; TC-17-61, vNAS): the LA/CA/MCI list (one row
   per alert shown at this scope, `LA OFF` in its title when crc-sync says LA is off) and the Coast/Suspend list (own
   flights crc-sync has put in it). Rows are pure; the frame is a small draggable box whose place is kept. Ids are test
   data only (ADR 0132). */

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import { alertListRows, alertListTitle } from '../app/public/js/scope-lists/alert-list.js';
import { coastListRows } from '../app/public/js/scope-lists/coast-list.js';
import { listsOf } from '../app/public/js/maps/map-types.js';
import { boxDrawn } from '../app/public/js/scope-lists/list-frame.js';
import { clampPlace, dragList, placeList } from '../app/public/js/scope-lists/list-place.js';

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

test('Coast/Suspend: own flights crc-sync put in it, oldest first, with the time since the last return', () => {
  const now = 1_000_000;
  const flight = (callsign, holder, state, sinceMs) => ({ callsign, facts: { control: { values: { holder } } }, ...(state ? { coast: { state, at: now - sinceMs } } : {}) });
  const rows = coastListRows([
    flight('VIPER11', 'P1', 'LIST', 45000),
    flight('COLT21', 'P1', 'CST', 29000),
    flight('HAWK1', 'P2', 'LIST', 90000),
    flight('DUKE1', 'P1', 'LIST', 125000),
    flight('SNAKE1', 'P1', null),
  ], new Set(['P1']), now);
  assert.deepEqual(rows.map(r => r.text), ['DUKE1 2:05', 'VIPER11 0:45']);
});

test('a frame\'s place is kept inside the map', () => {
  assert.deepEqual(clampPlace({ x: -10, y: 5000 }, { width: 800, height: 600 }, { width: 120, height: 40 }), { x: 0, y: 560 });
  assert.deepEqual(clampPlace(null, { width: 800, height: 600 }, { width: 120, height: 40 }, { x: 8, y: 8 }), { x: 8, y: 8 });
});

test('an empty list is not drawn, unless its title says something', () => {
  const at = { present: true, shown: true, rowCount: 0, keepsEmpty: false };
  assert.equal(boxDrawn(at), false);
  assert.equal(boxDrawn({ ...at, rowCount: 1 }), true);
  assert.equal(boxDrawn({ ...at, keepsEmpty: true }), true);
  assert.equal(boxDrawn({ ...at, rowCount: 1, shown: false }), false);
  assert.equal(boxDrawn({ ...at, rowCount: 1, present: false }), false);
});

test('the lists by map type: alerts and coast on every radar map, the runway box not at a Center, all on the tactical map, none on a Ground map', () => {
  assert.deepEqual(listsOf('CENTER'), ['alerts', 'coast', 'sectorIn', 'sectorOut']);
  assert.deepEqual(listsOf('APPROACH'), ['alerts', 'coast', 'arrivals', 'departures', 'runway']);
  assert.deepEqual(listsOf('TACTICAL'), ['alerts', 'coast', 'runway']);
  assert.deepEqual(listsOf('GROUND'), []);
});

test('a list that is being dragged stays with the pointer when an update draws it again', () => {
  const on = {};
  const handle = { addEventListener: (type, fn) => { on[type] = fn; }, removeEventListener: () => {}, setPointerCapture: () => {} };
  const box = { style: { left: '0px', top: '0px' }, offsetWidth: 100, offsetHeight: 50, get offsetLeft() { return parseInt(this.style.left, 10); }, get offsetTop() { return parseInt(this.style.top, 10); } };
  const view = { container: { clientWidth: 800, clientHeight: 600 }, show: {}, save: () => {} };
  const place = () => placeList(view, 'x', box, { x: 8, y: 8 });
  dragList(view, 'x', box, handle, place);
  place();
  on.pointerdown({ target: { closest: () => null }, clientX: 10, clientY: 10, pointerId: 1, preventDefault() {}, stopPropagation() {} });
  on.pointermove({ clientX: 210, clientY: 310 });
  place(); // the update
  assert.deepEqual([box.style.left, box.style.top], ['208px', '308px']);
  on.pointerup();
  assert.deepEqual(view.show.lists.x.place, { x: 208, y: 308 });
  on.pointerdown({ target: { closest: () => null }, clientX: 210, clientY: 310, pointerId: 1, preventDefault() {}, stopPropagation() {} });
  on.pointermove({ clientX: 2000, clientY: 310 });
  on.pointerup();
  assert.equal(box.style.left, '700px', 'dropped outside: back inside the map');
});
