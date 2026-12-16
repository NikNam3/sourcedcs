/**
 * The sample runners of Part 3 (climb, B3): one per chart spec with sample problems.
 */
import type { Ctx } from '../../src/core/ctx.ts';
import type { FigureFile } from '../../src/core/data/types.ts';
import { climboutMil } from '../../src/core/figures/b3-1.ts';
import { climboutMaxAbToAb, climboutMaxAbToMil } from '../../src/core/figures/b3-2.ts';
import { cruiseCeilings } from '../../src/core/figures/b3-3.ts';
import { milClimbFuel, milClimbSchedule, milClimbTimeDistance } from '../../src/core/figures/b3-4.ts';
import { maxAbClimbFuel, maxAbClimbSchedule, maxAbClimbTimeDistance } from '../../src/core/figures/b3-5.ts';
import type { ClimbInputs } from '../../src/core/figures/climb.ts';
import type { ClimboutInputs, ClimboutOutputs } from '../../src/core/figures/climbout.ts';

import { exactOf } from './chain.ts';
import { loadFigure } from './data.ts';
import { inputsOf, type Inputs, type Runner } from './sample-inputs.ts';

const CLIMBOUT_INPUTS = ['temp_c', 'altitude_ft', 'gross_weight_lb', 'drag_index'] as const;

/** A climbout chart's runner (B3-1, B3-2 sheets 1 and 2). */
function climboutRunner(spec: string, fn: (ctx: Ctx, fig: FigureFile, i: ClimboutInputs) => ClimboutOutputs): Runner {
  return (inputs: Inputs) => {
    const i = inputsOf(spec, inputs, CLIMBOUT_INPUTS);
    const fig = loadFigure(spec);
    const { outputs } = exactOf((ctx) =>
      fn(ctx, fig, {
        tempC: i.temp_c,
        altitudeFt: i.altitude_ft,
        grossWeightLb: i.gross_weight_lb,
        dragIndex: i.drag_index,
      }),
    );
    return { fuel_lb: outputs.fuelLb, time_min: outputs.timeMin, distance_nm: outputs.distanceNm };
  };
}

const CLIMB_INPUTS = ['gross_weight_lb', 'altitude_ft', 'drag_index', 'temp_dev_c'] as const;

/** The climb charts' inputs (B3-4, B3-5); `to_ceiling` is an optional flag. */
function climbInputs(spec: string, inputs: Inputs): ClimbInputs {
  const i = inputsOf(spec, inputs, CLIMB_INPUTS, ['to_ceiling']);
  return {
    grossWeightLb: i.gross_weight_lb,
    altitudeFt: i.altitude_ft,
    dragIndex: i.drag_index,
    tempDeviationC: i.temp_dev_c,
    toCeiling: i.to_ceiling,
  };
}

export const CLIMB_RUNNERS: Readonly<Record<string, Runner>> = {
  'B3-1': climboutRunner('B3-1', climboutMil),
  'B3-2.sh1': climboutRunner('B3-2.sh1', climboutMaxAbToMil),
  'B3-2.sh2': climboutRunner('B3-2.sh2', climboutMaxAbToAb),
  'B3-3': (inputs: Inputs) => {
    const i = inputsOf('B3-3', inputs, ['gross_weight_lb', 'drag_index']);
    const fig = loadFigure('B3-3');
    const { outputs } = exactOf((ctx) =>
      cruiseCeilings(ctx, fig, { grossWeightLb: i.gross_weight_lb, dragIndex: i.drag_index }),
    );
    return {
      optimum_altitude_ft: outputs.optimumAltitudeFt,
      cruise_ceiling_ft: outputs.cruiseCeilingFt,
      service_ceiling_ft: outputs.serviceCeilingFt,
    };
  },
  'B3-4.sh1': (inputs: Inputs) => {
    const i = climbInputs('B3-4.sh1', inputs);
    const fig = loadFigure('B3-4.sh1');
    const fuel = exactOf((ctx) => milClimbFuel(ctx, fig, i)).outputs;
    const schedule = exactOf((ctx) => milClimbSchedule(ctx, fig, i)).outputs;
    return { fuel_lb: fuel.fuelLb, climb_kias: schedule.kias, climb_mach: schedule.mach };
  },
  'B3-4.sh2': (inputs: Inputs) => {
    const i = climbInputs('B3-4.sh2', inputs);
    const fig = loadFigure('B3-4.sh2');
    const { outputs } = exactOf((ctx) => milClimbTimeDistance(ctx, fig, i));
    return { time_min: outputs.timeMin, distance_nm: outputs.distanceNm };
  },
  'B3-5.sh1': (inputs: Inputs) => {
    const i = climbInputs('B3-5.sh1', inputs);
    const fig = loadFigure('B3-5.sh1');
    const fuel = exactOf((ctx) => maxAbClimbFuel(ctx, fig, i)).outputs;
    const schedule = exactOf((ctx) => maxAbClimbSchedule(ctx, fig, i)).outputs;
    return { fuel_lb: fuel.fuelLb, climb_kias: schedule.kias, climb_mach: schedule.mach };
  },
  'B3-5.sh2': (inputs: Inputs) => {
    const i = climbInputs('B3-5.sh2', inputs);
    const fig = loadFigure('B3-5.sh2');
    const { outputs } = exactOf((ctx) => maxAbClimbTimeDistance(ctx, fig, i));
    return { time_min: outputs.timeMin, distance_nm: outputs.distanceNm };
  },
};
