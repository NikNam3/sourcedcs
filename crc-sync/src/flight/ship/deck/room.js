'use strict';

// What stands where on a flight deck, and where there is room (state page P and X). Pure, worked out of
//   Deck { plan, setFor, jets, lifts, units, towed, lost, landers }   the plan (plans/*.js), the fact deckJets' values, and what DCS shows standing there:
//   units: [{ unit, type, f, r, h }]            players and crc-sync's own tanker, `type` as DCS has it
//   towed: { side: { alongM, isThere, isHeld, isBlocked, isStuck } }   the tows DCS shows, `isHeld`: it stands on its way for somebody, `isBlocked`: long enough to look for another way, `isStuck`: for minutes; of one that is missing only the time says how far it is
//   asked                             the fact deckFirst's values: what HANDLER wants done first
//   crew, teams                       the fact deckTeams' values, and the picture of them all ways are found by (crew/state.js, movers.js); null: jets roll by themselves
//   landers                           how many pilots there are: each will want a place after landing
//   lost: [side]                      cold jets DCS had and has no more: destroyed
//   deckOf(world, ship, lookups)      that, or null: nobody works her deck here, or DCS shows none of it (`orders`)
//   goalOf(jet)                       where it stands, or will when its tow is over; null: it is off the deck, or it is not known where it goes
//   standing(deck, except)            all that takes room now or soon, [{ f, r, h, side?, unit?, isWide }]
//   standingAt(deck, p, except)      those that are so near p this second, or that `except` parked there would touch · touchedAt(deck, p, type, except)  the latter · isLoose(jet)  its tow was broken off there
//   isRoom(deck, p, except)           nothing is so near that two would touch
//   nextSpot(deck, type)              the spot DCS puts the next of that type on, or null · spotToOpen(deck, type) the side to take away for one, none that HANDLER put there
//   landingRoom(deck)                 the places left for jets that land, the first one is what the panel proposes: pilots taxi there themselves, DCS leads nobody. By true outlines too, for a Hornet
//   inLandingArea(deck)               the sides and units in it, tows across it with them
//   onCatapult(deck, no)              { blocked: what stands in its area (catapult-area.js) or is to, by: the unit at its start or null }

const G = require('./geometry.js');
const W = require('./way.js');
const { TYPES, typeOf } = require('./types.js');
const { shipAircraftOf } = require('../../ship-aircraft/reads.js');
const { isTouching } = require('./way-room.js');
const { viewOf } = require('./crew/state.js');
const { isInCatapultArea } = require('./catapult-area.js');

const APART_M = 9.5;        // two jets side by side, wings folded
const SPOT_M = 9;           // DCS takes no spot with something so near
const AT_CATAPULT_M = 12;
const MOST_LAND = 'FA18';

const isCold = (jet) => ['STANDING', 'TOWED', 'RIDING'].includes(jet.state);
const goalOf = (jet) => (isCold(jet) ? jet.to ?? jet.at : null);
const at = ([f, r, h]) => ({ f, r, h });

const crewOf = (crew, jets) => (crew ? { crew, teams: viewOf(crew, jets) } : { crew: null, teams: null });
function deckOf(world, ship, lookups) {
  const handled = lookups.deckPlanOf(ship), fact = world.places[ship]?.facts.deckJets;
  return handled?.orders && fact ? { plan: handled.plan, planName: handled.name, ...fact.values, ...crewOf(handled.teams ? world.places[ship].facts.deckTeams.values : null, fact.values.jets), asked: world.places[ship].facts.deckFirst.values, landers: shipAircraftOf(world, ship).length, units: lookups.deckUnits(ship).here, towed: lookups.deckUnits(ship).towed ?? {}, lost: lookups.deckUnits(ship).lost ?? [] } : null;
}

function standing({ jets, units }, except = null) {
  const cold = Object.entries(jets).filter(([side, j]) => side !== except && goalOf(j)).map(([side, j]) => ({ ...goalOf(j), side, type: j.type, isWide: TYPES[j.type].isWide }));
  return [...cold, ...units.map(u => ({ ...u, isWide: TYPES[typeOf(u.type)]?.isWide ?? false }))];
}

/** Its tow was broken off, and it stands there by nobody's will: no place was chosen with it in mind. */
const isLoose = (j) => j.state === 'STANDING' && j.isLeft === true;
/** Whether one of that type parked at p touches the cold jet o, wherever that is or goes to. */
const isTouched = (p, type, o) => isTouching({ ...p, type }, o);
/** Those standing that one of that type parked at p would touch: not every two types fit on two places side by side. */
const touchedAt = ({ jets }, p, type, except = null) => Object.entries(jets).filter(([side, j]) => side !== except && j.state === 'STANDING' && isTouched(p, type, { ...j.at, type: j.type }))
  .map(([side, j]) => ({ ...j.at, side }));

