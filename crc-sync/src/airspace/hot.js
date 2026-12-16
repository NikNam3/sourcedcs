'use strict';

// Which blocks are hot (docs/wip/DES-AIRSPACE.md §3.1): a block is hot exactly while a booking of it runs, and nothing
// stores that. Bookings as bookings.js hands them out, in real milliseconds. Pure.

const { bandsMeet } = require('./limits.js');

const byStart = (a, b) => a.startMs - b.startMs;

/** The bookings running at `nowMs`, from the start up to the end. */
const runningAt = (bookings, nowMs) => bookings.filter(b => b.startMs <= nowMs && nowMs < b.endMs);

/** The bookings still to start, the next one first. */
const comingAt = (bookings, nowMs) => bookings.filter(b => b.startMs > nowMs).sort(byStart);

/**
 * The first booking that stands in the way of `wanted`: both times and blocks overlap. A shared edge of altitude is in the way, a shared time is not.
 * @param {Booking[]} bookings of one area
 * @param {{ startMs: number, endMs: number, floor: Limit, ceiling: Limit }} wanted
 * @param {string} [exceptId] the booking being changed
 * @returns {Booking|null}
 */
function clashOf(bookings, wanted, exceptId) {
  return [...bookings].sort(byStart)
    .find(b => b.id !== exceptId && b.startMs < wanted.endMs && wanted.startMs < b.endMs && bandsMeet(b, wanted)) ?? null;
}

module.exports = { runningAt, comingAt, clashOf };
