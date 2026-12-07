/**
 * Figure B4-3 sheets 2 to 51, Subsonic Cruise: the index of its 91 printed tables, one per altitude and drag index,
 * built from the grid panel ids `alt<ft>.di<n>.<name>` (the extractor checks each id against the page title and the
 * table's DRAG INDEX = n). The reads are `b4-3.ts`'s; this file only builds the index (ADR 0176, ruling Q8).
 */
import { figure, type FigureSet } from '../data/figure-set.ts';
import type { Grid } from '../data/types.ts';

const SHEETS = Array.from({ length: 50 }, (_, n) => `B4-3.sh${String(n + 2)}`);
const PANEL_ID = /^alt(\d+)\.di(\d+)\.(.+)$/;

/** One printed table: its grids by name (`fuel_flow`, `max_range.true_airspeed`, ...) and its gross weight span. */
export interface CruiseTable {
  readonly figure: string;
  readonly grids: ReadonlyMap<string, Grid>;
  /** The first and last gross weight (1000 lb) at which the fuel flow grid has any filled cell. */
  readonly filledGw: readonly [number, number];
  /**
   * Ruling Q8: the table stops at the same gross weight as the sea level table of its drag index, before its header's
   * last column (DI 0 up to 40,000 ft, DI 50 up to 35,000 ft). Only these reads extrapolate one printed column on.
   */
  readonly weightLimited: boolean;
  /** The highest gross weight a read may take: the next printed column when weight-limited, else the last filled. */
  readonly topGw: number;
  /**
   * The Vmin row (`vmin.true_airspeed`) with each blank inside `filledGw` set to the table's first KTAS row: a blank
   * Vmin is printed for a Vmin below that row (180 KTAS). Only the speed envelope reads it (review I1).
   */
  readonly vminFloor: Grid;
}

export interface CruiseIndex {
  /** By altitude in ft, ascending; at each, the tables by drag index, ascending. */
  readonly levels: ReadonlyMap<number, { readonly tables: ReadonlyMap<number, CruiseTable> }>;
}

function gwKey(g: Grid): Grid['keys'][number] {
  const key = g.keys.find((k) => k.name === 'gross_weight');
  if (key === undefined) throw new Error(`grid "${g.id}" has no gross_weight key`);
  return key;
}

/** The gross weights at which `g` has a filled cell, ascending. */
function filledWeights(g: Grid): number[] {
  const k = g.keys.findIndex((key) => key.name === 'gross_weight');
  const values = gwKey(g).values;
  const stride = g.keys.slice(k + 1).reduce((n, key) => n * key.values.length, 1);
  return values.filter((_, index) =>
    g.cells.some((cell, i) => cell !== null && Math.floor(i / stride) % values.length === index),
  );
}

function sortedMap<V>(entries: Iterable<[number, V]>): Map<number, V> {
  return new Map([...entries].sort((a, b) => a[0] - b[0]));
}

/** `vmin.true_airspeed` with its blanks inside [first, last] filled with the fuel flow grid's first KTAS. */
function vminFloor(
  grids: ReadonlyMap<string, Grid>,
  ff: Grid,
  [first, last]: readonly [number, number],
  where: string,
): Grid {
  const g = grids.get('vmin.true_airspeed');
  const floor = ff.keys.find((k) => k.name === 'true_airspeed')?.values[0];
  if (g === undefined || floor === undefined) throw new Error(`${where} has no vmin.true_airspeed or KTAS rows`);
  const values = gwKey(g).values;
  const cells = g.cells.map((cell, n) => {
    const gw = values[n] ?? NaN;
    return cell === null && gw >= first && gw <= last ? floor : cell;
  });
  return { ...g, cells };
}

/**
 * The cruise tables of figures B4-3.sh2 to sh51, from their panel ids `alt<ft>.di<n>.<name>`. A missing sheet, an
 * altitude x drag index on two sheets, a table without a fuel flow grid or with no filled cell are data defects and
 * throw.
 */
export function cruiseIndex(set: FigureSet): CruiseIndex {
  const raw = new Map<number, Map<number, { figure: string; grids: Map<string, Grid> }>>();
  for (const id of SHEETS) {
    const fig = figure(set, id);
    const mine = new Set<string>();
    for (const p of fig.panels) {
      const m = PANEL_ID.exec(p.id);
      if (m === null || p.type !== 'grid') throw new Error(`${id} panel "${p.id}" is not a B4-3 cruise grid`);
      const altitudeFt = Number(m[1]);
      const dragIndex = Number(m[2]);
      const table = `alt${String(altitudeFt)}.di${String(dragIndex)}`;
      const level = raw.get(altitudeFt) ?? new Map<number, { figure: string; grids: Map<string, Grid> }>();
      raw.set(altitudeFt, level);
      const found = level.get(dragIndex);
      if (found !== undefined && !mine.has(table)) throw new Error(`${table} is on ${found.figure} and ${id}`);
      mine.add(table);
      const entry = found ?? { figure: id, grids: new Map<string, Grid>() };
      level.set(dragIndex, entry);
      entry.grids.set(m[3] ?? '', p);
    }
  }
  const lastFilled = (grids: ReadonlyMap<string, Grid>, where: string): { filled: number[]; g: Grid } => {
    const g = grids.get('fuel_flow');
    if (g === undefined) throw new Error(`${where} has no fuel_flow grid`);
    const filled = filledWeights(g);
    if (filled.length === 0) throw new Error(`${where} fuel_flow has no filled cell`);
    return { filled, g };
  };
  const seaLevel = raw.get(0);
  const levels = sortedMap(
    [...raw].map(([altitudeFt, level]) => [
      altitudeFt,
      {
        tables: sortedMap(
          [...level].map(([dragIndex, { figure: fig, grids }]): [number, CruiseTable] => {
            const where = `${fig} alt${String(altitudeFt)}.di${String(dragIndex)}`;
            const { filled, g } = lastFilled(grids, where);
            const sl = seaLevel?.get(dragIndex);
            if (sl === undefined) throw new Error(`${where}: no sea level table for drag index ${String(dragIndex)}`);
            const slLast = lastFilled(sl.grids, `${sl.figure} alt0.di${String(dragIndex)}`).filled.at(-1);
            const values = gwKey(g).values;
            const first = filled[0] ?? NaN;
            const last = filled.at(-1) ?? NaN;
            const next = values[values.indexOf(last) + 1];
            const weightLimited = last === slLast && next !== undefined;
            return [
              dragIndex,
              {
                figure: fig,
                grids,
                filledGw: [first, last],
                weightLimited,
                topGw: weightLimited ? next : last,
                vminFloor: vminFloor(grids, g, [first, last], where),
              },
            ];
          }),
        ),
      },
    ]),
  );
  return { levels };
}
