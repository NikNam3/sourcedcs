/**
 * One runner per chart spec with sample problems: it maps the spec's snake_case sample inputs to the figure call,
 * runs its exact pass (`exactOf`), and maps the figure's outputs to the spec's expected keys. An input key the runner does not
 * know, or a missing one, throws: a sample must not be checked against inputs nobody passed.
 */
import { exactOf } from './chain.ts';
import { takeoffFactor } from '../../src/core/figures/b2-1.ts';
import { takeoffSpeed } from '../../src/core/figures/b2-2.ts';
import { takeoffDistance } from '../../src/core/figures/b2-3.ts';
import { accelCheckSpeed } from '../../src/core/figures/b2-4.ts';
import { milClimbFuel, milClimbSchedule, milClimbTimeDistance } from '../../src/core/figures/b3-4.ts';
import { maxAbClimbFuel, maxAbClimbSchedule, maxAbClimbTimeDistance } from '../../src/core/figures/b3-5.ts';
import type { ClimbInputs } from '../../src/core/figures/climb.ts';
import { refusalNonAbDry, refusalNonAbSnowIcy, refusalNonAbWet } from '../../src/core/figures/b2-5.ts';
import { refusalAbDry, refusalAbSnowIcy, refusalAbWet } from '../../src/core/figures/b2-6.ts';
import { climboutMil } from '../../src/core/figures/b3-1.ts';
import { climboutMaxAbToAb, climboutMaxAbToMil } from '../../src/core/figures/b3-2.ts';
import { cruiseCeilings } from '../../src/core/figures/b3-3.ts';
import { optimumCruise } from '../../src/core/figures/b4-1.ts';
import { cruiseAtSpeed, cruiseIndex, cruiseSchedule, type CruiseIndex } from '../../src/core/figures/b4-3.ts';
import { divert, loiter } from '../../src/core/figures/b4-4.ts';
import { shortRange } from '../../src/core/figures/b4-5.ts';
import {
  maxRangeDescentFuelTime,
  maxRangeDescentRange,
  maxRangeDescentSpeed,
  type DescentInputs,
} from '../../src/core/figures/b6-1.ts';
import { penetrationDescent } from '../../src/core/figures/b6-2.ts';
import { engineOutDescent } from '../../src/core/figures/b6-3.ts';
import { landingSpeed } from '../../src/core/figures/b7-1.ts';
import { groundRollCorrected, groundRollUncorrected } from '../../src/core/figures/b7-2.ts';
import type { ClimboutInputs, ClimboutOutputs } from '../../src/core/figures/climbout.ts';
import type { RefusalInputs } from '../../src/core/figures/refusal-speed.ts';
import type { Ctx } from '../../src/core/ctx.ts';
import type { FigureFile } from '../../src/core/data/types.ts';
import type { Read } from '../../src/core/result.ts';

import { loadFigure, loadFigureSet } from './data.ts';
import type { SampleProblem } from './specs.ts';

type Inputs = SampleProblem['inputs'];
type Runner = (inputs: Inputs) => Record<string, Read<number>>;

const REFUSAL_INPUTS = ['takeoff_factor', 'gross_weight_lb', 'runway_ft', 'headwind_kt', 'slope_pct'] as const;

/** The refusal speed charts' inputs (B2-5, B2-6). */
function refusalInputs(spec: string, inputs: Inputs): RefusalInputs {
  const i = inputsOf(spec, inputs, REFUSAL_INPUTS);
  return {
    takeoffFactor: i.takeoff_factor,
    grossWeightLb: i.gross_weight_lb,
    runwayFt: i.runway_ft,
    headwindKt: i.headwind_kt,
    slopePct: i.slope_pct,
  };
}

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

