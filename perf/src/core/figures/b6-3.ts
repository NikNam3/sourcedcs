/**
 * Figure B6-3, Descent With Inoperative Engine (windmilling or locked rotor, no wind, DI 0): the descent airspeed and
 * the initial altitude give the time (upper panel) and the distance (lower panel) to sea level, for GW 20,000 lb
 * (solid, `<out>.gw20`) and 26,000 lb (dashed, `<out>.gw26`). Between the two the gross weight interpolates linearly
 * (ruling Q20); the drag index note is a correction. The chart's altitude is in 1000 ft.
 */
import { STEPS } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { panel } from '../data/panel.ts';
import type { FigureFile } from '../data/types.ts';
import { curveFamily } from '../read/curve-family.ts';
import { ok, outOfChart } from '../result.ts';
import type { Read } from '../result.ts';

export interface EngineOutInputs {
  /** The descent airspeed. */
  kias: number;
  /** The initial altitude; the descent is to sea level. */
  altitudeFt: number;
  grossWeightLb: number;
  dragIndex: number;
}

const FT_PER_CHART_UNIT = 1000;
const LB_PER_CHART_UNIT = 1000;
/** The two drawn gross weights (1000 lb): the solid and the dashed curves. */
const GW_LIGHT = 20;
const GW_HEAVY = 26;
/** "REDUCE TIME AND DISTANCE 1% FOR EACH 10-UNIT INCREASE IN DRAG INDEX." */
const REDUCTION_PER_DRAG_INDEX = 0.01 / 10;
/**
 * The drag index range the note is used over. The chart draws DI 0 only; 400 is the highest drag index every other
 * descent chart (B6-1, B6-2) draws.
 */
const DRAG_INDEX_RANGE: [number, number] = [0, 400];

/**
 * One output's value at the inputs: the solid curves alone at GW 20, the dashed alone at GW 26, else both, linear in
 * gross weight between them. Marks each panel it read after its read. The readers' OutOfChart: `altitude` (1000 ft)
 * outside 5 to 50, `airspeed` (KIAS) outside the curves' drawn range.
 */
function readOutput(ctx: Ctx, fig: FigureFile, out: 'time' | 'range', i: EngineOutInputs, gw: number): Read<number> {
  const altitude = i.altitudeFt / FT_PER_CHART_UNIT;
  const at = (weight: number): Read<number> => {
    const p = panel(fig, `${out}.gw${String(weight)}`, 'curve_family');
    const read = curveFamily(p, fig.id, i.kias, altitude);
    if (read.ok) {
      ctx.mark({
        kind: 'curve_family',
        figure: fig.id,
        panel: p.id,
        input: i.kias,
        param: altitude,
        output: read.value,
      });
    }
    return read;
  };
  if (gw === GW_LIGHT) return at(GW_LIGHT);
  if (gw === GW_HEAVY) return at(GW_HEAVY);
  const light = at(GW_LIGHT);
  if (!light.ok) return light;
  const heavy = at(GW_HEAVY);
  if (!heavy.ok) return heavy;
  return ok(light.value + ((gw - GW_LIGHT) / (GW_HEAVY - GW_LIGHT)) * (heavy.value - light.value));
}

/**
 * The time (`b6-3.time`, STEPS.timeMin), then the distance (`b6-3.distance`, STEPS.distanceNm) to sea level. Each is
 * reduced 1 % per 10 drag index after its rounding point (a printed correction, not a rounding point).
 *
 * Out of chart: a gross weight outside 20,000 to 26,000 lb is `gross_weight`, drawn range [20, 26] (1000 lb), and a
 * drag index outside 0 to 400 `drag_index`, both before any read; then the readers' `altitude` and `airspeed`. An
 * output out of chart stops only itself.
 */
export function engineOutDescent(
  ctx: Ctx,
  fig: FigureFile,
  i: EngineOutInputs,
): { timeMin: Read<number>; distanceNm: Read<number> } {
  const gw = i.grossWeightLb / LB_PER_CHART_UNIT;
  if (!(gw >= GW_LIGHT && gw <= GW_HEAVY)) {
    const refused = outOfChart(fig.id, 'gross_weight', gw, [GW_LIGHT, GW_HEAVY]);
    return { timeMin: refused, distanceNm: refused };
  }
  if (!(i.dragIndex >= DRAG_INDEX_RANGE[0] && i.dragIndex <= DRAG_INDEX_RANGE[1])) {
    const refused = outOfChart(fig.id, 'drag_index', i.dragIndex, DRAG_INDEX_RANGE);
    return { timeMin: refused, distanceNm: refused };
  }
  const factor = 1 - REDUCTION_PER_DRAG_INDEX * i.dragIndex;
  const output = (out: 'time' | 'range', id: string, step: number): Read<number> => {
    const read = readOutput(ctx, fig, out, i, gw);
    return read.ok ? ok(ctx.read(id, read.value, step) * factor) : read;
  };
  return {
    timeMin: output('time', 'b6-3.time', STEPS.timeMin),
    distanceNm: output('range', 'b6-3.distance', STEPS.distanceNm),
  };
}
