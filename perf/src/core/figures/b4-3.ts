/**
 * Figure B4-3 sheets 2 to 51, Subsonic Cruise: 91 printed tables, one per altitude and drag index, each a fuel flow
 * grid over KTAS and gross weight plus the Vmin, Vmax, maximum endurance and maximum range schedules over gross weight,
 * with temperature factors at +20 and -20 °C. A read brackets the altitude, then the drag index at each altitude, then
 * reads the grids of up to four tables and interpolates linearly between them (ADR 0176). Inputs are in pilot units;
 * OutOfChart values are chart units (altitude 1000 ft, gross weight 1000 lb, ruling Q2).
 */
import { STEPS } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { figure, type FigureSet } from '../data/figure-set.ts';
import type { Grid } from '../data/types.ts';
import { between, bracket, gridRead, type GridValue } from '../read/grid.ts';
import { ok, outOfChart, type Read } from '../result.ts';

/** The figure the index-level refusals (altitude, drag index) name; a table's own reads name its sheet. */
const FIGURE = 'B4-3';
const SHEETS = Array.from({ length: 50 }, (_, n) => `B4-3.sh${String(n + 2)}`);
const PANEL_ID = /^alt(\d+)\.di(\d+)\.(.+)$/;
/** Ruling Q10: the factors are printed at these deviations; beyond them is OutOfChart. */
const FACTOR_DEV_C = 20;
const FT_PER_CHART_UNIT = 1000;
const LB_PER_CHART_UNIT = 1000;

export type CruiseScheduleName = 'vmin' | 'vmax' | 'max_endurance' | 'max_range';

export interface CruiseInputs {
  readonly altitudeFt: number;
  readonly dragIndex: number;
  readonly grossWeightLb: number;
  readonly tempDeviationC: number;
}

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
              { figure: fig, grids, filledGw: [first, last], weightLimited, topGw: weightLimited ? next : last },
            ];
          }),
        ),
      },
    ]),
  );
  return { levels };
}

/** The tables a read interpolates between, with their altitude (1000 ft) and drag index. */
interface Corner {
  readonly altitude: number;
  readonly dragIndex: number;
  readonly table: CruiseTable;
}

/**
 * The (up to four) tables around the inputs, after the index-level checks in order: altitude in [0, 45,000] ft, the
 * drag index printed at each bracketing altitude (Review Focus 4), the gross weight inside each table's filled span
 * (one column on for a weight-limited table; ruling Q9 for the leading blank columns), the deviation within +-20 °C.
 */
function cornersOf(idx: CruiseIndex, i: CruiseInputs): Read<Corner[]> {
  const altitudes = [...idx.levels.keys()];
  const altitude = i.altitudeFt / FT_PER_CHART_UNIT;
  const a = bracket(altitudes, i.altitudeFt);
  if (a === undefined) {
    const span: [number, number] = [
      (altitudes[0] ?? NaN) / FT_PER_CHART_UNIT,
      (altitudes.at(-1) ?? NaN) / FT_PER_CHART_UNIT,
    ];
    return outOfChart(FIGURE, 'altitude', altitude, span);
  }
  const corners: Corner[] = [];
  for (const altitudeFt of new Set([altitudes[a.lo] ?? NaN, altitudes[a.hi] ?? NaN])) {
    const tables = idx.levels.get(altitudeFt)?.tables ?? new Map<number, CruiseTable>();
    const dis = [...tables.keys()];
    const d = bracket(dis, i.dragIndex);
    if (d === undefined) return outOfChart(FIGURE, 'drag_index', i.dragIndex, [dis[0] ?? NaN, dis.at(-1) ?? NaN]);
    for (const dragIndex of new Set([dis[d.lo] ?? NaN, dis[d.hi] ?? NaN])) {
      const table = tables.get(dragIndex);
      if (table !== undefined) corners.push({ altitude: altitudeFt / FT_PER_CHART_UNIT, dragIndex, table });
    }
  }
  const gw = i.grossWeightLb / LB_PER_CHART_UNIT;
  for (const { table } of corners) {
    const [first] = table.filledGw;
    if (!(gw >= first && gw <= table.topGw)) return outOfChart(table.figure, 'gross_weight', gw, [first, table.topGw]);
  }
  if (!(Math.abs(i.tempDeviationC) <= FACTOR_DEV_C)) {
    return outOfChart(FIGURE, 'temperature_deviation', i.tempDeviationC, [-FACTOR_DEV_C, FACTOR_DEV_C]);
  }
  return ok(corners);
}

/**
 * Reads grid `name` of every corner table at `at` (gross weight extrapolated only in a weight-limited table, and only
 * when `at` names it), marks each read after it, and interpolates: drag index at each altitude, then altitude. The
 * first OutOfChart stops the reads and is the result.
 */
function readCorners(
  ctx: Ctx,
  corners: readonly Corner[],
  i: CruiseInputs,
  name: string,
  at: Readonly<Record<string, number>>,
): Read<GridValue> {
  const reads: { corner: Corner; read: Read<GridValue> }[] = [];
  for (const corner of corners) {
    const { table } = corner;
    const g = table.grids.get(name);
    if (g === undefined)
      throw new Error(`${table.figure} has no grid ${name} for drag index ${String(corner.dragIndex)}`);
    const opts = table.weightLimited && 'gross_weight' in at ? { extrapolateKey: 'gross_weight' } : {};
    const read = gridRead(g, table.figure, at, opts);
    if (!read.ok) return read;
    ctx.mark({ kind: 'grid', figure: table.figure, panel: g.id, at, extrapolated: read.value.extrapolated });
    reads.push({ corner, read });
  }
  const levels: { at: number; read: Read<GridValue> }[] = [];
  for (const altitude of new Set(reads.map((r) => r.corner.altitude))) {
    const here = reads
      .filter((r) => r.corner.altitude === altitude)
      .map((r) => ({ at: r.corner.dragIndex, read: r.read }));
    levels.push({ at: altitude, read: combine('drag_index', i.dragIndex, here) });
  }
  return combine('altitude', i.altitudeFt / FT_PER_CHART_UNIT, levels);
}

