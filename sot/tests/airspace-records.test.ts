import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isBookable, validateAirspace } from '../src/domains/airspaces/validate.ts';
import { BOX, CZ, MOAE, RAPCON, VR1 } from './helpers/airspace-records.ts';

type Obj = Record<string, unknown>;

function check(record: object, key?: string) {
  const r = record as Obj;
  return validateAirspace(key ?? `${String(r['theater'])}/${String(r['airspaceId'])}`, r);
}

function refuses(record: object, detail: RegExp): void {
  const checked = check(record);
  assert.ok(!checked.ok, `passed, expected ${String(detail)}`);
  assert.match(checked.detail, detail);
}

function without(record: object, ...fields: string[]): Obj {
  return Object.fromEntries(Object.entries(record).filter(([name]) => !fields.includes(name)));
}

test('one record of each kind passes unchanged', () => {
  for (const record of [MOAE, VR1, CZ, RAPCON]) assert.deepEqual(check(record), { ok: true, value: record });
});

test('a code is one a controller can type without it meaning something else', () => {
  for (const airspaceId of ['MOAE', 'W-12', 'R-101', 'LTAG-CZ', 'CVN-72-CCA', 'AB', 'ABCDEFGHIJKLMNOP']) {
    assert.equal(check({ ...MOAE, airspaceId }).ok, true, airspaceId);
  }
  for (const airspaceId of ['B', 'R101', '12-W', 'moae', 'MOA-', 'MOA--1', '-MOA', 'ABCDEFGHIJKLMNOPQ', 'MOA E', 7]) {
    refuses({ ...MOAE, airspaceId }, /^airspaceId/);
  }
});

test('the key is the theater and the code of the record', () => {
  const checked = check(MOAE, 'Syria/MOAW');
  assert.ok(!checked.ok);
  assert.match(checked.detail, /^key must be .*Syria\/MOAE/);
});

test('the common fields', () => {
  refuses({ ...MOAE, kind: 'BLOB' }, /^kind/);
  refuses({ ...MOAE, theater: '' }, /^theater/);
  for (const name of ['', ' MOA', 'x'.repeat(41), 3]) refuses({ ...MOAE, name }, /^name/);
  for (const id of ['', 'ctr', 'A B', 7]) refuses({ ...MOAE, controllingPositionId: id }, /^controllingPositionId/);
  refuses({ ...MOAE, sourceText: 'x'.repeat(601) }, /^sourceText/);
  assert.equal(check({ ...MOAE, sourceText: 'AIP Türkiye' }).ok, true);
});

test('what only the SOT writes, and fields that went, are unknown', () => {
  for (const extra of [
    { jointUse: true },
    { controllingFacilityId: 'CENTER' },
    { handSet: [] },
    { origin: { from: 'HAND', id: null } },
    { legs: [] },
    { excludes: [] },
  ]) {
    refuses({ ...MOAE, ...extra }, /unknown field/);
  }
  refuses({ ...CZ, type: 'MOA' }, /unknown field type/);
  refuses({ ...CZ, workingFrequencyMhz: 251 }, /unknown field workingFrequencyMhz/);
});

test('an AREA is one of the nine types, and a bookable one has a controlling Position', () => {
  for (const type of ['MOA', 'RESTRICTED', 'WARNING', 'PROHIBITED', 'DANGER', 'ALERT', 'CFA', 'NSA', 'ATCAA']) {
    assert.equal(check({ ...MOAE, type }).ok, true, type);
  }
  refuses({ ...MOAE, type: 'RANGE' }, /^type/);
  for (const type of ['MOA', 'RESTRICTED', 'WARNING', 'DANGER', 'ATCAA']) {
    refuses({ ...MOAE, type, controllingPositionId: null }, /^controllingPositionId/);
  }
  assert.equal(check({ ...MOAE, type: 'PROHIBITED', controllingPositionId: null }).ok, true);
  refuses({ ...MOAE, boundaryExempt: 'yes' }, /^boundaryExempt/);
  for (const mhz of [29.9, 400.1, '251']) refuses({ ...MOAE, workingFrequencyMhz: mhz }, /^workingFrequencyMhz/);
});

test('the limits are a band, and AGL is allowed', () => {
  assert.equal(check({ ...MOAE, floor: { value: 500, unit: 'AGL' } }).ok, true);
  refuses({ ...MOAE, floor: { value: 250, unit: 'FL' } }, /^ceiling must be above floor/);
  refuses({ ...MOAE, floor: 5000 }, /^floor/);
});

test('only the five types a controller makes hot are bookable', () => {
  const types = ['MOA', 'RESTRICTED', 'WARNING', 'DANGER', 'ATCAA', 'PROHIBITED', 'ALERT', 'CFA', 'NSA'] as const;
  assert.deepEqual(
    types.filter((type) => isBookable({ ...MOAE, type })),
    ['MOA', 'RESTRICTED', 'WARNING', 'DANGER', 'ATCAA'],
  );
  assert.equal(isBookable(VR1), false);
  assert.equal(isBookable(CZ), false);
});

test('a restricted or danger area published as always active is never booked, and needs no Position', () => {
  for (const type of ['RESTRICTED', 'DANGER'] as const) {
    assert.equal(check({ ...MOAE, type, permanent: true, controllingPositionId: null }).ok, true, type);
    assert.equal(isBookable({ ...MOAE, type, permanent: true }), false, type);
  }
  refuses({ ...MOAE, permanent: true }, /^permanent is for a RESTRICTED or DANGER area, not a MOA/);
  refuses({ ...MOAE, type: 'DANGER', permanent: 'H24' }, /^permanent/);
});

