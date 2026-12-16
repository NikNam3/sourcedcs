/**
 * Figure B4-3 sheets 2 to 51, Subsonic Cruise: 91 printed tables, one per altitude and drag index, each a fuel flow
 * grid over KTAS and gross weight plus the Vmin, Vmax, maximum endurance and maximum range schedules over gross weight,
 * with temperature factors at +20 and -20 °C. A read brackets the altitude, then the drag index at each altitude, then
 * reads the grids of up to four tables and interpolates linearly between them (ADR 0176). Inputs are in pilot units;
 * OutOfChart values are chart units (altitude 1000 ft, gross weight 1000 lb, ruling Q2).
 */
import { STEPS } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import type { Grid } from '../data/types.ts';
import { between, bracket, gridRead, type GridValue } from '../read/grid.ts';
import { ok, outOfChart, type Read } from '../result.ts';

import type { CruiseIndex, CruiseTable } from './b4-3-index.ts';

export { cruiseIndex, type CruiseIndex, type CruiseTable } from './b4-3-index.ts';

/** The figure the index-level refusals (altitude, drag index) name; a table's own reads name its sheet. */
const FIGURE = 'B4-3';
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
 * when `at` names it), marks each read after it (none with `ctx` null), and interpolates: drag index at each
 * altitude, then altitude. The first OutOfChart stops the reads and is the result.
 */
function readCorners(
  ctx: Ctx | null,
  corners: readonly Corner[],
  i: CruiseInputs,
  name: string | ((table: CruiseTable) => Grid),
  at: Readonly<Record<string, number>>,
): Read<GridValue> {
  const reads: { corner: Corner; read: Read<GridValue> }[] = [];
  for (const corner of corners) {
    const { table } = corner;
    const g = typeof name === 'string' ? table.grids.get(name) : name(table);
    if (g === undefined)
      throw new Error(`${table.figure} has no grid ${String(name)} for drag index ${String(corner.dragIndex)}`);
    const opts = table.weightLimited && 'gross_weight' in at ? { extrapolateKey: 'gross_weight' } : {};
    const read = gridRead(g, table.figure, at, opts);
    if (!read.ok) return read;
    ctx?.mark({ kind: 'grid', figure: table.figure, panel: g.id, at, extrapolated: read.value.extrapolated });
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

/** The sheet every corner table is on, else the figure (an interpolation between sheets). */
function figureOf(corners: readonly Corner[]): string {
  const sheets = new Set(corners.map((c) => c.table.figure));
  const [only] = sheets;
  return sheets.size === 1 && only !== undefined ? only : FIGURE;
}

/**
 * A speed row of `table` at the deviation (final review m1): each printed cell times its row's factor,
 * `1 + (f - 1) * |dev| / 20` (ruling Q10). A Vmin blank the floor filled (`vminFloor`, a Vmin below the first KTAS
 * row) stays the floor: it is the table's first row, not a printed speed. A null factor leaves the printed cells
 * blank, so that side sets no bound.
 */
function correctedRow(table: CruiseTable, row: 'vmin' | 'vmax', devC: number): Grid {
  const g = row === 'vmin' ? table.vminFloor : table.grids.get('vmax.true_airspeed');
  const printed = table.grids.get(`${row}.true_airspeed`);
  const factors = table.grids.get(`${row}.true_airspeed_factor`);
  if (g === undefined || printed === undefined || factors === undefined)
    throw new Error(`${table.figure} has no ${row}.true_airspeed or its factor`);
  if (devC === 0) return g;
  const f = gridRead(factors, table.figure, { temperature_deviation: devC > 0 ? FACTOR_DEV_C : -FACTOR_DEV_C });
  const k = f.ok ? 1 + ((f.value.value - 1) * Math.abs(devC)) / FACTOR_DEV_C : null;
  const cells = g.cells.map((cell, n) => {
    if (cell === null || printed.cells[n] === null) return cell;
    return k === null ? null : cell * k;
  });
  return { ...g, cells };
}

/**
 * The speed envelope at the read GW and deviation (mid-plan review I1, final review m1, TOLD 2.4): the Vmin row (its
 * blanks, printed for a Vmin below 180 KTAS, read as 180) and the Vmax row of the same corners at the same GW, each
 * corrected by its own printed factor (`correctedRow`), extrapolated as the fuel flow read is, and not marked (the path
 * is the fuel flow row). A side the reader still refuses sets no bound. On a standard day every printed fuel flow cell
 * lies inside its column's envelope, and the envelope interpolates as the cells do, so inside the printed columns this
 * refuses nothing the blanks do not; it is what keeps an extrapolated read (which has no blanks), and a read on a
 * non-standard day, inside the speeds the jet can hold that day.
 */
function envelopeRefusal(corners: readonly Corner[], i: CruiseInputs & { readonly trueAirspeedKt: number }) {
  const at = { gross_weight: i.grossWeightLb / LB_PER_CHART_UNIT };
  const vmin = readCorners(null, corners, i, (t) => correctedRow(t, 'vmin', i.tempDeviationC), at);
  const vmax = readCorners(null, corners, i, (t) => correctedRow(t, 'vmax', i.tempDeviationC), at);
  const lo = vmin.ok ? vmin.value.value : undefined;
  const hi = vmax.ok ? vmax.value.value : undefined;
  const ktas = i.trueAirspeedKt;
  if (!((lo !== undefined && ktas < lo) || (hi !== undefined && ktas > hi))) return undefined;
  const keys = corners[0]?.table.grids.get('fuel_flow')?.keys.find((k) => k.name === 'true_airspeed')?.values ?? [];
  return outOfChart(figureOf(corners), 'true_airspeed', ktas, [lo ?? keys[0] ?? NaN, hi ?? keys.at(-1) ?? NaN]);
}

/**
 * Fuel flow at a KTAS: reads `fuel_flow` at (KTAS, GW), rounding point `b4-3.fuel_flow` (lb/h, standard day), then
 * applies the KTAS row's temperature factor (`fuel_flow_factor`, a correction, not a rounding point). A KTAS outside
 * the Vmin-Vmax envelope at the GW, corrected to the deviation, is OutOfChart on `true_airspeed` with the envelope as
 * its range, read first and extrapolated or not (`envelopeRefusal`); a blank cell (below Vmin or beyond MIL thrust inside the printed
 * columns) is the reader's OutOfChart on `true_airspeed` (Review Focus 2).
 */
export function cruiseAtSpeed(
  ctx: Ctx,
  idx: CruiseIndex,
  i: CruiseInputs & { readonly trueAirspeedKt: number },
): { fuelFlowLbPerHr: Read<number>; extrapolated: boolean } {
  const corners = cornersOf(idx, i);
  if (!corners.ok) return { fuelFlowLbPerHr: corners, extrapolated: false };
  const outside = envelopeRefusal(corners.value, i);
  if (outside !== undefined) return { fuelFlowLbPerHr: outside, extrapolated: false };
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
