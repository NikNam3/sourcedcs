/**
 * The climb charts on the extracted data: B3-4 (MIL) and B3-5 (MAX AB) sheet 1 through `climbFuel`, the climb
 * schedules through `climbSchedule`, and `climbTimeDistance` on a sheet 2 built from sheet 1's panels (the sheet 2
 * data is not extracted yet). Trace ids, SL below the lowest altitude line (ruling Q15), the climb to the ceiling
 * against a typed altitude and an altitude above the drawn lines (Review Focus 5, in figure-climb-ceiling.test.ts),
 * the temperature deviation limits.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { runExact } from '../src/core/ctx.ts';
import { panel } from '../src/core/data/panel.ts';
import type { ClimbInputs } from '../src/core/figures/climb.ts';
import { milClimbFuel, milClimbSchedule, milClimbTimeDistance } from '../src/core/figures/b3-4.ts';
import { maxAbClimbFuel, maxAbClimbSchedule, maxAbClimbTimeDistance } from '../src/core/figures/b3-5.ts';
import type { PathMark } from '../src/core/path/mark.ts';
import type { Read } from '../src/core/result.ts';

import { exactOf, plain } from './helpers/chain.ts';
import { loadFigure } from './helpers/data.ts';

const b34 = loadFigure('B3-4.sh1');
const b35 = loadFigure('B3-5.sh1');

function valueOf(read: Read<number>): number {
  assert.ok(read.ok, read.ok ? '' : JSON.stringify(read.error));
  return read.value;
}

/** Fails unless `read` is an OutOfChart of `figure` on `input`; returns the error. */
function outOf(read: Read<number>, figure: string, input: string) {
  assert.ok(!read.ok, `expected OutOfChart on ${input}, got ${read.ok ? String(read.value) : ''}`);
  assert.equal(read.error.figure, figure);
  assert.equal(read.error.input, input);
  return read.error;
}

/** Part 3's example (text page 309): 33,000 lb, DI 150, +10 °C. */
const SAMPLE: ClimbInputs = {
  grossWeightLb: 33000,
  altitudeFt: 34900,
  dragIndex: 150,
  tempDeviationC: 10,
  toCeiling: false,
};
const at = (change: Partial<ClimbInputs>): ClimbInputs => ({ ...SAMPLE, ...change });
const mil = (i: ClimbInputs) => exactOf((ctx) => milClimbFuel(ctx, b34, i));
const milFuel = (i: ClimbInputs) => mil(i).outputs.fuelLb;
const ab = (i: ClimbInputs) => exactOf((ctx) => maxAbClimbFuel(ctx, b35, i));

describe('climb fuel (sheet 1)', () => {
  test('reads the drag index curves, then the temperature guide lines', () => {
    assert.deepEqual(
      mil(SAMPLE).trace.map((t) => t.id),
      ['b3-4.sh1.di', 'b3-4.sh1.temp'],
    );
    assert.deepEqual(
      ab(SAMPLE).trace.map((t) => t.id),
      ['b3-5.sh1.di', 'b3-5.sh1.temp'],
    );
  });

  test('the manual example: 1087 lb to 34,900 ft, 1142 lb to 35,550 ft, within 2 %', () => {
    assert.ok(Math.abs(valueOf(milFuel(SAMPLE)) - 1087) <= 0.02 * 1087);
    assert.ok(Math.abs(valueOf(milFuel(at({ altitudeFt: 35550 }))) - 1142) <= 0.02 * 1142);
  });

  test('a standard day skips the guide lines but still reads the temp id, at the drag index curve value', () => {
    const { outputs, trace } = mil(at({ tempDeviationC: 0 }));
    assert.deepEqual(
      trace.map((t) => t.id),
      ['b3-4.sh1.di', 'b3-4.sh1.temp'],
    );
    assert.equal(trace[1]?.value, trace[0]?.value);
    assert.equal(valueOf(outputs.fuelLb), trace[0]?.value);
  });

  test('warmer than standard costs more fuel, colder less', () => {
    const standard = valueOf(milFuel(at({ tempDeviationC: 0 })));
    assert.ok(valueOf(milFuel(at({ tempDeviationC: 15 }))) > standard);
    assert.ok(valueOf(milFuel(at({ tempDeviationC: -15 }))) < standard);
  });

  test('marks the altitude line, the drag index curve and the guide lines, in order', () => {
    const marks: PathMark[] = [];
    runExact(
      plain((ctx) => milClimbFuel(ctx, b34, SAMPLE)),
      (m) => marks.push(m),
    );
    assert.deepEqual(
      marks.map((m) => [m.kind, m.panel]),
      [
        ['curve_family', 'altitude'],
        ['curve_family', 'fuel.di'],
        ['guideline_panel', 'fuel.temp'],
      ],
    );
    const [top, lower] = marks;
    assert.ok(top?.kind === 'curve_family' && lower?.kind === 'curve_family');
    assert.equal(top.input, 33);
    assert.equal(top.param, 34.9);
    assert.equal(lower.input, top.output);
  });
});

