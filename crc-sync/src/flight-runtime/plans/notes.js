'use strict';

// The PLAN CHANGED / PLAN CANCELLED note of a linked flight (ADR 0175 §4 and ruling I2; questions.md Q39;
// STATE-MODEL-PLAN-S2 Task 11). The note is derived, never stored on the record or the view: `planNote` is read off the
// plan link (`store.planLinks`, `{ flightId, noted, acked, rerouted, consumed }`).
//   version   `{ realDepUtc, aircraftId, amendedAt, gone }` of the plan as the SOT last gave it (gone: no longer filed)
//   acked     the version a controller worked: taken when the first controller item lands on the flight (the plan as
//             it stood when the flight was first touched, ADR 0175 §5 "pinned"), and moved to the noted version by the
//             controller item that acknowledges a note (I2)
//   noted     the version a note is raised for: a fresh answer whose version differs from `acked`; it is cleared when the
//             plan comes back to `acked` or a controller item acknowledges it
// Pure.

const { realDepartureMs } = require('../../efsp/plan-post/plan-time.js');

const KEYS = Object.freeze(['realDepUtc', 'aircraftId', 'amendedAt', 'gone']);
const GONE = Object.freeze({ realDepUtc: null, aircraftId: null, amendedAt: null, gone: true });

/** The version of a cache entry (`{ plan, gone }`), or null with no entry. */
function versionOf(entry) {
  if (!entry) return null;
  if (entry.gone) return { ...GONE };
  const p = entry.plan;
  return { realDepUtc: realDepartureMs(p), aircraftId: p.aircraftId ?? null, amendedAt: p.amendedAt ?? null, gone: false };
}

/** Whether two versions are the same plan as filed; null is no version and never the same. */
const sameVersion = (a, b) => !!a && !!b && KEYS.every(k => (a[k] ?? null) === (b[k] ?? null));

/** The note a link carries: 'CANCELLED' for a gone plan, 'CHANGED' for another version, else null. */
const noteOf = (link) => (link && link.noted ? (link.noted.gone ? 'CANCELLED' : 'CHANGED') : null);

/**
 * The link's next `{ acked, noted }` for the plan's version `v` on a touched flight, or null when it stays as it is.
 * With no `acked` yet (touched while the plan was not known, after a restart) `v` becomes the baseline.
 */
function noteOnAnswer(link, v) {
  if (!v) return null;
  if (link.acked === null && link.noted === null) return { acked: v, noted: null };
  const noted = sameVersion(v, link.acked) ? null : v;
  if (noted === null ? link.noted === null : sameVersion(noted, link.noted)) return null;
  return { acked: link.acked, noted };
}

/** The link's next `{ acked, noted }` for a controller item on the flight (I2), or null. `v`: the plan's version now. */
function noteOnEntry(link, v) {
  if (link.noted !== null) return { acked: link.noted, noted: null };
  if (link.acked === null && v) return { acked: v, noted: null };
  return null;
}

module.exports = { GONE, versionOf, sameVersion, noteOf, noteOnAnswer, noteOnEntry };
