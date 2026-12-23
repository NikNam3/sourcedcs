'use strict';

// Whether there is room for one more flight on a route, read from where the flights are and what their strips say (nothing
// here is kept). Pure.
//   - what a flight will still cross, and when, from its cleared route at the speed it flies now
//   - the Positions flights hold for: a new one would only join the hold
//   - where the flights are wanted: the sectors of the asked Center that humans work, the whole Center while none does
//   - how many flights will be there together

const { legsOver } = require('../flight/along.js');
const { onwardFixes } = require('../flight/cleared-path.js');
const { stretches } = require('./stretches.js');

const AHEAD_NM = 800;
const STEP_NM = 10;
const SLOWEST_KT = 100;

/**
 * @param {{ facts, track: { lat, lon, altFt, courseDeg, groundSpeedKt, flown }, pointOf(name), ownersAt(point) }} q
 * @returns {Array<{ ownerPositionIds: string[], fromS: number, toS: number }>} the sectors ahead in order, seconds from now
 */
function aheadOf({ facts, track, pointOf, ownersAt }) {
  const places = onwardFixes(facts, track.flown, pointOf).map(pointOf).filter(Boolean);
  const sPerNm = 3600 / Math.max(track.groundSpeedKt ?? 0, SLOWEST_KT);
  return [...stretches(legsOver(track, places, track.courseDeg), track.altFt, ownersAt, AHEAD_NM, STEP_NM)]
    .filter(s => s.facilityId !== null).map(s => ({ ownerPositionIds: s.ownerPositionIds, fromS: s.fromNm * sPerNm, toS: s.toNm * sPerNm }));
}

/** The Position a flight holds for, or null: the first ahead that is not its holder's, once it has come into its holder's. */
function heldFor({ facts, ahead }) {
  if (facts.lateral.state !== 'HOLDING') return null;
  const isHolders = (s) => s.ownerPositionIds.includes(facts.control.values.holder);
  return ahead.slice(Math.max(ahead.findIndex(isHolders), 0)).find(s => !isHolders(s))?.ownerPositionIds[0] ?? null;
}

/** The Positions of the Facility the traffic is for: the ones a human works, all of them while none is. */
function aimOf({ facilityId, directory, whoWorks }) {
  const all = directory.positionsOf(facilityId);
  const staffed = all.filter(p => whoWorks(p) === 'HUMAN');
  return staffed.length ? staffed : all;
}

/** The most of `spans` that run together at one moment of `span`. */
function mostDuring(spans, span) {
  const moments = [span.fromS, ...spans.map(s => s.fromS).filter(t => t > span.fromS && t < span.toS)];
  return Math.max(...moments.map(t => spans.filter(s => s.fromS <= t && t < s.toS).length));
}

module.exports = { aheadOf, heldFor, aimOf, mostDuring };
