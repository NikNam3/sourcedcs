/**
 * The climb charts (B3-4 MIL, B3-5 MAX AB): sheet 1 fuel consumed, sheet 2 distance and time, each with the climb
 * schedule printed beside it. The pilot enters the top panel with the initial gross weight, goes across to the solid
 * altitude line (or, climbing to the ceiling, the dashed ceiling line of the drag index), drops a line with no printed
 * scale (`carry`, page points) to the drag index curves of each output, then goes along the temperature deviation guide
 * lines from the AIR TEMP BASELINE. The top panel's altitude is in 1000 ft (Q2), SL being the top frame's left edge,
 * not a drawn line (ruling Q15).
 */
import { STEPS } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { panel } from '../data/panel.ts';
import type { CurveFamily, FigureFile, GuidelinePanel } from '../data/types.ts';
import { guidelineMark } from '../path/mark.ts';
import { curveFamily } from '../read/curve-family.ts';
import { gridRead } from '../read/grid.ts';
import { guidelinePanel } from '../read/guideline-panel.ts';
import { clampWithin, edgeTolerance, interp } from '../read/interp.ts';
import { ok, outOfChart } from '../result.ts';
import type { Read } from '../result.ts';

export interface ClimbInputs {
  grossWeightLb: number;
  /** The altitude climbed to; ignored when `toCeiling`. */
  altitudeFt: number;
  dragIndex: number;
  /** > 0 warmer than standard (AIR TEMP INC lines), < 0 colder (DEC lines). */
  tempDeviationC: number;
  /** Climb to the ceiling of the drag index: the dashed lines (B3-4 cruise ceiling, B3-5 combat ceiling). */
  toCeiling: boolean;
}

const LB_PER_CHART_UNIT = 1000;
const FT_PER_CHART_UNIT = 1000;
/** How far apart (page points) the drag index curves' first points may be and still count as one origin. */
const ORIGIN_TOL_PT = 0.5;

/** Where the top panel leaves the carried line: on a drawn line, or a fraction of the way from SL to the lowest one. */
type TopRead =
  | { readonly kind: 'line'; readonly carry: number }
  | { readonly kind: 'belowLowest'; readonly fraction: number; readonly lowestCarry: number };

/** The top panel the path crossed and the param it read there (the altitude in 1000 ft, or the drag index). */
interface Top {
  readonly read: TopRead;
  readonly panel: string;
  readonly param: number;
}

/** Bisection steps for the ceiling altitude: the bracket (at most 50,000 ft) shrinks below 1e-9 ft. */
const CEILING_BISECTIONS = 60;

/**
 * The altitude (1000 ft) where the drag index's dashed ceiling line crosses the solid altitude lines at the GW
 * (supervisor ruling on review I2): the ceiling panel's carry at (GW, DI), found on the altitude lines by bisection
 * between the lowest line and `highest` (the highest line that reaches the GW). Undefined when the ceiling lies above
 * every such line, or where the ceiling line is not drawn at the GW (B3-5 sheet 1's DI 0 and 50 lines leave the
 * frame's top edge, above the altitude lines, before the heaviest weights). A ceiling below the lowest line ends the
 * climb at that line. A drag index outside the ceiling lines is the reader's OutOfChart on `drag_index`.
 */
function ceilingAltitude(fig: FigureFile, lines: CurveFamily, gw: number, dragIndex: number, highest: number) {
  const ceiling = panel(fig, 'ceiling', 'curve_family');
  const at = curveFamily(ceiling, fig.id, gw, dragIndex);
  if (!at.ok) return at.error.input === ceiling.input.name ? ok(undefined) : at;
  const carryAt = (altitude: number): number => {
    const c = curveFamily(lines, fig.id, gw, altitude);
    if (!c.ok) throw new Error(`${fig.id}: altitude ${String(altitude)} has no carry at ${String(gw)}`);
    return c.value;
  };
  let lo = lines.curves[0]?.param ?? NaN;
  let hi = highest;
  if (!(at.value < carryAt(hi))) return ok(undefined);
  if (!(at.value > carryAt(lo))) return ok(lo);
  for (let n = 0; n < CEILING_BISECTIONS; n++) {
    const mid = (lo + hi) / 2;
    if (carryAt(mid) < at.value) lo = mid;
    else hi = mid;
  }
  return ok((lo + hi) / 2);
}

/**
 * The top panel read. With `toCeiling` the dashed `ceiling` lines at the drag index, and `altitudeFt` is not read.
 * Otherwise the solid `altitude` lines; below the lowest drawn line the carry lies between SL (the drag index curves'
 * origin) and that line, linear in altitude (ruling Q15). A typed altitude above the drag index's ceiling at the GW
 * (`ceilingAltitude`; B3-4 the cruise ceiling, B3-5 the combat ceiling) or above every line that reaches the GW is
 * OutOfChart on `altitude`, drawn range [0, the lower of the two] (review I2, Review Focus 5), never the reader's
 * `gross_weight`; a gross weight no line reaches is the reader's OutOfChart on `gross_weight`.
 */
