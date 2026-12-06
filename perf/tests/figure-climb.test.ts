/**
 * The climb charts on the extracted data: B3-4 (MIL) and B3-5 (MAX AB) sheet 1 through `climbFuel`, the climb
 * schedules through `climbSchedule`, and `climbTimeDistance` on a sheet 2 built from sheet 1's panels (the sheet 2
 * data is not extracted yet). Trace ids, SL below the lowest altitude line (ruling Q15), the climb to the ceiling
 * against a typed altitude and an altitude above the drawn lines (Review Focus 5), the temperature deviation limits.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { runExact } from '../src/core/ctx.ts';
import { panel } from '../src/core/data/panel.ts';
import type { FigureFile, Panel } from '../src/core/data/types.ts';
import { climbTimeDistance } from '../src/core/figures/climb.ts';
import type { ClimbInputs } from '../src/core/figures/climb.ts';
import { milClimbFuel, milClimbSchedule } from '../src/core/figures/b3-4.ts';
import { maxAbClimbFuel, maxAbClimbSchedule } from '../src/core/figures/b3-5.ts';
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

describe('climb to the ceiling against a typed altitude (Review Focus 5)', () => {
  test('toCeiling reads the dashed line of the drag index and ignores altitudeFt', () => {
    const a = valueOf(milFuel(at({ toCeiling: true, altitudeFt: 10000 })));
    const b = valueOf(milFuel(at({ toCeiling: true, altitudeFt: 47000 })));
    assert.equal(a, b);
    assert.notEqual(a, valueOf(milFuel(at({ altitudeFt: 35000 }))));
  });

  test('the DI 150 cruise ceiling at 33,000 lb lies above 35,000 ft', () => {
    assert.ok(valueOf(milFuel(at({ toCeiling: true }))) > valueOf(milFuel(at({ altitudeFt: 35000 }))));
  });

  test('toCeiling marks the ceiling panel with the drag index', () => {
    const marks: PathMark[] = [];
    runExact(
      plain((ctx) => milClimbFuel(ctx, b34, at({ toCeiling: true }))),
      (m) => marks.push(m),
    );
    const [top] = marks;
    assert.ok(top?.kind === 'curve_family');
    assert.equal(top.panel, 'ceiling');
    assert.equal(top.param, 150);
  });

  test('B3-5 toCeiling reads the combat ceiling lines', () => {
    const ceiling = valueOf(ab(at({ toCeiling: true, grossWeightLb: 32000, dragIndex: 200 })).outputs.fuelLb);
    assert.ok(ceiling > valueOf(ab(at({ grossWeightLb: 32000, dragIndex: 200, altitudeFt: 40000 })).outputs.fuelLb));
  });

  test('a typed altitude whose upper line does not reach the GW is OutOfChart on altitude, never gross_weight', () => {
    // B3-4 sheet 1 at 26,000 lb: the 45 line reaches it (it ends at about 28,500 lb), the 50 line ends at about
    // 22,500 lb. At 40,000 lb the 35 line is the highest that reaches it (the 40 line ends at about 36,200 lb).
    const error = outOf(milFuel(at({ grossWeightLb: 26000, altitudeFt: 47000 })), 'B3-4.sh1', 'altitude');
    assert.equal(error.value, 47);
    assert.deepEqual(error.drawnRange, [0, 45]);
    const heavy = outOf(milFuel(at({ grossWeightLb: 40000, altitudeFt: 37000 })), 'B3-4.sh1', 'altitude');
    assert.deepEqual(heavy.drawnRange, [0, 35]);
  });

  test('an altitude above every line is OutOfChart on altitude, up to the highest line at that GW', () => {
    const light = outOf(milFuel(at({ grossWeightLb: 21000, altitudeFt: 55000 })), 'B3-4.sh1', 'altitude');
    assert.deepEqual(light.drawnRange, [0, 50]);
    const below = outOf(milFuel(at({ altitudeFt: -1000 })), 'B3-4.sh1', 'altitude');
    assert.deepEqual(below.drawnRange, [0, 40]);
  });

  test('a gross weight off the chart is OutOfChart on gross_weight', () => {
    outOf(milFuel(at({ grossWeightLb: 50000 })), 'B3-4.sh1', 'gross_weight');
    outOf(milFuel(at({ grossWeightLb: 50000, toCeiling: true })), 'B3-4.sh1', 'gross_weight');
  });

  test('a drag index off the chart is OutOfChart on drag_index', () => {
    outOf(milFuel(at({ dragIndex: 450 })), 'B3-4.sh1', 'drag_index');
    outOf(milFuel(at({ dragIndex: 450, toCeiling: true })), 'B3-4.sh1', 'drag_index');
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

/**
 * A sheet 2 built from sheet 1: its fuel panels copied as the distance and the time panels (the sheet 2 data is not
 * extracted yet), so the wiring is checked, not the values.
 */
function sheet2Of(fig: FigureFile): FigureFile {
  const di = panel(fig, 'fuel.di', 'curve_family');
  const temp = panel(fig, 'fuel.temp', 'guideline_panel');
  const as = (out: string, name: string): Panel[] => [
    { ...di, id: `${out}.di`, output: { name, unit: '' } },
    { ...temp, id: `${out}.temp`, output: { name, unit: '' } },
  ];
  const kept = fig.panels.filter((p) => !p.id.startsWith('fuel.'));
  return { ...fig, id: 'X3-4.sh2', panels: [...kept, ...as('distance', 'range'), ...as('time', 'time')] };
}

describe('climb time and distance (sheet 2 wiring)', () => {
  const sh2 = sheet2Of(b34);
  const run = (i: ClimbInputs) => exactOf((ctx) => climbTimeDistance(ctx, sh2, 'x3-4.sh2', i));

  test('reads time then distance, each its drag index curves then its guide lines', () => {
    assert.deepEqual(
      run(SAMPLE).trace.map((t) => t.id),
      ['x3-4.sh2.time.di', 'x3-4.sh2.time.temp', 'x3-4.sh2.distance.di', 'x3-4.sh2.distance.temp'],
    );
  });

  test('both outputs read the one top panel read', () => {
    const { outputs } = run(SAMPLE);
    assert.equal(valueOf(outputs.timeMin), valueOf(outputs.distanceNm));
    assert.equal(valueOf(outputs.timeMin), valueOf(milFuel(SAMPLE)));
  });

  test('the top panel out of chart stops both outputs', () => {
    const { outputs } = run(at({ grossWeightLb: 50000 }));
    outOf(outputs.timeMin, 'X3-4.sh2', 'gross_weight');
    outOf(outputs.distanceNm, 'X3-4.sh2', 'gross_weight');
  });
});