test('an outline is a polygon or a circle; an AREA may have none, a JURISDICTION may not', () => {
  assert.equal(check({ ...MOAE, geometry: null }).ok, true);
  assert.equal(check({ ...MOAE, geometry: CZ.geometry }).ok, true);
  refuses({ ...CZ, geometry: null }, /^geometry/);
  const points = (list: unknown) => ({ ...MOAE, geometry: { source: 'POLYGON', points: list } });
  const ring = (n: number) =>
    Array.from({ length: n }, (_, i) => [36 + Math.sin((2 * Math.PI * i) / n), 36 + Math.cos((2 * Math.PI * i) / n)]);
  assert.equal(check(points(ring(200))).ok, true);
  refuses(points(ring(2)), /3 to 200 points/);
  refuses(points(ring(201)), /3 to 200 points/);
  refuses(points([...ring(4), ring(4)[0]]), /repeat its first point/);
  refuses(
    points([
      [36, 36],
      [37, 37],
      [36, 37],
      [37, 36],
    ]),
    /crosses itself/,
  );
  refuses(
    points([
      [36, 36],
      [91, 37],
      [36, 37],
    ]),
    /\[lat, lon\]/,
  );
  refuses({ ...MOAE, geometry: { ...BOX, drawingRef: {} } }, /unknown field drawingRef/);
  refuses({ ...MOAE, geometry: { source: 'DCS_DRAWING', points: ring(4) } }, /POLYGON or CIRCLE/);
});

test('a circle has a fixed centre, a bounded radius and a cut of two different points', () => {
  const circle = (extra: Obj) => ({
    ...CZ,
    geometry: { source: 'CIRCLE', centre: { lat: 37, lon: 35 }, radiusNm: 5, ...extra },
  });
  const bare = check(circle({}));
  assert.ok(bare.ok && bare.value.kind === 'JURISDICTION');
  assert.deepEqual(bare.value.geometry, { source: 'CIRCLE', centre: { lat: 37, lon: 35 }, radiusNm: 5, cut: null });
  for (const radiusNm of [0, 250.1, '5']) refuses(circle({ radiusNm }), /radiusNm/);
  for (const centre of [{ hullId: 'CVN-72' }, { lat: 97, lon: 35 }, { lat: 37, lon: 35, hullId: 'X' }, null]) {
    refuses(circle({ centre }), /centre/);
  }
  for (const cut of [{ from: [37, 35] }, { from: [37, 35], to: [37, 35] }, { from: [37, 35], to: [97, 35] }]) {
    refuses(circle({ cut }), /cut/);
  }
});

test('a ROUTE has at least two legs, the last only the exit fix', () => {
  const [first, exit] = VR1.legs;
  refuses({ ...VR1, legs: [exit] }, /^legs/);
  refuses({ ...VR1, legs: [first, first] }, /last leg/);
  refuses({ ...VR1, legs: [{ ...first, fix: { name: '', lat: 36, lon: 36 } }, exit] }, /leg 1/);
  refuses({ ...VR1, legs: [{ ...first, widthNm: 101 }, exit] }, /leg 1 widthNm/);
  refuses({ ...VR1, legs: [{ ...first, floor: { value: 4000, unit: 'MSL' } }, exit] }, /leg 1 ceiling/);
  refuses({ ...VR1, legs: [{ ...first, segment: 1 }, exit] }, /unknown field segment/);
  refuses({ ...VR1, defaultWidthNm: 0 }, /^defaultWidthNm/);
  refuses({ ...VR1, type: 'MOA' }, /^type/);
});

test("a JURISDICTION area's class, owners and VFR service", () => {
  refuses({ ...CZ, airspaceClass: 'X' }, /^airspaceClass/);
  refuses({ ...CZ, ownerPositionIds: [] }, /^ownerPositionIds .*at least one/);
  refuses({ ...CZ, ownerPositionIds: ['LC', 'LC'] }, /^ownerPositionIds .*different/);
  refuses({ ...CZ, airspaceClass: 'G' }, /^ownerPositionIds .*Class G/);
  assert.equal(check({ ...CZ, airspaceClass: 'G', ownerPositionIds: [] }).ok, true);
  refuses({ ...CZ, airspaceClass: 'A', vfrService: 'ADVISORY' }, /^vfrService/);
  refuses({ ...CZ, vfrService: 'SOME' }, /^vfrService/);
  refuses({ ...RAPCON, vfrService: null }, /^vfrService/);
  refuses({ ...CZ, excludes: ['LTAG-CZ'] }, /^excludes .*itself/);
  refuses({ ...CZ, excludes: ['r1'] }, /^excludes/);
});

test('a missing optional field is stored as null, false or an empty list', () => {
  const area = check(
    without(
      MOAE,
      'sourceText',
      'usingPositionId',
      'floor',
      'ceiling',
      'geometry',
      'boundaryExempt',
      'permanent',
      'workingFrequencyMhz',
    ),
  );
  assert.deepEqual(area, {
    ok: true,
    value: { ...MOAE, floor: null, ceiling: null, geometry: null, workingFrequencyMhz: null },
  });
  assert.deepEqual(check(without(CZ, 'excludes', 'vfrService', 'floor', 'sourceText')), { ok: true, value: CZ });
  const [first, exit] = VR1.legs;
  assert.deepEqual(check({ ...VR1, legs: [first, { fix: exit?.fix }] }), { ok: true, value: VR1 });
});