/** Reads the sample's inputs: `numbers` required, `flags` optional (false when absent); any other key throws. */
function inputsOf<N extends string, F extends string>(
  spec: string,
  inputs: Inputs,
  numbers: readonly N[],
  flags: readonly F[] = [],
): Record<N, number> & Record<F, boolean> {
  const known: readonly string[] = [...numbers, ...flags];
  for (const key of Object.keys(inputs)) {
    if (!known.includes(key)) throw new Error(`${spec} sample: unknown input ${key}`);
  }
  const out: Record<string, number | boolean> = {};
  for (const key of numbers) {
    const value = inputs[key];
    if (typeof value !== 'number') throw new Error(`${spec} sample: input ${key} is not a number`);
    out[key] = value;
  }
  for (const key of flags) {
    const value = inputs[key] ?? false;
    if (typeof value !== 'boolean') throw new Error(`${spec} sample: input ${key} is not a boolean`);
    out[key] = value;
  }
  return out as Record<N, number> & Record<F, boolean>;
}

const DESCENT_INPUTS = ['altitude_ft', 'drag_index', 'gross_weight_lb'] as const;

/** The descent charts' inputs (B6-1, B6-2). */
function descentInputs(spec: string, inputs: Inputs): DescentInputs {
  const i = inputsOf(spec, inputs, DESCENT_INPUTS);
  return { altitudeFt: i.altitude_ft, dragIndex: i.drag_index, grossWeightLb: i.gross_weight_lb };
}

const CRUISE_INPUTS = ['altitude_ft', 'drag_index', 'gross_weight_lb', 'temp_dev_c'] as const;
const CRUISE_SCHEDULES = ['vmin', 'vmax', 'max_endurance', 'max_range'] as const;
let cruiseTables: CruiseIndex | undefined;

/**
 * A B4-3 cruise sheet's samples (Figure B4-3 sheets 2 to 51 read as one index): with `true_airspeed_kt` the fuel flow
 * at that KTAS, `fuel_flow_lb_per_hr`; without it every schedule's `<s>_ktas` and `<s>_fuel_flow_lb_per_hr`.
 */
function cruiseRunner(spec: string, inputs: Inputs): Record<string, Read<number>> {
  cruiseTables ??= cruiseIndex(loadFigureSet(Array.from({ length: 50 }, (_, n) => `B4-3.sh${String(n + 2)}`)));
  const idx = cruiseTables;
  if (Object.hasOwn(inputs, 'true_airspeed_kt')) {
    const i = inputsOf(spec, inputs, [...CRUISE_INPUTS, 'true_airspeed_kt']);
    const { outputs } = exactOf((ctx) => ({
      fuelFlow: cruiseAtSpeed(ctx, idx, {
        altitudeFt: i.altitude_ft,
        dragIndex: i.drag_index,
        grossWeightLb: i.gross_weight_lb,
        tempDeviationC: i.temp_dev_c,
        trueAirspeedKt: i.true_airspeed_kt,
      }).fuelFlowLbPerHr,
    }));
    return { fuel_flow_lb_per_hr: outputs.fuelFlow };
  }
  const i = inputsOf(spec, inputs, CRUISE_INPUTS);
  const out: Record<string, Read<number>> = {};
  for (const s of CRUISE_SCHEDULES) {
    const { outputs } = exactOf((ctx) => {
      const r = cruiseSchedule(ctx, idx, s, {
        altitudeFt: i.altitude_ft,
        dragIndex: i.drag_index,
        grossWeightLb: i.gross_weight_lb,
        tempDeviationC: i.temp_dev_c,
      });
      return { ktas: r.trueAirspeedKt, fuelFlow: r.fuelFlowLbPerHr };
    });
    out[`${s}_ktas`] = outputs.ktas;
    out[`${s}_fuel_flow_lb_per_hr`] = outputs.fuelFlow;
  }
  return out;
}

