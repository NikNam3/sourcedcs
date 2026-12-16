/**
 * B4-1 optimum cruise on the extracted data, B4-2 fuel flow conversion and B4-3 sheet 1's bank angle effect (both
 * image only, computed): trace ids, the drawn ranges (rulings Q16, Q17), the Mach labels as a grid and the sample
 * values of Part 4's text.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { optimumCruise, type OptimumCruiseInputs } from '../src/core/figures/b4-1.ts';
import { fuelFlowConversion, type FuelFlowConversionInputs } from '../src/core/figures/b4-2.ts';
import { effectiveGrossWeight, type BankInputs } from '../src/core/figures/b4-3-bank.ts';
import { tracePaths } from '../src/core/path/trace.ts';
import type { Read } from '../src/core/result.ts';

import { exactOf, plain } from './helpers/chain.ts';
import { loadFigure } from './helpers/data.ts';

const fig = loadFigure('B4-1');
const cruise = (i: OptimumCruiseInputs) => exactOf((ctx) => optimumCruise(ctx, fig, i));
const conversion = (i: FuelFlowConversionInputs) => exactOf((ctx) => fuelFlowConversion(ctx, i));
const bank = (i: BankInputs) => exactOf((ctx) => effectiveGrossWeight(ctx, i));

function valueOf(read: Read<number>): number {
  assert.ok(read.ok, read.ok ? '' : JSON.stringify(read.error));
  return read.value;
}

function outOfChart(read: Read<number>, figure: string, input: string): readonly [number, number] | null {
  assert.ok(!read.ok, `expected OutOfChart on ${input}, got ${read.ok ? String(read.value) : ''}`);
  assert.equal(read.error.figure, figure);
  assert.equal(read.error.input, input);
  return read.error.drawnRange;
}

const within = (actual: number, expected: number, fraction: number): void => {
  assert.ok(
    Math.abs(actual - expected) <= Math.abs(expected) * fraction,
    `${String(actual)} is not within ${String(fraction * 100)} % of ${String(expected)}`,
  );
};

const near = (actual: number, expected: number, tol: number): void => {
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${String(actual)} is not within ${String(tol)} of ${String(expected)}`,
  );
};

const SAMPLE: OptimumCruiseInputs = { grossWeightLb: 28000, dragIndex: 0 };

describe('B4-1 optimum cruise', () => {
  test('reads the altitude, the specific range and the Mach, in that order', () => {
    assert.deepEqual(
      cruise(SAMPLE).trace.map((t) => t.id),
      ['b4-1.altitude', 'b4-1.specific_range', 'b4-1.mach'],
    );
  });

  test('the sample: GW 28,000 lb, DI 0 gives 39,100 ft, 0.199 nm/lb, M 0.90', () => {
    const { outputs } = cruise(SAMPLE);
    near(valueOf(outputs.optimumAltitudeFt), 39100, 100);
    near(valueOf(outputs.specificRangeNmPerLb), 0.199, 0.002);
    assert.equal(valueOf(outputs.optimumMach), 0.9);
  });

  test('marks the altitude curves, the specific range curves and the Mach grid', () => {
    const { marks } = tracePaths(plain((ctx) => optimumCruise(ctx, fig, SAMPLE)));
    assert.deepEqual(
      marks.map((m) => `${m.kind}/${m.panel}`),
      ['curve_family/altitude', 'curve_family/specific_range', 'grid/mach'],
    );
    assert.deepEqual(marks[2], {
      kind: 'grid',
      figure: 'B4-1',
      panel: 'mach',
      at: { drag_index: 0 },
      extrapolated: false,
    });
  });

  test('the Mach is the drawn label at a printed drag index, linear between them, whatever the GW', () => {
    const labels = [0.9, 0.9, 0.85, 0.82, 0.82, 0.77, 0.73, 0.7, 0.67];
    labels.forEach((mach, n) => {
      for (const grossWeightLb of [30000, 40000]) {
        assert.equal(valueOf(cruise({ grossWeightLb, dragIndex: n * 50 }).outputs.optimumMach), mach);
      }
    });
    near(valueOf(cruise({ grossWeightLb: 30000, dragIndex: 225 }).outputs.optimumMach), 0.795, 1e-9);
  });

  test('specific range falls with drag index; DI 25 reads between 0 and 50', () => {
    const sr = (dragIndex: number) => valueOf(cruise({ grossWeightLb: 31000, dragIndex }).outputs.specificRangeNmPerLb);
    for (let di = 50; di <= 400; di += 50) assert.ok(sr(di) < sr(di - 50), String(di));
    near(sr(25), (sr(0) + sr(50)) / 2, 1e-9);
  });

  test('DI 0 and 50 share the altitude curve; DI 100 lies below 150 at GW 32 (ruling Q4)', () => {
    const alt = (dragIndex: number) => valueOf(cruise({ grossWeightLb: 32000, dragIndex }).outputs.optimumAltitudeFt);
    assert.equal(alt(0), alt(50));
    assert.ok(alt(100) < alt(150));
  });

  test('GW outside a curve drawn range is OutOfChart on gross_weight (1000 lb) with that range', () => {
    const light = cruise({ grossWeightLb: 19000, dragIndex: 0 }).outputs;
    outOfChart(light.optimumAltitudeFt, 'B4-1', 'gross_weight');
    outOfChart(light.specificRangeNmPerLb, 'B4-1', 'gross_weight');
    const heavy = cruise({ grossWeightLb: 34000, dragIndex: 0 }).outputs;
    valueOf(heavy.optimumAltitudeFt);
    const range = outOfChart(heavy.specificRangeNmPerLb, 'B4-1', 'gross_weight');
    assert.ok(range !== null);
    near(range[0], 20, 0.05);
    near(range[1], 32, 0.05);
    assert.equal(valueOf(heavy.optimumMach), 0.9);
    for (const read of Object.values(cruise({ grossWeightLb: 47000, dragIndex: 400 }).outputs).slice(0, 2)) {
      outOfChart(read, 'B4-1', 'gross_weight');
    }
  });

  test('drag index outside 0 to 400 is OutOfChart on drag_index in every output', () => {
    for (const dragIndex of [-10, 410]) {
      for (const read of Object.values(cruise({ grossWeightLb: 32000, dragIndex }).outputs)) {
        assert.deepEqual(outOfChart(read, 'B4-1', 'drag_index'), [0, 400]);
      }
    }
  });
});

describe('B4-2 fuel flow conversion', () => {
  const SAMPLE_CONVERSION: FuelFlowConversionInputs = { mach: 0.9, tempC: -56.5, specificRangeNmPerLb: 0.199 };

  test('reads the true airspeed, then the fuel flow', () => {
    assert.deepEqual(
      conversion(SAMPLE_CONVERSION).trace.map((t) => t.id),
      ['b4-2.ktas', 'b4-2.fuel_flow'],
    );
  });

  test('the sample: M 0.90 at -56.5 C and 0.199 nm/lb gives 516 KTAS and 2,590 lb/h', () => {
    const { outputs } = conversion(SAMPLE_CONVERSION);
    within(valueOf(outputs.trueAirspeedKt), 516, 0.02);
    within(valueOf(outputs.fuelFlowLbPerHr), 2590, 0.02);
  });

  test('KTAS is M x 38.967854 x sqrt(T + 273.15); fuel flow is KTAS / specific range', () => {
    const { outputs } = conversion({ mach: 0.5, tempC: 15, specificRangeNmPerLb: 0.1 });
    const ktas = 0.5 * 38.967854 * Math.sqrt(288.15);
    near(valueOf(outputs.trueAirspeedKt), ktas, 1e-9);
    near(valueOf(outputs.fuelFlowLbPerHr), ktas / 0.1, 1e-6);
  });

  test('Mach outside 0.3 to 1.0 is OutOfChart on mach (ruling Q17)', () => {
    valueOf(conversion({ mach: 0.3, tempC: 0, specificRangeNmPerLb: 0.1 }).outputs.trueAirspeedKt);
    valueOf(conversion({ mach: 1.0, tempC: 0, specificRangeNmPerLb: 0.1 }).outputs.trueAirspeedKt);
    for (const mach of [0.29, 1.01, Number.NaN]) {
      for (const read of Object.values(conversion({ mach, tempC: 0, specificRangeNmPerLb: 0.1 }).outputs)) {
        assert.deepEqual(outOfChart(read, 'B4-2', 'mach'), [0.3, 1]);
      }
    }
  });

  test('temperature outside -80 to +60 C is OutOfChart on temperature (ruling Q17)', () => {
    valueOf(conversion({ mach: 0.8, tempC: -80, specificRangeNmPerLb: 0.1 }).outputs.trueAirspeedKt);
    valueOf(conversion({ mach: 0.8, tempC: 60, specificRangeNmPerLb: 0.1 }).outputs.trueAirspeedKt);
    for (const tempC of [-81, 61]) {
      for (const read of Object.values(conversion({ mach: 0.8, tempC, specificRangeNmPerLb: 0.1 }).outputs)) {
        assert.deepEqual(outOfChart(read, 'B4-2', 'temperature'), [-80, 60]);
      }
    }
  });

  test('a KTAS beyond the drawn 700 kt axis is OutOfChart on mach, up to the Mach that reaches 700 kt (final review m4)', () => {
    // Mach 0.99 at +55 C is 699 KTAS, on the axis.
    within(
      valueOf(conversion({ mach: 0.99, tempC: 55, specificRangeNmPerLb: 0.1 }).outputs.trueAirspeedKt),
      699,
      0.002,
    );
    // Mach 1.0 at +60 C would be 711 KTAS: the +60 C line leaves the axis at Mach 700 / (38.967854 x sqrt(333.15)).
    const top = 700 / (38.967854 * Math.sqrt(60 + 273.15));
    for (const read of Object.values(conversion({ mach: 1.0, tempC: 60, specificRangeNmPerLb: 0.1 }).outputs)) {
      const range = outOfChart(read, 'B4-2', 'mach');
      assert.ok(range !== null && range[0] === 0.3 && Math.abs(range[1] - top) < 1e-12, JSON.stringify(range));
      assert.ok(Math.abs(range[1] - 0.984) < 0.001);
    }
  });

  test('the specific range is not bounded, but a specific range of 0 or less is OutOfChart on specific_range', () => {
    valueOf(conversion({ mach: 0.8, tempC: 0, specificRangeNmPerLb: 0.5 }).outputs.fuelFlowLbPerHr);
    for (const specificRangeNmPerLb of [0, -0.1]) {
      const { outputs } = conversion({ mach: 0.8, tempC: 0, specificRangeNmPerLb });
      valueOf(outputs.trueAirspeedKt);
      assert.equal(outOfChart(outputs.fuelFlowLbPerHr, 'B4-2', 'specific_range'), null);
    }
  });
});

describe('B4-3 sheet 1, effects of bank angle', () => {
  test('reads one rounding point, b4-3.bank', () => {
    assert.deepEqual(
      bank({ grossWeightLb: 20000, bankDeg: 30 }).trace.map((t) => t.id),
      ['b4-3.bank'],
    );
  });

  test('the sample: 20,000 lb at 30 degrees is 23,100 lb (GW / cos bank)', () => {
    const gw = valueOf(bank({ grossWeightLb: 20000, bankDeg: 30 }).outputs.effectiveGrossWeightLb);
    within(gw, 23100, 0.02);
    near(gw, 20000 / Math.cos(Math.PI / 6), 1e-9);
  });

  test('wings level leaves the gross weight unchanged; 60 degrees, the drawn end, doubles it', () => {
    assert.equal(valueOf(bank({ grossWeightLb: 20000, bankDeg: 0 }).outputs.effectiveGrossWeightLb), 20000);
    near(valueOf(bank({ grossWeightLb: 20000, bankDeg: 60 }).outputs.effectiveGrossWeightLb), 40000, 1e-6);
  });

  test('bank outside 0 to 60 degrees is OutOfChart on bank_angle with the drawn range (ruling Q17)', () => {
    for (const bankDeg of [-1, 61, 90, 120, Number.NaN]) {
      const read = bank({ grossWeightLb: 20000, bankDeg }).outputs.effectiveGrossWeightLb;
      assert.deepEqual(outOfChart(read, 'B4-3.sh1', 'bank_angle'), [0, 60]);
    }
  });
});
