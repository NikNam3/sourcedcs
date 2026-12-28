'use strict';

// What is due on a ship's flight deck now, as world inputs (state page J, B, E; ADR 0227). Pure; the runtime asks once a second and again after each one it
// sent (flight-runtime/ships/deck/index.js), so an input here is made for the world as it stands.
//   the air wing      it is there as the file names it, at the start of a mission or after the file has changed
//   players           one that appears has taken a jet of the wing: his own by its side number, else one from the hangar, a spare, one on deck. One that is gone
//                     leaves it where he stood, or it is below again
//   destroyed         a cold jet DCS has no more is off the deck for the rest of the mission
//   tows, elevators   the next that may begin, those that are over, and another way for one somebody stands in the way of; one that gets no farther for minutes
//                     is broken off, and waits in line again where it stands
//   the hangar        a jet has a place there, and rolls to its elevator and from it while that waits (deck/hangar.js)
//   AUTO (deckCrew)   the deck is set for the window that comes; what stands in the way is towed; a spot for the next Hornet is kept free;
//                     while nothing flies soon a broken jet goes below and a ready one comes up (deck/stock.js)
//                     What HANDLER said by hand stays: a jet he put somewhere (`isByHand`), and what he set the deck for (`insteadOf`) until another window comes

const R = require('./deck/room.js');
const T = require('./deck/tows.js');
const G = require('./deck/geometry.js');
const W = require('./deck/way.js');
const { hangarInputs, isLiftDone } = require('./deck/hangar.js');
const { typeOf } = require('./deck/types.js');
const { stockMove, repaired } = require('./deck/stock.js');
const { windowsOf, runningWindow } = require('./reads.js');
const { isAhead } = require('./windows.js');
const { MINUTE_MS } = require('./limits.js');
const { deckUse } = require('./deck-use.js');
const { deckWants } = require('./deck-wants.js');
const { shipAircraftOf } = require('../ship-aircraft/reads.js');

const MOST_USED = 'FA18';
const QUIET_MS = 8 * MINUTE_MS; // so long before a window no jet is taken up or down any more: a ride with both tows takes some five
const WAIT_MS = 3 * 60_000; // so long a tow that has come to its place waits for the jet that is to leave it
const NEW = Object.freeze({ mark: null, at: null, to: null, queue: null, isBelow: false, isLanded: false, since: null, lift: null, unit: null, isByHand: false, way: null });

/** Every jet of the file: on deck as far as the places go, the wide Hawkeye at their end, the rest below. */
function wingOf({ plan, airWing }, units, now) {
  const free = plan.order.LAUNCH.map(n => G.placeAt(plan, n)).filter(p => units.every(u => G.gap(u, p) >= R.APART_M)), jets = {};
  for (const { side, type, downMin } of airWing) {
    const isDown = downMin !== undefined, at = isDown ? null : (type === 'E2' ? free.pop() : free.shift()) ?? null;
    jets[side] = { ...NEW, type, state: at ? 'STANDING' : 'HANGAR', at, ...(isDown ? { mark: 'DOWN', fixedAt: now + downMin * MINUTE_MS } : {}) };
  }
  return jets;
}

function wingInputs(deck, handled, now) {
  const [has, wants] = [Object.keys(deck.jets).sort(), handled.airWing.map(j => j.side).sort()];
  return has.join() === wants.join() ? [] : [['begin', { jets: wingOf(handled, deck.units, now) }]];
}

/** The jet of the wing a player's aircraft is. */
function jetFor(world, ship, deck, { unit, type }, lookups) {
  const code = typeOf(type), side = shipAircraftOf(world, ship).find(a => a.unit === unit)?.side ?? lookups.unit(unit)?.side;
  const there = Object.keys(deck.jets).filter(s => deck.jets[s].type === code && ['STANDING', 'HANGAR'].includes(deck.jets[s].state) && deck.jets[s].mark !== 'DOWN');
  const rank = (s) => [s !== side, deck.jets[s].state !== 'HANGAR', deck.jets[s].mark === null ? 0 : 1];
  return there.sort((a, b) => { const [x, y] = [rank(a), rank(b)]; return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; })[0] ?? null;
}

function playerInputs(world, ship, deck, left, lookups) {
  const out = Object.keys(deck.jets).filter(s => deck.jets[s].state === 'OUT'), units = new Set(out.map(s => deck.jets[s].unit));
  const gone = out.flatMap((side) => { const l = left(deck.jets[side].unit); return l ? [['leave', { side, at: l.at, isLanded: l.isLanded }]] : []; });
  const come = deck.units.filter(u => !units.has(u.unit) && !lookups.unit(u.unit)?.isUnread).map(u => [jetFor(world, ship, deck, u, lookups), u.unit]).filter(([side]) => side).map(([side, unit]) => ['take', { side, unit }]);
  return [...gone, ...come];
}

