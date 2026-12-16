/**
 * The climbout charts on the extracted data: B3-1 (MIL) and B3-2 sheets 1 and 2 (MAX AB) through the shared reader
 * `climbout`. Trace ids, the fuel scale in hundreds of pounds, the drawn ranges of every pilot input, and the heavy
 * GW curves that end inside the panel (ruling Q13): a carried position they do not draw names the temperature, never
 * the carried axis.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { Ctx } from '../src/core/ctx.ts';
import { panel } from '../src/core/data/panel.ts';
import type { FigureFile } from '../src/core/data/types.ts';
import { climboutMil } from '../src/core/figures/b3-1.ts';
import { climboutMaxAbToAb, climboutMaxAbToMil } from '../src/core/figures/b3-2.ts';
import type { ClimboutInputs, ClimboutOutputs } from '../src/core/figures/climbout.ts';
import { tracePaths } from '../src/core/path/trace.ts';
import { curveFamily } from '../src/core/read/curve-family.ts';
import type { Read } from '../src/core/result.ts';

import { exactOf, plain } from './helpers/chain.ts';
import { loadFigure } from './helpers/data.ts';

/** The value of an ok read; fails the test on an OutOfChart. */
function valueOf(read: Read<number>): number {
  assert.ok(read.ok, read.ok ? '' : JSON.stringify(read.error));
  return read.value;
}

/** Fails unless `read` is an OutOfChart of `figure` on `input`; returns its drawn range. */
function assertOutOfChart(read: Read<number>, figure: string, input: string): readonly [number, number] | null {
  assert.ok(!read.ok, `expected OutOfChart on ${input}, got ${read.ok ? String(read.value) : ''}`);
  assert.equal(read.error.figure, figure);
  assert.equal(read.error.input, input);
  return read.error.drawnRange;
}

