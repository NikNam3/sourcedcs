'use strict';

// A filed plan's two time bases (DES-V26 §3.2), converted here and nowhere else. The plan's `depTime` is real-world
// Zulu (pilots file before a session, in real time): posting, the post window and the purge read it against the wall
// clock. The Board shows mission time (docs/adr/0079): missionMs = realMs + (missionNow - wallNow), recomputed when that
// offset moves by RESHIFT_MS or more (a pause, a mission time jump). Pure: callers pass both clocks' now.

const { parseZuluHhmm } = require('../zulu-time');

/** The offset change that re-shifts a posted plan's mission-time P-time. */
const RESHIFT_MS = 60000;
/** A plan without DOF filed this long after its time of day is still today's (filed a few minutes late for "now"). */
const LATE_FILING_MS = 30 * 60000;
const DAY_MS = 24 * 60 * 60000;

// DOF/YYMMDD from field 18 as a UTC date, or null: a copy of sot/src/domains/flight-plans/validate.ts parseDof (no
// cross-service import).
function parseDof(otherInfo) {
  const m = /\bDOF\/(\d{2})(\d{2})(\d{2})\b/i.exec(String(otherInfo == null ? '' : otherInfo));
  if (m === null) return null;
  return Date.UTC(2000 + parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
}

/**
 * The plan's proposed departure as real-world epoch ms. DOF dates the HHMM; without one, the next occurrence of the
 * HHMM at or after the filing time (`amendedAt` for an amended plan, else `submittedAt`) less LATE_FILING_MS (DES-V26
 * §3.2), so it is fixed once and never rolls to the next day. Null when `depTime` is not a time of day or there is
 * nothing to date it by.
 * @returns {number|null}
 */
function realDepartureMs(plan) {
  const t = parseZuluHhmm(plan.depTime);
  if (!t) return null;
  const minuteOfDay = (t.hh * 60 + t.mm) * 60000;
  const dof = parseDof(plan.otherInfo);
  if (dof !== null) return dof + minuteOfDay;
  const filedAt = Date.parse(plan.amendedAt || plan.submittedAt);
  if (!Number.isFinite(filedAt)) return null;
  const from = filedAt - LATE_FILING_MS;
  const sameDay = from - (from % DAY_MS) + minuteOfDay;
  return sameDay >= from ? sameDay : sameDay + DAY_MS;
}

/** Real-world epoch ms as mission time. */
function toMissionMs(realMs, wallNow, missionNow) {
  return realMs + (missionNow - wallNow);
}

/** Mission-time epoch ms as real-world time. */
function toRealMs(missionMs, wallNow, missionNow) {
  return missionMs - (missionNow - wallNow);
}

/** Real-world epoch ms as the mission clock's HHMM Zulu, or '' (not a time). For the CreateStrip lookup's seed. */
function toMissionHhmm(realMs, wallNow, missionNow) {
  if (!Number.isFinite(realMs)) return '';
  const d = new Date(toMissionMs(realMs, wallNow, missionNow));
  return String(d.getUTCHours()).padStart(2, '0') + String(d.getUTCMinutes()).padStart(2, '0');
}

module.exports = { RESHIFT_MS, LATE_FILING_MS, realDepartureMs, toMissionMs, toRealMs, toMissionHhmm };
