/**
 * The sample runners' shared parts: the spec's snake_case inputs (`Inputs`), a runner's shape (`Runner`) and
 * `inputsOf`, which reads the inputs a runner names and throws on any other. The runners are in the `sample-runners-*`
 * files, one per part of the manual; `sample-runners.ts` builds the table.
 */
import type { Read } from '../../src/core/result.ts';

import type { SampleProblem } from './specs.ts';

export type Inputs = SampleProblem['inputs'];
export type Runner = (inputs: Inputs) => Record<string, Read<number>>;

/** Reads the sample's inputs: `numbers` required, `flags` optional (false when absent); any other key throws. */
export function inputsOf<N extends string, F extends string>(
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
