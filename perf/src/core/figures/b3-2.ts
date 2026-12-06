/**
 * Figure B3-2, MAX AB Climbout Fuel, Time, and Distance: the climbout chart (`climbout`), sheet 1 accelerating at
 * MAX AB to MIL climb airspeed, sheet 2 to MAX AB climb airspeed.
 */
import type { Ctx } from '../ctx.ts';
import type { FigureFile } from '../data/types.ts';

import { climbout, type ClimboutInputs, type ClimboutOutputs } from './climbout.ts';

/** Sheet 1: MAX AB climbout to MIL climb airspeed; rounding ids `b3-2.sh1.<fuel|time|distance>.<gw|di>`. */
export function climboutMaxAbToMil(ctx: Ctx, fig: FigureFile, i: ClimboutInputs): ClimboutOutputs {
  return climbout(ctx, fig, 'b3-2.sh1', i);
}

/** Sheet 2: MAX AB climbout to MAX AB climb airspeed; rounding ids `b3-2.sh2.<fuel|time|distance>.<gw|di>`. */
export function climboutMaxAbToAb(ctx: Ctx, fig: FigureFile, i: ClimboutInputs): ClimboutOutputs {
  return climbout(ctx, fig, 'b3-2.sh2', i);
}
