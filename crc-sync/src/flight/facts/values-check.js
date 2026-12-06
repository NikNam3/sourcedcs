'use strict';

// Small shape checks the fact modules' persist.check share (docs/wip/DES-STATE-MODEL.md §5.9: unknown data stops
// start-up with the file and the reason). Each answers why a value does not fit, or null.

/** Why `values` does not carry exactly `keys`, or null. */
function keysProblem(values, keys) {
  for (const k of keys) if (!Object.hasOwn(values, k)) return `values misses ${k}`;
  for (const k of Object.keys(values)) if (!keys.includes(k)) return `values has unknown ${k}`;
  return null;
}

/** Why `x` is neither null nor one of `allowed`, or null. */
function oneOfOrNull(name, x, allowed) {
  return x === null || allowed.includes(x) ? null : `${name} ${JSON.stringify(x)} is not one of ${allowed.join(' ')}`;
}

/** Why `x` is neither null nor a non-empty string, or null. */
function textOrNull(name, x) {
  return x === null || (typeof x === 'string' && x !== '') ? null : `${name} is not a non-empty string or null`;
}

/** Why `x` is neither null nor a finite number, or null. */
function numberOrNull(name, x) {
  return x === null || Number.isFinite(x) ? null : `${name} is not a number or null`;
}

/** The first problem of a list of checks, or null. */
const firstProblem = (...problems) => problems.find(p => p) ?? null;

module.exports = { keysProblem, oneOfOrNull, textOrNull, numberOrNull, firstProblem };
