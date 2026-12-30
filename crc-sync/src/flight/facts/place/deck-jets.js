'use strict';

// deckJets, a place fact of a ship: her air wing's cold jets, the ones nobody sits in, and the elevators that carry them (state page machines J, B and E;
// ADR 0227). Each is a display object in DCS, put where this says. A player's aircraft is never one of them: DCS places it, its pilot moves it.
//   values { setFor, insteadOf, isRespotDue, jets: { side: Jet }, lifts: { number: Lift } }
//   setFor   LAUNCH, RECOVERY or BOTH: what the deck is set for, and which places and spots that leaves free (ship/deck/plans)
//   insteadOf   what the air plan wanted when HANDLER set it for something else: AUTO leaves it so until the plan wants another; else null
//   isRespotDue   it is to be set for that, and nobody has said yet where each jet goes
//   Jet { type, state, mark, at, to, queue, isBelow, isLanded, since, lift, unit, isByHand, way, isLeft }
//     STANDING  on deck, `at`. With `queue` (a number, lowest first) it waits for its tow to `to`, or below. `isBelow`: it goes down with the elevator it stands on
//     TOWED     on its way from `at` to `to` since `since`, over `way` (ship/deck/way.js)
//     RIDING    on elevator `lift`, down if `isBelow`, else up · HANGAR below, `at` its place there, with `lift` on its way to that elevator or from it · OUT  a player has it, DCS unit `unit` · LOST  destroyed: gone until the next mission
//     mark      SPARE, DOWN (broken) or null · isLanded  it stands where DCS led it after its landing · isByHand  HANDLER put it there: AUTO leaves it, and one he
//               sent below until the deck is set for something else; his own RESPOT lets go of both, and so does handing the deck to AUTO · isLeft  its tow was broken off there
//   Lift { state, since }   AT_DECK, GOING_DOWN, AT_HANGAR, GOING_UP
// Kinds: HANDLER, and the world while he lets it (deckCrew AUTO): `respot { setFor }`, `tow { side, to: { f, r, h } }`, `stop { side }`, `turn { side, h }`,
// `lower { side }`, `raise { side }`, `mark { side, mark }`, `open { side }` (away at once: a player waits for the spot). The world alone:
// `release` (deckCrew went to AUTO: nothing is held by hand any more), `park { moves: [{ side, to }] }` (where each goes for a respot, `to` null: below), `begin { jets }`, `stow { side, at }`, `roll { side, to, way }`, `rolled { side }` (in the hangar: ship/deck/hangar.js), `start { side, to, way }`, `reroute { side, way }`, `halt { side }`, `arrive { side, at }` (null: no room, it is below), `ride { lift }`, `lifted { lift }`, `take { side, unit }`,
// `leave { side, at, isLanded }`, `lose { side }`. When each is due: ship/deck-due.js.

const { defineFact, checkArgs } = require('../../fact-kit.js');
const { refuse } = require('../../refusal.js');
const { ROLES } = require('../../../facility/roles.js');
const { TYPES } = require('../../ship/deck/types.js');
const G = require('../../ship/deck/geometry.js');
const R = require('../../ship/deck/room.js');
const T = require('../../ship/deck/tows.js');
const L = require('../../ship/deck/lifts.js');
const { standingOver } = require('../../ship/deck/opening.js');
const { isInCatapultArea } = require('../../ship/deck/catapult-area.js');
const { areWheelsOn, inboard } = require('../../ship/deck/way-room.js');
const { deckWants } = require('../../ship/deck-wants.js');
const { deckUse } = require('../../ship/deck-use.js');
const { checkDeckJets, isPlace, isWay, SETS, MARKS } = require('./deck-jets-check.js');

