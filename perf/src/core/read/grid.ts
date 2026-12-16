/**
 * Reads a printed number table (ADR 0176): multilinear between the printed neighbours in every key, and, along one
 * named key only, one printed step of linear extrapolation past the table's last filled value. Everything else
 * outside the printed cells is OutOfChart: a value outside a key's printed range, a blank corner, a blank source cell
 * of the extrapolation, or more than one step past the last filled value.
 */
import type { Grid } from '../data/types.ts';
import { ok, outOfChart, type Read } from '../result.ts';

export interface GridValue {
  readonly value: number;
  /** True when the read went past the table's last filled value along `extrapolateKey`. */
  readonly extrapolated: boolean;
}

/**
 * The indexes of the printed values that bracket `x`: the same index twice when `x` is on a value. Undefined outside
 * [first, last], for NaN and for no values. `values` is strictly ascending.
 */
export function bracket(values: readonly number[], x: number): { lo: number; hi: number } | undefined {
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    if (value === undefined || !(x >= value)) return undefined;
    if (x === value) return { lo: i, hi: i };
    const next = values[i + 1];
    if (next !== undefined && x < next) return { lo: i, hi: i + 1 };
  }
  return undefined;
}

/** One key's share of the read: the indexes it reads and the weight of each. */
type Weights = readonly (readonly [index: number, weight: number])[];

/** The weights of a value between (or on) the printed values `lo` and `hi`, by index. */
function weightsBetween(values: readonly number[], lo: number, hi: number, x: number): Weights {
  if (lo === hi) return [[lo, 1]];
  const from = values[lo] ?? NaN;
  const t = (x - from) / ((values[hi] ?? NaN) - from);
  return [
    [lo, 1 - t],
    [hi, t],
  ];
}

/** The row-major stride of each key: the product of the lengths of the keys inside it. */
function strides(g: Grid): number[] {
  const out = g.keys.map(() => 1);
  for (let i = g.keys.length - 2; i >= 0; i--) {
    out[i] = (out[i + 1] ?? 1) * (g.keys[i + 1]?.values.length ?? 1);
  }
  return out;
}

/** The last index along key `k` at which any cell is filled; -1 when every cell is blank. */
function lastFilled(g: Grid, k: number, stride: number): number {
  const length = g.keys[k]?.values.length ?? 0;
  for (let index = length - 1; index >= 0; index--) {
    // Cell i has index floor(i / stride) mod length along key k.
    if (g.cells.some((cell, i) => cell !== null && Math.floor(i / stride) % length === index)) return index;
  }
  return -1;
}

/**
 * The value of `g` at `at`, which names every key of the grid and nothing else (a chain defect, which throws,
 * otherwise; so does an `extrapolateKey` the grid lacks). A value on a printed key reads that key alone.
 *
 * - Outside a key's printed range: OutOfChart on that key, with the printed range.
 * - A blank corner: OutOfChart on the first key, at its value, with no range (a KTAS below Vmin, a gross weight the
 *   table does not print).
 * - Along `extrapolateKey`: past the last value at which any cell of the table is filled, and at most up to the next
 *   printed value, the read extrapolates linearly from the cells at the last two filled values (the other keys
 *   interpolated as usual), with `extrapolated: true`; a blank in either is the blank-corner OutOfChart. Further out
 *   along that key is OutOfChart on it, with the range it reads ([first, that next value]) when the table stops early
 *   (Review Focus 1: DI 0 at sea level ends at 34,000 lb, 37,000 lb is out on gross_weight, range up to 36).
 */
export function gridRead(
  g: Grid,
  figure: string,
  at: Readonly<Record<string, number>>,
  opts: { readonly extrapolateKey?: string } = {},
): Read<GridValue> {
  for (const name of Object.keys(at)) {
    if (!g.keys.some((key) => key.name === name)) throw new Error(`grid "${g.id}" has no key "${name}"`);
  }
  const { extrapolateKey } = opts;
  if (extrapolateKey !== undefined && !g.keys.some((key) => key.name === extrapolateKey)) {
    throw new Error(`grid "${g.id}" has no key "${extrapolateKey}" to extrapolate along`);
  }
  const stride = strides(g);
  let extrapolated = false;
  const perKey: Weights[] = [];
  for (const [k, key] of g.keys.entries()) {
    if (!Object.hasOwn(at, key.name)) throw new Error(`grid "${g.id}": no value for key "${key.name}"`);
    const x = at[key.name] ?? NaN;
    const { values } = key;
    const first = values[0];
    const last = values[values.length - 1] ?? first;
    if (key.name === extrapolateKey) {
      const filled = lastFilled(g, k, stride[k] ?? 1);
      const end = values[filled];
      const next = values[filled + 1];
      if (end !== undefined && next !== undefined) {
        // The table stops early along this key: it reads up to one printed step past its last filled value (two
        // filled values to extrapolate from), and that is the range an OutOfChart names, not the printed one.
        const top = filled >= 1 ? next : end;
        if (!(x >= first && x <= top)) return outOfChart(figure, key.name, x, [first, top]);
        if (x > end) {
          perKey.push(weightsBetween(values, filled - 1, filled, x));
          extrapolated = true;
          continue;
        }
      }
    }
    const b = bracket(values, x);
    if (b === undefined) return outOfChart(figure, key.name, x, [first, last]);
    perKey.push(weightsBetween(values, b.lo, b.hi, x));
  }

  // Every corner: one (index, weight) per key, the cell at their row-major offset times the product of the weights.
  let sum = 0;
  const visit = (k: number, offset: number, weight: number): boolean => {
    const weights = perKey[k];
    if (weights === undefined) {
      const cell = g.cells[offset];
      if (cell === undefined || cell === null) return false;
      sum += weight * cell;
      return true;
    }
    return weights.every(([index, w]) => visit(k + 1, offset + index * (stride[k] ?? 1), weight * w));
  };
  if (!visit(0, 0, 1)) {
    const first = g.keys[0];
    return outOfChart(figure, first?.name ?? g.value.name, first === undefined ? NaN : (at[first.name] ?? NaN), null);
  }
  return ok({ value: sum, extrapolated });
}

/**
 * Linear between two reads taken at `lo.at` and `hi.at` (two tables, e.g. two drag indexes), at `x`; `extrapolated` is
 * the OR of both. An OutOfChart on either side is returned as is, the low side first. `x` outside [lo.at, hi.at] is
 * OutOfChart on `input`. With `lo.at === hi.at` the read at `x === lo.at` is the low read.
 */
export function between(
  figure: string,
  input: string,
  x: number,
  lo: { readonly at: number; readonly read: Read<GridValue> },
  hi: { readonly at: number; readonly read: Read<GridValue> },
): Read<GridValue> {
  if (!(x >= lo.at && x <= hi.at)) return outOfChart(figure, input, x, [lo.at, hi.at]);
  if (!lo.read.ok) return lo.read;
  if (!hi.read.ok) return hi.read;
  const extrapolated = lo.read.value.extrapolated || hi.read.value.extrapolated;
  if (lo.at === hi.at) return ok({ value: lo.read.value.value, extrapolated });
  const t = (x - lo.at) / (hi.at - lo.at);
  return ok({ value: lo.read.value.value + t * (hi.read.value.value - lo.read.value.value), extrapolated });
}
