'use strict';

// What is due on a ship's flight deck now, as world inputs (state page J, B, E; ADR 0227). Pure; the runtime asks once a second and again after each one it
// sent (flight-runtime/ships/deck/index.js), so an input here is made for the world as it stands.
//   the air wing      it is there as the file names it, at the start of a mission or after the file has changed
//   players           one that appears has taken a jet of the wing: his own by its side number, else one from the hangar, a spare, one on deck. One that is gone
//                     leaves it where he stood, or it is below again
//   tows, elevators   the next that may begin, and those that are over
//   AUTO (deckCrew)   the deck is set for the window that comes; what stands in the way is towed; a spot for the next Hornet is kept free
//   setFor(world, ship)   what the deck should be set for now, or null: nothing is planned

const R = require('./deck/room.js');
const T = require('./deck/tows.js');
const G = require('./deck/geometry.js');
const { typeOf } = require('./deck/types.js');
const { deckUse } = require('./deck-use.js');
const { windowsOf, runningWindow } = require('./reads.js');
const { isAhead } = require('./windows.js');
const { shipAircraftOf } = require('../ship-aircraft/reads.js');

const MOST_USED = 'FA18';
const NEW = Object.freeze({ mark: null, at: null, to: null, queue: null, isBelow: false, isLanded: false, since: null, lift: null, unit: null });

/** Every jet of the file: on deck as far as the places go, the wide Hawkeye at their end, the rest below. */
function wingOf({ plan, airWing }) {
  const free = plan.order.LAUNCH.map(n => G.placeAt(plan, n)), jets = {};
  for (const { side, type } of airWing) {
    const at = (type === 'E2' ? free.pop() : free.shift()) ?? null;
    jets[side] = { ...NEW, type, state: at ? 'STANDING' : 'HANGAR', at };
  }
  return jets;
}

const isListed = (a, event) => ['LISTED', 'UP_AND_READY'].includes(a.facts.launch.state) && (a.facts.launch.values.event ?? event) === event;

/** The window that runs, unless it is a launch whose last jet is off; else the next one. */
function setFor(world, ship) {
  const next = windowsOf(world, ship).filter(isAhead).sort((a, b) => a.startAt - b.startAt)[0] ?? null, running = runningWindow(world, ship);
  const isDone = running?.kind === 'LAUNCH' && !shipAircraftOf(world, ship).some(a => isListed(a, running.event));
  return ((isDone && next) || running || next)?.kind ?? null;
}

function wingInputs(deck, handled) {
  const [has, wants] = [Object.keys(deck.jets).sort(), handled.airWing.map(j => j.side).sort()];
  return has.join() === wants.join() ? [] : [['begin', { jets: wingOf(handled) }]];
}

/** The jet of the wing a player's aircraft is. */
function jetFor(world, ship, deck, { unit, type }) {
  const code = typeOf(type), { side } = shipAircraftOf(world, ship).find(a => a.unit === unit) ?? {};
  const there = Object.keys(deck.jets).filter(s => deck.jets[s].type === code && ['STANDING', 'HANGAR'].includes(deck.jets[s].state) && deck.jets[s].mark !== 'DOWN');
  const rank = (s) => [s !== side, deck.jets[s].state !== 'HANGAR', deck.jets[s].mark === null ? 0 : 1];
  return there.sort((a, b) => { const [x, y] = [rank(a), rank(b)]; return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; })[0] ?? null;
}

function playerInputs(world, ship, deck, left) {
  const out = Object.keys(deck.jets).filter(s => deck.jets[s].state === 'OUT'), units = new Set(out.map(s => deck.jets[s].unit));
  const gone = out.flatMap((side) => { const l = left(deck.jets[side].unit); return l ? [['leave', { side, at: l.at, isLanded: l.isLanded }]] : []; });
  const come = deck.units.filter(u => !units.has(u.unit)).map(u => [jetFor(world, ship, deck, u), u.unit]).filter(([side]) => side).map(([side, unit]) => ['take', { side, unit }]);
  return [...gone, ...come];
}

/** Where a tow that is over puts it: its place, if somebody else stands there another one, or below. */
function placeFor(deck, side) {
  const { to } = deck.jets[side];
  const isTaken = (p) => R.standing({ ...deck, jets: Object.fromEntries(Object.entries(deck.jets).filter(([s, j]) => s !== side && ['STANDING', 'RIDING'].includes(j.state)).map(([s, j]) => [s, { ...j, to: null }])) })
    .some(q => G.gap(p, q) < R.APART_M);
  if (!isTaken(to)) return to;
  return deck.units.some(u => G.gap(u, to) < R.APART_M) ? deck.plan.order[deck.setFor].map(n => G.placeAt(deck.plan, n)).find(p => R.isRoom(deck, p, side)) ?? null : undefined; // undefined: a jet that leaves it soon
}

function towInputs(deck, use, now) {
  const over = Object.keys(deck.jets).filter(s => deck.jets[s].state === 'TOWED' && now >= deck.jets[s].since + T.towMs(deck.jets[s])).map(side => [side, placeFor(deck, side)]).filter(([, at]) => at !== undefined);
  const next = T.startDue(deck, use, now);
  return [...over.map(([side, at]) => ['arrive', { side, at }]), ...(next ? [['start', next]] : [])];
}

const RIDE_MS = Object.freeze({ GOING_DOWN: T.DOWN_MS, AT_HANGAR: 0, GOING_UP: T.UP_MS });
function liftInputs(deck, use, now) {
  return Object.keys(deck.lifts).flatMap((lift) => {
    const { state, since } = deck.lifts[lift];
    if (state !== 'AT_DECK') return now >= since + RIDE_MS[state] ? [['lifted', { lift }]] : [];
    const { sides, isPlayer, isAwaited } = T.onLift(deck, lift), isReady = sides.length > 0 && sides.every(s => deck.jets[s].isBelow && deck.jets[s].queue === null);
    return isReady && !isPlayer && !isAwaited && (use.isLandingAreaClosed || !deck.plan.elevators[lift].isInLandingArea) ? [['ride', { lift }]] : [];
  });
}

function autoInputs(world, ship, deck) {
  const wanted = setFor(world, ship) ?? deck.setFor;
  if (wanted !== deck.setFor || Object.values(deck.jets).some(j => R.isInWay(deck, j))) return [['respot', { setFor: wanted }]];
  const side = R.nextSpot(deck, MOST_USED) === null ? R.spotToOpen(deck, MOST_USED) : null;
  return side ? [['open', { side }]] : [];
}

/** @returns {object[]} Inputs, source `world`; only the first is certain to fit once another was applied */
function deckInputs(world, ship, lookups, now) {
  const handled = lookups.deckPlanOf(ship), deck = R.deckOf(world, ship, lookups);
  if (!deck) return [];
  const use = deckUse(world, ship, lookups), left = (unit) => lookups.deckUnits(ship).left.find(l => l.unit === unit) ?? null;
  const begin = wingInputs(deck, handled);
  const due = begin.length ? begin : [...playerInputs(world, ship, deck, left), ...liftInputs(deck, use, now), ...towInputs(deck, use, now),
    ...(world.places[ship].facts.deckCrew.state === 'AUTO' ? autoInputs(world, ship, deck) : [])];
  return due.map(([kind, args]) => ({ source: 'world', subjectId: ship, fact: 'deckJets', kind, args }));
}

module.exports = { deckInputs, setFor };
