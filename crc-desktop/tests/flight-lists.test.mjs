// The flight lists on a map (scope-lists/flight-lists.js, flight-columns.js, table-state.js): who is in which, what a row says and in what order.
// Ids are test data only (ADR 0132).
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import { FLIGHT_COLUMNS } from '../app/public/js/scope-lists/flight-columns.js';
import { FLIGHT_LISTS } from '../app/public/js/scope-lists/flight-lists.js';
import { columnTurned, inOrder, sortedBy, tableState } from '../app/public/js/scope-lists/table-state.js';

const T = Date.UTC(2026, 11, 26, 14, 0);
const FACTS = {
  rules: { state: 'IFR' }, surface: { state: 'AIRBORNE', values: { runwayEnd: null, holdShort: [] } }, clearance: { state: 'CLEARED', values: { destination: 'AAAA' } },
  vertical: { state: 'ASSIGNED', values: { alt: 240, lo: null, hi: null } }, lateral: { state: 'ROUTE', values: { heading: null, approach: null } },
};
const row = (id, over = {}, facts = {}) => ({ id, flight: { callsign: id, aircraft: { type: 'C17', wake: 'H' }, beacon: '4521', facts: { ...FACTS, ...facts }, filed: { departure: 'BBBB', altitude: 'F350' } },
  record: null, trackId: null, track: null, fpm: null, enters: null, exits: null, lands: null, departs: null, isMine: false, isHere: false, offered: null, isReleaseAsked: false, sector: 'C1', ...over });
const inn = (id, min, over = {}) => row(id, { isHere: true, enters: { positions: ['P'], isInside: false, at: min === null ? null : T + min * 60_000, fix: 'FIXAA' }, ...over });
const says = (key, r) => FLIGHT_COLUMNS[key].text(r);
const listOf = (key, rows, fields = []) => rows.filter(r => FLIGHT_LISTS[key].has(r, fields)).map(r => r.id);

test('every list names columns there are, and is sorted by one it shows', () => {
  for (const [key, { columns, off, sort }] of Object.entries(FLIGHT_LISTS)) {
    assert.ok(columns.every(k => FLIGHT_COLUMNS[k]) && off.every(k => columns.includes(k)), key);
    assert.ok(tableState({ columns, off, sort }, {}).shown.includes(sort), key);
    assert.equal(columns[0], 'cs');
  }
  assert.deepEqual(tableState(FLIGHT_LISTS.sectorIn, {}).shown, ['cs', 'atyp', 'afl', 'cfl', 'copn', 'etn', 'ades', 'si']);
  assert.deepEqual(tableState(FLIGHT_LISTS.sectorOut, {}).shown, ['cs', 'atyp', 'afl', 'cfl', 'copx', 'etx', 'ades', 'si']);
});

test('the Center: mine go out, the others that come to one of my Positions on this map come in', () => {
  const rows = [row('MINE', { isMine: true, isHere: true }), inn('COMES', 5), row('ELSEWHERE', { isMine: true }), inn('TO-MY-OTHER-MAP', 5, { isHere: false }), row('NOBODYS')];
  assert.deepEqual(listOf('sectorOut', rows), ['MINE']);
  assert.deepEqual(listOf('sectorIn', rows), ['COMES']);
});

test('the approach: who lands at its airfields, once it is mine, offered or on its way in; who departs from them', () => {
  const lands = { field: 'AAAA', at: T, nm: 40 };
  const rows = [row('MINE', { isMine: true, lands }), inn('COMES', 5, { lands }), row('OFFERED', { lands, offered: {} }), row('FAR', { lands }), row('OVER', { isMine: true, lands: { ...lands, field: 'CCCC' } }),
    row('OUT', { departs: 'AAAA', isMine: true }), row('OTHER-FIELD', { departs: 'CCCC' })];
  assert.deepEqual(listOf('arrivals', rows, ['AAAA']), ['MINE', 'COMES', 'OFFERED']);
  assert.deepEqual(listOf('departures', rows, ['AAAA']), ['OUT']);
});

