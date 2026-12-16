/**
 * Figure B4-3's extracted cruise tables (sheets 2 to 51): every altitude and drag index of TOLD.md 2.1 present once,
 * and fuel flow never falling with drag index at a fixed altitude, KTAS and gross weight.
 */
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { Grid } from '../src/core/data/types.ts';

import { loadFigureSet } from './helpers/data.ts';

const SHEETS = Array.from({ length: 50 }, (_, n) => `B4-3.sh${String(n + 2)}`);
const set = loadFigureSet(SHEETS);

const ALTITUDES_FT = [0, 4000, 8000, 12000, 16000, 20000, 25000, 30000, 35000, 40000, 45000];
/** TOLD.md 2.1: DI 0-400 by 50, 0-250 at 40,000 ft, 0-150 at 45,000 ft. */
function dragIndexesAt(altitudeFt: number): number[] {
  const top = altitudeFt === 40000 ? 250 : altitudeFt === 45000 ? 150 : 400;
  return Array.from({ length: top / 50 + 1 }, (_, n) => n * 50);
}

/** Every `alt<ft>.di<n>.fuel_flow` grid, with the sheet it is on. */
const fuelFlows = SHEETS.flatMap((sheet) =>
  (set[sheet]?.panels ?? []).flatMap((p) => {
    const m = /^alt(\d+)\.di(\d+)\.fuel_flow$/.exec(p.id);
    return m === null || p.type !== 'grid'
      ? []
      : [{ sheet, altitudeFt: Number(m[1]), dragIndex: Number(m[2]), grid: p }];
  }),
);

/** The cell of a fuel flow grid at a KTAS and a gross weight value; undefined when the grid does not print that GW. */
function cellAt(g: Grid, ktas: number, gw: number): number | null | undefined {
  const [speeds, weights] = g.keys;
  const row = speeds?.values.indexOf(ktas) ?? -1;
  const col = weights?.values.indexOf(gw) ?? -1;
  if (row < 0 || col < 0 || weights === undefined) return undefined;
  return g.cells[row * weights.values.length + col];
}

describe('B4-3 cruise tables', () => {
  test('every altitude x drag index of TOLD.md 2.1 is present once: 91 tables', () => {
    const got = fuelFlows.map((t) => `${String(t.altitudeFt)}/${String(t.dragIndex)}`);
    const want = ALTITUDES_FT.flatMap((alt) => dragIndexesAt(alt).map((di) => `${String(alt)}/${String(di)}`));
    assert.equal(want.length, 91);
    assert.deepEqual([...got].sort(), [...want].sort());
    assert.equal(new Set(got).size, got.length);
  });

  test('each table writes all 18 grids, keyed alt<ft>.di<n>', () => {
    const names = ['fuel_flow', 'fuel_flow_factor'];
    for (const s of ['vmin', 'vmax', 'max_endurance', 'max_range']) {
      names.push(`${s}.fuel_flow`, `${s}.fuel_flow_factor`, `${s}.true_airspeed`, `${s}.true_airspeed_factor`);
    }
    for (const { sheet, altitudeFt, dragIndex } of fuelFlows) {
      const ids = new Set(set[sheet]?.panels.map((p) => p.id));
      for (const name of names) {
        assert.ok(ids.has(`alt${String(altitudeFt)}.di${String(dragIndex)}.${name}`), `${sheet} lacks ${name}`);
      }
    }
  });

  test('fuel flow at a fixed altitude, KTAS and GW does not fall from one drag index to the next', () => {
    let pairs = 0;
    for (const altitudeFt of ALTITUDES_FT) {
      const dis = dragIndexesAt(altitudeFt);
      for (const [n, di] of dis.entries()) {
        const next = dis[n + 1];
        if (next === undefined) continue;
        const lo = fuelFlows.find((t) => t.altitudeFt === altitudeFt && t.dragIndex === di)?.grid;
        const hi = fuelFlows.find((t) => t.altitudeFt === altitudeFt && t.dragIndex === next)?.grid;
        assert.ok(lo !== undefined && hi !== undefined);
        for (const ktas of lo.keys[0]?.values ?? []) {
          for (const gw of lo.keys[1]?.values ?? []) {
            const a = cellAt(lo, ktas, gw);
            const b = cellAt(hi, ktas, gw);
            if (a === null || a === undefined || b === null || b === undefined) continue;
            pairs++;
            assert.ok(
              b >= a,
              `${String(altitudeFt)} ft, ${String(ktas)} KTAS, GW ${String(gw)}: DI ${String(di)} ${String(a)}, DI ${String(next)} ${String(b)}`,
            );
          }
        }
      }
    }
    assert.ok(pairs > 5000, `only ${String(pairs)} pairs compared`);
  });

  test('each schedule row ends at the same gross weight as its table (the weight-limited ends, ruling Q8)', () => {
    for (const { sheet, altitudeFt, dragIndex, grid } of fuelFlows) {
      const weights = grid.keys[1]?.values ?? [];
      const filledAt = (g: Grid, stride: number): number[] =>
        weights.filter((_, i) => g.cells.some((c, j) => c !== null && Math.floor(j / stride) % weights.length === i));
      const last = filledAt(grid, 1).at(-1);
      for (const s of ['vmax', 'max_endurance', 'max_range']) {
        for (const v of ['fuel_flow', 'true_airspeed']) {
          const id = `alt${String(altitudeFt)}.di${String(dragIndex)}.${s}.${v}`;
          const g = set[sheet]?.panels.find((p) => p.id === id);
          assert.ok(g?.type === 'grid', id);
          assert.equal(filledAt(g, 1).at(-1), last, id);
        }
      }
    }
  });
});
