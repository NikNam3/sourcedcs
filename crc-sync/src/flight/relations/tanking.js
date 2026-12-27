'use strict';

// tanking (CV NATOPS 6.10; state page machine T; ADR 0225): a jet and the recovery tanker it is to refuel from. DEPARTURE of the
// tanker's ship sends the jet to the tanker, or the tanker to the jet: the hawk, for one low on fuel on its approach. The hose is the world's
// (flight-runtime/ships/tanker/hose.js); it connects also when nobody was sent, and then the world makes the relation.
//   SENT       `send { tanker, hawk? }`: SWEET, with something to give; a jet has one tanker, the last one it was sent to (effects/rows-tanker.js)
//   HAWKED     `hawk`, or sent with `hawk: true`: the jet is COMMENCED at the tanker's ship and at least hawkMin from her deck, for the tanker
//              needs that long to be beside it there. One tanker hawks one jet
//   RECEIVING  `contact`: on the hose. Nobody takes it off by a word
//   ENDED      `off { gaveLb }` (null: not known), or `end`: taken back, the jet has landed, the tanker is SOUR or gone
// values { gaveLb }.

const { defineRelation } = require('../relation-kit.js');
const { checkArgs } = require('../fact-kit.js');
const { refuse } = require('../refusal.js');
const { ROLES } = require('../../facility/roles.js');
const { LIMITS } = require('../ship/limits.js');
const { OPEN, tankerOfFlight, openTankings } = require('../ship/tankers.js');
const { shipAircraftOfFlight } = require('../ship-aircraft/reads.js');
const { flight, otherFlights, partyWith, plainStep } = require('./parties.js');

const wrong = (detail) => refuse('BAD_TRANSITION', { detail });
const RECEIVER = 'receiver';
const TANKER = 'tanker';

/** Why the tanker cannot be beside this jet as it passes the deck, or null. */
function hawkProblem(receiver, tanker, ctx, own = null) {
  const { ship } = tankerOfFlight(ctx.world, tanker);
  const isComing = shipAircraftOfFlight(ctx.world, receiver).some(a => a.ship === ship && a.facts.recovery.state === 'COMMENCED');
  if (!isComing) return wrong('it is not on its way down');
  if (openTankings(ctx.world, tanker).some(r => r.id !== own && r.state !== 'SENT')) return wrong('the tanker is with another jet');
  const minutes = ctx.lookups.minutesToDeck(ship, receiver);
  return minutes !== null && minutes >= LIMITS.hawkMin ? null
    : refuse('HAWK_TOO_LATE', { detail: minutes === null ? 'its time to the deck is not known' : `${Math.floor(minutes)} min to the deck, ${LIMITS.hawkMin} needed` });
}

/** Why nobody can be sent to it, or null; what the world has seen on its hose it does not ask. */
function tankerProblem(tanker, ctx) {
  const facts = tankerOfFlight(ctx.world, tanker)?.facts;
  const fact = facts?.tanker;
  if (!fact) return refuse('TANKER_NOT_SWEET', { detail: 'no tanker' });
  if (ctx.source === 'world') return null;
  if (fact.state !== 'SWEET') return refuse('TANKER_NOT_SWEET', { detail: fact.state });
  if (facts.recovery.state === 'COMMENCED') return refuse('TANKER_GOING_HOME');
  return fact.values.giveLb > 0 ? null : refuse('TANKER_EMPTY');
}

function send(args, ctx) {
  const bad = checkArgs(args, { required: ['tanker'], optional: ['hawk'] }) ?? (args.hawk === undefined || args.hawk === true ? null : refuse('BAD_ARGS', { detail: 'hawk is true' }))
    ?? otherFlights([args.tanker], ctx) ?? tankerProblem(args.tanker, ctx)
    ?? (openTankings(ctx.world, ctx.subjectId).some(r => r.state === 'RECEIVING') ? wrong('it is on a hose') : null)
    ?? (args.hawk ? hawkProblem(ctx.subjectId, args.tanker, ctx) : null);
  return bad ?? { state: args.hawk ? 'HAWKED' : 'SENT', values: { gaveLb: null }, parties: [flight(RECEIVER, ctx.subjectId), flight(TANKER, args.tanker)] };
}

const hawk = (relation, args, ctx) => {
  const next = plainStep('hawk', ['SENT'], 'HAWKED')(relation, args);
  return next.refusal ? next : hawkProblem(partyWith(relation, RECEIVER).flightId, partyWith(relation, TANKER).flightId, ctx, relation.id) ?? next;
};

function off(relation, args) {
  const bad = checkArgs(args, { required: ['gaveLb'] }) ?? (args.gaveLb === null || (Number.isInteger(args.gaveLb) && args.gaveLb >= 0) ? null : refuse('BAD_ARGS', { detail: 'gaveLb is pounds or null' }));
  if (bad) return bad;
  return relation.state === 'RECEIVING' ? { state: 'ENDED', values: { gaveLb: args.gaveLb } } : wrong(`off from ${relation.state}`);
}

const end = (relation, args, ctx) => (ctx.source === 'controller' && relation.state === 'RECEIVING' ? wrong('it is on the hose') : plainStep('end', OPEN, 'ENDED')(relation, args));

const DEPARTURE = Object.freeze({ by: 'shipRole', role: ROLES.CV_DEP, partyRole: TANKER });
const WORLD = Object.freeze({ by: 'world' });
const CITE = 'CV NATOPS 6.10';

module.exports = defineRelation({
  kind: 'tanking',
  states: [...OPEN, 'ENDED'],
  creates: 'send',
  initial: send,
  transitions: { hawk, contact: plainStep('contact', ['SENT', 'HAWKED'], 'RECEIVING'), off, end },
  writers: { send: DEPARTURE, hawk: DEPARTURE, end: DEPARTURE, contact: WORLD, off: WORLD },
  cites: { send: CITE, hawk: CITE, contact: 'local', off: CITE, end: CITE },
  pilot: { send: (args, { role }) => (role === RECEIVER ? 'CANNOT' : 'NOTHING'), hawk: (args, { role }) => (role === RECEIVER ? 'CANNOT' : 'NOTHING'),
    contact: 'NOTHING', off: 'NOTHING', end: 'NOTHING' },
  persist: { version: 1, check: ({ state, values }) => (Object.keys(values).join() === 'gaveLb' && (values.gaveLb === null || (state === 'ENDED' && Number.isInteger(values.gaveLb)))
    ? null : 'tanking carries exactly { gaveLb }, pounds once it is over') },
  onFlightEnded: (relation) => (OPEN.includes(relation.state) ? { kind: 'end', args: {} } : null),
});
