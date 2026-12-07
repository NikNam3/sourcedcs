/**
 * The climb charts' edges after the mid-plan review: a typed altitude above the drag index's ceiling line (I2, the
 * supervisor's ruling), an entry a hair above the guide lines at the baseline (M2), and the outputs at SL (M9).
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { ClimbInputs } from '../src/core/figures/climb.ts';
import { milClimbFuel, milClimbTimeDistance } from '../src/core/figures/b3-4.ts';
import { maxAbClimbFuel, maxAbClimbTimeDistance } from '../src/core/figures/b3-5.ts';
import type { Read } from '../src/core/result.ts';
import { formatThousands } from '../src/web/format.ts';

import { exactOf } from './helpers/chain.ts';
import { loadFigure } from './helpers/data.ts';

const b34 = loadFigure('B3-4.sh1');
const b34b = loadFigure('B3-4.sh2');
const b35 = loadFigure('B3-5.sh1');
const b35b = loadFigure('B3-5.sh2');

const climb = (grossWeightLb: number, dragIndex: number, altitudeFt: number, change: Partial<ClimbInputs> = {}) => ({
  grossWeightLb,
  dragIndex,
  altitudeFt,
  tempDeviationC: 0,
  toCeiling: false,
  ...change,
});
const milFuel = (i: ClimbInputs) => exactOf((ctx) => milClimbFuel(ctx, b34, i)).outputs.fuelLb;
const abFuel = (i: ClimbInputs) => exactOf((ctx) => maxAbClimbFuel(ctx, b35, i)).outputs.fuelLb;
const milTd = (i: ClimbInputs) => exactOf((ctx) => milClimbTimeDistance(ctx, b34b, i)).outputs;
const abTd = (i: ClimbInputs) => exactOf((ctx) => maxAbClimbTimeDistance(ctx, b35b, i)).outputs;

function valueOf(read: Read<number>): number {
  assert.ok(read.ok, read.ok ? '' : JSON.stringify(read.error));
  return read.value;
}

/** Fails unless `read` is an OutOfChart of `figure` on `input` with a drawn range; returns the range. */
function refused(read: Read<number>, figure: string, input: string, value: number): readonly [number, number] {
  assert.ok(!read.ok, `expected OutOfChart on ${input}, got ${read.ok ? String(read.value) : ''}`);
  assert.equal(read.error.figure, figure);
  assert.equal(read.error.input, input);
  assert.equal(read.error.value, value);
  assert.ok(read.error.drawnRange !== null);
  return read.error.drawnRange;
}

describe('a typed altitude above the drag index ceiling is OutOfChart on altitude (review I2)', () => {
  test('B3-4 sheet 1, 24,000 lb, DI 300: 45,000 ft is above the cruise ceiling (about 38,000 ft)', () => {
    const [low, ceiling] = refused(milFuel(climb(24000, 300, 45000)), 'B3-4.sh1', 'altitude', 45);
    assert.equal(low, 0);
    assert.ok(ceiling > 37.5 && ceiling < 38.5, String(ceiling));
    valueOf(milFuel(climb(24000, 300, ceiling * 1000 - 1)));
    refused(milFuel(climb(24000, 300, ceiling * 1000 + 1)), 'B3-4.sh1', 'altitude', (ceiling * 1000 + 1) / 1000);
  });

  test('the ceiling altitude is where the climb to the ceiling goes: the same fuel', () => {
    const [, ceiling] = refused(milFuel(climb(24000, 300, 45000)), 'B3-4.sh1', 'altitude', 45);
    const toCeiling = valueOf(milFuel(climb(24000, 300, 0, { toCeiling: true })));
    const typed = valueOf(milFuel(climb(24000, 300, ceiling * 1000)));
    assert.ok(Math.abs(typed - toCeiling) < 0.01, `${String(typed)} vs ${String(toCeiling)}`);
  });

  test("the review's other cases: B3-4 sheet 1 DI 400 at 24,000 lb to 43,500 ft, DI 300 at 30,000 lb to 39,500 ft", () => {
    const a = refused(milFuel(climb(24000, 400, 43500)), 'B3-4.sh1', 'altitude', 43.5);
    assert.ok(a[1] > 35.4 && a[1] < 36.4, String(a[1]));
    const b = refused(milFuel(climb(30000, 300, 39500)), 'B3-4.sh1', 'altitude', 39.5);
    assert.ok(b[1] > 33 && b[1] < 34, String(b[1]));
  });

  test('B3-5 sheet 1 (combat ceiling), 30,000 lb, DI 400: 50,000 ft is above it (about 46,000 ft)', () => {
    const [, ceiling] = refused(abFuel(climb(30000, 400, 50000)), 'B3-5.sh1', 'altitude', 50);
    assert.ok(ceiling > 45.5 && ceiling < 46.5, String(ceiling));
  });

  test('sheet 2 refuses both outputs the same way', () => {
    for (const [outputs, figure, i] of [
      [milTd(climb(24000, 300, 45000)), 'B3-4.sh2', 45],
      [abTd(climb(30000, 400, 50000)), 'B3-5.sh2', 50],
    ] as const) {
      refused(outputs.timeMin, figure, 'altitude', i);
      refused(outputs.distanceNm, figure, 'altitude', i);
    }
  });

  test('above every line and the ceiling: the range ends at the lower of the two', () => {
    const [, top] = refused(milFuel(climb(21000, 400, 55000)), 'B3-4.sh1', 'altitude', 55);
    assert.ok(top > 38 && top < 39, String(top));
    assert.deepEqual(refused(milFuel(climb(21000, 0, 55000)), 'B3-4.sh1', 'altitude', 55), [0, 50]);
  });

  test('a ceiling line not drawn at the GW sets no limit: B3-5 sheet 1 DI 0 at 44,000 lb (off the frame top)', () => {
    valueOf(abFuel(climb(44000, 0, 40000)));
  });

  test('the manual example still reads: 33,000 lb DI 150 to 35,550 ft lies under the ceiling (about 36,100 ft)', () => {
    valueOf(milFuel(climb(33000, 150, 35550)));
    valueOf(milTd(climb(33000, 150, 35550)).distanceNm);
  });
});

