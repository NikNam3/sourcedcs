/**
 * B3-3, cruise ceilings and optimum cruise altitude, on the extracted data: trace ids, the MIL service ceiling
 * correction (+650 ft), the optimum Mach table read as a grid, the DI 100 curve that lies below 150 and 200
 * (ruling Q4), DI 150 on the ceiling panel interpolated between 100 and 200 (ruling Q14), and the drawn ranges.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { runExact } from '../src/core/ctx.ts';
import { cruiseCeilings, type CruiseCeilingInputs } from '../src/core/figures/b3-3.ts';
import { tracePaths } from '../src/core/path/trace.ts';
import type { Read } from '../src/core/result.ts';

import { exactOf, plain } from './helpers/chain.ts';
import { loadFigure } from './helpers/data.ts';

const fig = loadFigure('B3-3');
const run = (i: CruiseCeilingInputs) => exactOf((ctx) => cruiseCeilings(ctx, fig, i));

function valueOf(read: Read<number>): number {
  assert.ok(read.ok, read.ok ? '' : JSON.stringify(read.error));
  return read.value;
}

function assertOutOfChart(read: Read<number>, input: string): readonly [number, number] | null {
  assert.ok(!read.ok, `expected OutOfChart on ${input}, got ${read.ok ? String(read.value) : ''}`);
  assert.equal(read.error.figure, 'B3-3');
  assert.equal(read.error.input, input);
  return read.error.drawnRange;
}

const near = (actual: number, expected: number, tol: number): void => {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${String(actual)} is not within ${String(tol)} of ${String(expected)}`,
  );
};

const SAMPLE: CruiseCeilingInputs = { grossWeightLb: 33000, dragIndex: 150 };

describe('B3-3 cruise ceilings and optimum cruise altitude', () => {
  test('reads the optimum altitude, the cruise ceiling and the optimum Mach, in that order', () => {
    assert.deepEqual(
      run(SAMPLE).trace.map((t) => t.id),
      ['b3-3.optimum', 'b3-3.ceiling', 'b3-3.mach'],
    );
  });

  test('the service ceiling is the cruise ceiling + 650 ft, a correction and not a rounding point', () => {
    const { run: r } = runExact(plain((ctx) => cruiseCeilings(ctx, fig, SAMPLE)));
    assert.equal(valueOf(r.outputs.serviceCeilingFt), valueOf(r.outputs.cruiseCeilingFt) + 650);
  });

  test('altitudes in ft: the chart prints 1000 ft', () => {
    const { outputs } = run(SAMPLE);
    near(valueOf(outputs.optimumAltitudeFt), 34900, 300);
    near(valueOf(outputs.cruiseCeilingFt), 36240, 100);
  });

  test('the optimum Mach at DI 250 lies between the printed 0.82 (200) and 0.73 (300)', () => {
    const mach = valueOf(run({ grossWeightLb: 33000, dragIndex: 250 }).outputs.optimumMach);
    assert.ok(mach < 0.82 && mach > 0.73, String(mach));
    near(mach, 0.775, 1e-9);
  });

  test('the optimum Mach at a printed drag index is the printed value, and does not depend on GW', () => {
    for (const [dragIndex, mach] of [
      [0, 0.9],
      [50, 0.9],
      [100, 0.85],
      [150, 0.82],
      [200, 0.82],
      [300, 0.73],
      [400, 0.67],
    ] as const) {
      for (const grossWeightLb of [30000, 40000]) {
        assert.equal(valueOf(run({ grossWeightLb, dragIndex }).outputs.optimumMach), mach);
      }
    }
  });

  test('DI 100 lies below 150 on the optimum panel (ruling Q4); DI 125 reads between them', () => {
    const alt = (dragIndex: number) => valueOf(run({ grossWeightLb: 33000, dragIndex }).outputs.optimumAltitudeFt);
    assert.ok(alt(100) < alt(150));
    assert.ok(alt(100) < alt(125) && alt(125) < alt(150));
  });

  test('the ceiling has no DI 50 or 150 curve: they interpolate between their neighbours', () => {
    const ceiling = (dragIndex: number) => valueOf(run({ grossWeightLb: 30000, dragIndex }).outputs.cruiseCeilingFt);
    near(ceiling(50), (ceiling(0) + ceiling(100)) / 2, 1e-6);
    near(ceiling(150), (ceiling(100) + ceiling(200)) / 2, 1e-6);
  });

  test('gross weight below 20,000 or above 46,000 lb is OutOfChart on gross_weight (1000 lb)', () => {
    for (const grossWeightLb of [19000, 47000]) {
      const { outputs } = run({ grossWeightLb, dragIndex: 100 });
      assertOutOfChart(outputs.optimumAltitudeFt, 'gross_weight');
      assertOutOfChart(outputs.cruiseCeilingFt, 'gross_weight');
      assertOutOfChart(outputs.serviceCeilingFt, 'gross_weight');
    }
  });

  test("a gross weight past a curve's drawn end is OutOfChart on gross_weight with that curve's range", () => {
    const { outputs } = run({ grossWeightLb: 34000, dragIndex: 0 });
    const range = assertOutOfChart(outputs.cruiseCeilingFt, 'gross_weight');
    assert.ok(range !== null);
    near(range[0], 20, 0.05);
    near(range[1], 32, 0.05);
    valueOf(outputs.optimumAltitudeFt);
    const heavy = run({ grossWeightLb: 38000, dragIndex: 0 }).outputs.optimumAltitudeFt;
    const drawn = assertOutOfChart(heavy, 'gross_weight');
    assert.ok(drawn !== null);
    near(drawn[1], 36, 0.05);
  });

  test('drag index outside 0 to 400 is OutOfChart on drag_index in every output', () => {
    for (const dragIndex of [-10, 410]) {
      const { outputs } = run({ grossWeightLb: 33000, dragIndex });
      for (const read of Object.values(outputs)) assert.deepEqual(assertOutOfChart(read, 'drag_index'), [0, 400]);
    }
  });

  test('marks the optimum and ceiling curves, then the Mach grid cell it read', () => {
    const { marks } = tracePaths(plain((ctx) => cruiseCeilings(ctx, fig, SAMPLE)));
    assert.deepEqual(
      marks.map((m) => `${m.kind}/${m.panel}`),
      ['curve_family/optimum', 'curve_family/ceiling', 'grid/mach'],
    );
    assert.deepEqual(marks[2], {
      kind: 'grid',
      figure: 'B3-3',
      panel: 'mach',
      at: { drag_index: 150 },
      extrapolated: false,
    });
  });
});
