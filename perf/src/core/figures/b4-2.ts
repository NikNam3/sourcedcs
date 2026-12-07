/**
 * Figure B4-2, Fuel Flow Conversion. The chart is image only (ruling Q17): it draws two closed formulas, computed
 * here. The lower panel turns Mach number and ambient temperature into true airspeed (the speed of sound,
 * 38.967854 kt per √K); the upper panel turns true airspeed and specific range into fuel flow (KTAS / nm per lb).
 */
import { STEPS } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { ok, outOfChart } from '../result.ts';
import type { Read } from '../result.ts';

export interface FuelFlowConversionInputs {
  mach: number;
  tempC: number;
  specificRangeNmPerLb: number;
}

export interface FuelFlowConversionOutputs {
  trueAirspeedKt: Read<number>;
  fuelFlowLbPerHr: Read<number>;
}

const FIGURE = 'B4-2';
/** The speed of sound in kt per √K: √(1.4 · 287.053 J/(kg·K)) m/s in kt. */
const SOUND_KT_PER_SQRT_K = 38.967854;
const KELVIN_AT_0_C = 273.15;
/** The drawn ranges (ruling Q17): the Mach axis and the ambient temperature lines. */
const MACH_DRAWN: readonly [number, number] = [0.3, 1.0];
const TEMPERATURE_DRAWN_C: readonly [number, number] = [-80, 60];
/** The top of the drawn KTAS axis (final review m4): the hot lines leave it below Mach 1.0 (+60 °C at M 0.984). */
const KTAS_DRAWN_MAX = 700;

const inside = (x: number, [lo, hi]: readonly [number, number]): boolean => x >= lo && x <= hi;

/**
 * Reads `b4-2.ktas` (STEPS.speedKt), then `b4-2.fuel_flow` (STEPS.fuelFlowLbPerHr) from the rounded true airspeed,
 * as the pilot carries the KTAS up to the specific range line.
 *
 * Out of chart: a Mach outside 0.3 to 1.0 is `mach`, a temperature outside -80 to +60 °C is `temperature` (both
 * outputs, Mach first). A Mach and temperature whose KTAS lies beyond the drawn 700 kt axis is `mach`, its range up
 * to the Mach that reaches 700 kt at that temperature (final review m4). The specific range is not bounded; one of 0
 * or less (no specific range line) is `specific_range` in the fuel flow, with no drawn range.
 */
export function fuelFlowConversion(ctx: Ctx, i: FuelFlowConversionInputs): FuelFlowConversionOutputs {
  const refused = !inside(i.mach, MACH_DRAWN)
    ? outOfChart(FIGURE, 'mach', i.mach, MACH_DRAWN)
    : !inside(i.tempC, TEMPERATURE_DRAWN_C)
      ? outOfChart(FIGURE, 'temperature', i.tempC, TEMPERATURE_DRAWN_C)
      : null;
  if (refused !== null) return { trueAirspeedKt: refused, fuelFlowLbPerHr: refused };
  const soundKt = SOUND_KT_PER_SQRT_K * Math.sqrt(i.tempC + KELVIN_AT_0_C);
  if (i.mach * soundKt > KTAS_DRAWN_MAX) {
    const beyond = outOfChart(FIGURE, 'mach', i.mach, [MACH_DRAWN[0], KTAS_DRAWN_MAX / soundKt]);
    return { trueAirspeedKt: beyond, fuelFlowLbPerHr: beyond };
  }

  const ktas = ctx.read('b4-2.ktas', i.mach * soundKt, STEPS.speedKt);
  const trueAirspeedKt = ok(ktas);
  if (!(i.specificRangeNmPerLb > 0)) {
    return { trueAirspeedKt, fuelFlowLbPerHr: outOfChart(FIGURE, 'specific_range', i.specificRangeNmPerLb, null) };
  }
  const fuelFlowLbPerHr = ok(ctx.read('b4-2.fuel_flow', ktas / i.specificRangeNmPerLb, STEPS.fuelFlowLbPerHr));
  return { trueAirspeedKt, fuelFlowLbPerHr };
}