const SNAP_M = 8, HERE_M = 2;
const badArgs = (detail) => refuse('BAD_ARGS', { detail });
const wrong = (detail) => refuse('BAD_TRANSITION', { detail });
const compass = (deg) => ((deg % 360) + 360) % 360;
const BELOW = Object.freeze({ state: 'HANGAR', at: null, to: null, queue: null, isBelow: false, isLanded: false, since: null, lift: null, unit: null, isByHand: false, way: null, isLeft: false });
const STILL = Object.freeze({ ...BELOW, state: 'STANDING' });

/** `next(q)` for a ship whose deck is worked; q { v, args, ctx, deck, use, jet }, `jet` of `args.side`. It answers a refusal or the values that change. */
const worked = (required, next) => (fact, args, ctx) => {
  const bad = checkArgs(args, { required });
  if (bad) return bad;
  const deck = R.deckOf(ctx.world, ctx.subjectId, ctx.lookups), v = fact.values;
  if (!deck) return refuse('DECK_NOT_WORKED', { detail: ctx.subjectId });
  const jet = required.includes('side') ? (Object.hasOwn(v.jets, String(args.side)) ? v.jets[args.side] : null) : undefined;
  if (jet === null) return badArgs(`no jet ${args.side} in the air wing`);
  const out = next({ v, args, ctx, deck, jet, use: deckUse(ctx.world, ctx.subjectId, ctx.lookups) });
  return out.refusal ? out : { state: fact.state, values: { ...v, ...out } };
};
const put = (v, side, change) => ({ jets: { ...v.jets, [side]: { ...v.jets[side], ...change } } });
const lastInLine = (v) => Math.max(0, ...Object.values(v.jets).map(j => j.queue ?? 0)) + 1;
const isHand = (ctx) => ctx.source === 'controller';
const isLift = (v, no) => Object.hasOwn(v.lifts, String(no));
const liftTo = (v, no, state, now) => ({ lifts: { ...v.lifts, [no]: { state, since: now } } });

/** A place with its own heading when it is let go near one, else as it was let go, its wheels on the deck; null: they cannot be. The place it stands on
 *  draws it back only when it was hardly moved. */
function snapped(plan, p, from) {
  const isHere = G.gap(p, from) < HERE_M && Math.abs((p.h - from.h + 540) % 360 - 180) < 1;
  const names = Object.keys(plan.places).filter(n => isHere || G.gap(G.placeAt(plan, n), from) >= 1).sort((a, b) => G.gap(G.placeAt(plan, a), p) - G.gap(G.placeAt(plan, b), p));
  const near = G.placeAt(plan, names[0]);
  return G.gap(near, p) < SNAP_M ? near : inboard(plan, { f: p.f, r: p.r, h: compass(p.h) });
}

function noRoom(deck, p, side) {
  if (L.isGoingDown(deck, p, side)) return refuse('NO_ROOM_ON_DECK', { detail: 'the elevator goes down' });
  if (R.isRoom(deck, p, side)) return null;
  const other = G.isOnDeck(deck.plan, p) ? R.whoIsNear(deck, p, side) : null;
  return refuse('NO_ROOM_ON_DECK', { detail: other?.side ?? (other ? 'a jet' : 'off the deck') });
}

/** What the respot before has ordered and no longer holds: who waits for it stays, and who is on the way to an elevator parks there. A broken jet, and what HANDLER ordered, still goes. */
function withdrawn(jets) {
  const isOff = (j) => !j.isByHand && j.mark !== 'DOWN' && ((j.state === 'STANDING' && (j.queue !== null || j.isBelow)) || (j.state === 'TOWED' && j.isBelow));
  return Object.fromEntries(Object.entries(jets).map(([side, j]) => [side, isOff(j) ? { ...j, isBelow: false, queue: null, to: j.state === 'TOWED' ? j.to : null } : j]));
}

/** No elevator for it: who stands over those that are at the deck. */
function noLift(deck) {
  const over = Object.keys(deck.lifts).filter(no => deck.lifts[no].state === 'AT_DECK').flatMap(no => standingOver(deck, no));
  const names = [...new Set(over.map(({ side, unit }) => side ?? Object.keys(deck.jets).find(s => deck.jets[s].unit === unit) ?? 'a jet'))];
  return refuse('NO_ELEVATOR', names.length ? { detail: names.join(' ') } : {});
}

