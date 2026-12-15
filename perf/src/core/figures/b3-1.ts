/** Figure B3-1, MIL Climbout Fuel, Time, and Distance: the climbout chart (`climbout`) read with prefix `b3-1`. */
import type { Ctx } from '../ctx.ts';
import type { FigureFile } from '../data/types.ts';

import { climbout, type ClimboutInputs, type ClimboutOutputs } from './climbout.ts';

/** MIL climbout from brake release to MIL climb airspeed; rounding ids `b3-1.<fuel|time|distance>.<gw|di>`. */
export function climboutMil(ctx: Ctx, fig: FigureFile, i: ClimboutInputs): ClimboutOutputs {
  return climbout(ctx, fig, 'b3-1', i);
}
