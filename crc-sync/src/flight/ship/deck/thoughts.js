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
//     guide { side, places, isAnyHeading, use, now }   { led } how a pilot gets to the first of those places he can get to, and the directors along it (directing.js)
//     team { side, use, now }   { team } who tows that jet (teams.js) · service { use, now }   { call } who fuels or arms the next (services.js); `at` in each: when it was asked
//   keyOf(question, deck, args)   as long as it is the same an answer still holds · againMs(question, deck)   after so long it may be another one all the same: 0 each second, Infinity never
//   kindOf(question, args)   two kinds of one question are asked in the same second: the answer to each is kept

const R = require('./room.js');
const T = require('./tows.js');
const L = require('./lifts.js');
const { layoutFor, nextPlaces, isInWay, isOverAway } = require('./layout.js');
const { stockMove } = require('./stock.js');
const { unstick } = require('./stuck.js');
const { nextRoll } = require('./hangar.js');
const { wayOver } = require('./way-out.js');
const { typeOf } = require('./types.js');
const { teamFor } = require('./teams.js');
const { serviceCall } = require('./services.js');
const { directorsFor } = require('./directing.js');

const SETS = Object.freeze(['LAUNCH', 'RECOVERY', 'BOTH']);
const AGAIN_MS = 10_000, ROLLED_MS = 3_000; // so long the same is not looked for again: nobody rolls, or those who do have come 6 m further (with teams: they have work until then)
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

/** Round what stands there; jets that wait for a tow are where they are. With the directors along it. */
function guide(deck, { side, places, isAnyHeading, use, now }) {
  const u = deck.units.find(x => x.unit === deck.jets[side]?.unit), cold = Object.entries(deck.jets).filter(([, j]) => j.at && j.state === 'STANDING').map(([s, j]) => ({ ...j.at, type: j.type, side: s }));
  if (!u) return { led: null };
  const others = [...cold, ...deck.units.filter(x => x !== u).map(x => ({ ...x, type: typeOf(x.type) ?? 'F14' }))], from = { f: u.f, r: u.r, h: u.h ?? 0 };
  for (const to of places) { const way = wayOver(deck.plan, deck.setFor, from, to, others, isAnyHeading); if (way) return { led: atThen(directorsFor(deck, use, now, { side, unit: u.unit, way, type: typeOf(u.type) ?? 'F14' }), now) }; }
  return { led: null };
}
const atThen = (found, now) => found && { ...found, at: now };

const where = (j) => [j.type, j.state, j.mark, j.at, j.to, j.queue, j.isBelow, j.isByHand, j.isLanded, j.isLeft];
const byJets = (deck) => [deck.setFor, deck.isRespotDue, deck.landers, Object.entries(deck.jets).map(([side, j]) => [side, ...where(j)])];
const byUnits = (deck) => deck.units.map(u => [u.unit, u.type, ...[u.f, u.r].map(x => Math.round(x / ROUGH_M))]);
const byLifts = (deck) => Object.values(deck.lifts).map(l => l.state);
/** Where all stand, and who of them is over an elevator that is away; the elevators themselves come and go all the time. */
const byStanding = (deck) => [...byJets(deck), Object.keys(deck.jets).filter(s => R.isIdle(deck.jets[s]) && isOverAway(deck, deck.jets[s]))];
const byUse = (deck, { use }) => [...byJets(deck), byLifts(deck), Object.keys(deck.lifts).filter(no => L.isKept(deck, no)), use];

/** Who is free, and what the others are at: whoever was found is still free while it is the same. */
const byTeams = (deck, args) => [...byUse(deck, args), Object.entries(deck.teams.jobs).map(([side, j]) => [side, j.kind, j.state, j.people]), Object.values(deck.teams.tugs).map(t => t.side), deck.teams.needs];

const isAnyTowed = (deck) => Object.values(deck.jets).some(j => j.state === 'TOWED');

const QUESTIONS = Object.freeze({
  wing: { answer: wing, key: (_, { airWing }) => airWing, isTimed: true },
  layout: { answer: (deck) => layoutFor(deck, deck.setFor), key: byStanding, isTimed: true },
  start: { answer: (deck, { use, now, only, not }) => T.startDue(deck, use, now, undefined, { only, not }) ?? (only || not ? null : unstick(deck, use, now)), key: (deck, args) => [args.only, args.not, ...byUse(deck, args), ...(deck.teams ? [byUnits(deck)] : [])], againMs: (deck) => (!deck.teams ? 0 : isAnyTowed(deck) ? ROLLED_MS : AGAIN_MS), kindOf: ({ only, not }) => (only ? 'only' : not ? 'not' : '') },
  reroute: { answer: (deck, { use, now }) => T.rerouteDue(deck, use, now), key: byUse, isTimed: true },
  end: { answer: end, key: (deck, { side }) => [side, ...byJets(deck)], isTimed: true },
  hangar: { answer: (deck, { now }) => nextRoll(deck, now), key: (deck) => [...byJets(deck), byLifts(deck), Object.values(deck.jets).map(j => [j.lift, j.since])], isTimed: true },
  inWay: { answer: (deck) => Object.keys(deck.jets).filter(side => !deck.jets[side].isByHand && isInWay(deck, deck.jets[side])), key: byStanding },
  stock: { answer: (deck, { use, now, isStill }) => stockMove(deck, use, now, isStill), key: (deck, args) => [args.isStill, ...byUse(deck, args), byUnits(deck), Object.values(deck.jets).map(j => j.lift)], isTimed: true },
  minutes: { answer: (deck) => Object.fromEntries(SETS.map(s => [s, Math.ceil(T.minutesFor(deck, layoutFor(deck, s)))])), key: (deck) => [...byJets(deck), byUnits(deck)] },
  series: { answer: series, key: (deck, { kinds }) => [kinds, ...byJets(deck), byUnits(deck)] },
  guide: { answer: guide, key: (deck, args) => [args.side, args.places, ...byTeams(deck, args), byUnits(deck)], againMs: () => AGAIN_MS }, // where there is no way it is a long search: not each second
  team: { answer: (deck, { side, use, now }) => ({ team: atThen(teamFor(deck, side, use, now), now) }), key: (deck, args) => [args.side, ...byTeams(deck, args), byUnits(deck)], isTimed: true },
  service: { answer: (deck, { use, now }) => ({ call: atThen(serviceCall(deck, use, now), now) }), key: (deck, args) => [deck.pumped, ...byTeams(deck, args), byUnits(deck)], isTimed: true },
  blockers: { answer: blockers, key: byUse, isTimed: true },
});

module.exports = {
  answerTo: (question, deck, args) => QUESTIONS[question].answer(deck, args),
  keyOf: (question, deck, args) => JSON.stringify(QUESTIONS[question].key(deck, args)),
  againMs: (question, deck) => { const { isTimed, againMs } = QUESTIONS[question]; return againMs ? againMs(deck) : isTimed ? 0 : Infinity; },
  kindOf: (question, args) => QUESTIONS[question].kindOf?.(args) ?? '',
};
