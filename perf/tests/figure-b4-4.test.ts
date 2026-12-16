/**
 * Figure B4-4, Diversion Decision (divert sheets 1-2, loiter sheets 3-4), on the extracted data: the rounding ids in
 * read order, the bracketing of the altitude blocks across a sheet pair, interpolation in fuel and altitude, and
 * OutOfChart at the table's edges and on its blank rows (ruling Q11 of docs/wip/TOLD-STEP2-P1.md).
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { divert, loiter } from '../src/core/figures/b4-4.ts';
import { tracePaths } from '../src/core/path/trace.ts';
import type { Read } from '../src/core/result.ts';

import { exactOf, plain } from './helpers/chain.ts';
import { loadFigureSet } from './helpers/data.ts';

const figs = loadFigureSet(['B4-4.sh1', 'B4-4.sh2', 'B4-4.sh3', 'B4-4.sh4']);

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
  drawnRange: readonly [number, number] | null,
): void {
  assert.ok(!read.ok, `expected OutOfChart on ${input}, got ${read.ok ? String(read.value) : ''}`);
  assert.equal(read.error.figure, figure);
  assert.equal(read.error.input, input);
  assert.deepEqual(read.error.drawnRange, drawnRange);
}

const DIVERT_IDS = [
  'b4-4.divert.remain_range',
  'b4-4.divert.remain_mach',
  'b4-4.divert.remain_descent',
  'b4-4.divert.remain_descent_fuel',
  'b4-4.divert.optimum_range',
  'b4-4.divert.optimum_altitude',
  'b4-4.divert.optimum_mach',
  'b4-4.divert.optimum_descent',
  'b4-4.divert.optimum_descent_fuel',
];
const LOITER_IDS = [
  'b4-4.loiter.remain_time',
  'b4-4.loiter.remain_mach',
  'b4-4.loiter.remain_descent',
  'b4-4.loiter.remain_descent_fuel',
  'b4-4.loiter.optimum_time',
  'b4-4.loiter.optimum_altitude',
  'b4-4.loiter.optimum_mach',
  'b4-4.loiter.optimum_descent',
  'b4-4.loiter.optimum_descent_fuel',
];

type Inputs = Parameters<typeof divert>[2];
const runDivert = (i: Inputs) => exactOf((ctx) => divert(ctx, figs, i));
const runLoiter = (i: Inputs) => exactOf((ctx) => loiter(ctx, figs, i));

/** The manual's sample (Part 4 text, index 320-321): 600 lb over base at 5000 ft MSL. */
const SAMPLE: Inputs = { fuelLb: 600, altitudeFt: 5000 };

describe('B4-4 divert', () => {
  test('the sample reads the nine ids in order, with the printed cells (68 nm, 0.46, 9/41; 93 nm, 30,000 ft, 0.70, 53/184)', () => {
    const { outputs, trace } = runDivert(SAMPLE);
    assert.deepEqual(
      trace.map((t) => t.id),
      DIVERT_IDS,
    );
    assert.deepEqual(
      [
        outputs.remainRangeNm,
        outputs.remainMach,
        outputs.remainDescentNm,
        outputs.remainDescentFuelLb,
        outputs.optimumRangeNm,
        outputs.optimumAltitudeFt,
        outputs.optimumMach,
        outputs.optimumDescentNm,
        outputs.optimumDescentFuelLb,
      ].map(valueOf),
      [68, 0.46, 9, 41, 93, 30000, 0.7, 53, 184],
    );
  });

  test('700 lb at 7,500 ft interpolates in fuel and between the 5,000 and 10,000 ft blocks', () => {
    const { outputs } = runDivert({ fuelLb: 700, altitudeFt: 7500 });
    // Range: 5k block (68 + 89) / 2 = 78.5, 10k block (79 + 103) / 2 = 91; halfway is 84.75.
    assert.ok(Math.abs(valueOf(outputs.remainRangeNm) - 84.75) < 1e-9);
    // Arrow Mach 0.46 and 0.50; footnotes 9/41 and 16/70.
    assert.ok(Math.abs(valueOf(outputs.remainMach) - 0.48) < 1e-9);
    assert.ok(Math.abs(valueOf(outputs.remainDescentNm) - 12.5) < 1e-9);
    assert.ok(Math.abs(valueOf(outputs.remainDescentFuelLb) - 55.5) < 1e-9);
    // Optimum altitude: 5k (30.0 + 35.0) / 2 = 32.5, 10k (35.0 + 35.0) / 2 = 35; halfway 33.75 (1000 ft).
    assert.ok(Math.abs(valueOf(outputs.optimumAltitudeFt) - 33750) < 1e-6);
  });

  test('an altitude between the sheets brackets 10,000 ft (sheet 1) and 20,000 ft (sheet 2)', () => {
    const { outputs } = runDivert({ fuelLb: 600, altitudeFt: 15000 });
    // Range: 79 at 10k, 103 at 20k.
    assert.ok(Math.abs(valueOf(outputs.remainRangeNm) - 91) < 1e-9);
  });

  test('the path marks each grid it read, low block then high block, and one block on a printed altitude', () => {
    const between = tracePaths(plain((ctx) => divert(ctx, figs, { fuelLb: 700, altitudeFt: 7500 }))).marks;
    assert.equal(between.length, 18);
    assert.deepEqual(between[0], {
      kind: 'grid',
      figure: 'B4-4.sh1',
      panel: 'at5000.range',
      at: { fuel_on_board: 700 },
      extrapolated: false,
    });
    assert.deepEqual(between[1], {
      kind: 'grid',
      figure: 'B4-4.sh1',
      panel: 'at10000.range',
      at: { fuel_on_board: 700 },
      extrapolated: false,
    });
    const third = between[2];
    assert.ok(third?.kind === 'grid');
    assert.equal(third.panel, 'at5000.remain_mach');
    assert.deepEqual(third.at, {});
    const on = tracePaths(plain((ctx) => divert(ctx, figs, SAMPLE))).marks;
    assert.deepEqual(
      on.map((m) => m.panel),
      [
        'at5000.range',
        'at5000.remain_mach',
        'at5000.remain_descent_range',
        'at5000.remain_descent_fuel',
        'at5000.optimum_range',
        'at5000.optimum_altitude',
        'at5000.optimum_mach',
        'at5000.descent_range',
        'at5000.descent_fuel',
      ],
    );
  });

  test('fuel under 200 lb or over 2,000 lb is OutOfChart on fuel_on_board, [200, 2000], and reads no id', () => {
    for (const fuelLb of [150, 2100]) {
      const { outputs, trace } = runDivert({ fuelLb, altitudeFt: 5000 });
      for (const read of Object.values(outputs)) assertOutOfChart(read, 'B4-4.sh1', 'fuel_on_board', [200, 2000]);
      assert.deepEqual(trace, []);
    }
  });

  test('an altitude above 40,000 ft or below sea level is OutOfChart on altitude (1000 ft), [0, 40]', () => {
    const high = runDivert({ fuelLb: 600, altitudeFt: 45000 });
    for (const read of Object.values(high.outputs)) assertOutOfChart(read, 'B4-4.sh2', 'altitude', [0, 40]);
    assert.ok(!high.outputs.remainRangeNm.ok && high.outputs.remainRangeNm.error.value === 45);
    assert.deepEqual(high.trace, []);
    const low = runDivert({ fuelLb: 600, altitudeFt: -500 });
    for (const read of Object.values(low.outputs)) assertOutOfChart(read, 'B4-4.sh1', 'altitude', [0, 40]);
  });

  test('the blank 200 lb row of the 40,000 ft block: 200 lb there, or bracketing it, is OutOfChart on fuel_on_board, [400, 2000]', () => {
    for (const altitudeFt of [40000, 35000]) {
      const { outputs, trace } = runDivert({ fuelLb: 200, altitudeFt });
      for (const read of Object.values(outputs)) assertOutOfChart(read, 'B4-4.sh2', 'fuel_on_board', [400, 2000]);
      assert.deepEqual(trace, []);
    }
    assert.equal(valueOf(runDivert({ fuelLb: 200, altitudeFt: 30000 }).outputs.remainRangeNm), 56);
    assert.equal(valueOf(runDivert({ fuelLb: 400, altitudeFt: 40000 }).outputs.remainRangeNm), 111);
  });
});

