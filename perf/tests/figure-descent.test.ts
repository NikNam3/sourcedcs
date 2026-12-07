/**
 * The descent charts on the extracted data: B6-1 (maximum range descent, sheet 1 range, sheet 2 fuel and time, the
 * descent speed table), B6-2 (penetration descent) and B6-3 (descent with an inoperative engine). Trace ids, the
 * marks, the GW 28 crossing of B6-1's GW block, the zero edge below the lowest guide line, B6-3's gross weight
 * between the 20,000 and 26,000 lb families (ruling Q20) and its drag index correction, and every pilot input below
 * and above its drawn range.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { runExact } from '../src/core/ctx.ts';
import {
  maxRangeDescentFuelTime,
  maxRangeDescentRange,
  maxRangeDescentSpeed,
  type DescentInputs,
} from '../src/core/figures/b6-1.ts';
import { penetrationDescent } from '../src/core/figures/b6-2.ts';
import { engineOutDescent, type EngineOutInputs } from '../src/core/figures/b6-3.ts';
import type { PathMark } from '../src/core/path/mark.ts';
import type { Read } from '../src/core/result.ts';

import { exactOf, plain } from './helpers/chain.ts';
import { loadFigure } from './helpers/data.ts';

const sh1 = loadFigure('B6-1.sh1');
const sh2 = loadFigure('B6-1.sh2');
const b62 = loadFigure('B6-2');
const b63 = loadFigure('B6-3');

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

const near = (actual: number, expected: number, tol: number): void => {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${String(actual)} is not within ${String(tol)} of ${String(expected)}`,
  );
};

/** Part 6's examples (text pages 381 and 382). */
const B61: DescentInputs = { altitudeFt: 30000, dragIndex: 50, grossWeightLb: 30000 };
const B62: DescentInputs = { altitudeFt: 30000, dragIndex: 100, grossWeightLb: 24000 };
const B63: EngineOutInputs = { kias: 250, altitudeFt: 30000, grossWeightLb: 20000, dragIndex: 0 };

const range = (i: DescentInputs) => exactOf((ctx) => maxRangeDescentRange(ctx, sh1, i));
const fuelTime = (i: DescentInputs) => exactOf((ctx) => maxRangeDescentFuelTime(ctx, sh2, i));
const speed = (dragIndex: number) => exactOf((ctx) => maxRangeDescentSpeed(ctx, sh1, { dragIndex })).outputs.kias;
const penetration = (i: DescentInputs) => exactOf((ctx) => penetrationDescent(ctx, b62, i));
const engineOut = (i: EngineOutInputs) => exactOf((ctx) => engineOutDescent(ctx, b63, i));

/** The pilot inputs below and above their drawn ranges, with the input each must be OutOfChart on. */
const DESCENT_LIMITS: readonly [Partial<DescentInputs>, string][] = [
  [{ altitudeFt: -1000 }, 'altitude'],
  [{ altitudeFt: 51000 }, 'altitude'],
  [{ dragIndex: -10 }, 'drag_index'],
  [{ dragIndex: 410 }, 'drag_index'],
  [{ grossWeightLb: 19000 }, 'gross_weight'],
  [{ grossWeightLb: 45000 }, 'gross_weight'],
];

