/**
 * Figure B4-3, subsonic cruise (sheets 2 to 51), on the extracted data: the grid marks a read leaves (one per grid
 * read, after it; none for an OutOfChart read) and `cruiseIndex`, the index of the 91 tables.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { FigureSet } from '../src/core/data/figure-set.ts';
import { cruiseAtSpeed, cruiseIndex, cruiseSchedule, type CruiseInputs } from '../src/core/figures/b4-3.ts';
import { tracePaths } from '../src/core/path/trace.ts';

import { plain } from './helpers/chain.ts';
import { loadFigureSet } from './helpers/data.ts';

const SHEETS = Array.from({ length: 50 }, (_, n) => `B4-3.sh${String(n + 2)}`);
const set = loadFigureSet(SHEETS);
const idx = cruiseIndex(set);

/** The manual's sample (Part 4 text): 30,000 ft, DI 0, 20,000 lb, standard day. */
const SAMPLE: CruiseInputs = { altitudeFt: 30000, dragIndex: 0, grossWeightLb: 20000, tempDeviationC: 0 };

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
