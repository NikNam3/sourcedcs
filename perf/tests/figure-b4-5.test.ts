/**
 * Figure B4-5, Best Cruise Altitude for Short Range Mission (sheet 1 penetration descent, sheet 2 maximum range
 * descent), on the extracted data: the rounding ids in read order, interpolation in every key, and OutOfChart at the
 * table's edges (ruling Q12 of docs/wip/TOLD-STEP2-P1.md).
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { panel } from '../src/core/data/panel.ts';
import { shortRange } from '../src/core/figures/b4-5.ts';
import { tracePaths } from '../src/core/path/trace.ts';
import type { Read } from '../src/core/result.ts';

import { exactOf, plain } from './helpers/chain.ts';
import { loadFigure } from './helpers/data.ts';

const sh1 = loadFigure('B4-5.sh1');
const sh2 = loadFigure('B4-5.sh2');

/** The value of an ok read; fails the test on an OutOfChart. */
function valueOf(read: Read<number>): number {
  assert.ok(read.ok, read.ok ? '' : JSON.stringify(read.error));
  return read.value;
}

/** Fails unless `read` is an OutOfChart of `figure` on `input` with `drawnRange`. */
function assertOutOfChart(
  read: Read<number>,
  figure: string,
  input: string,
  drawnRange: readonly [number, number],
): void {
  assert.ok(!read.ok, `expected OutOfChart on ${input}, got ${read.ok ? String(read.value) : ''}`);
  assert.equal(read.error.figure, figure);
  assert.equal(read.error.input, input);
  assert.deepEqual(read.error.drawnRange, drawnRange);
}

type Inputs = Parameters<typeof shortRange>[3];
const run1 = (i: Inputs) => exactOf((ctx) => shortRange(ctx, sh1, 'b4-5.sh1', i));

/** The manual's sample (Part 4 text, index 321): 30,900 ft, 1499 lb, 17.4 nm. */
const SAMPLE: Inputs = { grossWeightLb: 28000, rangeNm: 150, dragIndex: 200 };

/** A printed cell of the grid `id`, by row-major index. */
function cell(id: string, index: number): number {
  const value = panel(sh1, id, 'grid').cells[index];
  assert.ok(typeof value === 'number', `${id}[${String(index)}] is blank`);
  return value;
}

describe('B4-5 short range', () => {
  test('the sample reads altitude, fuel and descent in order, with the printed cells', () => {
    const { outputs, trace } = run1(SAMPLE);
    assert.deepEqual(
      trace.map((t) => t.id),
      ['b4-5.sh1.altitude', 'b4-5.sh1.fuel', 'b4-5.sh1.descent'],
    );
    assert.equal(valueOf(outputs.bestAltitudeFt), 30900);
    assert.equal(valueOf(outputs.fuelLb), 1499);
    assert.equal(valueOf(outputs.descentRangeNm), 17.4);
  });

  test('sheet 2 reads its own table under its own prefix', () => {
    const { outputs, trace } = exactOf((ctx) => shortRange(ctx, sh2, 'b4-5.sh2', SAMPLE));
    assert.deepEqual(
      trace.map((t) => t.id),
      ['b4-5.sh2.altitude', 'b4-5.sh2.fuel', 'b4-5.sh2.descent'],
    );
    const best = panel(sh2, 'best_altitude', 'grid').cells[2 * 5 + 2];
    assert.equal(valueOf(outputs.bestAltitudeFt), best);
  });

  test('a GW, range and DI between printed values interpolate in each key', () => {
    // GW 26 between 24 and 28 at range 150, DI 200: the mean of the two rows.
    const gw = run1({ ...SAMPLE, grossWeightLb: 26000 }).outputs;
    const at = (g: number, r: number) => g * 5 + r; // gross_weight index x total_range index
    const fuelAt = (g: number, r: number, d: number) => at(g, r) * 6 + d;
    assert.ok(
      Math.abs(valueOf(gw.bestAltitudeFt) - (cell('best_altitude', at(1, 2)) + cell('best_altitude', at(2, 2))) / 2) <
        1e-9,
    );
    assert.ok(
      Math.abs(valueOf(gw.fuelLb) - (cell('fuel', fuelAt(1, 2, 4)) + cell('fuel', fuelAt(2, 2, 4))) / 2) < 1e-9,
    );
    // Range 175 between 150 and 200.
    const range = run1({ ...SAMPLE, rangeNm: 175 }).outputs;
    assert.ok(
      Math.abs(
        valueOf(range.descentRangeNm) -
          (cell('descent_range', fuelAt(2, 2, 4)) + cell('descent_range', fuelAt(2, 3, 4))) / 2,
      ) < 1e-9,
    );
    // DI 225 between 200 and 250.
    const di = run1({ ...SAMPLE, dragIndex: 225 }).outputs;
    assert.ok(
      Math.abs(valueOf(di.fuelLb) - (cell('fuel', fuelAt(2, 2, 4)) + cell('fuel', fuelAt(2, 2, 5))) / 2) < 1e-9,
    );
    assert.equal(valueOf(di.bestAltitudeFt), 30900);
  });

  test('the path marks each grid after its read, with the keys it read at', () => {
    const { marks } = tracePaths(plain((ctx) => shortRange(ctx, sh1, 'b4-5.sh1', SAMPLE)));
    assert.deepEqual(marks, [
      {
        kind: 'grid',
        figure: 'B4-5.sh1',
        panel: 'best_altitude',
        at: { gross_weight: 28, total_range: 150 },
        extrapolated: false,
      },
      {
        kind: 'grid',
        figure: 'B4-5.sh1',
        panel: 'fuel',
        at: { gross_weight: 28, total_range: 150, drag_index: 200 },
        extrapolated: false,
      },
      {
        kind: 'grid',
        figure: 'B4-5.sh1',
        panel: 'descent_range',
        at: { gross_weight: 28, total_range: 150, drag_index: 200 },
        extrapolated: false,
      },
    ]);
  });

  test('a range of 300 nm is OutOfChart on total_range, [50, 250]', () => {
    for (const read of Object.values(run1({ ...SAMPLE, rangeNm: 300 }).outputs)) {
      assertOutOfChart(read, 'B4-5.sh1', 'total_range', [50, 250]);
    }
  });

  test('a GW of 44,000 lb is OutOfChart on gross_weight (1000 lb), [20, 40]', () => {
    for (const read of Object.values(run1({ ...SAMPLE, grossWeightLb: 44000 }).outputs)) {
      assertOutOfChart(read, 'B4-5.sh1', 'gross_weight', [20, 40]);
    }
  });

  test('DI 275 leaves the best altitude read (it has no drag index key); fuel and descent are OutOfChart on drag_index, [0, 250]', () => {
    const { outputs, trace } = run1({ ...SAMPLE, dragIndex: 275 });
    assert.equal(valueOf(outputs.bestAltitudeFt), 30900);
    assertOutOfChart(outputs.fuelLb, 'B4-5.sh1', 'drag_index', [0, 250]);
    assertOutOfChart(outputs.descentRangeNm, 'B4-5.sh1', 'drag_index', [0, 250]);
    assert.deepEqual(
      trace.map((t) => t.id),
      ['b4-5.sh1.altitude'],
    );
  });
});