/** One read as is, or two interpolated linearly at `x`. */
function combine(input: string, x: number, reads: readonly { at: number; read: Read<GridValue> }[]): Read<GridValue> {
  const [lo, hi] = reads;
  if (lo === undefined) throw new Error('unreachable: every level has a table');
  return hi === undefined ? lo.read : between(FIGURE, input, x, lo, hi);
}

/**
 * The temperature factor (ruling Q10): 1 at 0 °C without a read; else `1 + (f - 1) * |dev| / 20`, `f` read from the
 * factor grid `name` in the column of the deviation's sign. Never interpolated across 0.
 */
function temperatureFactor(
  ctx: Ctx,
  corners: readonly Corner[],
  i: CruiseInputs,
  name: string,
  at: Readonly<Record<string, number>>,
): Read<number> {
  if (i.tempDeviationC === 0) return ok(1);
  const column = i.tempDeviationC > 0 ? FACTOR_DEV_C : -FACTOR_DEV_C;
  const f = readCorners(ctx, corners, i, name, { ...at, temperature_deviation: column });
  if (!f.ok) return f;
  return ok(1 + ((f.value.value - 1) * Math.abs(i.tempDeviationC)) / FACTOR_DEV_C);
}

/**
 * Fuel flow at a KTAS: reads `fuel_flow` at (KTAS, GW), rounding point `b4-3.fuel_flow` (lb/h, standard day), then
 * applies the KTAS row's temperature factor (`fuel_flow_factor`, a correction, not a rounding point). A KTAS below
 * Vmin or beyond MIL thrust is the reader's OutOfChart on `true_airspeed` (Review Focus 2).
 */
export function cruiseAtSpeed(
  ctx: Ctx,
  idx: CruiseIndex,
  i: CruiseInputs & { readonly trueAirspeedKt: number },
): { fuelFlowLbPerHr: Read<number>; extrapolated: boolean } {
  const corners = cornersOf(idx, i);
  if (!corners.ok) return { fuelFlowLbPerHr: corners, extrapolated: false };
  const gw = i.grossWeightLb / LB_PER_CHART_UNIT;
  const std = readCorners(ctx, corners.value, i, 'fuel_flow', { true_airspeed: i.trueAirspeedKt, gross_weight: gw });
  if (!std.ok) return { fuelFlowLbPerHr: std, extrapolated: false };
  const { extrapolated } = std.value;
  const ff = ctx.read('b4-3.fuel_flow', std.value.value, STEPS.fuelFlowLbPerHr);
  const factor = temperatureFactor(ctx, corners.value, i, 'fuel_flow_factor', { true_airspeed: i.trueAirspeedKt });
  if (!factor.ok) return { fuelFlowLbPerHr: factor, extrapolated };
  return { fuelFlowLbPerHr: ok(ff * factor.value), extrapolated };
}

/**
 * A schedule's KTAS and fuel flow at a GW: reads `<s>.true_airspeed` (rounding point `b4-3.<s>.ktas`) and
 * `<s>.fuel_flow` (`b4-3.<s>.fuel_flow`), standard day, then applies each row's temperature factor. The first
 * OutOfChart is both outputs; a blank schedule cell (Vmin under 180 KTAS) is the reader's OutOfChart on
 * `gross_weight` (ruling Q9).
 */
export function cruiseSchedule(
  ctx: Ctx,
  idx: CruiseIndex,
  schedule: CruiseScheduleName,
  i: CruiseInputs,
): { trueAirspeedKt: Read<number>; fuelFlowLbPerHr: Read<number>; extrapolated: boolean } {
  const fail = (r: Read<never>) => ({ trueAirspeedKt: r, fuelFlowLbPerHr: r, extrapolated: false });
  const corners = cornersOf(idx, i);
  if (!corners.ok) return fail(corners);
  const at = { gross_weight: i.grossWeightLb / LB_PER_CHART_UNIT };
  const ktasStd = readCorners(ctx, corners.value, i, `${schedule}.true_airspeed`, at);
  if (!ktasStd.ok) return fail(ktasStd);
  const ktas = ctx.read(`b4-3.${schedule}.ktas`, ktasStd.value.value, STEPS.speedKt);
  const ffStd = readCorners(ctx, corners.value, i, `${schedule}.fuel_flow`, at);
  if (!ffStd.ok) return fail(ffStd);
  const ff = ctx.read(`b4-3.${schedule}.fuel_flow`, ffStd.value.value, STEPS.fuelFlowLbPerHr);
  const extrapolated = ktasStd.value.extrapolated || ffStd.value.extrapolated;
  const ktasFactor = temperatureFactor(ctx, corners.value, i, `${schedule}.true_airspeed_factor`, {});
  if (!ktasFactor.ok) return { ...fail(ktasFactor), extrapolated };
  const ffFactor = temperatureFactor(ctx, corners.value, i, `${schedule}.fuel_flow_factor`, {});
  if (!ffFactor.ok) return { ...fail(ffFactor), extrapolated };
  return { trueAirspeedKt: ok(ktas * ktasFactor.value), fuelFlowLbPerHr: ok(ff * ffFactor.value), extrapolated };
}
