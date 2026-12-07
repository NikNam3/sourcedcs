'use strict';

// The diff of two field-description maps (docs/wip/DES-STATE-MODEL.md §5.7: "sent as diffs", H197; STATE-MODEL-PLAN-S2
// Task 6). A map is `{ [subjectId]: { [hat]: Options } }` (options.js). The diff names only what changed:
//   { [subjectId]: null }                         the subject went
//   { [subjectId]: { [hat]: null } }              the hat went (signed off, or the flight no longer shown to it)
//   { [subjectId]: { [hat]: { [fact]: Description | null, requests?: RequestCue[] } } }
// A new subject or hat comes whole; a changed fact comes as its new Description (null when it went); `requests` comes
// whole when the list changed. Nothing unchanged appears, and two equal maps give `{}`. Pure: the inputs are not changed,
// and the answer shares the Descriptions of `next`.

const { sameValues } = require('./facts/values-check.js');
const { compareIds } = require('./requests.js');

const REQUESTS = 'requests';
const isPlain = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const tableOf = (x) => (isPlain(x) ? x : {});

/** The keys of both tables, each once, in natural id order (requests.js compareIds). */
const keysOf = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].sort(compareIds);

/** The changed parts of one hat's Options, or null when nothing changed. */
function diffHat(prev, next) {
  const out = {};
  for (const key of keysOf(prev, next)) {
    const had = Object.hasOwn(prev, key);
    const has = Object.hasOwn(next, key);
    if (had && has && sameValues(prev[key], next[key])) continue;
    out[key] = has ? next[key] : (key === REQUESTS ? [] : null);
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** The changed hats of one subject, or null when nothing changed. */
function diffSubject(prev, next) {
  const out = {};
  for (const hat of keysOf(prev, next)) {
    if (!Object.hasOwn(next, hat)) out[hat] = null;
    else if (!Object.hasOwn(prev, hat)) out[hat] = next[hat];
    else {
      const d = diffHat(tableOf(prev[hat]), tableOf(next[hat]));
      if (d !== null) out[hat] = d;
    }
  }
  return Object.keys(out).length > 0 ? out : null;
}

/**
 * @param {object|null|undefined} prev `{ [subjectId]: { [hat]: Options } }` sent last (none: `{}`)
 * @param {object|null|undefined} next the same, now
 * @returns {object} the diff (see the head of this file)
 */
function diffOptions(prev, next) {
  const before = tableOf(prev);
  const after = tableOf(next);
  const out = {};
  for (const id of keysOf(before, after)) {
    if (!Object.hasOwn(after, id)) out[id] = null;
    else if (!Object.hasOwn(before, id)) out[id] = after[id];
    else {
      const d = diffSubject(tableOf(before[id]), tableOf(after[id]));
      if (d !== null) out[id] = d;
    }
  }
  return out;
}

module.exports = { diffOptions };
