'use strict';

// The wind over the deck, and the course and speed that make it right (design §5, "Course into the wind"). Pure.
//   Wind { fromDeg, kt, gustKt }   true, where it comes FROM, at deck height (measured: more there than the mission's ground
//                                  wind); `gustKt` is what a gust adds
//   deckDeg                        how far the landing area points left of the bow (the facility file's `landingAreaDeg`)
// The wanted wind blows straight down the landing area, so she steers right of the true wind by asin(target * sin deckDeg / wind).
// It is always a headwind (human): a course is allowed only with the least wind down the landing area and little across it, in a
// gust too.

const { norm } = require('../flight-runtime/nav.js');
const { SHIP } = require('./tuning.js');

const RAD = Math.PI / 180;
const SLACK_KT = 0.1; // of rounding
// how far a course is bent from the best one, both ways: fine near it, coarse beyond
const BENDS = Object.freeze([0, 5, 10, 15, 20, ...Array.from({ length: 16 }, (_, i) => 30 + 10 * i)]);
const KT_COST = 8; // degrees of bend that one knot less headwind is worth (local)

/**
 * @param {{ courseDeg, kt }} ship @param {Wind} wind @param {number} deckDeg @param {number} [gustKt] added to the mean
 * @returns {{ kt, relDeg, alongKt, crossKt }|null} `relDeg` right of the bow, `alongKt` down the landing area (from ahead above
 *   0), `crossKt` across it (from the right above 0); null when the wind or her motion is unknown
 */
function deckWind(ship, wind, deckDeg, gustKt = 0) {
  if (!wind || !ship) return null;
  const kt = wind.kt + gustKt;
  const north = kt * Math.cos(wind.fromDeg * RAD) + ship.kt * Math.cos(ship.courseDeg * RAD);
  const east = kt * Math.sin(wind.fromDeg * RAD) + ship.kt * Math.sin(ship.courseDeg * RAD);
  const over = Math.hypot(north, east);
  const relDeg = norm(Math.atan2(east, north) / RAD - ship.courseDeg);
  const toLandingArea = (relDeg + deckDeg) * RAD;
  return { kt: over, relDeg, alongKt: over * Math.cos(toLandingArea), crossKt: over * Math.sin(toLandingArea) };
}

/** Do jets have the wind they need (state page C4), give or take `slackKt`? null when it is unknown. */
const isWindRight = (over, minWindKt, slackKt = SLACK_KT) => (over ? over.alongKt >= minWindKt - slackKt && Math.abs(over.crossKt) <= SHIP.maxCrossKt + slackKt : null);

/** The speed that gives `targetKt` down the landing area on a course `offDeg` right of the wind. */
function speedFor(targetKt, wind, offDeg, deckDeg) {
  const off = offDeg * RAD;
  const deck = deckDeg * RAD;
  const kt = (targetKt - wind.kt * Math.sin(off) * Math.sin(deck)) / Math.cos(deck) - wind.kt * Math.cos(off);
  return Math.max(SHIP.steerageKt, kt);
}

/**
 * Every allowed course and speed, the best first. The first is the best wind; the others are there for a planner that has to fit
 * a leg into the sea there is.
 * @param {Wind|null} wind
 * @param {{ deckDeg: number, minWindKt: number }} deck `minWindKt`: PRIFLY's least wind
 * @returns {Array<{ courseDeg, kt, alongKt, crossKt, cost }>|null} `cost` in degrees of bend; [] when no course gives the wind;
 *   null when the wind is unknown
 */
function coursesIntoWind(wind, { deckDeg, minWindKt }) {
  if (!wind) return null;
  const best = Math.max(SHIP.targetWindKt, minWindKt);
  const targets = [...new Set([best, ...SHIP.lessWindKt.filter(t => t > minWindKt && t < best), minWindKt])];
  const out = [];
  for (const target of targets) {
    const aimKt = Math.max(minWindKt, target - wind.gustKt * SHIP.gustShare);
    const idealDeg = wind.kt < SHIP.lightWindKt ? 0 : Math.asin(Math.min(1, aimKt * Math.sin(deckDeg * RAD) / wind.kt)) / RAD;
    for (const bend of BENDS.flatMap(b => (b === 0 || b === 180 ? [b] : [b, -b]))) {
      const kt = speedFor(aimKt, wind, idealDeg + bend, deckDeg);
      if (kt > SHIP.maxKt) continue;
      const ship = { courseDeg: norm(wind.fromDeg + idealDeg + bend), kt };
      const over = deckWind(ship, wind, deckDeg);
      if (!isWindRight(over, minWindKt) || !isWindRight(deckWind(ship, wind, deckDeg, wind.gustKt), minWindKt)) continue;
      out.push({ ...ship, alongKt: over.alongKt, crossKt: over.crossKt, cost: Math.abs(bend) + (best - target) * KT_COST });
    }
  }
  return out.sort((a, b) => a.cost - b.cost);
}

module.exports = { deckWind, isWindRight, coursesIntoWind };