/** Where each goes is found by itself (ship/deck/layout.js) and comes with `park`. */
const respot = worked(['setFor'], ({ v, args: { setFor }, ctx }) => {
  if (!SETS.includes(setFor)) return badArgs(`set for ${SETS.join(', ')}`);
  const isHis = isHand(ctx), isKept = (j) => j.isBelow || (!isHis && j.state !== 'HANGAR'); // where HANDLER put or ordered it: only his own RESPOT lets go of it, also for what the deck is set for already
  const freed = Object.fromEntries(Object.entries(v.jets).map(([side, j]) => [side, { ...j, isLanded: false, isByHand: j.isByHand && isKept(j) }]));
  const jets = isHis || setFor !== v.setFor ? withdrawn(freed) : { ...v.jets };
  const wants = deckWants(ctx.world, ctx.subjectId);
  return { setFor, insteadOf: isHis && wants !== setFor ? wants : null, isRespotDue: true, jets };
});

/** HANDLER gives the deck to AUTO: what he had put or ordered by hand is the world's to move again. */
const release = worked([], ({ v }) => ({ insteadOf: null, isRespotDue: true, jets: withdrawn(Object.fromEntries(Object.entries(v.jets).map(([side, j]) => [side, { ...j, isByHand: false }]))) }));

const isMove = (v, m) => m !== null && typeof m === 'object' && Object.hasOwn(v.jets, String(m.side)) && (m.to === null || isPlace(m.to));
const park = worked(['moves'], ({ v, args: { moves }, ctx, deck }) => {
  if (!Array.isArray(moves) || !moves.every(m => isMove(v, m))) return badArgs('moves: [{ side, to: a place on deck or null }]');
  const jets = { ...v.jets };
  let queue = lastInLine(v);
  for (const { side, to } of moves) {
    const jet = jets[side];
    if (!['STANDING', 'TOWED'].includes(jet.state)) return wrong(`${side} is ${jet.state}`);
    jets[side] = { ...jet, ...(jet.state === 'TOWED' ? { state: 'STANDING', at: T.stopAt(deck, side, ctx.now), since: null, way: null, isLeft: true } : {}), to, isBelow: to === null, queue: queue++ };
  }
  return { isRespotDue: false, jets };
});

const tow = worked(['side', 'to'], ({ v, args: { side, to }, ctx, deck, jet }) => {
  if (!isPlace(to)) return badArgs('a place on deck: { f, r, h }');
  if (jet.state !== 'STANDING') return wrong(`${side} is ${jet.state}`);
  const goal = snapped(deck.plan, to, jet.at);
  if (!goal) return refuse('NO_ROOM_ON_DECK', { detail: 'off the deck' });
  return noRoom(deck, goal, side) ?? put(v, side, { to: goal, queue: lastInLine(v), isBelow: false, isByHand: isHand(ctx) });
});

const stop = worked(['side'], ({ v, args: { side }, ctx, deck, jet }) => {
  const isByHand = isHand(ctx);
  if (jet.state === 'STANDING' && (jet.queue !== null || jet.isBelow)) return put(v, side, { ...STILL, at: jet.at, isLanded: jet.isLanded, isByHand });
  return jet.state === 'TOWED' ? put(v, side, { ...STILL, at: T.stopAt(deck, side, ctx.now), isByHand, isLeft: true }) : wrong(`${side} is not towed`);
});

const turn = worked(['side', 'h'], ({ v, args: { side, h }, ctx, deck, jet }) => {
  if (!Number.isFinite(h)) return badArgs('degrees from the bow');
  if (R.isIdle(jet) && areWheelsOn(deck.plan, jet.at) && !areWheelsOn(deck.plan, { ...jet.at, h })) return refuse('NO_ROOM_ON_DECK', { detail: 'off the deck' });
  return R.isIdle(jet) ? put(v, side, { at: { ...jet.at, h: compass(h) }, isByHand: isHand(ctx) || jet.isByHand }) : wrong(`${side} is ${jet.state}`);
});