function readTop(fig: FigureFile, i: ClimbInputs): Read<Top> {
  const gw = i.grossWeightLb / LB_PER_CHART_UNIT;
  if (i.toCeiling) {
    const ceiling = panel(fig, 'ceiling', 'curve_family');
    const carry = curveFamily(ceiling, fig.id, gw, i.dragIndex);
    if (!carry.ok) return carry;
    return ok({ read: { kind: 'line', carry: carry.value }, panel: ceiling.id, param: i.dragIndex });
  }
  const lines = panel(fig, 'altitude', 'curve_family');
  const altitude = i.altitudeFt / FT_PER_CHART_UNIT;
  const lowest = lines.curves[0];
  if (lowest === undefined) throw new Error(`${fig.id} panel "altitude" has no curves`);
  const atLowest = curveFamily(lines, fig.id, gw, lowest.param);
  if (!atLowest.ok) return atLowest;
  const highest = [...lines.curves].reverse().find((c) => curveFamily(lines, fig.id, gw, c.param).ok)?.param;
  const ceiling = ceilingAltitude(fig, lines, gw, i.dragIndex, highest ?? lowest.param);
  if (!ceiling.ok) return ceiling;
  const top = ceiling.value ?? highest ?? lowest.param;
  const refuse = outOfChart(fig.id, lines.param.name, altitude, [0, top]);
  if (!(altitude >= 0 && altitude <= top)) return refuse;
  if (altitude < lowest.param) {
    const read: TopRead = { kind: 'belowLowest', fraction: altitude / lowest.param, lowestCarry: atLowest.value };
    return ok({ read, panel: lines.id, param: altitude });
  }
  const carry = curveFamily(lines, fig.id, gw, altitude);
  return carry.ok ? ok({ read: { kind: 'line', carry: carry.value }, panel: lines.id, param: altitude }) : refuse;
}

/** The drag index curves' common first input (SL on the top panel); curves that do not share one are a data defect. */
function origin(lower: CurveFamily, figure: string): number {
  const starts = lower.curves.map((c) => c.points[0]?.[0] ?? NaN);
  const first = starts[0];
  if (first === undefined || starts.some((s) => !(Math.abs(s - first) <= ORIGIN_TOL_PT))) {
    throw new Error(`${figure} panel "${lower.id}": the drag index curves do not start at one origin`);
  }
  return first;
}

/**
 * Where the drag index curve's output enters the guide lines at the baseline. The curves and the guide lines start at
 * one frame edge (output 0, ruling R-T6-2), but each is extracted on its own, so near SL the curve's value can lie a
 * hair below the family's lowest line (B3-4 sheet 2's distance curves start at 0.1989 nm, its lowest INC line at
 * 0.1991 nm). An entry within the edge tolerance (EDGE_TOLERANCE of the family's baseline outputs) below the lowest
 * line enters on it: up, the safe way (more fuel, time and distance). Above the top line the entry stays, and the
 * reader refuses it (review M2: entering on the top line would read low).
 * The descent charts (B6-1, B6-2) enter their guide lines the same way.
 */
export function entryOf(temp: GuidelinePanel, family: string, value: number): number {
  const lines = temp.families[family] ?? [];
  const atBaseline = lines.flatMap((line) => {
    const first = line[0]?.[0];
    const last = line[line.length - 1]?.[0];
    if (first === undefined || last === undefined) return [];
    const v = interp(line, Math.min(Math.max(temp.baseline, first), last));
    return v === undefined ? [] : [v];
  });
  if (atBaseline.length === 0) return value;
  const range: [number, number] = [Math.min(...atBaseline), Math.max(...atBaseline)];
  return value < range[0] ? (clampWithin(range, value, edgeTolerance(range)) ?? value) : value;
}

/**
 * One output: the drag index curves `<out>.di`, then the temperature guide lines `<out>.temp`, each read through
 * `ctx.read` at `<ids>.di` and `<ids>.temp` in the output's step. A deviation of 0 skips the guide lines but still reads
 * `<ids>.temp`. A carried position the drag index curve does not draw is OutOfChart on the pilot input that put it
 * there: `altitude` (or `gross_weight` with `toCeiling`), with no drawn range. The guide lines take the curve's value
 * as entered by `entryOf`. A deviation beyond the guide lines is
 * OutOfChart on `temperature_deviation`, signed as typed; an entry outside the guide lines at the baseline is the
 * reader's OutOfChart on the output (sheet 1: fuel above the 1800 lb line on B3-4).
 */
