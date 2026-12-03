'use strict';

// A filed plan's two time bases (DES-V26 §3.2), converted here and nowhere else. The plan's `depTime` is real-world
// Zulu (pilots file before a session, in real time): posting, the post window and the purge read it against the wall
// clock. The Board shows mission time (docs/adr/0079): missionMs = realMs + (missionNow - wallNow), recomputed when that
// offset moves by RESHIFT_MS or more (a pause, a mission time jump). Pure: callers pass both clocks' now.

const { resolveZuluHhmm, parseZuluHhmm } = require('../zulu-time');

/** The offset change that re-shifts a posted plan's mission-time P-time. */
const RESHIFT_MS = 60000;

// DOF/YYMMDD from field 18 as a UTC date, or null: a copy of sot/src/domains/flight-plans/validate.ts parseDof (no
// cross-service import).
function parseDof(otherInfo) {
  const m = /\bDOF\/(\d{2})(\d{2})(\d{2})\b/i.exec(String(otherInfo == null ? '' : otherInfo));
  if (m === null) return null;
  return Date.UTC(2000 + parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
}

/**
 * The plan's proposed departure as real-world epoch ms. DOF dates the HHMM; without one, the occurrence nearest the
 * filing time (`amendedAt` for an amended plan, else `submittedAt`), so it is fixed once and never rolls to the next
 * day. Null when `depTime` is not a time of day or there is nothing to date it by.
 * @returns {number|null}
 */
function realDepartureMs(plan) {
  const t = parseZuluHhmm(plan.depTime);
  if (!t) return null;
  const dof = parseDof(plan.otherInfo);
  if (dof !== null) return dof + (t.hh * 60 + t.mm) * 60000;
  const filedAt = Date.parse(plan.amendedAt || plan.submittedAt);
  return Number.isFinite(filedAt) ? resolveZuluHhmm(plan.depTime, filedAt) : null;
}

/** Real-world epoch ms as mission time. */
function toMissionMs(realMs, wallNow, missionNow) {
  return realMs + (missionNow - wallNow);
}

/** Mission-time epoch ms as real-world time. */
function toRealMs(missionMs, wallNow, missionNow) {
  return missionMs - (missionNow - wallNow);
}

module.exports = { RESHIFT_MS, realDepartureMs, toMissionMs, toRealMs };
