/**
 * Figure B4-3, subsonic cruise (sheets 2 to 51), on the extracted data: the rounding ids, interpolation over altitude
 * and drag index, the one-step gross weight extrapolation at weight-limited ends only (ADR 0176, ruling Q8), blank
 * naming (Q9), the temperature factor (Q10), the grid marks, and Review Focus 1 to 4.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { FigureSet } from '../src/core/data/figure-set.ts';
import type { Grid } from '../src/core/data/types.ts';
import {
  cruiseAtSpeed,
  cruiseIndex,
  cruiseSchedule,
  type CruiseInputs,
  type CruiseScheduleName,
} from '../src/core/figures/b4-3.ts';
import { tracePaths } from '../src/core/path/trace.ts';
import type { Read } from '../src/core/result.ts';

import { exactOf, plain } from './helpers/chain.ts';
import { loadFigureSet } from './helpers/data.ts';

const SHEETS = Array.from({ length: 50 }, (_, n) => `B4-3.sh${String(n + 2)}`);
const set = loadFigureSet(SHEETS);
const idx = cruiseIndex(set);

/** The manual's sample (Part 4 text): 30,000 ft, DI 0, 20,000 lb, standard day. */
const SAMPLE: CruiseInputs = { altitudeFt: 30000, dragIndex: 0, grossWeightLb: 20000, tempDeviationC: 0 };

function valueOf(read: Read<number>): number {
  assert.ok(read.ok, read.ok ? '' : JSON.stringify(read.error));
  return read.value;
}

function assertOutOfChart(read: Read<number>, input: string, drawnRange?: readonly [number, number] | null): void {
  assert.ok(!read.ok, `expected OutOfChart on ${input}, got ${read.ok ? String(read.value) : ''}`);
  assert.match(read.error.figure, /^B4-3/);
  assert.equal(read.error.input, input);
  if (drawnRange !== undefined) assert.deepEqual(read.error.drawnRange, drawnRange);
}

