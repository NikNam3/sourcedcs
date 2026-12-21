'use strict';

// World inputs a runtime producer applies on its own (the release revert, store/release-revert.js; the runway in use from
// the wind, runway-from-wind.js; the ATIS, atis/loop.js): each runs on a tick and may be refused, so a refusal is warned
// once per subject and refusal code (mid-review R2 M9), not on every tick. The mark clears when an input for the subject
// passes, or when the subject leaves the producer's `keep` list (its inputs' subjects unless it names a wider one: the
// release revert keeps every REQUIRED end, so a refusal is not warned again while the end stays REQUIRED).

/**
 * @returns {{ first(subjectId, code): boolean, passed(subjectId): void, keepOnly(subjectIds: string[]): void }} `first`
 *          answers true (and marks it) the first time `subjectId` is refused with `code`
 */
function createInputWarnings() {
  const warned = new Map();
  return {
    first(subjectId, code) {
      if (warned.get(subjectId) === code) return false;
      warned.set(subjectId, code);
      return true;
    },
    passed: (subjectId) => { warned.delete(subjectId); },
    keepOnly(subjectIds) {
      const keep = new Set(subjectIds);
      for (const id of [...warned.keys()]) if (!keep.has(id)) warned.delete(id);
    },
  };
}

/**
 * Applies a producer's inputs, a refusal warned once (see the head).
 * @param {{ apply: (input) => { ok, item?, refusal? }, log: { warn }, what: string }} d `what` names the producer in the log
 * @returns {{ run(inputs: object[], keep?: string[]): object[] }} the items of the inputs that passed
 */
function createWorldApplier({ apply, log, what }) {
  const warnings = createInputWarnings();
  return {
    run(inputs, keep = inputs.map(i => i.subjectId)) {
      warnings.keepOnly(keep);
      const done = [];
      for (const input of inputs) {
        const out = apply(input);
        if (out.ok) {
          done.push(out.item);
          warnings.passed(input.subjectId);
        } else if (warnings.first(input.subjectId, out.refusal.refusal)) {
          log.warn(`${what} refused`, { subject: input.subjectId, refusal: out.refusal.refusal, detail: out.refusal.detail });
        }
      }
      return done;
    },
  };
}

module.exports = { createInputWarnings, createWorldApplier };
