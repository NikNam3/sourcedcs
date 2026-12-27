'use strict';

// The launch as the handler plans it (CV NATOPS 5.1, 7.1): which catapult each pilot gets and when he may taxi. Pure.
//   proposedCatapults(world, ship, lookups) -> { aircraft id: catapult id }   for those on the list who have none: a free one with the fewest jets on it,
//                                              the nearest of those. DCS lets a pilot take any: it is a word to him
//   launchDue(world, ship, lookups, now)    AUTO (deckCrew): the world inputs that do it, as deck-due.js's
//     a pilot who appears         on the list, for the launch that runs or comes next
//     his launch is on, or he has said he is up and ready    a catapult · then TAXI
//     he stands on another catapult than his                 that one is his
// What HANDLER said stays: one he took off the list, or whose jet is DOWN, is left alone (launch `byHand`). Nobody who has flown is put on the list, nobody on HOLD is told, and the recovery tankers are flown by crc-sync.

const { deckOf, onCatapult } = require('./deck/room.js');
const { gap } = require('./deck/geometry.js');
const { catapultNo } = require('./deck-use.js');
const { windowsOf, openWindow, landingAreaOf } = require('./reads.js');
const { launches, isOver } = require('./windows.js');
const { MINUTE_MS } = require('./limits.js');
const { shipAircraftOf, isOnDeck } = require('../ship-aircraft/reads.js');

const TAXI_BEFORE_MS = 5 * MINUTE_MS; // so long before the launch those who are ready are told
const ON_LIST = ['LISTED', 'UP_AND_READY'];

const isListed = (a) => ON_LIST.includes(a.facts.launch.state);
const planOf = (a) => a.facts.launch.values;
const inOrder = (a, b) => (planOf(a).order ?? 100) - (planOf(b).order ?? 100) || (b.facts.launch.state === 'UP_AND_READY') - (a.facts.launch.state === 'UP_AND_READY');
const nextLaunch = (world, ship) => windowsOf(world, ship).filter(w => launches(w) && !isOver(w)).sort((a, b) => (a.openedAt ?? a.startAt) - (b.openedAt ?? b.startAt))[0] ?? null;

/** The catapults a jet may be given now, by number. */
function openCatapults(world, ship, lookups, deck) {
  const next = nextLaunch(world, ship), isUsed = !['CLOSED', null].includes(landingAreaOf(world, ship));
  const needsClear = next?.kind === 'BOTH' || (isUsed && (next === null || next.openedAt !== null)); // before a launch still to come the recovery is over and the landing area closed
  return lookups.catapultsOf(ship).filter(id => (!needsClear || lookups.isClearOfLandingArea(id) === true) && onCatapult(deck, catapultNo(id)).blocked.length === 0);
}

function proposedCatapults(world, ship, lookups) {
  const deck = deckOf(world, ship, lookups);
  if (!deck) return {};
  const listed = shipAircraftOf(world, ship).filter(isListed).sort(inOrder), open = openCatapults(world, ship, lookups, deck), jets = new Map(open.map(id => [id, 0])), out = {};
  for (const a of listed) if (jets.has(planOf(a).catapult)) jets.set(planOf(a).catapult, jets.get(planOf(a).catapult) + 1);
  for (const a of listed.filter(x => planOf(x).catapult === null && planOf(x).byHand === null)) {
    const at = deck.units.find(u => u.unit === a.unit) ?? null, far = (id) => { const [f, r] = deck.plan.catapults[catapultNo(id)]; return at ? gap(at, { f, r }) : 0; };
    const [first] = [...open].sort((x, y) => jets.get(x) - jets.get(y) || far(x) - far(y));
    if (!first) break;
    out[a.id] = first;
    jets.set(first, jets.get(first) + 1);
  }
  return out;
}

function launchDue(world, ship, lookups, now) {
  const deck = deckOf(world, ship, lookups);
  if (!deck || world.places[ship].facts.deckCrew.state !== 'AUTO') return [];
  const next = nextLaunch(world, ship), isOpen = next !== null && openWindow(world, ship)?.id === next.id;
  const pilots = shipAircraftOf(world, ship).filter(a => a.facts.tanker.state === 'NONE' && isOnDeck(world, a) && deck.units.some(u => u.unit === a.unit));
  const to = (a, kind, args = {}) => ({ source: 'world', subjectId: a.id, fact: 'launch', kind, args });
  const on = new Map(lookups.catapultsOf(ship).map(id => [onCatapult(deck, catapultNo(id)).by, id])), proposed = proposedCatapults(world, ship, lookups);
  return pilots.filter(a => planOf(a).byHand === null).sort(inOrder).flatMap((a) => {
    if (!isListed(a)) return [next?.event ? to(a, 'plan', { event: next.event }) : to(a, 'list')];
    const { catapult, event, hold, told } = planOf(a), standsOn = on.get(a.unit) ?? null, isHis = next !== null && (event ?? next.event) === next.event;
    if (standsOn !== null && standsOn !== catapult) return [to(a, 'plan', { catapult: standsOn })];
    const isDue = isHis && (isOpen || (a.facts.launch.state === 'UP_AND_READY' && next.startAt - now <= TAXI_BEFORE_MS));
    if (!isDue || hold || told) return [];
    if (catapult !== null) return [to(a, 'tell')];
    return proposed[a.id] ? [to(a, 'plan', { catapult: proposed[a.id] })] : [];
  });
}

module.exports = { proposedCatapults, launchDue };