describe('SL is the top frame left edge (ruling Q15)', () => {
  test('to SL on a standard day: no fuel (the curves start within 1 lb of 0)', () => {
    assert.ok(Math.abs(valueOf(milFuel(at({ altitudeFt: 0, tempDeviationC: 0 })))) < 1);
    assert.ok(Math.abs(valueOf(ab(at({ altitudeFt: 0, tempDeviationC: 0 })).outputs.fuelLb)) < 1);
  });

  test('below the lowest line (5,000 ft) the carry runs from SL to that line: 68 lb to 2,500 ft', () => {
    const half = valueOf(milFuel(at({ altitudeFt: 2500 })));
    const lowest = valueOf(milFuel(at({ altitudeFt: 5000 })));
    assert.ok(half > 0 && half < lowest, `${String(half)} between 0 and ${String(lowest)}`);
    assert.ok(Math.abs(half - 68) <= 50, `${String(half)} within one minor division (50 lb) of 68`);
  });

  test('the carry meets the lowest line at its altitude', () => {
    const just = valueOf(milFuel(at({ altitudeFt: 4999.999 })));
    assert.ok(Math.abs(just - valueOf(milFuel(at({ altitudeFt: 5000 })))) < 0.01);
  });
});

describe('temperature deviation', () => {
  test('±20 °C reads; ±25 °C is OutOfChart on temperature_deviation, signed as typed', () => {
    valueOf(milFuel(at({ tempDeviationC: 20 })));
    valueOf(milFuel(at({ tempDeviationC: -20 })));
    const warm = outOf(milFuel(at({ tempDeviationC: 25 })), 'B3-4.sh1', 'temperature_deviation');
    assert.equal(warm.value, 25);
    assert.ok(warm.drawnRange !== null && warm.drawnRange[1] >= 19.9 && warm.drawnRange[0] >= 0);
    const cold = outOf(milFuel(at({ tempDeviationC: -25 })), 'B3-4.sh1', 'temperature_deviation');
    assert.equal(cold.value, -25);
    assert.ok(cold.drawnRange !== null && cold.drawnRange[0] <= -19.9 && cold.drawnRange[1] <= 0);
  });

  test('fuel above the 1800 lb line at the baseline is OutOfChart on fuel when the deviation is not 0', () => {
    const heavy = at({ grossWeightLb: 48000, dragIndex: 300, toCeiling: true });
    assert.ok(valueOf(milFuel({ ...heavy, tempDeviationC: 0 })) > 1800);
    const error = outOf(milFuel(heavy), 'B3-4.sh1', 'fuel');
    assert.ok(error.drawnRange !== null && Math.abs(error.drawnRange[1] - 1800) < 1);
  });
});

describe('climb schedule', () => {
  const milSchedule = (dragIndex: number) => exactOf((ctx) => milClimbSchedule(ctx, b34, { dragIndex }));

  test('DI 150 is 390 KIAS / M 0.82 (the example), read as kias then mach', () => {
    const { outputs, trace } = milSchedule(150);
    assert.equal(valueOf(outputs.kias), 390);
    assert.equal(valueOf(outputs.mach), 0.82);
    assert.deepEqual(
      trace.map((t) => t.id),
      ['b3-4.sh1.kias', 'b3-4.sh1.mach'],
    );
  });

  test('DI 175 lies between DI 150 and DI 200', () => {
    const { outputs } = milSchedule(175);
    assert.ok(Math.abs(valueOf(outputs.kias) - 377.5) < 1e-9);
    assert.ok(Math.abs(valueOf(outputs.mach) - 0.82) < 1e-9);
  });

  test('B3-5 DI 150 is 565 KIAS / M 0.90', () => {
    const { outputs, trace } = exactOf((ctx) => maxAbClimbSchedule(ctx, b35, { dragIndex: 150 }));
    assert.equal(valueOf(outputs.kias), 565);
    assert.equal(valueOf(outputs.mach), 0.9);
    assert.deepEqual(
      trace.map((t) => t.id),
      ['b3-5.sh1.kias', 'b3-5.sh1.mach'],
    );
  });

  test('a drag index outside 0 to 400 is OutOfChart on drag_index', () => {
    outOf(milSchedule(450).outputs.kias, 'B3-4.sh1', 'drag_index');
    outOf(milSchedule(-10).outputs.mach, 'B3-4.sh1', 'drag_index');
  });

  test('marks each grid it read', () => {
    const marks: PathMark[] = [];
    runExact(
      plain((ctx) => milClimbSchedule(ctx, b34, { dragIndex: 175 })),
      (m) => marks.push(m),
    );
    assert.deepEqual(marks, [
      { kind: 'grid', figure: 'B3-4.sh1', panel: 'schedule.airspeed', at: { drag_index: 175 }, extrapolated: false },
      { kind: 'grid', figure: 'B3-4.sh1', panel: 'schedule.mach', at: { drag_index: 175 }, extrapolated: false },
    ]);
  });
});

