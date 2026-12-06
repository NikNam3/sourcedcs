/**
 * The climbout charts (B3-1 MIL, B3-2 MAX AB sheets 1 and 2): fuel, time and distance from brake release to climb
 * airspeed. Each chart turns a corner: the temperature enters the pressure altitude lines (`temp`), which give a page
 * position carried down with no printed scale (the unscaled `carry` axis, page points) into the GW curves of each
 * output panel (`fuel_gw`, `time_gw`, `distance_gw`); their reading crosses to the drag index panel's baseline and
 * moves along its guide lines (`fuel_di`, `time_di`, `distance_di`, family `di`) to the drag index.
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

export interface ClimboutInputs {
  tempC: number;
  altitudeFt: number;
  grossWeightLb: number;
  dragIndex: number;
}

export interface ClimboutOutputs {
  fuelLb: Read<number>;
  timeMin: Read<number>;
  distanceNm: Read<number>;
}

const LB_PER_CHART_UNIT = 1000;

/** An output panel pair: its panel and id name, pilot units per chart unit and rounding step. */
interface Output {
  readonly name: string;
  readonly perChartUnit: number;
  readonly step: number;
}

/** "FUEL CONSUMED — 100 POUNDS": the fuel panels read hundreds of pounds. */
const FUEL: Output = { name: 'fuel', perChartUnit: 100, step: STEPS.fuelLb };
const TIME: Output = { name: 'time', perChartUnit: 1, step: STEPS.timeMin };
const DISTANCE: Output = { name: 'distance', perChartUnit: 1, step: STEPS.distanceNm };

/**
 * Fuel in lb, time in min and distance in nm read off one climbout chart.
 *
 * Rounding points, in read order: `<p>.fuel.gw`, `<p>.fuel.di`, `<p>.time.gw`, `<p>.time.di`, `<p>.distance.gw`,
 * `<p>.distance.di`, where `<p>` is `prefix` (`b3-1`, `b3-2.sh1`, `b3-2.sh2`); each in the output's pilot unit
 * (STEPS.fuelLb, timeMin, distanceNm). The carried position between the altitude lines and the GW curves has no
 * printed scale and is never read through `ctx.read`: a pilot carries the line, not a number. Drag index 0 is the
 * baseline: the guideline panel returns its entry, and the id is still read.
 *
 * Out of chart: a temperature or pressure altitude the altitude lines do not draw stops every output, with the
 * reader's OutOfChart (`temperature`, `pressure_altitude` in ft). Each output then reads on its own: a gross weight
 * outside the GW curves is the reader's `gross_weight` (1000 lb), a drag index outside the guide lines its
 * `drag_index`, and a GW reading outside the guide lines at the baseline its output (in chart units). A carried
 * position a GW curve it needs does not draw (the heavy curves end inside the panel: hot, high and heavy, ruling
 * Q13) names the temperature, never the carried axis, with no drawn range, since no one temperature range holds for
 * every altitude and weight.
 *
 * Marks each panel it reads after its read, in order (TOLD 1.8): the altitude lines once, then per output its GW
 * curves and its guide lines. A panel out of chart is not marked, nor any later panel of that output.
 */
export function climbout(ctx: Ctx, fig: FigureFile, prefix: string, i: ClimboutInputs): ClimboutOutputs {
  const temp = panel(fig, 'temp', 'curve_family');
  const carried = curveFamily(temp, fig.id, i.tempC, i.altitudeFt);
  if (!carried.ok) return { fuelLb: carried, timeMin: carried, distanceNm: carried };
  ctx.mark({
    kind: 'curve_family',
    figure: fig.id,
    panel: temp.id,
    input: i.tempC,
    param: i.altitudeFt,
    output: carried.value,
  });

  const grossWeight = i.grossWeightLb / LB_PER_CHART_UNIT;
  const read = (out: Output): Read<number> => {
    const gw = panel(fig, `${out.name}_gw`, 'curve_family');
    const atBaseline = curveFamily(gw, fig.id, carried.value, grossWeight);
    if (!atBaseline.ok) {
      return atBaseline.error.input === gw.input.name ? outOfChart(fig.id, temp.input.name, i.tempC, null) : atBaseline;
    }
    ctx.mark({
      kind: 'curve_family',
      figure: fig.id,
      panel: gw.id,
      input: carried.value,
      param: grossWeight,
      output: atBaseline.value,
    });
    const entry = ctx.read(`${prefix}.${out.name}.gw`, atBaseline.value * out.perChartUnit, out.step);

    const di = panel(fig, `${out.name}_di`, 'guideline_panel');
    const chartEntry = entry / out.perChartUnit;
    const moved = guidelinePanel(di, fig.id, 'di', chartEntry, i.dragIndex);
    if (!moved.ok) return moved;
    ctx.mark(guidelineMark(fig.id, di, 'di', chartEntry, i.dragIndex, moved.value));
    return ok(ctx.read(`${prefix}.${out.name}.di`, moved.value * out.perChartUnit, out.step));
  };

  return { fuelLb: read(FUEL), timeMin: read(TIME), distanceNm: read(DISTANCE) };
}
