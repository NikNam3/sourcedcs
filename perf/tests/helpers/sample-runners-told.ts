/**
 * The sample runners of Part 2 (takeoff, B2) and Part 7 (landing, B7): one per chart spec with sample problems.
 */
import { takeoffFactor } from '../../src/core/figures/b2-1.ts';
import { takeoffSpeed } from '../../src/core/figures/b2-2.ts';
import { takeoffDistance } from '../../src/core/figures/b2-3.ts';
import { accelCheckSpeed } from '../../src/core/figures/b2-4.ts';
import { refusalNonAbDry, refusalNonAbSnowIcy, refusalNonAbWet } from '../../src/core/figures/b2-5.ts';
import { refusalAbDry, refusalAbSnowIcy, refusalAbWet } from '../../src/core/figures/b2-6.ts';
import { landingSpeed } from '../../src/core/figures/b7-1.ts';
import { groundRollCorrected, groundRollUncorrected } from '../../src/core/figures/b7-2.ts';
import type { RefusalInputs } from '../../src/core/figures/refusal-speed.ts';

import { exactOf } from './chain.ts';
import { loadFigure } from './data.ts';
import { inputsOf, type Inputs, type Runner } from './sample-inputs.ts';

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

export const TOLD_RUNNERS: Readonly<Record<string, Runner>> = {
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
};
