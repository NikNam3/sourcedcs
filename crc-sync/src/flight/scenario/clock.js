'use strict';

// The scenario clock (STATE-MODEL-PLAN-S1 Task 16; questions.md Q30; ADR 0079): a scenario's `now` and each step's
// `at` are Zulu times of day, `HH:MM` or `HH:MM:SS`, on the scenario's `date` (`YYYY-MM-DD`, default 1970-01-01, which
// is fine since the fixture fakes daylight). Mission time is epoch milliseconds. Pure arithmetic: no Date (the purity
// guard), the day number comes from the civil-calendar formula.

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const TIME_RE = /^(\d{2}):(\d{2})(?::(\d{2}))?$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Days from 1970-01-01 to the civil date y-m-d (proleptic Gregorian; H. Hinnant's days_from_civil). */
function daysFromCivil(y, m, d) {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/**
 * @param {string|undefined} date `YYYY-MM-DD`, or undefined for 1970-01-01
 * @returns {number} the epoch ms of that day's 00:00Z
 * @throws on a malformed date (a scenario file error)
 */
function dayStart(date) {
  if (date === undefined) return 0;
  const m = typeof date === 'string' ? DATE_RE.exec(date) : null;
  const [y, mo, d] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [];
  if (!m || mo < 1 || mo > 12 || d < 1 || d > 31) throw new Error(`scenario: date ${JSON.stringify(date)} is not YYYY-MM-DD`);
  return daysFromCivil(y, mo, d) * DAY;
}

/**
 * @param {string} time `HH:MM` or `HH:MM:SS`
 * @param {number} start the day's 00:00Z (dayStart)
 * @returns {number} mission epoch ms
 * @throws on a malformed time
 */
function instant(time, start) {
  const m = typeof time === 'string' ? TIME_RE.exec(time) : null;
  const [h, min, s] = m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : [];
  if (!m || h > 23 || min > 59 || s > 59) throw new Error(`scenario: time ${JSON.stringify(time)} is not HH:MM[:SS]`);
  return start + h * HOUR + min * MINUTE + s * SECOND;
}

module.exports = { DAY, dayStart, instant };