const lower = worked(['side'], ({ v, args: { side }, ctx, deck, jet }) => {
  if (jet.state !== 'STANDING' || jet.isBelow) return wrong(`${side} is ${jet.isBelow ? 'going below' : jet.state}`);
  return L.hasLift(deck, side) ? put(v, side, { to: null, isBelow: true, queue: lastInLine(v), isByHand: isHand(ctx) }) : noLift(deck);
});

const raise = worked(['side'], ({ v, args: { side }, ctx, deck, use, jet }) => {
  if (jet.state !== 'HANGAR' || jet.lift !== null) return wrong(`${side} is ${jet.lift === null ? jet.state : `at elevator ${jet.lift}`}`);
  const free = L.liftToRaise(deck, use, no => T.isCrossed(deck, no, ctx.now));
  if (!free) return noLift(deck);
  const goes = put(v, side, { lift: free.lift, isBelow: false, isByHand: isHand(ctx) });
  return v.lifts[free.lift].state === 'AT_DECK' ? { ...goes, ...liftTo(v, free.lift, 'GOING_DOWN', ctx.now) } : goes;
});

const mark = worked(['side', 'mark'], ({ v, args, jet }) => {
  if (args.mark !== null && !MARKS.includes(args.mark)) return badArgs(`a mark is ${MARKS.join(', ')} or null`);
  if (jet.state === 'OUT') return wrong(`${args.side} is a player's`);
  if (jet.state === 'LOST') return wrong(`${args.side} is LOST`);
  return jet.mark === args.mark ? wrong(`${args.side} has it`) : put(v, args.side, { mark: args.mark, fixedAt: null });
});

const open = worked(['side'], ({ v, args: { side }, ctx, jet }) => (jet.state === 'STANDING' ? put(v, side, { ...BELOW, isByHand: isHand(ctx) }) : wrong(`${side} is ${jet.state}`)));

const start = worked(['side', 'to', 'way'], ({ v, args: { side, to, way }, ctx, jet }) => {
  if (!isPlace(to) || !isWay(way)) return badArgs('a place on deck and the way there');
  if (jet.state !== 'STANDING' || (jet.queue === null && jet.isByHand)) return wrong(`${side} waits for no tow`); // one that is parked goes too when it stands over the elevator others need (ship/deck/stuck.js)
  const isThere = G.gap(jet.at, to) < 1;
  const other = Object.keys(v.jets).find(s => s !== side && v.jets[s].queue !== null && v.jets[s].to !== null && G.gap(v.jets[s].to, to) < 1); // they change places (ship/deck/tows.js)
  const rest = other === undefined ? v : { ...v, ...put(v, other, { to: jet.to }) };
  return put(rest, side, isThere ? { at: to, to: null, queue: null, isLeft: false } : { state: 'TOWED', to, way, queue: null, since: ctx.now, isLanded: false, isLeft: false });
});

/** It gets no farther: it waits in line again, for the same place. */
const halt = worked(['side'], ({ v, args: { side }, ctx, deck, jet }) => (jet.state === 'TOWED'
  ? put(v, side, { state: 'STANDING', at: T.stopAt(deck, side, ctx.now), queue: lastInLine(v), since: null, way: null, isLeft: true }) : wrong(`${side} is not towed`)));

/** Another way for a tow under way, from where it is: somebody stands on the one it had. */
const reroute = worked(['side', 'way'], ({ v, args: { side, way }, ctx, jet }) => {
  if (!isWay(way)) return badArgs('the way there');
  return jet.state === 'TOWED' ? put(v, side, { at: way[0][0], way, since: Math.max(ctx.now, jet.since + 1) }) : wrong(`${side} is ${jet.state}`);
});

