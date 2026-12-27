'use strict';

// What the flight store is told of what DCS shows at a ship (state page A1 to A5, A8, A10, D6), as world inputs. Pure. Each is asked for
// against the world as the one before left it (flight-runtime/ships/tell.js), and DCS is always believed.
//   jetInputs     one aircraft, in this order:
//     made        it stands on deck, or comes in on her final or pattern, and she has no ship aircraft for it. It gets the side number it
//                 had at her last (nothing in DCS says one). One a controller dropped or sent away is not made again on this approach, or while it stands there
//     seen        an approach has begun, told once for each: a controller may have waved it off since
//     off         it has left the deck
//     passed      it went past the deck, or away from the final
//     ABOARD      it stands on deck and she thought it was flying; one she did not expect only fouls the landing area
//   goneInputs    an aircraft whose DCS unit is gone
//   areaInputs    the landing area is clear after a landing

const { allOf, shipAircraftOf, isOnDeck, shipAircraftOfFlight } = require('../../flight/ship-aircraft/reads.js');
const { landingAreaOf } = require('../../flight/ship/reads.js');
const { unitOfFlight } = require('../../flight/ship-aircraft/visitor.js');

const isActive = (record) => record.life.state === 'ACTIVE';
const isComing = ({ facts: { recovery } }) => recovery.state === 'COMMENCED' && !recovery.values.wavedOff;
const world = (subjectId, fact, kind, args = {}) => ({ source: 'world', subjectId, fact, kind, args });
const end = (subjectId, reason) => ({ source: 'world', end: { subjectId, reason } });

/** The ship aircraft that is this DCS unit: by its unit, or the one of the flight whose track the unit is; null: none, or not known which. */
function aircraftOfUnit(w, unit) {
  const its = allOf(w).find(a => isActive(a) && a.unit === unit);
  if (its) return its;
  const flight = Object.values(w.flights).find(f => isActive(f) && unitOfFlight(f) === unit);
  const flown = flight ? shipAircraftOfFlight(w, flight.id) : [];
  return flown.length === 1 && flown[0].unit === null ? flown[0] : null;
}

/** The number in an id, `sa12`: the newest record is the highest. */
const age = (a) => Number(a.id.slice(2));
const lastOf = (w, ship, unit) => allOf(w).filter(a => a.unit === unit && a.ship === ship && !isActive(a) && a.life.reason !== 'IDENTIFIED').sort((a, b) => age(b) - age(a))[0] ?? null;

const SENT_AWAY = Object.freeze(['DROPPED', 'DIVERTED', 'LEFT']);

/** Whether somebody took it off her list: just now (`isKnown`: it was on it), or, for one that stands on deck, before crc-sync started. */
function wasDropped(w, { ship, unit, isKnown, jet }) {
  const reason = aircraftOfUnit(w, unit) === null ? lastOf(w, ship, unit)?.life.reason : null;
  return isKnown ? SENT_AWAY.includes(reason) : jet.phase === 'DECK' && !jet.hasLanded && reason === 'DROPPED';
}

/** Whether she knows already that it is on its way down; `isNew`: seen only now, so a wave off may be of this very approach. */
const isExpected = (w, unit, isNew) => { const its = aircraftOfUnit(w, unit); return its !== null && (isNew ? its.facts.recovery.state === 'COMMENCED' : isComing(its)); };

function make(w, ship, unit, type) {
  const side = lastOf(w, ship, unit)?.side ?? null;
  const isFree = !shipAircraftOf(w, ship).some(a => a.side === side);
  return { source: 'world', shipAircraft: { ship, unit, side: isFree ? side : null, type } };
}

/**
 * @param {World} w
 * @param {{ ship: string, unit: number, type: string|null, jet: Jet, isDropped: boolean, told: { approach, off, aboard } }} seen
 *   `told`: what has been told of this approach, this launch, this landing already
 * @returns {Array<{ input, tells?: string }>} `tells` is the key of `told` it settles
 */
function jetInputs(w, { ship, unit, type, jet, isDropped, told }) {
  const isHere = jet.phase !== 'AIR';
  const its = aircraftOfUnit(w, unit);
  if (!its) return isHere && !isDropped ? [{ input: make(w, ship, unit, type) }] : [];
  if (its.ship !== ship) return isHere ? [{ input: end(its.id, 'GONE') }] : [];

  const { launch, recovery } = its.facts;
  const isListed = ['LISTED', 'UP_AND_READY'].includes(launch.state);
  const out = [];
  if (['PATTERN', 'FINAL'].includes(jet.phase) && !told.approach && !isComing(its)) out.push({ input: world(its.id, 'recovery', 'seen'), tells: 'approach' });
  const hasLeft = jet.hasLeftDeck && !told.off && launch.values.offAt === null && launch.state === 'NONE' && recovery.state === 'NONE';
  if (jet.isAloft && (isListed || hasLeft)) out.push({ input: world(its.id, 'launch', 'off'), tells: 'off' });
  if (jet.passed && recovery.state === 'COMMENCED') out.push({ input: world(its.id, 'recovery', 'passed', { touched: jet.passed.touched }) });
  const wasFlying = jet.hasLanded || recovery.state === 'COMMENCED' || launch.values.offAt !== null;
  if (jet.phase === 'DECK' && wasFlying && !isOnDeck(w, its)) out.push({ input: end(its.id, 'ABOARD'), tells: 'aboard' });
  else if (jet.phase === 'DECK' && !told.aboard && jet.hasLanded && landingAreaOf(w, ship) === 'READY') out.push({ input: world(ship, 'landingArea', 'landed'), tells: 'aboard' });
  return out;
}

const goneInputs = (w, ship, isMissing) => shipAircraftOf(w, ship).filter(a => a.unit !== null && isMissing(a.unit)).map(a => ({ input: end(a.id, 'GONE') }));

/** @param {boolean} isEmpty nobody has stood in the landing area for a moment */
function areaInputs(w, ship, isEmpty) {
  const area = w.places[ship]?.facts.landingArea;
  return isEmpty && area?.state === 'FOUL' && area.values.why === 'LANDING' ? [{ input: world(ship, 'landingArea', 'cleared') }] : [];
}

module.exports = { aircraftOfUnit, jetInputs, goneInputs, areaInputs, wasDropped, isExpected };
