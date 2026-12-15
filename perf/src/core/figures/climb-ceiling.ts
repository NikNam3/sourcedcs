/**
 * The climb charts' dashed ceiling lines (B3-4 cruise ceiling, B3-5 combat ceiling) as `climb.ts` reads them (final
 * review m2, TOLD 2.4 "Climb lines"). A dashed line can stop up to one dash gap short of the top panel's frame: B3-5
 * sheet 1's DI 100 to 400 lines end at 47,770 to 47,950 lb and start at 20,080 to 20,220 lb, up to 2.8 pt from the
 * 20,000 and 48,000 lb frame lines. An end within one dash gap (`DASH_GAP_PT`) of the frame counts as reaching it: the
 * line goes on to the frame along its last direction. A line that reaches the frame's carry edge has left the panel
 * above the altitude lines (B3-5 sheet 1's DI 0 and 50 at the top right): past it the ceiling is above every drawn
 * line, no limit. A line that ends further inside is not read past its end.
 */
import { panel } from '../data/panel.ts';
import type { CurveFamily, FigureFile, Pt } from '../data/types.ts';
import { curveFamily } from '../read/curve-family.ts';
import { edgeTolerance, unionRange } from '../read/interp.ts';
import { ok, type Read } from '../result.ts';

/** One dash gap of the dashed ceiling lines in page points: the gaps measure 3.6 to 4.7 pt on B3-4 and B3-5. */
export const DASH_GAP_PT = 4.5;

/** Bisection steps for the ceiling altitude: the bracket (at most 50,000 ft) shrinks below 1e-9 ft. */
const CEILING_BISECTIONS = 60;

/** Where a ceiling line's end lies: on the gross weight frame, on the carry edge (off the panel), or inside. */
type End = 'weight' | 'carry' | 'inside';

/** The ceiling lines with each end that lies within one dash gap of the frame taken on to it. */
export interface CeilingLines {
  readonly family: CurveFamily;
  /** By drag index: the low and the high gross weight end. */
  readonly ends: ReadonlyMap<number, readonly [End, End]>;
}

interface Frame {
  readonly input: readonly [number, number];
  readonly output: readonly [number, number];
  /** Page points per chart unit along the input and the output. */
  readonly pt: readonly [number, number];
}

/** How far along `d` (chart units) from `x` the range's edge lies; Infinity when `d` does not move toward it. */
function toEdge(x: number, d: number, [lo, hi]: readonly [number, number]): number {
  return d > 0 ? (hi - x) / d : d < 0 ? (lo - x) / d : Infinity;
}

/**
 * A line end `end` (its neighbour `prev`): on the gross weight frame within the edge tolerance as is; else taken on
 * along `prev -> end` to the first frame edge it meets, when that lies within DASH_GAP_PT. `point` is the new end, kept
 * only when it moves the end outward along the input.
 */
function reach(end: Pt, prev: Pt, frame: Frame): { end: End; point?: Pt } {
  const tolerance = edgeTolerance(frame.input);
  if (frame.input.some((edge) => Math.abs(end[0] - edge) <= tolerance)) return { end: 'weight' };
  const d = [end[0] - prev[0], end[1] - prev[1]] as const;
  const atInput = toEdge(end[0], d[0], frame.input);
  const atOutput = toEdge(end[1], d[1], frame.output);
  const t = Math.max(0, Math.min(atInput, atOutput));
  if (!(t * Math.hypot(d[0] * frame.pt[0], d[1] * frame.pt[1]) <= DASH_GAP_PT)) return { end: 'inside' };
  const point: Pt = [end[0] + t * d[0], end[1] + t * d[1]];
  const outward = (point[0] - end[0]) * (end[0] - prev[0]) > 0;
  return { end: atInput <= atOutput ? 'weight' : 'carry', ...(outward ? { point } : {}) };
}

/** The figure's ceiling lines, each end within one dash gap of the top panel's frame taken on to it. */
export function ceilingLines(fig: FigureFile): CeilingLines {
  const ceiling = panel(fig, 'ceiling', 'curve_family');
  const lines = panel(fig, 'altitude', 'curve_family');
  // The frame as drawn: the extent of both line families on the panel (B3-5 sheet 1 cuts its lines at carry 516.4).
  const all = [...lines.curves, ...ceiling.curves].flatMap((c) => c.points);
  const scale = (name: string): number => Math.abs(ceiling.axes[name]?.a ?? NaN);
  const frame: Frame = {
    input: unionRange(all.map((p) => [p[0], p[0]])),
    output: unionRange(all.map((p) => [p[1], p[1]])),
    pt: [scale(ceiling.input.name), scale(ceiling.output.name)],
  };
  const ends = new Map<number, readonly [End, End]>();
  const curves = ceiling.curves.map((c) => {
    const [first, second] = c.points;
    const [last, beforeLast] = [c.points.at(-1), c.points.at(-2)];
    if (first === undefined || second === undefined || last === undefined || beforeLast === undefined) {
      throw new Error(`${fig.id} ceiling line ${String(c.param)} has fewer than two points`);
    }
    const lo = reach(first, second, frame);
    const hi = reach(last, beforeLast, frame);
    ends.set(c.param, [lo.end, hi.end]);
    const points = [...(lo.point === undefined ? [] : [lo.point]), ...c.points];
    return { ...c, points: hi.point === undefined ? points : [...points, hi.point] };
  });
  return { family: { ...ceiling, curves }, ends };
}

/**
 * Whether the ceiling sets no limit at `gw` for `dragIndex`: every line the read needs (the drag index's own, or the
 * two around it) that is not drawn at `gw` ends at the carry edge on that side, off the panel above the altitude lines.
 */
function offThePanel(lines: CeilingLines, figure: string, gw: number, dragIndex: number): boolean {
  const params = lines.family.curves.map((c) => c.param);
  const below = params.filter((p) => p <= dragIndex).at(-1);
  const above = params.find((p) => p >= dragIndex);
  return [below, above].every((param) => {
    if (param === undefined || curveFamily(lines.family, figure, gw, param).ok) return true;
    const c = lines.family.curves.find((curve) => curve.param === param);
    const side = gw < (c?.points[0]?.[0] ?? NaN) ? 0 : 1;
    return lines.ends.get(param)?.[side] === 'carry';
  });
}

/**
 * The altitude (1000 ft) where the drag index's dashed ceiling line crosses the solid altitude lines at the GW
 * (supervisor ruling on review I2): the ceiling panel's carry at (GW, DI), found on the altitude lines by bisection
 * between the lowest line and `highest` (the highest line that reaches the GW). Undefined when the ceiling lies above
 * every such line, or where the ceiling line has left the panel over its carry edge before the GW (`offThePanel`). A
 * ceiling line that ends inside the frame before the GW is the reader's OutOfChart on `gross_weight`. A ceiling below
 * the lowest line ends the climb at that line. A drag index outside the ceiling lines is the reader's OutOfChart on
 * `drag_index`.
 */
export function ceilingAltitude(
  fig: FigureFile,
  lines: CurveFamily,
  gw: number,
  dragIndex: number,
  highest: number,
): Read<number | undefined> {
  const ceiling = ceilingLines(fig);
  const at = curveFamily(ceiling.family, fig.id, gw, dragIndex);
  if (!at.ok) {
    const noLimit = at.error.input === ceiling.family.input.name && offThePanel(ceiling, fig.id, gw, dragIndex);
    return noLimit ? ok(undefined) : at;
  }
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