/** Nobody is parked there as the deck is set: it was only to get out of the way. */
const isAside = ({ plan, setFor }, at) => !plan.packs[setFor].some(({ within }) => G.isInside(within, at));
const arrive = worked(['side', 'at'], ({ v, args: { side, at }, deck, jet }) => {
  if (at !== null && !isPlace(at)) return badArgs('a place on deck, or null');
  if (jet.state !== 'TOWED') return wrong(`${side} is ${jet.state}`);
  return put(v, side, at === null ? BELOW : { ...STILL, at, isByHand: jet.isByHand, isBelow: jet.isBelow, queue: (jet.isBelow ? !L.isOnLift(deck, at) : !jet.isByHand && isAside(deck, at)) ? lastInLine(v) : null });
});

const ride = worked(['lift'], ({ v, args: { lift }, ctx, deck }) => {
  if (!isLift(v, lift) || v.lifts[lift].state !== 'AT_DECK') return wrong(`elevator ${lift} is not at the deck`);
  const { sides } = L.onLift(deck, lift);
  if (!sides.length || sides.some(s => !v.jets[s].isBelow)) return wrong(`nothing to lower on elevator ${lift}`);
  const jets = { ...v.jets };
  for (const side of sides) jets[side] = { ...jets[side], state: 'RIDING', queue: null, to: null, lift: String(lift) };
  return { jets, ...liftTo(v, lift, 'GOING_DOWN', ctx.now) };
});

const NEXT = Object.freeze({ GOING_DOWN: 'AT_HANGAR', AT_HANGAR: 'GOING_UP', GOING_UP: 'AT_DECK' });
const lifted = worked(['lift'], ({ v, args: { lift }, ctx, deck }) => {
  const next = isLift(v, lift) ? NEXT[v.lifts[lift].state] : undefined;
  if (!next) return wrong(`elevator ${lift} does not move`);
  const jets = { ...v.jets };
  for (const [side, j] of Object.entries(jets)) {
    if (j.lift !== String(lift)) continue;
    if (next === 'AT_HANGAR' && j.isBelow) jets[side] = { ...j, ...BELOW, at: j.at, lift: j.lift, isBelow: true, isByHand: j.isByHand }; // it rolls off (ship/deck/hangar.js)
    if (next === 'AT_DECK') jets[side] = { ...j, ...(deck.units.some(u => G.gap(u, j.at) < R.APART_M) ? BELOW : { ...STILL, at: j.at, isByHand: j.isByHand }) }; // a player has appeared there: it stayed below
  }
  return { jets, ...liftTo(v, lift, next, ctx.now) };
});

const stow = worked(['side', 'at'], ({ v, args: { side, at }, jet }) => {
  if (!isPlace(at)) return badArgs('a place in the hangar');
  return ['HANGAR', 'OUT'].includes(jet.state) && jet.at === null ? put(v, side, { at }) : wrong(`${side} has a place`);
});

/** `way` null: it is there at once. One that found no room on the elevator stays below. */
const roll = worked(['side', 'to', 'way'], ({ v, args: { side, to, way }, ctx, jet }) => {
  if (!isPlace(to) || !(way === null || isWay(way))) return badArgs('a place in the hangar and the way there, or null');
  if (jet.state !== 'HANGAR' || jet.lift === null || jet.since !== null) return wrong(`${side} has nowhere to roll`);
  return put(v, side, way === null ? hasRolled({ ...jet, to }) : { to, way, since: ctx.now });
});
const hasRolled = ({ at, to, lift, isBelow, isByHand }) => (isBelow || to === null ? { ...BELOW, at: isBelow ? to : at, isByHand } : { ...BELOW, state: 'RIDING', at: to ?? at, lift, isByHand });
const rolled = worked(['side'], ({ v, args: { side }, jet }) => (jet.state === 'HANGAR' && jet.lift !== null ? put(v, side, hasRolled(jet)) : wrong(`${side} does not roll`)));

