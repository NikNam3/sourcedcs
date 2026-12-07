/**
 * The sample runners of Part 4 (cruise, B4): one per chart spec with sample problems.
 */
import { optimumCruise } from '../../src/core/figures/b4-1.ts';
import { cruiseAtSpeed, cruiseIndex, cruiseSchedule, type CruiseIndex } from '../../src/core/figures/b4-3.ts';
import { divert, loiter } from '../../src/core/figures/b4-4.ts';
import { shortRange } from '../../src/core/figures/b4-5.ts';
import type { Read } from '../../src/core/result.ts';

import { exactOf } from './chain.ts';
import { loadFigure, loadFigureSet } from './data.ts';
import { inputsOf, type Inputs, type Runner } from './sample-inputs.ts';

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

export const CRUISE_RUNNERS: Readonly<Record<string, Runner>> = {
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
  'B4-3.sh37': (inputs: Inputs) => cruiseRunner('B4-3.sh37', inputs),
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
};
