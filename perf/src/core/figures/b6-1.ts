/**
 * Figure B6-1, Maximum Range Descent - IDLE: sheet 1 the range, sheet 2 the fuel and the time to sea level, each read
 * the same way (ruling Q18). The initial altitude and the drag index give a value at the BASELINE (the left panel's
 * curves, `<out>.di`); the gross weight and the drag index give a line with no printed scale (`carry`, page x) in the
 * GW block (`gw`); the guide lines (`<out>.gw`) move the value from the baseline to that line. Every GW block line
 * passes the baseline at GW 28. The descent speed is the printed table (`speed`, a grid keyed by drag index). Altitude
 * and gross weight read in 1000 ft and 1000 lb; sheet 2 prints fuel in 100 lb (ruling Q2).
 */
import { STEPS } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { panel } from '../data/panel.ts';
import type { FigureFile } from '../data/types.ts';
import { guidelineMark } from '../path/mark.ts';
import { curveFamily } from '../read/curve-family.ts';
import { gridRead } from '../read/grid.ts';
import { guidelinePanel } from '../read/guideline-panel.ts';
import { ok, outOfChart } from '../result.ts';
import type { Read } from '../result.ts';

import { entryOf } from './climb.ts';

export interface DescentInputs {
  /** The initial altitude; the descent is to sea level. */
  altitudeFt: number;
  dragIndex: number;
  grossWeightLb: number;
}

const FT_PER_CHART_UNIT = 1000;
const LB_PER_CHART_UNIT = 1000;
/** Sheet 2's fuel scale: "FUEL - 100 POUNDS". */
const FUEL_LB_PER_CHART_UNIT = 100;
/** The guide line family: one per panel, every line falling to the right. */
const FAMILY = 'all';

/**
 * One output, `out`, of the sheet: the altitude panel `<out>.di`, read at `<ids>.altitude`, then the GW block and the
 * guide lines `<out>.gw`, read at `<ids>.gw`, both in the output's pilot unit (`perUnit` per chart unit) and step.
 *
 * Out of chart, from the readers: an altitude the curves do not draw is `altitude` (1000 ft) and a drag index outside
 * 0 to 400 `drag_index`, from the altitude panel; a gross weight outside the GW block's 20 to 44 is `gross_weight`
 * (1000 lb). The value enters the guide lines as `entryOf` (climb.ts) enters it: within the edge tolerance beyond the
 * outermost line (the frame's zero edge, which the curves' origin misses by a fit's hair) it enters on that line. A
 * value further outside the guide lines at the baseline is OutOfChart on `altitude`, the pilot input that put it
 * there, with no drawn range. Marks the altitude curves, the GW block and the guide lines, each after its read.
 */
function readOutput(
  ctx: Ctx,
  fig: FigureFile,
  out: string,
  ids: string,
  perUnit: number,
  step: number,
  i: DescentInputs,
): Read<number> {
  const altitude = i.altitudeFt / FT_PER_CHART_UNIT;
  const gw = i.grossWeightLb / LB_PER_CHART_UNIT;

  const curves = panel(fig, `${out}.di`, 'curve_family');
  const atBaseline = curveFamily(curves, fig.id, altitude, i.dragIndex);
  if (!atBaseline.ok) return atBaseline;
  ctx.mark({
    kind: 'curve_family',
    figure: fig.id,
    panel: curves.id,
    input: altitude,
    param: i.dragIndex,
    output: atBaseline.value,
  });
  const entry = ctx.read(`${ids}.altitude`, atBaseline.value * perUnit, step) / perUnit;

  const block = panel(fig, 'gw', 'curve_family');
  const carry = curveFamily(block, fig.id, gw, i.dragIndex);
  if (!carry.ok) return carry;
  ctx.mark({
    kind: 'curve_family',
    figure: fig.id,
    panel: block.id,
    input: gw,
    param: i.dragIndex,
    output: carry.value,
  });

  const guides = panel(fig, `${out}.gw`, 'guideline_panel');
  const entered = entryOf(guides, FAMILY, entry);
  const moved = guidelinePanel(guides, fig.id, FAMILY, entered, carry.value);
  if (!moved.ok) {
    return moved.error.input === guides.output.name ? outOfChart(fig.id, 'altitude', altitude, null) : moved;
  }
  ctx.mark(guidelineMark(fig.id, guides, FAMILY, entered, carry.value, moved.value));
  return ok(ctx.read(`${ids}.gw`, moved.value * perUnit, step));
}

/** Sheet 1 (`B6-1.sh1`): the range in nm, rounding points `b6-1.sh1.altitude` and `b6-1.sh1.gw` (STEPS.distanceNm). */
export function maxRangeDescentRange(ctx: Ctx, fig: FigureFile, i: DescentInputs): { rangeNm: Read<number> } {
  return { rangeNm: readOutput(ctx, fig, 'range', 'b6-1.sh1', 1, STEPS.distanceNm, i) };
}

/**
 * Sheet 2 (`B6-1.sh2`): the fuel in lb (`b6-1.sh2.fuel.altitude`, `b6-1.sh2.fuel.gw`, STEPS.fuelLb; the chart prints
 * 100 lb), then the time in min (`b6-1.sh2.time.altitude`, `b6-1.sh2.time.gw`, STEPS.timeMin). An output out of
 * chart stops only itself.
 */
export function maxRangeDescentFuelTime(
  ctx: Ctx,
  fig: FigureFile,
  i: DescentInputs,
): { fuelLb: Read<number>; timeMin: Read<number> } {
  return {
    fuelLb: readOutput(ctx, fig, 'fuel', 'b6-1.sh2.fuel', FUEL_LB_PER_CHART_UNIT, STEPS.fuelLb, i),
    timeMin: readOutput(ctx, fig, 'time', 'b6-1.sh2.time', 1, STEPS.timeMin, i),
  };
}

/**
 * The descent speed off sheet 1 (`B6-1.sh1`), from the printed table (`speed`, ruling Q5), linear between the printed
 * drag indexes; rounding point `b6-1.sh1.kias` (STEPS.speedKt). A drag index outside 0 to 400 is the reader's
 * OutOfChart on `drag_index`. Marks the grid it read.
 */
export function maxRangeDescentSpeed(
  ctx: Ctx,
  fig: FigureFile,
  i: Pick<DescentInputs, 'dragIndex'>,
): { kias: Read<number> } {
  const grid = panel(fig, 'speed', 'grid');
  const at = { drag_index: i.dragIndex };
  const kias = gridRead(grid, fig.id, at);
  if (!kias.ok) return { kias };
  ctx.mark({ kind: 'grid', figure: fig.id, panel: grid.id, at, extrapolated: kias.value.extrapolated });
  return { kias: ok(ctx.read('b6-1.sh1.kias', kias.value.value, STEPS.speedKt)) };
}