/** Where a tow that is over puts it: its place; undefined while the one that stands there is about to leave; another place; null: below. */
function placeFor(deck, side, now) {
  const jet = deck.jets[side], { to } = jet, there = R.standingAt(deck, to, side);
  if (!there.length) return to;
  const isLeaving = there.every(q => q.side && (deck.jets[q.side].queue !== null || deck.jets[q.side].isBelow));
  if (isLeaving && now < jet.since + W.towedMs(W.wayOf(jet)) + WAIT_MS) return undefined;
  return R.placesFor(deck).find(p => R.isRoom(deck, p, side) && !T.isGoingDown(deck, p, side) && !(jet.isBelow && T.isOnLift(deck, p)) && !R.standingAt(deck, p, side).length) ?? null;
}

function towInputs(deck, use, now) {
  const over = Object.keys(deck.jets).filter(s => deck.jets[s].state === 'TOWED' && T.isTowOver(deck, s, now)).map(side => [side, placeFor(deck, side, now)]).filter(([, at]) => at !== undefined);
  const round = T.rerouteDue(deck, use, now), next = round ? null : T.startDue(deck, use, now);
  const stuck = Object.keys(deck.jets).filter(s => deck.jets[s].state === 'TOWED' && deck.towed[s]?.isStuck && s !== round?.side).slice(0, 1).map(side => ['halt', { side }]);
  return [...stuck, ...over.map(([side, at]) => ['arrive', { side, at }]), ...(round ? [['reroute', round]] : []), ...(next ? [['start', next]] : [])];
}

const RIDE_MS = Object.freeze({ GOING_DOWN: T.DOWN_MS, AT_HANGAR: 0, GOING_UP: T.UP_MS });
function liftInputs(deck, use, now) {
  return Object.keys(deck.lifts).flatMap((lift) => {
    const { state, since } = deck.lifts[lift];
    if (state === 'AT_HANGAR' && !isLiftDone(deck, lift)) return [];
    if (state !== 'AT_DECK') return now >= since + RIDE_MS[state] ? [['lifted', { lift }]] : [];
    const { sides, isPlayer, isAwaited } = T.onLift(deck, lift), isReady = sides.length > 0 && sides.every(s => deck.jets[s].isBelow && deck.jets[s].queue === null);
    return isReady && !isPlayer && !isAwaited && (use.isLandingAreaClosed || !deck.plan.elevators[lift].isInLandingArea) ? [['ride', { lift }]] : [];
  });
}

/** Nothing flies soon, nobody lands, no tow is under way or waits, but of those that go below: two on one elevator go together. */
function isQuiet(world, ship, deck, use, now) {
  return !runningWindow(world, ship) && !use.isLandingAreaReady && windowsOf(world, ship).every(w => !isAhead(w) || w.startAt - now >= QUIET_MS)
    && Object.values(deck.jets).every(j => (j.queue === null || j.isBelow) && j.state !== 'TOWED');
}

function autoInputs(world, ship, deck, use, now) {
  const wants = deckWants(world, ship), wanted = wants === null || wants === deck.insteadOf ? deck.setFor : wants;
  if (wanted !== deck.setFor || Object.values(deck.jets).some(j => !j.isByHand && R.isInWay(deck, j))) return [['respot', { setFor: wanted }]];
  const side = R.nextSpot(deck, MOST_USED) === null ? R.spotToOpen(deck, MOST_USED) : null;
  if (side) return [['open', { side }]];
  const move = isQuiet(world, ship, deck, use, now) ? stockMove(deck, use) : null;
  return move ? [move] : [];
}

/** @returns {object[]} Inputs, source `world`; only the first is certain to fit once another was applied */
function deckInputs(world, ship, lookups, now) {
  const handled = lookups.deckPlanOf(ship), deck = R.deckOf(world, ship, lookups);
  if (!deck) return [];
  const use = deckUse(world, ship, lookups), left = (unit) => lookups.deckUnits(ship).left.find(l => l.unit === unit) ?? null;
  const begin = wingInputs(deck, handled, now);
  const lost = deck.lost.filter(s => deck.jets[s] && !['LOST', 'OUT'].includes(deck.jets[s].state)).map(side => ['lose', { side }]);
  const due = begin.length ? begin : [...lost, ...repaired(deck, now).map(side => ['mark', { side, mark: null }]), ...playerInputs(world, ship, deck, left, lookups), ...hangarInputs(deck, now), ...liftInputs(deck, use, now), ...towInputs(deck, use, now),
    ...(world.places[ship].facts.deckCrew.state === 'AUTO' ? autoInputs(world, ship, deck, use, now) : [])];
  return due.map(([kind, args]) => ({ source: 'world', subjectId: ship, fact: 'deckJets', kind, args }));
}

module.exports = { deckInputs };
