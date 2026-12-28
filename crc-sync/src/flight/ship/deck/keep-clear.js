'use strict';

// Where no cold jet may be parked while the deck is set for a launch, a recovery or both (docs/adr/0234). Pure, by outlines: worked out of the ship's
// drawing (plans/*.js) and what is there, no list of places.
//   roomToPark({ plan, setFor, landers, lift })   (p, type) => whether a jet of that type may be parked at p { f, r, h } by itself, others left out
//     landers   pilots who will want one of DCS's places after landing · lift   the elevator jets go below and come up by, or null
// Clear are: the catapults in use with the ground behind them; the landing area, and beside it the way from the wires to the places after landing; those places,
// as many as are needed; the spots kept for players and the ground before them; the elevator that works, and the ground before it; the rescue helicopter.

const G = require('./geometry.js');
const { TYPES } = require('./types.js');
const { circlesOf, areWheelsOn } = require('./way-room.js');

const BESIDE_M = 0.6;            // from what stands beside it
const TRACK = Object.freeze({ behindM: 17, aheadM: 125, halfM: 7.5 }); // of a jet at launch, its wings open
const AREA_UNTIL_F = 98;         // where a wing over the landing area's edge has left the angled deck
const LANE_M = 13;               // a jet that has landed taxis so far beside the landing area
const RAMP_M = 70;               // behind that, from the area's middle, nobody stands on its other side either: jets come in over it
const LANDINGS_MORE = 2;         // places after landing kept beside one for each pilot
const FRONT_M = 24, FRONT_HALF_M = 6.5, JET_LONG_M = 9.4, OPEN_M = 5.6;
const HELI_M = 8;

const rad = (deg) => deg * Math.PI / 180;

/** A band: a middle line from `a` on course h, from..to metres along it, half as wide as `half`. How far p is outside it, 0 inside. */
const bandOf = (a, h, from, to, left, right) => {
  const c = Math.cos(rad(h)), s = Math.sin(rad(h));
  return (p) => {
    const u = (p.f - a.f) * c + (p.r - a.r) * s, v = -(p.f - a.f) * s + (p.r - a.r) * c;
    return Math.hypot(Math.max(from - u, 0, u - to), Math.max(-left - v, 0, v - right));
  };
};

const at = ([f, r, h]) => ({ f, r, h });
const inUse = (plan, setFor) => Object.keys(plan.catapults).filter(no => setFor === 'LAUNCH' || (setFor === 'BOTH' && isClear(plan, no)));
/** Whether its track is clear of the landing area. */
function isClear(plan, no) {
  const { f, r, h } = at(plan.catapults[no]);
  return Array.from({ length: 11 }, (_, i) => i * plan.catapultLength / 10).every(m => !G.isInLandingArea(plan, { f: f + m, r: r + m * Math.tan(rad(h)), h: 0 }));
}

function bandsOf({ plan, setFor, landers, lift }) {
  const bands = inUse(plan, setFor).map(no => at(plan.catapults[no])).map(c => bandOf(c, c.h, -TRACK.behindM, TRACK.aheadM, TRACK.halfM, TRACK.halfM));
  const standing = (p, isLeaving) => bandOf(p, p.h, -JET_LONG_M, isLeaving ? FRONT_M : JET_LONG_M, isLeaving ? FRONT_HALF_M : OPEN_M, isLeaving ? FRONT_HALF_M : OPEN_M);
  if (setFor !== 'LAUNCH') {
    const { f, r, deg, halfWidth } = plan.landingArea, long = (AREA_UNTIL_F - f) / Math.cos(rad(deg));
    bands.push(bandOf({ f, r }, -deg, -200, long, halfWidth, halfWidth + LANE_M));
    bands.push(bandOf({ f, r }, -deg, -200, -RAMP_M, halfWidth + LANE_M, halfWidth));
    for (const p of plan.landing.slice(0, landers + LANDINGS_MORE).map(at)) bands.push(standing(p, false));
  }
  for (const no of plan.keep[setFor]) bands.push(standing(at(plan.spots[no]), true));
  if (lift !== null) for (const name of plan.elevators[lift].places) bands.push(standing(G.placeAt(plan, name), true));
  const [f, r] = plan.helicopters.spots[plan.helicopters.rescueSpot];
  bands.push((p) => Math.max(0, G.gap(p, { f, r }) - HELI_M));
  return bands;
}

function distanceTo(outline) {
  return (p) => (G.isInside(outline, p) ? 0 : Math.min(...outline.map(([f, r], i) => {
    const [x, y] = outline[(i + 1) % outline.length], t = Math.min(1, Math.max(0, ((p.f - f) * (x - f) + (p.r - r) * (y - r)) / ((x - f) ** 2 + (y - r) ** 2)));
    return Math.hypot(p.f - f - t * (x - f), p.r - r - t * (y - r));
  })));
}

function roomToPark(q) {
  const bands = [...bandsOf(q), distanceTo(q.plan.island)];
  return (p, type) => areWheelsOn(q.plan, p) && circlesOf(p).every(c => bands.every(band => band(c) >= TYPES[type].halfWidthM + BESIDE_M));
}

module.exports = { roomToPark, BESIDE_M };