export const SAMPLE_RUNNERS: Readonly<Record<string, Runner>> = Object.freeze({
  'B2-1': (inputs: Inputs) => {
    const i = inputsOf('B2-1', inputs, ['temp_c', 'pa_ft']);
    const fig = loadFigure('B2-1');
    const { outputs } = exactOf((ctx) => takeoffFactor(ctx, fig, { tempC: i.temp_c, paFt: i.pa_ft }));
    return { tof_mil: outputs.tofMil, tof_ab: outputs.tofAb };
  },
  'B2-2': (inputs: Inputs) => {
    const i = inputsOf('B2-2', inputs, ['gross_weight_lb', 'cg_pct'], ['pitch_8deg']);
    const fig = loadFigure('B2-2');
    const { outputs } = exactOf((ctx) =>
      takeoffSpeed(ctx, fig, { grossWeightLb: i.gross_weight_lb, cgPct: i.cg_pct, pitch8: i.pitch_8deg }),
    );
    return {
      vto_35_kias: outputs.vto35Kias,
      vto_kias: outputs.vtoKias,
      vr_mil_kias: outputs.vrMilKias,
      vr_ab_kias: outputs.vrAbKias,
    };
  },
  'B2-3': (inputs: Inputs) => {
    const i = inputsOf(
      'B2-3',
      inputs,
      ['takeoff_factor', 'gross_weight_lb', 'cg_pct', 'drag_index', 'slope_pct', 'headwind_kt'],
      ['pitch_8deg'],
    );
    const fig = loadFigure('B2-3');
    const { outputs } = exactOf((ctx) =>
      takeoffDistance(ctx, fig, {
        takeoffFactor: i.takeoff_factor,
        grossWeightLb: i.gross_weight_lb,
        cgPct: i.cg_pct,
        dragIndex: i.drag_index,
        slopePct: i.slope_pct,
        headwindKt: i.headwind_kt,
        pitch8: i.pitch_8deg,
      }),
    );
    return { distance_ft: outputs.distanceFt };
  },
  'B2-4': (inputs: Inputs) => {
    const i = inputsOf('B2-4', inputs, [
      'takeoff_factor',
      'check_distance_ft',
      'gross_weight_lb',
      'drag_index',
      'headwind_kt',
      'slope_pct',
    ]);
    const fig = loadFigure('B2-4');
    const { outputs } = exactOf((ctx) =>
      accelCheckSpeed(ctx, fig, {
        takeoffFactor: i.takeoff_factor,
        checkDistanceFt: i.check_distance_ft,
        grossWeightLb: i.gross_weight_lb,
        dragIndex: i.drag_index,
        headwindKt: i.headwind_kt,
        slopePct: i.slope_pct,
      }),
    );
    return { accel_check_kias: outputs.accelCheckKias };
  },
  'B7-1': (inputs: Inputs) => {
    const i = inputsOf('B7-1', inputs, ['gross_weight_lb']);
    const fig = loadFigure('B7-1');
    const { outputs } = exactOf((ctx) => landingSpeed(ctx, fig, { grossWeightLb: i.gross_weight_lb }));
    return { final_approach_kias: outputs.finalApproachKias, touchdown_kias: outputs.touchdownKias };
  },
  'B7-2.sh1': (inputs: Inputs) => {
    const i = inputsOf('B7-2.sh1', inputs, ['pa_ft', 'temp_c', 'gross_weight_lb']);
    const fig = loadFigure('B7-2.sh1');
    const { outputs } = exactOf((ctx) => ({
      rollFt: groundRollUncorrected(ctx, fig, { paFt: i.pa_ft, tempC: i.temp_c, grossWeightLb: i.gross_weight_lb })
        .rollFt,
    }));
    return { ground_roll_ft: outputs.rollFt };
  },
  'B7-2.sh2': (inputs: Inputs) => {
    const i = inputsOf('B7-2.sh2', inputs, ['uncorrected_ft', 'rcr', 'headwind_kt', 'slope_pct'], ['wet']);
    const fig = loadFigure('B7-2.sh2');
    const { outputs } = exactOf((ctx) =>
      groundRollCorrected(ctx, fig, {
        uncorrectedFt: i.uncorrected_ft,
        rcr: i.rcr,
        wet: i.wet,
        headwindKt: i.headwind_kt,
        slopePct: i.slope_pct,
      }),
    );
    return { ground_roll_ft: outputs.rollFt };
  },
  'B2-5.sh1': (inputs: Inputs) => {
    const i = refusalInputs('B2-5.sh1', inputs);
    const fig = loadFigure('B2-5.sh1');
    const { outputs } = exactOf((ctx) => refusalNonAbDry(ctx, fig, i));
    return { refusal_rcr23_kias: outputs.rcr23Kias, refusal_rcr16_kias: outputs.rcr16Kias };
  },
  'B2-5.sh2': (inputs: Inputs) => {
    const i = refusalInputs('B2-5.sh2', inputs);
    const fig = loadFigure('B2-5.sh2');
    const { outputs } = exactOf((ctx) => refusalNonAbWet(ctx, fig, i));
    return { refusal_rcr18_kias: outputs.rcr18Kias, refusal_rcr12_kias: outputs.rcr12Kias };
  },
  'B2-5.sh3': (inputs: Inputs) => {
    const i = refusalInputs('B2-5.sh3', inputs);
    const fig = loadFigure('B2-5.sh3');
    const { outputs } = exactOf((ctx) => refusalNonAbSnowIcy(ctx, fig, i));
    return { refusal_rcr8_kias: outputs.rcr8Kias, refusal_rcr4_kias: outputs.rcr4Kias };
  },
  'B2-6.sh1': (inputs: Inputs) => {
    const i = refusalInputs('B2-6.sh1', inputs);
    const fig = loadFigure('B2-6.sh1');
    const { outputs } = exactOf((ctx) => refusalAbDry(ctx, fig, i));
    return { refusal_rcr23_kias: outputs.rcr23Kias, refusal_rcr16_kias: outputs.rcr16Kias };
  },
  'B2-6.sh2': (inputs: Inputs) => {
    const i = refusalInputs('B2-6.sh2', inputs);
    const fig = loadFigure('B2-6.sh2');
    const { outputs } = exactOf((ctx) => refusalAbWet(ctx, fig, i));
    return { refusal_rcr18_kias: outputs.rcr18Kias, refusal_rcr12_kias: outputs.rcr12Kias };
  },
  'B2-6.sh3': (inputs: Inputs) => {
    const i = refusalInputs('B2-6.sh3', inputs);
    const fig = loadFigure('B2-6.sh3');
    const { outputs } = exactOf((ctx) => refusalAbSnowIcy(ctx, fig, i));
    return { refusal_rcr8_kias: outputs.rcr8Kias, refusal_rcr4_kias: outputs.rcr4Kias };
  },
  'B4-4.sh1': (inputs: Inputs) => {
    const i = inputsOf('B4-4.sh1', inputs, ['fuel_lb', 'altitude_ft']);
    const figs = loadFigureSet(['B4-4.sh1', 'B4-4.sh2']);
    const { outputs } = exactOf((ctx) => divert(ctx, figs, { fuelLb: i.fuel_lb, altitudeFt: i.altitude_ft }));
    return {
      remain_range_nm: outputs.remainRangeNm,
      remain_mach: outputs.remainMach,
      remain_descent_nm: outputs.remainDescentNm,
      remain_descent_fuel_lb: outputs.remainDescentFuelLb,
      optimum_range_nm: outputs.optimumRangeNm,
      optimum_altitude_ft: outputs.optimumAltitudeFt,
      optimum_mach: outputs.optimumMach,
      optimum_descent_nm: outputs.optimumDescentNm,
      optimum_descent_fuel_lb: outputs.optimumDescentFuelLb,
    };
  },
  'B4-4.sh3': (inputs: Inputs) => {
    const i = inputsOf('B4-4.sh3', inputs, ['fuel_lb', 'altitude_ft']);
    const figs = loadFigureSet(['B4-4.sh3', 'B4-4.sh4']);
    const { outputs } = exactOf((ctx) => loiter(ctx, figs, { fuelLb: i.fuel_lb, altitudeFt: i.altitude_ft }));
    return {
      remain_time_min: outputs.remainTimeMin,
      remain_mach: outputs.remainMach,
      remain_descent_nm: outputs.remainDescentNm,
      remain_descent_fuel_lb: outputs.remainDescentFuelLb,
      optimum_time_min: outputs.optimumTimeMin,
      optimum_altitude_ft: outputs.optimumAltitudeFt,
      optimum_mach: outputs.optimumMach,
      optimum_descent_nm: outputs.optimumDescentNm,
      optimum_descent_fuel_lb: outputs.optimumDescentFuelLb,
    };
  },
  'B4-5.sh1': (inputs: Inputs) => {
    const i = inputsOf('B4-5.sh1', inputs, ['gross_weight_lb', 'range_nm', 'drag_index']);
    const fig = loadFigure('B4-5.sh1');
    const { outputs } = exactOf((ctx) =>
      shortRange(ctx, fig, 'b4-5.sh1', {
        grossWeightLb: i.gross_weight_lb,
        rangeNm: i.range_nm,
        dragIndex: i.drag_index,
      }),
    );
    return {
      best_altitude_ft: outputs.bestAltitudeFt,
      fuel_lb: outputs.fuelLb,
      descent_range_nm: outputs.descentRangeNm,
    };
  },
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
  'B4-3.sh37': (inputs: Inputs) => cruiseRunner('B4-3.sh37', inputs),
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
  'B4-1': (inputs: Inputs) => {
    const i = inputsOf('B4-1', inputs, ['gross_weight_lb', 'drag_index']);
    const fig = loadFigure('B4-1');
    const { outputs } = exactOf((ctx) =>
      optimumCruise(ctx, fig, { grossWeightLb: i.gross_weight_lb, dragIndex: i.drag_index }),
    );
    return {
      optimum_altitude_ft: outputs.optimumAltitudeFt,
      specific_range_nm_per_lb: outputs.specificRangeNmPerLb,
      optimum_mach: outputs.optimumMach,
    };
  },
  'B4-5.sh2': (inputs: Inputs) => {
    const i = inputsOf('B4-5.sh2', inputs, ['gross_weight_lb', 'range_nm', 'drag_index']);
    const fig = loadFigure('B4-5.sh2');
    const { outputs } = exactOf((ctx) =>
      shortRange(ctx, fig, 'b4-5.sh2', {
        grossWeightLb: i.gross_weight_lb,
        rangeNm: i.range_nm,
        dragIndex: i.drag_index,
      }),
    );
    return {
      best_altitude_ft: outputs.bestAltitudeFt,
      fuel_lb: outputs.fuelLb,
      descent_range_nm: outputs.descentRangeNm,
    };
  },
  'B6-1.sh1': (inputs: Inputs) => {
    const i = descentInputs('B6-1.sh1', inputs);
    const fig = loadFigure('B6-1.sh1');
    const range = exactOf((ctx) => maxRangeDescentRange(ctx, fig, i)).outputs;
    const speed = exactOf((ctx) => maxRangeDescentSpeed(ctx, fig, i)).outputs;
    return { range_nm: range.rangeNm, descent_kias: speed.kias };
  },
  'B6-1.sh2': (inputs: Inputs) => {
    const i = descentInputs('B6-1.sh2', inputs);
    const fig = loadFigure('B6-1.sh2');
    const { outputs } = exactOf((ctx) => maxRangeDescentFuelTime(ctx, fig, i));
    return { fuel_lb: outputs.fuelLb, time_min: outputs.timeMin };
  },
  'B6-2': (inputs: Inputs) => {
    const i = descentInputs('B6-2', inputs);
    const fig = loadFigure('B6-2');
    const { outputs } = exactOf((ctx) => penetrationDescent(ctx, fig, i));
    return { fuel_lb: outputs.fuelLb, range_nm: outputs.rangeNm, time_min: outputs.timeMin };
  },
  'B6-3': (inputs: Inputs) => {
    const i = inputsOf('B6-3', inputs, ['kias', 'altitude_ft', 'gross_weight_lb', 'drag_index']);
    const fig = loadFigure('B6-3');
    const { outputs } = exactOf((ctx) =>
      engineOutDescent(ctx, fig, {
        kias: i.kias,
        altitudeFt: i.altitude_ft,
        grossWeightLb: i.gross_weight_lb,
        dragIndex: i.drag_index,
      }),
    );
    return { time_min: outputs.timeMin, distance_nm: outputs.distanceNm };
  },
});