function readOutput(
  ctx: Ctx,
  fig: FigureFile,
  top: Top,
  out: 'fuel' | 'distance' | 'time',
  ids: string,
  step: number,
  i: ClimbInputs,
  gw: number,
): Read<number> {
  const lower = panel(fig, `${out}.di`, 'curve_family');
  const sl = origin(lower, fig.id);
  const carry = top.read.kind === 'line' ? top.read.carry : sl + top.read.fraction * (top.read.lowestCarry - sl);
  ctx.mark({ kind: 'curve_family', figure: fig.id, panel: top.panel, input: gw, param: top.param, output: carry });
  const read = curveFamily(lower, fig.id, carry, i.dragIndex);
  if (!read.ok) {
    if (read.error.input !== lower.input.name) return read;
    return i.toCeiling
      ? outOfChart(fig.id, 'gross_weight', gw, null)
      : outOfChart(fig.id, 'altitude', i.altitudeFt / FT_PER_CHART_UNIT, null);
  }
  ctx.mark({
    kind: 'curve_family',
    figure: fig.id,
    panel: lower.id,
    input: carry,
    param: i.dragIndex,
    output: read.value,
  });
  let value = ctx.read(`${ids}.di`, read.value, step);

  const dev = i.tempDeviationC;
  if (dev !== 0) {
    const temp = panel(fig, `${out}.temp`, 'guideline_panel');
    const family = dev > 0 ? 'inc' : 'dec';
    const entry = entryOf(temp, family, value);
    const moved = guidelinePanel(temp, fig.id, family, entry, Math.abs(dev));
    if (!moved.ok) {
      if (moved.error.input !== temp.input.name) return moved;
      const range = moved.error.drawnRange;
      return outOfChart(fig.id, temp.input.name, dev, range === null || dev > 0 ? range : [-range[1], -range[0]]);
    }
    ctx.mark(guidelineMark(fig.id, temp, family, entry, Math.abs(dev), moved.value));
    value = moved.value;
  }
  return ok(ctx.read(`${ids}.temp`, value, step));
}

/**
 * Sheet 1: the fuel consumed in lb. Rounding points `<prefix>.di` and `<prefix>.temp` (STEPS.fuelLb). The first panel
 * out of chart stops the read. Marks the top panel, the drag index curves and the guide lines it read, in order.
 */
export function climbFuel(ctx: Ctx, fig: FigureFile, prefix: string, i: ClimbInputs): { fuelLb: Read<number> } {
  const top = readTop(fig, i);
  if (!top.ok) return { fuelLb: top };
  const gw = i.grossWeightLb / LB_PER_CHART_UNIT;
  return { fuelLb: readOutput(ctx, fig, top.value, 'fuel', prefix, STEPS.fuelLb, i, gw) };
}

/**
 * Sheet 2: the time in min (`time.di`, `time.temp`), then the distance in nm (`distance.di`, `distance.temp`), both
 * from the one top panel read. Rounding points `<prefix>.time.di`, `<prefix>.time.temp` (STEPS.timeMin), then
 * `<prefix>.distance.di`, `<prefix>.distance.temp` (STEPS.distanceNm). An output out of chart stops only itself; the
 * top panel out of chart stops both. Each output's path marks the top panel, so it is marked twice.
 */
export function climbTimeDistance(
  ctx: Ctx,
  fig: FigureFile,
  prefix: string,
  i: ClimbInputs,
): { timeMin: Read<number>; distanceNm: Read<number> } {
  const top = readTop(fig, i);
  if (!top.ok) return { timeMin: top, distanceNm: top };
  const gw = i.grossWeightLb / LB_PER_CHART_UNIT;
  return {
    timeMin: readOutput(ctx, fig, top.value, 'time', `${prefix}.time`, STEPS.timeMin, i, gw),
    distanceNm: readOutput(ctx, fig, top.value, 'distance', `${prefix}.distance`, STEPS.distanceNm, i, gw),
  };
}

/**
 * The climb schedule at the drag index, from the declared grids `schedule.airspeed` (KIAS) and `schedule.mach`,
 * interpolated between the printed drag indexes (ruling Q5). Rounding points `<prefix>.kias` (STEPS.speedKt) and
 * `<prefix>.mach` (STEPS.machNumber); a drag index outside the table is the reader's OutOfChart on `drag_index`. Marks
 * each grid it read.
 */
export function climbSchedule(
  ctx: Ctx,
  fig: FigureFile,
  prefix: string,
  i: { dragIndex: number },
): { kias: Read<number>; mach: Read<number> } {
  const at = { drag_index: i.dragIndex };
  const read = (id: string, name: string, step: number): Read<number> => {
    const grid = panel(fig, id, 'grid');
    const value = gridRead(grid, fig.id, at);
    if (!value.ok) return value;
    ctx.mark({ kind: 'grid', figure: fig.id, panel: grid.id, at, extrapolated: value.value.extrapolated });
    return ok(ctx.read(`${prefix}.${name}`, value.value.value, step));
  };
  return {
    kias: read('schedule.airspeed', 'kias', STEPS.speedKt),
    mach: read('schedule.mach', 'mach', STEPS.machNumber),
  };
}
