/**
 * Figure B4-3, the speed envelope of a fuel flow read (mid-plan review I1, TOLD 2.4): a KTAS below Vmin or beyond
 * Vmax (MIL thrust) at the read gross weight is OutOfChart on `true_airspeed`, the envelope as its range, extrapolated
 * or not. Inside the printed columns the blanks already keep such a speed out; the one-step extrapolation (ADR 0176)
 * has no blanks, so the envelope is what refuses there. A blank Vmin is printed for a Vmin below 180 KTAS and reads as
 * 180.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { cruiseAtSpeed, cruiseIndex, cruiseSchedule, type CruiseInputs } from '../src/core/figures/b4-3.ts';
import { tracePaths } from '../src/core/path/trace.ts';
import type { Read } from '../src/core/result.ts';

import { exactOf, plain } from './helpers/chain.ts';
import { loadFigureSet } from './helpers/data.ts';

const SHEETS = Array.from({ length: 50 }, (_, n) => `B4-3.sh${String(n + 2)}`);
const idx = cruiseIndex(loadFigureSet(SHEETS));

/** 40,000 ft, DI 0, 36,000 lb: one column past the table's last printed weight (34,000 lb), extrapolated. */
const HEAVY: CruiseInputs = { altitudeFt: 40000, dragIndex: 0, grossWeightLb: 36000, tempDeviationC: 0 };

/** The exact pass of `cruiseAtSpeed`: the fuel flow and whether the read extrapolated. */
function atSpeed(i: CruiseInputs, trueAirspeedKt: number): { ff: Read<number>; extrapolated: boolean } {
  let extrapolated = false;
  const { ff } = exactOf((ctx) => {
    const r = cruiseAtSpeed(ctx, idx, { ...i, trueAirspeedKt });
    extrapolated = r.extrapolated;
    return { ff: r.fuelFlowLbPerHr };
  }).outputs;
  return { ff, extrapolated };
}

const scheduleKt = (i: CruiseInputs, s: 'vmin' | 'vmax'): number => {
  const r = exactOf((ctx) => ({ kt: cruiseSchedule(ctx, idx, s, i).trueAirspeedKt })).outputs.kt;
  assert.ok(r.ok, JSON.stringify(r));
  return r.value;
};

function refused(read: Read<number>, ktas: number): readonly [number, number] {
  assert.ok(!read.ok, `expected OutOfChart on true_airspeed, got ${read.ok ? String(read.value) : ''}`);
  assert.match(read.error.figure, /^B4-3/);
  assert.equal(read.error.input, 'true_airspeed');
  assert.equal(read.error.value, ktas);
  assert.ok(read.error.drawnRange !== null);
  return read.error.drawnRange;
}

