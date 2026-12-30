'use strict';

// What is due on a ship's flight deck now, as world inputs (state page J, B, E; ADR 0227). Pure; the runtime asks once a second and again after each one it
// sent (flight-runtime/ships/deck/index.js), so an input here is made for the world as it stands.
//   the air wing      it is there as the file names it, at the start of a mission or after the file has changed
//   players           one that appears has taken a jet of the wing: his own by its side number, else one from the hangar, a spare, one on deck. One that is gone
//                     leaves it where he stood, or it is below again
//   destroyed         a cold jet DCS has no more is off the deck for the rest of the mission
//   tows, elevators   the next that may begin, those that are over, and another way for one somebody stands in the way of; one that gets no farther for minutes
//                     is broken off, and waits in line again where it stands
//   respot            where the jets go is looked for on the deck as it is (deck/layout.js), beside the server's work: `lookups.deckThought` has no answer until it is found
//   the hangar        a jet has a place there, and rolls to its elevator and from it while that waits (deck/hangar.js)
//   AUTO (deckCrew)   the deck is set for the window that comes; what stands in the way is towed; a spot for the next Hornet is kept free;
//                     while nothing flies soon a broken jet goes below and a ready one comes up (deck/stock.js)
//                     What HANDLER said by hand stays: a jet he put somewhere (`isByHand`), and what he set the deck for (`insteadOf`) until another window comes

const R = require('./deck/room.js');
const T = require('./deck/tows.js');
const L = require('./deck/lifts.js');
const G = require('./deck/geometry.js');
const W = require('./deck/way.js');
const { hangarInputs, isLiftDone } = require('./deck/hangar.js');
const { typeOf } = require('./deck/types.js');
const { repaired } = require('./deck/stock.js');
const { windowsOf, runningWindow } = require('./reads.js');
const { isAhead } = require('./windows.js');
const { MINUTE_MS } = require('./limits.js');
const { deckUse, catapultNo } = require('./deck-use.js');
const { crewDue, followDue, isLetGo, isSecured } = require('./deck/crew/drive.js');
const { askedDone } = require('./deck/crew/needs.js');
const { deckWants } = require('./deck-wants.js');
const { shipAircraftOf } = require('../ship-aircraft/reads.js');

const PARKED_M = 3, AT_CATAPULT_M = 3.5;
const placeOf = ([f, r, h]) => ({ f, r, h });
const MOST_USED = 'FA18';
const QUIET_MS = 8 * MINUTE_MS; // so long before a window no jet is taken up or down any more: a ride with both tows takes some five
const WAIT_MS = 3 * 60_000; // so long a tow that has come to its place waits for the jet that is to leave it
const NEW = Object.freeze({ mark: null, at: null, to: null, queue: null, isBelow: false, isLanded: false, since: null, lift: null, unit: null, isByHand: false, way: null });

/** Every jet of the file: on deck as far as there is room, the rest below. */
function wingOf({ airWing }, places, now) {
  return Object.fromEntries(airWing.map(({ side, type, downMin }) => {
    const at = places[side] ?? null;
    return [side, { ...NEW, type, state: at ? 'STANDING' : 'HANGAR', at, ...(downMin === undefined ? {} : { mark: 'DOWN', fixedAt: now + downMin * MINUTE_MS }) }];
  }));
}

