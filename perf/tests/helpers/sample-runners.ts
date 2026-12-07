/**
 * One runner per chart spec with sample problems: it maps the spec's snake_case sample inputs to the figure call,
 * runs its exact pass (`exactOf`), and maps the figure's outputs to the spec's expected keys. An input key the runner
 * does not know, or a missing one, throws: a sample must not be checked against inputs nobody passed. The runners are
 * kept per part of the manual (`sample-runners-told.ts` B2 and B7, `-climb.ts` B3, `-cruise.ts` B4, `-descent.ts`
 * B6); this file builds the one table, and a spec in two parts throws.
 */
import type { Runner } from './sample-inputs.ts';
import { CLIMB_RUNNERS } from './sample-runners-climb.ts';
import { CRUISE_RUNNERS } from './sample-runners-cruise.ts';
import { DESCENT_RUNNERS } from './sample-runners-descent.ts';
import { TOLD_RUNNERS } from './sample-runners-told.ts';

function table(parts: readonly Readonly<Record<string, Runner>>[]): Readonly<Record<string, Runner>> {
  const out: Record<string, Runner> = {};
  for (const part of parts) {
    for (const [id, runner] of Object.entries(part)) {
      if (Object.hasOwn(out, id)) throw new Error(`${id} has a sample runner in two parts`);
      out[id] = runner;
    }
  }
  return Object.freeze(out);
}

export const SAMPLE_RUNNERS: Readonly<Record<string, Runner>> = table([
  TOLD_RUNNERS,
  CLIMB_RUNNERS,
  CRUISE_RUNNERS,
  DESCENT_RUNNERS,
]);
