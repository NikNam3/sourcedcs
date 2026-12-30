'use strict';

// What takes too long to work out between two seconds of the server: places and ways on a flight deck (docs/adr/0235). Pure: a question and a deck of plain
// data in, plain data out, so that it is asked in another thread (flight-runtime/ships/deck/thinker.js). A Deck is room.js's.
//   answerTo(question, deck, args)
//     wing { airWing }        { side: { f, r, h } or null } where the jets of the file stand when a mission begins
//     layout {}               [{ side, to }] the moves that set the deck for `setFor` (layout.js)
//     start { use, now, only, not }   the next tow, among those sides only or without those, or { moves } where none finds a way (stuck.js), reroute { use, now } another way for one, or null (tows.js)
//     end { side }            { side, at } where a tow whose place is taken puts the jet instead, `at` null: below
//     hangar { now }          { side, to, way } the next that rolls below, `side` null: none now, `way` null: there is none, it is put there (hangar.js)
//     inWay {}                [side] those that stand where the deck, as it is set, has to be clear (layout.js)
//     stock { use, now, isStill }   [kind, args] or null (stock.js)
//     minutes {}              { LAUNCH, RECOVERY, BOTH } how long that respot would take from now
//     series { kinds }        [minutes] to set the deck for each of them, one after the other
//     blockers { use }        { side: [{ side } or { unit }] } who is in the way of those that find none (tows.js)
//     guide { unit, places, isAnyHeading }   { way: [{ f, r, h }] or null } how a pilot gets from where he is to the first of those places he can get to (directing.js)
//   keyOf(question, deck, args)   as long as it is the same an answer still holds · isTimed(question)   it may be another one a second later all the same

const R = require('./room.js');
const T = require('./tows.js');
const L = require('./lifts.js');
const { layoutFor, nextPlaces, isInWay, isOverAway } = require('./layout.js');
const { stockMove } = require('./stock.js');
const { unstick } = require('./stuck.js');
const { nextRoll } = require('./hangar.js');
const { wayOver } = require('./way-out.js');
const { typeOf } = require('./types.js');

const SETS = Object.freeze(['LAUNCH', 'RECOVERY', 'BOTH']);
const ROUGH_M = 5; // a player who taxis changes no estimate with each metre

const STANDING = Object.freeze({ state: 'STANDING', at: { f: 0, r: 0, h: 0 }, to: null, queue: null, isBelow: false, isLanded: false, isByHand: false, mark: null });
function wing(deck, { airWing }) {
  const jets = Object.fromEntries(airWing.map(({ side, type, downMin }) => [side, { ...STANDING, type, mark: downMin === undefined ? null : 'DOWN' }]));
  return Object.fromEntries(layoutFor({ ...deck, jets }, 'LAUNCH', { isAnew: true }).map(({ side, to }) => [side, to]));
}

const waiting = ({ jets }) => Object.entries(jets).filter(([, j]) => j.queue !== null || j.state === 'TOWED').map(([side, j]) => ({ side, to: j.to }));
/** The deck when those tows are over. */
function after(deck, moves, setFor) {
  const jets = { ...deck.jets };
  for (const { side, to } of moves) jets[side] = { ...jets[side], state: to ? 'STANDING' : 'HANGAR', at: to, to: null, queue: null, isBelow: to === null };
  return { ...deck, jets, setFor, isRespotDue: false, towed: {} };
}

function series(deck, { kinds }) {
  let then = deck;
  return kinds.map((kind) => {
    const moves = then.setFor === kind && !then.isRespotDue ? waiting(then) : layoutFor(then, kind), minutes = moves.length ? T.minutesFor(then, moves) : 0;
    then = after(then, moves, kind);
    return minutes;
  });
}

const end = (deck, { side }) => ({ side, at: nextPlaces(deck, deck.jets[side].type, 12, side).find(p => !R.standingAt(deck, p, side).length && !L.isGoingDown(deck, p, side)) ?? null });
const blockers = (deck, { use }) => Object.fromEntries(Object.keys(deck.jets).map(side => [side, T.blockersOf(deck, side, use)]).filter(([, by]) => by));

