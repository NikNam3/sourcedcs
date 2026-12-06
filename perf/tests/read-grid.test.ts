/**
 * The grid reader (ADR 0176): multilinear between the printed keys, one gross weight step of extrapolation where the
 * table stops early, OutOfChart for everything else outside the printed cells.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { Grid } from '../src/core/data/types.ts';
import { between, bracket, gridRead, type GridValue } from '../src/core/read/grid.ts';
import { ok, outOfChart, type Read } from '../src/core/result.ts';

const FIG = 'X1-5';

/**
 * true_airspeed outer, gross_weight inner. Row 180 stops at 22 (a Vmin blank), the table's last filled gross weight is
 * 24, and 26 is printed but blank everywhere.
 */
const GRID: Grid = {
  id: 'fuel_flow',
  type: 'grid',
  keys: [
    { name: 'true_airspeed', unit: 'kt', values: [180, 210, 240] },
    { name: 'gross_weight', unit: '1000 lb', values: [20, 22, 24, 26] },
  ],
  value: { name: 'fuel_flow', unit: 'lb/h' },
  // prettier-ignore
  cells: [
    1000, 1100, null, null,
    1200, 1300, 1450, null,
    1500, 1650, 1800, null,
  ],
};

/** The cell at (210 kt, gw). */
const c = (gw: 20 | 22 | 24): number => ({ 20: 1200, 22: 1300, 24: 1450 })[gw];

const EXTRAPOLATE = { extrapolateKey: 'gross_weight' } as const;

function valueOf(read: Read<GridValue>): GridValue {
  assert.ok(read.ok, read.ok ? '' : JSON.stringify(read.error));
  return read.value;
}

