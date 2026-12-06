/**
 * Figure B4-5, Best Cruise Altitude for Short Range Mission: from sea level, a MIL climb to the best altitude, cruise
 * and an idle descent, for a start-climb gross weight and a total mission range up to 250 nm. Sheet 1 ends in a
 * penetration descent, sheet 2 in a maximum range descent. Each sheet is one printed table (ruling Q12 of
 * docs/wip/TOLD-STEP2-P1.md): the best altitude keyed by GW and range, and the fuel consumed and the descent range
 * keyed by GW, range and drag index.
 */
import { STEPS } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { panel } from '../data/panel.ts';
import type { FigureFile } from '../data/types.ts';
import { gridRead } from '../read/grid.ts';
import { ok, outOfChart } from '../result.ts';
import type { Read } from '../result.ts';

const LB_PER_CHART_UNIT = 1000;

export interface ShortRangeInputs {
  readonly grossWeightLb: number;
  readonly rangeNm: number;
  readonly dragIndex: number;
}

export interface ShortRangeOutputs {
  readonly bestAltitudeFt: Read<number>;
  readonly fuelLb: Read<number>;
  readonly descentRangeNm: Read<number>;
}

/**
 * Reads `<prefix>.altitude` (ft), `<prefix>.fuel` (lb) and `<prefix>.descent` (nm), in that order, each its grid at
 * the inputs (multilinear), marked after its read. Every input outside its printed keys is OutOfChart on that key
 * (`gross_weight` in 1000 lb [20, 40], `total_range` nm [50, 250]). A drag index outside the printed columns
 * ([0, 250]) is OutOfChart on `drag_index` for all three outputs, the best altitude included, and no id is read: the
 * table prints the altitude only for the drag indexes it covers.
 */
export function shortRange(ctx: Ctx, fig: FigureFile, prefix: string, i: ShortRangeInputs): ShortRangeOutputs {
  const fuel = panel(fig, 'fuel', 'grid');
  const di = fuel.keys.find((key) => key.name === 'drag_index');
  if (di === undefined) throw new Error(`${fig.id} grid fuel has no drag_index key`);
  const first = di.values[0];
  const last = di.values[di.values.length - 1] ?? first;
  if (!(i.dragIndex >= first && i.dragIndex <= last)) {
    const read = outOfChart(fig.id, 'drag_index', i.dragIndex, [first, last]);
    return { bestAltitudeFt: read, fuelLb: read, descentRangeNm: read };
  }

  const gw = i.grossWeightLb / LB_PER_CHART_UNIT;
  const read = (grid: string, id: string, step: number): Read<number> => {
    const g = panel(fig, grid, 'grid');
    const at: Record<string, number> = { gross_weight: gw, total_range: i.rangeNm };
    if (g.keys.some((key) => key.name === 'drag_index')) at.drag_index = i.dragIndex;
    const value = gridRead(g, fig.id, at);
    if (!value.ok) return value;
    ctx.mark({ kind: 'grid', figure: fig.id, panel: g.id, at, extrapolated: value.value.extrapolated });
    return ok(ctx.read(id, value.value.value, step));
  };
  return {
    bestAltitudeFt: read('best_altitude', `${prefix}.altitude`, STEPS.altitudeFt),
    fuelLb: read('fuel', `${prefix}.fuel`, STEPS.fuelLb),
    descentRangeNm: read('descent_range', `${prefix}.descent`, STEPS.distanceNm),
  };
}