describe('the Vmin-Vmax envelope of an extrapolated read (review I1)', () => {
  test('40,000 ft DI 0 36,000 lb: 480 KTAS is below Vmin (493), 540 beyond Vmax (537)', () => {
    const vmin = scheduleKt(HEAVY, 'vmin');
    const vmax = scheduleKt(HEAVY, 'vmax');
    assert.ok(Math.abs(vmin - 493) < 1 && Math.abs(vmax - 537) < 1, `${String(vmin)} to ${String(vmax)}`);
    for (const ktas of [480, 540]) {
      const range = refused(atSpeed(HEAVY, ktas).ff, ktas);
      assert.ok(Math.abs(range[0] - vmin) < 1e-9 && Math.abs(range[1] - vmax) < 1e-9, JSON.stringify(range));
    }
  });

  test('510 KTAS inside the envelope still reads, extrapolated', () => {
    const { ff, extrapolated } = atSpeed(HEAVY, 510);
    assert.ok(ff.ok && ff.value > 0, JSON.stringify(ff));
    assert.equal(extrapolated, true);
  });

  test('the envelope is the standard-day one: 480 KTAS at +10 °C is refused too', () => {
    refused(atSpeed({ ...HEAVY, tempDeviationC: 10 }, 480).ff, 480);
  });

  test('every extrapolated read that comes out lies inside its envelope (all 19 weight-limited tables)', () => {
    const outside: string[] = [];
    let extrapolatedReads = 0;
    for (const [altitudeFt, { tables }] of idx.levels) {
      for (const [dragIndex, table] of tables) {
        if (!table.weightLimited) continue;
        const i: CruiseInputs = { altitudeFt, dragIndex, grossWeightLb: table.topGw * 1000, tempDeviationC: 0 };
        // A blank Vmin prints "below 180 KTAS", the table's first row: no lower bound.
        const vminRead = exactOf((ctx) => ({ kt: cruiseSchedule(ctx, idx, 'vmin', i).trueAirspeedKt })).outputs.kt;
        const vmin = vminRead.ok ? vminRead.value : -Infinity;
        const vmax = scheduleKt(i, 'vmax');
        for (let ktas = 180; ktas <= 660; ktas += 30) {
          const { ff, extrapolated } = atSpeed(i, ktas);
          if (!ff.ok) continue;
          assert.equal(extrapolated, true);
          extrapolatedReads++;
          if (ktas < vmin || ktas > vmax)
            outside.push(`${String(altitudeFt)} ft DI ${String(dragIndex)}: ${String(ktas)}`);
        }
      }
    }
    assert.ok(extrapolatedReads > 100, String(extrapolatedReads));
    assert.deepEqual(outside, []);
  });
});

describe('the envelope never refuses a printed cell', () => {
  test('every filled fuel flow cell of every table reads, on its own altitude, drag index, KTAS and GW', () => {
    const refusedCells: string[] = [];
    let cells = 0;
    for (const [altitudeFt, { tables }] of idx.levels) {
      for (const [dragIndex, table] of tables) {
        const g = table.grids.get('fuel_flow');
        assert.ok(g !== undefined);
        const [ktasKey, gwKey] = g.keys;
        assert.ok(ktasKey?.name === 'true_airspeed' && gwKey?.name === 'gross_weight');
        ktasKey.values.forEach((ktas, r) => {
          gwKey.values.forEach((gw, c) => {
            if (g.cells[r * gwKey.values.length + c] === null) return;
            cells++;
            const i: CruiseInputs = { altitudeFt, dragIndex, grossWeightLb: gw * 1000, tempDeviationC: 0 };
            if (!atSpeed(i, ktas).ff.ok)
              refusedCells.push(`${String(altitudeFt)}/${String(dragIndex)}/${String(gw)}/${String(ktas)}`);
          });
        });
      }
    }
    assert.ok(cells > 9000, String(cells));
    assert.deepEqual(refusedCells, []);
  });

  test('a blank Vmin (below 180 KTAS) reads as 180: sea level DI 0 at 20,000 lb reads at 180 KTAS', () => {
    assert.ok(atSpeed({ altitudeFt: 0, dragIndex: 0, grossWeightLb: 20000, tempDeviationC: 0 }, 180).ff.ok);
  });

  test('a blank Vmin next to a printed one bounds the read: 8,000 ft DI 50 at 41,000 lb (Vmin 181 at 40,000 lb)', () => {
    // Vmin is blank at 38,000 lb and 181 at 40,000 lb, the table's last printed weight: extrapolated, 181.5 KTAS.
    const range = refused(
      atSpeed({ altitudeFt: 8000, dragIndex: 50, grossWeightLb: 41000, tempDeviationC: 0 }, 180).ff,
      180,
    );
    assert.ok(Math.abs(range[0] - 181.5) < 1e-9, JSON.stringify(range));
  });

  test('the envelope reads are not marked: an extrapolated read marks its one fuel flow grid', () => {
    const { marks } = tracePaths(
      plain((ctx) => ({ ff: cruiseAtSpeed(ctx, idx, { ...HEAVY, trueAirspeedKt: 510 }).fuelFlowLbPerHr })),
    );
    assert.deepEqual(
      marks.map((m) => (m.kind === 'grid' ? m.panel : m.kind)),
      ['alt40000.di0.fuel_flow'],
    );
  });
});