const near = (actual: number, expected: number, tol = 1e-6): void => {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${String(actual)} is not within ${String(tol)} of ${String(expected)}`,
  );
};

type Sheet = {
  readonly name: string;
  readonly figure: string;
  readonly prefix: string;
  readonly fn: (ctx: Ctx, fig: FigureFile, i: ClimboutInputs) => ClimboutOutputs;
};

const SHEETS: readonly Sheet[] = [
  { name: 'B3-1 (MIL)', figure: 'B3-1', prefix: 'b3-1', fn: climboutMil },
  { name: 'B3-2 sheet 1 (MAX AB to MIL climb)', figure: 'B3-2.sh1', prefix: 'b3-2.sh1', fn: climboutMaxAbToMil },
  { name: 'B3-2 sheet 2 (MAX AB to MAX AB climb)', figure: 'B3-2.sh2', prefix: 'b3-2.sh2', fn: climboutMaxAbToAb },
];

/** A mid-chart entry on every sheet. */
const BASE: ClimboutInputs = { tempC: 15, altitudeFt: 2000, grossWeightLb: 28000, dragIndex: 100 };
const at = (change: Partial<ClimboutInputs>): ClimboutInputs => ({ ...BASE, ...change });

const OUTPUTS = ['fuelLb', 'timeMin', 'distanceNm'] as const;

for (const sheet of SHEETS) {
  const fig = loadFigure(sheet.figure);
  const run = (i: ClimboutInputs) => exactOf((ctx) => sheet.fn(ctx, fig, i));

  describe(`${sheet.name} climbout`, () => {
    test('reads fuel, time and distance, each at its GW then its drag index panel, in that order', () => {
      const p = sheet.prefix;
      assert.deepEqual(
        run(BASE).trace.map((t) => t.id),
        [`${p}.fuel.gw`, `${p}.fuel.di`, `${p}.time.gw`, `${p}.time.di`, `${p}.distance.gw`, `${p}.distance.di`],
      );
    });

    test('fuel is read in pounds: the chart prints hundreds of pounds', () => {
      const carry = valueOf(curveFamily(panel(fig, 'temp', 'curve_family'), fig.id, BASE.tempC, BASE.altitudeFt));
      const hundreds = valueOf(curveFamily(panel(fig, 'fuel_gw', 'curve_family'), fig.id, carry, 28));
      const { trace } = run(BASE);
      near(trace[0]?.value ?? NaN, hundreds * 100);
    });

    test('drag index 0 is the baseline: each output is its GW reading', () => {
      const { outputs, trace } = run(at({ dragIndex: 0 }));
      near(valueOf(outputs.fuelLb), trace[0]?.value ?? NaN);
      near(valueOf(outputs.timeMin), trace[2]?.value ?? NaN);
      near(valueOf(outputs.distanceNm), trace[4]?.value ?? NaN);
    });

    // Not with drag index: the guide lines run both ways (ruling Q3).
    test('every output grows with gross weight, temperature and pressure altitude', () => {
      const base = run(BASE).outputs;
      for (const change of [{ grossWeightLb: 36000 }, { tempC: 35 }, { altitudeFt: 6000 }]) {
        const more = run(at(change)).outputs;
        for (const key of OUTPUTS) {
          assert.ok(valueOf(more[key]) > valueOf(base[key]), `${key} with ${JSON.stringify(change)}`);
        }
      }
    });

    test('temperature outside -20 to 60 C is OutOfChart on temperature, every output', () => {
      for (const tempC of [-21, 61]) {
        const { outputs, trace } = run(at({ tempC }));
        for (const key of OUTPUTS) {
          const range = assertOutOfChart(outputs[key], fig.id, 'temperature');
          assert.ok(range !== null);
          near(range[0], -20, 0.2);
          near(range[1], 60, 0.2);
        }
        assert.deepEqual(trace, []);
      }
    });

    test('pressure altitude outside SL to 8,000 ft is OutOfChart on pressure_altitude, every output', () => {
      for (const altitudeFt of [-100, 8100]) {
        const { outputs } = run(at({ altitudeFt }));
        for (const key of OUTPUTS) {
          assert.deepEqual(assertOutOfChart(outputs[key], fig.id, 'pressure_altitude'), [0, 8000]);
        }
      }
    });

    test('gross weight outside 16,000 to 48,000 lb is OutOfChart on gross_weight (1000 lb), every output', () => {
      for (const grossWeightLb of [15000, 49000]) {
        const { outputs } = run(at({ grossWeightLb }));
        for (const key of OUTPUTS) {
          assert.deepEqual(assertOutOfChart(outputs[key], fig.id, 'gross_weight'), [16, 48]);
        }
      }
    });

    test('drag index outside 0 to 400 is OutOfChart on drag_index, every output', () => {
      for (const dragIndex of [-10, 410]) {
        const { outputs } = run(at({ dragIndex }));
        for (const key of OUTPUTS) assertOutOfChart(outputs[key], fig.id, 'drag_index');
      }
    });

    test('marks the temperature panel once, then each output GW and drag index panel', () => {
      const { marks } = tracePaths(plain((ctx) => sheet.fn(ctx, fig, BASE)));
      assert.deepEqual(
        marks.map((m) => m.panel),
        ['temp', 'fuel_gw', 'fuel_di', 'time_gw', 'time_di', 'distance_gw', 'distance_di'],
      );
      assert.ok(marks.every((m) => m.figure === fig.id));
    });
  });
}

describe('B3-1: the heavy GW curves end inside the panel (ruling Q13)', () => {
  const fig = loadFigure('B3-1');
  const run = (i: ClimboutInputs) => exactOf((ctx) => climboutMil(ctx, fig, i));

  test('at 60 C and 8,000 ft every output is OutOfChart on temperature from 36,000 lb up, never on the carried axis', () => {
    for (const grossWeightLb of [36000, 40000, 44000, 46000, 48000]) {
      const { outputs, trace } = run(at({ tempC: 60, altitudeFt: 8000, grossWeightLb }));
      for (const key of OUTPUTS) assert.equal(assertOutOfChart(outputs[key], 'B3-1', 'temperature'), null);
      assert.deepEqual(trace, []);
    }
  });

  test('the same hot and high climbout reads at 32,000 lb, whose curve draws the whole carried line', () => {
    // At drag index 0: the time reading (4.86 min) lies above the top guide line at the baseline (4.50).
    const { outputs } = run(at({ tempC: 60, altitudeFt: 8000, grossWeightLb: 32000, dragIndex: 0 }));
    for (const key of OUTPUTS) valueOf(outputs[key]);
  });

  test('a GW reading above the top guide line at the baseline is OutOfChart on that output, in chart units', () => {
    const { outputs } = run(at({ tempC: 60, altitudeFt: 8000, grossWeightLb: 32000, dragIndex: 100 }));
    const range = assertOutOfChart(outputs.timeMin, 'B3-1', 'time');
    assert.ok(range !== null);
    near(range[1], 4.5, 0.01);
  });

  test('48,000 lb reads where its curve is drawn (cold, at sea level)', () => {
    const { outputs } = run(at({ tempC: -10, altitudeFt: 0, grossWeightLb: 48000 }));
    for (const key of OUTPUTS) valueOf(outputs[key]);
  });

  test('between two curves, one drawn short of the carried position: OutOfChart on temperature', () => {
    // 34,000 lb at 60 C, 7,000 ft: between the 32 curve (drawn to x 296.96) and 36 (to x 268.44).
    const { outputs } = run(at({ tempC: 60, altitudeFt: 7000, grossWeightLb: 34000 }));
    for (const key of OUTPUTS) assert.equal(assertOutOfChart(outputs[key], 'B3-1', 'temperature'), null);
  });
});

describe('B3-2: the GW curves draw the whole carried line, but sheet 2 time 48', () => {
  test('sheet 1 reads 48,000 lb at 60 C and 8,000 ft in every output', () => {
    const fig = loadFigure('B3-2.sh1');
    const { outputs } = exactOf((ctx) =>
      climboutMaxAbToMil(ctx, fig, { tempC: 60, altitudeFt: 8000, grossWeightLb: 48000, dragIndex: 0 }),
    );
    for (const key of OUTPUTS) valueOf(outputs[key]);
  });

  test('sheet 2 at 60 C and 8,000 ft, 48,000 lb gives fuel and distance but time is OutOfChart on temperature', () => {
    const fig = loadFigure('B3-2.sh2');
    const { outputs } = exactOf((ctx) =>
      climboutMaxAbToAb(ctx, fig, { tempC: 60, altitudeFt: 8000, grossWeightLb: 48000, dragIndex: 0 }),
    );
    valueOf(outputs.fuelLb);
    valueOf(outputs.distanceNm);
    assert.equal(assertOutOfChart(outputs.timeMin, 'B3-2.sh2', 'temperature'), null);
  });
});