describe('B6-1 maximum range descent', () => {
  test('sheet 1 reads the altitude panel, then the guide lines; the speed reads its table', () => {
    assert.deepEqual(
      range(B61).trace.map((t) => t.id),
      ['b6-1.sh1.altitude', 'b6-1.sh1.gw'],
    );
    const { trace } = exactOf((ctx) => maxRangeDescentSpeed(ctx, sh1, B61));
    assert.deepEqual(
      trace.map((t) => t.id),
      ['b6-1.sh1.kias'],
    );
  });

  test('sheet 2 reads fuel, then time, each through its altitude panel and guide lines', () => {
    assert.deepEqual(
      fuelTime(B61).trace.map((t) => t.id),
      ['b6-1.sh2.fuel.altitude', 'b6-1.sh2.fuel.gw', 'b6-1.sh2.time.altitude', 'b6-1.sh2.time.gw'],
    );
  });

  test('the sample: 46 nm, 164 lb (fuel printed in 100 lb), 10.0 min at 220 KIAS', () => {
    near(valueOf(range(B61).outputs.rangeNm), 46, 0.92);
    const { outputs } = fuelTime(B61);
    near(valueOf(outputs.fuelLb), 164, 3.3);
    near(valueOf(outputs.timeMin), 10.0, 0.2);
    assert.equal(valueOf(speed(50)), 220);
  });

  test('marks the altitude curves, the GW block and the guide lines, in order', () => {
    const marks: PathMark[] = [];
    runExact(
      plain((ctx) => maxRangeDescentRange(ctx, sh1, B61)),
      (m) => marks.push(m),
    );
    assert.deepEqual(
      marks.map((m) => [m.kind, m.panel]),
      [
        ['curve_family', 'range.di'],
        ['curve_family', 'gw'],
        ['guideline_panel', 'range.gw'],
      ],
    );
  });

  test('at GW 28 every drag index line meets the baseline: the guide lines barely move the value', () => {
    for (const dragIndex of [0, 100, 400]) {
      const { trace } = range({ ...B61, grossWeightLb: 28000, dragIndex });
      const [left, moved] = trace.map((t) => t.value);
      assert.ok(left !== undefined && moved !== undefined);
      near(moved, left, 0.5);
    }
  });

  test('above GW 28 a higher drag index carries further left, so the range falls less', () => {
    const at = (dragIndex: number) => {
      const [left, moved] = range({ ...B61, grossWeightLb: 40000, dragIndex }).trace.map((t) => t.value);
      assert.ok(left !== undefined && moved !== undefined);
      return moved / left;
    };
    assert.ok(at(0) < at(400), `${String(at(0))} ${String(at(400))}`);
  });

  test('a low altitude reads between the frame edge (0) and the lowest guide line', () => {
    const r = valueOf(range({ ...B61, altitudeFt: 2000 }).outputs.rangeNm);
    assert.ok(r > 0 && r < 7, String(r));
    near(valueOf(range({ ...B61, altitudeFt: 0 }).outputs.rangeNm), 0, 1e-9);
  });

  test('DI 0 at 50,000 ft lies above the highest guide line: OutOfChart on altitude, with no drawn range', () => {
    const top = { ...B61, altitudeFt: 50000, dragIndex: 0 };
    assert.equal(outOf(range(top).outputs.rangeNm, 'B6-1.sh1', 'altitude').drawnRange, null);
    const { outputs } = fuelTime(top);
    assert.equal(outOf(outputs.fuelLb, 'B6-1.sh2', 'altitude').drawnRange, null);
    assert.equal(outOf(outputs.timeMin, 'B6-1.sh2', 'altitude').drawnRange, null);
    valueOf(range({ ...top, altitudeFt: 45000 }).outputs.rangeNm);
  });

  for (const [change, input] of DESCENT_LIMITS) {
    test(`${JSON.stringify(change)} is OutOfChart on ${input} on both sheets`, () => {
      outOf(range({ ...B61, ...change }).outputs.rangeNm, 'B6-1.sh1', input);
      const { outputs } = fuelTime({ ...B61, ...change });
      outOf(outputs.fuelLb, 'B6-1.sh2', input);
      outOf(outputs.timeMin, 'B6-1.sh2', input);
    });
  }

  test('descent speed: DI 0 215, DI 50 220, 100 to 400 230 KIAS; linear between printed drag indexes', () => {
    assert.equal(valueOf(speed(0)), 215);
    assert.equal(valueOf(speed(50)), 220);
    for (const dragIndex of [100, 150, 200, 300, 400]) assert.equal(valueOf(speed(dragIndex)), 230);
    near(valueOf(speed(25)), 217.5, 1e-9);
    outOf(speed(-10), 'B6-1.sh1', 'drag_index');
    outOf(speed(410), 'B6-1.sh1', 'drag_index');
  });
});

