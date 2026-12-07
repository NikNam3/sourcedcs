/**
 * Figure B4-1, Optimum Cruise: gross weight and drag index give the optimum cruise altitude (upper panel,
 * `altitude`) and the specific range there (lower panel, `specific_range`), each a family of drag index curves over
 * gross weight; the Mach label drawn at each specific range curve's end (`mach`, a grid keyed by drag index, ruling
 * Q16) gives the optimum cruise Mach. The chart reads altitude in 1000 ft; the altitude rounding point is in ft.
 */
import { STEPS } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { panel } from '../data/panel.ts';
import type { FigureFile } from '../data/types.ts';
import { curveFamily } from '../read/curve-family.ts';
import { gridRead } from '../read/grid.ts';
import { ok } from '../result.ts';
import type { Read } from '../result.ts';

export interface OptimumCruiseInputs {
  grossWeightLb: number;
  dragIndex: number;
}

export interface OptimumCruiseOutputs {
  optimumAltitudeFt: Read<number>;
  specificRangeNmPerLb: Read<number>;
  optimumMach: Read<number>;
}

const LB_PER_CHART_UNIT = 1000;
const FT_PER_CHART_UNIT = 1000;

/**
 * Reads `b4-1.altitude` (ft, STEPS.altitudeFt), `b4-1.specific_range` (nm/lb, STEPS.specificRangeNmPerLb), then
 * `b4-1.mach` (STEPS.machNumber); each output reads on its own, so one out of chart does not stop the others. The
 * ±20 °C note ("effects are negligible") needs no input.
 *
 * The drag index interpolates between the drawn curves: on the altitude panel 0 and 50 are one curve, and the DI 100
 * curve lies below 150 and 200 at the heavier weights as printed (ruling Q4). The Mach reads the labels at the drag
 * index, linear between drawn lines, whatever the gross weight.
 *
 * Out of chart, from the readers: a drag index outside 0 to 400 is `drag_index` in every output; a gross weight
 * outside the curves it needs is `gross_weight` (1000 lb) with their common drawn range.
 *
 * Marks each panel it reads after its read (TOLD 1.8): the altitude curves, the specific range curves, the Mach
 * grid cell.
 */
export function optimumCruise(ctx: Ctx, fig: FigureFile, i: OptimumCruiseInputs): OptimumCruiseOutputs {
  const gw = i.grossWeightLb / LB_PER_CHART_UNIT;
  const curves = (id: string, panelId: string, scale: number, step: number): Read<number> => {
    const p = panel(fig, panelId, 'curve_family');
    const chart = curveFamily(p, fig.id, gw, i.dragIndex);
    if (!chart.ok) return chart;
    ctx.mark({ kind: 'curve_family', figure: fig.id, panel: p.id, input: gw, param: i.dragIndex, output: chart.value });
    return ok(ctx.read(id, chart.value * scale, step));
  };
  const optimumAltitudeFt = curves('b4-1.altitude', 'altitude', FT_PER_CHART_UNIT, STEPS.altitudeFt);
  const specificRangeNmPerLb = curves('b4-1.specific_range', 'specific_range', 1, STEPS.specificRangeNmPerLb);

  const grid = panel(fig, 'mach', 'grid');
  const at = { drag_index: i.dragIndex };
  const mach = gridRead(grid, fig.id, at);
  if (!mach.ok) return { optimumAltitudeFt, specificRangeNmPerLb, optimumMach: mach };
  ctx.mark({ kind: 'grid', figure: fig.id, panel: grid.id, at, extrapolated: mach.value.extrapolated });
  const optimumMach = ok(ctx.read('b4-1.mach', mach.value.value, STEPS.machNumber));
  return { optimumAltitudeFt, specificRangeNmPerLb, optimumMach };
}
