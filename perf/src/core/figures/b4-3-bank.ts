/**
 * Figure B4-3 sheet 1, Subsonic Cruise — Effects of Bank Angle. The chart is image only (ruling Q17): its curves are
 * the level-turn load factor, computed here. The effective gross weight, GW / cos(bank), is the weight to enter the
 * cruise tables with.
 */
import { STEPS } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { ok, outOfChart } from '../result.ts';
import type { Read } from '../result.ts';

export interface BankInputs {
  grossWeightLb: number;
  bankDeg: number;
}

export interface BankOutputs {
  effectiveGrossWeightLb: Read<number>;
}

const FIGURE = 'B4-3.sh1';
/** The drawn bank angle axis (ruling Q17). */
const BANK_DRAWN_DEG: readonly [number, number] = [0, 60];

/**
 * Reads `b4-3.bank` (STEPS.grossWeightLb). A bank angle outside 0 to 60° (the drawn range) is `bank_angle`, with
 * that range; the gross weight is not bounded.
 */
export function effectiveGrossWeight(ctx: Ctx, i: BankInputs): BankOutputs {
  const [lo, hi] = BANK_DRAWN_DEG;
  if (!(i.bankDeg >= lo && i.bankDeg <= hi)) {
    return { effectiveGrossWeightLb: outOfChart(FIGURE, 'bank_angle', i.bankDeg, BANK_DRAWN_DEG) };
  }
  const effective = i.grossWeightLb / Math.cos((i.bankDeg * Math.PI) / 180);
  return { effectiveGrossWeightLb: ok(ctx.read('b4-3.bank', effective, STEPS.grossWeightLb)) };
}
