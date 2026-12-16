/**
 * Figure B4-4, Diversion Decision: what the fuel on board gives by staying at the present altitude or by climbing to
 * the optimum altitude, for a divert (sheets 1-2, range) or a loiter (sheets 3-4, time). Each sheet prints three
 * altitude blocks, `at<ft>`, keyed by fuel on board (ruling Q11 of docs/wip/TOLD-STEP2-P1.md): the remaining range or
 * time with its arrow Mach and footnote descent, and the optimum altitude, Mach, range or time and descent. The
 * figure returns the raw table values; the printed wind, elevation and loiter notes are plan 2's.
 */
import { STEPS } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { figure as figureOf } from '../data/figure-set.ts';
import type { FigureSet } from '../data/figure-set.ts';
import { panel } from '../data/panel.ts';
import type { FigureFile, Grid } from '../data/types.ts';
import { between, bracket, gridRead } from '../read/grid.ts';
import type { GridValue } from '../read/grid.ts';
import { ok, outOfChart } from '../result.ts';
import type { Read } from '../result.ts';

/** The printed altitude blocks, in 1000 ft (the `altitude` quantity); the first three on the low sheet. */
const BLOCKS_KFT = [0, 5, 10, 20, 30, 40] as const;
const DRAWN_KFT: readonly [number, number] = [0, 40];
const LOW_SHEET_TOP_KFT = 10;
const FT_PER_KFT = 1000;

/** One output: its rounding id suffix, the grid it reads in each block, the step and the factor to pilot units. */
interface Output<K extends string> {
  readonly key: K;
  readonly id: string;
  readonly grid: string;
  readonly step: number;
  readonly factor: number;
}

function outputs<R extends string, O extends string>(
  remain: { key: R; id: string; grid: string; step: number },
  optimum: { key: O; id: string; grid: string; step: number },
): readonly Output<DescentKey | R | O>[] {
  return [
    { ...remain, factor: 1 },
    { key: 'remainMach', id: 'remain_mach', grid: 'remain_mach', step: STEPS.machNumber, factor: 1 },
    { key: 'remainDescentNm', id: 'remain_descent', grid: 'remain_descent_range', step: STEPS.distanceNm, factor: 1 },
    {
      key: 'remainDescentFuelLb',
      id: 'remain_descent_fuel',
      grid: 'remain_descent_fuel',
      step: STEPS.fuelLb,
      factor: 1,
    },
    { ...optimum, factor: 1 },
    {
      key: 'optimumAltitudeFt',
      id: 'optimum_altitude',
      grid: 'optimum_altitude',
      step: STEPS.altitudeFt,
      factor: FT_PER_KFT,
    },
    { key: 'optimumMach', id: 'optimum_mach', grid: 'optimum_mach', step: STEPS.machNumber, factor: 1 },
    { key: 'optimumDescentNm', id: 'optimum_descent', grid: 'descent_range', step: STEPS.distanceNm, factor: 1 },
    { key: 'optimumDescentFuelLb', id: 'optimum_descent_fuel', grid: 'descent_fuel', step: STEPS.fuelLb, factor: 1 },
  ];
}

type DescentKey =
  | 'remainMach'
  | 'remainDescentNm'
  | 'remainDescentFuelLb'
  | 'optimumAltitudeFt'
  | 'optimumMach'
  | 'optimumDescentNm'
  | 'optimumDescentFuelLb';

export type DivertKey = DescentKey | 'remainRangeNm' | 'optimumRangeNm';
export type LoiterKey = DescentKey | 'remainTimeMin' | 'optimumTimeMin';

const DIVERT = outputs(
  { key: 'remainRangeNm', id: 'remain_range', grid: 'range', step: STEPS.distanceNm },
  { key: 'optimumRangeNm', id: 'optimum_range', grid: 'optimum_range', step: STEPS.distanceNm },
);
const LOITER = outputs(
  { key: 'remainTimeMin', id: 'remain_time', grid: 'time', step: STEPS.timeMin },
  { key: 'optimumTimeMin', id: 'optimum_time', grid: 'optimum_time', step: STEPS.timeMin },
);

export interface DiversionInputs {
  readonly fuelLb: number;
  readonly altitudeFt: number;
}

/** One altitude block: its altitude (1000 ft), the sheet that prints it and its panel prefix. */
interface Block {
  readonly kft: number;
  readonly fig: FigureFile;
  readonly prefix: string;
}

/** The fuel on board a block prints a value for: its first and last filled rows (leading rows may be blank). */
function filledRange(g: Grid): readonly [number, number] | undefined {
  const values = g.keys[0]?.values ?? [];
  const filled = values.filter((_, index) => g.cells[index] !== null && g.cells[index] !== undefined);
  const first = filled[0];
  const last = filled[filled.length - 1];
  return first === undefined || last === undefined ? undefined : [first, last];
}