const take = worked(['side', 'unit'], ({ v, args: { side, unit }, jet }) => {
  if (!Number.isInteger(unit)) return badArgs('a DCS unit');
  if (!['STANDING', 'HANGAR'].includes(jet.state)) return wrong(`${side} is ${jet.state}`);
  return put(v, side, { ...BELOW, state: 'OUT', at: jet.state === 'HANGAR' && jet.lift === null ? jet.at : null, unit, mark: null });
});

const leave = worked(['side', 'at', 'isLanded'], ({ v, args: { side, at, isLanded }, deck, jet }) => {
  if ((at !== null && !isPlace(at)) || typeof isLanded !== 'boolean') return badArgs('a place on deck or null, and whether it has landed');
  if (jet.state !== 'OUT') return wrong(`${side} is ${jet.state}`);
  const isOutOfWay = at !== null && !L.isGoingDown(deck, at, side) && !G.isInLandingArea(deck.plan, at) && !Object.keys(deck.plan.catapults).some(no => isInCatapultArea(deck.plan, at, no, jet.type)); // else it would wait there for a tow while jets land on it
  return put(v, side, isOutOfWay && R.isRoom(deck, at, side) ? { ...STILL, at: { ...at, h: compass(at.h) }, isLanded } : BELOW);
});

const lose = worked(['side'], ({ v, args: { side }, jet }) => (['LOST', 'OUT'].includes(jet.state) ? wrong(`${side} is ${jet.state}`) : put(v, side, { ...BELOW, state: 'LOST', mark: null })));

const begin = worked(['jets'], ({ args: { jets }, deck }) => {
  const problem = checkDeckJets({ setFor: 'LAUNCH', insteadOf: null, jets, lifts: {} });
  if (problem) return badArgs(problem);
  return { setFor: 'LAUNCH', insteadOf: null, isRespotDue: false, jets: structuredClone(jets), lifts: Object.fromEntries(Object.keys(deck.plan.elevators).map(no => [no, { state: 'AT_DECK', since: null }])) };
});

const HANDLER = Object.freeze({ by: 'shipRole', role: ROLES.CV_HANDLER });
const WORLD = Object.freeze({ by: 'world' });
const BOTH = [HANDLER, WORLD];

module.exports = defineFact({
  name: 'deckJets',
  placeKinds: ['ship'],
  states: ['KNOWN'],
  initial: () => ({ state: 'KNOWN', values: { setFor: 'LAUNCH', insteadOf: null, isRespotDue: false, jets: {}, lifts: {} } }),
  transitions: { respot, release, park, tow, stop, turn, lower, raise, mark, open, begin, start, reroute, halt, arrive, ride, lifted, stow, roll, rolled, take, leave, lose },
  writers: { respot: BOTH, tow: BOTH, stop: BOTH, turn: BOTH, lower: BOTH, raise: BOTH, mark: BOTH, open: BOTH,
    release: WORLD, park: WORLD, begin: WORLD, start: WORLD, reroute: WORLD, halt: WORLD, arrive: WORLD, ride: WORLD, lifted: WORLD, stow: WORLD, roll: WORLD, rolled: WORLD, take: WORLD, leave: WORLD, lose: WORLD },
  cites: { respot: 'CV NATOPS 5.10, 7.1', release: 'local', park: 'CV NATOPS 7.1', tow: 'CV NATOPS 7.1', stop: 'local', turn: 'local', lower: 'local', raise: 'local', mark: 'CV NATOPS 5.1', open: 'local',
    begin: 'local', start: 'CV NATOPS 7.1', reroute: 'local', halt: 'local', arrive: 'local', ride: 'local', lifted: 'local', stow: 'local', roll: 'local', rolled: 'local', take: 'local', leave: 'local', lose: 'local' },
  persist: { version: 1, check: ({ values }) => { const problem = checkDeckJets(values); return problem ? `deckJets ${problem}` : null; } },
});
