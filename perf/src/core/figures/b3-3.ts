/**
 * Figure B3-3, Cruise Ceilings and Optimum Cruise Altitude: gross weight and drag index give the optimum cruise
 * altitude (upper panel, `optimum`) and the MIL cruise ceiling at 300 FPM (lower panel, `ceiling`), each a family of
 * drag index curves over gross weight; the printed OPTIMUM CRUISE table (`mach`, a grid keyed by drag index) gives
 * the Mach. The chart reads in 1000 ft; every altitude rounding point is in ft.
 */
import { STEPS } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { panel } from '../data/panel.ts';
import type { FigureFile } from '../data/types.ts';
import { curveFamily } from '../read/curve-family.ts';
import { gridRead } from '../read/grid.ts';
import { ok } from '../result.ts';
import type { Read } from '../result.ts';

export interface CruiseCeilingInputs {
  grossWeightLb: number;
  dragIndex: number;
}

export interface CruiseCeilingOutputs {
  optimumAltitudeFt: Read<number>;
  cruiseCeilingFt: Read<number>;
  serviceCeilingFt: Read<number>;
  optimumMach: Read<number>;
}

/** "FOR MIL SERVICE CEILING (100 FPM) INCREASE ALTITUDE 650 FEET." */
const SERVICE_CEILING_ABOVE_CRUISE_FT = 650;
const LB_PER_CHART_UNIT = 1000;
const FT_PER_CHART_UNIT = 1000;

/**
 * Reads `b3-3.optimum` and `b3-3.ceiling` (ft, STEPS.altitudeFt), then `b3-3.mach` (STEPS.machNumber); each output
 * reads on its own, so one out of chart does not stop the others. The service ceiling is the cruise ceiling + 650 ft,
 * a printed correction and not a rounding point; it is the ceiling's OutOfChart when that is out of chart. The ±20 °C
 * temperature note ("effects are negligible") needs no input.
 *
 * The drag index interpolates between the drawn curves: on the optimum panel 0 and 50 are one curve, and the DI 100
 * curve lies below 150 and 200 as printed (ruling Q4); the ceiling panel draws no 50 or 150 curve, so they read
 * between 0 and 100, 100 and 200 (ruling Q14). The Mach reads the table at the drag index, linear between printed
 * columns, whatever the gross weight.
 *
 * Out of chart, from the readers: a drag index outside 0 to 400 is `drag_index` in every output; a gross weight
 * outside the curves it needs is `gross_weight` (1000 lb) with their common drawn range.
 *
 * Marks each panel it reads after its read (TOLD 1.8): the optimum curves, the ceiling curves, the Mach grid cell.
 */
export function cruiseCeilings(ctx: Ctx, fig: FigureFile, i: CruiseCeilingInputs): CruiseCeilingOutputs {
  const gw = i.grossWeightLb / LB_PER_CHART_UNIT;
  const altitude = (id: string, panelId: string): Read<number> => {
    const p = panel(fig, panelId, 'curve_family');
    const chart = curveFamily(p, fig.id, gw, i.dragIndex);
    if (!chart.ok) return chart;
    ctx.mark({ kind: 'curve_family', figure: fig.id, panel: p.id, input: gw, param: i.dragIndex, output: chart.value });
    return ok(ctx.read(id, chart.value * FT_PER_CHART_UNIT, STEPS.altitudeFt));
  };
  const optimumAltitudeFt = altitude('b3-3.optimum', 'optimum');
  const cruiseCeilingFt = altitude('b3-3.ceiling', 'ceiling');
  const serviceCeilingFt = cruiseCeilingFt.ok
    ? ok(cruiseCeilingFt.value + SERVICE_CEILING_ABOVE_CRUISE_FT)
    : cruiseCeilingFt;

  const grid = panel(fig, 'mach', 'grid');
  const at = { drag_index: i.dragIndex };
  const mach = gridRead(grid, fig.id, at);
  if (!mach.ok) return { optimumAltitudeFt, cruiseCeilingFt, serviceCeilingFt, optimumMach: mach };
  ctx.mark({ kind: 'grid', figure: fig.id, panel: grid.id, at, extrapolated: mach.value.extrapolated });
  const optimumMach = ok(ctx.read('b3-3.mach', mach.value.value, STEPS.machNumber));
  return { optimumAltitudeFt, cruiseCeilingFt, serviceCeilingFt, optimumMach };
}
