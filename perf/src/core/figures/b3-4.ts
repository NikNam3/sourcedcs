/**
 * Figure B3-4, MIL Climb: sheet 1 fuel consumed, sheet 2 distance and time, each read by `climb.ts`. Its dashed lines
 * are the cruise ceiling (300 fpm climb potential). Both sheets print the climb schedule; the schedule is read off
 * sheet 1.
 */
import type { Ctx } from '../ctx.ts';
import type { FigureFile } from '../data/types.ts';
import type { Read } from '../result.ts';

import { climbFuel, climbSchedule, climbTimeDistance } from './climb.ts';
import type { ClimbInputs } from './climb.ts';

/** Sheet 1 (`B3-4.sh1`): ids `b3-4.sh1.di`, `b3-4.sh1.temp`. */
export function milClimbFuel(ctx: Ctx, fig: FigureFile, i: ClimbInputs): { fuelLb: Read<number> } {
  return climbFuel(ctx, fig, 'b3-4.sh1', i);
}

/** Sheet 2 (`B3-4.sh2`): ids `b3-4.sh2.time.di`, `.time.temp`, `.distance.di`, `.distance.temp`. */
export function milClimbTimeDistance(
  ctx: Ctx,
  fig: FigureFile,
  i: ClimbInputs,
): { timeMin: Read<number>; distanceNm: Read<number> } {
  return climbTimeDistance(ctx, fig, 'b3-4.sh2', i);
}

/** The climb schedule off sheet 1 (`B3-4.sh1`): ids `b3-4.sh1.kias`, `b3-4.sh1.mach`. */
export function milClimbSchedule(
  ctx: Ctx,
  fig: FigureFile,
  i: { dragIndex: number },
): { kias: Read<number>; mach: Read<number> } {
  return climbSchedule(ctx, fig, 'b3-4.sh1', i);
}
