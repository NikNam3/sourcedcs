'use strict';

// Where no cold jet may be parked while the deck is set for a launch, a recovery or both (docs/adr/0235). Pure, by outlines: worked out of the ship's
// drawing (plans/*.js) and what is there, no list of places.
//   roomToPark({ plan, setFor, landers, lifts, hasTeams })   (p, type) => whether a jet of that type may be parked at p { f, r, h } by itself, others left out
//   clearOf(q)   the same without the question whether it stands wholly on the deck: for one that is there already
//     landers   pilots who will want one of DCS's places after landing · lifts   the elevators jets go below and come up by
// Clear are: the areas of the catapults in use (catapult-area.js); the landing area, and beside it the way from the wires to the places after landing; those places,
// as many as are needed; the spots kept for players and the way out of each (way-out.js); the elevators that work, and the ground before them; the rescue helicopter; where a ship has tugs and people of her own (docs/adr/0237) the weapons carts.

const G = require('./geometry.js');
const C = require('./cells.js');
const { TYPES } = require('./types.js');
const { isLaunchArea } = require('./catapult-area.js');
const { circlesOf, areWheelsOn, mayStandAt } = require('./way-room.js');
const { keptWays, isOnWay, LANE_M } = require('./way-out.js');

const BESIDE_M = 1.2;            // from what stands beside it: somebody walks between any two (human, 2026-12-30)
const FROM_BAND_M = 0.6;         // from ground kept clear
const AREA_UNTIL_F = 98;         // where a wing over the landing area's edge has left the angled deck
const RAMP_M = 70;               // behind that, from the area's middle, nobody stands on its other side either: jets come in over it
const LANDINGS_MORE = 2;         // places after landing kept beside one for each pilot
const FRONT_M = 24, FRONT_HALF_M = 6.5, JET_LONG_M = 9.4, OPEN_M = 5.6;
const HELI_M = 8;
const CART_M = 0.7;              // its half width more or less: a weapons cart stands there whenever nobody needs it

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
function bandsOf({ plan, setFor, landers, lifts, hasTeams = false }) {
  const bands = hasTeams ? plan.teams.carts.map(([f, r]) => (p) => G.gap(p, { f, r }) - CART_M) : [];
  const standing = (p, isLeaving) => bandOf(p, p.h, -JET_LONG_M, isLeaving ? FRONT_M : JET_LONG_M, isLeaving ? FRONT_HALF_M : OPEN_M, isLeaving ? FRONT_HALF_M : OPEN_M);
  if (setFor !== 'LAUNCH') {
    const { f, r, deg, halfWidth } = plan.landingArea, long = (AREA_UNTIL_F - f) / Math.cos(rad(deg));
    bands.push(bandOf({ f, r }, -deg, -200, long, halfWidth, halfWidth + LANE_M));
    bands.push(bandOf({ f, r }, -deg, -200, -RAMP_M, halfWidth + LANE_M, halfWidth));
    for (const p of plan.landing.slice(0, landers + LANDINGS_MORE).map(at)) bands.push(standing(p, false));
  }
  for (const no of plan.keep[setFor]) bands.push(standing(at(plan.spots[no]), true));
  for (const name of lifts.flatMap(no => plan.elevators[no].places)) bands.push(standing(G.placeAt(plan, name), true));
  const [f, r] = plan.helicopters.spots[plan.helicopters.rescueSpot[setFor]];
  bands.push((p) => Math.max(0, G.gap(p, { f, r }) - HELI_M));
  return bands;
}

const distanceTo = (outline) => (p) => (G.isInside(outline, p) ? 0 : G.toEdge(outline, p));

/** (p, type) => whether one that stands at p keeps nothing of all that from its use, however near the deck's edge it is. */
function clearOf(q) {
  const bands = [...bandsOf(q), distanceTo(q.plan.island), ...q.lifts.map(no => distanceTo(q.plan.elevators[no].opening))], ways = keptWays(q.plan, q.setFor);
  return (p, type) => !isLaunchArea(q.plan, q.setFor, p, type) && circlesOf(p).every(c => bands.every(band => band(c) >= TYPES[type].halfWidthM + FROM_BAND_M)) && !isOnWay(ways, p, type);
}

const isOnDeck = (plan, p) => C.isInner(plan, C.cellsOf(plan).of(p)) || (mayStandAt(plan, p) && areWheelsOn(plan, p));
function roomToPark(q, isClear = clearOf(q)) {
  return (p, type) => isOnDeck(q.plan, p) && isClear(p, type);
}

module.exports = { roomToPark, clearOf, BESIDE_M };
