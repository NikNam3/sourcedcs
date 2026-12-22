'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const BookingAirspace = require('../public/js/bookings-airspace.js');

const row = (airspaceId, kind, type) => ({ key: 'Syria/' + airspaceId, version: 1, record: { theater: 'Syria', airspaceId, kind, type, name: airspaceId } });
const FORM = {
  theater: 'Syria', airspaceId: 'MOAE', startDate: '2026-12-16', startTime: '1400', endDate: '2026-12-16', endTime: '1530',
  floor: '', ceiling: '', callsigns: '',
};
const BOOKING = {
  id: 'A7', resourceType: 'airspace', airspaceRef: { theater: 'Syria', airspaceId: 'MOAE' }, floor: { value: 5000, unit: 'MSL' }, ceiling: null,
  callsigns: ['VIPER 1'], startTime: '2026-12-16T14:00:35.165Z', endTime: '2026-12-16T15:30:00.000Z', bookedBy: { sub: 'u1', name: 'One' },
};

test('only the types a controller makes hot are offered', () => {
  const types = ['MOA', 'RESTRICTED', 'WARNING', 'PROHIBITED', 'ALERT', 'CFA', 'NSA', 'ATCAA'];
  const rows = [...types.map(t => row(t, 'AREA', t)), row('VR-1', 'ROUTE', 'VR'), row('CZ', 'JURISDICTION')];
  assert.deepEqual(BookingAirspace.bookable(rows).map(r => r.record.type), ['MOA', 'RESTRICTED', 'WARNING', 'ATCAA']);
});

test('an empty floor and ceiling book the whole area', () => {
  assert.deepEqual(BookingAirspace.fromForm(FORM), { body: {
    resourceType: 'airspace', airspaceRef: { theater: 'Syria', airspaceId: 'MOAE' },
    startTime: '2026-12-16T14:00:00.000Z', endTime: '2026-12-16T15:30:00.000Z', floor: null, ceiling: null, callsigns: [],
  } });
});

test('a block and the callsigns are read as typed', () => {
  const { body } = BookingAirspace.fromForm({ ...FORM, floor: '5000', ceiling: 'fl150', callsigns: ' viper 1, colt 2,, ' });
  assert.deepEqual([body.floor, body.ceiling, body.callsigns], [{ value: 5000, unit: 'MSL' }, { value: 150, unit: 'FL' }, ['VIPER 1', 'COLT 2']]);
});

test('what cannot be read is named', () => {
  const error = (o) => BookingAirspace.fromForm({ ...FORM, ...o }).error;
  assert.equal(error({ floor: 'low' }), 'FLOOR: low');
  assert.equal(error({ ceiling: 'x' }), 'CEILING: x');
  assert.equal(error({ startTime: '14:00' }), 'START: 14:00');
  assert.equal(error({ endTime: '2460' }), 'END: 2460');
  assert.equal(error({ endDate: '', endTime: '' }), 'END: no time');
  assert.equal(error({ airspaceId: '' }), 'AIRSPACE: none');
});

test('an edit sends only what was changed: a start between two minutes stays as it is', () => {
  const form = BookingAirspace.toForm(BOOKING);
  assert.deepEqual(form, { ...FORM, floor: '5000', callsigns: 'VIPER 1' });
  const changes = (o) => BookingAirspace.changesOf(BOOKING, BookingAirspace.fromForm({ ...form, ...o }).body);
  assert.deepEqual(changes({}), {});
  assert.deepEqual(changes({ callsigns: 'VIPER 1, COLT 2' }), { callsigns: ['VIPER 1', 'COLT 2'] });
  assert.deepEqual(changes({ floor: '', endTime: '1600' }), { endTime: '2026-12-16T16:00:00.000Z', floor: null });
  assert.deepEqual(changes({ startTime: '1401' }), { startTime: '2026-12-16T14:01:00.000Z' });
});

test('the board has a card for every bookable area, and for a booked one that is gone', () => {
  const rows = [{ ...row('MOAW', 'AREA', 'MOA') }, row('CZ', 'JURISDICTION')];
  rows[0].record = { ...rows[0].record, name: 'MOA West', floor: null, ceiling: { value: 250, unit: 'FL' }, workingFrequencyMhz: 251 };
  assert.deepEqual(BookingAirspace.cards(rows, [BOOKING]), [
    { id: 'Syria/MOAE', theater: 'Syria', name: 'MOAE', frequency: '', band: '', area: null },
    { id: 'Syria/MOAW', theater: 'Syria', name: 'MOA West', frequency: '251', band: 'SFC–FL250', area: rows[0].record },
  ]);
});
