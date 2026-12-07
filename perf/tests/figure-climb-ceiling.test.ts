/**
 * The climb charts on the extracted data, Review Focus 5: the climb to the ceiling against a typed altitude (B3-4 and
 * B3-5 sheet 1), a typed altitude above the drawn lines, and the gross weight and drag index off the chart. The edges
 * found after the mid-plan and final reviews are in figure-climb-edges.test.ts.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { runExact } from '../src/core/ctx.ts';
import type { ClimbInputs } from '../src/core/figures/climb.ts';
import { milClimbFuel } from '../src/core/figures/b3-4.ts';
import { maxAbClimbFuel } from '../src/core/figures/b3-5.ts';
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
const milFuel = (i: ClimbInputs) => exactOf((ctx) => milClimbFuel(ctx, b34, i)).outputs.fuelLb;
const ab = (i: ClimbInputs) => exactOf((ctx) => maxAbClimbFuel(ctx, b35, i));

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
    // DI 0, whose cruise ceiling lies above those lines; a lower ceiling ends the range first (figure-climb-edges).
    const error = outOf(milFuel(at({ grossWeightLb: 26000, altitudeFt: 47000, dragIndex: 0 })), 'B3-4.sh1', 'altitude');
    assert.equal(error.value, 47);
    assert.deepEqual(error.drawnRange, [0, 45]);
    const heavy = outOf(milFuel(at({ grossWeightLb: 40000, altitudeFt: 37000, dragIndex: 0 })), 'B3-4.sh1', 'altitude');
    assert.deepEqual(heavy.drawnRange, [0, 35]);
  });

  test('an altitude above every line is OutOfChart on altitude, up to the highest line at that GW', () => {
    const light = outOf(milFuel(at({ grossWeightLb: 21000, altitudeFt: 55000, dragIndex: 0 })), 'B3-4.sh1', 'altitude');
    assert.deepEqual(light.drawnRange, [0, 50]);
    const below = outOf(milFuel(at({ altitudeFt: -1000, dragIndex: 0 })), 'B3-4.sh1', 'altitude');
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
