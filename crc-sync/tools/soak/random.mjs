// The soak's dice: the same run for the same seed.
import { seeded } from '../../tests/helpers/traffic-kit.mjs';

export function createRandom(seed) {
  const next = seeded(seed);
  return {
    next,
    chance: (p) => next() < p,
    pick: (list) => list[Math.floor(next() * list.length)],
    between: (lo, hi) => lo + next() * (hi - lo),
  };
}
