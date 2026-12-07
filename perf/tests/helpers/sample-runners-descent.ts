/**
 * The sample runners of Part 6 (descent, B6): one per chart spec with sample problems.
 */
import {
  maxRangeDescentFuelTime,
  maxRangeDescentRange,
  maxRangeDescentSpeed,
  type DescentInputs,
} from '../../src/core/figures/b6-1.ts';
import { penetrationDescent } from '../../src/core/figures/b6-2.ts';
import { engineOutDescent } from '../../src/core/figures/b6-3.ts';

import { exactOf } from './chain.ts';
import { loadFigure } from './data.ts';
import { inputsOf, type Inputs, type Runner } from './sample-inputs.ts';

const DESCENT_INPUTS = ['altitude_ft', 'drag_index', 'gross_weight_lb'] as const;

/** The descent charts' inputs (B6-1, B6-2). */
function descentInputs(spec: string, inputs: Inputs): DescentInputs {
  const i = inputsOf(spec, inputs, DESCENT_INPUTS);
  return { altitudeFt: i.altitude_ft, dragIndex: i.drag_index, grossWeightLb: i.gross_weight_lb };
}

export const DESCENT_RUNNERS: Readonly<Record<string, Runner>> = {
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
};