/** Round what stands there; jets that wait for a tow are where they are. */
function guide(deck, { unit, places, isAnyHeading }) {
  const u = deck.units.find(x => x.unit === unit), cold = Object.entries(deck.jets).filter(([, j]) => j.at && j.state === 'STANDING').map(([side, j]) => ({ ...j.at, type: j.type, side }));
  const others = [...cold, ...deck.units.filter(x => x !== u).map(x => ({ ...x, type: typeOf(x.type) ?? 'F14' }))], from = u && { f: u.f, r: u.r, h: u.h ?? 0 };
  for (const to of u ? places : []) { const way = wayOver(deck.plan, deck.setFor, from, to, others, isAnyHeading); if (way) return { way }; }
  return { way: null };
}

const where = (j) => [j.type, j.state, j.mark, j.at, j.to, j.queue, j.isBelow, j.isByHand, j.isLanded, j.isLeft];
const byJets = (deck) => [deck.setFor, deck.isRespotDue, deck.landers, Object.entries(deck.jets).map(([side, j]) => [side, ...where(j)])];
const byUnits = (deck) => deck.units.map(u => [u.unit, u.type, ...[u.f, u.r].map(x => Math.round(x / ROUGH_M))]);
const byLifts = (deck) => Object.values(deck.lifts).map(l => l.state);
/** Where all stand, and who of them is over an elevator that is away; the elevators themselves come and go all the time. */
const byStanding = (deck) => [...byJets(deck), Object.keys(deck.jets).filter(s => R.isIdle(deck.jets[s]) && isOverAway(deck, deck.jets[s]))];
const byUse = (deck, { use }) => [...byJets(deck), byLifts(deck), Object.keys(deck.lifts).filter(no => L.isKept(deck, no)), use];

const QUESTIONS = Object.freeze({
  wing: { answer: wing, key: (_, { airWing }) => airWing, isTimed: true },
  layout: { answer: (deck) => layoutFor(deck, deck.setFor), key: byStanding, isTimed: true },
  start: { answer: (deck, { use, now, only, not }) => T.startDue(deck, use, now, undefined, { only, not }) ?? (only || not ? null : unstick(deck, use, now)), key: (deck, args) => [args.only, args.not, ...byUse(deck, args)], isTimed: true },
  reroute: { answer: (deck, { use, now }) => T.rerouteDue(deck, use, now), key: byUse, isTimed: true },
  end: { answer: end, key: (deck, { side }) => [side, ...byJets(deck)], isTimed: true },
  hangar: { answer: (deck, { now }) => nextRoll(deck, now), key: (deck) => [...byJets(deck), byLifts(deck), Object.values(deck.jets).map(j => [j.lift, j.since])], isTimed: true },
  inWay: { answer: (deck) => Object.keys(deck.jets).filter(side => !deck.jets[side].isByHand && isInWay(deck, deck.jets[side])), key: byStanding },
  stock: { answer: (deck, { use, now, isStill }) => stockMove(deck, use, now, isStill), key: (deck, args) => [args.isStill, ...byUse(deck, args), byUnits(deck), Object.values(deck.jets).map(j => j.lift)], isTimed: true },
  minutes: { answer: (deck) => Object.fromEntries(SETS.map(s => [s, Math.ceil(T.minutesFor(deck, layoutFor(deck, s)))])), key: (deck) => [...byJets(deck), byUnits(deck)] },
  series: { answer: series, key: (deck, { kinds }) => [kinds, ...byJets(deck), byUnits(deck)] },
  guide: { answer: guide, key: (deck, { unit, places }) => [unit, places, ...byJets(deck), byUnits(deck)] },
  blockers: { answer: blockers, key: byUse, isTimed: true },
});

module.exports = {
  answerTo: (question, deck, args) => QUESTIONS[question].answer(deck, args),
  keyOf: (question, deck, args) => JSON.stringify(QUESTIONS[question].key(deck, args)),
  isTimed: (question) => QUESTIONS[question].isTimed === true,
};
