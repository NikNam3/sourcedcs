'use strict';

// Sunrise and sunset (docs/wip/DES-STATE-MODEL.md §5.2 surface: "sunrise and sunset come from the field's position and
// the mission date"; 7110.65 3-9-4's day and night LUAW rules; STATE-MODEL-PLAN-S1 Task 13). NOAA's solar position
// equations (the NOAA Solar Calculator: Meeus, "Astronomical Algorithms"), zenith 90.833° (34' of refraction and the
// sun's 16' radius). Pure: times are milliseconds since the epoch, UTC, as the mission clock gives them (ADR 0079); no
// Date. Stage 2's Lookups.daylight(field, now) calls daylight() with the field's position.

const DAY_MS = 86400000;
const MIN_MS = 60000;
const ZENITH = 90.833;
const RAD = Math.PI / 180;

const sin = (deg) => Math.sin(deg * RAD);
const cos = (deg) => Math.cos(deg * RAD);
const mod360 = (deg) => ((deg % 360) + 360) % 360;

/** The sun's declination (deg) and the equation of time (min) at `ms` (NOAA). */
function solar(ms) {
  const t = (ms / DAY_MS + 2440587.5 - 2451545) / 36525;
  const l0 = mod360(280.46646 + t * (36000.76983 + t * 0.0003032));
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const c = sin(m) * (1.914602 - t * (0.004817 + 0.000014 * t)) + sin(2 * m) * (0.019993 - 0.000101 * t) + sin(3 * m) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const lambda = l0 + c - 0.00569 - 0.00478 * sin(omega);
  const obliquity = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 + 0.00256 * cos(omega);
  const decl = Math.asin(sin(obliquity) * sin(lambda)) / RAD;
  const y = Math.tan((obliquity / 2) * RAD) ** 2;
  const eqTime = 4 * (y * sin(2 * l0) - 2 * e * sin(m) + 4 * e * y * sin(m) * cos(2 * l0)
    - 0.5 * y * y * sin(4 * l0) - 1.25 * e * e * sin(2 * m)) / RAD;
  return { decl, eqTime };
}

/** cos of the hour angle at the horizon: > 1 the sun stays below it, < -1 above it. */
const cosHourAngle = (lat, decl) => (cos(ZENITH) - sin(lat) * sin(decl)) / (cos(lat) * cos(decl));

/** The time of solar noon (when `sign` is 0), sunrise (-1) or sunset (+1) near `ms`, or the polar answer. */
function event(lat, lon, dayStart, ms, sign) {
  const { decl, eqTime } = solar(ms);
  const ch = cosHourAngle(lat, decl);
  if (ch > 1) return { always: 'NIGHT' };
  if (ch < -1) return { always: 'DAY' };
  const ha = Math.acos(ch) / RAD;
  return { ms: dayStart + (720 - 4 * lon - eqTime + sign * 4 * ha) * MIN_MS };
}

/**
 * Sunrise and sunset of the UTC day that holds `dayMs`, at `latDeg` (north +) and `lonDeg` (east +).
 * @returns {{ riseMs: number, setMs: number } | { always: 'DAY'|'NIGHT' }} rise and set may fall outside that UTC day
 *          (far east or west); the polar answer is taken at solar noon
 */
function sunTimes(latDeg, lonDeg, dayMs) {
  const dayStart = Math.floor(dayMs / DAY_MS) * DAY_MS;
  const noon = dayStart + (720 - 4 * lonDeg) * MIN_MS;
  const polar = event(latDeg, lonDeg, dayStart, noon, -1);
  if (polar.always) return polar;
  // NOAA's refinement: each event again at its own time (the declination moves through the day)
  const at = (sign, first) => {
    const again = event(latDeg, lonDeg, dayStart, first, sign);
    return again.always ? first : again.ms;
  };
  const rise = at(-1, polar.ms);
  const firstSet = event(latDeg, lonDeg, dayStart, noon, 1).ms;
  return { riseMs: Math.round(rise), setMs: Math.round(at(1, firstSet)) };
}

/**
 * DAY between sunrise and sunset, else NIGHT. The UTC days before and after are asked too, so a place far east or west,
 * whose daylight crosses midnight UTC, answers right.
 * @returns {'DAY'|'NIGHT'}
 */
function daylight(latDeg, lonDeg, ms) {
  const today = sunTimes(latDeg, lonDeg, ms);
  if (today.always) return today.always;
  for (const d of [-1, 0, 1]) {
    const s = d === 0 ? today : sunTimes(latDeg, lonDeg, ms + d * DAY_MS);
    if (!s.always && ms >= s.riseMs && ms < s.setMs) return 'DAY';
  }
  return 'NIGHT';
}

/** The first sunrise and the first sunset after `ms`, or null in a polar day or night. */
function sunAfter(latDeg, lonDeg, ms) {
  const days = [0, 1].map(d => sunTimes(latDeg, lonDeg, ms + d * DAY_MS));
  const after = (key) => days.map(day => day[key]).find(t => t > ms) ?? null;
  return { riseMs: after('riseMs'), setMs: after('setMs') };
}

module.exports = { sunTimes, sunAfter, daylight };
