import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ceilingFt, checkLimit, floorFt, isBand, type Limit, type Unit } from '../src/domains/limits.ts';

const ALL: readonly Unit[] = ['MSL', 'AGL', 'FL'];
const msl = (value: number): Limit => ({ value, unit: 'MSL' });
const agl = (value: number): Limit => ({ value, unit: 'AGL' });
const fl = (value: number): Limit => ({ value, unit: 'FL' });

test('a limit is kept as it was typed, and a missing one is null', () => {
  for (const limit of [msl(0), msl(100000), agl(500), fl(0), fl(1000)]) {
    assert.deepEqual(checkLimit(limit, 'floor', ALL), { ok: true, value: limit });
  }
  assert.deepEqual(checkLimit(null, 'floor', ALL), { ok: true, value: null });
  assert.deepEqual(checkLimit(undefined, 'floor', ALL), { ok: true, value: null });
});

test('anything else is refused, naming the field', () => {
  const bad = [
    msl(1.5),
    msl(-1),
    msl(100001),
    fl(1001),
    { value: '5000', unit: 'MSL' },
    { value: 5000, unit: 'FT' },
    { value: 5000 },
    { value: 5000, unit: 'MSL', note: 'x' },
    5000,
    'FL280',
    [],
  ];
  for (const value of bad) {
    const checked = checkLimit(value, 'ceiling', ALL);
    assert.ok(!checked.ok, JSON.stringify(value));
    assert.match(checked.detail, /^ceiling/);
  }
  assert.equal(checkLimit(agl(500), 'floor', ['MSL', 'FL']).ok, false);
});

test('limits compare in feet: a flight level is hundreds, AGL is the surface below and unlimited above', () => {
  assert.equal(floorFt(fl(280)), 28000);
  assert.equal(ceilingFt(fl(280)), 28000);
  assert.equal(floorFt(msl(5000)), 5000);
  assert.equal(floorFt(agl(500)), -Infinity);
  assert.equal(ceilingFt(agl(500)), Infinity);
  assert.equal(floorFt(null), -Infinity);
  assert.equal(ceilingFt(null), Infinity);
});

test('a band has its floor below its ceiling', () => {
  for (const [floor, ceiling] of [
    [null, null],
    [null, msl(3000)],
    [msl(5000), fl(150)],
    [agl(300), agl(500)],
    [agl(500), msl(3000)],
  ] as const) {
    assert.equal(isBand(floor, ceiling), true, JSON.stringify([floor, ceiling]));
  }
  for (const [floor, ceiling] of [
    [agl(500), agl(300)],
    [agl(500), agl(500)],
    [fl(100), msl(10000)],
    [msl(5000), msl(3000)],
  ] as const) {
    assert.equal(isBand(floor, ceiling), false, JSON.stringify([floor, ceiling]));
  }
});