describe('B6-2 penetration descent', () => {
  test('reads fuel, range and time, each through its drag index curves and guide lines', () => {
    assert.deepEqual(
      penetration(B62).trace.map((t) => t.id),
      ['b6-2.fuel.di', 'b6-2.fuel.gw', 'b6-2.range.di', 'b6-2.range.gw', 'b6-2.time.di', 'b6-2.time.gw'],
    );
  });

  test('the sample: 57 lb, 18 nm, 3.0 min', () => {
    const { outputs } = penetration(B62);
    near(valueOf(outputs.fuelLb), 57, 1.2);
    near(valueOf(outputs.rangeNm), 18, 0.4);
    near(valueOf(outputs.timeMin), 3.0, 0.1);
  });

  test("marks each output's curves and guide lines, in order", () => {
    const marks: PathMark[] = [];
    runExact(
      plain((ctx) => penetrationDescent(ctx, b62, B62)),
      (m) => marks.push(m),
    );
    assert.deepEqual(
      marks.map((m) => [m.kind, m.panel]),
      [
        ['curve_family', 'fuel.di'],
        ['guideline_panel', 'fuel.gw'],
        ['curve_family', 'range.di'],
        ['guideline_panel', 'range.gw'],
        ['curve_family', 'time.di'],
        ['guideline_panel', 'time.gw'],
      ],
    );
  });

  test('GW 28 is the baseline: the guide lines leave the value as read', () => {
    const [di, gw] = penetration({ ...B62, grossWeightLb: 28000 }).trace.map((t) => t.value);
    assert.equal(gw, di);
  });

  test('a lighter aircraft descends with less fuel, range and time', () => {
    const light = penetration({ ...B62, grossWeightLb: 20000 }).outputs;
    const heavy = penetration({ ...B62, grossWeightLb: 44000 }).outputs;
    assert.ok(valueOf(light.fuelLb) < valueOf(heavy.fuelLb));
    assert.ok(valueOf(light.rangeNm) < valueOf(heavy.rangeNm));
    assert.ok(valueOf(light.timeMin) < valueOf(heavy.timeMin));
  });

  test('every drag index curve of every row starts at sea level, as the page draws them (final review m3)', () => {
    for (const row of ['fuel', 'range', 'time'] as const) {
      const p = b62.panels.find((q) => q.id === `${row}.di`);
      assert.ok(p !== undefined && p.type === 'curve_family');
      for (const c of p.curves) {
        const [first] = c.points;
        assert.ok(
          first !== undefined && first[0] < 0.01 && first[1] < 0.05,
          `${row} DI ${String(c.param)}: ${JSON.stringify(first)}`,
        );
      }
    }
  });

  test("300 ft reads every row at DI 50 and DI 25, below the curves' 490 ft points", () => {
    for (const dragIndex of [25, 50]) {
      const { outputs } = penetration({ ...B62, dragIndex, altitudeFt: 300 });
      for (const r of [outputs.fuelLb, outputs.rangeNm, outputs.timeMin]) assert.ok(valueOf(r) >= 0);
    }
  });

  for (const [change, input] of DESCENT_LIMITS) {
    test(`${JSON.stringify(change)} is OutOfChart on ${input}`, () => {
      const { outputs } = penetration({ ...B62, ...change });
      outOf(outputs.fuelLb, 'B6-2', input);
      outOf(outputs.rangeNm, 'B6-2', input);
      outOf(outputs.timeMin, 'B6-2', input);
    });
  }
});

describe('B6-3 descent with an inoperative engine', () => {
  test('reads the time, then the distance', () => {
    assert.deepEqual(
      engineOut(B63).trace.map((t) => t.id),
      ['b6-3.time', 'b6-3.distance'],
    );
  });

  test('the sample: 8.0 min and 40.9 nm', () => {
    const { outputs } = engineOut(B63);
    near(valueOf(outputs.timeMin), 8.0, 0.16);
    near(valueOf(outputs.distanceNm), 40.9, 0.82);
  });

  test('GW 20 reads only the solid curves, 26 only the dashed ones, and 23 lies midway (ruling Q20)', () => {
    const marks: PathMark[] = [];
    runExact(
      plain((ctx) => engineOutDescent(ctx, b63, B63)),
      (m) => marks.push(m),
    );
    assert.deepEqual(
      marks.map((m) => m.panel),
      ['time.gw20', 'range.gw20'],
    );
    const at = (grossWeightLb: number) => engineOut({ ...B63, grossWeightLb }).outputs;
    const [light, heavy, mid] = [at(20000), at(26000), at(23000)];
    near(valueOf(mid.timeMin), (valueOf(light.timeMin) + valueOf(heavy.timeMin)) / 2, 1e-9);
    near(valueOf(mid.distanceNm), (valueOf(light.distanceNm) + valueOf(heavy.distanceNm)) / 2, 1e-9);
  });

  test('DI 50 gives 95 % of DI 0, a correction after the rounding point', () => {
    const zero = engineOut(B63);
    const fifty = engineOut({ ...B63, dragIndex: 50 });
    assert.deepEqual(fifty.trace, zero.trace);
    near(valueOf(fifty.outputs.timeMin), 0.95 * valueOf(zero.outputs.timeMin), 1e-9);
    near(valueOf(fifty.outputs.distanceNm), 0.95 * valueOf(zero.outputs.distanceNm), 1e-9);
  });

  const LIMITS: readonly [Partial<EngineOutInputs>, string, readonly [number, number] | undefined][] = [
    [{ grossWeightLb: 19900 }, 'gross_weight', [20, 26]],
    [{ grossWeightLb: 26100 }, 'gross_weight', [20, 26]],
    [{ altitudeFt: 4000 }, 'altitude', [5, 50]],
    [{ altitudeFt: 51000 }, 'altitude', [5, 50]],
    [{ kias: 140 }, 'airspeed', undefined],
    [{ kias: 310 }, 'airspeed', undefined],
    [{ dragIndex: -10 }, 'drag_index', [0, 400]],
    [{ dragIndex: 410 }, 'drag_index', [0, 400]],
  ];
  for (const [change, input, drawn] of LIMITS) {
    test(`${JSON.stringify(change)} is OutOfChart on ${input}`, () => {
      const { outputs } = engineOut({ ...B63, ...change });
      for (const read of [outputs.timeMin, outputs.distanceNm]) {
        const error = outOf(read, 'B6-3', input);
        if (drawn !== undefined) assert.deepEqual(error.drawnRange, drawn);
      }
    });
  }
});
