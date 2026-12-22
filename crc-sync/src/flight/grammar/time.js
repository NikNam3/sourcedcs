'use strict';

// Typed times and @-words, shared by every grammar (questions.md Q5; ADR 0079 "Entering times"). Pure arithmetic on
// mission time, in-game Zulu epoch milliseconds (ctx.now); no clock is read.
//   hhmmToMs('0010', now)    the instant with that UTC hour and minute nearest `now`, in [now - 12 h, now + 12 h):
//                            an EFC 0010 typed at 2350 is tomorrow, a 2350 typed at 0010 is yesterday
//   hhmmAfter('0010', t)     the first instant with that hour and minute at or after `t`, in [t, t + 24 h): a void
//                            time belongs to its release time (REL @2350 VOID 0010 voids 20 minutes later; final review 1 #8)
//   atWord('@120', l, now)   { atAltFt: 12000 }   three digits: an altitude in hundreds of feet
//   atWord('@0010', l, now)  { atTime: ms }       four digits: a time, as hhmmToMs
//   atWord('@TARSU', l, now) { atFix: 'TARSU' }   anything else: a fix the lookups know, else UNKNOWN_FIX
// The answers are the control triggers of the shared shapes (`Trigger`), so a grammar passes them on as they are.

const { refuse } = require('../refusal.js');

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const HALF_DAY = DAY / 2;

/**
 * @param {string} hhmm four digits, 0000-2359
 * @param {number} now mission epoch ms
 * @returns {number|null} the instant, or null when `hhmm` is not a time (or `now` not a number)
 */
function hhmmToMs(hhmm, now) {
  if (typeof hhmm !== 'string' || !/^\d{4}$/.test(hhmm) || !Number.isFinite(now)) return null;
  const h = Number(hhmm.slice(0, 2));
  const m = Number(hhmm.slice(2));
  if (h > 23 || m > 59) return null;
  const dayStart = now - (((now % DAY) + DAY) % DAY);
  const t = dayStart + h * HOUR + m * MINUTE;      // t - now is within (-1 day, +1 day): one shift at most
  if (t < now - HALF_DAY) return t + DAY;
  if (t >= now + HALF_DAY) return t - DAY;
  return t;
}

/**
 * @param {string} hhmm four digits, 0000-2359
 * @param {number} t mission epoch ms (a release time)
 * @returns {number|null} the first such instant at or after `t`, or null
 */
const hhmmAfter = (hhmm, t) => (Number.isFinite(t) ? hhmmToMs(hhmm, t + HALF_DAY) : null);

/**
 * @param {string} word the typed word, `@` first
 * @param {{ isFix(name: string): boolean }} lookups
 * @param {number} now mission epoch ms, for a time
 * @returns {{ atAltFt: number } | { atTime: number } | { atFix: string } | { refusal: string, detail: string }}
 *          BAD_ARGS for a word without `@`, nothing after it, or four digits that are not a time; UNKNOWN_FIX
 */
function atWord(word, lookups, now) {
  if (typeof word !== 'string' || !word.startsWith('@')) return refuse('BAD_ARGS', { detail: `not an @ word: ${word}` });
  const rest = word.slice(1);
  if (!rest) return refuse('BAD_ARGS', { detail: 'nothing after @' });
  if (/^\d{3}$/.test(rest)) return { atAltFt: Number(rest) * 100 };
  if (/^\d{4}$/.test(rest)) {
    const ms = hhmmToMs(rest, now);
    return ms === null ? refuse('BAD_ARGS', { detail: `not a time: ${rest}` }) : { atTime: ms };
  }
  return lookups.isFix(rest) ? { atFix: rest } : refuse('UNKNOWN_FIX', { detail: rest });
}

module.exports = { hhmmToMs, hhmmAfter, atWord };