/** Those that stand there now, wherever they are to go, or so near that one parked there would touch them. */
function standingAt(deck, p, except = null) {
  const cold = Object.entries(deck.jets).filter(([side, j]) => side !== except && ['STANDING', 'RIDING'].includes(j.state)).map(([side, j]) => ({ ...j.at, side }));
  if (p.h === undefined) return [...cold, ...deck.units].filter(q => G.gap(p, q) < APART_M);
  const type = deck.jets[except]?.type ?? 'FA18'; // by their true outlines: those in a row stand nearer than two middles may as a rule
  return [...cold.filter(q => isTouched(p, type, { ...q, type: deck.jets[q.side].type })), ...deck.units.filter(q => G.gap(p, q) < APART_M)];
}

const isRoom = (deck, p, except = null) => G.isOnDeck(deck.plan, p) && whoIsNear(deck, p, except) === null;
/** Who stands or will stand so near p that `except` cannot be parked there, or null. */
const whoIsNear = (deck, p, except = null) => standing(deck, except).find(q => (q.side !== undefined && deck.jets[except] && p.h !== undefined ? isTouched(p, deck.jets[except].type, q) : G.gap(p, q) < APART_M)) ?? null;

const isIdle = (jet) => jet.state === 'STANDING' && jet.queue === null && !jet.isBelow;

/** Whether a spot can take that type, without `except`. */
function isUsable(deck, no, type, except = null) {
  const { plan } = deck, all = standing(deck, except), near = (n) => all.filter(q => G.gap(q, at(plan.spots[n])) < SPOT_M), { isWide } = TYPES[type];
  if (near(no).length || (isWide && !plan.wide.includes(no))) return false;
  return (plan.beside[no] ?? []).every(n => (isWide ? near(n).length === 0 : near(n).every(q => !q.isWide)));
}
const spotsOf = (deck) => Object.keys(deck.plan.spots).map(Number).sort((a, b) => a - b);
/** Those DCS would put an aircraft on, in the order it takes them. */
const freeSpots = (deck) => spotsOf(deck).filter(no => standing(deck).every(q => G.gap(at(deck.plan.spots[no]), q) >= SPOT_M));
const nextSpot = (deck, type) => spotsOf(deck).find(no => isUsable(deck, no, type)) ?? null;

function spotToOpen(deck, type) {
  for (const no of spotsOf(deck)) {
    const side = Object.keys(deck.jets).find(k => isIdle(deck.jets[k]) && !deck.jets[k].isByHand && G.spotAt(deck.plan, deck.jets[k].at) === no);
    if (side && isUsable(deck, no, type, side)) return side;
  }
  return null;
}

const landingRoom = (deck) => deck.plan.landing.map(at).filter(p => standing(deck).every(q => G.gap(p, q) >= SPOT_M && !isTouched(p, MOST_LAND, { ...q, type: typeOf(q.type) ?? q.type })));

const isAcross = (plan, jet) => jet.state === 'TOWED' && W.wayOf(jet).flat().some(p => G.isInLandingArea(plan, p));
function inLandingArea({ plan, jets, units }) {
  const cold = Object.keys(jets).filter(side => (jets[side].state === 'STANDING' && G.isInLandingArea(plan, jets[side].at)) || isAcross(plan, jets[side]));
  return [...cold.map(side => ({ side })), ...units.filter(u => G.isInLandingArea(plan, u)).map(({ unit }) => ({ unit }))];
}

function onCatapult({ plan, jets, units }, no) {
  const start = at(plan.catapults[no]), by = units.find(u => G.gap(u, start) < AT_CATAPULT_M)?.unit ?? null;
  const isThere = (jet) => isCold(jet) && [jet.state === 'STANDING' ? jet.at : null, goalOf(jet)].some(p => p !== null && isInCatapultArea(plan, p, no, jet.type)); // one that waits for its tow still stands there
  const cold = Object.keys(jets).filter(side => isThere(jets[side])).map(side => ({ side }));
  const parked = units.filter(u => u.unit !== by && isInCatapultArea(plan, u, no, typeOf(u.type)) && !Object.values(plan.catapults).some(c => G.gap(u, at(c)) < AT_CATAPULT_M)).map(({ unit }) => ({ unit }));
  return { blocked: [...cold, ...parked], by };
}

module.exports = { APART_M, deckOf, isCold, isIdle, goalOf, standing, standingAt, touchedAt, isLoose, isRoom, isTouched, whoIsNear, freeSpots, nextSpot, spotToOpen, landingRoom, inLandingArea, onCatapult };
