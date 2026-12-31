'use strict';

// What a pilot on deck is to do, for the limits of pilot.js. Pure.
//   waitsFor(world, ship, deck, use, u, now)   { isTold, isHeld, isInWay }
//     isTold    he is told to taxi, or has landed and is not at a place to park
//     isInWay   on a catapult or in the landing area
//     isHeld    it is not up to him: PRIFLY's HOLD, his chocks are on, a director shows him STOP or is not there yet, nothing launches from his catapult yet, or no place is free for him

const G = require('../geometry.js');
const R = require('../room.js');
const { shipAircraftOf } = require('../../../ship-aircraft/reads.js');
const { signalFor } = require('../directing.js');

const PARKED_M = 3, CATAPULT_M = 12, GO = Object.freeze(['AHEAD', 'LEFT', 'RIGHT']);

function waitsFor(world, ship, deck, use, u, now) {
  const { plan } = deck, side = Object.keys(deck.jets).find(s => deck.jets[s].unit === u.unit) ?? null, launch = shipAircraftOf(world, ship).find(a => a.unit === u.unit)?.facts.launch.values ?? null;
  const near = (places, m) => places.some(([f, r]) => G.gap({ f, r }, u) < m), catapult = Object.keys(plan.catapults).find(no => near([plan.catapults[no]], CATAPULT_M)) ?? null;
  const isParked = near(plan.landing, PARKED_M), hasLanded = u.isLanded === true && !isParked, isTold = launch?.told === true || hasLanded, isInWay = catapult !== null || G.isInLandingArea(plan, u);
  const job = deck.teams?.jobs[side], signal = job?.kind === 'GUIDE' ? signalFor(deck, side, now) : null;
  const isLaunching = catapult !== null && use.launching.includes(catapult);
  const isHeld = launch?.hold === true || (job?.kind === 'GUIDE' && !GO.includes(signal?.signal)) || (job && job.kind !== 'GUIDE')
    || (catapult !== null && !isLaunching) || (hasLanded && launch?.told !== true && !job && R.landingRoom(deck).length === 0);
  return { isTold, isHeld: Boolean(isHeld), isInWay };
}

module.exports = { waitsFor };
