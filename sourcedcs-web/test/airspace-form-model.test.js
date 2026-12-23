'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const AirspaceForm = require('../public/js/airspace-admin/form-model.js');
const { formatBooking } = require('../public/js/booking-conflict.js');
const { toForm, toRecord, locked } = AirspaceForm;

const COMMON = { theater: 'Syria', controllingPositionId: 'CTR', sourceText: null };
const AREA = {
  ...COMMON, airspaceId: 'MOAE', kind: 'AREA', name: 'MOA East', type: 'MOA', usingPositionId: null,
  floor: { value: 5000, unit: 'MSL' }, ceiling: { value: 250, unit: 'FL' },
  geometry: { source: 'POLYGON', points: [[36.12345678, 36], [36, 37], [-37, -37.5]] },
  boundaryExempt: true, permanent: false, workingFrequencyMhz: 251.25,
};
const ROUTE = {
  ...COMMON, airspaceId: 'VR-101', kind: 'ROUTE', name: 'Low route', type: 'VR', usingPositionId: 'OPS',
  legs: [
    { fix: { name: 'A', lat: 36, lon: 36 }, floor: { value: 500, unit: 'AGL' }, ceiling: { value: 3000, unit: 'MSL' }, widthNm: 4 },
    { fix: { name: 'B', lat: 36.5, lon: 36.5 }, floor: null, ceiling: null, widthNm: null },
  ],
  defaultWidthNm: 5, workingFrequencyMhz: null,
};
const CZ = {
  ...COMMON, airspaceId: 'LTAG-CZ', kind: 'JURISDICTION', name: 'Incirlik CZ', sourceText: 'AIP LTAG AD 2.17',
  ownerPositionIds: ['LC', 'GC'], airspaceClass: 'D', vfrService: null, floor: null, ceiling: { value: 3000, unit: 'MSL' },
  geometry: { source: 'CIRCLE', centre: { lat: 37.003333, lon: 35.425 }, radiusNm: 5, cut: { from: [36.985, 35.323611], to: [37.075556, 35.476944] } },
  excludes: ['LTAG-X'],
};

test('a record comes out of the form as it went in, without what the SOT adds', () => {
  const uncut = { ...CZ, geometry: { ...CZ.geometry, cut: null }, airspaceClass: null, vfrService: 'ADVISORY', excludes: [] };
  for (const record of [AREA, { ...AREA, type: 'DANGER', permanent: true }, { ...AREA, geometry: null, floor: null, ceiling: null }, ROUTE, CZ, uncut]) {
    const stored = { ...record, origin: { from: 'HAND', id: null }, handSet: ['name'] };
    assert.deepEqual(toRecord(toForm(stored)), { record });
  }
});

test('a new one starts empty, and the empty fields are null', () => {
  const { record } = toRecord({ ...toForm({ theater: 'Syria', kind: 'AREA' }), airspaceId: ' W-1 ', name: ' West ' });
  assert.deepEqual(record, {
    theater: 'Syria', airspaceId: 'W-1', kind: 'AREA', name: 'West', controllingPositionId: null, sourceText: null,
    type: 'MOA', usingPositionId: null, floor: null, ceiling: null, geometry: null, boundaryExempt: false, permanent: false, workingFrequencyMhz: null,
  });
});

test('what cannot be read is named, all of it at once', () => {
  const area = toForm(AREA);
  area.floor = 'low';
  area.points[1] = ['36', 'east'];
  area.workingFrequencyMhz = '251,5';
  assert.deepEqual(toRecord(area), { errors: ['FLOOR: low', 'FREQUENCY: 251,5', 'Point 2: 36 east'] });
  const route = toForm(ROUTE);
  route.legs[0].ceiling = 'x';
  route.legs[1].lat = '';
  route.defaultWidthNm = 'wide';
  assert.deepEqual(toRecord(route), { errors: ['DEFAULT WIDTH: wide', 'Fix 1 CEILING: x', 'Fix 2: 36.5'] });
  const circle = toForm(CZ);
  circle.circle.lon = '';
  circle.circle.radiusNm = 'r';
  circle.circle.cut[1] = ['', ''];
  assert.deepEqual(toRecord(circle), { errors: ['CENTRE: 37.003333', 'RADIUS: r', 'CUT TO: no point'] });
});

test('the last fix is the exit: limits left from before it was the last are dropped', () => {
  const form = toForm(ROUTE);
  form.legs.pop();
  form.legs.unshift({ name: 'Z', lat: '35', lon: '35', floor: '', ceiling: '', widthNm: '' });
  assert.deepEqual(toRecord(form).record.legs[1], { fix: { name: 'A', lat: 36, lon: 36 }, floor: null, ceiling: null, widthNm: null });
});

test('points are read in every way the table takes them', () => {
  const form = toForm(AREA);
  form.points = [["N36°30'00\"", "E036°45'00\""], ['36.5', '37'], ['37', '37']];
  assert.deepEqual(toRecord(form).record.geometry.points, [[36.5, 36.75], [36.5, 37], [37, 37]]);
});

const at = (iso) => Date.parse('2026-12-16T' + iso + ':00.000Z');
const booking = {
  id: 'A7', resourceType: 'airspace', airspaceRef: { theater: 'Syria', airspaceId: 'MOAE' }, floor: null, ceiling: { value: 150, unit: 'FL' },
  callsigns: ['VIPER 1', 'COLT 2'], startTime: '2026-12-16T14:00:00.000Z', endTime: '2026-12-16T15:00:00.000Z',
};

test('a running booking fixes the type, the limits and the outline', () => {
  assert.equal(locked(AREA, [booking], at('13:59')), null);
  assert.deepEqual(locked(AREA, [booking], at('14:00')), { fields: ['type', 'floor', 'ceiling', 'geometry'], booking });
  assert.equal(locked(AREA, [booking], at('15:00')), null);
  assert.equal(locked({ ...AREA, airspaceId: 'MOAW' }, [booking], at('14:30')), null);
  assert.equal(locked({ ...AREA, theater: 'Caucasus' }, [booking], at('14:30')), null);
  assert.equal(locked(AREA, [{ ...booking, resourceType: 'controller', airspaceRef: undefined }], at('14:30')), null);
});

test('the booking in the way is one line, an open limit being the area\'s own', () => {
  const conflict = { id: 7, startUtc: booking.startTime, endUtc: booking.endTime, floor: null, ceiling: booking.ceiling, callsigns: booking.callsigns };
  assert.equal(formatBooking(conflict, AREA), '5000–FL150 · 2026-12-16 14:00Z–15:00Z · VIPER 1, COLT 2');
  assert.equal(formatBooking(booking, AREA), '5000–FL150 · 2026-12-16 14:00Z–15:00Z · VIPER 1, COLT 2');
  const night = { ...conflict, ceiling: null, endUtc: '2026-12-17T01:00:00.000Z', callsigns: [] };
  assert.equal(formatBooking(night, null), 'Whole area · 2026-12-16 14:00Z–2026-12-17 01:00Z');
});