const b34b = loadFigure('B3-4.sh2');
const b35b = loadFigure('B3-5.sh2');
const milTd = (i: ClimbInputs) => exactOf((ctx) => milClimbTimeDistance(ctx, b34b, i));
const abTd = (i: ClimbInputs) => exactOf((ctx) => maxAbClimbTimeDistance(ctx, b35b, i));

describe('climb time and distance (sheet 2)', () => {
  test('reads time then distance, each its drag index curves then its guide lines', () => {
    assert.deepEqual(
      milTd(SAMPLE).trace.map((t) => t.id),
      ['b3-4.sh2.time.di', 'b3-4.sh2.time.temp', 'b3-4.sh2.distance.di', 'b3-4.sh2.distance.temp'],
    );
    assert.deepEqual(
      abTd(SAMPLE).trace.map((t) => t.id),
      ['b3-5.sh2.time.di', 'b3-5.sh2.time.temp', 'b3-5.sh2.distance.di', 'b3-5.sh2.distance.temp'],
    );
  });

  test('the manual example: 75 nm and 9.6 min to 35,550 ft, within 2 %', () => {
    const { outputs } = milTd(at({ altitudeFt: 35550 }));
    assert.ok(Math.abs(valueOf(outputs.distanceNm) / 75 - 1) < 0.02);
    assert.ok(Math.abs(valueOf(outputs.timeMin) / 9.6 - 1) < 0.02);
  });

  test('the top panel out of chart stops both outputs', () => {
    const { outputs } = milTd(at({ grossWeightLb: 50000 }));
    outOf(outputs.timeMin, 'B3-4.sh2', 'gross_weight');
    outOf(outputs.distanceNm, 'B3-4.sh2', 'gross_weight');
  });

  test('B3-4 sheet 2: both temperature families rise, read each from its own stroke', () => {
    const warm = milTd(at({ tempDeviationC: 20 })).outputs;
    const cold = milTd(at({ tempDeviationC: -20 })).outputs;
    const standard = milTd(at({ tempDeviationC: 0 })).outputs;
    assert.ok(valueOf(warm.timeMin) > valueOf(standard.timeMin));
    assert.ok(valueOf(cold.timeMin) > valueOf(standard.timeMin));
    assert.notEqual(valueOf(warm.timeMin), valueOf(cold.timeMin));
  });
});

describe('the temperature panels zero edge (ruling R-T6-2)', () => {
  test('a -10 °C climb whose fuel at the baseline is under the lowest DEC line (200 lb) reads', () => {
    const shallow = at({ altitudeFt: 2500, tempDeviationC: -10 });
    assert.ok(valueOf(milFuel({ ...shallow, tempDeviationC: 0 })) < 200);
    const cold = valueOf(milFuel(shallow));
    assert.ok(cold > 0 && cold < valueOf(milFuel({ ...shallow, tempDeviationC: 0 })));
    valueOf(ab(shallow).outputs.fuelLb);
    valueOf(milTd(shallow).outputs.timeMin);
    valueOf(milTd(shallow).outputs.distanceNm);
    valueOf(abTd(shallow).outputs.timeMin);
    valueOf(abTd(shallow).outputs.distanceNm);
  });

  test('a +10 °C climb to 2,500 ft reads on all four sheets', () => {
    const low = at({ altitudeFt: 2500 });
    valueOf(milFuel(low));
    valueOf(ab(low).outputs.fuelLb);
    for (const o of [milTd(low).outputs, abTd(low).outputs]) {
      valueOf(o.timeMin);
      valueOf(o.distanceNm);
    }
  });

  test('to SL at ±10 °C every sheet reads: an entry a hair outside the lines at the baseline enters on them', () => {
    for (const dev of [-10, 10]) {
      const sl = at({ altitudeFt: 0, tempDeviationC: dev });
      valueOf(milFuel(sl));
      valueOf(ab(sl).outputs.fuelLb);
      for (const o of [milTd(sl).outputs, abTd(sl).outputs]) {
        valueOf(o.timeMin);
        valueOf(o.distanceNm);
      }
    }
  });

  test('B3-5 sheet 2: the 60 nm DEC line, which stops short of the baseline, is dropped: the highest is 50 nm', () => {
    const p = panel(b35b, 'distance.temp', 'guideline_panel');
    const dec = p.families['dec'] ?? [];
    assert.equal(dec.length, 6);
    assert.ok(Math.abs((dec[dec.length - 1]?.[0]?.[1] ?? 0) - 50) < 0.1);
  });
});