function near(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${String(actual)} is not ${String(expected)}`);
}

/** The grid `id` of the sheet that prints it. */
function gridOf(id: string): Grid {
  for (const sheet of SHEETS) {
    const g = set[sheet]?.panels.find((p) => p.id === id);
    if (g?.type === 'grid') return g;
  }
  throw new Error(`no grid ${id}`);
}

/** A printed cell: `at` names each key's printed value. */
function cell(id: string, at: Readonly<Record<string, number>>): number {
  const g = gridOf(id);
  let offset = 0;
  for (const key of g.keys) {
    const i = key.values.indexOf(at[key.name] ?? NaN);
    assert.ok(i >= 0, `${id}: ${key.name} ${String(at[key.name])} is not printed`);
    offset = offset * key.values.length + i;
  }
  const v = g.cells[offset];
  assert.ok(typeof v === 'number', `${id} at ${JSON.stringify(at)} is blank`);
  return v;
}

const atSpeed = (i: CruiseInputs & { trueAirspeedKt: number }) => {
  let extrapolated = false;
  const run = exactOf((ctx) => {
    const r = cruiseAtSpeed(ctx, idx, i);
    extrapolated = r.extrapolated;
    return { fuelFlow: r.fuelFlowLbPerHr };
  });
  return { fuelFlow: run.outputs.fuelFlow, trace: run.trace, extrapolated };
};
const schedule = (s: CruiseScheduleName, i: CruiseInputs) => {
  let extrapolated = false;
  const run = exactOf((ctx) => {
    const r = cruiseSchedule(ctx, idx, s, i);
    extrapolated = r.extrapolated;
    return { ktas: r.trueAirspeedKt, fuelFlow: r.fuelFlowLbPerHr };
  });
  return { ...run.outputs, trace: run.trace, extrapolated };
};

describe('B4-3 rounding ids and the sample', () => {
  test('cruiseAtSpeed reads b4-3.fuel_flow; the sample gives 1785 lb/h, 1850 at +10 °C', () => {
    const std = atSpeed({ ...SAMPLE, trueAirspeedKt: 360 });
    assert.deepEqual(
      std.trace.map((t) => t.id),
      ['b4-3.fuel_flow'],
    );
    assert.equal(valueOf(std.fuelFlow), 1785);
    assert.equal(std.extrapolated, false);
    const hot = atSpeed({ ...SAMPLE, trueAirspeedKt: 360, tempDeviationC: 10 });
    assert.deepEqual(
      hot.trace.map((t) => t.id),
      ['b4-3.fuel_flow'],
    );
    near(valueOf(hot.fuelFlow), 1785 * (1 + 0.073 / 2));
  });

  test('cruiseSchedule reads b4-3.<s>.ktas then b4-3.<s>.fuel_flow; maximum range 416 KTAS, 1990 lb/h', () => {
    const r = schedule('max_range', SAMPLE);
    assert.deepEqual(
      r.trace.map((t) => t.id),
      ['b4-3.max_range.ktas', 'b4-3.max_range.fuel_flow'],
    );
    assert.equal(valueOf(r.ktas), 416);
    assert.equal(valueOf(r.fuelFlow), 1990);
    const hot = schedule('max_range', { ...SAMPLE, tempDeviationC: 10 });
    near(valueOf(hot.ktas), 416 * (1 + 0.043 / 2));
    near(valueOf(hot.fuelFlow), 1990 * (1 + 0.046 / 2));
  });

  test('every schedule reads its own ids', () => {
    for (const s of ['vmin', 'vmax', 'max_endurance', 'max_range'] as const) {
      assert.deepEqual(
        schedule(s, SAMPLE).trace.map((t) => t.id),
        [`b4-3.${s}.ktas`, `b4-3.${s}.fuel_flow`],
      );
    }
  });
});

describe('Review Focus 1: GW past a weight-limited end, between two DI tables', () => {
  const sl = { altitudeFt: 0, dragIndex: 30, tempDeviationC: 0 };

  test('sea level DI 30 at 35,000 lb reads, extrapolated: DI 0 from 32 and 34, DI 50 between 34 and 36', () => {
    const r = atSpeed({ ...sl, grossWeightLb: 35000, trueAirspeedKt: 360 });
    const at = (gw: number) => ({ true_airspeed: 360, gross_weight: gw });
    const di0 = 1.5 * cell('alt0.di0.fuel_flow', at(34)) - 0.5 * cell('alt0.di0.fuel_flow', at(32));
    const di50 = 0.5 * cell('alt0.di50.fuel_flow', at(34)) + 0.5 * cell('alt0.di50.fuel_flow', at(36));
    near(valueOf(r.fuelFlow), 0.4 * di0 + 0.6 * di50);
    assert.equal(r.extrapolated, true);
  });

  test('the schedules extrapolate the same way, and an exact DI 0 does too', () => {
    const r = schedule('max_range', { ...sl, grossWeightLb: 35000 });
    valueOf(r.ktas);
    valueOf(r.fuelFlow);
    assert.equal(r.extrapolated, true);
    const di0 = atSpeed({ ...sl, dragIndex: 0, grossWeightLb: 35000, trueAirspeedKt: 360 });
    valueOf(di0.fuelFlow);
    assert.equal(di0.extrapolated, true);
  });

  test('at 37,000 lb (past DI 0 next column, 36) it is OutOfChart on gross_weight, [20, 36]', () => {
    assertOutOfChart(atSpeed({ ...sl, grossWeightLb: 37000, trueAirspeedKt: 360 }).fuelFlow, 'gross_weight', [20, 36]);
    assertOutOfChart(schedule('max_range', { ...sl, grossWeightLb: 37000 }).ktas, 'gross_weight', [20, 36]);
  });

  test('a ceiling-limited end is not extrapolated: 35,000 ft DI 200 at 33,000 lb is OutOfChart, [22, 32] (Q8)', () => {
    const i = { altitudeFt: 35000, dragIndex: 200, grossWeightLb: 33000, tempDeviationC: 0 };
    assertOutOfChart(atSpeed({ ...i, trueAirspeedKt: 420 }).fuelFlow, 'gross_weight', [22, 32]);
    assertOutOfChart(schedule('max_range', i).fuelFlow, 'gross_weight', [22, 32]);
  });

  test('the weight-limited tables are DI 0 up to 40,000 ft and DI 50 up to 35,000 ft (Q8)', () => {
    const limited: string[] = [];
    for (const [altitudeFt, level] of idx.levels) {
      for (const [dragIndex, table] of level.tables) {
        if (table.weightLimited) limited.push(`${String(altitudeFt)}/${String(dragIndex)}`);
      }
    }
    const alts = [0, 4000, 8000, 12000, 16000, 20000, 25000, 30000, 35000];
    assert.deepEqual(
      limited.sort(),
      [...alts.map((a) => `${String(a)}/0`), '40000/0', ...alts.map((a) => `${String(a)}/50`)].sort(),
    );
  });
});

describe('Review Focus 2 and ruling Q9: blanks', () => {
  test('a KTAS below Vmin at a heavy GW is OutOfChart on true_airspeed, never extrapolated (8,000 ft DI 50)', () => {
    // The Vmin-Vmax envelope (review I1) refuses it first, naming the envelope at that GW.
    const i = { altitudeFt: 8000, dragIndex: 50, tempDeviationC: 0, trueAirspeedKt: 180 };
    for (const grossWeightLb of [39000, 40000, 41000]) {
      const r = atSpeed({ ...i, grossWeightLb }).fuelFlow;
      assertOutOfChart(r, 'true_airspeed');
      assert.ok(!r.ok && r.error.drawnRange !== null && r.error.drawnRange[0] > 180, JSON.stringify(r));
    }
    valueOf(atSpeed({ ...i, grossWeightLb: 38000 }).fuelFlow);
  });

  test('a KTAS below 180 is OutOfChart on true_airspeed, the Vmin-Vmax envelope its range (a blank Vmin is 180)', () => {
    const vmin = cell('alt30000.di0.vmin.true_airspeed', { gross_weight: 20 });
    const vmax = cell('alt30000.di0.vmax.true_airspeed', { gross_weight: 20 });
    assertOutOfChart(atSpeed({ ...SAMPLE, trueAirspeedKt: 170 }).fuelFlow, 'true_airspeed', [vmin, vmax]);
    const seaLevel = { altitudeFt: 0, dragIndex: 0, grossWeightLb: 20000, tempDeviationC: 0, trueAirspeedKt: 170 };
    const slVmax = cell('alt0.di0.vmax.true_airspeed', { gross_weight: 20 });
    assertOutOfChart(atSpeed(seaLevel).fuelFlow, 'true_airspeed', [180, slVmax]);
  });

  test('a GW in leading blank columns is OutOfChart on gross_weight, [first, last filled] (sea level DI 350)', () => {
    const i = { altitudeFt: 0, dragIndex: 350, grossWeightLb: 25000, tempDeviationC: 0 };
    assertOutOfChart(atSpeed({ ...i, trueAirspeedKt: 360 }).fuelFlow, 'gross_weight', [26, 48]);
  });

  test('a schedule blank (Vmin under 180 KTAS) is OutOfChart on gross_weight from the reader', () => {
    const r = schedule('vmin', { altitudeFt: 4000, dragIndex: 350, grossWeightLb: 30000, tempDeviationC: 0 });
    assertOutOfChart(r.ktas, 'gross_weight', null);
    assertOutOfChart(r.fuelFlow, 'gross_weight', null);
  });
});

describe('Review Focus 3 and ruling Q10: temperature deviation', () => {
  const i = { ...SAMPLE, trueAirspeedKt: 360 };

  test('0 °C is the standard day value; -10 °C applies half the -20 °C factor', () => {
    const std = valueOf(atSpeed(i).fuelFlow);
    const f = cell('alt30000.di0.fuel_flow_factor', { true_airspeed: 360, temperature_deviation: -20 });
    near(valueOf(atSpeed({ ...i, tempDeviationC: -10 }).fuelFlow), std * (1 + (f - 1) / 2));
    const s = schedule('max_endurance', { ...SAMPLE, tempDeviationC: -10 });
    const fk = cell('alt30000.di0.max_endurance.true_airspeed_factor', { temperature_deviation: -20 });
    const ktas = cell('alt30000.di0.max_endurance.true_airspeed', { gross_weight: 20 });
    near(valueOf(s.ktas), ktas * (1 + (fk - 1) / 2));
  });

  test('beyond +-20 °C is OutOfChart on temperature_deviation, [-20, 20]', () => {
    for (const tempDeviationC of [25, -25]) {
      assertOutOfChart(atSpeed({ ...i, tempDeviationC }).fuelFlow, 'temperature_deviation', [-20, 20]);
      assertOutOfChart(schedule('vmax', { ...SAMPLE, tempDeviationC }).ktas, 'temperature_deviation', [-20, 20]);
    }
  });
});

describe('altitude and drag index', () => {
  test('Review Focus 4: 38,000 ft DI 300 is OutOfChart on drag_index (40,000 ft prints up to 250)', () => {
    const i = { altitudeFt: 38000, dragIndex: 300, grossWeightLb: 24000, tempDeviationC: 0 };
    assertOutOfChart(atSpeed({ ...i, trueAirspeedKt: 420 }).fuelFlow, 'drag_index', [0, 250]);
    assertOutOfChart(schedule('max_range', i).ktas, 'drag_index', [0, 250]);
  });

  test('a drag index outside 0-400 is OutOfChart on drag_index', () => {
    assertOutOfChart(atSpeed({ ...SAMPLE, dragIndex: 410, trueAirspeedKt: 360 }).fuelFlow, 'drag_index', [0, 400]);
    assertOutOfChart(atSpeed({ ...SAMPLE, dragIndex: -1, trueAirspeedKt: 360 }).fuelFlow, 'drag_index', [0, 400]);
  });

  test('32,000 ft lies between the 30,000 and 35,000 ft results, linearly', () => {
    const at = (altitudeFt: number) => valueOf(atSpeed({ ...SAMPLE, altitudeFt, trueAirspeedKt: 420 }).fuelFlow);
    near(at(32000), 0.6 * at(30000) + 0.4 * at(35000));
    const ktas = (altitudeFt: number) => valueOf(schedule('max_range', { ...SAMPLE, altitudeFt }).ktas);
    near(ktas(32000), 0.6 * ktas(30000) + 0.4 * ktas(35000));
  });

  test('an altitude below sea level or above 45,000 ft is OutOfChart on altitude, [0, 45] (1000 ft)', () => {
    assertOutOfChart(atSpeed({ ...SAMPLE, altitudeFt: -100, trueAirspeedKt: 360 }).fuelFlow, 'altitude', [0, 45]);
    assertOutOfChart(atSpeed({ ...SAMPLE, altitudeFt: 46000, trueAirspeedKt: 360 }).fuelFlow, 'altitude', [0, 45]);
    assertOutOfChart(schedule('vmin', { ...SAMPLE, altitudeFt: 46000 }).ktas, 'altitude', [0, 45]);
  });
});

describe('grid marks', () => {
  test('one grid mark per grid read, after it: four tables at 32,000 ft DI 25, then their factors', () => {
    const i = { altitudeFt: 32000, dragIndex: 25, grossWeightLb: 25000, tempDeviationC: 10, trueAirspeedKt: 420 };
    const { marks } = tracePaths(plain((ctx) => ({ ff: cruiseAtSpeed(ctx, idx, i).fuelFlowLbPerHr })));
    assert.deepEqual(
      marks.map((m) => (m.kind === 'grid' ? `${m.figure}/${m.panel}` : m.kind)),
      [
        'B4-3.sh37/alt30000.di0.fuel_flow',
        'B4-3.sh37/alt30000.di50.fuel_flow',
        'B4-3.sh42/alt35000.di0.fuel_flow',
        'B4-3.sh42/alt35000.di50.fuel_flow',
        'B4-3.sh37/alt30000.di0.fuel_flow_factor',
        'B4-3.sh37/alt30000.di50.fuel_flow_factor',
        'B4-3.sh42/alt35000.di0.fuel_flow_factor',
        'B4-3.sh42/alt35000.di50.fuel_flow_factor',
      ],
    );
    assert.deepEqual(marks[0], {
      kind: 'grid',
      figure: 'B4-3.sh37',
      panel: 'alt30000.di0.fuel_flow',
      at: { true_airspeed: 420, gross_weight: 25 },
      extrapolated: false,
    });
    assert.deepEqual(marks[4], {
      kind: 'grid',
      figure: 'B4-3.sh37',
      panel: 'alt30000.di0.fuel_flow_factor',
      at: { true_airspeed: 420, temperature_deviation: 20 },
      extrapolated: false,
    });
  });

  test('a read on a printed altitude and drag index on a standard day marks one grid; an extrapolated read says so', () => {
    const one = tracePaths(
      plain((ctx) => ({ ff: cruiseAtSpeed(ctx, idx, { ...SAMPLE, trueAirspeedKt: 360 }).fuelFlowLbPerHr })),
    );
    assert.equal(one.marks.length, 1);
    const ext = tracePaths(
      plain((ctx) => {
        const r = cruiseSchedule(ctx, idx, 'max_range', { ...SAMPLE, altitudeFt: 0, grossWeightLb: 35000 });
        return { ktas: r.trueAirspeedKt, ff: r.fuelFlowLbPerHr };
      }),
    );
    assert.deepEqual(
      ext.marks.map((m) => (m.kind === 'grid' ? [m.panel, m.extrapolated] : [])),
      [
        ['alt0.di0.max_range.true_airspeed', true],
        ['alt0.di0.max_range.fuel_flow', true],
      ],
    );
  });

  test('an OutOfChart read is not marked', () => {
    const { marks } = tracePaths(
      plain((ctx) => ({
        ff: cruiseAtSpeed(ctx, idx, {
          altitudeFt: 8000,
          dragIndex: 50,
          grossWeightLb: 40000,
          tempDeviationC: 0,
          trueAirspeedKt: 180,
        }).fuelFlowLbPerHr,
      })),
    );
    assert.deepEqual(marks, []);
  });
});

describe('cruiseIndex', () => {
  test('holds the 11 altitudes and their drag indexes', () => {
    assert.deepEqual([...idx.levels.keys()], [0, 4000, 8000, 12000, 16000, 20000, 25000, 30000, 35000, 40000, 45000]);
    assert.deepEqual([...(idx.levels.get(40000)?.tables.keys() ?? [])], [0, 50, 100, 150, 200, 250]);
  });

  test('a duplicate altitude x drag index throws', () => {
    const sh37 = set['B4-3.sh37'];
    assert.ok(sh37 !== undefined);
    const dup: FigureSet = { ...set, 'B4-3.sh38': { ...sh37, id: 'B4-3.sh38' } };
    assert.throws(() => cruiseIndex(dup), /alt30000\.di0/);
  });

  test('a missing sheet throws', () => {
    const rest = Object.fromEntries(Object.entries(set).filter(([id]) => id !== 'B4-3.sh2'));
    assert.throws(() => cruiseIndex(rest), /B4-3\.sh2/);
  });
});