describe('a dashed ceiling line that ends a dash gap short of the frame reaches it (final review m2)', () => {
  test('B3-5 sheet 1, 47,900 lb, DI 400: 60,000 ft is refused up to the combat ceiling (about 37,300 ft), not 40,000', () => {
    // The DI 400 line's last dash ends at 47,831 lb, 1.1 pt short of the 48,000 lb frame line.
    const [low, ceiling] = refused(abFuel(climb(47900, 400, 60000)), 'B3-5.sh1', 'altitude', 60);
    assert.equal(low, 0);
    assert.ok(ceiling > 37 && ceiling < 37.6, String(ceiling));
    const [, sheet2] = refused(abTd(climb(47900, 400, 60000)).timeMin, 'B3-5.sh2', 'altitude', 60);
    assert.ok(Math.abs(ceiling - sheet2) < 0.55, `${String(ceiling)} vs sheet 2 ${String(sheet2)}`);
  });

  test('B3-5 to the ceiling at 47,800 to 48,000 lb, DI 100 to 400: the ceiling line reads, sheet 1 stops at the fuel curves', () => {
    for (const grossWeightLb of [47800, 47900, 48000]) {
      for (const dragIndex of [100, 150, 200, 300, 400]) {
        const i = climb(grossWeightLb, dragIndex, 0, { toCeiling: true });
        // Sheet 1's fuel curves end before the ceiling line's carry (plan 2's M1): no range. It was the ceiling line's
        // drawn range, [20.08, 47.77] and the like, before the line reached the frame.
        const fuel = abFuel(i);
        assert.ok(!fuel.ok && fuel.error.input === 'gross_weight', JSON.stringify(fuel));
        assert.equal(fuel.error.drawnRange, null);
        // Sheet 2's distance reads; its time curves end first at DI 100 and 200, as sheet 1's fuel curves do.
        valueOf(abTd(i).distanceNm);
      }
    }
  });

  test('B3-5 sheet 1 climbs to the ceiling at 20,000 lb, DI 200: its first dash starts 2.8 pt from the frame line', () => {
    valueOf(abFuel(climb(20000, 200, 0, { toCeiling: true })));
  });

  test('a ceiling line that ends further inside the frame is not read past its end: OutOfChart on gross_weight', () => {
    // B3-5 sheet 1 with its DI 400 line cut at 45,000 lb, 21 pt below the frame.
    const cut = {
      ...b35,
      panels: b35.panels.map((p) =>
        p.id === 'ceiling' && p.type === 'curve_family'
          ? {
              ...p,
              curves: p.curves.map((c) =>
                c.param === 400 ? { ...c, points: c.points.filter(([gw]) => gw <= 45) } : c,
              ),
            }
          : p,
      ),
    };
    const fuel = (i: ClimbInputs) => exactOf((ctx) => maxAbClimbFuel(ctx, cut, i)).outputs.fuelLb;
    for (const i of [climb(46000, 400, 30000), climb(46000, 400, 0, { toCeiling: true })]) {
      const [, end] = refused(fuel(i), 'B3-5.sh1', 'gross_weight', 46);
      assert.ok(end <= 45, String(end));
    }
    valueOf(fuel(climb(44000, 400, 30000)));
  });
});

describe('the guide lines take an entry only the safe way (review M2)', () => {
  test('a fuel a hair above the 1800 lb line at the baseline is OutOfChart on fuel, not entered on the line', () => {
    // B3-4 sheet 1, 46,800 lb, DI 300, to the ceiling: 1801.9 lb at the baseline, the top INC line meets it at
    // 1799.8 lb, within the edge tolerance (3.6 lb). Entering on the line would read up to 4 lb low.
    const heavy = climb(46800, 300, 0, { toCeiling: true });
    const standard = valueOf(milFuel(heavy));
    assert.ok(standard > 1800 && standard < 1803, String(standard));
    const [, top] = refused(milFuel({ ...heavy, tempDeviationC: 10 }), 'B3-4.sh1', 'fuel', standard);
    assert.ok(Math.abs(top - 1800) < 1, String(top));
  });
});

describe('the outputs at SL (review M9)', () => {
  test('a standard-day climb to SL reads within half a step of 0 on every sheet, and never shows a minus sign', () => {
    // The drag index curves' origin sits a hair off 0 after the axis fit (B3-4 sheet 2 time -0.002 min, B3-5 sheet 2
    // distance -0.004 nm; B3-4 sheet 2's distance curves start at 0.2 nm). The page rounds to the output's step and
    // shows no sign on a value that rounds to zero (format.ts).
    const sl = climb(33000, 150, 0);
    const shown: [number, number][] = [
      [valueOf(milFuel(sl)), 0],
      [valueOf(abFuel(sl)), 0],
      [valueOf(milTd(sl).timeMin), 1],
      [valueOf(milTd(sl).distanceNm), 1],
      [valueOf(abTd(sl).timeMin), 1],
      [valueOf(abTd(sl).distanceNm), 1],
    ];
    for (const [v, decimals] of shown) {
      assert.ok(v > -0.01 && v < 0.5, String(v));
      assert.doesNotMatch(formatThousands(v, decimals), /[−-]/);
    }
    assert.ok(
      shown.some(([v]) => v < 0),
      'the hair below 0 this test is about',
    );
  });
});