function near(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${String(actual)} is not ${String(expected)}`);
}

describe('bracket', () => {
  const values = [20, 22, 24, 26];

  test('a value on a key gives that index twice', () => {
    assert.deepEqual(bracket(values, 20), { lo: 0, hi: 0 });
    assert.deepEqual(bracket(values, 24), { lo: 2, hi: 2 });
    assert.deepEqual(bracket(values, 26), { lo: 3, hi: 3 });
  });

  test('a value between two keys gives their indexes', () => {
    assert.deepEqual(bracket(values, 21), { lo: 0, hi: 1 });
    assert.deepEqual(bracket(values, 25.9), { lo: 2, hi: 3 });
  });

  test('outside the printed range, or NaN, is undefined', () => {
    assert.equal(bracket(values, 19.999), undefined);
    assert.equal(bracket(values, 26.001), undefined);
    assert.equal(bracket(values, NaN), undefined);
    assert.equal(bracket([], 20), undefined);
  });
});

describe('gridRead inside the printed cells', () => {
  test('on a key in every key reads the cell', () => {
    assert.deepEqual(
      gridRead(GRID, FIG, { true_airspeed: 210, gross_weight: 22 }),
      ok({ value: 1300, extrapolated: false }),
    );
  });

  test('between keys is the multilinear (here bilinear) mean of the corners', () => {
    const read = valueOf(gridRead(GRID, FIG, { true_airspeed: 225, gross_weight: 23 }));
    near(read.value, (1300 + 1450 + 1650 + 1800) / 4);
    assert.equal(read.extrapolated, false);
  });

  test('a value on one key uses that key alone', () => {
    near(valueOf(gridRead(GRID, FIG, { true_airspeed: 210, gross_weight: 21.5 })).value, 1200 + 0.75 * 100);
    near(valueOf(gridRead(GRID, FIG, { true_airspeed: 220, gross_weight: 20 })).value, 1200 + (300 * 10) / 30);
  });

  test('the key order in `at` does not matter', () => {
    assert.deepEqual(
      gridRead(GRID, FIG, { gross_weight: 23, true_airspeed: 225 }),
      gridRead(GRID, FIG, { true_airspeed: 225, gross_weight: 23 }),
    );
  });

  test('with extrapolateKey, a read inside the filled range is not extrapolated', () => {
    assert.deepEqual(
      gridRead(GRID, FIG, { true_airspeed: 210, gross_weight: 24 }, EXTRAPOLATE),
      ok({ value: 1450, extrapolated: false }),
    );
  });
});

describe('gridRead outside the printed cells', () => {
  test("outside a key's printed range is OutOfChart on that key with the printed range", () => {
    assert.deepEqual(
      gridRead(GRID, FIG, { true_airspeed: 170, gross_weight: 22 }),
      outOfChart(FIG, 'true_airspeed', 170, [180, 240]),
    );
    assert.deepEqual(
      gridRead(GRID, FIG, { true_airspeed: 210, gross_weight: 28 }),
      outOfChart(FIG, 'gross_weight', 28, [20, 26]),
    );
    assert.deepEqual(
      gridRead(GRID, FIG, { true_airspeed: 210, gross_weight: NaN }),
      outOfChart(FIG, 'gross_weight', NaN, [20, 26]),
    );
  });

  test('a blank inside a row is OutOfChart on the first key with no range (Review Focus 2)', () => {
    const blank = outOfChart(FIG, 'true_airspeed', 180, null);
    assert.deepEqual(gridRead(GRID, FIG, { true_airspeed: 180, gross_weight: 23 }), blank);
    assert.deepEqual(gridRead(GRID, FIG, { true_airspeed: 180, gross_weight: 23 }, EXTRAPOLATE), blank);
    assert.deepEqual(gridRead(GRID, FIG, { true_airspeed: 180, gross_weight: 24 }, EXTRAPOLATE), blank);
  });

  test('past the last filled gross weight without extrapolateKey is OutOfChart (a blank corner)', () => {
    assert.deepEqual(
      gridRead(GRID, FIG, { true_airspeed: 210, gross_weight: 25 }),
      outOfChart(FIG, 'true_airspeed', 210, null),
    );
    assert.deepEqual(
      gridRead(GRID, FIG, { true_airspeed: 210, gross_weight: 26 }),
      outOfChart(FIG, 'true_airspeed', 210, null),
    );
  });
});

describe('gridRead: one gross weight step of extrapolation (ADR 0176, Review Focus 1)', () => {
  test('half a step past the last filled column', () => {
    const read = valueOf(gridRead(GRID, FIG, { true_airspeed: 210, gross_weight: 25 }, EXTRAPOLATE));
    near(read.value, c(24) + 0.5 * (c(24) - c(22)));
    assert.equal(read.extrapolated, true);
  });

  test('a full step, at the next printed gross weight', () => {
    const read = valueOf(gridRead(GRID, FIG, { true_airspeed: 210, gross_weight: 26 }, EXTRAPOLATE));
    near(read.value, 2 * c(24) - c(22));
    assert.equal(read.extrapolated, true);
  });

  test('the other keys interpolate as usual', () => {
    const read = valueOf(gridRead(GRID, FIG, { true_airspeed: 225, gross_weight: 25 }, EXTRAPOLATE));
    near(read.value, (1450 + 75 + (1800 + 75)) / 2);
    assert.equal(read.extrapolated, true);
  });

  test('past the next printed gross weight is OutOfChart on gross_weight', () => {
    assert.deepEqual(
      gridRead(GRID, FIG, { true_airspeed: 210, gross_weight: 26.5 }, EXTRAPOLATE),
      outOfChart(FIG, 'gross_weight', 26.5, [20, 26]),
    );
  });

  test('a blank in either source cell is OutOfChart on the first key: never across a blank', () => {
    assert.deepEqual(
      gridRead(GRID, FIG, { true_airspeed: 180, gross_weight: 25 }, EXTRAPOLATE),
      outOfChart(FIG, 'true_airspeed', 180, null),
    );
    assert.deepEqual(
      gridRead(GRID, FIG, { true_airspeed: 195, gross_weight: 25 }, EXTRAPOLATE),
      outOfChart(FIG, 'true_airspeed', 195, null),
    );
  });

  test('only along extrapolateKey: true_airspeed is never extrapolated', () => {
    assert.deepEqual(
      gridRead(GRID, FIG, { true_airspeed: 250, gross_weight: 22 }, { extrapolateKey: 'true_airspeed' }),
      outOfChart(FIG, 'true_airspeed', 250, [180, 240]),
    );
  });

  test('a table that stops two columns early is out on gross_weight past the next column, with the range it reads', () => {
    const early: Grid = {
      ...GRID,
      keys: [{ name: 'gross_weight', unit: '1000 lb', values: [20, 22, 24, 26, 28] }],
      cells: [1, 2, 3, null, null],
    };
    assert.deepEqual(gridRead(early, FIG, { gross_weight: 26 }, EXTRAPOLATE), ok({ value: 4, extrapolated: true }));
    for (const gw of [27, 28, 30, 18]) {
      assert.deepEqual(
        gridRead(early, FIG, { gross_weight: gw }, EXTRAPOLATE),
        outOfChart(FIG, 'gross_weight', gw, [20, 26]),
      );
    }
    assert.deepEqual(gridRead(early, FIG, { gross_weight: 27 }), outOfChart(FIG, 'gross_weight', 27, null));
    assert.deepEqual(gridRead(early, FIG, { gross_weight: 30 }), outOfChart(FIG, 'gross_weight', 30, [20, 28]));
  });

  test('one filled column gives nothing to extrapolate from', () => {
    const one: Grid = {
      ...GRID,
      keys: [{ name: 'gross_weight', unit: '1000 lb', values: [20, 22] }],
      cells: [1, null],
    };
    assert.deepEqual(gridRead(one, FIG, { gross_weight: 20 }, EXTRAPOLATE), ok({ value: 1, extrapolated: false }));
    assert.deepEqual(
      gridRead(one, FIG, { gross_weight: 21 }, EXTRAPOLATE),
      outOfChart(FIG, 'gross_weight', 21, [20, 20]),
    );
  });

  test('a table filled to its last printed column has nothing to extrapolate', () => {
    const full: Grid = { ...GRID, keys: [{ name: 'gross_weight', unit: '1000 lb', values: [20, 22] }], cells: [1, 2] };
    assert.deepEqual(gridRead(full, FIG, { gross_weight: 22 }, EXTRAPOLATE), ok({ value: 2, extrapolated: false }));
    assert.deepEqual(
      gridRead(full, FIG, { gross_weight: 23 }, EXTRAPOLATE),
      outOfChart(FIG, 'gross_weight', 23, [20, 22]),
    );
  });
});

describe('gridRead: a single printed value and chain defects', () => {
  const single: Grid = { id: 'one', type: 'grid', keys: [], value: { name: 'fuel', unit: 'lb' }, cells: [650] };

  test('a 0-key grid reads its one cell for {}', () => {
    assert.deepEqual(gridRead(single, FIG, {}), ok({ value: 650, extrapolated: false }));
  });

  test('an `at` missing a key, or naming a key the grid lacks, throws', () => {
    assert.throws(() => gridRead(GRID, FIG, { true_airspeed: 210 }), /gross_weight/);
    assert.throws(() => gridRead(GRID, FIG, { true_airspeed: 210, gross_weight: 22, drag_index: 0 }), /drag_index/);
    assert.throws(() => gridRead(single, FIG, { gross_weight: 22 }), /gross_weight/);
  });

  test('an extrapolateKey the grid lacks throws', () => {
    assert.throws(() => gridRead(GRID, FIG, { true_airspeed: 210, gross_weight: 22 }, { extrapolateKey: 'gw' }), /gw/);
  });
});

describe('between', () => {
  const read = (value: number, extrapolated = false): Read<GridValue> => ok({ value, extrapolated });

  test('at the midpoint averages the two reads', () => {
    const result = valueOf(between(FIG, 'drag_index', 25, { at: 0, read: read(100) }, { at: 50, read: read(200) }));
    near(result.value, 150);
    assert.equal(result.extrapolated, false);
  });

  test('is linear in between and reads either end exactly', () => {
    near(valueOf(between(FIG, 'drag_index', 10, { at: 0, read: read(100) }, { at: 50, read: read(200) })).value, 120);
    near(valueOf(between(FIG, 'drag_index', 0, { at: 0, read: read(100) }, { at: 50, read: read(200) })).value, 100);
    near(valueOf(between(FIG, 'drag_index', 50, { at: 0, read: read(100) }, { at: 50, read: read(200) })).value, 200);
  });

  test('extrapolated is the OR of the two sides', () => {
    const lo = { at: 0, read: read(100) };
    const hi = { at: 50, read: read(200, true) };
    assert.equal(valueOf(between(FIG, 'drag_index', 25, lo, hi)).extrapolated, true);
    assert.equal(valueOf(between(FIG, 'drag_index', 75, hi, { at: 100, read: read(300) })).extrapolated, true);
  });

  test('a read on one key (lo and hi the same) is that read', () => {
    const one = { at: 50, read: read(200, true) };
    assert.deepEqual(between(FIG, 'drag_index', 50, one, one), read(200, true));
  });

  test('an OutOfChart on either side is returned as is', () => {
    const error = outOfChart(FIG, 'gross_weight', 37, [20, 36]);
    assert.deepEqual(between(FIG, 'drag_index', 25, { at: 0, read: error }, { at: 50, read: read(200) }), error);
    assert.deepEqual(between(FIG, 'drag_index', 25, { at: 0, read: read(100) }, { at: 50, read: error }), error);
  });

  test('x outside [lo.at, hi.at] is OutOfChart on the input with that range', () => {
    assert.deepEqual(
      between(FIG, 'drag_index', 60, { at: 0, read: read(100) }, { at: 50, read: read(200) }),
      outOfChart(FIG, 'drag_index', 60, [0, 50]),
    );
  });
});
