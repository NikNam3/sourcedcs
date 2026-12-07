/**
 * Figure B6-2, Penetration Descent (idle, speedbrakes open, cruise Mach to 300 KIAS then 300 KIAS): three rows, the
 * fuel consumed (lb), the distance (nm) and the time (min) to sea level. In each row the initial altitude and the drag
 * index give a value at the BASELINE, GW 28 (the left panel's curves, `<out>.di`), and the guide lines (`<out>.gw`)
 * move it to the initial gross weight (ruling Q19). Altitude and gross weight read in 1000 ft and 1000 lb.
 */
import { STEPS } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { panel } from '../data/panel.ts';
import type { FigureFile } from '../data/types.ts';
import { guidelineMark } from '../path/mark.ts';
import { curveFamily } from '../read/curve-family.ts';
import { guidelinePanel } from '../read/guideline-panel.ts';
import { ok, outOfChart } from '../result.ts';
import type { Read } from '../result.ts';

import type { DescentInputs } from './b6-1.ts';
import { entryOf } from './climb.ts';

const FT_PER_CHART_UNIT = 1000;
const LB_PER_CHART_UNIT = 1000;
/** The guide line family: one per row, every line rising with gross weight. */
const FAMILY = 'gw';

/**
 * One row, `out`: the drag index curves `<out>.di`, read at `b6-2.<out>.di`, then the guide lines `<out>.gw`, read at
 * `b6-2.<out>.gw`, both in the row's step. GW 28 is the baseline: the guide lines leave the value as read.
 *
 * Out of chart, from the readers: an altitude the curve does not draw is `altitude` (1000 ft; the curves start at
 * 0.5 to 2,000 ft, so lower altitudes are out of chart), a drag index outside 0 to 400 `drag_index`, a gross weight
 * the guide lines do not draw `gross_weight` (1000 lb). The value enters the guide lines as `entryOf` (climb.ts)
 * enters it; one further outside them at the baseline is OutOfChart on `altitude`, the pilot input that put it there,
 * with no drawn range. Marks the curves and the guide lines, each after its read.
 */
function readRow(
  ctx: Ctx,
  fig: FigureFile,
  out: 'fuel' | 'range' | 'time',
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
  const entry = ctx.read(`b6-2.${out}.di`, atBaseline.value, step);

  const guides = panel(fig, `${out}.gw`, 'guideline_panel');
  const entered = entryOf(guides, FAMILY, entry);
  const moved = guidelinePanel(guides, fig.id, FAMILY, entered, gw);
  if (!moved.ok) {
    return moved.error.input === guides.output.name ? outOfChart(fig.id, 'altitude', altitude, null) : moved;
  }
  ctx.mark(guidelineMark(fig.id, guides, FAMILY, entered, gw, moved.value));
  return ok(ctx.read(`b6-2.${out}.gw`, moved.value, step));
}

/**
 * The penetration descent from `altitudeFt` to sea level: fuel (`b6-2.fuel.di`, `b6-2.fuel.gw`, STEPS.fuelLb), then
 * range (`b6-2.range.di`, `b6-2.range.gw`, STEPS.distanceNm), then time (`b6-2.time.di`, `b6-2.time.gw`,
 * STEPS.timeMin). A row out of chart stops only itself.
 */
export function penetrationDescent(
  ctx: Ctx,
  fig: FigureFile,
  i: DescentInputs,
): { fuelLb: Read<number>; rangeNm: Read<number>; timeMin: Read<number> } {
  return {
    fuelLb: readRow(ctx, fig, 'fuel', STEPS.fuelLb, i),
    rangeNm: readRow(ctx, fig, 'range', STEPS.distanceNm, i),
    timeMin: readRow(ctx, fig, 'time', STEPS.timeMin, i),
  };
}