describe('B4-4 loiter', () => {
  test('the sample reads the nine ids in order, with the printed cells (15 min, 0.35, 7/34; 16 min, 20,000 ft, 0.46, 30/116)', () => {
    const { outputs, trace } = runLoiter(SAMPLE);
    assert.deepEqual(
      trace.map((t) => t.id),
      LOITER_IDS,
    );
    assert.deepEqual(
      [
        outputs.remainTimeMin,
        outputs.remainMach,
        outputs.remainDescentNm,
        outputs.remainDescentFuelLb,
        outputs.optimumTimeMin,
        outputs.optimumAltitudeFt,
        outputs.optimumMach,
        outputs.optimumDescentNm,
        outputs.optimumDescentFuelLb,
      ].map(valueOf),
      [15, 0.35, 7, 34, 16, 20000, 0.46, 30, 116],
    );
  });

  test('sea level needs no descent: 0 nm and 0 lb; the 400 lb row climbs to 0 ft', () => {
    const { outputs } = runLoiter({ fuelLb: 400, altitudeFt: 0 });
    assert.equal(valueOf(outputs.remainDescentNm), 0);
    assert.equal(valueOf(outputs.remainDescentFuelLb), 0);
    assert.equal(valueOf(outputs.optimumAltitudeFt), 0);
    assert.equal(valueOf(outputs.remainTimeMin), 9);
  });

  test('every loiter block leaves 200 lb blank: [400, 2000] on sheet 3', () => {
    for (const altitudeFt of [0, 5000, 10000]) {
      const { outputs } = runLoiter({ fuelLb: 300, altitudeFt });
      for (const read of Object.values(outputs)) assertOutOfChart(read, 'B4-4.sh3', 'fuel_on_board', [400, 2000]);
    }
  });

  test('30,000 and 40,000 ft also leave 400 lb blank: [600, 2000], also when 20,000 ft brackets it', () => {
    for (const altitudeFt of [30000, 40000, 25000]) {
      const { outputs } = runLoiter({ fuelLb: 500, altitudeFt });
      for (const read of Object.values(outputs)) assertOutOfChart(read, 'B4-4.sh4', 'fuel_on_board', [600, 2000]);
    }
    assert.equal(valueOf(runLoiter({ fuelLb: 500, altitudeFt: 20000 }).outputs.remainTimeMin), 17);
  });

  test('fuel 150 and 2,100 lb, altitude 45,000 ft: OutOfChart on fuel_on_board and altitude', () => {
    assertOutOfChart(
      runLoiter({ fuelLb: 2100, altitudeFt: 5000 }).outputs.remainTimeMin,
      'B4-4.sh3',
      'fuel_on_board',
      [400, 2000],
    );
    assertOutOfChart(
      runLoiter({ fuelLb: 150, altitudeFt: 20000 }).outputs.optimumTimeMin,
      'B4-4.sh4',
      'fuel_on_board',
      [400, 2000],
    );
    assertOutOfChart(
      runLoiter({ fuelLb: 600, altitudeFt: 45000 }).outputs.remainTimeMin,
      'B4-4.sh4',
      'altitude',
      [0, 40],
    );
  });
});
