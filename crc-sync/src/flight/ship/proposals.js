'use strict';

// What the system proposes to MARSHAL, DEPARTURE and PRIFLY of a ship; a proposal is given by nobody until a controller says it. Pure.
//   approachTimes(world, ship, now) -> { aircraft id: ms }   an approach time for each that waits without one that fits: a minute apart, the lowest
//        first, so that the first is over the ramp when the recovery begins (CV NATOPS 6.4.1), after a Delta so much later. None in Case I
//   marshalDmes(world, ship)   where each of them holds: NM
//   toCheckIn(world, ship, lookups) -> [aircraft id]   in the air, MARSHAL has it and it has not checked in: it stands in its panel
//   popeyeLevels(world, ship) -> { aircraft id: FL }         a level for each that is in cloud at the top of its climb without one: the highest
//        of the four nobody else on his way out has (CV NATOPS 5.13.3.6)
//   catapultsToLaunch(world, ship, { now, lookups }) -> [catapult id]   those that do not launch and may now, by the catapult's own rule: what PRIFLY's
//        one key LAUNCH opens
// What a jet that leaves says and gets next: suggest/ship-next.js.

const { MINUTE_MS } = require('./limits.js');
const { caseOf, windowsOf } = require('./reads.js');
const { isOver, lands } = require('./windows.js');
const { isTimeOff, waiting } = require('./waiting.js');
const { angelsFor } = require('./marshal-stack.js');
const { isRefusal } = require('../refusal.js');
const catapult = require('../facts/place/catapult.js');
const { flightOfShipAircraft, shipAircraftOf, isOnDeck } = require('../ship-aircraft/reads.js');
const { ROLES } = require('../../facility/roles.js');

const LEVELS = Object.freeze([220, 210, 200, 190]);
const FIRST_FT = 6000, BEHIND_NM = 15; // the lowest holds here; each 1,000 ft a mile farther out
const APPROACH_KT = 250;
const minuteAfter = (ms) => Math.ceil(ms / MINUTE_MS);

const altOf = (world, a) => flightOfShipAircraft(world, a.id)?.facts.vertical.values.alt ?? null;

/** The minutes from the fix at this altitude to the ramp. */
const wayIn = (alt) => (BEHIND_NM + (alt === null ? FIRST_FT / 1000 : alt / 10)) / APPROACH_KT * 60;

function approachTimes(world, ship, now) {
  const angels = angelsFor(world, ship), level = (a) => angels[a.id] ?? altOf(world, a); // one without a place is timed for the one it is proposed
  const deck = windowsOf(world, ship).find(w => lands(w) && !isOver(w));
  const all = waiting(world, ship).filter(a => !a.facts.recovery.values.zone).sort((a, b) => (level(a) ?? Infinity) - (level(b) ?? Infinity) || a.id.localeCompare(b.id, 'en', { numeric: true }));
  if (!deck || all.length === 0 || caseOf(world, ship) === 1) return {};
  const fits = (a) => a.facts.recovery.values.approachAt !== null && !isTimeOff(world, a);
  const { minutes } = world.places[ship].facts.delta.values;
  const ramp = Math.max(deck.openedAt ?? deck.startAt, now) + (minutes ?? 0) * MINUTE_MS;
  const taken = new Set(all.filter(fits).map(a => Math.floor(a.facts.recovery.values.approachAt / MINUTE_MS)));
  let minute = Math.max(minuteAfter(ramp - wayIn(level(all[0])) * MINUTE_MS), minuteAfter(now + MINUTE_MS / 2));
  return Object.fromEntries(all.filter(a => !fits(a)).map((a) => {
    while (taken.has(minute)) minute += 1;
    return [a.id, minute++ * MINUTE_MS];
  }));
}

function popeyeLevels(world, ship) {
  const out = shipAircraftOf(world, ship).filter(a => ['LAUNCHED', 'POPEYE'].includes(a.facts.launch.state));
  const taken = new Set(out.map(a => altOf(world, a)));
  const levels = LEVELS.filter(l => !taken.has(l));
  return Object.fromEntries(out.filter(a => a.facts.launch.state === 'POPEYE' && flightOfShipAircraft(world, a.id) && !LEVELS.includes(altOf(world, a)))
    .slice(0, levels.length).map((a, i) => [a.id, levels[i]]));
}

/** How far out each that waits holds, by its altitude (CV NATOPS 6.4.1): { aircraft id: NM }. */
function marshalDmes(world, ship) {
  if (caseOf(world, ship) === 1) return {};
  return Object.fromEntries(waiting(world, ship).filter(a => !a.facts.recovery.values.zone && altOf(world, a) !== null).map(a => [a.id, Math.round(BEHIND_NM + altOf(world, a) / 10)]));
}

function toCheckIn(world, ship, lookups) {
  const isMarshals = (a) => { const holder = flightOfShipAircraft(world, a.id)?.facts.control.values.holder; return Boolean(holder) && lookups.roleOf(holder) === ROLES.CV_MARSHAL; };
  return shipAircraftOf(world, ship).filter(a => a.facts.recovery.state === 'NONE' && a.facts.tanker.state === 'NONE' && !isOnDeck(world, a) && isMarshals(a)).map(a => a.id);
}

const catapultsToLaunch = (world, ship, ctx) => ctx.lookups.catapultsOf(ship)
  .filter(id => !isRefusal(catapult.transitions.launch(world.places[id].facts.catapult, {}, { ...ctx, world, subjectId: id })));

module.exports = { approachTimes, marshalDmes, toCheckIn, popeyeLevels, catapultsToLaunch, LEVELS };