/** Null: it is there. Until its places are found nothing else happens on deck. */
function wingInputs(deck, handled, now, think) {
  const [has, wants] = [Object.keys(deck.jets).sort(), handled.airWing.map(j => j.side).sort()];
  if (has.join() === wants.join()) return null;
  const places = think('wing', { airWing: handled.airWing });
  return places ? [['begin', { jets: wingOf(handled, places, now) }]] : [];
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

/** The deck is to be set anew, and where the jets go is found. */
function respotInputs(deck, think) {
  const moves = deck.isRespotDue ? think('layout', {}) : null;
  return moves ? [['park', { moves }]] : [];
}

/** Where a tow that is over puts it: its place; undefined while the one that stands there is about to leave, or another place is looked for; null: below. */
function placeFor(deck, side, now, think) {
  const jet = deck.jets[side], { to } = jet, there = R.standingAt(deck, to, side);
  if (!there.length) return to;
  const isLeaving = there.every(q => q.side && (deck.jets[q.side].queue !== null || deck.jets[q.side].isBelow));
  if (isLeaving && now < jet.since + W.towedMs(W.wayOf(jet)) + WAIT_MS) return undefined;
  return think('end', { side })?.at;
}

function towInputs(deck, use, now, think) {
  const over = Object.keys(deck.jets).filter(s => deck.jets[s].state === 'TOWED' && T.isTowOver(deck, s, now) && isLetGo(deck, s)).map(side => [side, placeFor(deck, side, now, think)]).filter(([, at]) => at !== undefined);
  const isRolling = Object.values(deck.jets).some(j => j.state === 'TOWED'), isWaiting = !deck.isRespotDue && Object.values(deck.jets).some(j => j.queue !== null);
  const round = isRolling ? think('reroute', { use, now }) : null, next = round || !isWaiting || deck.teams ? null : think('start', { use, now });
  const stuck = Object.keys(deck.jets).filter(s => deck.jets[s].state === 'TOWED' && deck.towed[s]?.isStuck && s !== round?.side && isLetGo(deck, s)).slice(0, 1).map(side => ['halt', { side }]);
  return [...stuck, ...over.map(([side, at]) => ['arrive', { side, at }]), ...(round && !followDue(deck, round.side, now) ? [['reroute', round]] : []), ...(next ? [next.moves ? ['park', next] : ['start', next]] : [])];
}

const RIDE_MS = Object.freeze({ GOING_DOWN: L.DOWN_MS, AT_HANGAR: 0, GOING_UP: L.UP_MS });
function liftInputs(deck, use, now) {
  return Object.keys(deck.lifts).flatMap((lift) => {
    const { state, since } = deck.lifts[lift];
    if (state === 'AT_HANGAR' && (!isLiftDone(deck, lift) || T.keepsLift(deck, lift, now).length)) return [];
    if (state !== 'AT_DECK') return now >= since + RIDE_MS[state] ? [['lifted', { lift }]] : [];
    const { sides, isAwaited } = L.onLift(deck, lift), isReady = sides.length > 0 && sides.every(s => deck.jets[s].isBelow && deck.jets[s].queue === null);
    return isReady && !isAwaited && isSecured(deck, sides) && !T.keepsLift(deck, lift, now).length && (use.isLandingAreaClosed || !deck.plan.elevators[lift].isInLandingArea) ? [['ride', { lift }]] : [];
  });
}

/** Nothing flies soon and nobody lands. */
const isQuiet = (world, ship, use, now) => !runningWindow(world, ship) && !use.isLandingAreaReady && windowsOf(world, ship).every(w => !isAhead(w) || w.startAt - now >= QUIET_MS);
/** No tow is under way or waits, but of those that go below: two on one elevator go together. */
const isStill = (deck) => Object.values(deck.jets).every(j => (j.queue === null || j.isBelow) && j.state !== 'TOWED');

function autoInputs(world, ship, deck, use, now, think) {
  const wants = deckWants(world, ship), wanted = wants === null || wants === deck.insteadOf ? deck.setFor : wants;
  if (wanted !== deck.setFor || (!deck.isRespotDue && think('inWay', {})?.length > 0)) return [['respot', { setFor: wanted }]];
  const side = R.nextSpot(deck, MOST_USED) === null ? R.spotToOpen(deck, MOST_USED) : null;
  if (side) return [['open', { side }]];
  const move = !deck.isRespotDue && isQuiet(world, ship, use, now) ? think('stock', { use, now, isStill: isStill(deck) }) : null;
  return move ? [move] : [];
}

/** The pilots who are led: to the catapult they were told, and from the wires to a place to park. */
function goingOn(world, ship, deck) {
  const sideOf = (unit) => Object.keys(deck.jets).find(s => deck.jets[s].state === 'OUT' && deck.jets[s].unit === unit) ?? null, spare = R.landingRoom(deck);
  const told = shipAircraftOf(world, ship).filter(a => a.facts.launch.values.told).map(a => ({ unit: a.unit, side: sideOf(a.unit), no: catapultNo(a.facts.launch.values.catapult), places: [placeOf(deck.plan.catapults[catapultNo(a.facts.launch.values.catapult)])], isToCatapult: true }));
  const landed = deck.units.filter(u => u.isLanded && !told.some(t => t.unit === u.unit) && (deck.teams?.jobs[sideOf(u.unit)]?.kind === 'GUIDE' || !deck.plan.landing.some(p => G.gap(placeOf(p), u) < PARKED_M))).map((u, i) => ({ unit: u.unit, side: sideOf(u.unit), places: spare.slice(i), isToCatapult: false }));
  const isThere = (g) => { const u = deck.units.find(x => x.unit === g.unit); return Boolean(u) && g.places.some(p => G.gap(p, u) < (g.isToCatapult ? AT_CATAPULT_M : 2)); };
  return [...told, ...landed].filter(g => g.side && (g.places.length || deck.teams?.jobs[g.side])).map(g => ({ ...g, isThere: isThere(g) }));
}

/** Pilots who sit in their jet at a place to park, led nowhere: they get fuel there. */
const pumpedOn = (deck, going) => Object.keys(deck.jets).filter((s) => {
  const u = deck.jets[s].state === 'OUT' && deck.teams.jobs[s]?.kind !== 'GUIDE' && !going.some(g => g.side === s && g.isToCatapult) && deck.units.find(x => x.unit === deck.jets[s].unit);
  return u && u.isLanded && deck.plan.landing.some(p => G.gap(placeOf(p), u) < PARKED_M);
});

/** How long nothing flies or lands yet. */
function quietMs(world, ship, use, now) {
  const next = windowsOf(world, ship).filter(isAhead).map(w => w.startAt - now).sort((a, b) => a - b)[0] ?? Infinity;
  return runningWindow(world, ship) || !use.isLandingAreaClosed || use.launching.length ? 0 : next;
}
function crewInputs(world, ship, deck, tugs, use, now, think, as, going) {
  const round = Object.values(deck.jets).some(j => j.state === 'TOWED') ? think('reroute', { use, now }) : null, follow = round ? followDue(deck, round.side, now) : null;
  if (follow) return as('deckTeams', [follow]);
  const windows = windowsOf(world, ship).filter(isAhead).sort((a, b) => a.startAt - b.startAt), due = crewDue(deck, { tugs, use, going, windows, now, think, quietMs: quietMs(world, ship, use, now) });
  if (due.isAgain) return as('deckFirst', [['begun', {}]]);
  return [...as('deckTeams', due.crew), ...as('deckJets', due.jets), ...(due.crew.length || due.jets.length ? [] : as('deckFirst', askedDone(deck)))];
}

/** @returns {object[]} Inputs, source `world`; only the first is certain to fit once another was applied */
function deckInputs(world, ship, lookups, now) {
  const handled = lookups.deckPlanOf(ship), on = R.deckOf(world, ship, lookups);
  if (!on) return [];
  const going = on.teams ? goingOn(world, ship, on) : [], deck = on.teams ? { ...on, pumped: pumpedOn(on, going) } : on;
  const use = deckUse(world, ship, lookups), left = (unit) => lookups.deckUnits(ship).left.find(l => l.unit === unit) ?? null;
  const think = (question, args) => lookups.deckThought(ship, question, deck, args), begin = wingInputs(deck, handled, now, think);
  const lost = deck.lost.filter(s => deck.jets[s] && !['LOST', 'OUT'].includes(deck.jets[s].state)).map(side => ['lose', { side }]);
  const due = begin ?? [...lost, ...repaired(deck, now).map(side => ['mark', { side, mark: null }]), ...playerInputs(world, ship, deck, left, lookups), ...hangarInputs(deck, now, () => think('hangar', { now })), ...liftInputs(deck, use, now), ...respotInputs(deck, think), ...towInputs(deck, use, now, think),
    ...(world.places[ship].facts.deckCrew.state === 'AUTO' ? autoInputs(world, ship, deck, use, now, think) : [])];
  const as = (fact, inputs) => inputs.map(([kind, args]) => ({ source: 'world', subjectId: ship, fact, kind, args }));
  return [...as('deckJets', due), ...(deck.teams && !begin ? crewInputs(world, ship, deck, handled.teams.tugs, use, now, think, as, going) : [])];
}

module.exports = { deckInputs };