/**
 * Reads one diversion sheet pair. The altitude brackets two printed blocks (one on a printed altitude), on either
 * sheet; outside [0, 40,000] ft is OutOfChart on `altitude` (1000 ft). A fuel on board outside a bracketing block's
 * filled rows ([200, 2000], or from the first row the block fills: its blank rows are an em dash) is OutOfChart on
 * `fuel_on_board`, with those rows as the range, and no id is read. Otherwise each output reads its grid in each block
 * at the fuel (multilinear), marks it, interpolates linearly in altitude between the blocks and reads its id, in the
 * order of `table`.
 */
function diversion<K extends string>(
  ctx: Ctx,
  figs: FigureSet,
  sheets: readonly [string, string],
  name: string,
  table: readonly Output<K>[],
  i: DiversionInputs,
): Record<K, Read<number>> {
  const low = figureOf(figs, sheets[0]);
  const high = figureOf(figs, sheets[1]);
  const all = (read: Read<number>): Record<K, Read<number>> =>
    Object.fromEntries(table.map((o) => [o.key, read])) as Record<K, Read<number>>;

  const kft = i.altitudeFt / FT_PER_KFT;
  const b = bracket(BLOCKS_KFT, kft);
  if (b === undefined) {
    const fig = kft > LOW_SHEET_TOP_KFT ? high : low;
    return all(outOfChart(fig.id, 'altitude', kft, DRAWN_KFT));
  }
  const blockAt = (index: number): Block => {
    const at = BLOCKS_KFT[index] ?? NaN;
    return { kft: at, fig: at > LOW_SHEET_TOP_KFT ? high : low, prefix: `at${String(at * FT_PER_KFT)}` };
  };
  const blocks = b.lo === b.hi ? [blockAt(b.lo)] : [blockAt(b.lo), blockAt(b.hi)];

  const main = table[0]?.grid ?? '';
  for (const block of blocks) {
    const range = filledRange(panel(block.fig, `${block.prefix}.${main}`, 'grid'));
    if (range === undefined || !(i.fuelLb >= range[0] && i.fuelLb <= range[1])) {
      return all(outOfChart(block.fig.id, 'fuel_on_board', i.fuelLb, range ?? null));
    }
  }

  const out: Partial<Record<K, Read<number>>> = {};
  for (const o of table) {
    const reads: { at: number; read: Read<GridValue> }[] = [];
    for (const block of blocks) {
      const g = panel(block.fig, `${block.prefix}.${o.grid}`, 'grid');
      const at: Record<string, number> = g.keys.length === 0 ? {} : { fuel_on_board: i.fuelLb };
      const read = gridRead(g, block.fig.id, at);
      if (read.ok) {
        ctx.mark({ kind: 'grid', figure: block.fig.id, panel: g.id, at, extrapolated: read.value.extrapolated });
      }
      reads.push({ at: block.kft, read });
    }
    const lo = reads[0];
    const hi = reads[reads.length - 1];
    if (lo === undefined || hi === undefined) throw new Error(`B4-4 ${name}: no block read for ${o.id}`);
    const value = between(high.id, 'altitude', kft, lo, hi);
    out[o.key] = value.ok ? ok(ctx.read(`b4-4.${name}.${o.id}`, value.value.value * o.factor, o.step)) : value;
  }
  return out as Record<K, Read<number>>;
}

/**
 * Divert (sheets 1-2, `B4-4.sh1` and `B4-4.sh2` in `figs`): the range at the present altitude with its Mach and
 * footnote descent, and the range, altitude, Mach and descent by climbing to the optimum altitude. Rounding ids
 * `b4-4.divert.<output>` in this order: remain_range, remain_mach, remain_descent, remain_descent_fuel,
 * optimum_range, optimum_altitude, optimum_mach, optimum_descent, optimum_descent_fuel.
 */
export function divert(ctx: Ctx, figs: FigureSet, i: DiversionInputs): Record<DivertKey, Read<number>> {
  return diversion(ctx, figs, ['B4-4.sh1', 'B4-4.sh2'], 'divert', DIVERT, i);
}

/**
 * Loiter (sheets 3-4, `B4-4.sh3` and `B4-4.sh4` in `figs`): as `divert`, with the loiter time in place of the range
 * (ids `b4-4.loiter.remain_time` and `b4-4.loiter.optimum_time`).
 */
export function loiter(ctx: Ctx, figs: FigureSet, i: DiversionInputs): Record<LoiterKey, Read<number>> {
  return diversion(ctx, figs, ['B4-4.sh3', 'B4-4.sh4'], 'loiter', LOITER, i);
}