test('what a row says', () => {
  const r = inn('RCH1', 7, { lands: { field: 'AAAA', at: null, nm: 88 } });
  assert.deepEqual(['cs', 'atyp', 'w', 'assr', 'afl', 'cfl', 'rfl', 'copn', 'etn', 'copx', 'etx', 'nm', 'eta', 'adep', 'ades', 'fr', 'si'].map(k => says(k, r)),
    ['RCH1', 'C17', 'H', '4521', '', '240', '350', 'FIXAA', '14:07', '', '', ' 88', '--:--', 'BBBB', 'AAAA', 'I', 'C1']);
  assert.equal(says('etn', inn('IN', null, { enters: { positions: ['P'], isInside: true, at: null, fix: null } })), '');
  assert.equal(says('etx', row('MINE', { isMine: true })), '--:--', 'later than it can be said');
  const seen = { altitude: { source: 'MODE_C', ft: 35_020 }, ssr: { code: '2000' } };
  assert.deepEqual([says('afl', row('A', { track: seen, fpm: -900 })), says('pssr', row('A', { track: seen }))], ['350↓', '2000']);
  assert.equal(says('afl', row('A', { track: { ...seen, coast: true } })), '');
});

test('a departure: how far it is and its release', () => {
  const at = (state, clearance = 'CLEARED', asked = false) => { const r = row('D', { isReleaseAsked: asked }, { surface: { state, values: { runwayEnd: null, holdShort: ['AAAA/05'] } }, clearance: { state: clearance, values: {} } });
    return ['sts', 'rwy', 'rel'].map(k => says(k, r)); };
  assert.deepEqual(at('TAXIING'), ['TAXI', '05', '']);
  assert.deepEqual(at('HOLDING_SHORT', 'HOLD_FOR_RELEASE', true), ['HS', '05', 'REQ']);
  assert.deepEqual(at('CLEARED_FOR_TAKEOFF', 'RELEASED'), ['T/O', '05', 'REL']);
  assert.deepEqual(at('AIRBORNE', 'RELEASED')[2], '');
});

test('in order of time: inside first, no time last, also the other way round', () => {
  const rows = [inn('NONE', null), inn('LATE', 9), inn('SOON', 2), inn('INSIDE', null, { enters: { positions: ['P'], isInside: true, at: null, fix: null } })];
  const by = (changes, held) => inOrder(rows, tableState(FLIGHT_LISTS.sectorIn, changes), held).map(r => r.id);
  assert.deepEqual(by({}), ['INSIDE', 'SOON', 'LATE', 'NONE']);
  assert.deepEqual(by({ isDown: true }), ['LATE', 'SOON', 'INSIDE', 'NONE']);
  assert.deepEqual(by({ length: 3 }).length, 3);
  assert.deepEqual(by({}, ['LATE', 'GONE', 'SOON']), ['LATE', 'SOON', 'INSIDE', 'NONE'], 'the pointer is over it: they keep their places');
});

test('departures: the furthest first', () => {
  const at = (id, state) => row(id, {}, { surface: { state, values: { runwayEnd: null, holdShort: [] } } });
  const rows = [at('TAXI', 'TAXIING'), at('AIR', 'AIRBORNE'), at('HS', 'HOLDING_SHORT')];
  assert.deepEqual(inOrder(rows, tableState(FLIGHT_LISTS.departures, {})).map(r => r.id), ['AIR', 'HS', 'TAXI']);
});

test('what a click on the title bar keeps; what is kept and no good is as delivered', () => {
  const spec = FLIGHT_LISTS.sectorIn, now = tableState(spec, {});
  assert.deepEqual([sortedBy(now, 'cs'), sortedBy(now, 'etn'), sortedBy({ ...now, isDown: true }, 'etn')].map(s => [s.sort, s.isDown]), [['cs', false], ['etn', true], ['etn', false]]);
  const without = tableState(spec, columnTurned(spec, now, 'ades'));
  assert.deepEqual([without.shown.includes('ades'), without.shown.length], [false, now.shown.length - 1]);
  assert.deepEqual(tableState(spec, columnTurned(spec, without, 'ades')).shown, now.shown);
  assert.deepEqual(tableState(spec, { off: 'x', sort: 'nope', length: 7, isDown: 'yes', isFolded: 1 }), now);
  assert.equal(tableState(spec, { off: spec.columns }).shown[0], 'cs', 'the callsign always');
});
